/**
 * Ángulos (interiores, exteriores con prolongación y rectos) y etiquetas LaTeX de figuras planas. Trabaja en las
 * coordenadas locales de la caja de la figura (x a la derecha, y hacia abajo), así que las marcas la acompañan al
 * moverla, escalarla o girarla. El SVG reutiliza los atributos `data-solid-*` de `solids3d` para que el runtime las
 * anime igual que las de un sólido.
 */
import { SOLID_LIMITS, type ShapeAngle2D, type ShapeLabel2D, type ShapeMarks, type VectorGeometry, type Vertex } from '../types';
import { RIGHT_ANGLE_SIDE, cleanTex, ensureLatex, latexEntry, latexSize } from './solids3d';
import { vectorSvg } from './vector';

const RIGHT_TOLERANCE = 0.5;
const EPS = 1e-6;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export const SHAPE_EXTENSION_LIMITS = { min: 5, max: 2000 } as const;

export const emptyMarks = (): ShapeMarks => ({ angles: [], labels: [], labelSize: 28, labelColor: '#FFFFFF' });

/** Figuras que admiten etiquetas; solo las cerradas (rectángulo y polígono) admiten ángulos. */
export const supportsMarks = (vector: VectorGeometry | undefined) =>
  !!vector && ['rectangle', 'polygon', 'line', 'arrow'].includes(vector.tool);
export const isClosedShape = (vector: VectorGeometry) => vector.tool === 'rectangle' || vector.tool === 'polygon';

/** Vértices en coordenadas locales de la caja, en el mismo orden que dibuja `vectorSvg`. */
export function shapeVertices(vector: VectorGeometry, width: number, height: number): Vertex[] {
  if (vector.tool === 'polygon') return vector.vertices ?? [];
  if (vector.tool === 'rectangle') return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  if (vector.tool !== 'line' && vector.tool !== 'arrow') return [];
  const { reverseX, reverseY } = vector;
  return vector.endpoints ?? [
    { x: width <= 1 ? 0.5 : reverseX ? width : 0, y: height <= 1 ? 0.5 : reverseY ? height : 0 },
    { x: width <= 1 ? 0.5 : reverseX ? 0 : width, y: height <= 1 ? 0.5 : reverseY ? 0 : height },
  ];
}

/** Área con signo (fórmula del cordón). Con y hacia abajo, positiva = vértices en sentido horario en pantalla. */
export function signedArea(points: readonly Vertex[]): number {
  return points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0) / 2;
}

export const vertexName = (i: number) => String.fromCharCode(65 + i);
export const sideName = (i: number, count: number) => `${vertexName(i)}${vertexName((i + 1) % count)}`;

const add = (a: Vertex, b: Vertex, k = 1): Vertex => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const minus = (a: Vertex, b: Vertex): Vertex => ({ x: a.x - b.x, y: a.y - b.y });
const unit = (v: Vertex, fallback: Vertex = { x: 0, y: -1 }): Vertex => {
  const l = Math.hypot(v.x, v.y);
  return l > EPS ? { x: v.x / l, y: v.y / l } : fallback;
};
const dirOf = (angle: number): Vertex => ({ x: Math.cos(angle), y: Math.sin(angle) });
const turn = (angle: number) => ((angle % TAU) + TAU) % TAU;

/** Nombre legible de un sub-elemento para el Timeline: `Ángulo 1 (A)`, `Lado AB`, `Vértice C`. */
export function shapeSubName(vector: VectorGeometry | undefined, sub: { kind: 'angle' | 'label'; id: string }): string {
  if (sub.kind === 'angle') {
    const index = vector?.marks?.angles.findIndex((a) => a.id === sub.id) ?? -1;
    return index < 0 ? `Ángulo ${sub.id}` : `Ángulo ${index + 1} (${vertexName(vector!.marks!.angles[index].vertex)})`;
  }
  const [kind, raw] = sub.id.split(':');
  const i = Number(raw);
  if (kind === 'vertex') return `Vértice ${vertexName(i)}`;
  const count = vector?.tool === 'polygon' ? vector.vertices?.length ?? i + 2 : vector?.tool === 'rectangle' ? 4 : 2;
  return `Lado ${sideName(i, count)}`;
}

export interface AngleGeometry {
  vertex: Vertex;
  /** El arco va de `start` a `start + sweep` (radianes, en el sentido positivo de `atan2` con y hacia abajo). */
  start: number;
  sweep: number;
  degrees: number;
  /** Ángulo interior real del vértice (mayor que 180° en un vértice cóncavo). */
  interior: number;
  concave: boolean;
  /** Prolongación del ángulo exterior: `[V, A']`. */
  extension: [Vertex, Vertex] | null;
  radius: number;
}

