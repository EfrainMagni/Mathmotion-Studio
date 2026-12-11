/**
 * Sólidos 3D en SVG puro: caja, cilindro, cono, esfera y pirámide.
 *
 * Proyección **ortográfica** con la misma convención de profundidad que `project3D` (cartesianPlane): x a la derecha,
 * y hacia arriba y z hacia la cámara (mayor = más cerca). Al ser ortográfica, las siluetas de las superficies curvas
 * se calculan de forma exacta: una generatriz es de contorno donde la normal es perpendicular a la visual.
 *
 * Módulo puro: el SVG es una función de la geometría, los ángulos y la caché de fórmulas. Solo `ensureSolidLatex`
 * usa el DOM y MathJax (importado bajo demanda).
 */
import {
  SOLID_BASE_SIDES, SOLID_DEFAULTS, SOLID_LIMITS, SOLID_TYPES, rotate3dSpecOf,
  type Clip, type SolidAngle3D, type SolidGeometry, type SolidLabel, type SolidPointRef, indicateSpecOf, solidSubElementOf,
} from '../types';

export interface Vec3 { x: number; y: number; z: number }
export interface SolidAngles { rotX: number; rotY: number; rotZ: number }
export type Matrix3 = [Vec3, Vec3, Vec3];

/** Cara proyectada (coordenadas de vista, centradas en el sólido). `shade` modula la opacidad del relleno. */
export interface SolidFace { points: Vec3[]; front: boolean; depth: number; shade: number; id?: string }
/** Arista o arco: `silhouette` = generatriz o contorno; `guide` = ecuador y meridianos de la esfera. */
export interface SolidEdge { points: Vec3[]; hidden: boolean; kind: 'edge' | 'rim' | 'silhouette' | 'guide' }
export interface SolidMesh { faces: SolidFace[]; edges: SolidEdge[] }

const RAD = Math.PI / 180;
const EPS = 1e-9;
/** Segmentos de una vuelta completa en las curvas. */
const CIRCLE_STEPS = 96;
/** Meridianos de la esfera (grados alrededor del eje vertical). */
const MERIDIANS = [0, 60, 120];
const LIGHT: Vec3 = { x: -0.42, y: 0.6, z: 0.68 };

const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
/** Ángulo equivalente en (−180, 180]. */
export const wrapAngle = (v: number) => {
  if (v >= -180 && v <= 180) return v;
  const m = ((v % 360) + 360) % 360;
  return m > 180 ? m - 360 : m;
};

/** Geometría completa y saneada (valores no finitos o fuera de rango → por defecto o recortados). */
export function normalizeSolid(input: Partial<SolidGeometry> = {}): SolidGeometry {
  const dflt = SOLID_DEFAULTS;
  const size = (v: unknown, d: number) => clamp(finite(v, d), SOLID_LIMITS.size.min, SOLID_LIMITS.size.max);
  const angle = (v: unknown, d: number) => wrapAngle(finite(v, d));
  const color = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v : d);
  const type = SOLID_TYPES.some((entry) => entry.id === input.type) ? input.type! : dflt.type;
  const sides = (SOLID_BASE_SIDES as readonly number[]).includes(input.sides as number) ? input.sides! : dflt.sides;
  const solid: SolidGeometry = {
    type, sides,
    w: size(input.w, dflt.w), d: size(input.d, dflt.d), h: size(input.h, dflt.h), r: size(input.r, dflt.r),
    rotX: angle(input.rotX, dflt.rotX), rotY: angle(input.rotY, dflt.rotY), rotZ: angle(input.rotZ, dflt.rotZ),
    fill: color(input.fill, dflt.fill), fillOpacity: clamp(finite(input.fillOpacity, dflt.fillOpacity), 0, 1),
    stroke: color(input.stroke, dflt.stroke),
    strokeWidth: clamp(finite(input.strokeWidth, dflt.strokeWidth), SOLID_LIMITS.strokeWidth.min, SOLID_LIMITS.strokeWidth.max),
    dashedHiddenEdges: typeof input.dashedHiddenEdges === 'boolean' ? input.dashedHiddenEdges : dflt.dashedHiddenEdges,
    angles: [], labels: [], faceColors: {},
    labelSize: clamp(finite(input.labelSize, dflt.labelSize), SOLID_LIMITS.labelSize.min, SOLID_LIMITS.labelSize.max),
  };
  for (const { id } of solidFaces(solid)) {
    const own = input.faceColors?.[id];
    if (typeof own === 'string' && HEX.test(own)) solid.faceColors[id] = own;
  }
  // Se descarta lo que apunta a puntos o dimensiones que este sólido no tiene (p. ej. al cambiar de tipo).
  const refs = new Set(solidPointRefs(solid).map((entry) => entry.ref));
  const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, SOLID_LIMITS.tex) : '');
  const offset = (v: unknown) => clamp(finite(v, DEFAULT_OFFSET), SOLID_LIMITS.labelOffset.min, SOLID_LIMITS.labelOffset.max);
  const ids = new Set<string>();
  for (const item of Array.isArray(input.angles) ? input.angles : []) {
    if (solid.angles.length >= SOLID_LIMITS.angles) break;
    if (!item || ids.has(item.id) || ![item.vertex, item.a, item.b].every((ref) => refs.has(ref))) continue;
    if (item.a === item.vertex || item.b === item.vertex) continue;
    ids.add(item.id);
    solid.angles.push({
      id: item.id, vertex: item.vertex, a: item.a, b: item.b,
      radius: clamp(finite(item.radius, DEFAULT_RADIUS), SOLID_LIMITS.angleRadius.min, SOLID_LIMITS.angleRadius.max),
      color: color(item.color, DEFAULT_ANGLE_COLOR),
      width: clamp(finite(item.width, 3), SOLID_LIMITS.angleWidth.min, SOLID_LIMITS.angleWidth.max),
      ...(typeof item.rightAngle === 'boolean' ? { rightAngle: item.rightAngle } : {}),
      label: text(item.label), showValue: item.showValue === true, offset: offset(item.offset),
    });
  }
  const targets = new Set<string>();
  for (const item of Array.isArray(input.labels) ? input.labels : []) {
    if (solid.labels.length >= SOLID_LIMITS.labels) break;
    if (!item || targets.has(item.target) || !text(item.tex).trim() || !labelTarget(solid, item.target)) continue;
    targets.add(item.target);
    solid.labels.push({ target: item.target, tex: text(item.tex), offset: offset(item.offset) });
  }
  return solid;
}

/** Valores iniciales de cada tipo al insertarlo. */
export function newSolid(type: SolidGeometry['type']): SolidGeometry {
  const size: Partial<SolidGeometry> = type === 'cylinder' || type === 'cone' ? { r: 105, h: 260 }
    : type === 'pyramid' ? { r: 150, h: 240 } : type === 'sphere' ? { r: 140 } : {};
  return normalizeSolid({ ...size, type });
}

/** Matriz `Rz · Rx · Ry`: columnas = imágenes de los ejes del modelo. */
export function rotationMatrix({ rotX, rotY, rotZ }: SolidAngles): Matrix3 {
  const turn = (v: Vec3): Vec3 => {
    const cy = Math.cos(rotY * RAD), sy = Math.sin(rotY * RAD);
    const a = { x: v.x * cy + v.z * sy, y: v.y, z: -v.x * sy + v.z * cy };
    const cx = Math.cos(rotX * RAD), sx = Math.sin(rotX * RAD);
    const b = { x: a.x, y: a.y * cx - a.z * sx, z: a.y * sx + a.z * cx };
    const cz = Math.cos(rotZ * RAD), sz = Math.sin(rotZ * RAD);
    return { x: b.x * cz - b.y * sz, y: b.x * sz + b.y * cz, z: b.z };
  };
  return [turn({ x: 1, y: 0, z: 0 }), turn({ x: 0, y: 1, z: 0 }), turn({ x: 0, y: 0, z: 1 })];
}

