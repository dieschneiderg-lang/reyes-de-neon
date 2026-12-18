# Reyes de Neón

Ajedrez relámpago para el móvil, con piezas que son personajes animados y una celebración para cada
jugada táctica. Se juega con amigos por enlace o contra un bot. Sin cuentas, sin anuncios y sin servidor
propio: todo se guarda en tu teléfono.

**Jugar:** https://dieschneiderg-lang.github.io/reyes-de-neon/

## Cómo se juega con un amigo

1. Abre el enlace de arriba en tu teléfono y elige un apodo.
2. Elige el ritmo (Bala 1 min, Turbo 2 min + 1 s, Blitz 3 min + 2 s) y toca **Retar a un amigo**.
3. Toca **Compartir enlace** y envíaselo por WhatsApp o como quieras. También vale dictarle el código de
   5 letras: él entra con **Tengo un código**.
4. Cuando tu amigo abre el enlace, la partida empieza sola con una cuenta atrás.

La partida viaja directamente entre los dos teléfonos (P2P). Si uno pierde la conexión, el juego espera
hasta 60 segundos a que vuelva antes de darle la partida al otro.

## Instalarlo como app

- **Android (Chrome):** menú ⋮ → *Instalar aplicación* (o el botón «Instalar» del propio juego).
- **iPhone (Safari):** botón Compartir → *Añadir a pantalla de inicio*.

Una vez instalado, se abre a pantalla completa y la partida contra el bot funciona sin conexión (el Oráculo,
después de haberlo usado una vez con conexión).

## Qué trae

- **El escuadrón:** Chispa (peón), Galope (caballo), Vidente (alfil), Bastión (torre), Centella (dama) y
  Monarca (rey), cada uno con su arma y sus animaciones de movimiento, ataque y derrota.
- **50 situaciones tácticas** que el juego reconoce y celebra: clavadas, rayos X, tenedores, pinchos,
  ataques dobles y triples, jaques descubiertos, mates con nombre, enroques, coronaciones…
  Las que consigues se coleccionan en el **Libro de tácticas**, con niveles de maestría.
- **Trofeos y ligas:** del Callejón de Peones al Trono de Neón, con tableros y emotes que se desbloquean.
- **Bot con cinco niveles:** Peón, Caballo, Torre y Rey usan un motor de ajedrez propio; el quinto, el
  **Oráculo**, es Stockfish 19 (versión ligera en WebAssembly). Descarga ~2 MB la primera vez que lo eliges
  y luego funciona sin conexión; si no puede cargar, juega el Rey en su lugar.
- **Modo Clásico** (Ajustes → Tablero): tablero plano 2D con piezas de torneo, sin animaciones ni
  celebraciones, para entrenar como en un torneo presencial. En pantallas anchas (navegador de
  escritorio) la partida y la práctica usan un tablero grande con panel lateral y lista de jugadas.
- **Emotes**, revancha, prejugadas, tablas, rendición y frenesí cuando el reloj baja de 20 segundos.

## Desarrollo

```bash
npm install
npm run dev        # servidor de desarrollo
npm run typecheck  # TypeScript estricto
npm test           # pruebas (Vitest)
npm run build      # versión de producción en dist/
```

Prueba de integración de la app completa (dos navegadores jugando online contra un servidor de salas local):

```bash
npm run build
npx vite preview --port 4173 --strictPort &
node scripts/peer-server.mjs --quiet &
node scripts/e2e.cjs
```

La estructura del código y sus reglas están en [CLAUDE.md](CLAUDE.md). Cada `git push` a `main` publica
la web en GitHub Pages (rama `gh-pages`) mediante `.github/workflows/deploy.yml`.

Prueba real de Stockfish (nivel 5) en Chromium, sobre el build de producción:

```bash
npm run build
npx vite preview --port 4173 --strictPort &
node scripts/e2e-stockfish.cjs
```

## Créditos y licencias

- **Stockfish** (nivel 5 del bot) es software libre bajo licencia GPL-3.0. Código fuente:
  https://github.com/official-stockfish/Stockfish. La compilación a WebAssembly es de stockfish.js
  (https://github.com/nmrugg/stockfish.js, paquete npm `stockfish@19.0.2`); sus archivos
  `stockfish-19-lite-single.js` y `.wasm` se distribuyen sin modificar en `public/stockfish/`.
- Las **piezas del tablero clásico** son el juego «cburnett» de Colin M.L. Burnett, licencia GPLv2 o
  posterior, tomadas de Lichess (https://github.com/lichess-org/lila, `public/piece/cburnett/`). Los SVG
  van sin modificar en `src/stage/classic/pieces/`.
- Por incluir Stockfish, Reyes de Neón se distribuye también bajo **GPL-3.0-or-later** (ver [LICENSE](LICENSE)).
  Código fuente completo: https://github.com/dieschneiderg-lang/reyes-de-neon.

## Límites conocidos

- El juego online usa el servicio público y gratuito de PeerJS para que los dos teléfonos se encuentren.
  Si ese servicio está caído, no se pueden crear salas (la partida contra el bot sigue funcionando).
- En algunas redes muy restrictivas (ciertas redes de empresa o datos móviles con NAT estricto) la
  conexión directa entre teléfonos puede fallar.
- Los trofeos se guardan solo en el teléfono: si borras los datos del navegador, se pierden.
- Todo el arte está dibujado por código y todo el sonido está sintetizado: no hay imágenes ni audios.

## APK de Android

El proyecto Android (Capacitor) está en `android/`. Para compilarlo hace falta el SDK de Android y Java 21:

```bash
npm run build && npx cap sync android && node scripts/android-assets.mjs
cd android && gradle assembleRelease
```

La firma se lee de `android/keystore.properties` (no está en el repositorio). Los ejercicios de Práctica
salen de la base pública de Lichess (CC0) con `scripts/build-puzzles.py`.
