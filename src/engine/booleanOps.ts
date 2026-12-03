/**
 * Buscatrazos (operaciones booleanas) estilo Adobe Illustrator, en TypeScript puro y sin dependencias.
 *
 * En lugar de recortar las figuras de dos en dos, se construye el **arreglo planar** de todas ellas a la vez:
 *   1. Cada figura se convierte en uno o varios anillos poligonales en coordenadas del lienzo.
 *   2. Todas las aristas se parten en sus puntos de intersección (incluidos solapes colineales y uniones en T).
 *   3. Con una estructura de semiaristas (DCEL) se recorren las caras elementales del arreglo.
 *   4. A cada cara se le asigna su **cobertura**: el conjunto de figuras que la contienen (par-impar por figura).
 *   5. `divide` devuelve cada cara cubierta como pieza independiente (con sus agujeros); el resto de operaciones
 *      seleccionan las caras cuya cobertura cumple un predicado y extraen el contorno que las separa del resto
 *      (una arista se conserva si a un lado la cara está seleccionada y al otro no).
 *
 * Esto equivale a Martínez-Rueda-Feito para N operandos y maneja agujeros, componentes múltiples, vértices que
 * se tocan, figuras idénticas superpuestas y figuras completamente contenidas en otras.
 *
 * Convención: área con signo por la fórmula del cordón, A = ½ Σ (xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ). Un anillo con A > 0 tiene su
 * interior a la izquierda (normal (−dy, dx)) de cada arista. Los contornos exteriores salen con A > 0 y los
 * agujeros con A < 0, de modo que la regla de relleno `nonzero` y la `evenodd` dan el mismo resultado.
 */
import type { BooleanOp, Obj2D, PathNode, Vertex } from '../types';

export type { BooleanOp };
export type Ring = Vertex[];

/** Región resultante: un contorno exterior (A > 0), sus agujeros (A < 0) y los índices de las figuras que la cubren. */
export interface BooleanPiece {
  outer: Ring;
  holes: Ring[];
  /** Índices (en el orden de entrada) de las figuras que cubren la pieza. */
  sources: number[];
}

export const BOOLEAN_OPS: BooleanOp[] = ['union', 'intersect', 'subtract', 'exclude', 'divide'];

/** Tolerancia de fusión de vértices (px). */
const MERGE_EPS = 1e-6;
/** Desplazamiento lateral del punto de muestra con que se mide la cobertura de una cara (px). */
const SAMPLE_OFFSET = 1e-3;
/** Tolerancia por defecto de la simplificación Douglas-Peucker (px). */
export const SIMPLIFY_TOLERANCE = 0.35;

// ------------------------------------------------------------------ utilidades geométricas

export function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Punto dentro de un anillo (cruce de rayo; el resultado en el borde exacto es indeterminado). */
export function pointInRing(p: Vertex, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Punto dentro de una figura formada por varios anillos (regla par-impar). */
export function pointInShape(p: Vertex, rings: Ring[]): boolean {
  let inside = false;
  for (const ring of rings) if (pointInRing(p, ring)) inside = !inside;
  return inside;
}

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

// ------------------------------------------------------------------ conversión de objetos a anillos

/** Objetos que el Buscatrazos admite: rectángulos, elipses, polígonos y trazados Bézier cerrados. */
export function isBooleanCompatible(object: Obj2D | undefined): boolean {
  const vector = object?.vector;
  if (!object || !vector || object.plane || object.tableData) return false;
  if (vector.tool === 'rectangle' || vector.tool === 'ellipse') return object.bw > 0 && object.bh > 0;
  if (vector.tool === 'polygon') return (vector.vertices?.length ?? 0) >= 3;
  if (vector.tool === 'pen' || vector.tool === 'curve') return !!vector.closed && (vector.nodes?.length ?? 0) >= 3;
  return false;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Número de segmentos de una curva según su longitud aproximada (subdivisión adaptativa, ~32 por curva). */
const steps = (length: number, min: number, max: number) => clamp(Math.ceil(length / 6), min, max);

function ellipseRing(w: number, h: number): Ring {
  const rx = w / 2;
  const ry = h / 2;
  // Ramanujan: perímetro de la elipse.
  const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
  const n = steps(perimeter, 32, 128);
  return Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    return { x: rx + rx * Math.cos(t), y: ry + ry * Math.sin(t) };
  });
}