const apply = (m: Matrix3, x: number, y: number, z: number): Vec3 => ({
  x: m[0].x * x + m[1].x * y + m[2].x * z,
  y: m[0].y * x + m[1].y * y + m[2].y * z,
  z: m[0].z * x + m[1].z * y + m[2].z * z,
});

const meanDepth = (points: Vec3[]) => points.reduce((sum, p) => sum + p.z, 0) / Math.max(1, points.length);

function shadeOf(normal: Vec3): number {
  const length = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const dot = (normal.x * LIGHT.x + normal.y * LIGHT.y + normal.z * LIGHT.z) / length;
  return 0.65 + 0.7 * Math.max(0, dot);
}

const face = (points: Vec3[], front: boolean, shade: number): SolidFace => ({ points, front, depth: meanDepth(points), shade: front ? shade : 0.45 });

/** Poliedro convexo: cada cara en sentido antihorario vista desde fuera. */
function polyhedron(vertices: Vec3[], loops: number[][]): SolidMesh {
  const faces = loops.map((loop) => {
    const [a, b, c] = loop.map((i) => vertices[i]);
    const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const v = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
    const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    return face(loop.map((i) => vertices[i]), normal.z > 1e-6, shadeOf(normal));
  });
  const edges = new Map<string, { a: number; b: number; front: boolean }>();
  loops.forEach((loop, f) => loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length];
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    const entry = edges.get(key) ?? { a, b, front: false };
    entry.front ||= faces[f].front;
    edges.set(key, entry);
  }));
  return { faces, edges: [...edges.values()].map(({ a, b, front }) => ({ points: [vertices[a], vertices[b]], hidden: !front, kind: 'edge' })) };
}

/** Vértices y caras (en el modelo, sin girar) de la caja y la pirámide; los usa también el exportador de Manim. */
export function solidPolyhedron(solid: SolidGeometry): { vertices: Vec3[]; faces: number[][] } | null {
  if (solid.type === 'box') {
    const x = solid.w / 2, y = solid.h / 2, z = solid.d / 2;
    const vertices = [-1, 1].flatMap((sz) => [-1, 1].flatMap((sy) => [-1, 1].map((sx) => ({ x: sx * x, y: sy * y, z: sz * z }))));
    // Índice = (z)·4 + (y)·2 + (x).
    return { vertices, faces: [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]] };
  }
  if (solid.type === 'pyramid') {
    const count = solid.sides;
    // Una arista de la base mira al frente (en la cuadrada, lados paralelos a los ejes).
    const base = Array.from({ length: count }, (_, i) => {
      const a = Math.PI / 2 - Math.PI / count + (2 * Math.PI * i) / count;
      return { x: solid.r * Math.cos(a), y: -solid.h / 2, z: solid.r * Math.sin(a) };
    });
    const apex = { x: 0, y: solid.h / 2, z: 0 };
    return {
      vertices: [...base, apex],
      faces: [base.map((_, i) => i), ...base.map((_, i) => [(i + 1) % count, i, count])],
    };
  }
  return null;
}

/** Caras de la caja en el orden de `solidPolyhedron`. */
const BOX_FACES = [['front', 'Frontal'], ['back', 'Trasera'], ['right', 'Derecha'], ['left', 'Izquierda'], ['top', 'Superior'], ['bottom', 'Inferior']];

/** Regiones de los sólidos curvos. */
const CURVED_FACES = {
  cylinder: [['top', 'Base superior'], ['bottom', 'Base inferior'], ['lateral', 'Superficie lateral (manto)']],
  cone: [['bottom', 'Base circular'], ['lateral', 'Manto cónico']],
  sphere: [['north', 'Hemisferio norte'], ['south', 'Hemisferio sur']],
};

/** Caras o regiones con identificador estable; en caja y pirámide, en el mismo orden que `solidPolyhedron`. */
export function solidFaces(solid: Pick<SolidGeometry, 'type' | 'sides'>): { id: string; name: string }[] {
  if (solid.type === 'box') return BOX_FACES.map(([id, name]) => ({ id, name }));
  if (solid.type !== 'pyramid') return CURVED_FACES[solid.type].map(([id, name]) => ({ id, name }));
  return [{ id: 'base', name: 'Base' }, ...Array.from({ length: solid.sides }, (_, i) => ({ id: `side-${i}`, name: `Cara lateral ${i + 1}` }))];
}

// ------------------------------------------------------------------ puntos, dimensiones y presets

const DEFAULT_RADIUS = 45;
const DEFAULT_OFFSET = 8;
const DEFAULT_ANGLE_COLOR = '#FFD166';
/** Tolerancia (grados) del ángulo recto automático. */
const RIGHT_TOLERANCE = 0.5;

export interface SolidPoint { ref: SolidPointRef; label: string; at: Vec3 }

/** Aristas reales de la caja y la pirámide como pares de índices `[menor, mayor]`. */
export function solidEdgePairs(solid: SolidGeometry): [number, number][] {
  const model = solidPolyhedron(solid);
  if (!model) return [];
  const pairs = new Map<string, [number, number]>();
  for (const loop of model.faces) loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length];
    const pair: [number, number] = a < b ? [a, b] : [b, a];
    pairs.set(pair.join('-'), pair);
  });
  return [...pairs.values()];
}

/** Nombre corto de un vértice: A, B, C… (el ápice de la pirámide es V). */
const vertexName = (solid: SolidGeometry, i: number) =>
  solid.type === 'pyramid' && i === solid.sides ? 'V' : String.fromCharCode(65 + i);

