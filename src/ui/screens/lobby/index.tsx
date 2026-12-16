// Sala online: crear sala y esperar al amigo (host) o entrar con un código (join).
import { useEffect, useRef, useState } from "preact/hooks";
import { Button, TopBar, TrophyIcon } from "../../components";
import { LeagueBadge } from "../../components/league";
import { back, go } from "../../nav";
import {
  audio,
  copyText,
  haptic,
  profile,
  share,
  store,
  toast,
} from "../../services";
import { leagueFor } from "../../../meta";
import {
  NetSession,
  isOnlineSupported,
  normalizeRoomCode,
  parseRoomFromUrl,
  peerOptionsFromUrl,
  roomLink,
  type NetErrorCode,
  type NetStatus,
  type StartInfo,
} from "../../../net";
import {
  TIME_CONTROLS,
  type PlayerInfo,
  type TimeControl,
} from "../../../shared/types";
import { CopyIcon, ShareIcon } from "../home/icons";
import { Portrait } from "../home/portrait";
import { cleanCodeInput, ERROR_TITLES, statusText } from "./logic";
import "./lobby.css";

/** Pausa para que se vea «¡Rival encontrado!» antes de saltar a la partida (la cuenta atrás dura 3 s). */
const FOUND_PAUSE_MS = 900;

interface LobbyError {
  code: NetErrorCode;
  message: string;
}

function CodeTiles(props: { code: string | null }) {
  const chars = props.code ? props.code.split("") : ["", "", "", "", ""];
  return (
    <div
      class={`lobby-code${props.code ? "" : " is-empty"}`}
      data-testid="lobby-code"
      aria-label={props.code ? `Código ${chars.join(" ")}` : "Creando código"}
    >
      {chars.map((ch, i) => (
        <span
          key={i}
          class="lobby-code__tile display"
          style={{ animationDelay: `${i * 60}ms` }}
        >
          {ch}
        </span>
      ))}
    </div>
  );
}

function OpponentCard(props: { info: PlayerInfo }) {
  const league = leagueFor(props.info.trophies);
  return (
    <div class="lobby-opp panel" data-testid="lobby-opponent">
      <LeagueBadge league={league} size={48} />
      <div class="lobby-opp__body">
        <span class="lobby-opp__label">Tu rival</span>
        <span class="lobby-opp__name">{props.info.name}</span>
        <span class="lobby-opp__trophies tabular">
          <TrophyIcon size={15} /> {props.info.trophies} · {league.name}
        </span>
      </div>
    </div>
  );
}

