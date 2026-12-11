/**
 * Sólidos 3D en SVG puro: caja, cilindro, cono, esfera y pirámide.
 *
 * Proyección **ortográfica** con la misma convención de profundidad que `project3D` (cartesianPlane): x a la derecha,
 * y hacia arriba y z hacia la cámara (mayor = más cerca). Al ser ortográfica, las siluetas de las superficies curvas
 * se calculan de forma exacta: una generatriz es de contorno donde la normal es perpendicular a la visual.
 *
 * Módulo puro (sin DOM): el SVG es una función de la geometría y de los ángulos.
 */
import { SOLID_BASE_SIDES, SOLID_DEFAULTS, SOLID_LIMITS, SOLID_TYPES, rotate3dSpecOf, type Clip, type SolidGeometry } from '../types';

export interface Vec3 { x: number; y: number; z: number }
export interface SolidAngles { rotX: number; rotY: number; rotZ: number }
export type Matrix3 = [Vec3, Vec3, Vec3];

/** Cara proyectada (coordenadas de vista, centradas en el sólido). `shade` modula la opacidad del relleno. */
export interface SolidFace { points: Vec3[]; front: boolean; depth: number; shade: number }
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
  return {
    type, sides,
    w: size(input.w, dflt.w), d: size(input.d, dflt.d), h: size(input.h, dflt.h), r: size(input.r, dflt.r),
    rotX: angle(input.rotX, dflt.rotX), rotY: angle(input.rotY, dflt.rotY), rotZ: angle(input.rotZ, dflt.rotZ),
    fill: color(input.fill, dflt.fill), fillOpacity: clamp(finite(input.fillOpacity, dflt.fillOpacity), 0, 1),
    stroke: color(input.stroke, dflt.stroke),
    strokeWidth: clamp(finite(input.strokeWidth, dflt.strokeWidth), SOLID_LIMITS.strokeWidth.min, SOLID_LIMITS.strokeWidth.max),
    dashedHiddenEdges: typeof input.dashedHiddenEdges === 'boolean' ? input.dashedHiddenEdges : dflt.dashedHiddenEdges,
  };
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

  const side = (from: number, to: number, front: boolean) => {
    const low = arc(rim(-h / 2), from, to);
    const points = cone ? [...low, apex] : [...low, ...arc(rim(h / 2), to, from)];
    faces.push(face(points, front, shadeOf(normalAt((from + to) / 2))));
  };
  if (half >= Math.PI) side(phase - Math.PI, phase + Math.PI, true);
  else if (half <= 0) side(phase - Math.PI, phase + Math.PI, false);
  else {
    side(phase - half, phase + half, true);
    side(phase + half, phase - half + 2 * Math.PI, false);
  }
  const cap = (y: number, front: boolean, normal: Vec3) => faces.push(face(arc(rim(y), 0, 2 * Math.PI), front, shadeOf(normal)));
  cap(-h / 2, bottomFront, { x: -axis.x, y: -axis.y, z: -axis.z });
  if (!cone) cap(h / 2, topFront, axis);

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
  return { faces: [{ points: outline, front: true, depth: 0, shade: 1 }], edges };
}

/** Caras y aristas en coordenadas de vista (ya giradas, centradas en el sólido). */
export function solidMesh(solid: SolidGeometry, angles: SolidAngles = solid): SolidMesh {
  const m = rotationMatrix(angles);
  if (solid.type === 'sphere') return sphere(solid, m);
  if (solid.type === 'cylinder' || solid.type === 'cone') return revolution(solid, m, solid.type === 'cone');
  const model = solidPolyhedron(solid)!;
  return polyhedron(model.vertices.map((p) => apply(m, p.x, p.y, p.z)), model.faces);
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
    .map((f) => `<path data-solid-face="${front ? 'front' : 'back'}" d="${path(f.points, true)}" fill="${solid.fill}" fill-opacity="${num(clamp(solid.fillOpacity * f.shade, 0, 1))}" stroke="none"/>`)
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
  const strength = clamp(solid.fillOpacity * 1.1, 0, 0.6);
  if (curved && strength > 0) {
    if (solid.type === 'sphere') {
      defs = `<defs><radialGradient id="shine" gradientUnits="userSpaceOnUse" cx="${num(c - solid.r * 0.35)}" cy="${num(c - solid.r * 0.4)}" r="${num(solid.r * 1.25)}">`
        + `<stop offset="0" stop-color="#FFFFFF" stop-opacity="${num(strength)}"/><stop offset="0.65" stop-color="#FFFFFF" stop-opacity="0"/>`
        + `<stop offset="1" stop-color="#000000" stop-opacity="${num(strength * 0.7)}"/></radialGradient></defs>`;
      shine = `<path data-solid-face="shine" d="${path(mesh.faces[0].points, true)}" fill="url(#shine)" stroke="none"/>`;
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
        shine = `<path data-solid-face="shine" d="${path(lateral.points, true)}" fill="url(#shine)" stroke="none"/>`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" overflow="visible">`
    + defs
    + `<g data-name="Caras traseras">${faces(false)}</g>`
    + `<g data-name="Aristas ocultas">${edges(true)}</g>`
    + `<g data-name="Caras frontales">${faces(true)}${shine}</g>`
    + `<g data-name="Aristas visibles">${edges(false)}</g>`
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
