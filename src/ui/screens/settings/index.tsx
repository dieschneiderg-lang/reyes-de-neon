// Ajustes: sonido, vibración, movimiento, calidad, instalación, créditos y borrado de progreso.
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Settings } from '../../../meta';
import { CLASSIC_PALETTE_IDS, CLASSIC_PALETTES } from '../../../shared/themes';
import { Button, Sheet, TopBar } from '../../components';
import { audio, canInstall, haptic, needsIosInstallHint, promptInstall, settings, store, toast } from '../../services';
import './settings.css';

function Slider(props: { id: string; label: string; hint: string; value: number; onChange: (v: number) => void; testId: string }) {
  const pct = Math.round(props.value * 100);
  return (
    <div class="set-row set-row--slider">
      <div class="set-row__text">
        <label class="set-row__label" for={props.id}>
          {props.label}
        </label>
        <span class="set-row__hint">{props.hint}</span>
      </div>
      <span class="set-slider__val display tabular" aria-hidden="true">
        {pct}%
      </span>
      <input
        id={props.id}
        class="set-slider"
        data-testid={props.testId}
        type="range"
        min={0}
        max={100}
        step={1}
        value={pct}
        style={{ '--pct': `${pct}%` }}
        aria-valuetext={`${pct} por ciento`}
        onInput={(e) => props.onChange(Number((e.currentTarget as HTMLInputElement).value) / 100)}
        // Al soltar suena un toque para oír el volumen elegido.
        onChange={() => audio.play('ui-tap')}
      />
    </div>
  );
}

function Switch(props: { label: string; hint: string; on: boolean; onToggle: () => void; testId: string; extra?: ComponentChildren }) {
  return (
    <button type="button" class="set-row set-row--switch" role="switch" aria-checked={props.on} data-testid={props.testId} data-on={props.on ? 'true' : 'false'} onClick={props.onToggle}>
      <span class="set-row__text">
        <span class="set-row__label">{props.label}</span>
        <span class="set-row__hint">{props.hint}</span>
        {props.extra}
      </span>
      <span class={`set-switch${props.on ? ' is-on' : ''}`} aria-hidden="true">
        <span class="set-switch__knob" />
      </span>
    </button>
  );
}