function pathRing(nodes: PathNode[]): Ring {
  const out: Ring = [];
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    const p0 = { x: a.x, y: a.y };
    const p1 = a.out ?? p0;
    const p3 = { x: b.x, y: b.y };
    const p2 = b.in ?? p3;
    out.push(p0);
    const straight = Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-9 && Math.hypot(p2.x - p3.x, p2.y - p3.y) < 1e-9;
    if (straight) continue;
    const poly = Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y) + Math.hypot(p3.x - p2.x, p3.y - p2.y);
    const k = steps(poly, 8, 32);
    for (let j = 1; j < k; j++) {
      const t = j / k;
      const u = 1 - t;
      out.push({
        x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
        y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
      });
    }
  }
  return out;
}

/** Anillos de la figura en su sistema local (caja `0..bw × 0..bh`, igual que el `viewBox` de `vectorSvg`). */
export function localRings(object: Obj2D): Ring[] {
  const vector = object.vector;
  if (!vector || !isBooleanCompatible(object)) return [];
  switch (vector.tool) {
    case 'rectangle':
      return [[{ x: 0, y: 0 }, { x: object.bw, y: 0 }, { x: object.bw, y: object.bh }, { x: 0, y: object.bh }]];
    case 'ellipse':
      return [ellipseRing(object.bw, object.bh)];
    case 'polygon':
      return [vector.vertices!.map(({ x, y }) => ({ x, y }))];
    default:
      return [pathRing(vector.nodes!)];
  }
}

/**
 * Anillos de la figura en coordenadas del lienzo: el centro del objeto es `(x, y)`, la caja mide `bw × bh` y se
 * aplican `scale` (y `scaleX`/`scaleY` si existieran) y `rotation` (grados) respecto del centro.
 */
export function objectRings(object: Obj2D): Ring[] {
  const extra = object as Obj2D & { scaleX?: number; scaleY?: number };
  const sx = (object.scale ?? 1) * (extra.scaleX ?? 1);
  const sy = (object.scale ?? 1) * (extra.scaleY ?? 1);
  const th = ((object.rotation ?? 0) * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return localRings(object).map((ring) => ring.map((p) => {
    const lx = (p.x - object.bw / 2) * sx;
    const ly = (p.y - object.bh / 2) * sy;
    return { x: object.x + lx * c - ly * s, y: object.y + lx * s + ly * c };
  }));
}

// ------------------------------------------------------------------ arreglo planar

/** Conjunto de vértices con fusión por tolerancia (rejilla hash con vecinos). */
class PointPool {
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  private readonly grid = new Map<string, number[]>();
  private readonly eps: number;
  constructor(eps: number) {
    this.eps = eps;
  }
  private key(i: number, j: number) {
    return `${i},${j}`;
  }
  get(x: number, y: number): number {
    const cell = this.eps * 4;
    const ci = Math.floor(x / cell);
    const cj = Math.floor(y / cell);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const index of this.grid.get(this.key(ci + di, cj + dj)) ?? []) {
          if (Math.abs(this.xs[index] - x) <= this.eps && Math.abs(this.ys[index] - y) <= this.eps) return index;
        }
      }
    }
    const index = this.xs.length;
    this.xs.push(x);
    this.ys.push(y);
    const k = this.key(ci, cj);
    const bucket = this.grid.get(k);
    if (bucket) bucket.push(index); else this.grid.set(k, [index]);
    return index;
  }
}

interface Arrangement {
  xs: number[];
  ys: number[];
  /** Semiarista h: origen `from[h]`, destino `from[h ^ 1]` (h y h^1 son gemelas). */
  from: number[];
  next: number[];
  /** Ciclo (cara) al que pertenece cada semiarista. */
  cycleOf: number[];
  cycles: { edges: number[]; area: number; ring: Ring; sample: Vertex; coverage: number[] }[];
  /** Componente conexa de cada vértice. */
  component: number[];
}