/** `null` si la figura no tiene ese vértice o alguno de sus lados mide cero. */
export function angleGeometry(points: readonly Vertex[], angle: Pick<ShapeAngle2D, 'vertex' | 'mode' | 'flip' | 'radius' | 'extension'>): AngleGeometry | null {
  const count = points.length;
  const vertex = points[angle.vertex];
  if (count < 3 || !vertex) return null;
  const prev = minus(points[(angle.vertex + count - 1) % count], vertex);
  const next = minus(points[(angle.vertex + 1) % count], vertex);
  const lp = Math.hypot(prev.x, prev.y);
  const ln = Math.hypot(next.x, next.y);
  if (lp < EPS || ln < EPS) return null;
  const toPrev = Math.atan2(prev.y, prev.x);
  const toNext = Math.atan2(next.y, next.x);
  // La orientación decide desde qué lado se barre para quedar siempre por dentro.
  const clockwise = signedArea(points) >= 0;
  const inStart = clockwise ? toNext : toPrev;
  const inSweep = turn((clockwise ? toPrev : toNext) - inStart);
  const interior = inSweep / DEG;
  const radius = Math.max(0, Math.min(angle.radius, lp, ln));
  const base = { vertex, interior, concave: interior > 180 + 1e-6, radius };
  if (angle.mode === 'interior') return { ...base, start: inStart, sweep: inSweep, degrees: interior, extension: null };
  const from = angle.flip ? next : prev;
  const other = angle.flip ? toPrev : toNext;
  const out = unit({ x: -from.x, y: -from.y });
  const outAngle = Math.atan2(out.y, out.x);
  // El arco menor entre la prolongación y el otro lado mide |180° − interior|.
  let delta = turn(other - outAngle);
  if (delta > Math.PI) delta -= TAU;
  const sweep = Math.abs(delta);
  return {
    ...base, start: delta >= 0 ? outAngle : other, sweep, degrees: sweep / DEG,
    extension: [vertex, add(vertex, out, angle.extension)],
  };
}

export const isRightMark = (angle: Pick<ShapeAngle2D, 'rightAngle'>, g: Pick<AngleGeometry, 'degrees'>) =>
  angle.rightAngle ?? Math.abs(g.degrees - 90) <= RIGHT_TOLERANCE;

const degreesTex = (degrees: number) => `${Math.round(degrees * 10) / 10}^{\\circ}`;
export function shapeAngleTex(angle: Pick<ShapeAngle2D, 'label' | 'showValue'>, degrees: number): string {
  const label = angle.label.trim();
  if (!angle.showValue) return cleanTex(label);
  return cleanTex(label ? `${label} = ${degreesTex(degrees)}` : degreesTex(degrees));
}

export interface ShapeBillboard {
  part: string;
  tex: string;
  color: string;
  /** Centro y tamaño del cartel (px del objeto). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Lado etiquetado, para resaltarlo con `Indicate`. */
  ends?: [Vertex, Vertex];
}
export interface ShapeAngleMark extends AngleGeometry {
  id: string;
  color: string;
  width: number;
  dashed: boolean;
  right: boolean;
}

/**
 * Geometría de todas las marcas. `rotation` es el giro del objeto: los carteles se mantienen derechos en pantalla y su
 * separación se mide con ese giro.
 */