function Unsupported() {
  return (
    <div class="app-shell lobby">
      <TopBar title="Jugar online" />
      <div class="lobby__body lobby__body--center">
        <div class="lobby-error panel" data-testid="lobby-unsupported">
          <h2 class="lobby-error__title display neon-text-red">
            Aquí no hay online
          </h2>
          <p class="lobby-error__text">
            Este navegador no permite jugar online con amigos. Ábrelo en Chrome
            o Safari actualizados y vuelve a retarles. Mientras tanto, el bot
            está deseando jugar.
          </p>
          <Button block onClick={() => back()}>
            Volver
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LobbyScreen(props: { mode: "host" | "join"; join?: string }) {
  if (!isOnlineSupported()) return <Unsupported />;
  return <Lobby mode={props.mode} join={props.join} />;
}

function Lobby(props: { mode: "host" | "join"; join?: string }) {
  const mode = props.join ? "join" : props.mode;
  const sessionRef = useRef<NetSession | null>(null);
  /** Llegó `start`: la sala ya no reacciona a nada más. */
  const handedOff = useRef(false);
  /** Ya se saltó a la partida: desde aquí la sesión es suya y al desmontar NO se sale. */
  const navigated = useRef(false);
  const foundTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const inputRef = useRef<HTMLInputElement>(null);

  const [status, setStatus] = useState<NetStatus>("idle");
  const [code, setCode] = useState<string | null>(null);
  const [opponent, setOpponent] = useState<PlayerInfo | null>(null);
  const [error, setError] = useState<LobbyError | null>(null);
  const [found, setFound] = useState(false);
  const [typed, setTyped] = useState(props.join ?? "");
  const [hostTc] = useState<TimeControl>(
    () => TIME_CONTROLS[profile.value.lastTimeControl],
  );
  const [guestTc, setGuestTc] = useState<TimeControl | null>(null);

  if (!sessionRef.current) {
    sessionRef.current = new NetSession({
      me: store.playerInfo(),
      peerOptions: peerOptionsFromUrl(window.location.href),
    });
  }
  const session = sessionRef.current;

  const createRoom = (): void => {
    setError(null);
    setCode(null);
    setOpponent(null);
    session.createRoom(hostTc).then(
      (c) => {
        setCode(c);
        audio.play("ui-confirm");
      },
      () => undefined, // el motivo llega por el evento 'error'
    );
  };

  const joinRoom = (raw: string): void => {
    const c = normalizeRoomCode(raw);
    if (!c) return;
    setError(null);
    setCode(c);
    setTyped(c);
    inputRef.current?.blur();
    session.joinRoom(c).catch(() => undefined);
  };

  useEffect(() => {
    const offs = [
      session.events.on("status", ({ status: s }) => setStatus(s)),
      session.events.on("error", (e) => {
        audio.play("ui-error");
        haptic("error");
        setError(e);
      }),
      session.events.on("opponent", ({ info }) => {
        if (info) {
          audio.play("opponent-joined");
          haptic("tap");
        } else if (!handedOff.current) {
          audio.play("opponent-left");
          toast("Tu rival salió de la sala. Te esperamos aquí.", "bad");
        }
        setOpponent(info);
      }),
      session.events.on("start", (start: StartInfo) => {
        if (handedOff.current) return;
        handedOff.current = true;
        const receivedAt = Date.now();
        setFound(true);
        setGuestTc(start.timeControl);
        setOpponent(start.opponent);
        audio.play("match-found");
        haptic("win");
        foundTimer.current = setTimeout(() => {
          navigated.current = true;
          go(
            {
              name: "match",
              game: { mode: "online", session, start, receivedAt },
            },
            { replace: true },
          );
        }, FOUND_PAUSE_MS);
      }),
    ];
    if (mode === "host") createRoom();
    else if (props.join) joinRoom(props.join);
    return () => {
      for (const off of offs) off();
      clearTimeout(foundTimer.current);
      // Solo la partida abierta se queda la sesión. Si se sale antes (también durante la pausa
      // de «¡Rival encontrado!»), cerramos la sala avisando al rival.
      if (!navigated.current) session.leave();
    };
  }, []);

  const doShare = async (): Promise<void> => {
    if (!code) return;
    const url = roomLink(code, window.location.href);
    const res = await share({
      title: "Reyes de Neón",
      text: `¡Te reto en Reyes de Neón! Ajedrez relámpago a ${hostTc.name} (${hostTc.tagline}). Entra con este enlace o con el código ${code}:`,
      url,
    });
    if (res === "copied") toast("Enlace copiado: pégalo en tu chat", "good");
    else if (res === "failed")
      toast("No pudimos copiar el enlace. Dicta el código a tu amigo.", "bad");
  };

  const doCopy = async (): Promise<void> => {
    if (!code) return;
    const ok = await copyText(code);
    toast(
      ok ? `Código ${code} copiado` : "No se pudo copiar: díctalo en voz alta",
      ok ? "good" : "bad",
    );
  };

  const retry = (): void => {
    if (mode === "host") createRoom();
    else if (code) joinRoom(code);
  };

  const editCode = (): void => {
    setError(null);
    setCode(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const validTyped = normalizeRoomCode(typed);
  const busy =
    status === "opening" ||
    status === "connecting" ||
    status === "reconnecting";
  const showInput =
    mode === "join" &&
    !busy &&
    !found &&
    status !== "connected" &&
    !(error && code);
  const tc = guestTc ?? (mode === "host" ? hostTc : null);
  const live = statusText({
    mode,
    status,
    hasCode: !!code,
    found,
    hasOpponent: !!opponent,
  });

  return (
    <div class="app-shell lobby">
      <TopBar
        title={mode === "host" ? "Reta a un amigo" : "Entra en la sala"}
        tone={mode === "host" ? "cyan" : "magenta"}
      />
      <div class="lobby__body">
        {mode === "host" ? (
          <section class="lobby-card panel">
            <p class="lobby-card__lead">Pásale este código a tu amigo</p>
            <CodeTiles code={code} />
            {found ? null : (
              <div class="lobby-card__actions">
                <Button
                  size="big"
                  block
                  testId="lobby-share"
                  disabled={!code}
                  onClick={() => void doShare()}
                >
                  <ShareIcon size={24} />
                  Compartir enlace
                </Button>
                <Button
                  variant="ghost"
                  block
                  testId="lobby-copy"
                  disabled={!code}
                  onClick={() => void doCopy()}
                >
                  <CopyIcon size={20} />
                  Copiar código
                </Button>
              </div>
            )}
          </section>
        ) : (
          <section class="lobby-card panel">
            {showInput ? (
              <form
                class="lobby-join"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (validTyped) {
                    audio.play("ui-confirm");
                    joinRoom(validTyped);
                  }
                }}
              >
                <label class="lobby-card__lead" for="lobby-code-input">
                  Escribe el código que te pasó tu amigo
                </label>
                <input
                  id="lobby-code-input"
                  ref={inputRef}
                  class="lobby-join__input display"
                  data-testid="lobby-code-input"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellcheck={false}
                  enterKeyHint="go"
                  placeholder="ABCDE"
                  value={typed}
                  aria-invalid={typed.length === 5 && !validTyped}
                  onInput={(e) => {
                    const raw = e.currentTarget.value;
                    // Si pegan el enlace entero, sacamos el código de él.
                    const fromLink =
                      raw.length > 5 ? parseRoomFromUrl(raw) : null;
                    const next = fromLink ?? cleanCodeInput(raw);
                    setTyped(next);
                    e.currentTarget.value = next;
                  }}
                />
                <p
                  class={`lobby-join__hint${typed.length === 5 && !validTyped ? " is-bad" : ""}`}
                >
                  {typed.length === 5 && !validTyped
                    ? "Ese código no existe: no usamos I, L, O, 0 ni 1."
                    : "5 letras o números. También puedes pegar el enlace."}
                </p>
                <button
                  type="submit"
                  class="visually-hidden"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <Button
                  variant="magenta"
                  size="big"
                  block
                  testId="lobby-join-btn"
                  disabled={!validTyped}
                  onClick={() => validTyped && joinRoom(validTyped)}
                >
                  Entrar
                </Button>
              </form>
            ) : (
              <>
                <p class="lobby-card__lead">Sala</p>
                <CodeTiles code={code} />
              </>
            )}
          </section>
        )}

        {error ? (
          <section
            class="lobby-error panel"
            role="alert"
            data-testid="lobby-error"
            data-code={error.code}
          >
            <h2 class="lobby-error__title display neon-text-red">
              {ERROR_TITLES[error.code]}
            </h2>
            <p class="lobby-error__text">{error.message}</p>
            <div class="lobby-error__actions">
              <Button variant="gold" block testId="lobby-retry" onClick={retry}>
                Reintentar
              </Button>
              {mode === "join" ? (
                <Button
                  variant="ghost"
                  block
                  testId="lobby-edit-code"
                  onClick={editCode}
                >
                  Cambiar código
                </Button>
              ) : null}
            </div>
          </section>
        ) : (
          <section
            class={`lobby-status${found ? " is-found" : ""}`}
            aria-live="polite"
          >
            <div class="lobby-status__vs">
              <Portrait
                piece="k"
                color="w"
                clip={found ? "cheer" : "ready"}
                size={84}
              />
              {opponent ? (
                <Portrait
                  piece="k"
                  color="b"
                  clip={found ? "cheer" : "ready"}
                  size={84}
                />
              ) : (
                <div class="lobby-status__ghost" aria-hidden="true">
                  ?
                </div>
              )}
            </div>
            {live ? (
              <p class="lobby-status__text" data-testid="lobby-status">
                {busy ||
                (mode === "host" && status === "waiting" && !opponent) ? (
                  <span class="lobby-dots" aria-hidden="true" />
                ) : null}
                {live}
              </p>
            ) : null}
            {opponent ? <OpponentCard info={opponent} /> : null}
          </section>
        )}

        {tc ? (
          <p class="lobby-tc">
            Ritmo: <b>{tc.name}</b> · {tc.tagline}
          </p>
        ) : null}
      </div>
    </div>
  );
}