/** Limpia un anillo de entrada: quita vértices repetidos y descarta anillos degenerados. */
function cleanRing(ring: Ring): Ring | null {
  const out: Ring = [];
  for (const p of ring) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > MERGE_EPS || Math.abs(last.y - p.y) > MERGE_EPS) out.push({ x: p.x, y: p.y });
  }
  while (out.length > 1 && Math.abs(out[0].x - out[out.length - 1].x) <= MERGE_EPS && Math.abs(out[0].y - out[out.length - 1].y) <= MERGE_EPS) out.pop();
  return out.length >= 3 && Math.abs(ringArea(out)) > 1e-9 ? out : null;
}

function buildArrangement(shapes: Ring[][]): Arrangement {
  // 1. Segmentos de entrada.
  const segs: { ax: number; ay: number; bx: number; by: number }[] = [];
  for (const rings of shapes) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) > MERGE_EPS) segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
      }
    }
  }

  // 2. Puntos de corte de cada segmento (sus extremos, cruces, uniones en T y solapes colineales).
  const cuts: Vertex[][] = segs.map((s) => [{ x: s.ax, y: s.ay }, { x: s.bx, y: s.by }]);
  const boxes = segs.map((s) => [Math.min(s.ax, s.bx), Math.min(s.ay, s.by), Math.max(s.ax, s.bx), Math.max(s.ay, s.by)]);
  const pad = 1e-7;
  const onSegment = (s: (typeof segs)[number], px: number, py: number, len: number) => {
    const rx = s.bx - s.ax;
    const ry = s.by - s.ay;
    const t = ((px - s.ax) * rx + (py - s.ay) * ry) / (len * len);
    if (t <= 0 || t >= 1) return false;
    return Math.abs(cross(rx, ry, px - s.ax, py - s.ay)) / len <= 1e-7 * Math.max(1, len);
  };
  // Barrido por x para no comparar todos los pares.
  const order = segs.map((_, i) => i).sort((i, j) => boxes[i][0] - boxes[j][0]);
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi];
    const s = segs[i];
    const bi = boxes[i];
    const rx = s.bx - s.ax;
    const ry = s.by - s.ay;
    const li = Math.hypot(rx, ry);
    for (let oj = oi + 1; oj < order.length; oj++) {
      const j = order[oj];
      const bj = boxes[j];
      if (bj[0] > bi[2] + pad) break;
      if (bj[1] > bi[3] + pad || bj[3] < bi[1] - pad) continue;
      const t = segs[j];
      const sx = t.bx - t.ax;
      const sy = t.by - t.ay;
      const lj = Math.hypot(sx, sy);
      const denom = cross(rx, ry, sx, sy);
      if (Math.abs(denom) > 1e-12 * li * lj) {
        const qx = t.ax - s.ax;
        const qy = t.ay - s.ay;
        const u1 = cross(qx, qy, sx, sy) / denom;
        const u2 = cross(qx, qy, rx, ry) / denom;
        const e1 = 1e-9 / li;
        const e2 = 1e-9 / lj;
        if (u1 >= -e1 && u1 <= 1 + e1 && u2 >= -e2 && u2 <= 1 + e2) {
          const p = { x: s.ax + rx * clamp(u1, 0, 1), y: s.ay + ry * clamp(u1, 0, 1) };
          cuts[i].push(p);
          cuts[j].push(p);
        }
      }
      // Uniones en T y solapes colineales: extremos de un segmento que caen sobre el otro.
      if (onSegment(s, t.ax, t.ay, li)) cuts[i].push({ x: t.ax, y: t.ay });
      if (onSegment(s, t.bx, t.by, li)) cuts[i].push({ x: t.bx, y: t.by });
      if (onSegment(t, s.ax, s.ay, lj)) cuts[j].push({ x: s.ax, y: s.ay });
      if (onSegment(t, s.bx, s.by, lj)) cuts[j].push({ x: s.bx, y: s.by });
    }
  }

  // 3. Aristas elementales (sin duplicados).
  const pool = new PointPool(MERGE_EPS);
  const edgeKeys = new Set<string>();
  const from: number[] = [];
  segs.forEach((s, i) => {
    const rx = s.bx - s.ax;
    const ry = s.by - s.ay;
    const ids = cuts[i]
      .map((p) => ({ t: (p.x - s.ax) * rx + (p.y - s.ay) * ry, id: pool.get(p.x, p.y) }))
      .sort((a, b) => a.t - b.t)
      .map((entry) => entry.id);
    for (let k = 0; k + 1 < ids.length; k++) {
      const a = ids[k];
      const b = ids[k + 1];
      if (a === b) continue;
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      from.push(a, b);
    }
  });
  const { xs, ys } = pool;

  // 4. DCEL: semiaristas salientes de cada vértice ordenadas por ángulo.
  const outgoing: number[][] = xs.map(() => []);
  for (let h = 0; h < from.length; h++) outgoing[from[h]].push(h);
  const angle = (h: number) => {
    const a = from[h];
    const b = from[h ^ 1];
    return Math.atan2(ys[b] - ys[a], xs[b] - xs[a]);
  };
  const position = new Int32Array(from.length);
  for (const list of outgoing) {
    list.sort((h1, h2) => angle(h1) - angle(h2));
    list.forEach((h, i) => { position[h] = i; });
  }
  // La siguiente de u→v (cara a la izquierda) es la saliente de v inmediatamente en sentido horario de v→u.
  const next = from.map((_, h) => {
    const twin = h ^ 1;
    const list = outgoing[from[twin]];
    return list[(position[twin] - 1 + list.length) % list.length];
  });

  // Componentes conexas (unión-búsqueda sobre vértices).
  const parent = xs.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let h = 0; h < from.length; h += 2) parent[find(from[h])] = find(from[h + 1]);
  const component = xs.map((_, i) => find(i));

  // 5. Ciclos de caras con su área, punto de muestra y cobertura.
  const cycleOf = new Array<number>(from.length).fill(-1);
  const cycles: Arrangement['cycles'] = [];
  for (let h0 = 0; h0 < from.length; h0++) {
    if (cycleOf[h0] !== -1) continue;
    const edges: number[] = [];
    let h = h0;
    let guard = 0;
    while (cycleOf[h] === -1 && guard++ <= from.length) {
      cycleOf[h] = cycles.length;
      edges.push(h);
      h = next[h];
    }
    const ring = edges.map((e) => ({ x: xs[from[e]], y: ys[from[e]] }));
    // Muestra junto al punto medio de la arista más larga, desplazada hacia su izquierda (dentro de la cara).
    let best = edges[0];
    let bestLen = -1;
    for (const e of edges) {
      const len = Math.hypot(xs[from[e ^ 1]] - xs[from[e]], ys[from[e ^ 1]] - ys[from[e]]);
      if (len > bestLen) { bestLen = len; best = e; }
    }
    const ax = xs[from[best]], ay = ys[from[best]], bx = xs[from[best ^ 1]], by = ys[from[best ^ 1]];
    const len = Math.max(bestLen, 1e-12);
    const offset = Math.min(SAMPLE_OFFSET, len * 0.25);
    const sample = { x: (ax + bx) / 2 - ((by - ay) / len) * offset, y: (ay + by) / 2 + ((bx - ax) / len) * offset };
    const coverage = shapes.map((rings, i) => (pointInShape(sample, rings) ? i : -1)).filter((i) => i >= 0);
    cycles.push({ edges, area: ringArea(ring), ring, sample, coverage });
  }
  return { xs, ys, from, next, cycleOf, cycles, component };
}

