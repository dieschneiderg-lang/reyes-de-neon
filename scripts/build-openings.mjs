#!/usr/bin/env node
/**
 * Genera public/openings/openings.json a partir de la base libre de aperturas de Lichess (CC0):
 * https://github.com/lichess-org/chess-openings (archivos a.tsv … e.tsv; columnas eco, name, pgn).
 *
 * Uso:
 *   mkdir -p /tmp/rdn-openings && cd /tmp/rdn-openings
 *   for f in a b c d e; do curl -sSfLO https://raw.githubusercontent.com/lichess-org/chess-openings/master/$f.tsv; done
 *   node scripts/build-openings.mjs /tmp/rdn-openings
 *
 * Formato de salida (v1, compacto):
 *   { v: 1, source, license, names: string[], lines: [eco, nameIndex, "e2e4 c7c5 …", epd][] }
 *   - names: nombres únicos (familias traducidas al español donde hay traducción estándar).
 *   - lines: ordenadas por número de jugadas y luego por ECO; `epd` = colocación + turno + enroques +
 *     al paso de la posición final (para reconocer transposiciones).
 * Los TSV se tratan como datos: solo se aceptan jugadas legales (chess.js); una fila rota se descarta.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const here = dirname(fileURLToPath(import.meta.url));
const inputDir = process.argv[2];
const outFile = process.argv[3] ?? join(here, '..', 'public', 'openings', 'openings.json');
if (!inputDir) {
  console.error('Uso: node scripts/build-openings.mjs <carpeta con a.tsv … e.tsv> [salida.json]');
  process.exit(1);
}

/** Familias con nombre estándar en español (clave = nombre de Lichess antes de los dos puntos). */
const FAMILY_ES = {
  'Sicilian Defense': 'Defensa Siciliana',
  'Ruy Lopez': 'Apertura Española (Ruy López)',
  'French Defense': 'Defensa Francesa',
  "Queen's Gambit Declined": 'Gambito de Dama Rehusado',
  "Queen's Gambit Accepted": 'Gambito de Dama Aceptado',
  "Queen's Gambit": 'Gambito de Dama',
  'Italian Game': 'Apertura Italiana',
  'English Opening': 'Apertura Inglesa',
  "King's Gambit Accepted": 'Gambito de Rey Aceptado',
  "King's Gambit Declined": 'Gambito de Rey Rehusado',
  "King's Gambit": 'Gambito de Rey',
  "King's Indian Defense": 'Defensa India de Rey',
  "King's Indian Attack": 'Ataque Indio de Rey',
  'Caro-Kann Defense': 'Defensa Caro-Kann',
  'Nimzo-Indian Defense': 'Defensa Nimzoindia',
  "Queen's Pawn Game": 'Apertura de Peón de Dama',
  'Semi-Slav Defense': 'Defensa Semieslava',
  'Semi-Slav Defense Accepted': 'Defensa Semieslava Aceptada',
  'Slav Defense': 'Defensa Eslava',
  'Dutch Defense': 'Defensa Holandesa',
  'Benoni Defense': 'Defensa Benoni',
  'Grünfeld Defense': 'Defensa Grünfeld',
  'Neo-Grünfeld Defense': 'Defensa Neo-Grünfeld',
  "Queen's Indian Defense": 'Defensa India de Dama',
  'Alekhine Defense': 'Defensa Alekhine',
  'Scotch Game': 'Apertura Escocesa',
  'Indian Defense': 'Defensa India',
  "Petrov's Defense": 'Defensa Petrov',
  'Four Knights Game': 'Apertura de los Cuatro Caballos',
  'Three Knights Opening': 'Apertura de los Tres Caballos',
  'Zukertort Opening': 'Apertura Zukertort',
  'Scandinavian Defense': 'Defensa Escandinava',
  'Philidor Defense': 'Defensa Philidor',
  'Réti Opening': 'Apertura Réti',
  'Nimzowitsch Defense': 'Defensa Nimzowitsch',
  'Vienna Game': 'Partida Vienesa',
  "Bishop's Opening": 'Apertura de Alfil',
  'Modern Defense': 'Defensa Moderna',
  "King's Pawn Game": 'Apertura de Peón de Rey',
  "King's Pawn Opening": 'Apertura de Peón de Rey',
  "King's Knight Opening": 'Apertura de Caballo de Rey',
  'Catalan Opening': 'Apertura Catalana',
  'Pirc Defense': 'Defensa Pirc',
  'Bird Opening': 'Apertura Bird',
  'Tarrasch Defense': 'Defensa Tarrasch',
  'Polish Opening': 'Apertura Polaca',
  'Bogo-Indian Defense': 'Defensa Bogoindia',
  'Hungarian Opening': 'Apertura Húngara',
  'Grob Opening': 'Apertura Grob',
  'Nimzo-Larsen Attack': 'Ataque Nimzo-Larsen',
  'Center Game': 'Partida del Centro',
  'Latvian Gambit': 'Gambito Letón',
  'Latvian Gambit Accepted': 'Gambito Letón Aceptado',
  'Ponziani Opening': 'Apertura Ponziani',
  'Old Indian Defense': 'Defensa India Antigua',
  'Trompowsky Attack': 'Ataque Trompowsky',
  'Benko Gambit': 'Gambito Benko',
  'Benko Gambit Accepted': 'Gambito Benko Aceptado',
  'Benko Gambit Declined': 'Gambito Benko Rehusado',
  'Englund Gambit': 'Gambito Englund',
  'Englund Gambit Declined': 'Gambito Englund Rehusado',
  'Owen Defense': 'Defensa Owen',
  'Torre Attack': 'Ataque Torre',
  'English Defense': 'Defensa Inglesa',
  'Danish Gambit': 'Gambito Danés',
  'Danish Gambit Accepted': 'Gambito Danés Aceptado',
  'Danish Gambit Declined': 'Gambito Danés Rehusado',
  'London System': 'Sistema Londres',
  'Colle System': 'Sistema Colle',
  'Elephant Gambit': 'Gambito Elefante',
  'Blackmar-Diemer Gambit': 'Gambito Blackmar-Diemer',
  'Blackmar-Diemer Gambit Accepted': 'Gambito Blackmar-Diemer Aceptado',
  'Blackmar-Diemer Gambit Declined': 'Gambito Blackmar-Diemer Rehusado',
  'Richter-Veresov Attack': 'Ataque Richter-Veresov',
  'Budapest Defense': 'Defensa Budapest',
  'Hippopotamus Defense': 'Defensa Hipopótamo',
  'Center Game Accepted': 'Partida del Centro Aceptada',
};

