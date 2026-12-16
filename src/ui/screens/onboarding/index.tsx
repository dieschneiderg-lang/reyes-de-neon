// Primer uso: bienvenida con apodo y dos pantallazos de lo que te espera. Se completa en tres toques.
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Button } from "../../components";
import { audio, haptic, store } from "../../services";
import {
  NAME_MAX_LENGTH,
  randomDefaultName,
  sanitizeName,
} from "../../../meta";
import {
  BoltIcon,
  BookIcon,
  CrownMark,
  DiceIcon,
  LinkIcon,
} from "../home/icons";
import { Portrait } from "../home/portrait";
import "./onboarding.css";

const STEPS = 3;

/** Escala de los dibujos según el alto de la pantalla (móviles pequeños). */
function artScale(): number {
  return typeof window !== "undefined" && window.innerHeight < 700 ? 0.72 : 1;
}

function Card(props: {
  tone: "cyan" | "magenta" | "gold" | "lime";
  icon: ComponentChildren;
  title: string;
  text: string;
  art?: ComponentChildren;
}) {
  return (
    <article class={`onb-card panel onb-tone--${props.tone}`}>
      {props.art ? <div class="onb-card__art">{props.art}</div> : null}
      <div class="onb-card__body">
        <span class="onb-card__icon">{props.icon}</span>
        <div>
          <h2 class="onb-card__title display">{props.title}</h2>
          <p class="onb-card__text">{props.text}</p>
        </div>
      </div>
    </article>
  );
}

export function OnboardingScreen(props: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [suggestion, setSuggestion] = useState(
    () => store.get().name || randomDefaultName(),
  );
  const [name, setName] = useState("");

  useEffect(() => {
    audio.setMood("menu");
  }, []);

  const finalName = sanitizeName(name) || suggestion;
  const k = artScale();
  const px = (n: number): number => Math.round(n * k);

  const reroll = (): void => {
    audio.play("ui-toggle");
    haptic("select");
    let next = randomDefaultName();
    for (let i = 0; i < 4 && next === suggestion; i++)
      next = randomDefaultName();
    setSuggestion(next);
    setName("");
  };

  const next = (): void => {
    setStep((s) => Math.min(STEPS - 1, s + 1));
  };

  const finish = (): void => {
    audio.play("ui-confirm");
    store.setName(finalName);
    store.markTutorialSeen();
    props.onDone();
  };

  return (
    <div class="app-shell onb" data-testid="onb-root">
      <div class="onb__dots" aria-label={`Paso ${step + 1} de ${STEPS}`}>
        {Array.from({ length: STEPS }, (_, i) => (
          <span
            key={i}
            class={`onb__dot${i === step ? " is-on" : ""}${i < step ? " is-done" : ""}`}
          />
        ))}
      </div>

      <div class="onb__stage" key={step}>
        {step === 0 ? (
          <div class="onb-welcome">
            <div class="onb-logo">
              <CrownMark size={64} />
              <h1 class="onb-logo__title display">
                <span class="neon-text-cyan">Reyes</span>{" "}
                <span class="onb-logo__de">de</span>{" "}
                <span class="neon-text-magenta">Neón</span>
              </h1>
              <p class="onb-logo__tag">Ajedrez relámpago en la arena</p>
            </div>
            <div class="onb-duo">
              <Portrait piece="k" color="w" clip="cheer" size={px(104)} />
              <Portrait piece="k" color="b" clip="ready" size={px(104)} />
            </div>
            <form
              class="onb-name panel"
              onSubmit={(e) => {
                e.preventDefault();
                next();
              }}
            >
              <label class="onb-name__label" for="onb-name">
                ¿Cómo te llaman en la arena?
              </label>
              <div class="onb-name__row">
                <input
                  id="onb-name"
                  data-testid="onb-name"
                  class="onb-name__input"
                  type="text"
                  autoComplete="nickname"
                  autoCorrect="off"
                  spellcheck={false}
                  enterKeyHint="next"
                  maxLength={NAME_MAX_LENGTH * 4}
                  placeholder={suggestion}
                  value={name}
                  onInput={(e) => setName(e.currentTarget.value)}
                  onBlur={(e) => {
                    const clean = sanitizeName(e.currentTarget.value);
                    setName(clean);
                    e.currentTarget.value = clean;
                  }}
                />
                <button
                  type="button"
                  class="onb-name__dice"
                  data-testid="onb-reroll"
                  aria-label="Otro apodo al azar"
                  onClick={reroll}
                >
                  <DiceIcon size={26} />
                </button>
              </div>
              <p class="onb-name__hint">
                {name.trim()
                  ? `Te verán como «${finalName}»`
                  : `Si no escribes nada, serás «${suggestion}»`}
              </p>
            </form>
          </div>
        ) : step === 1 ? (
          <div class="onb-cards">
            <Card
              tone="cyan"
              icon={<BoltIcon size={26} />}
              title="Ajedrez de siempre, a toda velocidad"
              text="Las reglas de toda la vida, con partidas de 1 a 3 minutos. Piensa rápido o tu reloj te delata."
              art={
                <>
                  <Portrait piece="n" color="w" clip="attack" size={px(92)} />
                  <Portrait piece="p" color="b" clip="scared" size={px(80)} />
                </>
              }
            />
            <Card
              tone="gold"
              icon={<BookIcon size={26} />}
              title="Cada táctica se celebra"
              text="Clavadas, tenedores, rayos X… la arena estalla con cada jugada táctica. Colecciónalas en tu Libro."
              art={
                <>
                  <Portrait piece="q" color="w" clip="cast" size={px(92)} />
                  <Portrait piece="b" color="w" clip="cheer" size={px(80)} />
                </>
              }
            />
          </div>
        ) : (
          <div class="onb-cards">
            <Card
              tone="magenta"
              icon={<LinkIcon size={26} />}
              title="Reta a tus amigos con un enlace"
              text="Mándales el enlace por tu chat y a jugar: sin cuentas ni esperas. Gana trofeos y sube de liga."
              art={
                <>
                  <Portrait piece="r" color="w" clip="ready" size={px(96)} />
                  <Portrait piece="r" color="b" clip="ready" size={px(96)} />
                </>
              }
            />
            <p class="onb-ready">
              Listo, <b>{finalName}</b>. La arena te espera.
            </p>
          </div>
        )}
      </div>

      <footer class="onb__foot">
        {step < STEPS - 1 ? (
          <Button size="big" block testId="onb-next" onClick={next}>
            Siguiente
          </Button>
        ) : (
          <Button
            size="big"
            variant="lime"
            block
            testId="onb-start"
            onClick={finish}
          >
            ¡Empezar!
          </Button>
        )}
      </footer>
    </div>
  );
}
