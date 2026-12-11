// Personaje Ink: gota de tinta elástica dibujada en SVG. Todo es función pura del proyecto y de `t` (sin estado entre
// fotogramas), por lo que la vista previa y la grabación MP4 coinciden fotograma a fotograma.
import {
  STAGE_SIZES, inkGestureOf, moveClipsOf, normalizeInk, positionAt, stageToCentered,
  type Clip, type InkConfig, type InkEmotion, type InkPeek, type Obj2D, type Project, type Vertex,
} from '../types';

export const INK_WIDTH = 200;
export const INK_HEIGHT = 240;
/** Centro de la base de la gota dentro de la caja. Las coordenadas del cuerpo parten de aquí, con +Y hacia arriba. */
const BASE: Vertex = { x: 100, y: 215 };
const TIP_HEIGHT = 170;
/** Extremos del cuerpo en reposo respecto al centro de la caja. */
const EXTENT = { left: -68, right: 72, top: -75, bottom: 95 };

export const AIR_LAG = 0.08;
const VELOCITY_WINDOW = 0.1;
const REBOUND_DECAY = 0.22;
const REBOUND_HZ = 3.2;
const REBOUND_SPAN = 1.4;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const smooth = (p: number) => p * p * (3 - 2 * p);
const lerp = (a: number, b: number, w: number) => a + (b - a) * w;
const TAU = Math.PI * 2;
const f = (v: number) => String(Math.round(v * 100) / 100);

// ------------------------------------------------------------------ silueta

type Cubic = [Vertex, Vertex, Vertex, Vertex];
const v = (x: number, y: number): Vertex => ({ x, y });

/** Base redondeada y asimétrica, con la punta fina curvada hacia la derecha. */
const OUTLINE: Cubic[] = [
  [v(0, 0), v(40, 0), v(72, 20), v(72, 58)],
  [v(72, 58), v(72, 96), v(44, 114), v(27, 136)],
  [v(27, 136), v(15, 152), v(19, 165), v(42, 167)],
  [v(42, 167), v(20, 178), v(-4, 167), v(-13, 143)],
  [v(-13, 143), v(-29, 113), v(-68, 100), v(-68, 55)],
  [v(-68, 55), v(-68, 18), v(-38, 0), v(0, 0)],
];

function sampleCubic([a, b, c, d]: Cubic, steps: number, includeEnd = false): Vertex[] {
  const out: Vertex[] = [];
  for (let i = 0; i < steps + (includeEnd ? 1 : 0); i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
      y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
    });
  }
  return out;
}

const BODY = OUTLINE.flatMap((segment) => sampleCubic(segment, 32));

const ellipse = (cx: number, cy: number, rx: number, ry: number, tilt = 0, steps = 36): Vertex[] => {
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * TAU;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    return { x: cx + x * cos - y * sin, y: cy + x * sin + y * cos };
  });
};

// Luces: brillo alargado en el hombro superior izquierdo, destello puntual y luz de borde inferior derecha.
const SPECULAR = ellipse(-39, 93, 8, 23, -0.6);
const SPARK = ellipse(-52, 63, 4.5, 5.5);
const RIM = sampleCubic([v(24, 8), v(52, 14), v(66, 34), v(65, 62)], 24, true);