/** Términos frecuentes de las variantes con traducción habitual. El resto se deja como está. */
const VARIATION_ES = [
  ['Main Line', 'Línea principal'],
  ['Classical Variation', 'Variante Clásica'],
  ['Exchange Variation', 'Variante del Cambio'],
  ['Advance Variation', 'Variante del Avance'],
  ['Fianchetto Variation', 'Variante del Fianchetto'],
  ['Symmetrical Variation', 'Variante Simétrica'],
  ['Modern Variation', 'Variante Moderna'],
  ['Normal Variation', 'Variante Normal'],
  ['Dragon Variation', 'Variante del Dragón'],
  ['Accelerated Dragon', 'Dragón Acelerado'],
  ['Two Knights Defense', 'Defensa de los Dos Caballos'],
  ['Orthodox Defense', 'Defensa Ortodoxa'],
  ['Closed', 'Cerrada'],
  ['Open', 'Abierta'],
  ['Berlin Defense', 'Defensa Berlinesa'],
  ['Morphy Defense', 'Defensa Morphy'],
  ['Evans Gambit', 'Gambito Evans'],
  ['Scotch Gambit', 'Gambito Escocés'],
  ['Najdorf Variation', 'Variante Najdorf'],
  ['Scheveningen Variation', 'Variante Scheveningen'],
  ['Alapin Variation', 'Variante Alapin'],
  ['Smith-Morra Gambit', 'Gambito Smith-Morra'],
  ['Panov Attack', 'Ataque Panov'],
  ['Winawer Variation', 'Variante Winawer'],
  ['Tarrasch Variation', 'Variante Tarrasch'],
  ['Rubinstein Variation', 'Variante Rubinstein'],
];

function translate(name) {
  const idx = name.indexOf(':');
  const family = idx < 0 ? name : name.slice(0, idx);
  let rest = idx < 0 ? '' : name.slice(idx + 1);
  // «Vienna Gambit, with …»: la familia puede llevar coma.
  const comma = family.indexOf(',');
  const famKey = comma < 0 ? family : family.slice(0, comma);
  const famTail = comma < 0 ? '' : family.slice(comma);
  const famEs = (FAMILY_ES[famKey] ?? famKey) + famTail;
  for (const [en, es] of VARIATION_ES) {
    rest = rest.replace(new RegExp(`(^|[ ,])${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|,)`, 'g'), `$1${es}`);
  }
  return rest ? `${famEs}:${rest}` : famEs;
}

function epdOf(chess) {
  return chess.fen().split(' ').slice(0, 4).join(' ');
}

const rows = [];
let bad = 0;
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const text = readFileSync(join(inputDir, `${f}.tsv`), 'utf8');
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('eco\t')) continue;
    const [eco, name, pgn] = line.split('\t');
    if (!/^[A-E]\d\d$/.test(eco ?? '') || !name || !pgn) {
      bad++;
      continue;
    }
    const chess = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    const ucis = [];
    let ok = true;
    for (const san of sans) {
      try {
        const m = chess.move(san);
        ucis.push(m.from + m.to + (m.promotion ?? ''));
      } catch {
        ok = false;
        break;
      }
    }
    if (!ok || ucis.length === 0 || ucis.length > 40 || name.length > 160) {
      bad++;
      continue;
    }
    rows.push({ eco, name: translate(name.trim()), moves: ucis.join(' '), epd: epdOf(chess), n: ucis.length });
  }
}
rows.sort((a, b) => a.n - b.n || a.eco.localeCompare(b.eco) || a.moves.localeCompare(b.moves));

const names = [];
const nameIdx = new Map();
const lines = rows.map((r) => {
  let i = nameIdx.get(r.name);
  if (i === undefined) {
    i = names.length;
    names.push(r.name);
    nameIdx.set(r.name, i);
  }
  return [r.eco, i, r.moves, r.epd];
});

const out = {
  v: 1,
  source: 'https://github.com/lichess-org/chess-openings',
  license: 'CC0-1.0',
  names,
  lines,
};
mkdirSync(dirname(outFile), { recursive: true });
const json = JSON.stringify(out);
writeFileSync(outFile, json);
console.log(`${lines.length} líneas, ${names.length} nombres, ${bad} descartadas, ${(json.length / 1024).toFixed(0)} KB → ${outFile}`);