// ------------------------------------------------------------------ operaciones

function predicate(op: Exclude<BooleanOp, 'divide'>, count: number): (coverage: number[]) => boolean {
  switch (op) {
    case 'union': return (c) => c.length > 0;
    case 'intersect': return (c) => c.length === count;
    case 'subtract': return (c) => c.length === 1 && c[0] === 0;
    case 'exclude': return (c) => c.length % 2 === 1;
  }
}

/** Agrupa anillos exteriores (A > 0) con los agujeros (A < 0) que caen dentro, eligiendo el exterior más pequeño. */
function nestHoles(outers: { ring: Ring; area: number; sources: number[]; component?: number }[], holes: { ring: Ring; sample: Vertex; component?: number }[]): BooleanPiece[] {
  const pieces: BooleanPiece[] = outers.map((o) => ({ outer: o.ring, holes: [], sources: o.sources }));
  for (const hole of holes) {
    let target = -1;
    let targetArea = Infinity;
    outers.forEach((o, i) => {
      if (hole.component !== undefined && o.component === hole.component) return;
      if (o.area < targetArea && pointInRing(hole.sample, o.ring)) {
        target = i;
        targetArea = o.area;
      }
    });
    if (target >= 0) pieces[target].holes.push(hole.ring);
  }
  return pieces;
}