/** Puntos con nombre del sólido, en coordenadas del modelo (sin girar). */
export function solidPointRefs(solid: SolidGeometry): SolidPoint[] {
  const { type, h, r } = solid;
  const points: SolidPoint[] = [];
  const add = (ref: string, label: string, x: number, y: number, z: number) => points.push({ ref, label, at: { x, y, z } });
  const model = solidPolyhedron(solid);
  add('center', 'Centro', 0, 0, 0);
  if (model) {
    model.vertices.forEach((p, i) => add(`v${i}`, `Vértice ${vertexName(solid, i)}`, p.x, p.y, p.z));
    for (const [i, j] of solidEdgePairs(solid)) {
      const a = model.vertices[i], b = model.vertices[j];
      add(`m${i}-${j}`, `Punto medio ${vertexName(solid, i)}${vertexName(solid, j)}`, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    }
    const half = type === 'box' ? solid.h / 2 : h / 2;
    add('base', 'Centro de la base', 0, -half, 0);
    if (type === 'box') add('top', 'Centro de la tapa', 0, half, 0);
    return points;
  }
  const ys = type === 'sphere' ? 0 : -h / 2;
  const turns = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  turns.forEach(([c, s], i) => add(`rim${i}`, `${type === 'sphere' ? 'Ecuador' : 'Borde de la base'} ${i * 90}°`, r * c, ys, r * s));
  if (type === 'sphere') {
    add('top', 'Polo norte', 0, r, 0);
    add('base', 'Polo sur', 0, -r, 0);
    return points;
  }
  add('base', 'Centro de la base', 0, -h / 2, 0);
  if (type === 'cone') add('apex', 'Ápice', 0, h / 2, 0);
  else {
    add('top', 'Centro de la tapa', 0, h / 2, 0);
    turns.forEach(([c, s], i) => add(`top${i}`, `Borde de la tapa ${i * 90}°`, r * c, h / 2, r * s));
  }
  return points;
}

/** Dimensiones principales etiquetables: segmento `a`–`b`. */
export interface SolidDimension { key: string; label: string; a: SolidPointRef; b: SolidPointRef }

export function solidDimensions(solid: SolidGeometry): SolidDimension[] {
  const dim = (key: string, label: string, a: string, b: string): SolidDimension => ({ key, label, a, b });
  const n = solid.sides;
  switch (solid.type) {
    case 'box': return [dim('w', 'Ancho (w)', 'v4', 'v5'), dim('h', 'Alto (h)', 'v5', 'v7'), dim('d', 'Profundidad (d)', 'v1', 'v5'), dim('diag', 'Diagonal', 'v0', 'v7')];
    case 'pyramid': return [
      dim('a', 'Arista de la base', 'v0', 'v1'), dim('l', 'Arista lateral', 'v1', `v${n}`), dim('h', 'Altura (h)', 'base', `v${n}`),
      dim('r', 'Radio (r)', 'base', 'v1'), dim('ap', 'Apotema de la base', 'base', 'm0-1'), dim('g', 'Apotema lateral', 'm0-1', `v${n}`),
    ];
    case 'cylinder': return [dim('r', 'Radio (r)', 'base', 'rim0'), dim('h', 'Altura (h)', 'base', 'top'), dim('g', 'Generatriz (g)', 'rim0', 'top0')];
    case 'cone': return [dim('r', 'Radio (r)', 'base', 'rim0'), dim('h', 'Altura (h)', 'base', 'apex'), dim('g', 'Generatriz (g)', 'rim0', 'apex')];
    default: return [dim('r', 'Radio (r)', 'center', 'rim0')];
  }
}

export interface SolidAnglePreset { id: string; label: string; vertex: SolidPointRef; a: SolidPointRef; b: SolidPointRef }

export function solidAnglePresets(solid: SolidGeometry): SolidAnglePreset[] {
  const p = (id: string, label: string, vertex: string, a: string, b: string): SolidAnglePreset => ({ id, label, vertex, a, b });
  const apex = `v${solid.sides}`;
  switch (solid.type) {
    case 'box': return [
      p('diag-base', 'Diagonal con la base', 'v0', 'v5', 'v7'), p('diag-edge', 'Diagonal con una arista', 'v0', 'v1', 'v7'),
      p('edges', 'Entre aristas', 'v4', 'v5', 'v6'),
    ];
    case 'pyramid': return [
      p('lateral-base', 'Arista lateral con la base', 'v1', 'base', apex), p('face-base', 'Cara lateral con la base', 'm0-1', 'base', apex),
      p('apex', 'En el ápice, entre aristas', apex, 'v0', 'v1'), p('base-edges', 'Entre aristas de la base', 'v1', 'v0', 'v2'),
      p('height-base', 'Altura con la base', 'base', 'v1', apex),
    ];
    case 'cylinder': return [
      p('generatrix-base', 'Generatriz con la base', 'rim0', 'base', 'top0'), p('diagonal', 'Diagonal con la base', 'rim2', 'rim0', 'top0'),
      p('axis-radius', 'Eje con el radio', 'base', 'rim0', 'top'),
    ];
    case 'cone': return [
      p('generatrix-base', 'Generatriz con la base', 'rim0', 'base', 'apex'), p('half-apex', 'Semiángulo del vértice', 'apex', 'base', 'rim0'),
      p('aperture', 'Abertura del cono', 'apex', 'rim2', 'rim0'), p('axis-radius', 'Altura con el radio', 'base', 'rim0', 'apex'),
    ];
    default: return [p('radii', 'Entre radios', 'center', 'rim0', 'rim1'), p('radius-axis', 'Radio con el eje', 'center', 'rim0', 'top')];
  }
}

/** Ángulo nuevo (id libre) a partir de un preset. */
export function newSolidAngle(solid: SolidGeometry, preset: SolidAnglePreset = solidAnglePresets(solid)[0]): SolidAngle3D {
  let n = 1;
  while (solid.angles.some((entry) => entry.id === `ang${n}`)) n++;
  return {
    id: `ang${n}`, vertex: preset.vertex, a: preset.a, b: preset.b, radius: DEFAULT_RADIUS,
    color: DEFAULT_ANGLE_COLOR, width: 3, label: '', showValue: true, offset: DEFAULT_OFFSET,
  };
}

/** Añade, cambia o (con LaTeX vacío) quita la etiqueta de un destino. */
export function withSolidLabel(labels: SolidLabel[], target: string, change: Partial<Omit<SolidLabel, 'target'>>): SolidLabel[] {
  const found = labels.find((entry) => entry.target === target);
  const next = { target, tex: '', offset: DEFAULT_OFFSET, ...found, ...change };
  if (!next.tex.trim()) return labels.filter((entry) => entry.target !== target);
  return found ? labels.map((entry) => (entry === found ? next : entry)) : [...labels, next];
}

/** Extremos (o punto) al que apunta una etiqueta; `null` si el sólido no los tiene. */
function labelTarget(solid: SolidGeometry, target: string): { a: SolidPointRef; b?: SolidPointRef } | null {
  const [kind, key] = String(target).split(':');
  if (kind === 'dim') {
    const dim = solidDimensions(solid).find((entry) => entry.key === key);
    return dim ? { a: dim.a, b: dim.b } : null;
  }
  if (kind === 'edge') {
    const pair = solidEdgePairs(solid).find((entry) => entry.join('-') === key);
    return pair ? { a: `v${pair[0]}`, b: `v${pair[1]}` } : null;
  }
  return kind === 'point' && solidPointRefs(solid).some((entry) => entry.ref === key) ? { a: key } : null;
}

// ------------------------------------------------------------------ ángulos espaciales

const sub3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const along = (origin: Vec3, ...terms: [Vec3, number][]): Vec3 =>
  terms.reduce((p, [d, k]) => ({ x: p.x + d.x * k, y: p.y + d.y * k, z: p.z + d.z * k }), origin);
const dot3 = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const length3 = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const unit3 = (a: Vec3): Vec3 => {
  const l = length3(a);
  return l > EPS ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
};

export interface Angle3DGeometry {
  vertex: Vec3;
  /** Lados unitarios `V→A` y `V→B`. */
  u: Vec3;
  v: Vec3;
  /** Unitario perpendicular a `u` en el plano del ángulo, hacia `v`. */
  w: Vec3;
  theta: number;
  degrees: number;
  /** Radio ya recortado al lado más corto. */
  radius: number;
}

/**
 * Ángulo `A–V–B`: `θ = atan2(|u×v|, u·v)` (estable cerca de 0° y 180°). A 180° el plano no está definido y se usa el
 * que contiene la vertical del sólido (o su eje z si los lados son verticales). `null` si un lado tiene longitud nula.
 */
export function angle3d(vertex: Vec3, a: Vec3, b: Vec3, radius: number): Angle3DGeometry | null {
  const da = sub3(a, vertex), db = sub3(b, vertex);
  const la = length3(da), lb = length3(db);
  if (!(la > EPS) || !(lb > EPS)) return null;
  const u = unit3(da), v = unit3(db);
  const cross = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
  const theta = Math.atan2(length3(cross), dot3(u, v));
  let w = along(v, [u, -dot3(u, v)]);
  if (length3(w) < 1e-7) {
    const up = Math.abs(u.y) < 0.999 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
    w = along(up, [u, -dot3(u, up)]);
  }
  return { vertex, u, v, w: unit3(w), theta, degrees: theta / RAD, radius: clamp(finite(radius, 0), 0, Math.min(la, lb)) };
}

/** Punto del arco por interpolación esférica (SLERP) entre `u` y `v`, `t ∈ [0, 1]`. */
export function angleArcPoint(g: Angle3DGeometry, t: number, radius = g.radius): Vec3 {
  const sin = Math.sin(g.theta);
  if (sin < 1e-6) return along(g.vertex, [g.u, radius * Math.cos(t * g.theta)], [g.w, radius * Math.sin(t * g.theta)]);
  return along(g.vertex, [g.u, (radius * Math.sin((1 - t) * g.theta)) / sin], [g.v, (radius * Math.sin(t * g.theta)) / sin]);
}

export const isRightAngle = (angle: SolidAngle3D, g: Angle3DGeometry) =>
  angle.rightAngle ?? Math.abs(g.degrees - 90) <= RIGHT_TOLERANCE;

/** Lado del cuadradito respecto al radio del arco. */
export const RIGHT_ANGLE_SIDE = 0.7;

/** Trazo del ángulo: arco, o los dos lados del cuadradito. Vacío si el ángulo es nulo. */
export function angleOutline(g: Angle3DGeometry, right: boolean): Vec3[] {
  if (g.theta < 1e-4 || g.radius <= 0) return [];
  if (right && Math.PI - g.theta > 1e-4) {
    const s = g.radius * RIGHT_ANGLE_SIDE;
    return [along(g.vertex, [g.u, s]), along(g.vertex, [g.u, s], [g.v, s]), along(g.vertex, [g.v, s])];
  }
  const steps = Math.max(8, Math.ceil(g.theta / (4 * RAD)));
  return Array.from({ length: steps + 1 }, (_, i) => angleArcPoint(g, i / steps));
}

const degreesTex = (degrees: number) => `${Math.round(degrees * 10) / 10}^{\\circ}`;

/** LaTeX que muestra un ángulo: su etiqueta, el valor automático o `etiqueta = valor`. */
export function angleTex(angle: SolidAngle3D, degrees: number): string {
  const label = angle.label.trim();
  if (!angle.showValue) return label;
  return label ? `${label} = ${degreesTex(degrees)}` : degreesTex(degrees);
}

// ------------------------------------------------------------------ fórmulas LaTeX (MathJax)

export interface SolidLatex { inner: string; vb: [number, number, number, number]; w: number; h: number }
/** `null` = LaTeX inválido (se muestra como texto plano). */
const latexCache = new Map<string, SolidLatex | null>();
const pendingLatex = new Map<string, Promise<void>>();
/** Un ex de MathJax en fracciones de em (igual que en las tablas). */
const EX_EM = 0.45;

/** El símbolo `°` no es LaTeX: se traduce a `^{\circ}`. */
export const cleanTex = (tex: string) => tex.trim().replace(/^\$+|\$+$/g, '').replace(/\^?\s*°/g, '^{\\circ}').trim();
export const setSolidLatex = (tex: string, entry: SolidLatex | null) => { latexCache.set(cleanTex(tex), entry); };
export const solidLatexFailed = (tex: string) => latexCache.get(cleanTex(tex)) === null;

/** Todas las fórmulas que dibuja el sólido. */
export function solidTexList(solid: SolidGeometry): string[] {
  const points = new Map(solidPointRefs(solid).map((entry) => [entry.ref, entry.at]));
  const list = (solid.labels ?? []).map((entry) => entry.tex);
  for (const angle of solid.angles ?? []) {
    const g = angle3d(points.get(angle.vertex)!, points.get(angle.a)!, points.get(angle.b)!, angle.radius);
    if (g) list.push(angleTex(angle, g.degrees));
  }
  return [...new Set(list.map(cleanTex).filter(Boolean))];
}

function parseLatexSvg(svgText: string): SolidLatex | null {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.localName !== 'svg' || doc.querySelector('parsererror')) return null;
  const vb = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const w = parseFloat(svg.getAttribute('width') ?? '');
  const h = parseFloat(svg.getAttribute('height') ?? '');
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || !(vb[2] > 0) || !(w > 0) || !(h > 0)) return null;
  const inner = Array.from(svg.childNodes).map((node) => new XMLSerializer().serializeToString(node)).join('');
  return { inner, vb: vb as SolidLatex['vb'], w, h };
}