export function shapeAnnotations(vector: VectorGeometry, width: number, height: number, rotation = 0): { angles: ShapeAngleMark[]; labels: ShapeBillboard[] } {
  const result: { angles: ShapeAngleMark[]; labels: ShapeBillboard[] } = { angles: [], labels: [] };
  const marks = vector.marks;
  if (!marks || !supportsMarks(vector)) return result;
  const points = shapeVertices(vector, width, height);
  const count = points.length;
  const closed = isClosedShape(vector);
  const cos = Math.cos(rotation * DEG);
  const sin = Math.sin(rotation * DEG);
  /** Cartel desplazado desde `from` en `dir` hasta que su caja (derecha en pantalla) quede a `gap` px. */
  const billboard = (part: string, tex: string, color: string, from: Vertex, dir: Vertex, gap: number, ends?: [Vertex, Vertex]) => {
    const box = latexSize(tex, marks.labelSize);
    const screen = { x: dir.x * cos - dir.y * sin, y: dir.x * sin + dir.y * cos };
    const at = add(from, dir, gap + (Math.abs(screen.x) * box.w + Math.abs(screen.y) * box.h) / 2);
    result.labels.push({ part, tex, color, x: at.x, y: at.y, ...box, ...(ends ? { ends } : {}) });
  };

  const orientation = closed && signedArea(points) < 0 ? -1 : 1;
  for (const label of marks.labels) {
    const [kind, raw] = label.target.split(':');
    const i = Number(raw);
    const tex = cleanTex(label.tex);
    const a = points[i];
    if (!tex || !a) continue;
    const part = `label:${label.target}`;
    if (kind === 'side') {
      if (!closed && i !== 0) continue;
      const b = points[(i + 1) % count];
      const t = unit(minus(b, a), { x: 1, y: 0 });
      let normal = { x: t.y * orientation, y: -t.x * orientation };
      // Línea suelta: no hay «fuera», así que el texto va por encima (o a la izquierda si es vertical).
      if (!closed && (normal.y > EPS || (Math.abs(normal.y) <= EPS && normal.x > 0))) normal = { x: -normal.x, y: -normal.y };
      billboard(part, tex, marks.labelColor, add(a, minus(b, a), 0.5), normal, label.offset, [a, b]);
    } else if (closed) {
      const g = angleGeometry(points, { vertex: i, mode: 'interior', flip: false, radius: 0, extension: 0 });
      const out = g ? dirOf(g.start + g.sweep / 2 + Math.PI) : { x: 0, y: -1 };
      billboard(part, tex, marks.labelColor, a, out, label.offset);
    } else {
      billboard(part, tex, marks.labelColor, a, unit(minus(a, points[1 - i] ?? a)), label.offset);
    }
  }

  if (!closed) return result;
  for (const angle of marks.angles) {
    const g = angleGeometry(points, angle);
    if (!g) continue;
    const right = isRightMark(angle, g);
    result.angles.push({ ...g, id: angle.id, color: angle.color, width: angle.width, dashed: angle.dashed, right });
    const tex = shapeAngleTex(angle, g.degrees);
    if (!tex) continue;
    const middle = dirOf(g.start + g.sweep / 2);
    const reach = right ? Math.hypot(...Object.values(add(dirOf(g.start), dirOf(g.start + g.sweep)))) * g.radius * RIGHT_ANGLE_SIDE : g.radius;
    billboard(`angle:${angle.id}`, tex, angle.color, add(g.vertex, middle, reach), middle, angle.offset);
  }
  return result;
}

const num = (v: number) => (Math.round(v * 1000) / 1000).toString();
const pt = (p: Vertex) => `${num(p.x)} ${num(p.y)}`;
const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Arco o cuadradito de esquina; cadena vacía si el ángulo es nulo. */
export function angleMarkPath(g: Pick<ShapeAngleMark, 'vertex' | 'start' | 'sweep' | 'radius' | 'right'>): string {
  if (g.sweep < 1e-4 || g.radius <= 0) return '';
  const u = dirOf(g.start);
  const v = dirOf(g.start + g.sweep);
  if (g.right) {
    const s = g.radius * RIGHT_ANGLE_SIDE;
    const a = add(g.vertex, u, s);
    return `M${pt(a)} L${pt(add(a, v, s))} L${pt(add(g.vertex, v, s))}`;
  }
  const r = num(g.radius);
  return `M${pt(add(g.vertex, u, g.radius))} A${r} ${r} 0 ${g.sweep > Math.PI ? 1 : 0} 1 ${pt(add(g.vertex, v, g.radius))}`;
}

