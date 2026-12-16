/**
 * Ayudas para escribir paths SVG de formas corrientes sin pelearse con los arcos.
 * Todas devuelven una cadena `d` en coordenadas absolutas del rig.
 */

const n = (v: number): string => String(Math.round(v * 100) / 100);

/** Círculo de centro (cx, cy) y radio r. */
export function circle(cx: number, cy: number, r: number): string {
  return ellipse(cx, cy, r, r);
}

/** Elipse; `rotDeg` la gira alrededor de su centro (positivo = horario en pantalla). */
export function ellipse(cx: number, cy: number, rx: number, ry: number, rotDeg = 0): string {
  const a = (rotDeg * Math.PI) / 180;
  const dx = Math.cos(a) * rx;
  const dy = Math.sin(a) * rx;
  return (
    `M${n(cx - dx)} ${n(cy - dy)}` +
    `A${n(rx)} ${n(ry)} ${n(rotDeg)} 1 0 ${n(cx + dx)} ${n(cy + dy)}` +
    `A${n(rx)} ${n(ry)} ${n(rotDeg)} 1 0 ${n(cx - dx)} ${n(cy - dy)}Z`
  );
}

/** Rectángulo de esquinas redondeadas. (x, y) = esquina superior izquierda. */
export function rrect(x: number, y: number, w: number, h: number, r = 0): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr === 0) return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
  return (
    `M${n(x + rr)} ${n(y)}h${n(w - 2 * rr)}a${n(rr)} ${n(rr)} 0 0 1 ${n(rr)} ${n(rr)}` +
    `v${n(h - 2 * rr)}a${n(rr)} ${n(rr)} 0 0 1 ${n(-rr)} ${n(rr)}` +
    `h${n(-(w - 2 * rr))}a${n(rr)} ${n(rr)} 0 0 1 ${n(-rr)} ${n(-rr)}` +
    `v${n(-(h - 2 * rr))}a${n(rr)} ${n(rr)} 0 0 1 ${n(rr)} ${n(-rr)}Z`
  );
}

/** Polígono cerrado a partir de pares [x, y]. */
export function poly(points: ReadonlyArray<readonly [number, number]>): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${n(p[0])} ${n(p[1])}`).join('') + 'Z';
}

/** Línea abierta (para trazos sin relleno). */
export function polyline(points: ReadonlyArray<readonly [number, number]>): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${n(p[0])} ${n(p[1])}`).join('');
}

/** Cápsula (segmento grueso de extremos redondos) entre dos puntos. */
export function capsule(x1: number, y1: number, x2: number, y2: number, r: number): string {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = (-(y2 - y1) / len) * r;
  const ny = ((x2 - x1) / len) * r;
  return (
    `M${n(x1 + nx)} ${n(y1 + ny)}L${n(x2 + nx)} ${n(y2 + ny)}` +
    `A${n(r)} ${n(r)} 0 0 0 ${n(x2 - nx)} ${n(y2 - ny)}` +
    `L${n(x1 - nx)} ${n(y1 - ny)}A${n(r)} ${n(r)} 0 0 0 ${n(x1 + nx)} ${n(y1 + ny)}Z`
  );
}

/**
 * Gira (grados, horario en pantalla, alrededor del origen) y luego desplaza una lista de puntos.
 * Útil para dibujar un arma «de pie» en el origen y colocarla después en la mano con su inclinación.
 */
export function place(
  points: ReadonlyArray<readonly [number, number]>,
  dx: number,
  dy: number,
  rotDeg = 0,
): Array<[number, number]> {
  const a = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return points.map(([x, y]) => [x * cos - y * sin + dx, x * sin + y * cos + dy]);
}