const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export function SettingsScreen() {
  const s = settings.value;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const update = (patch: Partial<Settings>): void => store.updateSettings(patch);

  const toggle = (patch: Partial<Settings>): void => {
    update(patch);
    audio.play('ui-toggle');
    haptic('select');
  };

  const install = async (): Promise<void> => {
    const ok = await promptInstall();
    if (ok) toast('¡Instalada! Búscala en tu pantalla de inicio.', 'good');
  };

  const doReset = (): void => {
    store.reset();
    setConfirmOpen(false);
    audio.play('ui-confirm');
    toast('Progreso borrado. Empiezas de cero.', 'info');
  };

  return (
    <div class="app-shell settings">
      <TopBar title="Ajustes" tone="cyan" />
      <div class="settings__body">
        <section class="set-group panel">
          <h2 class="set-group__title display">Sonido</h2>
          <Slider id="set-sfx" testId="set-sfx" label="Efectos" hint="Golpes, jugadas y botones" value={s.sfxVolume} onChange={(v) => update({ sfxVolume: v })} />
          <Slider id="set-music" testId="set-music" label="Música" hint="La banda sonora de la arena" value={s.musicVolume} onChange={(v) => update({ musicVolume: v })} />
          <Switch
            testId="set-haptics"
            label="Vibración"
            hint="Un zumbido en cada toque y jugada"
            on={s.haptics}
            onToggle={() => toggle({ haptics: !s.haptics })}
            extra={canVibrate ? null : <span class="set-row__note">Este dispositivo no permite vibrar (los iPhone no).</span>}
          />
        </section>

        <section class="set-group panel" data-testid="set-board">
          <h2 class="set-group__title display">Tablero</h2>
          <button
            type="button"
            class="set-row set-row--switch"
            data-testid="set-board-style"
            data-style={s.boardStyle}
            aria-label={`Estilo de tablero: ${s.boardStyle === 'arena' ? 'Arena' : 'Clásico'}. Toca para cambiar.`}
            onClick={() => toggle({ boardStyle: s.boardStyle === 'arena' ? 'classic' : 'arena' })}
          >
            <span class="set-row__text">
              <span class="set-row__label">Estilo</span>
              <span class="set-row__hint">
                {s.boardStyle === 'arena'
                  ? 'Arena: guerreros animados y una fiesta en cada táctica'
                  : 'Clásico: tablero plano y piezas de torneo, sin animaciones. Para entrenar en serio'}
              </span>
            </span>
            <span class="set-seg" aria-hidden="true">
              <span class={`set-seg__opt${s.boardStyle === 'arena' ? ' is-on' : ''}`}>Arena</span>
              <span class={`set-seg__opt${s.boardStyle === 'classic' ? ' is-on' : ''}`}>Clásico</span>
            </span>
          </button>
          <button
            type="button"
            class="set-row set-row--switch"
            data-testid="set-classic-palette"
            data-palette={s.classicPalette}
            aria-label={`Colores del tablero clásico: ${CLASSIC_PALETTES[s.classicPalette].name}. Toca para cambiar.`}
            onClick={() => toggle({ classicPalette: s.classicPalette === 'madera' ? 'pizarra' : 'madera' })}
          >
            <span class="set-row__text">
              <span class="set-row__label">Colores del clásico</span>
              <span class="set-row__hint">Madera (marrón y crema) o Pizarra (azul y gris)</span>
            </span>
            <span class="set-seg" aria-hidden="true">
              {CLASSIC_PALETTE_IDS.map((id) => (
                <span key={id} class={`set-seg__opt${s.classicPalette === id ? ' is-on' : ''}`}>
                  {CLASSIC_PALETTES[id].name}
                </span>
              ))}
            </span>
          </button>
        </section>

        <section class="set-group panel">
          <h2 class="set-group__title display">Partida</h2>
          <Switch testId="set-emotes" label="Silenciar emotes del rival" hint="Sin caritas ni burlas mientras juegas" on={s.emotesMuted} onToggle={() => toggle({ emotesMuted: !s.emotesMuted })} />
          <Switch
            testId="set-reduced"
            label="Reducir movimiento"
            hint="Menos temblores, destellos y animaciones"
            on={s.reducedMotion}
            onToggle={() => toggle({ reducedMotion: !s.reducedMotion })}
          />
          <button
            type="button"
            class="set-row set-row--switch"
            data-testid="set-quality"
            data-quality={s.quality}
            aria-label={`Calidad gráfica: ${s.quality === 'high' ? 'alta' : 'baja'}. Toca para cambiar.`}
            onClick={() => toggle({ quality: s.quality === 'high' ? 'low' : 'high' })}
          >
            <span class="set-row__text">
              <span class="set-row__label">Calidad gráfica</span>
              <span class="set-row__hint">Si tu móvil va justo, elige Baja: menos brillos y partículas</span>
            </span>
            <span class="set-seg" aria-hidden="true">
              <span class={`set-seg__opt${s.quality === 'high' ? ' is-on' : ''}`}>Alta</span>
              <span class={`set-seg__opt${s.quality === 'low' ? ' is-on' : ''}`}>Baja</span>
            </span>
          </button>
        </section>

        {canInstall.value ? (
          <section class="set-group panel">
            <h2 class="set-group__title display">Instalar</h2>
            <p class="set-text">Ponla en tu pantalla de inicio: se abre a pantalla completa y funciona como una app de verdad.</p>
            <Button variant="lime" block testId="set-install" onClick={() => void install()}>
              Instalar la app
            </Button>
          </section>
        ) : needsIosInstallHint ? (
          <section class="set-group panel" data-testid="set-install-ios">
            <h2 class="set-group__title display">Instalar en iPhone</h2>
            <p class="set-text">
              Toca el botón <b>Compartir</b> de Safari y elige <b>Añadir a pantalla de inicio</b>. Así se abre a pantalla completa, como una app.
            </p>
          </section>
        ) : null}

        <section class="set-group panel" data-testid="set-credits">
          <h2 class="set-group__title display">Créditos y licencias</h2>
          <p class="set-text">
            El Oráculo (nivel 5 del bot) es <b>Stockfish</b>, software libre bajo licencia GPL-3.0. Su código fuente:{' '}
            <a class="set-link" href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noopener noreferrer">
              github.com/official-stockfish/Stockfish
            </a>
            , compilado para el navegador por{' '}
            <a class="set-link" href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noopener noreferrer">
              stockfish.js
            </a>
            .
          </p>
          <p class="set-text">
            Las piezas del tablero clásico son el juego <b>cburnett</b> de Colin M.L. Burnett, bajo licencia GPLv2 o posterior, tal como las
            distribuye{' '}
            <a class="set-link" href="https://github.com/lichess-org/lila" target="_blank" rel="noopener noreferrer">
              Lichess
            </a>
            .
          </p>
          <p class="set-text">
            Reyes de Neón también es GPL-3.0: tienes todo su código en{' '}
            <a class="set-link" href="https://github.com/dieschneiderg-lang/reyes-de-neon" target="_blank" rel="noopener noreferrer">
              github.com/dieschneiderg-lang/reyes-de-neon
            </a>
            .
          </p>
        </section>

        <section class="set-group set-group--danger panel">
          <h2 class="set-group__title display">Zona peligrosa</h2>
          <p class="set-text">Borra trofeos, tácticas, desbloqueos, historial, apodo y ajustes. Vuelves a ser un recién llegado.</p>
          <Button variant="red" block testId="set-reset" onClick={() => setConfirmOpen(true)}>
            Borrar mi progreso
          </Button>
        </section>

        <footer class="set-foot">
          <span class="set-foot__name display neon-text-cyan">Reyes de Neón</span>
          <p>Ajedrez relámpago con guerreros de neón (y ritmos largos para entrenar en serio): juega con tus amigos por enlace o contra el bot, y analiza tus partidas con Stockfish.</p>
          <p>Sin cuentas ni registros. Todo lo que guardas, tu progreso y tus ajustes, vive solo en tu teléfono.</p>
        </footer>
      </div>

      <Sheet open={confirmOpen} onClose={() => setConfirmOpen(false)} title="¿Borrar todo?">
        <p class="set-text set-text--center">
          Perderás tus <b>trofeos</b>, tu <b>libro de tácticas</b>, los <b>tableros y emotes</b> desbloqueados, tu <b>historial</b> y tu <b>apodo</b>.
        </p>
        <p class="set-text set-text--center set-text--warn">No hay vuelta atrás: no guardamos copia en ningún sitio.</p>
        <Button variant="red" block testId="set-reset-confirm" onClick={doReset}>
          Sí, borrar todo
        </Button>
        <Button variant="ghost" block testId="set-reset-cancel" onClick={() => setConfirmOpen(false)}>
          No, me quedo
        </Button>
      </Sheet>
    </div>
  );
}
