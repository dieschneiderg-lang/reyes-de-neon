"""Genera los paquetes de ejercicios de Práctica a partir de la base pública de Lichess (CC0).

Uso:  python3 scripts/build-puzzles.py lichess_db_puzzle.csv.zst public/puzzles
Fuente: https://database.lichess.org/#puzzles   (requiere `pip install zstandard`)

Filtro de calidad: desviación de rating <= 80, popularidad >= 90, >= 1000 intentos.
Selección determinista (semilla fija): cupo por tema repartido por franjas de dificultad y
relleno general con forma de campana centrada en el jugador aficionado.
Salida: index.json + NN.json (ordenados por rating). Cada ejercicio:
  [idLichess, fen, "jugadas uci", rating, "temas"]
La primera jugada es la del rival; el jugador responde con las impares.
"""
import csv, io, json, random, sys, collections
import zstandard

SRC, OUT = sys.argv[1], sys.argv[2]
TOTAL, CHUNK, PER_THEME = 20000, 2000, 480
THEMES = """fork pin skewer discoveredAttack discoveredCheck doubleCheck xRayAttack deflection attraction
clearance interference intermezzo capturingDefender hangingPiece trappedPiece sacrifice quietMove
defensiveMove zugzwang promotion underPromotion advancedPawn enPassant castling exposedKing
kingsideAttack queensideAttack attackingF2F7 mateIn1 mateIn2 mateIn3 mateIn4 mateIn5 backRankMate
smotheredMate anastasiaMate arabianMate bodenMate doubleBishopMate dovetailMate hookMate epauletteMate
operaMate pillsburysMate morphysMate blindSwineMate cornerMate killBoxMate triangleMate vukovicMate
balestraMate swallowstailMate pawnEndgame rookEndgame bishopEndgame knightEndgame queenEndgame
queenRookEndgame""".split()
TSET = set(THEMES)
BANDS = [(400, 800), (800, 1000), (1000, 1200), (1200, 1400), (1400, 1600), (1600, 1800),
         (1800, 2000), (2000, 2200), (2200, 2400), (2400, 3400)]
W = [0.07, 0.10, 0.14, 0.15, 0.15, 0.13, 0.10, 0.08, 0.05, 0.03]

def band(r):
    for i, (a, b) in enumerate(BANDS):
        if a <= r < b: return i
    return 0 if r < 400 else len(BANDS) - 1

rng = random.Random(20261217)
by_theme = collections.defaultdict(lambda: [[] for _ in BANDS])
by_band = [[] for _ in BANDS]
rows = {}
reader = csv.reader(io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(open(SRC, 'rb')), encoding='utf-8'))
next(reader)
for row in reader:
    pid, fen, moves, rating, rd, pop, plays, themes = row[:8]
    if int(rd) > 80 or int(pop) < 90 or int(plays) < 1000: continue
    n = len(moves.split())
    if n < 2 or n % 2 or n > 12: continue
    ts = [t for t in themes.split() if t in TSET]
    if not ts: continue
    r = int(rating); b = band(r)
    rows[pid] = (pid, fen, moves, r, ' '.join(ts))
    by_band[b].append(pid)
    for t in ts: by_theme[t][b].append(pid)

chosen = set()
for t in THEMES:
    lists = by_theme[t]
    for l in lists: l.sort(); rng.shuffle(l)
    need = PER_THEME; ptr = [0] * len(BANDS)
    targets = [round(PER_THEME * w) for w in W]
    for i, l in enumerate(lists):
        k = min(targets[i], len(l)); chosen.update(l[:k]); ptr[i] = k; need -= k
    while need > 0:   # lo que falte, por turnos entre franjas que aún tengan
        moved = False
        for i, l in enumerate(lists):
            if need > 0 and ptr[i] < len(l):
                chosen.add(l[ptr[i]]); ptr[i] += 1; need -= 1; moved = True
        if not moved: break
for i, l in enumerate(by_band):
    l.sort(); rng.shuffle(l)
total_target = [round(TOTAL * w) for w in W]
have = collections.Counter(band(rows[p][3]) for p in chosen)
for i, l in enumerate(by_band):
    for p in l:
        if have[i] >= total_target[i]: break
        if p not in chosen: chosen.add(p); have[i] += 1
final = sorted((rows[p] for p in chosen), key=lambda x: (x[3], x[0]))
chunks = []
for i in range(0, len(final), CHUNK):
    part = final[i:i + CHUNK]; name = '%02d.json' % (i // CHUNK)
    json.dump(part, open(f'{OUT}/{name}', 'w'), separators=(',', ':'))
    chunks.append({'file': name, 'count': len(part), 'minRating': part[0][3], 'maxRating': part[-1][3]})
counts = collections.Counter(t for p in final for t in p[4].split())
json.dump({'version': 1, 'source': 'Lichess puzzle database (CC0)', 'total': len(final), 'chunks': chunks,
           'themes': {t: counts[t] for t in THEMES}}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
print(len(final), chunks, dict(counts))