/**
 * Aplica una operación booleana a varias figuras (cada una, lista de anillos con regla par-impar), en el orden de
 * apilamiento: la figura 0 es la del fondo. `subtract` le resta a la figura 0 todas las demás. Devuelve las piezas
 * resultantes (vacío si la operación no produce área, p. ej. una intersección de figuras que no se tocan).
 */
export function booleanOp(input: Ring[][], op: BooleanOp, tolerance = SIMPLIFY_TOLERANCE): BooleanPiece[] {
  const shapes = input.map((rings) => rings.map(cleanRing).filter((r): r is Ring => !!r));
  if (shapes.filter((rings) => rings.length).length === 0) return [];
  const arr = buildArrangement(shapes);
  const minArea = 1e-6;
  let pieces: BooleanPiece[];

  if (op === 'divide') {
    const outers = arr.cycles
      .filter((c) => c.area > minArea && c.coverage.length)
      .map((c) => ({ ring: c.ring, area: c.area, sources: c.coverage, component: arr.component[arr.from[c.edges[0]]] }));
    const holes = arr.cycles
      .filter((c) => c.area < -minArea)
      .map((c) => ({ ring: c.ring, sample: c.sample, component: arr.component[arr.from[c.edges[0]]] }));
    pieces = nestHoles(outers, holes);
  } else {
    const pred = predicate(op, shapes.length);
    const selected = arr.cycles.map((c) => pred(c.coverage));
    const keep = (h: number) => selected[arr.cycleOf[h]] && !selected[arr.cycleOf[h ^ 1]];
    const used = new Uint8Array(arr.from.length);
    const rings: { ring: Ring; area: number; sample: Vertex }[] = [];
    for (let h0 = 0; h0 < arr.from.length; h0++) {
      if (used[h0] || !keep(h0)) continue;
      const ring: Ring = [];
      let h = h0;
      let guard = 0;
      while (!used[h] && guard++ <= arr.from.length) {
        used[h] = 1;
        ring.push({ x: arr.xs[arr.from[h]], y: arr.ys[arr.from[h]] });
        // Gira alrededor del vértice destino hasta la siguiente semiarista conservada.
        let candidate = arr.next[h];
        let spin = 0;
        while (!keep(candidate) && spin++ <= arr.from.length) candidate = arr.next[candidate ^ 1];
        h = candidate;
      }
      const area = ringArea(ring);
      if (Math.abs(area) <= minArea) continue;
      const a = ring[0], b = ring[1];
      const len = Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1e-12);
      const offset = Math.min(SAMPLE_OFFSET, len * 0.25);
      rings.push({ ring, area, sample: { x: (a.x + b.x) / 2 - ((b.y - a.y) / len) * offset, y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * offset } });
    }
    const outers = rings.filter((r) => r.area > 0).map((r) => ({ ...r, sources: [] as number[] }));
    pieces = nestHoles(outers, rings.filter((r) => r.area < 0));
    // Figuras que cubren cada pieza (para heredar estilos): las que contienen un punto interior.
    for (const piece of pieces) {
      const inner = interiorPoint(piece.outer);
      piece.sources = shapes.map((rings, i) => (pointInShape(inner, rings) ? i : -1)).filter((i) => i >= 0);
    }
  }

  return pieces
    .map((piece) => ({
      outer: simplifyRing(piece.outer, tolerance),
      holes: piece.holes.map((h) => simplifyRing(h, tolerance)).filter((h) => h.length >= 3 && Math.abs(ringArea(h)) > minArea),
      sources: piece.sources,
    }))
    .filter((piece) => piece.outer.length >= 3 && ringArea(piece.outer) > minArea);
}

/** Punto interior de un anillo con A > 0 (junto a su arista más larga, desplazado a la izquierda). */
function interiorPoint(ring: Ring): Vertex {
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) { bestLen = len; best = i; }
  }
  const a = ring[best], b = ring[(best + 1) % ring.length];
  const len = Math.max(bestLen, 1e-12);
  const offset = Math.min(SAMPLE_OFFSET, len * 0.25);
  return { x: (a.x + b.x) / 2 - ((b.y - a.y) / len) * offset, y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * offset };
}