export function polygonArea(points: readonly Vertex[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

// ------------------------------------------------------------------ deformación

export interface Deformation {
  /** Alto × `stretch`, ancho × `1 / stretch`: el área 2D se conserva exactamente. */
  stretch: number;
  /** Cizalla horizontal (inclinación); no cambia el área. */
  lean: number;
  /** Desplazamiento horizontal de la punta en px; depende solo de la altura, así que no cambia el área. */
  bend: number;
  flipX: boolean;
  /** Salto (px hacia arriba) y temblor lateral. */
  lift: number;
  shake: number;
}

export const REST: Deformation = { stretch: 1, lean: 0, bend: 0, flipX: false, lift: 0, shake: 0 };

/** Punto del cuerpo (base = origen, +Y arriba) → coordenadas de la caja SVG. */
export function deform(point: Vertex, d: Deformation): Vertex {
  const y = point.y * d.stretch;
  const tip = clamp01((point.y - 70) / (TIP_HEIGHT - 70));
  const x = point.x / d.stretch + d.lean * y + d.bend * tip * tip;
  return { x: BASE.x + (d.flipX ? -x : x) + d.shake, y: BASE.y - y - d.lift };
}

export const bodyOutline = (d: Deformation): Vertex[] => BODY.map((p) => deform(p, d));

const pathOf = (points: readonly Vertex[], closed = true) =>
  points.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join('') + (closed ? 'Z' : '');

// ------------------------------------------------------------------ estados emocionales

export interface Pose {
  stretch: number; lean: number; bend: number; lift: number; shake: number;
  /** Apertura y tamaño de los ojos (el izquierdo y el derecho pueden diferir) y tamaño de la pupila. */
  openL: number; openR: number; sizeL: number; sizeR: number; pupil: number;
  /** Párpados: cuánto baja el superior (0–1), su inclinación (+ enojo, − tristeza) y cuánto sube el inferior. */
  lid: number; slant: number; cheek: number;
  gazeX: number; gazeY: number;
  /** Gotitas desprendidas: opacidad (0 = ninguna) y fase del vuelo (0–1). */
  drops: number; dropPhase: number;
}

const NEUTRAL: Pose = {
  stretch: 1, lean: 0, bend: 0, lift: 0, shake: 0, openL: 1, openR: 1, sizeL: 1, sizeR: 1, pupil: 1,
  lid: 0, slant: 0, cheek: 0, gazeX: 0, gazeY: 0, drops: 0, dropPhase: 0,
};

const mod = (a: number, b: number) => ((a % b) + b) % b;
/** Parpadeo periódico determinista. */
const blink = (t: number) => {
  const p = mod(t, 3.4) - 3.2;
  return p >= 0 && p <= 0.16 ? 1 - 0.92 * Math.sin((p / 0.16) * Math.PI) : 1;
};

/** Salto completo: anticipación, vuelo parabólico y aterrizaje con rebote amortiguado. `u` en [0, 1). */
function jump(u: number): { stretch: number; lift: number } {
  if (u < 0.18) return { stretch: 1 - 0.24 * Math.sin((u / 0.18) * (Math.PI / 2)), lift: 0 };
  if (u < 0.66) {
    const a = (u - 0.18) / 0.48;
    const speed = Math.abs(1 - 2 * a);
    // Sale de la compresión (0.76) y se estira según la rapidez vertical.
    const launch = clamp01(a / 0.12);
    return { stretch: lerp(0.76, 1 + 0.28 * speed, launch), lift: 70 * 4 * a * (1 - a) };
  }
  const q = (u - 0.66) / 0.34;
  // Parte de 1.28 (velocidad de caída), se aplasta y vuelve a 1.
  const settle = 1 - 0.3 * Math.sin(q * Math.PI * 2) * (1 - q);
  return { stretch: lerp(1.28, settle, clamp01(q / 0.12)), lift: 0 };
}

/** Postura de un estado. `tau` = segundos desde que empezó; `span` = duración del gesto (si es un clip). */
export function emotionPose(emotion: InkEmotion, tau: number, span?: number): Pose {
  const p: Pose = { ...NEUTRAL };
  const wave = (hz: number, phase = 0) => Math.sin(TAU * hz * tau + phase);
  switch (emotion) {
    case 'calm':
      p.stretch = 1 + 0.025 * wave(0.45);
      p.openL = p.openR = blink(tau);
      break;
    case 'curiosity':
      p.stretch = 1.06 + 0.015 * wave(0.6);
      p.lean = 0.12 + 0.02 * wave(0.5);
      p.bend = 12 + 4 * wave(0.9);
      p.sizeL = 0.94; p.sizeR = 1.14; p.pupil = 1.12;
      p.gazeX = 0.5; p.gazeY = 0.35;
      p.openL = p.openR = blink(tau);
      break;
    case 'joy': {
      const jumps = span ? Math.max(1, Math.round(span / 1.2)) : 1;
      const period = span ? span / jumps : 1.2;
      const j = jump(mod(tau, period) / period);
      p.stretch = j.stretch;
      p.lift = j.lift;
      p.bend = -j.lift * 0.16;
      p.cheek = 0.42; p.sizeL = p.sizeR = 1.04; p.pupil = 1.1;
      break;
    }
    case 'surprise': {
      const phase = mod(tau, 1.4);
      p.stretch = 1.08 + 0.26 * Math.exp(-phase / 0.22) * Math.cos(TAU * 3 * phase);
      p.bend = -6 * Math.exp(-phase / 0.3) * Math.sin(TAU * 4 * phase);
      p.sizeL = p.sizeR = 1.22; p.pupil = 0.62;
      p.drops = clamp01(phase / 0.06) * clamp01((0.9 - phase) / 0.3);
      p.dropPhase = clamp01(phase / 0.9);
      break;
    }
    case 'confusion':
      p.lean = 0.09 * wave(0.55);
      p.bend = -24 + 10 * wave(1.1, 1.2);
      p.sizeL = 1.16; p.sizeR = 0.82; p.pupil = 0.92;
      p.openR = 0.72; p.slant = 0.12;
      p.gazeX = 0.4 * wave(0.7); p.gazeY = 0.3;
      break;
    case 'fear':
      p.stretch = 0.74 + 0.012 * wave(11);
      p.shake = 2.6 * wave(13) + 1.1 * wave(21, 0.7);
      p.bend = -20 + 5 * wave(9);
      p.sizeL = p.sizeR = 1.18; p.pupil = 0.55;
      p.gazeX = 0.55 * Math.sign(wave(0.8)); p.gazeY = -0.1;
      break;
    case 'anger':
      p.stretch = 0.94 + 0.02 * wave(2.2);
      p.shake = 1.1 * wave(17);
      p.lean = 0.07;
      p.bend = 7 * wave(3);
      p.lid = 0.34; p.slant = 0.55; p.pupil = 0.8;
      break;
    case 'sadness':
      p.stretch = 0.86 + 0.02 * wave(0.25);
      p.lean = -0.03;
      p.bend = 34 + 3 * wave(0.3);
      p.lid = 0.3; p.slant = -0.42; p.pupil = 1.06;
      p.gazeY = -0.75;
      break;
  }
  return p;
}

const mixPose = (a: Pose, b: Pose, w: number): Pose => {
  const out = { ...a };
  for (const key of Object.keys(out) as (keyof Pose)[]) out[key] = lerp(a[key], b[key], w);
  // La fase de las gotas no se mezcla: pertenece a quien las dibuja.
  out.dropPhase = b.drops > 0 ? b.dropPhase : a.dropPhase;
  return out;
};

const gesturesOf = (clips: readonly Clip[], id: string) =>
  clips.filter((c) => c.type === 'inkGesture' && c.targetId === id).sort((a, b) => a.start - b.start);

const isLive = (clip: Clip, t: number) => t >= clip.start && t <= clip.start + clip.duration;

/** Estado base del objeto con los clips de gesto activos mezclados encima (entrada y salida suaves). */
export function poseAt(clips: readonly Clip[], objectId: string, config: InkConfig, t: number): Pose {
  let pose = emotionPose(config.emotion, t);
  for (const clip of gesturesOf(clips, objectId)) {
    const { gesture } = inkGestureOf(clip.parameters);
    if (gesture === 'peek' || !isLive(clip, t)) continue;
    const tau = t - clip.start;
    const ramp = Math.min(0.2, clip.duration / 4);
    const w = smooth(clamp01(tau / ramp)) * smooth(clamp01((clip.duration - tau) / ramp));
    pose = mixPose(pose, emotionPose(gesture, tau, clip.duration), w);
  }
  return pose;
}

// ------------------------------------------------------------------ inercia en los traslados

type Mover = Pick<Obj2D, 'id' | 'x' | 'y'>;
type Timeline = Pick<Project, 'format' | 'clips'>;

/** Velocidad del centro (px del escenario / s) por diferencias finitas sobre `positionAt`. */
export function velocityAt(project: Timeline, object: Mover, t: number): Vertex {
  const a = positionAt(project, object, t - VELOCITY_WINDOW);
  const b = positionAt(project, object, t);
  return { x: (b.x - a.x) / VELOCITY_WINDOW, y: (b.y - a.y) / VELOCITY_WINDOW };
}

export const reboundWave = (tau: number) =>
  (tau <= 0 || tau >= REBOUND_SPAN ? 0 : Math.exp(-tau / REBOUND_DECAY) * Math.sin(TAU * REBOUND_HZ * tau));

export interface Motion { lean: number; bend: number; stretch: number }

/**
 * Inclinación hacia el avance (velocidad en `t`), punta retrasada (velocidad en `t − 0.08 s`) y rebote amortiguado
 * al frenar. Los valores son horizontales en pantalla; `inkFrame` los refleja si Ink está volteado.
 */
export function motionAt(project: Timeline, object: Mover & { scale?: number }, t: number, inertia = 1): Motion {
  const unit = 1 / (Math.abs(object.scale ?? 1) || 1);
  const now = velocityAt(project, object, t);
  const late = velocityAt(project, object, t - AIR_LAG);
  let lean = clamp((now.x * unit) / 4000, -0.28, 0.28);
  let bend = clamp(-late.x * unit * 0.07, -46, 46);
  let squash = clamp(Math.abs(now.y * unit) / 3200, 0, 0.24);

  const moves = moveClipsOf(project.clips, object.id);
  moves.forEach((clip, i) => {
    const end = clip.start + clip.duration;
    // Un traslado interrumpido por el siguiente no llega a frenar.
    if (moves[i + 1] && moves[i + 1].start < end + 1e-9) return;
    const ring = reboundWave(t - end);
    if (!ring) return;
    const from = positionAt(project, object, clip.start);
    const to = positionAt(project, object, end);
    const mean = { x: ((to.x - from.x) / clip.duration) * unit, y: ((to.y - from.y) / clip.duration) * unit };
    lean += clamp(mean.x / 2600, -0.22, 0.22) * ring;
    bend += clamp(mean.x * 0.06, -34, 34) * ring;
    squash -= clamp(Math.hypot(mean.x, mean.y) / 2200, 0, 0.26) * ring;
  });
  return { lean: lean * inertia, bend: bend * inertia, stretch: 1 + squash * inertia };
}

// ------------------------------------------------------------------ asomarse (peek)

export interface PeekState {
  /** Línea de recorte en px del escenario: se ve el lado `sign` de `axis = at`. */
  axis: 'x' | 'y';
  at: number;
  sign: 1 | -1;
  /** Centro de la caja de Ink mientras está asomado. */
  center: Vertex;
}

type Scene = Pick<Project, 'format' | 'clips' | 'objects'>;
type InkObject = Pick<Obj2D, 'id' | 'x' | 'y' | 'scale' | 'ink'>;

const backOut = (p: number) => 1 + 2.4 * Math.pow(p - 1, 3) + 1.4 * Math.pow(p - 1, 2);

/** Peek vigente en `t`: manda el clip `Asomarse` activo; si no, el modo fijo del objeto. */
export function peekAt(project: Scene, object: InkObject, t: number): PeekState | null {
  const config = normalizeInk(object.ink);
  let peek: InkPeek | null = config.peek.side === 'none' ? null : config.peek;
  let progress = 1;
  for (const clip of gesturesOf(project.clips, object.id)) {
    const spec = inkGestureOf(clip.parameters);
    if (spec.gesture !== 'peek' || !isLive(clip, t)) continue;
    const ramp = Math.min(0.45, clip.duration * 0.3);
    const tau = t - clip.start;
    peek = spec.peek;
    progress = tau < ramp ? backOut(tau / ramp)
      : tau > clip.duration - ramp ? smooth(clamp01((clip.duration - tau) / ramp)) : 1;
  }
  if (!peek) return null;

  const { w, h } = STAGE_SIZES[project.format];
  const at = positionAt(project, object, t);
  const scale = Math.abs(object.scale) || 1;
  let line: Pick<PeekState, 'axis' | 'at' | 'sign'>;
  let across = at;
  if (peek.side === 'left') line = { axis: 'x', at: 0, sign: 1 };
  else if (peek.side === 'right') line = { axis: 'x', at: w, sign: -1 };
  else if (peek.side === 'bottom') line = { axis: 'y', at: h, sign: -1 };
  else {
    const other = project.objects.find((o) => o.id === peek!.objectId && o.id !== object.id);
    if (!other) return null;
    const c = positionAt(project, other, t);
    const half = { x: (other.bw * Math.abs(other.scale)) / 2, y: (other.bh * Math.abs(other.scale)) / 2 };
    across = c;
    line = peek.edge === 'top' ? { axis: 'y', at: c.y - half.y, sign: -1 }
      : peek.edge === 'left' ? { axis: 'x', at: c.x - half.x, sign: -1 }
        : { axis: 'x', at: c.x + half.x, sign: 1 };
  }
  const [lo, hi] = line.axis === 'y' ? [EXTENT.top, EXTENT.bottom]
    : config.flipX ? [-EXTENT.right, -EXTENT.left] : [EXTENT.left, EXTENT.right];
  const shown = progress * peek.amount * (hi - lo) * scale - (1 - progress) * 14 * scale;
  const along = line.sign === 1 ? line.at - hi * scale + shown : line.at - lo * scale - shown;
  return { ...line, center: line.axis === 'x' ? { x: along, y: across.y } : { x: across.x, y: along } };
}

/** Centro de la caja en `t` (px del escenario): el del peek si está asomado o el de sus clips «Mover». */
export const inkCenterAt = (project: Scene, object: InkObject, t: number): Vertex =>
  peekAt(project, object, t)?.center ?? positionAt(project, object, t);

/** Semiplano visible del peek, expresado en coordenadas de la caja SVG (admite escala y rotación del objeto). */
function clipPolygon(peek: PeekState, object: { scale: number; rotation: number }): Vertex[] {
  const far = 20000;
  const [a, b] = peek.sign === 1 ? [peek.at, peek.at + far] : [peek.at - far, peek.at];
  const corners = peek.axis === 'x'
    ? [v(a, peek.center.y - far), v(b, peek.center.y - far), v(b, peek.center.y + far), v(a, peek.center.y + far)]
    : [v(peek.center.x - far, a), v(peek.center.x + far, a), v(peek.center.x + far, b), v(peek.center.x - far, b)];
  const angle = (-object.rotation * Math.PI) / 180;
  const scale = Math.abs(object.scale) || 1;
  return corners.map((p) => {
    const dx = (p.x - peek.center.x) / scale;
    const dy = (p.y - peek.center.y) / scale;
    return { x: INK_WIDTH / 2 + dx * Math.cos(angle) - dy * Math.sin(angle), y: INK_HEIGHT / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) };
  });
}

// ------------------------------------------------------------------ dibujo

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function mixColor(a: string, b: string, w: number): string {
  const [x, y] = [channels(a), channels(b)];
  return '#' + x.map((c, i) => Math.round(lerp(c, y[i], w)).toString(16).padStart(2, '0')).join('');
}
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

export const inkGradientId = (id: string) => `ink-grad-${id}`;
export const inkClipId = (id: string) => `ink-clip-${id}`;

function gradientDef(id: string, c: InkConfig): string {
  if (c.fillMode === 'solid') return '';
  const stops = `<stop offset="0%" stop-color="${c.fillColorStart}"/><stop offset="55%" stop-color="${mixColor(c.fillColorStart, c.fillColorEnd, 0.6)}"/><stop offset="100%" stop-color="${c.fillColorEnd}"/>`;
  if (c.gradientType === 'radial') {
    const fx = c.flipX ? 0.68 : 0.32;
    return `<radialGradient id="${inkGradientId(id)}" cx="${c.flipX ? 0.6 : 0.4}" cy="0.42" r="0.68" fx="${fx}" fy="0.34">${stops}</radialGradient>`;
  }
  const a = (c.gradientAngle * Math.PI) / 180;
  const [dx, dy] = [Math.cos(a) / 2, Math.sin(a) / 2];
  return `<linearGradient id="${inkGradientId(id)}" x1="${f(0.5 - dx)}" y1="${f(0.5 - dy)}" x2="${f(0.5 + dx)}" y2="${f(0.5 + dy)}">${stops}</linearGradient>`;
}

/** Recorta un ojo (o su pupila) con los párpados superior e inferior. */
const lids = (points: Vertex[], cx: number, cy: number, ry: number, pose: Pose, side: -1 | 1) =>
  points.map((p) => {
    // `slant > 0`: el borde interior (hacia el otro ojo) baja (enojo); `< 0`: baja el exterior (tristeza).
    const upper = cy + ry * (1 - 1.5 * pose.lid) + pose.slant * (p.x - cx) * side;
    const lower = cy - ry * (1 - 1.5 * pose.cheek) - 0.012 * (p.x - cx) ** 2;
    const top = pose.lid || pose.slant ? Math.min(p.y, upper) : p.y;
    return { x: p.x, y: pose.cheek ? Math.max(top, Math.min(lower, upper)) : top };
  });

function eyesMarkup(pose: Pose, d: Deformation, gaze: Vertex): string {
  const eyes = [
    { cx: -19, cy: 62, size: pose.sizeL, open: pose.openL, side: -1 as const },
    { cx: 23, cy: 64, size: pose.sizeR, open: pose.openR, side: 1 as const },
  ];
  return eyes.map(({ cx, cy, size, open, side }) => {
    const rx = 14 * size;
    const ry = Math.max(1.2, 18 * size * open);
    const white = lids(ellipse(cx, cy, rx, ry), cx, cy, ry, pose, side);
    const pr = Math.min(7.5 * pose.pupil, rx * 0.72);
    // La mirada se calcula en el marco sin voltear.
    const px = cx + gaze.x * (rx - pr) * 0.95;
    const py = cy + gaze.y * Math.max(0, ry - pr) * 0.85;
    const pupil = lids(ellipse(px, py, pr, Math.min(pr * 1.1, ry * 0.9)), cx, cy, ry, pose, side);
    const glint = lids(ellipse(px - pr * 0.35, py + pr * 0.4, pr * 0.28, Math.min(pr * 0.28, ry * 0.3), 0, 12), cx, cy, ry, pose, side);
    return `<path data-ink="eye" d="${pathOf(white.map((p) => deform(p, d)))}" fill="#ffffff"/>`
      + `<path data-ink="pupil" d="${pathOf(pupil.map((p) => deform(p, d)))}" fill="#07080d"/>`
      + `<path d="${pathOf(glint.map((p) => deform(p, d)))}" fill="#ffffff"/>`;
  }).join('');
}

function dropsMarkup(pose: Pose, c: InkConfig, d: Deformation): string {
  if (pose.drops <= 0.01) return '';
  const fill = mixColor(c.fillColorStart, c.fillColorEnd, c.fillMode === 'solid' ? 0 : 0.35);
  const seeds = [[-58, 105, -70, 95, 7], [-30, 140, -34, 135, 4.5], [52, 108, 66, 105, 6], [64, 80, 86, 62, 4], [12, 165, 8, 150, 3.5]];
  const t = pose.dropPhase;
  return seeds.map(([x, y, vx, vy, r]) => {
    const at = deform({ x: x + vx * t, y: y + vy * t - 120 * t * t }, { ...d, bend: 0 });
    return `<circle data-ink="drop" cx="${f(at.x)}" cy="${f(at.y)}" r="${f(r * (1 - 0.35 * t))}" fill="${fill}" opacity="${f(pose.drops)}"/>`;
  }).join('');
}

export interface InkFrame {
  deformation: Deformation;
  pose: Pose;
  gaze: Vertex;
  peek: PeekState | null;
}

/** Estado completo de Ink en el instante `t`. */
export function inkFrame(project: Scene, object: InkObject & { rotation: number }, t: number): InkFrame {
  const config = normalizeInk(object.ink);
  const pose = poseAt(project.clips, object.id, config, t);
  const motion = motionAt(project, object, t, config.inertia);
  const peek = peekAt(project, object, t);
  const mirror = config.flipX ? -1 : 1;
  // Al asomarse inclina el cuerpo hacia la parte visible.
  const peekLean = peek?.axis === 'x' ? 0.09 * peek.sign : 0;
  const deformation: Deformation = {
    stretch: clamp(config.stretch * pose.stretch * motion.stretch, 0.45, 2.2),
    lean: pose.lean + (motion.lean + peekLean) * mirror,
    bend: pose.bend + motion.bend * mirror,
    flipX: config.flipX,
    lift: pose.lift,
    shake: pose.shake,
  };
  const center = peek?.center ?? positionAt(project, object, t);
  let dir: Vertex;
  if (config.lookMode === 'angle') {
    const a = (config.lookAngle * Math.PI) / 180;
    dir = { x: Math.cos(a), y: Math.sin(a) };
  } else {
    const eyes = stageToCentered(project.format, { x: center.x, y: center.y + 30 * object.scale });
    const dx = config.lookX - eyes.x;
    const dy = config.lookY - eyes.y;
    const reach = Math.max(220, Math.hypot(dx, dy));
    dir = { x: dx / reach, y: dy / reach };
  }
  const gaze = { x: clamp(dir.x + pose.gazeX, -1, 1) * mirror, y: clamp(dir.y + pose.gazeY, -1, 1) };
  return { deformation, pose, gaze, peek };
}

/** Contenido interior del `<svg>` de Ink para un fotograma. */
export function inkInner(id: string, raw: InkConfig, frame: InkFrame, object: { scale: number; rotation: number }): string {
  const c = normalizeInk(raw);
  const { deformation: d, pose, gaze, peek } = frame;
  const clip = peek ? `<clipPath id="${inkClipId(id)}"><path d="${pathOf(clipPolygon(peek, object))}"/></clipPath>` : '';
  const defs = gradientDef(id, c) + clip;
  const fill = c.fillMode === 'solid' ? c.fillColorStart : `url(#${inkGradientId(id)})`;
  // Las luces se adaptan al color: reflejos teñidos y más discretos sobre rellenos claros.
  const light = luminance(c.fillColorStart);
  const shine = mixColor('#ffffff', c.fillColorStart, 0.12);
  const rim = mixColor(c.fillColorStart, '#ffffff', 0.55);
  const body = pathOf(bodyOutline(d));
  return (defs ? `<defs>${defs}</defs>` : '')
    + `<g data-ink="root"${peek ? ` clip-path="url(#${inkClipId(id)})"` : ''}>`
    + `<path data-ink="body" d="${body}" fill="${fill}" stroke="${c.strokeColor}" stroke-width="${f(c.strokeWidth)}" stroke-linejoin="round"/>`
    + `<path data-ink="rim" d="${pathOf(RIM.map((p) => deform(p, d)), false)}" fill="none" stroke="${rim}" stroke-width="5" stroke-linecap="round" opacity="0.55"/>`
    + `<path data-ink="specular" d="${pathOf(SPECULAR.map((p) => deform(p, d)))}" fill="${shine}" opacity="${f(0.62 - 0.22 * light)}"/>`
    + `<path data-ink="spark" d="${pathOf(SPARK.map((p) => deform(p, d)))}" fill="${shine}" opacity="${f(0.85 - 0.2 * light)}"/>`
    + eyesMarkup(pose, d, gaze)
    + dropsMarkup(pose, c, d)
    + '</g>';
}

const wrap = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${INK_WIDTH} ${INK_HEIGHT}" width="100%" height="100%" overflow="visible" style="overflow:visible" data-ink-character="">${inner}</svg>`;

/** SVG de reposo (el que se guarda en el objeto); en escena `runtime` lo redibuja en cada `t`. */
export function inkSvg(id: string, raw: InkConfig | undefined): string {
  const config = normalizeInk(raw);
  const pose = emotionPose(config.emotion, 0.3);
  const deformation: Deformation = { stretch: config.stretch * pose.stretch, lean: pose.lean, bend: pose.bend, flipX: config.flipX, lift: 0, shake: 0 };
  const gaze = { x: pose.gazeX * (config.flipX ? -1 : 1), y: pose.gazeY };
  return wrap(inkInner(id, config, { deformation, pose, gaze, peek: null }, { scale: 1, rotation: 0 }));
}

/** Geometría de reposo (px respecto al centro de la caja, +Y abajo) para exportar a Manim. */
export function inkShapes(raw: InkConfig | undefined) {
  const config = normalizeInk(raw);
  const pose = emotionPose(config.emotion, 0.3);
  const d: Deformation = { stretch: config.stretch * pose.stretch, lean: pose.lean, bend: pose.bend, flipX: config.flipX, lift: 0, shake: 0 };
  const place = (points: Vertex[]) => points.map((p) => deform(p, d)).map((p) => ({ x: p.x - INK_WIDTH / 2, y: p.y - INK_HEIGHT / 2 }));
  const mirror = config.flipX ? -1 : 1;
  const eye = (cx: number, cy: number, size: number, open: number, side: -1 | 1) => {
    const ry = Math.max(1.2, 18 * size * open);
    const px = cx + pose.gazeX * mirror * 5;
    const py = cy + pose.gazeY * 6;
    return {
      white: place(lids(ellipse(cx, cy, 14 * size, ry, 0, 24), cx, cy, ry, pose, side)),
      pupil: place(lids(ellipse(px, py, 7.5 * pose.pupil, 8 * pose.pupil, 0, 20), cx, cy, ry, pose, side)),
    };
  };
  return {
    body: place(BODY.filter((_, i) => i % 4 === 0)),
    specular: place(SPECULAR),
    spark: place(SPARK),
    eyes: [eye(-19, 62, pose.sizeL, pose.openL, -1), eye(23, 64, pose.sizeR, pose.openR, 1)],
    shine: mixColor('#ffffff', config.fillColorStart, 0.12),
  };
}
