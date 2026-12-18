# Reyes de Neón

Ajedrez clásico por turnos, a ritmo relámpago (1–3 min) o a ritmos largos de entrenamiento (hasta 60+30), para móvil y escritorio. Se juega online con amigos por link
(P2P, sin cuentas ni servidor propio) o contra un bot. Las piezas son personajes animados («guerreros
ciber-neón») y el juego celebra con animaciones cada situación táctica (clavada, tenedor, rayos X…).
Es una PWA estática alojada en GitHub Pages.

## Comandos

- `npm run dev` — servidor de desarrollo (Vite).
- `npm run typecheck` — `tsc --noEmit`. Debe quedar en 0 errores.
- `npm test` — Vitest. Para un módulo: `npx vitest run src/<módulo>`.
- `npm run build` — build de producción en `dist/`.

## Estructura (cada carpeta es un módulo con un `index.ts` que es su API pública)

- `src/shared/` — contratos comunes sin dependencias: `types.ts` (ajedrez, relojes, niveles),
  `tactics.ts` (catálogo de 50 tácticas y `TacticEvent`), `sfx.ts` (ids de sonido y `AudioPort`),
  `themes.ts` (paletas del tablero y de los bandos para el canvas), `characters.ts` (el escuadrón y los
  nombres de clips de animación), `emitter.ts`.
- `src/core/` — reglas (envuelve chess.js), reloj y la máquina de estados de la partida. Lógica pura.
- `src/engine/` — motor de ajedrez propio para el bot; corre en un Web Worker.
- `src/tactics/` — detector de situaciones tácticas. Lógica pura.
- `src/net/` — multijugador P2P con PeerJS: salas por código, protocolo, reconexión.
- `src/meta/` — progreso guardado en localStorage: trofeos, ligas, desbloqueos, Libro de tácticas, ajustes.
- `src/audio/` — efectos y música sintetizados con WebAudio (no hay archivos de audio).
- `src/stage/` — la arena en Canvas 2D: tablero, personajes con esqueleto, partículas, rayos, coreografías.
- `src/ui/` — pantallas y HUD en Preact (DOM). Estilos en `src/ui/styles/`.
- `dev/` — páginas de prueba manual de cada módulo (solo desarrollo). `scripts/` — utilidades de Node.

Dependencias entre módulos: todos pueden importar de `shared`. `core`, `engine`, `tactics`, `net`, `meta`,
`audio` y `stage` NO se importan entre sí (salvo `tactics`→nada, `stage`→`shared`). Solo `ui` los conecta.
Excepción: `src/analysis/` (análisis con Stockfish) importa de `engine` solo el canal UCI (`src/engine/uci.ts`: arranque del worker y parseo); las reglas (SAN/FEN) le llegan inyectadas.

## Reglas

- TypeScript estricto. Nada de `any` salvo en fronteras con librerías, y comentado.
- Todo texto visible para el jugador va en **español** (tuteo, tono de juego: directo y con chispa).
- Comentarios del código en español. Identificadores en inglés.
- En DOM, colores, tipografías, espaciado y brillos salen siempre de `src/ui/styles/tokens.css`. En canvas, de
  `src/shared/themes.ts`. No escribas colores sueltos.
- No añadas dependencias sin que te lo pidan: `package.json`, `vite.config.ts`, `tsconfig.json` e `index.html`
  los mantiene quien coordina el proyecto.
- Diseños originales: no copies nombres, personajes ni arte de ningún juego existente.
- La lógica (core, engine, tactics, net, meta) lleva tests de Vitest junto al código (`*.test.ts`).
- Rendimiento móvil primero: en animación solo `transform` y `opacity` en DOM; en canvas nada de `shadowBlur`
  por fotograma (los brillos se hornean o se dibujan con trazos apilados).
- Las animaciones nunca bloquean la partida: el estado lógico cambia al instante y lo visual lo alcanza.
- El juego celebra la táctica que se acaba de jugar; nunca avisa de tácticas disponibles para la siguiente jugada.
- Las versiones instaladas son recientes (Vite 8, TypeScript 7, Preact 11, Vitest 5, chess.js 1.4): ante la duda,
  lee los tipos en `node_modules` en vez de fiarte de la memoria.