/** Compone con MathJax las fórmulas que falten. Devuelve `true` si había alguna pendiente. */
export function ensureSolidLatex(solid: SolidGeometry): Promise<boolean> {
  return ensureLatex(solidTexList(solid));
}

/** Fórmula ya compuesta de la caché compartida: `undefined` = pendiente, `null` = LaTeX inválido. */
export const latexEntry = (tex: string) => latexCache.get(tex);

/** Compone las fórmulas (ya normalizadas con `cleanTex`) que falten en la caché compartida. */
export async function ensureLatex(list: readonly string[]): Promise<boolean> {
  const todo = list.filter((tex) => !latexCache.has(tex));
  if (!todo.length) return false;
  const { texToSvg } = await import('./mathjax');
  await Promise.all(todo.map((tex) => {
    let job = pendingLatex.get(tex);
    if (!job) {
      job = texToSvg(tex, 'currentColor')
        .then(({ svgText }) => { latexCache.set(tex, parseLatexSvg(svgText)); })
        .catch(() => { latexCache.set(tex, null); })
        .finally(() => { pendingLatex.delete(tex); });
      pendingLatex.set(tex, job);
    }
    return job;
  }));
  return true;
}

export function latexSize(tex: string, size: number): { w: number; h: number } {
  const entry = latexCache.get(tex);
  if (entry) return { w: entry.w * size * EX_EM, h: entry.h * size * EX_EM };
  return { w: Math.max(1, tex.length) * size * 0.5, h: size };
}

// ------------------------------------------------------------------ anclajes y anotaciones

/** Punto en coordenadas de pantalla relativas al centro del sólido (x a la derecha, y hacia abajo). */
interface Flat { x: number; y: number }
const flat = (p: Vec3): Flat => ({ x: p.x, y: -p.y });
const flatUnit = (p: Flat, fallback: Flat = { x: 0, y: -1 }): Flat => {
  const l = Math.hypot(p.x, p.y);
  return l > 1e-6 ? { x: p.x / l, y: p.y / l } : fallback;
};
/** Desplaza el centro del cartel en `dir` hasta que su caja quede a `gap` px del punto. */
const pushOut = (from: Flat, dir: Flat, gap: number, box: { w: number; h: number }): Flat => {
  const distance = gap + (Math.abs(dir.x) * box.w + Math.abs(dir.y) * box.h) / 2;
  return { x: from.x + dir.x * distance, y: from.y + dir.y * distance };
};

export interface SolidAngleShape {
  id: string;
  color: string;
  width: number;
  right: boolean;
  /** Geometría en coordenadas de vista (ya girada). */
  geometry: Angle3DGeometry;
  points: Vec3[];
}
export interface SolidBillboard {
  key: string;
  tex: string;
  color: string;
  /** Centro del cartel en el SVG (px). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** El mismo centro en coordenadas de vista (lo usa Manim). */
  at: Vec3;
  /** Parte animable a la que pertenece (`angle:<id>` o `label:<target>`). */
  part: string;
  /** Extremos de la arista o dimensión etiquetada (para resaltarla); no lo tienen los vértices ni los ángulos. */
  ends?: [Vec3, Vec3];
}
export interface SolidAnnotations {
  segments: [Vec3, Vec3][];
  /** Partes que usan cada segmento auxiliar (mismo índice que `segments`). */
  segmentOwners: string[][];
  angles: SolidAngleShape[];
  labels: SolidBillboard[];
}