function marksSvg(vector: VectorGeometry, width: number, height: number, rotation: number): string {
  const { angles, labels } = shapeAnnotations(vector, width, height, rotation);
  const owner = (part: string) => `data-solid-part="${escapeXml(part)}"`;
  const stroke = (color: string, w: number) => `fill="none" stroke="${escapeXml(color)}" stroke-width="${num(w)}" stroke-linecap="round" stroke-linejoin="round"`;
  const extensions = angles.filter((a) => a.extension).map((a) => {
    const w = Math.max(1, a.width * 0.8);
    const dash = `${num(Math.max(4, w * 3.5))} ${num(Math.max(3, w * 2.8))}`;
    return `<path data-solid-edge="aux" ${owner(`angle:${a.id}`)} d="M${pt(a.extension![0])} L${pt(a.extension![1])}" ${stroke(a.color, w)}${a.dashed ? ` stroke-dasharray="${dash}" data-mm-dash="${dash}"` : ''}/>`;
  });
  const highlights = labels.filter((label) => label.ends).map((label) =>
    `<path data-solid-highlight="" ${owner(label.part)} d="M${pt(label.ends![0])} L${pt(label.ends![1])}" ${stroke(label.color, 4)} stroke-opacity="0"/>`);
  const arcs = angles.map((a) => ({ a, d: angleMarkPath(a) })).filter(({ d }) => d).map(({ a, d }) =>
    `<path data-solid-edge="angle" ${owner(`angle:${a.id}`)} d="${d}" ${stroke(a.color, a.width)}/>`);
  const size = vector.marks?.labelSize ?? 28;
  const texts = labels.map((label) => {
    const entry = latexEntry(label.tex);
    const center = `data-solid-center="${num(label.x)} ${num(label.y)}"`;
    const upright = rotation ? `rotate(${num(-rotation)} ${num(label.x)} ${num(label.y)}) ` : '';
    const color = escapeXml(label.color);
    if (!entry) {
      return `<text data-solid-label="" ${owner(label.part)} ${center} x="${num(label.x)}" y="${num(label.y)}"${upright ? ` transform="${upright.trim()}"` : ''} text-anchor="middle" dominant-baseline="central" font-family="serif" font-style="italic" font-size="${num(size)}" fill="${color}">${escapeXml(label.tex)}</text>`;
    }
    const [vx, vy, vw] = entry.vb;
    const scale = Number((label.w / vw).toPrecision(6));
    return `<g data-solid-label="" ${owner(label.part)} ${center} data-solid-scale="${scale}" color="${color}" transform="${upright}translate(${num(label.x - label.w / 2)} ${num(label.y - label.h / 2)}) scale(${scale}) translate(${num(-vx)} ${num(-vy)})">${entry.inner}</g>`;
  });
  const content = [...extensions, ...highlights, ...arcs, ...texts].join('');
  return content ? `<g data-name="Ángulos y etiquetas" data-shape-marks="" data-solid-annotations="">${content}</g>` : '';
}

/** `vectorSvg` con la capa de ángulos y etiquetas delante de la figura. */
export function shapeSvg(vector: VectorGeometry, width: number, height: number, rotation = 0): string {
  const base = vectorSvg(vector, width, height);
  const layer = marksSvg(vector, width, height, rotation);
  if (!layer) return base;
  const end = base.lastIndexOf('</svg>');
  return base.slice(0, end) + layer + base.slice(end);
}

export const hasMarks = (vector: VectorGeometry | undefined) => !!(vector?.marks?.angles.length || vector?.marks?.labels.length);

export function ensureShapeLatex(vector: VectorGeometry, width: number, height: number): Promise<boolean> {
  return ensureLatex([...new Set(shapeAnnotations(vector, width, height).labels.map((label) => label.tex))]);
}

export function newShapeAngle(marks: ShapeMarks, vertex = 0): ShapeAngle2D {
  let n = 1;
  while (marks.angles.some((a) => a.id === `ang${n}`)) n += 1;
  return {
    id: `ang${n}`, vertex, mode: 'interior', flip: false, dashed: true, extension: 90, radius: 40,
    color: '#FFD166', width: 3, label: '', showValue: true, offset: 8,
  };
}

/** Crea, modifica o (con LaTeX vacío) quita la etiqueta de un lado o vértice. */
export function withShapeLabel(labels: ShapeLabel2D[], target: string, change: Partial<Omit<ShapeLabel2D, 'target'>>): ShapeLabel2D[] {
  const found = labels.find((l) => l.target === target);
  const next = { target, tex: '', offset: 10, ...found, ...change };
  if (!next.tex.trim()) return labels.filter((l) => l.target !== target);
  return found ? labels.map((l) => (l === found ? next : l)) : [...labels, next];
}

/** Recorta los valores de un archivo abierto a los límites del editor. */
export function normalizeMarks(input: Partial<ShapeMarks>): ShapeMarks {
  const clamp = (v: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, v));
  const base = emptyMarks();
  return {
    angles: (input.angles ?? []).slice(0, SOLID_LIMITS.angles).map((a) => ({
      ...a,
      radius: clamp(a.radius, SOLID_LIMITS.angleRadius),
      width: clamp(a.width, SOLID_LIMITS.angleWidth),
      offset: clamp(a.offset, SOLID_LIMITS.labelOffset),
      extension: clamp(a.extension, SHAPE_EXTENSION_LIMITS),
    })),
    labels: (input.labels ?? []).slice(0, SOLID_LIMITS.labels),
    labelSize: clamp(input.labelSize ?? base.labelSize, SOLID_LIMITS.labelSize),
    labelColor: input.labelColor ?? base.labelColor,
  };
}