// ------------------------------------------------------------------ limpieza de vértices

function pointLineDistance(p: Vertex, a: Vertex, b: Vertex) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(cross(b.x - a.x, b.y - a.y, p.x - a.x, p.y - a.y)) / len;
}

function douglasPeucker(points: Vertex[], tolerance: number): Vertex[] {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let max = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = pointLineDistance(points[i], points[a], points[b]);
      if (d > max) { max = d; at = i; }
    }
    if (at > 0 && max > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Simplifica un anillo cerrado: quita vértices repetidos y colineales y aplica Douglas-Peucker suave (`tolerance`
 * px). Conserva la orientación y, si la simplificación lo degenerara, devuelve el anillo solo sin colineales.
 */
export function simplifyRing(ring: Ring, tolerance = SIMPLIFY_TOLERANCE): Ring {
  // Repetidos y colineales exactos.
  let pts: Ring = [];
  for (const p of ring) {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1e-6) pts.push(p);
  }
  while (pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 1e-6) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    const out: Ring = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = out.length ? out[out.length - 1] : pts[pts.length - 1];
      const next = pts[(i + 1) % pts.length];
      if (pointLineDistance(pts[i], prev, next) < 1e-6 && Math.hypot(next.x - prev.x, next.y - prev.y) > 1e-9) { changed = true; continue; }
      out.push(pts[i]);
    }
    pts = out;
  }
  if (pts.length <= 3 || tolerance <= 0) return pts;
  // Douglas-Peucker cerrado: se parte el anillo en el vértice más alejado del primero.
  let far = 0, farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > farD) { farD = d; far = i; }
  }
  const a = douglasPeucker(pts.slice(0, far + 1), tolerance);
  const b = douglasPeucker([...pts.slice(far), pts[0]], tolerance);
  const simplified = [...a, ...b.slice(1, -1)];
  const original = Math.abs(ringArea(pts));
  return simplified.length >= 3 && Math.abs(ringArea(simplified)) > original * 0.5 ? simplified : pts;
}

// ------------------------------------------------------------------ piezas con agujeros → un solo contorno

function segmentsCross(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
  const d1 = cross(b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y);
  const d2 = cross(b.x - a.x, b.y - a.y, d.x - a.x, d.y - a.y);
  const d3 = cross(d.x - c.x, d.y - c.y, a.x - c.x, a.y - c.y);
  const d4 = cross(d.x - c.x, d.y - c.y, b.x - c.x, b.y - c.y);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

/**
 * Une los agujeros al contorno exterior con puentes de ancho cero («ojo de cerradura»), de modo que la pieza se
 * representa con un único trazado cerrado. Como los agujeros giran en sentido contrario al exterior, el relleno
 * (`nonzero` o `evenodd`) deja el hueco vacío, tanto en el editor como en Manim.
 */
export function bridgeHoles(piece: Pick<BooleanPiece, 'outer' | 'holes'>): Ring {
  let ring = piece.outer.slice();
  const pending = piece.holes.map((h) => (ringArea(h) > 0 ? h.slice().reverse() : h.slice()));
  // De derecha a izquierda, para que cada puente vea el contorno ya fusionado.
  pending.sort((h1, h2) => Math.max(...h2.map((p) => p.x)) - Math.max(...h1.map((p) => p.x)));
  pending.forEach((hole, index) => {
    const others = pending.slice(index + 1);
    let mi = 0;
    hole.forEach((p, i) => { if (p.x > hole[mi].x) mi = i; });
    const m = hole[mi];
    const candidates = ring.map((p, i) => ({ i, d: Math.hypot(p.x - m.x, p.y - m.y) })).sort((a, b) => a.d - b.d);
    const blocked = (p: Vertex) => {
      const test = (r: Ring) => r.some((a, k) => segmentsCross(m, p, a, r[(k + 1) % r.length]));
      return test(ring) || test(hole) || others.some(test);
    };
    const pick = candidates.find(({ i }) => !blocked(ring[i])) ?? candidates[0];
    const p = ring[pick.i];
    const loop = [...hole.slice(mi), ...hole.slice(0, mi), m];
    ring = [...ring.slice(0, pick.i + 1), ...loop, p, ...ring.slice(pick.i + 1)];
  });
  return ring;
}