/**
 * Ángulos, segmentos auxiliares y carteles en la vista indicada. Un lado o dimensión que no es una arista real
 * (radio, altura, generatriz, diagonal…) se añade como segmento auxiliar.
 */
export function solidAnnotations(solid: SolidGeometry, angles: SolidAngles = solid): SolidAnnotations {
  const result: SolidAnnotations = { segments: [], segmentOwners: [], angles: [], labels: [] };
  if (!solid.angles?.length && !solid.labels?.length) return result;
  const m = rotationMatrix(angles);
  const center = solidBoxSize(solid) / 2;
  const view = new Map(solidPointRefs(solid).map((entry) => [entry.ref, apply(m, entry.at.x, entry.at.y, entry.at.z)]));
  const real = new Set(solidEdgePairs(solid).map(([i, j]) => `v${i}|v${j}`));
  // Un tramo que va de un vértice al punto medio de su arista también está ya dibujado.
  for (const [i, j] of solidEdgePairs(solid)) for (const end of [i, j]) real.add(`m${i}-${j}|v${end}`);
  const drawn = new Map<string, number>();
  const segment = (a: string, b: string, owner: string) => {
    const key = [a, b].sort().join('|');
    if (real.has(`${a}|${b}`) || real.has(`${b}|${a}`)) return;
    const found = drawn.get(key);
    if (found !== undefined) {
      if (!result.segmentOwners[found].includes(owner)) result.segmentOwners[found].push(owner);
      return;
    }
    drawn.set(key, result.segments.length);
    result.segments.push([view.get(a)!, view.get(b)!]);
    result.segmentOwners.push([owner]);
  };
  const billboard = (key: string, tex: string, color: string, anchor: Flat, depth: number, box: { w: number; h: number }, ends?: [Vec3, Vec3]) => {
    const part = key.startsWith('angle:') ? key : `label:${key}`;
    result.labels.push({ key, part, tex, color, x: center + anchor.x, y: center + anchor.y, ...box, at: { x: anchor.x, y: -anchor.y, z: depth }, ...(ends ? { ends } : {}) });
  };

  for (const label of solid.labels ?? []) {
    const target = labelTarget(solid, label.target);
    const tex = cleanTex(label.tex);
    if (!target || !tex) continue;
    const box = latexSize(tex, solid.labelSize);
    const a = view.get(target.a)!;
    if (target.b === undefined) {
      // Vértice o punto: hacia fuera desde el centro del sólido.
      billboard(label.target, tex, solid.stroke, pushOut(flat(a), flatUnit(flat(a)), label.offset, box), a.z, box);
      continue;
    }
    const b = view.get(target.b)!;
    segment(target.a, target.b, `label:${label.target}`);
    const mid = along(a, [sub3(b, a), 0.5]);
    // La normal 3D (del centro hacia la arista, perpendicular a ella) elige el lado; la separación se mide en pantalla.
    const dir3 = unit3(sub3(b, a));
    const outward = unit3(along(mid, [dir3, -dot3(mid, dir3)]));
    const tangent = flatUnit(flat(sub3(b, a)), { x: 0, y: 0 });
    let normal: Flat;
    if (!tangent.x && !tangent.y) normal = flatUnit(flat(outward));
    else {
      normal = { x: -tangent.y, y: tangent.x };
      const from = flatUnit(flat(mid), { x: 0, y: 0 });
      let score = flat(outward).x * normal.x + flat(outward).y * normal.y + 0.25 * (from.x * normal.x + from.y * normal.y);
      if (Math.abs(score) < 1e-6) score = -normal.x || -normal.y;
      if (score < 0) normal = { x: -normal.x, y: -normal.y };
    }
    billboard(label.target, tex, solid.stroke, pushOut(flat(mid), normal, label.offset, box), mid.z, box, [a, b]);
  }

  for (const angle of solid.angles ?? []) {
    const g = angle3d(view.get(angle.vertex)!, view.get(angle.a)!, view.get(angle.b)!, angle.radius);
    if (!g) continue;
    segment(angle.vertex, angle.a, `angle:${angle.id}`);
    segment(angle.vertex, angle.b, `angle:${angle.id}`);
    const right = isRightAngle(angle, g);
    const points = angleOutline(g, right);
    result.angles.push({ id: angle.id, color: angle.color, width: angle.width, right, geometry: g, points });
    const tex = cleanTex(angleTex(angle, g.degrees));
    if (!tex) continue;
    const box = latexSize(tex, solid.labelSize);
    // Punto medio radial: el del arco, o la esquina exterior del cuadradito.
    const middle = right && points.length === 3 ? points[1] : angleArcPoint(g, 0.5);
    const outward = flatUnit(flat(sub3(middle, g.vertex)));
    billboard(`angle:${angle.id}`, tex, angle.color, pushOut(flat(middle), outward, angle.offset, box), middle.z, box);
  }
  return result;
}

const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Capa de ángulos y etiquetas, delante del sólido. Cadena vacía si no hay ninguno. */
function annotationSvg(solid: SolidGeometry, angles: SolidAngles): string {
  const notes = solidAnnotations(solid, angles);
  const c = solidBoxSize(solid) / 2;
  const line = (points: Vec3[]) => points.map((p, i) => `${i ? 'L' : 'M'}${num(c + p.x)} ${num(c - p.y)}`).join(' ');
  const auxWidth = Math.max(1, solid.strokeWidth * 0.7);
  const dash = `${num(Math.max(4, auxWidth * 3.5))} ${num(Math.max(3, auxWidth * 2.8))}`;
  const owners = (parts: string[]) => `data-solid-part="${escapeXml(parts.join(' '))}"`;
  const segments = notes.segments.map((points, i) =>
    `<path data-solid-edge="aux" data-solid-kind="aux" ${owners(notes.segmentOwners[i])} d="${line(points)}" fill="none" stroke="${solid.stroke}" stroke-width="${num(auxWidth)}" stroke-opacity="0.85" stroke-dasharray="${dash}" data-mm-dash="${dash}"/>`);
  // Resaltado de la arista o dimensión etiquetada: invisible salvo durante un `Indicate` de su etiqueta.
  const highlights = notes.labels.filter((label) => label.ends).map((label) =>
    `<path data-solid-highlight="" ${owners([label.part])} d="${line(label.ends!)}" fill="none" stroke="${solid.stroke}" stroke-width="${num(Math.max(2, solid.strokeWidth))}" stroke-opacity="0" stroke-linecap="round"/>`);
  const arcs = notes.angles.filter((a) => a.points.length).map((a) =>
    `<path data-solid-edge="angle" data-solid-kind="angle" ${owners([`angle:${a.id}`])} d="${line(a.points)}" fill="none" stroke="${a.color}" stroke-width="${num(a.width)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  // Cartel plano: solo se traslada y escala en pantalla, nunca se deforma con el giro 3D.
  const labels = notes.labels.map((label) => {
    const entry = latexCache.get(label.tex);
    const center = `data-solid-center="${num(label.x)} ${num(label.y)}"`;
    if (!entry) {
      return `<text data-solid-label="" ${owners([label.part])} ${center} x="${num(label.x)}" y="${num(label.y)}" text-anchor="middle" dominant-baseline="central" font-family="serif" font-style="italic" font-size="${num(solid.labelSize)}" fill="${label.color}">${escapeXml(label.tex)}</text>`;
    }
    const [vx, vy, vw] = entry.vb;
    const scale = Number((label.w / vw).toPrecision(6));
    return `<g data-solid-label="" ${owners([label.part])} ${center} data-solid-scale="${scale}" color="${label.color}" transform="translate(${num(label.x - label.w / 2)} ${num(label.y - label.h / 2)}) scale(${scale}) translate(${num(-vx)} ${num(-vy)})">${entry.inner}</g>`;
  });
  const content = [...segments, ...highlights, ...arcs, ...labels].join('');
  return content ? `<g data-name="Ángulos y etiquetas" data-solid-annotations="">${content}</g>` : '';
}

/** Arco `[from, to]` (radianes) muestreado, con los extremos exactos. */
function arc(at: (t: number) => Vec3, from: number, to: number): Vec3[] {
  const steps = Math.max(2, Math.ceil((Math.abs(to - from) / (2 * Math.PI)) * CIRCLE_STEPS));
  return Array.from({ length: steps + 1 }, (_, i) => at(from + ((to - from) * i) / steps));
}

/**
 * Intervalo de `θ` en el que `cos(θ − phase) > c`: es la parte de una curva o superficie que mira a la cámara.
 * `half` = semiamplitud: 0 (nada visible), π (todo visible) o un valor intermedio.
 */
function frontRange(a: number, b: number, offset: number): { phase: number; half: number } {
  // Condición de visibilidad: a·cos θ + b·sin θ + offset > 0.
  const amplitude = Math.hypot(a, b);
  const phase = Math.atan2(b, a);
  if (amplitude < EPS) return { phase, half: offset > EPS ? Math.PI : 0 };
  const c = -offset / amplitude;
  return { phase, half: c >= 1 - 1e-7 ? 0 : c <= -1 + 1e-7 ? Math.PI : Math.acos(c) };
}

/** Cilindro (`apexY === null`) o cono. El eje del modelo es el vertical. */
function revolution(solid: SolidGeometry, m: Matrix3, cone: boolean): SolidMesh {
  const { r, h } = solid;
  const [u, axis, w] = m;
  const rim = (y: number) => (t: number) => apply(m, r * Math.cos(t), y, r * Math.sin(t));
  // Normal lateral: radial en el cilindro; en el cono, ∝ (h·radial + r·eje).
  const lateral = cone ? frontRange(h * u.z, h * w.z, r * axis.z) : frontRange(u.z, w.z, 0);
  const { phase, half } = lateral;
  const silhouette = half > 0 && half < Math.PI;
  const apex = apply(m, 0, h / 2, 0);
  const bottomFront = -axis.z > 1e-7;
  const topFront = !cone && axis.z > 1e-7;
  const faces: SolidFace[] = [];
  const edges: SolidEdge[] = [];
  const normalAt = (t: number): Vec3 => apply(m, (cone ? h : 1) * Math.cos(t), cone ? r : 0, (cone ? h : 1) * Math.sin(t));

  // El manto puede ir en dos mitades (delantera y trasera): ambas son la región `lateral`.
  const side = (from: number, to: number, front: boolean) => {
    const low = arc(rim(-h / 2), from, to);
    const points = cone ? [...low, apex] : [...low, ...arc(rim(h / 2), to, from)];
    faces.push({ ...face(points, front, shadeOf(normalAt((from + to) / 2))), id: 'lateral' });
  };
  if (half >= Math.PI) side(phase - Math.PI, phase + Math.PI, true);
  else if (half <= 0) side(phase - Math.PI, phase + Math.PI, false);
  else {
    side(phase - half, phase + half, true);
    side(phase + half, phase - half + 2 * Math.PI, false);
  }
  const cap = (id: string, y: number, front: boolean, normal: Vec3) =>
    faces.push({ ...face(arc(rim(y), 0, 2 * Math.PI), front, shadeOf(normal)), id });
  cap('bottom', -h / 2, bottomFront, { x: -axis.x, y: -axis.y, z: -axis.z });
  if (!cone) cap('top', h / 2, topFront, axis);

  // Borde de una base: visible si lo es la propia base o la superficie lateral contigua.
  const border = (y: number, capFront: boolean) => {
    const at = rim(y);
    if (capFront || half >= Math.PI) edges.push({ points: arc(at, 0, 2 * Math.PI), hidden: false, kind: 'rim' });
    else if (half <= 0) edges.push({ points: arc(at, 0, 2 * Math.PI), hidden: true, kind: 'rim' });
    else {
      edges.push({ points: arc(at, phase - half, phase + half), hidden: false, kind: 'rim' });
      edges.push({ points: arc(at, phase + half, phase - half + 2 * Math.PI), hidden: true, kind: 'rim' });
    }
  };
  border(-h / 2, bottomFront);
  if (!cone) border(h / 2, topFront);

  // Generatrices de contorno: unen los puntos tangentes reales de la silueta proyectada.
  if (silhouette) for (const t of [phase - half, phase + half]) {
    edges.push({ points: [rim(-h / 2)(t), cone ? apex : rim(h / 2)(t)], hidden: false, kind: 'silhouette' });
  }
  return { faces, edges };
}

function sphere(solid: SolidGeometry, m: Matrix3): SolidMesh {
  const { r } = solid;
  const outline = arc((t) => ({ x: r * Math.cos(t), y: r * Math.sin(t), z: 0 }), 0, 2 * Math.PI);
  const edges: SolidEdge[] = [{ points: outline, hidden: false, kind: 'silhouette' }];
  // Círculo máximo `r·(cos t·e1 + sin t·e2)`: la mitad con z > 0 está delante.
  const great = (e1: Vec3, e2: Vec3) => {
    const at = (t: number): Vec3 => ({
      x: r * (Math.cos(t) * e1.x + Math.sin(t) * e2.x),
      y: r * (Math.cos(t) * e1.y + Math.sin(t) * e2.y),
      z: r * (Math.cos(t) * e1.z + Math.sin(t) * e2.z),
    });
    if (Math.hypot(e1.z, e2.z) < 1e-7) {
      edges.push({ points: arc(at, 0, 2 * Math.PI), hidden: false, kind: 'guide' });
      return;
    }
    const phase = Math.atan2(e2.z, e1.z);
    edges.push({ points: arc(at, phase - Math.PI / 2, phase + Math.PI / 2), hidden: false, kind: 'guide' });
    edges.push({ points: arc(at, phase + Math.PI / 2, phase + (3 * Math.PI) / 2), hidden: true, kind: 'guide' });
  };
  great(m[0], m[2]); // ecuador
  for (const deg of MERIDIANS) great(apply(m, Math.cos(deg * RAD), 0, Math.sin(deg * RAD)), m[1]);
  return { faces: hemispheres(r, m), edges };
}

/**
 * Los dos hemisferios visibles: el disco partido por el arco delantero del ecuador. Cada uno es ese arco más el
 * semicírculo del contorno de su lado. Visto desde un polo, uno ocupa todo el disco y el otro queda con área cero.
 */
function hemispheres(r: number, m: Matrix3): SolidFace[] {
  const axis = m[1];
  const tilt = Math.hypot(axis.x, axis.y);
  // Dirección del norte en pantalla; mirando por el eje no está definida y sirve cualquiera.
  const phi = tilt > 1e-7 ? Math.atan2(axis.y, axis.x) : Math.PI / 2;
  const rim = (t: number): Vec3 => ({ x: r * Math.cos(t), y: r * Math.sin(t), z: 0 });
  // Medio ecuador delantero, de `φ − 90°` a `φ + 90°` (los dos puntos donde toca el contorno). Al mirar desde el
  // polo norte coincide con el semicírculo opuesto al norte; desde el polo sur, con el del norte.
  const equator = arc((t) => {
    const across = r * Math.sin(t), toward = -r * Math.cos(t) * axis.z;
    return { x: -Math.sin(phi) * across + Math.cos(phi) * toward, y: Math.cos(phi) * across + Math.sin(phi) * toward, z: r * Math.cos(t) * tilt };
  }, -Math.PI / 2, Math.PI / 2);
  // Ambos contornos terminan en `φ + 90°`, así que los dos vuelven por el ecuador al revés.
  const back = [...equator].reverse();
  const region = (id: string, from: number, to: number): SolidFace =>
    ({ id, points: [...arc(rim, from, to), ...back], front: true, depth: 0, shade: 1 });
  return [
    region('north', phi - Math.PI / 2, phi + Math.PI / 2),
    region('south', phi + (3 * Math.PI) / 2, phi + Math.PI / 2),
  ];
}

/** Caras y aristas en coordenadas de vista (ya giradas, centradas en el sólido). */
export function solidMesh(solid: SolidGeometry, angles: SolidAngles = solid): SolidMesh {
  const m = rotationMatrix(angles);
  if (solid.type === 'sphere') return sphere(solid, m);
  if (solid.type === 'cylinder' || solid.type === 'cone') return revolution(solid, m, solid.type === 'cone');
  const model = solidPolyhedron(solid)!;
  const mesh = polyhedron(model.vertices.map((p) => apply(m, p.x, p.y, p.z)), model.faces);
  const ids = solidFaces(solid);
  return { ...mesh, faces: mesh.faces.map((f, i) => ({ ...f, id: ids[i].id })) };
}

/** Lado del lienzo cuadrado: contiene la esfera circunscrita, así que no cambia al girar (el sólido no «salta»). */
export function solidBoxSize(solid: SolidGeometry): number {
  const { type, w, h, d, r } = solid;
  const radius = type === 'box' ? Math.hypot(w, h, d) / 2 : type === 'sphere' ? r : Math.hypot(r, h / 2);
  return Math.ceil(2 * radius + solid.strokeWidth + 4);
}

const num = (v: number) => {
  const rounded = Math.round(v * 100) / 100;
  return String(rounded === 0 ? 0 : rounded);
};

/**
 * SVG del sólido en cuatro capas, de atrás hacia delante: caras traseras, aristas ocultas, caras frontales y aristas
 * visibles (algoritmo del pintor). `data-solid-face` / `data-solid-edge` guían a `Create` (primero aristas, luego
 * caras). El brillo de las superficies curvas es un degradado aparte, para que «Cambiar Color» no lo sustituya.
 */
export function solidSvg(input: SolidGeometry, angles?: SolidAngles): string {
  const solid = normalizeSolid(input);
  const mesh = solidMesh(solid, angles ?? solid);
  const size = solidBoxSize(solid);
  const c = size / 2;
  const path = (points: Vec3[], close: boolean) =>
    points.map((p, i) => `${i ? 'L' : 'M'}${num(c + p.x)} ${num(c - p.y)}`).join(' ') + (close ? ' Z' : '');
  const width = solid.strokeWidth;
  const dash = `${num(Math.max(4, width * 3))} ${num(Math.max(3, width * 2.4))}`;
  const curved = solid.type === 'sphere' || solid.type === 'cylinder' || solid.type === 'cone';

  const faces = (front: boolean) => mesh.faces.filter((f) => f.front === front).sort((a, b) => a.depth - b.depth)
    .map((f) => `<path data-solid-face="${front ? 'front' : 'back'}"${f.id ? ` data-solid-face-id="${f.id}"` : ''} d="${path(f.points, true)}" fill="${(f.id && solid.faceColors[f.id]) || solid.fill}" fill-opacity="${num(clamp(solid.fillOpacity * f.shade, 0, 1))}" stroke="none"/>`)
    .join('');

  const edges = (hidden: boolean) => {
    if (width <= 0 || (hidden && !solid.dashedHiddenEdges)) return '';
    return mesh.edges.filter((e) => e.hidden === hidden).sort((a, b) => meanDepth(a.points) - meanDepth(b.points))
      .map((e) => {
        const guide = e.kind === 'guide';
        const pattern = hidden ? ` stroke-dasharray="${dash}" data-mm-dash="${dash}"` : '';
        const opacity = hidden ? (guide ? 0.35 : 0.6) : guide ? 0.6 : 1;
        return `<path data-solid-edge="${hidden ? 'hidden' : 'visible'}" data-solid-kind="${e.kind}" d="${path(e.points, false)}" fill="none" stroke="${solid.stroke}" stroke-width="${num(guide ? width * 0.6 : width)}" stroke-opacity="${opacity}" stroke-linecap="${hidden ? 'butt' : 'round'}" stroke-linejoin="round"${pattern}/>`;
      }).join('');
  };

  let defs = '';
  let shine = '';
  // El brillo no intercepta el puntero y acompaña a su región en el `FadeIn` propio.
  const shineOver = (f: SolidFace) =>
    `<path data-solid-face="shine" data-solid-shine-of="${f.id}" pointer-events="none" d="${path(f.points, true)}" fill="url(#shine)" stroke="none"/>`;
  const strength = clamp(solid.fillOpacity * 1.1, 0, 0.6);
  if (curved && strength > 0) {
    if (solid.type === 'sphere') {
      defs = `<defs><radialGradient id="shine" gradientUnits="userSpaceOnUse" cx="${num(c - solid.r * 0.35)}" cy="${num(c - solid.r * 0.4)}" r="${num(solid.r * 1.25)}">`
        + `<stop offset="0" stop-color="#FFFFFF" stop-opacity="${num(strength)}"/><stop offset="0.65" stop-color="#FFFFFF" stop-opacity="0"/>`
        + `<stop offset="1" stop-color="#000000" stop-opacity="${num(strength * 0.7)}"/></radialGradient></defs>`;
      shine = mesh.faces.map(shineOver).join('');
    } else {
      // Degradado perpendicular al eje proyectado, sobre la mitad visible de la superficie lateral.
      const axis = rotationMatrix(angles ?? solid)[1];
      const length = Math.hypot(axis.x, axis.y);
      const lateral = mesh.faces[0];
      if (lateral.front && length > 0.05) {
        let nx = axis.y / length, ny = -axis.x / length;
        if (nx < 0) { nx = -nx; ny = -ny; }
        const r = solid.r;
        defs = `<defs><linearGradient id="shine" gradientUnits="userSpaceOnUse" x1="${num(c - nx * r)}" y1="${num(c + ny * r)}" x2="${num(c + nx * r)}" y2="${num(c - ny * r)}">`
          + `<stop offset="0" stop-color="#000000" stop-opacity="${num(strength * 0.5)}"/><stop offset="0.35" stop-color="#FFFFFF" stop-opacity="${num(strength * 0.7)}"/>`
          + `<stop offset="1" stop-color="#000000" stop-opacity="${num(strength * 0.65)}"/></linearGradient></defs>`;
        shine = shineOver(lateral);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" overflow="visible">`
    + defs
    + `<g data-name="Caras traseras">${faces(false)}</g>`
    + `<g data-name="Aristas ocultas">${edges(true)}</g>`
    + `<g data-name="Caras frontales">${faces(true)}${shine}</g>`
    + `<g data-name="Aristas visibles">${edges(false)}</g>`
    + annotationSvg(solid, angles ?? solid)
    + '</svg>';
}

/** `smooth` de Manim (sigmoide con inflexión 10), idéntica a la del runtime. */
function smooth(p: number): number {
  const sig = (x: number) => 1 / (1 + Math.exp(-x));
  const err = sig(-5);
  return clamp((sig(10 * (p - 0.5)) - err) / (1 - 2 * err), 0, 1);
}

/** Ángulos del sólido en el instante `t`: función pura de (sólido, clips `rotate3d`, t). Los giros se acumulan. */
export function solidAnglesAt(solid: SolidAngles, clips: readonly Clip[], objectId: string, t: number): SolidAngles {
  const angles = { rotX: solid.rotX, rotY: solid.rotY, rotZ: solid.rotZ };
  for (const clip of clips) {
    if (clip.type !== 'rotate3d' || clip.targetId !== objectId) continue;
    const raw = (t - clip.start) / clip.duration;
    if (raw <= 0) continue;
    const k = raw >= 1 ? 1 : smooth(raw);
    const spec = rotate3dSpecOf(clip.parameters);
    angles.rotX += spec.x * k;
    angles.rotY += spec.y * k;
    angles.rotZ += spec.z * k;
  }
  return angles;
}

// ------------------------------------------------------------------ animación por sub-elemento

export interface SolidPartEntrance { mode: 'draw' | 'appear'; progress: number; start: number }
export interface SolidPartPulse { amount: number; scale: number; fill: string | null; stroke: string; strokeWidth: number | null }
export interface SolidPartState { entrance: SolidPartEntrance | null; pulse: SolidPartPulse | null }

/**
 * Estado en el instante `t` de los ángulos y etiquetas con clip propio: función pura de (clips, t), así que la vista
 * previa y la exportación MP4 coinciden. Manda la primera entrada (Create / FadeIn); `Indicate` va y vuelve.
 */
export function solidPartsAt(
  clips: readonly Clip[], objectId: string, t: number,
  subOf: (clip: Clip) => { part: string } | null = solidSubElementOf,
): Map<string, SolidPartState> {
  const parts = new Map<string, SolidPartState>();
  for (const clip of clips) {
    if (clip.targetId !== objectId) continue;
    const sub = subOf(clip);
    if (!sub) continue;
    const state = parts.get(sub.part) ?? { entrance: null, pulse: null };
    parts.set(sub.part, state);
    const raw = (t - clip.start) / clip.duration;
    const progress = clamp(raw, 0, 1);
    if (clip.type === 'draw' || clip.type === 'appear') {
      if (!state.entrance || clip.start < state.entrance.start) state.entrance = { mode: clip.type, progress, start: clip.start };
    } else if (clip.type === 'indicate' && raw > 0 && raw < 1) {
      const k = progress < 0.5 ? 2 * progress : 2 - 2 * progress;
      const amount = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (state.pulse && state.pulse.amount >= amount) continue;
      const spec = indicateSpecOf(clip.parameters);
      const color = typeof clip.parameters.color === 'string' && clip.parameters.color ? clip.parameters.color : '#ffff00';
      state.pulse = {
        amount,
        scale: typeof clip.parameters.scale === 'number' ? clip.parameters.scale : 1.3,
        fill: spec.useFill ? color : spec.strokeColor,
        stroke: spec.strokeColor ?? color,
        strokeWidth: spec.strokeColor ? spec.strokeWidth : null,
      };
    }
  }
  return parts;
}

/**
 * Entrada que rige un trazo o cartel usado por `owners`. `null` = sigue la entrada del sólido (basta con que uno de sus
 * dueños no tenga entrada propia). Un segmento compartido aparece con el primero de sus dueños que se muestre.
 */
export function solidPartEntrance(parts: ReadonlyMap<string, SolidPartState>, owners: readonly string[]): SolidPartEntrance | null {
  let first: SolidPartEntrance | null = null;
  for (const owner of owners) {
    const entrance = parts.get(owner)?.entrance;
    if (!entrance) return null;
    if (!first || entrance.start < first.start) first = entrance;
  }
  return first;
}

/** Pulso `Indicate` más intenso entre los dueños de un trazo o cartel. */
export function solidPartPulse(parts: ReadonlyMap<string, SolidPartState>, owners: readonly string[]): SolidPartPulse | null {
  let best: SolidPartPulse | null = null;
  for (const owner of owners) {
    const pulse = parts.get(owner)?.pulse;
    if (pulse && (!best || pulse.amount > best.amount)) best = pulse;
  }
  return best;
}

/** Nombre legible de un sub-elemento: `Ángulo 2`, `Arista AB`, `Altura`, `Vértice C`. */
export function solidSubName(solid: SolidGeometry | undefined, sub: { kind: 'angle' | 'label' | 'face'; id: string }): string {
  if (sub.kind === 'face') return (solid && solidFaces(solid).find((entry) => entry.id === sub.id)?.name) || `Cara ${sub.id}`;
  if (sub.kind === 'angle') {
    const index = solid?.angles.findIndex((angle) => angle.id === sub.id) ?? -1;
    return index >= 0 ? `Ángulo ${index + 1}` : `Ángulo ${sub.id}`;
  }
  const [kind, key] = sub.id.split(':');
  if (!solid) return sub.id;
  const points = solidPointRefs(solid);
  const nameOf = (ref: string) => points.find((point) => point.ref === ref)?.label ?? ref;
  if (kind === 'edge') return `Arista ${key.split('-').map((i) => nameOf(`v${i}`).replace('Vértice ', '')).join('')}`;
  if (kind === 'dim') return solidDimensions(solid).find((entry) => entry.key === key)?.label ?? sub.id;
  return nameOf(key);
}

/** Mezclas de relleno de una cara en un instante: `[destino, cantidad]`, en orden de inicio de los clips. */
export interface SolidFacePaint { fill: [string, number][]; opacity: [number, number][]; glow: number }

/**
 * Pintura de una cara con `Indicate` o «Cambiar Color» propios; `null` si no los tiene (la pinta el sólido). Incluye
 * los del sólido completo para que manden por orden de inicio. Mismas curvas que el runtime. Función pura de (clips, t).
 */
export function solidFacePaint(clips: readonly Clip[], objectId: string, faceId: string, t: number): SolidFacePaint | null {
  const sub = `solid-face:${faceId}`;
  const mine = clips.filter((c) => c.targetId === objectId && (c.type === 'indicate' || c.type === 'colorChange')
    && (c.parameters.subElementId === sub || c.parameters.subElementId === undefined));
  if (!mine.some((c) => c.parameters.subElementId === sub)) return null;
  const paint: SolidFacePaint = { fill: [], opacity: [], glow: 0 };
  for (const clip of mine.sort((a, b) => a.start - b.start)) {
    const raw = (t - clip.start) / clip.duration;
    const p = clamp(raw, 0, 1);
    const par = clip.parameters;
    if (raw < 0) continue;
    if (clip.type === 'indicate') {
      const k = p < 0.5 ? 2 * p : 2 - 2 * p;
      const b = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (raw >= 1 || b <= 0) continue;
      const color = typeof par.color === 'string' && par.color ? par.color : '#ffff00';
      if (indicateSpecOf(par).useFill) paint.fill.push([color, b]);
      if (par.subElementId === sub) paint.glow = Math.max(paint.glow, b);
    } else {
      const e = par.revertOnEnd === true
        ? (raw >= 1 ? 0 : p < 0.25 ? smooth(p / 0.25) : p <= 0.75 ? 1 : smooth((1 - p) / 0.25))
        : smooth(p);
      if (e <= 0 || par.fillEnabled === false) continue;
      if (typeof par.targetFillColor === 'string') paint.fill.push([par.targetFillColor, e]);
      if (typeof par.targetFillOpacity === 'number') paint.opacity.push([clamp(par.targetFillOpacity, 0, 1), e]);
    }
  }
  return paint;
}
