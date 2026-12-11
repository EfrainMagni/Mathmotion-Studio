import {
  DEFAULT_GUIDE_WIDTH, DEFAULT_PLANE, PARAMETRIC_3D_DEFAULTS, PLANE_3D_DEFAULTS, PLANE_STROKE_LIMITS, SURFACE_COLOR_MODES, SURFACE_DEFAULTS, SURFACE_LIMITS, clampTilt, clampYaw, planeIs3D,
  VECTOR_FIELD_DEFAULTS, VECTOR_FIELD_LIMITS, VECTOR_FIELD_MAX, VECTOR_FIELD_MAX_ARROWS, VECTOR_FIELD_MAX_ARROWS_3D, VECTOR_FIELD_PALETTES,
  type PlaneDash, type PlaneGeometry, type PlanePlot, type SurfaceColorMode, type PlanePoint, type PlaneProjection, type PlaneShift, type PlaneView,
  type VectorFieldConfig, type VectorFieldPalette,
  REVOLUTION_DEFAULTS, REVOLUTION_LIMITS, type PlaneRevolution, type RevolutionAxis,
} from '../types';

/** Límite de líneas por dirección (cuadrícula principal + subcuadrícula): protege el DOM de rangos absurdos. */
const MAX_LINES = 400;
const PLOT_SAMPLES = 200;
const HEX = /^#[\da-f]{3,8}$/i;
const SERIF = `'STIX Two Text','Latin Modern Roman','Times New Roman',Georgia,serif`;

const finite = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const f = (value: number) => String(Math.round(value * 1000) / 1000);
const clean = (value: number) => Math.round(value * 1e10) / 1e10;
const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Desplazamiento `(x, y, z)` de un sub-elemento (clip `shift3d`), en unidades matemáticas de los ejes. */
interface Shift3 { x: number; y: number; z: number }
const NO_SHIFT: Shift3 = { x: 0, y: 0, z: 0 };
const shiftOf = (shifts: readonly PlaneShift[], key: string): Shift3 => {
  const hit = shifts.find((entry) => entry.key === key);
  return hit ? { x: hit.dx, y: hit.dy, z: hit.dz } : NO_SHIFT;
};

/**
 * Completa y sanea una geometría (archivos antiguos, entradas libres del inspector):
 * rangos con `max > min`, pasos positivos, subdivisiones enteras y colores hexadecimales válidos.
 */
/** Geometría de entrada aún sin sanear: los campos vectoriales pueden venir parciales (archivos editados a mano). */
export type PlaneInput = Omit<Partial<PlaneGeometry>, 'vectorFields'> & { vectorFields?: readonly unknown[] };

export function normalizePlane(input: PlaneInput = {}): PlaneGeometry {
  const d = DEFAULT_PLANE;
  const p = { ...d } as PlaneGeometry;
  for (const key of Object.keys(d) as (keyof PlaneGeometry)[]) {
    const value = (input as Record<string, unknown>)[key];
    if (value !== undefined && typeof value === typeof d[key]) (p as unknown as Record<string, unknown>)[key] = value;
  }
  p.width = clamp(finite(p.width, d.width), 20, 20000);
  p.height = clamp(finite(p.height, d.height), 20, 20000);
  p.xMin = finite(p.xMin, d.xMin);
  p.yMin = finite(p.yMin, d.yMin);
  p.xMax = finite(p.xMax, d.xMax) > p.xMin ? finite(p.xMax, d.xMax) : p.xMin + 1;
  p.yMax = finite(p.yMax, d.yMax) > p.yMin ? finite(p.yMax, d.yMax) : p.yMin + 1;
  p.xStep = finite(p.xStep, d.xStep) > 0 ? p.xStep : d.xStep;
  p.yStep = finite(p.yStep, d.yStep) > 0 ? p.yStep : d.yStep;
  p.subdivisions = clamp(Math.round(finite(p.subdivisions, d.subdivisions)), 1, 10);
  p.axisWidth = clamp(finite(p.axisWidth, d.axisWidth), 0, 40);
  p.gridWidth = clamp(finite(p.gridWidth, d.gridWidth), 0, 40);
  p.subGridWidth = clamp(finite(p.subGridWidth, d.subGridWidth), 0, 40);
  p.gridOpacity = clamp(finite(p.gridOpacity, d.gridOpacity), 0, 1);
  p.subGridOpacity = clamp(finite(p.subGridOpacity, d.subGridOpacity), 0, 1);
  p.tickLength = clamp(finite(p.tickLength, d.tickLength), 0, 200);
  p.numberSize = clamp(finite(p.numberSize, d.numberSize), 4, 200);
  for (const key of ['axisColor', 'gridColor', 'subGridColor', 'numberColor'] as const) {
    if (!HEX.test(p[key])) p[key] = d[key];
  }
  if (p.arrowTips !== 'both' && p.arrowTips !== 'positive' && p.arrowTips !== 'none') p.arrowTips = d.arrowTips;
  p.xLabel = p.xLabel.slice(0, 12);
  p.yLabel = p.yLabel.slice(0, 12);
  const plots = normalizePlots(input.plots);
  const points = normalizePoints(input.points);
  if (plots.length) p.plots = plots;
  else delete p.plots;
  if (points.length) p.points = points;
  else delete p.points;
  const fields = normalizeVectorFields(input.vectorFields);
  if (fields.length) p.vectorFields = fields;
  else delete p.vectorFields;
  const revolutions = normalizeRevolutions(input.revolutions);
  if (revolutions.length) p.revolutions = revolutions;
  else delete p.revolutions;
  normalize3D(p, input);
  return p;
}

/**
 * Campos del modo 3D: solo se conservan los que difieren del valor por defecto, de modo que un plano 2D
 * (o un archivo antiguo) sigue siendo idéntico tras normalizarlo.
 */
function normalize3D(p: PlaneGeometry, input: PlaneInput) {
  const dflt = PLANE_3D_DEFAULTS;
  delete p.enable3D; delete p.tiltAngle; delete p.yawAngle;
  delete p.zMin; delete p.zMax; delete p.zStep; delete p.zLabel; delete p.zColor;
  if (input.enable3D === true) p.enable3D = true;
  const tilt = clampTilt(finite(input.tiltAngle, 0));
  if (tilt > 0) p.tiltAngle = tilt;
  const yaw = clampYaw(finite(input.yawAngle, 0));
  if (yaw !== 0) p.yawAngle = yaw;
  const zMin = finite(input.zMin, dflt.zMin);
  const zMax = finite(input.zMax, dflt.zMax) > zMin ? finite(input.zMax, dflt.zMax) : zMin + 1;
  const zStep = finite(input.zStep, dflt.zStep) > 0 ? finite(input.zStep, dflt.zStep) : dflt.zStep;
  if (zMin !== dflt.zMin) p.zMin = zMin;
  if (zMax !== dflt.zMax) p.zMax = zMax;
  if (zStep !== dflt.zStep) p.zStep = zStep;
  if (typeof input.zLabel === 'string' && input.zLabel.slice(0, 12) !== dflt.zLabel) p.zLabel = input.zLabel.slice(0, 12);
  if (typeof input.zColor === 'string' && HEX.test(input.zColor) && input.zColor.toLowerCase() !== dflt.zColor.toLowerCase()) p.zColor = input.zColor;
}

/** Rango, paso, etiqueta y color efectivos del eje Z (con los valores por defecto aplicados). */
export function zAxisOf(p: Pick<PlaneGeometry, 'zMin' | 'zMax' | 'zStep' | 'zLabel' | 'zColor'>) {
  const d = PLANE_3D_DEFAULTS;
  const zMin = p.zMin ?? d.zMin;
  return {
    zMin, zMax: (p.zMax ?? d.zMax) > zMin ? (p.zMax ?? d.zMax) : zMin + 1,
    zStep: (p.zStep ?? d.zStep) > 0 ? (p.zStep ?? d.zStep) : d.zStep,
    zLabel: p.zLabel ?? d.zLabel, zColor: p.zColor ?? d.zColor,
  };
}

// ------------------------------------------------------------------ gráficas y puntos

export const PLOT_COLORS = ['#FFFF00', '#83C167', '#FF8080', '#FC6255', '#58C4DD'];
const ITEM_ID = /^[a-z]{1,3}\d{1,6}$/;
const optionalNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const hexOr = (value: unknown, fallback: string) => (typeof value === 'string' && HEX.test(value) ? value : fallback);
const optionalHex = (value: unknown) => (typeof value === 'string' && HEX.test(value) ? value : undefined);
const dashOf = (value: unknown): PlaneDash | undefined => (value === 'solid' || value === 'dashed' || value === 'dotted' ? value : undefined);

/**
 * Patrón `stroke-dasharray` (unidades del plano) para un estilo de trazo y un grosor, o `null` si es continuo.
 * La punteada usa guiones de longitud 0 con extremos redondeados (puntos perfectos de diámetro = grosor).
 */
export function dashPattern(dash: PlaneDash | undefined, width: number): number[] | null {
  const w = Math.max(0.5, width);
  if (dash === 'dashed') return [Math.max(4, 4 * w), Math.max(3.5, 3.4 * w)];
  if (dash === 'dotted') return [0, Math.max(3, 2.4 * w)];
  return null;
}
/** Atributos SVG del estilo de trazo; `data-mm-dash` permite al runtime trazar progresivamente sin perder el patrón. */
function dashAttrs(dash: PlaneDash | undefined, width: number) {
  const pattern = dashPattern(dash, width);
  if (!pattern) return ' stroke-linecap="round"';
  const value = pattern.map(f).join(' ');
  return ` stroke-dasharray="${value}" data-mm-dash="${value}" stroke-linecap="${dash === 'dotted' ? 'round' : 'butt'}"`;
}

/** Identificadores únicos con prefijo (`f1`, `pt2`…): se reasignan si faltan, son inválidos o están repetidos. */
function uniqueId(raw: unknown, prefix: string, taken: Set<string>) {
  if (typeof raw === 'string' && ITEM_ID.test(raw) && !taken.has(raw)) return raw;
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

function normalizePlots(input: unknown): PlanePlot[] {
  if (!Array.isArray(input)) return [];
  const taken = new Set<string>();
  const out: PlanePlot[] = [];
  for (const item of input.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const id = uniqueId(item.id, 'f', taken);
    taken.add(id);
    out.push({
      id, kind: item.kind === 'z_of_xy' || item.kind === 'parametric_3d' ? item.kind : undefined,
      expression: typeof item.expression === 'string' ? item.expression.slice(0, 200) : '',
      ...(item.kind === 'parametric_3d' ? parametricFields(item) : {}),
      ...(item.kind === 'z_of_xy' ? surfaceFields(item) : {}),
      color: hexOr(item.color, PLOT_COLORS[0]), width: clamp(finite(item.width, 3), 0.5, 40),
      xStart: optionalNumber(item.xStart), xEnd: optionalNumber(item.xEnd),
      strokeDash: dashOf(item.strokeDash) === 'solid' ? undefined : dashOf(item.strokeDash),
      outlineColor: optionalHex(item.outlineColor),
      outlineWidth: optionalNumber(item.outlineWidth) !== undefined && item.outlineWidth > 0
        ? clamp(item.outlineWidth, PLANE_STROKE_LIMITS.plotOutline.min, PLANE_STROKE_LIMITS.plotOutline.max) : undefined,
      visible: item.visible !== false,
    });
  }
  return out;
}

/** Rango `[lo, hi]` válido (`hi > lo`) o `undefined`. */
function optionalRange(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const [lo, hi] = value;
  return typeof lo === 'number' && typeof hi === 'number' && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo ? [lo, hi] : undefined;
}

/**
 * Campos opcionales de una superficie `z_of_xy`: solo se conservan los definidos (proyectos antiguos = sin campos, y se
 * dibujan con `SURFACE_DEFAULTS`); los numéricos se acotan a `SURFACE_LIMITS`.
 */
function surfaceFields(item: Record<string, unknown>): Partial<PlanePlot> {
  const num = (value: unknown, limits: { min: number; max: number }) => {
    const v = optionalNumber(value);
    return v === undefined ? undefined : clamp(v, limits.min, limits.max);
  };
  const mode = SURFACE_COLOR_MODES.find((entry) => entry === item.colorMode);
  const resolution = num(item.resolution, SURFACE_LIMITS.resolution);
  return {
    surfaceOpacity: num(item.surfaceOpacity, SURFACE_LIMITS.surfaceOpacity),
    meshVisible: typeof item.meshVisible === 'boolean' ? item.meshVisible : undefined,
    meshColor: optionalHex(item.meshColor),
    meshWidth: num(item.meshWidth, SURFACE_LIMITS.meshWidth),
    meshOpacity: num(item.meshOpacity, SURFACE_LIMITS.meshOpacity),
    resolution: resolution === undefined ? undefined : Math.round(resolution),
    colorMode: mode,
    colorB: optionalHex(item.colorB),
    borderVisible: typeof item.borderVisible === 'boolean' ? item.borderVisible : undefined,
    borderColor: optionalHex(item.borderColor),
    borderWidth: num(item.borderWidth, SURFACE_LIMITS.borderWidth),
    borderOpacity: num(item.borderOpacity, SURFACE_LIMITS.borderOpacity),
    xRange: optionalRange(item.xRange),
    yRange: optionalRange(item.yRange),
  };
}

/** Campos de una curva `parametric_3d`: expresiones (por defecto la circunferencia `z = 2`) e intervalo `[tMin, tMax]` con `tMax > tMin`. */
function parametricFields(item: Record<string, unknown>): Pick<PlanePlot, 'xExpr' | 'yExpr' | 'zExpr' | 'tMin' | 'tMax'> {
  const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value.slice(0, 200) : fallback);
  const tMin = finite(item.tMin, PARAMETRIC_3D_DEFAULTS.tMin);
  const tMax = finite(item.tMax, PARAMETRIC_3D_DEFAULTS.tMax);
  return {
    xExpr: text(item.xExpr, PARAMETRIC_3D_DEFAULTS.xExpr), yExpr: text(item.yExpr, PARAMETRIC_3D_DEFAULTS.yExpr), zExpr: text(item.zExpr, PARAMETRIC_3D_DEFAULTS.zExpr),
    tMin, tMax: tMax > tMin ? tMax : tMin + 1,
  };
}

function normalizePoints(input: unknown): PlanePoint[] {
  if (!Array.isArray(input)) return [];
  const taken = new Set<string>();
  const out: PlanePoint[] = [];
  for (const item of input.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const id = uniqueId(item.id, 'pt', taken);
    taken.add(id);
    out.push({
      id, x: finite(item.x, 0), y: finite(item.y, 0), z: optionalNumber(item.z) ? item.z : undefined,
      color: hexOr(item.color, '#FF8080'),
      radius: clamp(finite(item.radius, 5), 1, 60),
      label: typeof item.label === 'string' && item.label.trim() ? item.label.slice(0, 24) : undefined,
      showGuideLines: item.showGuideLines === true ? true : undefined,
      strokeColor: optionalHex(item.strokeColor),
      strokeWidth: optionalNumber(item.strokeWidth) !== undefined && item.strokeWidth > 0
        ? clamp(item.strokeWidth, PLANE_STROKE_LIMITS.pointStroke.min, PLANE_STROKE_LIMITS.pointStroke.max) : undefined,
      guideColor: optionalHex(item.guideColor),
      guideWidth: optionalNumber(item.guideWidth) !== undefined
        ? clamp(item.guideWidth, PLANE_STROKE_LIMITS.guideWidth.min, PLANE_STROKE_LIMITS.guideWidth.max) : undefined,
      guideDash: dashOf(item.guideDash),
      visible: item.visible !== false,
    });
  }
  return out;
}

/**
 * Campos vectoriales: ids únicos (`vf1`…), expresiones recortadas a 200 caracteres y números acotados a
 * `VECTOR_FIELD_LIMITS`; lo que falte toma el valor de `VECTOR_FIELD_DEFAULTS` (archivos antiguos o parciales).
 */
function normalizeVectorFields(input: unknown): VectorFieldConfig[] {
  if (!Array.isArray(input)) return [];
  const d = VECTOR_FIELD_DEFAULTS;
  const L = VECTOR_FIELD_LIMITS;
  const taken = new Set<string>();
  const out: VectorFieldConfig[] = [];
  const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value.slice(0, 200) : fallback);
  const num = (value: unknown, fallback: number, limits: { min: number; max: number }) => clamp(finite(value, fallback), limits.min, limits.max);
  for (const item of input.slice(0, VECTOR_FIELD_MAX)) {
    if (!item || typeof item !== 'object') continue;
    const id = uniqueId(item.id, 'vf', taken);
    taken.add(id);
    out.push({
      id,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.slice(0, 24) : undefined,
      visible: item.visible !== false,
      exprX: text(item.exprX, d.exprX), exprY: text(item.exprY, d.exprY), exprZ: text(item.exprZ, d.exprZ),
      stepX: num(item.stepX, d.stepX, L.step), stepY: num(item.stepY, d.stepY, L.step), stepZ: num(item.stepZ, d.stepZ, L.step),
      maxLength: num(item.maxLength, d.maxLength, L.maxLength),
      normalize: item.normalize === true,
      colorMode: item.colorMode === 'solid' ? 'solid' : 'magnitude',
      color: hexOr(item.color, d.color),
      palette: item.palette === 'plasma' || item.palette === 'viridis' ? item.palette : 'manim',
      strokeWidth: num(item.strokeWidth, d.strokeWidth, L.strokeWidth),
      opacity: num(item.opacity, d.opacity, L.opacity),
    });
  }
  return out;
}

const nextId = (items: { id: string }[] | undefined, prefix: string) =>
  `${prefix}${(items ?? []).reduce((max, item) => Math.max(max, Number(item.id.replace(/\D/g, '')) || 0), 0) + 1}`;

/** Gráfica nueva (recta `x` por defecto) con el siguiente color de la paleta. */
export function newPlot(plane: PlaneGeometry): PlanePlot {
  const plots = plane.plots ?? [];
  return { id: nextId(plots, 'f'), expression: 'x', color: PLOT_COLORS[plots.length % PLOT_COLORS.length], width: 3, visible: true };
}

/** Superficie `z = f(x, y)` nueva (`sin(x)*cos(y)` por defecto, en azul Manim). */
export function newSurface(plane: PlaneGeometry): PlanePlot {
  const plots = plane.plots ?? [];
  return { id: nextId(plots, 'f'), kind: 'z_of_xy', expression: 'sin(x)*cos(y)', color: '#58C4DD', width: 1, visible: true };
}

/** Curva paramétrica 3D nueva: circunferencia de radio √2 a la altura `z = 2` (intersección de un cilindro y un plano). */
export function newCurve3d(plane: PlaneGeometry): PlanePlot {
  const plots = plane.plots ?? [];
  return {
    id: nextId(plots, 'f'), kind: 'parametric_3d', expression: '', color: '#FFFF00', width: 3, visible: true,
    xExpr: PARAMETRIC_3D_DEFAULTS.xExpr, yExpr: PARAMETRIC_3D_DEFAULTS.yExpr, zExpr: PARAMETRIC_3D_DEFAULTS.zExpr,
    tMin: PARAMETRIC_3D_DEFAULTS.tMin, tMax: PARAMETRIC_3D_DEFAULTS.tMax,
  };
}

/** Ejemplos rápidos de curvas 3D para el inspector. */
export const CURVE3D_EXAMPLES: readonly { id: string; label: string; xExpr: string; yExpr: string; zExpr: string; tMin: number; tMax: number }[] = [
  { id: 'circle', label: 'Circunferencia intersección z=2', xExpr: 'sqrt(2)*cos(t)', yExpr: 'sqrt(2)*sin(t)', zExpr: '2', tMin: 0, tMax: 6.2832 },
  { id: 'helix', label: 'Hélice 3D', xExpr: 'cos(t)', yExpr: 'sin(t)', zExpr: 't/4', tMin: 0, tMax: 18.8496 },
  { id: 'parabola', label: 'Corte parabólico', xExpr: 't', yExpr: '1', zExpr: 't^2', tMin: -2, tMax: 2 },
];

/** Punto nuevo en el origen (o en el centro del rango si el origen queda fuera). */
export function newPoint(plane: PlaneGeometry): PlanePoint {
  const p = normalizePlane(plane);
  const inside = p.xMin <= 0 && p.xMax >= 0 && p.yMin <= 0 && p.yMax >= 0;
  return {
    id: nextId(p.points, 'pt'), x: inside ? 0 : clean((p.xMin + p.xMax) / 2), y: inside ? 0 : clean((p.yMin + p.yMax) / 2),
    color: '#FF8080', radius: 5, visible: true,
  };
}

/** Presets de campos vectoriales famosos (inspector, 1 clic). */
export const VECTOR_FIELD_PRESETS: readonly { id: string; label: string; exprX: string; exprY: string; exprZ: string; threeD?: boolean }[] = [
  { id: 'rotational', label: 'Rotacional (−y, x)', exprX: '-y', exprY: 'x', exprZ: '0' },
  { id: 'source', label: 'Radial / Fuente (x, y)', exprX: 'x', exprY: 'y', exprZ: '0' },
  { id: 'saddle', label: 'Silla de montar (x, −y)', exprX: 'x', exprY: '-y', exprZ: '0' },
  { id: 'waves', label: 'Ondas (sin y, cos x)', exprX: 'sin(y)', exprY: 'cos(x)', exprZ: '0' },
  { id: 'spiral3d', label: 'Espiral 3D (−y, x, 0.3z)', exprX: '-y', exprY: 'x', exprZ: '0.3z', threeD: true },
];

/** Campo vectorial nuevo: rotacional clásico `F = (−y, x, 0)` con coloreado por magnitud (paleta Manim). */
export function newVectorField(plane: PlaneGeometry, preset?: Partial<Pick<VectorFieldConfig, 'exprX' | 'exprY' | 'exprZ' | 'label'>>): VectorFieldConfig {
  const d = VECTOR_FIELD_DEFAULTS;
  return {
    id: nextId(plane.vectorFields, 'vf'), label: 'F(x,y)', visible: true,
    exprX: d.exprX, exprY: d.exprY, exprZ: d.exprZ, stepX: d.stepX, stepY: d.stepY, stepZ: d.stepZ,
    maxLength: d.maxLength, normalize: d.normalize, colorMode: d.colorMode, color: d.color, palette: d.palette,
    strokeWidth: d.strokeWidth, opacity: d.opacity, ...preset,
  };
}

// ------------------------------------------------------------------ evaluador matemático seguro (sin eval)

type Ast =
  | { t: 'num'; v: number }
  | { t: 'const'; name: 'pi' | 'e' }
  | { t: 'x' }
  | { t: 'y' }
  | { t: 'z' }
  | { t: 'param' }
  | { t: 'neg'; a: Ast }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Ast; b: Ast }
  | { t: 'fn'; name: FnName; a: Ast };
type FnName = 'sin' | 'cos' | 'tan' | 'sqrt' | 'abs' | 'ln' | 'log' | 'exp';
type Token = { k: 'num'; v: number } | { k: 'id'; v: string } | { k: 'op'; v: string };

const FUNCTIONS: Record<FnName, (value: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const PYTHON_FN: Record<FnName, string> = {
  sin: 'np.sin', cos: 'np.cos', tan: 'np.tan', sqrt: 'np.sqrt', abs: 'np.abs', ln: 'np.log', log: 'np.log10', exp: 'np.exp',
};
const KNOWN_NAMES = ['sqrt', 'sin', 'cos', 'tan', 'abs', 'exp', 'log', 'ln', 'pi', '\u03c0', 'e', 'x', 'y', 'z', 't'];
const MAX_EXPRESSION = 200;
const MAX_DEPTH = 60;

/** Parte «xsin» en [«x», «sin»] y «pix» en [«pi», «x»]; `null` si hay letras desconocidas. */
function splitName(text: string): string[] | null {
  if (!text) return [];
  for (const name of KNOWN_NAMES) {
    if (!text.startsWith(name)) continue;
    const rest = splitName(text.slice(name.length));
    if (rest) return [name, ...rest];
  }
  return null;
}

function tokenize(source: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) { i++; continue; }
    const number = /^(?:\d+\.?\d*|\.\d+)/.exec(source.slice(i));
    if (number) { tokens.push({ k: 'num', v: Number(number[0]) }); i += number[0].length; continue; }
    const word = /^[A-Za-z\u03c0]+/.exec(source.slice(i));
    if (word) {
      const parts = splitName(word[0].toLowerCase());
      if (!parts) return null;
      for (const part of parts) tokens.push({ k: 'id', v: part === '\u03c0' ? 'pi' : part });
      i += word[0].length;
      continue;
    }
    if (c === '*' && source[i + 1] === '*') { tokens.push({ k: 'op', v: '^' }); i += 2; continue; }
    if ('+-*/^()'.includes(c)) { tokens.push({ k: 'op', v: c }); i++; continue; }
    return null;
  }
  return tokens;
}

/**
 * Analiza `expression` (modo `x`: variable `x`; `xy`: también `y`; `xyz`: `x`, `y` y `z`; `t`: solo el parámetro `t`);
 * `null` si no es válida. Admite multiplicación implícita (`2x`, `3(x+1)`, `x sin(x)`, `xy`). Fuera de los modos
 * `xy`/`xyz` una `y` no es válida, y una `z` solo lo es en `xyz`.
 */
function parseExpression(expression: string, mode: 'x' | 'xy' | 'xyz' | 't' = 'x'): Ast | null {
  if (!expression.trim() || expression.length > MAX_EXPRESSION) return null;
  const tokens = tokenize(expression);
  if (!tokens?.length) return null;
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const isOp = (token: Token | undefined, value: string) => token?.k === 'op' && token.v === value;
  const fail = (): never => { throw new Error('expresión no válida'); };
  const guard = <T,>(fn: () => T): T => {
    if (++depth > MAX_DEPTH) fail();
    try { return fn(); } finally { depth--; }
  };

  const expr = (): Ast => guard(() => {
    let a = term();
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      const op = (tokens[pos++] as { v: '+' | '-' }).v;
      a = { t: 'bin', op, a, b: term() };
    }
    return a;
  });
  const term = (): Ast => {
    let a = unary();
    for (;;) {
      const token = peek();
      if (isOp(token, '*') || isOp(token, '/')) {
        pos++;
        a = { t: 'bin', op: (token as { v: '*' | '/' }).v, a, b: unary() };
      } else if (token && (token.k === 'num' || token.k === 'id' || isOp(token, '('))) {
        a = { t: 'bin', op: '*', a, b: power() }; // multiplicación implícita
      } else return a;
    }
  };
  const unary = (): Ast => guard(() => {
    if (isOp(peek(), '-')) { pos++; return { t: 'neg', a: unary() }; }
    if (isOp(peek(), '+')) { pos++; return unary(); }
    return power();
  });
  const power = (): Ast => {
    const base = atom();
    if (isOp(peek(), '^')) { pos++; return { t: 'bin', op: '^', a: base, b: unary() }; }
    return base;
  };
  const atom = (): Ast => {
    const token = tokens[pos++];
    if (!token) return fail();
    if (token.k === 'num') return { t: 'num', v: token.v };
    if (isOp(token, '(')) {
      const inner = expr();
      if (!isOp(tokens[pos++], ')')) fail();
      return inner;
    }
    if (token.k === 'id') {
      if (token.v === 'x' && mode !== 't') return { t: 'x' };
      if (token.v === 'y' && (mode === 'xy' || mode === 'xyz')) return { t: 'y' };
      if (token.v === 'z' && mode === 'xyz') return { t: 'z' };
      if (token.v === 't' && mode === 't') return { t: 'param' };
      if (token.v === 'pi' || token.v === 'e') return { t: 'const', name: token.v };
      if (token.v in FUNCTIONS) {
        if (!isOp(tokens[pos++], '(')) fail();
        const arg = expr();
        if (!isOp(tokens[pos++], ')')) fail();
        return { t: 'fn', name: token.v as FnName, a: arg };
      }
    }
    return fail();
  };

  try {
    const ast = expr();
    return pos === tokens.length ? ast : null;
  } catch {
    return null;
  }
}

function evaluate(ast: Ast, x: number, y = 0, z = 0): number {
  switch (ast.t) {
    case 'num': return ast.v;
    case 'const': return ast.name === 'pi' ? Math.PI : Math.E;
    case 'x': return x;
    case 'y': return y;
    case 'z': return z;
    case 'param': return x;
    case 'neg': return -evaluate(ast.a, x, y, z);
    case 'fn': return FUNCTIONS[ast.name](evaluate(ast.a, x, y, z));
    case 'bin': {
      const a = evaluate(ast.a, x, y, z);
      const b = evaluate(ast.b, x, y, z);
      return ast.op === '+' ? a + b : ast.op === '-' ? a - b : ast.op === '*' ? a * b : ast.op === '/' ? a / b : Math.pow(a, b);
    }
  }
}

/** Función JavaScript de `x` para una expresión, o `null` si no es válida. No usa `eval` ni `Function`. */
export function compileExpression(expression: string): ((x: number) => number) | null {
  const ast = parseExpression(expression);
  return ast ? (x) => evaluate(ast, x) : null;
}

/** Función JavaScript de `(x, y)` para una superficie `z = f(x, y)`, o `null` si no es válida. Sin `eval`. */
export function compileExpression2(expression: string): ((x: number, y: number) => number) | null {
  const ast = parseExpression(expression, 'xy');
  return ast ? (x, y) => evaluate(ast, x, y) : null;
}

function toPython(ast: Ast): string {
  switch (ast.t) {
    case 'num': return String(ast.v);
    case 'const': return ast.name === 'pi' ? 'np.pi' : 'np.e';
    case 'x': return 'x';
    case 'y': return 'y';
    case 'z': return 'z';
    case 'param': return 't';
    case 'neg': return `(-${toPython(ast.a)})`;
    case 'fn': return `${PYTHON_FN[ast.name]}(${toPython(ast.a)})`;
    case 'bin': return `(${toPython(ast.a)} ${ast.op === '^' ? '**' : ast.op} ${toPython(ast.b)})`;
  }
}

/** Cuerpo de `lambda x: ...` en Python (NumPy) equivalente a la expresión, o `null` si no es válida. */
export function expressionToPython(expression: string): string | null {
  const ast = parseExpression(expression);
  return ast ? toPython(ast) : null;
}

/** Función JavaScript de `t` para una expresión paramétrica (variable `t`, constantes `pi` y `e`), o `null`. Sin `eval`. */
export function compileParametric(expression: string): ((t: number) => number) | null {
  const ast = parseExpression(expression, 't');
  return ast ? (t) => evaluate(ast, t) : null;
}

/** Cuerpos NumPy (variable `t`) de `x(t)`, `y(t)` y `z(t)` de una curva `parametric_3d`, o `null` si alguna no es válida. */
export function parametricToPython(plot: Pick<PlanePlot, 'xExpr' | 'yExpr' | 'zExpr'>): { x: string; y: string; z: string } | null {
  const [x, y, z] = [plot.xExpr, plot.yExpr, plot.zExpr].map((source) => {
    const ast = parseExpression(source ?? '', 't');
    return ast ? toPython(ast) : null;
  });
  return x && y && z ? { x, y, z } : null;
}

/** Función JavaScript de `(x, y, z)` (componente de un campo vectorial), o `null` si no es válida. Sin `eval`. */
export function compileExpression3(expression: string): ((x: number, y: number, z: number) => number) | null {
  const ast = parseExpression(expression, 'xyz');
  return ast ? (x, y, z) => evaluate(ast, x, y, z) : null;
}

/** Cuerpo NumPy (variables `x`, `y`, `z`) de una componente de campo vectorial, o `null` si no es válida. */
export function expressionToPython3(expression: string): string | null {
  const ast = parseExpression(expression, 'xyz');
  return ast ? toPython(ast) : null;
}

/** Cuerpo de `lambda x, y: ...` (NumPy) de una superficie `z = f(x, y)`, o `null` si no es válida. */
export function expressionToPython2(expression: string): string | null {
  const ast = parseExpression(expression, 'xy');
  return ast ? toPython(ast) : null;
}

/** Decimales necesarios para escribir `step` sin pérdida (máx. 6), p. ej. 0.25 → 2, 1 → 0. */
function decimalsOf(step: number) {
  for (let d = 0; d < 6; d++) {
    const scale = 10 ** d;
    if (Math.abs(Math.round(step * scale) / scale - step) < 1e-9) return d;
  }
  return 6;
}

/** Etiqueta numérica limpia (sin `1.0000001`), con redondeo según el paso y signo tipográfico `−`. */
export function formatPlaneNumber(value: number, step: number) {
  const d = decimalsOf(step);
  const rounded = Number(value.toFixed(d));
  const text = Math.abs(rounded) >= 1e-6 || rounded === 0 ? String(rounded) : rounded.toFixed(d);
  return text.replace('-', '−');
}

/** Máximo de pasos principales por eje al dibujar; si el rango pide más, el paso se amplía a un valor «redondo». */
const MAX_MAIN_LINES = 100;

function drawableStep(min: number, max: number, step: number) {
  if ((max - min) / step <= MAX_MAIN_LINES) return step;
  const raw = (max - min) / MAX_MAIN_LINES;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw) ?? raw;
}

/** Valores del eje con su condición de «principal» (múltiplo del paso) o de subdivisión. */
function gridValues(min: number, max: number, step: number, subdivisions: number) {
  const sub = Math.min(subdivisions, Math.max(1, Math.floor(MAX_LINES / Math.max(1, (max - min) / step))));
  const fine = step / sub;
  const first = Math.ceil(min / fine - 1e-9);
  const last = Math.floor(max / fine + 1e-9);
  const out: { value: number; main: boolean }[] = [];
  for (let k = first; k <= last; k++) out.push({ value: clean(k * fine), main: k % sub === 0 });
  return out;
}

/** Profundidad de la muesca de la punta Stealth (fracción de su longitud). */
const NOTCH = 0.78;

/** Punta tipo Stealth (con muesca) que apunta en la dirección `theta` (rad, eje y hacia abajo). */
function stealthTip(x: number, y: number, theta: number, length: number, halfWidth: number) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const at = (back: number, side: number) => `${f(x - c * back - s * side)},${f(y - s * back + c * side)}`;
  return [at(0, 0), at(length, halfWidth), at(length * NOTCH, 0), at(length, -halfWidth)].join(' ');
}
/**
 * SVG del plano cartesiano en coordenadas del propio objeto (`0..width` × `0..height`).
 * Capas: subcuadrícula → cuadrícula → ejes (con ticks y puntas) → números y etiquetas.
 * Cada grupo lleva `data-mm-phase` (`grid` | `axis` | `label`) para el reveal escalonado de `Create`.
 */
function planeSvg2D(p: PlaneGeometry, projections: readonly PlaneProjection[] = [], shifts: readonly PlaneShift[] = []): string {
  const W = p.width;
  const H = p.height;
  const sx = (x: number) => ((x - p.xMin) * W) / (p.xMax - p.xMin);
  const sy = (y: number) => H - ((y - p.yMin) * H) / (p.yMax - p.yMin);

  const xStep = drawableStep(p.xMin, p.xMax, p.xStep);
  const yStep = drawableStep(p.yMin, p.yMax, p.yStep);
  const xs = gridValues(p.xMin, p.xMax, xStep, p.subdivisions);
  const ys = gridValues(p.yMin, p.yMax, yStep, p.subdivisions);
  const line = (x1: number, y1: number, x2: number, y2: number, color: string, width: number, opacity: number, cap = 'butt') =>
    `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linecap="${cap}" fill="none"/>`;

  const sub: string[] = [];
  const main: string[] = [];
  const grid = (values: typeof xs, vertical: boolean) => {
    for (const { value, main: isMain } of values) {
      const at = vertical ? sx(value) : sy(value);
      const [x1, y1, x2, y2] = vertical ? [at, 0, at, H] : [0, at, W, at];
      if (isMain && p.showGrid && p.gridWidth > 0) main.push(line(x1, y1, x2, y2, p.gridColor, p.gridWidth, p.gridOpacity));
      else if (!isMain && p.showSubGrid && p.subGridWidth > 0) sub.push(line(x1, y1, x2, y2, p.subGridColor, p.subGridWidth, p.subGridOpacity));
    }
  };
  grid(xs, true);
  grid(ys, false);

  // El eje se dibuja en su coordenada real o, si 0 queda fuera del intervalo, pegado al borde más cercano.
  const ax = sx(clamp(0, p.xMin, p.xMax));
  const ay = sy(clamp(0, p.yMin, p.yMax));
  const axis: string[] = [];
  const labels: string[] = [];
  if (p.showAxes) {
    const tipLength = Math.min(9 + 3.2 * p.axisWidth, Math.min(W, H) / 4);
    const halfWidth = tipLength * 0.38;
    const both = p.arrowTips === 'both';
    const any = p.arrowTips !== 'none';
    const inset = tipLength * NOTCH;
    axis.push(line(both ? inset : 0, ay, any ? W - inset : W, ay, p.axisColor, p.axisWidth, 1));
    axis.push(line(ax, any ? inset : 0, ax, both ? H - inset : H, p.axisColor, p.axisWidth, 1));
    // y crece hacia arriba: el extremo positivo del eje y es el borde superior (y = 0 en px).

    if (p.showTicks && p.tickLength > 0) {
      const half = p.tickLength / 2;
      const tickWidth = Math.max(1, p.axisWidth * 0.8);
      for (const { value, main: isMain } of xs) {
        if (!isMain || (value === 0 && p.xMin <= 0 && p.xMax >= 0)) continue;
        axis.push(line(sx(value), ay - half, sx(value), ay + half, p.axisColor, tickWidth, 1));
      }
      for (const { value, main: isMain } of ys) {
        if (!isMain || (value === 0 && p.yMin <= 0 && p.yMax >= 0)) continue;
        axis.push(line(ax - half, sy(value), ax + half, sy(value), p.axisColor, tickWidth, 1));
      }
    }
    if (any) {
      const tip = (x: number, y: number, theta: number, key: string) =>
        `<polygon data-mm-tip="${key}" points="${stealthTip(x, y, theta, tipLength, halfWidth)}" fill="${p.axisColor}" stroke="none"/>`;
      axis.push(tip(W, ay, 0, 'x'), tip(ax, 0, -Math.PI / 2, 'y'));
      if (both) axis.push(tip(0, ay, Math.PI, 'x0'), tip(ax, H, Math.PI / 2, 'y0'));
    }

    const text = (x: number, y: number, anchor: string, size: number, color: string, content: string, italic = false) =>
      `<text x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" font-family="${SERIF}" font-size="${f(size)}"${italic ? ' font-style="italic"' : ''} fill="${color}" xml:space="preserve">${escapeXml(content)}</text>`;
    const half = p.showTicks ? p.tickLength / 2 : 0;
    if (p.showNumbers) {
      for (const { value, main: isMain } of xs) {
        if (!isMain || (value === 0 && p.xMin <= 0 && p.xMax >= 0)) continue;
        labels.push(text(sx(value), ay + half + 5 + p.numberSize * 0.76, 'middle', p.numberSize, p.numberColor, formatPlaneNumber(value, xStep)));
      }
      for (const { value, main: isMain } of ys) {
        if (!isMain || (value === 0 && p.yMin <= 0 && p.yMax >= 0)) continue;
        labels.push(text(ax - half - 6, sy(value) + p.numberSize * 0.34, 'end', p.numberSize, p.numberColor, formatPlaneNumber(value, yStep)));
      }
      const originVisible = p.xMin <= 0 && p.xMax >= 0 && p.yMin <= 0 && p.yMax >= 0;
      if (p.showOriginZero && originVisible) {
        labels.push(text(ax - half - 6, ay + half + 5 + p.numberSize * 0.76, 'end', p.numberSize, p.numberColor, '0'));
      }
    }
    if (p.showAxisLabels) {
      const size = p.numberSize * 1.5;
      if (p.xLabel.trim()) labels.push(text(W - 3, ay - Math.max(halfWidth, half) - 7, 'end', size, p.axisColor, p.xLabel.trim(), true));
      if (p.yLabel.trim()) labels.push(text(ax + Math.max(halfWidth, half) + 9, size * 0.85, 'start', size, p.axisColor, p.yLabel.trim(), true));
    }
  }

  // Gráficas f(x): ~200 muestras en [xStart, xEnd], cortes en asíntotas/indefinidos y recorte al área del plano.
  const plotPaths: string[] = [];
  const surfacePaths: string[] = surfaceLayer(p.plots ?? [], p, makeProjector(p, 0, 0), '2d', shifts);
  for (const plot of p.plots ?? []) {
    if (plot.kind === 'z_of_xy') {
      // Superficies z = f(x, y) vistas desde arriba (cenital): se dibujan juntas tras el bucle (`surfaceLayer`).
      continue;
    }
    if (plot.kind === 'parametric_3d') {
      // Curva (x(t), y(t), z(t)) vista desde arriba (cenital): su sombra sobre el plano XY.
      const curve = plot.visible ? curve3dGroup(plot, makeProjector(p, 0, 0), shiftOf(shifts, `plot:${plot.id}`)) : '';
      if (curve) plotPaths.push(curve);
      continue;
    }
    const fn = plot.visible ? compileExpression(plot.expression) : null;
    const a = clamp(plot.xStart ?? p.xMin, p.xMin, p.xMax);
    const b = clamp(plot.xEnd ?? p.xMax, p.xMin, p.xMax);
    if (!fn || !(b > a) || plot.width <= 0) continue;
    // Clip `shift3d`: en la vista cenital solo `Δx` y `Δy` desplazan la curva (`Δz` queda fuera de la proyección).
    const shift = shiftOf(shifts, `plot:${plot.id}`);
    const ox = (shift.x * W) / (p.xMax - p.xMin);
    const oy = -(shift.y * H) / (p.yMax - p.yMin);
    let d = '';
    let connected = false;
    let previous: { y: number; py: number } | null = null;
    for (let i = 0; i <= PLOT_SAMPLES; i++) {
      const x = a + ((b - a) * i) / PLOT_SAMPLES;
      const y = fn(x);
      if (!Number.isFinite(y)) { connected = false; previous = null; continue; }
      const py = clamp(sy(y), -4 * H, 5 * H);
      // Salto de signo con gran desplazamiento vertical = asíntota: no se une con una línea vertical.
      if (previous && Math.sign(y) !== Math.sign(previous.y) && Math.abs(py - previous.py) > 1.5 * H) connected = false;
      d += `${connected ? 'L' : 'M'}${f(sx(x) + ox)} ${f(py + oy)}`;
      connected = true;
      previous = { y, py };
    }
    if (!d) continue;
    // Halo opcional: trazo más ancho debajo de la curva (mismo patrón) para destacarla sobre la cuadrícula.
    const outline = plot.outlineWidth && plot.outlineWidth > 0
      ? `<path data-mm-outline="" d="${d}" fill="none" stroke="${plot.outlineColor ?? '#000000'}" stroke-width="${f(plot.width + 2 * plot.outlineWidth)}" stroke-linejoin="round"${dashAttrs(plot.strokeDash, plot.width)}/>`
      : '';
    // Cada gráfica vive en su propio grupo (`data-mm-sub`) para poder animarla de forma independiente.
    plotPaths.push(`<g data-mm-sub="plot:${plot.id}">${outline}<path d="${d}" fill="none" stroke="${plot.color}" stroke-width="${plot.width}" stroke-linejoin="round"${dashAttrs(plot.strokeDash, plot.width)}/></g>`);
  }

  // Puntos (x, y) en píxeles reales del plano; los que quedan fuera del rango no se dibujan.
  const pointItems: string[] = [];
  const tolerance = 1e-9;
  for (const point of p.points ?? []) {
    const shift = shiftOf(shifts, `point:${point.id}`);
    const px = point.x + shift.x;
    const py = point.y + shift.y;
    if (!point.visible || px < p.xMin - tolerance || px > p.xMax + tolerance
      || py < p.yMin - tolerance || py > p.yMax + tolerance) continue;
    const cx = sx(px);
    const cy = sy(py);
    const parts: string[] = [];
    if (point.showGuideLines) {
      // Líneas guía en su propio grupo (`guide:<id>`): se trazan desde el punto hacia cada eje y pueden
      // animarse aparte. Anidadas en el grupo del punto, siguen al punto si no tienen clip propio.
      const width = point.guideWidth ?? DEFAULT_GUIDE_WIDTH;
      const style = `stroke="${point.guideColor ?? point.color}" stroke-width="${f(width)}" stroke-opacity="0.85" fill="none"${dashAttrs(point.guideDash ?? 'dashed', width)}`;
      const lines: string[] = [];
      if (Math.abs(cy - ay) > 1e-6) lines.push(`<line x1="${f(cx)}" y1="${f(cy)}" x2="${f(cx)}" y2="${f(ay)}" ${style}/>`);
      if (Math.abs(cx - ax) > 1e-6) lines.push(`<line x1="${f(cx)}" y1="${f(cy)}" x2="${f(ax)}" y2="${f(cy)}" ${style}/>`);
      if (lines.length) parts.push(`<g data-mm-sub="guide:${point.id}">${lines.join('')}</g>`);
    }
    const ring = point.strokeWidth && point.strokeWidth > 0
      ? `stroke="${point.strokeColor ?? '#FFFFFF'}" stroke-width="${f(point.strokeWidth)}"`
      : 'stroke="none"';
    parts.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(point.radius)}" fill="${point.color}" ${ring}/>`);
    if (point.label) {
      const size = p.numberSize * 1.3;
      parts.push(`<text x="${f(cx + point.radius + 4)}" y="${f(cy - point.radius - 3)}" text-anchor="start" font-family="${SERIF}" font-size="${f(size)}" fill="${point.color}" xml:space="preserve">${escapeXml(point.label)}</text>`);
    }
    // `data-mm-pivot`: el «brotar» (escala 0 → 1.2 → 1) crece desde el centro del punto, no del grupo completo.
    pointItems.push(`<g data-mm-sub="point:${point.id}" data-mm-pivot="${f(cx)},${f(cy)}">${parts.join('')}</g>`);
  }

  const group = (phase: string, layer: string, items: string[], extra = '') =>
    items.length ? `<g data-mm-phase="${phase}" data-mm-layer="${layer}"${extra}>${items.join('')}</g>` : '';
  const projected = projectionsSvg(p, makeProjector(p, 0, 0), projections, shifts);
  surfacePaths.push(...revolutionLayer(p, makeProjector(p, 0, 0), '0|0'));
  const clip = plotPaths.length ? `<defs><clipPath id="plane-clip" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="${f(W)}" height="${f(H)}"/></clipPath></defs>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${f(W)} ${f(H)}" overflow="visible">`
    + clip + group('grid', 'subGrid', sub) + group('grid', 'grid', main) + group('plot', 'surfaces', surfacePaths)
    + group('axis', 'axes', axis) + group('label', 'labels', labels)
    + group('plot', 'plots', plotPaths, ' clip-path="url(#plane-clip)"')
    + group('vector-field', 'vectorFields', vectorFieldLayer(p, makeProjector(p, 0, 0), false))
    + group('plot', 'projections', projected) + group('point', 'points', pointItems)
    + '</svg>';
}

// ------------------------------------------------------------------ modo 3D: ThreeDAxes proyectado en SVG puro

const RAD = Math.PI / 180;

/** Punto proyectado: `x`/`y` en la pantalla (y hacia arriba) y `depth` hacia la cámara (mayor = más cerca). */
export interface Projected { x: number; y: number; depth: number }

/**
 * Proyección ortográfica del espacio de la escena a la pantalla, con la convención de `set_camera_orientation`
 * de Manim: inclinación `φ` (0° = cenital) y azimut `θ = −90° + yaw` (yaw 0° = vista 2D estándar, x a la derecha).
 * `(x, y, z)` están en unidades de escena (px del plano, con el origen en el centro de la vista); el resultado
 * usa los mismos ejes con `y` hacia arriba.
 *
 * Con `tiltDeg === 0` y `yawDeg === 0` devuelve **exactamente** `(x, y)` (con `depth = z`): paridad total con 2D.
 */
export function project3D(x: number, y: number, z: number, tiltDeg: number, yawDeg: number): Projected {
  const phi = tiltDeg * RAD;
  const psi = yawDeg * RAD;
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  const cy = Math.cos(psi);
  const sy = Math.sin(psi);
  return {
    x: x * cy + y * sy,
    y: -x * cp * sy + y * cp * cy + z * sp,
    depth: x * sp * sy - y * sp * cy + z * cp,
  };
}

/**
 * Mezcla 0→1 hacia las vistas de perfil: nula hasta 70° de inclinación (las vistas 3D habituales no cambian) y 1 a 90°.
 * Controla la cuadrícula vertical, el desvanecido de los ejes de canto y la perspectiva.
 */
export function sideBlend(tilt: number): number {
  const u = Math.min(1, Math.max(0, (tilt - 70) / 20));
  return u * u * (3 - 2 * u);
}

/** Proyector de un plano: de unidades de datos `(x, y, z)` a px del SVG (`0..width` × `0..height`). */
export interface PlaneProjector {
  at(x: number, y: number, z: number): Projected;
  /** Como `at`, con un desplazamiento `(dx, dy, dz)` en px de escena antes de proyectar (marcas de los ejes). */
  atOffset(x: number, y: number, z: number, dx: number, dy: number, dz: number): Projected;
}

/**
 * Proyector con perspectiva suave (nula a 0° de inclinación) y encaje automático: la caja `X × Y × Z` se reduce lo
 * justo para quedar dentro del recuadro del plano. A `tilt = yaw = 0` equivale a la transformación 2D del plano.
 */
export function makeProjector(p: PlaneGeometry, tilt: number, yaw: number): PlaneProjector {
  const { zMin, zMax } = zAxisOf(p);
  const W = p.width;
  const H = p.height;
  const kx = W / (p.xMax - p.xMin);
  const ky = H / (p.yMax - p.yMin);
  const kz = ky; // una unidad de z mide lo mismo que una de y
  const xc = (p.xMin + p.xMax) / 2;
  const yc = (p.yMin + p.yMax) / 2;
  const zc = (zMin + zMax) / 2;
  // La perspectiva se anula al llegar a la vista de perfil (90°): `XZ` / `YZ` son ortogonales puras.
  const sinT = Math.sin(tilt * RAD) * (1 - sideBlend(tilt));
  const dist = 6 * Math.max(W, H);
  const local = (lx: number, ly: number, lz: number): Projected => {
    const q = project3D(lx, ly, lz, tilt, yaw);
    const s = 1 / (1 - (q.depth * sinT) / dist);
    return { x: q.x * s, y: q.y * s, depth: q.depth };
  };
  let fit = 1;
  if (tilt !== 0 || yaw !== 0) {
    // Extensión máxima (en px) de las esquinas de la caja dada, ya proyectadas.
    const extent = (zs: number[]) => {
      let mx = 0;
      let my = 0;
      for (const x of [p.xMin, p.xMax]) for (const y of [p.yMin, p.yMax]) for (const z of zs) {
        const q = local((x - xc) * kx, (y - yc) * ky, (z - zc) * kz);
        mx = Math.max(mx, Math.abs(q.x));
        my = Math.max(my, Math.abs(q.y));
      }
      return { mx, my };
    };
    const fitOf = (e: { mx: number; my: number }, slack: number) =>
      Math.min(1, e.mx > 0 ? (slack * W) / 2 / e.mx : 1, e.my > 0 ? (slack * H) / 2 / e.my : 1);
    // Vistas habituales: la escala de X e Y se conserva (el plano gira en su sitio, sin alejarse). Solo se encoge si el
    // rectángulo XY rotado se pasa de su recuadro más de `XY_SLACK` (p. ej. un giro de 45°); la perspectiva suave y la
    // altura de Z pueden sobresalir un poco (el SVG es `overflow="visible"`). Continuo: a 0° es exactamente el 2D.
    const XY_SLACK = 1.12;
    const fitXY = fitOf(extent([clamp(0, zMin, zMax)]), XY_SLACK);
    // Hacia la vista de perfil (≥ 70°) el eje Z sí debe caber: se mezcla con el encaje de la caja completa.
    const side = sideBlend(tilt);
    fit = side > 0 ? fitXY + (fitOf(extent([zMin, zMax]), 0.96) - fitXY) * side : fitXY;
  }
  const out = (q: Projected): Projected => ({ x: W / 2 + q.x * fit, y: H / 2 - q.y * fit, depth: q.depth });
  return {
    at: (x, y, z) => out(local((x - xc) * kx, (y - yc) * ky, (z - zc) * kz)),
    atOffset: (x, y, z, dx, dy, dz) => out(local((x - xc) * kx + dx, (y - yc) * ky + dy, (z - zc) * kz + dz)),
  };
}

// --- color de la superficie: degradado de altura a partir del color de la gráfica

function hexRgb(color: string): [number, number, number] {
  let h = HEX.test(color) ? color.slice(1) : '58C4DD';
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length < 6) h = '58C4DD';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mixHex(color: string, other: [number, number, number], amount: number) {
  const base = hexRgb(color);
  const c = base.map((v, i) => Math.round(v + (other[i] - v) * amount));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
/** `t` ∈ [0, 1]: de una versión oscura del color (abajo) a una clara (arriba), pasando por el color base. */
function heightColor(color: string, t: number) {
  return t < 0.5 ? mixHex(color, [0, 0, 0], 0.55 * (1 - 2 * t)) : mixHex(color, [255, 255, 255], 0.45 * (2 * t - 1));
}

/**
 * Colores de una superficie: degradado de altura (`low` → `mid` → `high`) y color de la malla. Con `colorB`, el
 * degradado va del color base (abajo) a `colorB` (arriba); sin él, de una versión oscura a una clara del color base.
 */
export function surfacePalette(color: string, colorB?: string) {
  if (colorB) return { low: color, mid: mixHex(color, hexRgb(colorB), 0.5), high: colorB, mesh: mixHex(color, [0, 0, 0], 0.6) };
  return { low: heightColor(color, 0), mid: heightColor(color, 0.5), high: heightColor(color, 1), mesh: mixHex(color, [0, 0, 0], 0.6) };
}

/** Propiedades de una superficie `z = f(x, y)` con valores por defecto, límites y dominio ya aplicados. */
export interface ResolvedSurface {
  opacity: number; meshVisible: boolean; meshColor: string; meshWidth: number; meshOpacity: number; resolution: number;
  colorMode: SurfaceColorMode; colorB: string;
  borderVisible: boolean; borderColor: string; borderWidth: number; borderOpacity: number;
  /** Dominio efectivo (recortado al del plano); válido solo si `x1 > x0` e `y1 > y0`. */
  x0: number; x1: number; y0: number; y1: number;
}

export function resolveSurface(plot: PlanePlot, p: Pick<PlaneGeometry, 'xMin' | 'xMax' | 'yMin' | 'yMax'>): ResolvedSurface {
  const num = (value: number | undefined, fallback: number, limits: { min: number; max: number }) =>
    clamp(typeof value === 'number' && Number.isFinite(value) ? value : fallback, limits.min, limits.max);
  const xr = plot.xRange ?? [plot.xStart ?? p.xMin, plot.xEnd ?? p.xMax];
  const yr = plot.yRange ?? [p.yMin, p.yMax];
  return {
    opacity: num(plot.surfaceOpacity, SURFACE_DEFAULTS.surfaceOpacity, SURFACE_LIMITS.surfaceOpacity),
    meshVisible: plot.meshVisible ?? SURFACE_DEFAULTS.meshVisible,
    meshColor: plot.meshColor ?? SURFACE_DEFAULTS.meshColor,
    meshWidth: num(plot.meshWidth, SURFACE_DEFAULTS.meshWidth, SURFACE_LIMITS.meshWidth),
    meshOpacity: num(plot.meshOpacity, SURFACE_DEFAULTS.meshOpacity, SURFACE_LIMITS.meshOpacity),
    resolution: Math.round(num(plot.resolution, SURFACE_DEFAULTS.resolution, SURFACE_LIMITS.resolution)),
    colorMode: plot.colorMode ?? SURFACE_DEFAULTS.colorMode,
    colorB: plot.colorB ?? mixHex(plot.color, [0, 0, 0], 0.45),
    borderVisible: plot.borderVisible ?? SURFACE_DEFAULTS.borderVisible,
    borderColor: plot.borderColor ?? plot.color,
    borderWidth: num(plot.borderWidth, SURFACE_DEFAULTS.borderWidth, SURFACE_LIMITS.borderWidth),
    borderOpacity: num(plot.borderOpacity, SURFACE_DEFAULTS.borderOpacity, SURFACE_LIMITS.borderOpacity),
    x0: clamp(xr[0], p.xMin, p.xMax), x1: clamp(xr[1], p.xMin, p.xMax),
    y0: clamp(yr[0], p.yMin, p.yMax), y1: clamp(yr[1], p.yMin, p.yMax),
  };
}

/** Subdivisiones recursivas máximas de una celda cercana al cruce con otra superficie, y tope global de celdas. */
const SURFACE_MAX_SPLIT = 3;
const SURFACE_MAX_CELLS = 30000;

interface SurfaceSpec {
  plot: PlanePlot;
  fn: (x: number, y: number) => number;
  r: ResolvedSurface;
  /** Desplazamiento (`shift3d`) en unidades de datos: la superficie es `z = f(x − Δx, y − Δy) + Δz`. */
  shift: Shift3;
}
/** Celda ya proyectada (solo geometría, sin estilo): `pts` = 4 esquinas `x,y`, `edges` = máscara de lados del borde original. */
interface GeomCell { surface: string; depth: number; t: number; parity: number; edges: number; pts: number[] }
interface SurfaceGeometry {
  /** Ordenadas de lejos a cerca. */
  cells: GeomCell[];
  /** Contorno perimetral proyectado de cada superficie (lista de puntos `[x, y]`, `null` = hueco por valor no finito). */
  borders: Map<string, ([number, number] | null)[]>;
}

/** Caché LRU de la geometría: arrastrar un color o un deslizador de estilo no recalcula mallas, cruces ni proyección. */
const SURFACE_CACHE_SIZE = 6;
const surfaceCache = new Map<string, SurfaceGeometry>();

/**
 * Geometría de todas las superficies `z = f(x, y)` visibles: evaluación de las mallas, proyección, detección de cruces y
 * subdivisión recursiva. Depende solo de (expresiones, dominios, resolución, cámara, tamaño y rangos del plano), no de colores.
 */
function surfaceGeometry(specs: SurfaceSpec[], p: PlaneGeometry, proj: PlaneProjector, view: string): SurfaceGeometry {
  const { zMin, zMax } = zAxisOf(p);
  const key = JSON.stringify([view, p.width, p.height, p.xMin, p.xMax, p.yMin, p.yMax, zMin, zMax,
    specs.map(({ plot, r, shift }) => [plot.id, plot.expression, r.x0, r.x1, r.y0, r.y1, r.resolution, shift.x, shift.y, shift.z])]);
  const hit = surfaceCache.get(key);
  if (hit) {
    surfaceCache.delete(key);
    surfaceCache.set(key, hit);
    return hit;
  }
  const eps = (zMax - zMin) * 1e-6;
  const zAt = (spec: SurfaceSpec, x: number, y: number) => {
    const { r } = spec;
    if (x < r.x0 - 1e-9 || x > r.x1 + 1e-9 || y < r.y0 - 1e-9 || y > r.y1 + 1e-9) return NaN;
    const v = spec.fn(x, y) + spec.shift.z;
    return Number.isFinite(v) ? clamp(v, zMin, zMax) : NaN;
  };
  const cells: GeomCell[] = [];
  const addCell = (spec: SurfaceSpec, xa: number, xb: number, ya: number, yb: number, edges: number, parity: number, level: number) => {
    if (cells.length >= SURFACE_MAX_CELLS) return;
    const xs = [xa, xb, xb, xa];
    const ys = [ya, ya, yb, yb];
    const own = xs.map((x, k) => spec.fn(x, ys[k]));
    if (own.some((v) => !Number.isFinite(v))) return;
    // Altura en el espacio del plano (ya desplazada): con `shift3d` los cruces entre superficies se recalculan con ella.
    const raw = own.map((v) => v + spec.shift.z);
    if (raw.every((v) => v > zMax + eps) || raw.every((v) => v < zMin - eps)) return;
    const zc = raw.map((v) => clamp(v, zMin, zMax));
    if (level < SURFACE_MAX_SPLIT && specs.length > 1) {
      // ¿Cambia de signo la diferencia con alguna otra superficie dentro de la celda? Entonces hay un cruce.
      const crossing = specs.some((other) => {
        if (other === spec) return false;
        const d = xs.map((x, k) => zc[k] - zAt(other, x + spec.shift.x - other.shift.x, ys[k] + spec.shift.y - other.shift.y));
        return d.every(Number.isFinite) && Math.min(...d) < 0 && Math.max(...d) > 0;
      });
      if (crossing) {
        const xm = (xa + xb) / 2;
        const ym = (ya + yb) / 2;
        // Bits de `edges`: 1 = y mínima, 2 = x máxima, 4 = y máxima, 8 = x mínima.
        addCell(spec, xa, xm, ya, ym, (edges & 1) | (edges & 8), parity, level + 1);
        addCell(spec, xm, xb, ya, ym, (edges & 1) | (edges & 2), parity, level + 1);
        addCell(spec, xm, xb, ym, yb, (edges & 2) | (edges & 4), parity, level + 1);
        addCell(spec, xa, xm, ym, yb, (edges & 4) | (edges & 8), parity, level + 1);
        return;
      }
    }
    const q = xs.map((x, k) => proj.at(x + spec.shift.x, ys[k] + spec.shift.y, zc[k]));
    cells.push({
      surface: spec.plot.id,
      depth: q.reduce((sum, c) => sum + c.depth, 0) / 4,
      t: (own.reduce((sum, v) => sum + clamp(v, zMin, zMax), 0) / 4 - zMin) / (zMax - zMin),
      parity, edges,
      pts: [q[0].x, q[0].y, q[1].x, q[1].y, q[2].x, q[2].y, q[3].x, q[3].y],
    });
  };
  const borders = new Map<string, ([number, number] | null)[]>();
  for (const spec of specs) {
    const { r } = spec;
    const N = r.resolution;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        addCell(spec, r.x0 + ((r.x1 - r.x0) * i) / N, r.x0 + ((r.x1 - r.x0) * (i + 1)) / N,
          r.y0 + ((r.y1 - r.y0) * j) / N, r.y0 + ((r.y1 - r.y0) * (j + 1)) / N, 15, (i + j) % 2, 0);
      }
    }
    // Perímetro: y mínima (x creciente) → x máxima (y creciente) → y máxima (x decreciente) → x mínima (y decreciente).
    const S = Math.min(144, N * 4);
    const along = (k: number, from: number, to: number) => from + ((to - from) * k) / S;
    const edge: [number, number][] = [];
    for (let k = 0; k < S; k++) edge.push([along(k, r.x0, r.x1), r.y0]);
    for (let k = 0; k < S; k++) edge.push([r.x1, along(k, r.y0, r.y1)]);
    for (let k = 0; k < S; k++) edge.push([along(k, r.x1, r.x0), r.y1]);
    for (let k = 0; k < S; k++) edge.push([r.x0, along(k, r.y1, r.y0)]);
    borders.set(spec.plot.id, edge.map(([x, y]) => {
      const z = spec.fn(x, y) + spec.shift.z;
      if (!Number.isFinite(z)) return null;
      const c = proj.at(x + spec.shift.x, y + spec.shift.y, clamp(z, zMin, zMax));
      return [c.x, c.y] as [number, number];
    }));
  }
  cells.sort((a, b) => a.depth - b.depth);
  const geometry: SurfaceGeometry = { cells, borders };
  surfaceCache.set(key, geometry);
  while (surfaceCache.size > SURFACE_CACHE_SIZE) surfaceCache.delete(surfaceCache.keys().next().value as string);
  return geometry;
}

/** Contorno perimetral como un trazado cerrado (se abre en los huecos de valores no finitos). */
function borderPath(points: ([number, number] | null)[]): string {
  let d = '';
  let open = false;
  for (const point of points) {
    if (!point) {
      open = false;
      continue;
    }
    d += `${open ? 'L' : 'M'}${f(point[0])},${f(point[1])}`;
    open = true;
  }
  return points.every(Boolean) ? `${d}Z` : d;
}

/**
 * Todas las superficies `z = f(x, y)` visibles del plano en una sola lista de celdas proyectadas, ordenadas de lejos a
 * cerca (algoritmo del pintor unificado): así dos superficies que se cruzan se intercalan en su profundidad real y
 * ninguna tapa por completo a la otra. Las celdas que contienen el cruce con otra superficie se subdividen
 * (hasta `SURFACE_MAX_SPLIT` niveles) para que el cruce sea nítido. Las celdas totalmente fuera de `[zMin, zMax]` se
 * omiten y las parciales se recortan.
 *
 * La geometría (costosa) sale de `surfaceGeometry` y se cachea; aquí solo se aplica el estilo (colores, opacidad, malla
 * y contorno), que es barato. El contorno perimetral se dibuja tras el último tramo de su superficie, con independencia
 * de `meshVisible`.
 *
 * Devuelve un grupo `data-mm-sub="plot:<id>"` por tramo consecutivo de celdas de la misma superficie (con una sola
 * superficie, exactamente uno). En un tramo posterior de la misma superficie el atributo pasa a `data-mm-part`, de
 * modo que el selector de sub-elementos del motor solo encuentra el primero.
 */
function surfaceLayer(plots: readonly PlanePlot[], p: PlaneGeometry, proj: PlaneProjector, view: string, shifts: readonly PlaneShift[] = []): string[] {
  const specs: SurfaceSpec[] = [];
  for (const plot of plots) {
    if (!plot.visible || plot.kind !== 'z_of_xy') continue;
    const fn = compileExpression2(plot.expression);
    const r = resolveSurface(plot, p);
    if (fn && r.x1 > r.x0 && r.y1 > r.y0) specs.push({ plot, fn, r, shift: shiftOf(shifts, `plot:${plot.id}`) });
  }
  if (!specs.length) return [];
  const { cells, borders } = surfaceGeometry(specs, p, proj, view);
  if (!cells.length) return [];
  const byId = new Map(specs.map((spec) => [spec.plot.id, spec]));
  const runs: { id: string; items: string[] }[] = [];
  for (const cell of cells) {
    const { plot, r } = byId.get(cell.surface) as SurfaceSpec;
    if (runs[runs.length - 1]?.id !== cell.surface) runs.push({ id: cell.surface, items: [] });
    let fill = plot.color;
    if (r.colorMode === 'height-gradient') fill = plot.colorB ? mixHex(plot.color, hexRgb(plot.colorB), cell.t) : heightColor(plot.color, cell.t);
    else if (r.colorMode === 'checkerboard') fill = cell.parity === 0 ? plot.color : r.colorB;
    const point = (k: number) => `${f(cell.pts[2 * k])},${f(cell.pts[2 * k + 1])}`;
    let item = `<polygon points="${point(0)} ${point(1)} ${point(2)} ${point(3)}" fill="${fill}" fill-opacity="${f(r.opacity)}" stroke="none"/>`;
    if (r.meshVisible) {
      let d = '';
      for (let k = 0; k < 4; k++) if (cell.edges & (1 << k)) d += `M${point(k)}L${point((k + 1) % 4)}`;
      if (d) item += `<path d="${d}" fill="none" stroke="${r.meshColor}" stroke-opacity="${f(r.meshOpacity)}" stroke-width="${f(r.meshWidth)}" stroke-linecap="round"/>`;
    }
    runs[runs.length - 1].items.push(item);
  }
  // Contorno perimetral: al final del último tramo de cada superficie (encima de sus propias celdas).
  const lastRun = new Map<string, number>();
  runs.forEach((run, index) => lastRun.set(run.id, index));
  for (const spec of specs) {
    const index = lastRun.get(spec.plot.id);
    const points = borders.get(spec.plot.id);
    if (index === undefined || !points || !spec.r.borderVisible) continue;
    const d = borderPath(points);
    if (d) {
      runs[index].items.push(`<path d="${d}" fill="none" stroke="${spec.r.borderColor}" stroke-opacity="${f(spec.r.borderOpacity)}" stroke-width="${f(spec.r.borderWidth)}" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
  }
  const seen = new Set<string>();
  return runs.map((run) => {
    const attr = seen.has(run.id) ? 'data-mm-part' : 'data-mm-sub';
    seen.add(run.id);
    return `<g ${attr}="plot:${run.id}">${run.items.join('')}</g>`;
  });
}

// ------------------------------------------------------------------ sólidos de revolución y su sección transversal

/** Divisiones de la malla a lo largo del eje (`u`) y alrededor de él (`v`); el disco usa las mismas en `v`. */
export const REVOLUTION_RES = { u: 40, v: 32 } as const;
const REVOLUTION_MERIDIAN_EVERY = 2;
const REVOLUTION_PARALLEL_EVERY = 4;
const REVOLUTION_RINGS = 9;
const REVOLUTION_MAX_RADIUS = 1000;

function normalizeRevolutions(input: unknown): PlaneRevolution[] {
  if (!Array.isArray(input)) return [];
  const d = REVOLUTION_DEFAULTS;
  const L = REVOLUTION_LIMITS;
  const taken = new Set<string>();
  const out: PlaneRevolution[] = [];
  for (const item of input.slice(0, L.count)) {
    if (!item || typeof item !== 'object') continue;
    const id = uniqueId(item.id, 'rv', taken);
    taken.add(id);
    const uMin = clamp(finite(item.uMin, d.uMin), -L.u, L.u);
    const uMax = clamp(finite(item.uMax, d.uMax), -L.u, L.u) > uMin ? clamp(finite(item.uMax, d.uMax), -L.u, L.u) : uMin + 1;
    out.push({
      id, uMin, uMax,
      expression: typeof item.expression === 'string' ? item.expression.slice(0, 200) : d.expression,
      axis: item.axis === 'z' ? 'z' : 'x',
      color: hexOr(item.color, d.color), opacity: clamp(finite(item.opacity, d.opacity), L.opacity.min, L.opacity.max),
      showProfile: item.showProfile !== false, showRings: item.showRings === true, showSlice: item.showSlice !== false,
      slice: clamp(finite(item.slice, (uMin + uMax) / 2), uMin, uMax), sliceColor: hexOr(item.sliceColor, d.sliceColor),
      visible: item.visible !== false,
    });
  }
  return out;
}

/** Sólido de revolución nuevo con el perfil de ejemplo. */
export function newRevolution(plane: PlaneGeometry): PlaneRevolution {
  return normalizeRevolutions([{ id: nextId(plane.revolutions, 'rv') }])[0];
}

/** Punto del sólido para la altura `u`, el radio `r` (con signo) y el ángulo `v`, en unidades de datos. */
export function revolutionPoint(axis: RevolutionAxis, u: number, r: number, v: number): Vec3 {
  const a = r * Math.cos(v);
  const b = r * Math.sin(v);
  return axis === 'x' ? { x: u, y: a, z: b } : { x: a, y: b, z: u };
}

/** `f(u)` acotada; 0 donde no está definida (así nunca llega un `NaN` al SVG). */
function profileValue(fn: (x: number) => number, u: number): number {
  const value = fn(u);
  return Number.isFinite(value) ? clamp(value, -REVOLUTION_MAX_RADIUS, REVOLUTION_MAX_RADIUS) : 0;
}

/** Radio `r = |f(x_slice)|` del disco transversal, con `x_slice` acotado al intervalo del sólido. */
export function revolutionRadius(solid: Pick<PlaneRevolution, 'expression' | 'uMin' | 'uMax'>, x: number): number {
  const fn = compileExpression(solid.expression);
  return fn ? Math.abs(profileValue(fn, clamp(x, solid.uMin, solid.uMax))) : 0;
}

/** Rejilla `[i en u][j en v]` de vértices del sólido, o `null` si la expresión no es válida. */
export function revolutionVertices(solid: Pick<PlaneRevolution, 'expression' | 'uMin' | 'uMax' | 'axis'>): Vec3[][] | null {
  const fn = compileExpression(solid.expression);
  if (!fn) return null;
  const { u: NU, v: NV } = REVOLUTION_RES;
  return Array.from({ length: NU + 1 }, (_, i) => {
    const u = solid.uMin + ((solid.uMax - solid.uMin) * i) / NU;
    const r = profileValue(fn, u);
    return Array.from({ length: NV + 1 }, (_, j) => revolutionPoint(solid.axis, u, r, (2 * Math.PI * j) / NV));
  });
}

const pointList = (pts: readonly Projected[]) => pts.map((q) => `${f(q.x)},${f(q.y)}`).join(' ');
const meanDepth = (pts: readonly Projected[]) => pts.reduce((sum, q) => sum + q.depth, 0) / pts.length;

/** Un sector del disco: relleno (`points`), arco de contorno (`d`) y profundidad para ordenarlo con la malla. */
export interface SliceSector { points: string; d: string; depth: number }

function sliceSectors(solid: PlaneRevolution, x: number, proj: PlaneProjector): SliceSector[] {
  const u = clamp(x, solid.uMin, solid.uMax);
  const r = revolutionRadius(solid, u);
  const at = (radius: number, v: number) => {
    const c = revolutionPoint(solid.axis, u, radius, v);
    return proj.at(c.x, c.y, c.z);
  };
  const center = at(0, 0);
  const NV = REVOLUTION_RES.v;
  const rim = Array.from({ length: NV + 1 }, (_, j) => at(r, (2 * Math.PI * j) / NV));
  return Array.from({ length: NV }, (_, j) => {
    const pts = [center, rim[j], rim[j + 1]];
    return {
      points: pointList(pts), depth: meanDepth(pts),
      d: r > 0 ? `M${f(rim[j].x)} ${f(rim[j].y)}L${f(rim[j + 1].x)} ${f(rim[j + 1].y)}` : '',
    };
  });
}

/** Sectores del disco de un sólido para la cámara `view`: lo usa el reproductor para moverlo sin volver a montar el SVG. */
export function revolutionSlice(plane: PlaneGeometry, view: PlaneView, solid: PlaneRevolution, x: number): SliceSector[] {
  return sliceSectors(solid, x, makeProjector(plane, clampTilt(view.tilt), clampYaw(view.yaw)));
}

/**
 * Mueve el disco de un grupo `rev:<id>` ya montado: actualiza sus sectores y los recoloca por profundidad entre los
 * trozos de la malla (que no se tocan).
 */
export function applySliceSectors(group: Element, sectors: readonly SliceSector[]) {
  const children = Array.from(group.children);
  const cells = children.filter((el) => el.hasAttribute('data-mm-depth'));
  const depths = cells.map((el) => Number(el.getAttribute('data-mm-depth')));
  const top = children.find((el) => el.hasAttribute('data-mm-top')) ?? null;
  for (const el of children) {
    const sector = sectors[Number(el.getAttribute('data-mm-slice') ?? NaN)];
    if (!sector) continue;
    el.querySelector('polygon')?.setAttribute('points', sector.points);
    el.querySelector('path')?.setAttribute('d', sector.d);
    // Primer trozo de malla más cercano que el sector (búsqueda binaria: las profundidades van en orden creciente).
    let lo = 0;
    let hi = depths.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (depths[mid] > sector.depth) hi = mid;
      else lo = mid + 1;
    }
    group.insertBefore(el, cells[lo] ?? top);
  }
}

interface RevolutionMesh { items: { depth: number; svg: string }[]; profile: string }

/** Caché LRU de la malla ya serializada: mover el disco no recalcula ni reproyecta el sólido. */
const REVOLUTION_CACHE_SIZE = 12;
const revolutionCache = new Map<string, RevolutionMesh>();

function revolutionMesh(solid: PlaneRevolution, p: PlaneGeometry, proj: PlaneProjector, view: string): RevolutionMesh | null {
  const { zMin, zMax } = zAxisOf(p);
  const key = JSON.stringify([view, p.width, p.height, p.xMin, p.xMax, p.yMin, p.yMax, zMin, zMax,
    solid.id, solid.expression, solid.uMin, solid.uMax, solid.axis, solid.color, solid.opacity, solid.showProfile, solid.showRings]);
  const hit = revolutionCache.get(key);
  if (hit) {
    revolutionCache.delete(key);
    revolutionCache.set(key, hit);
    return hit;
  }
  const grid = revolutionVertices(solid);
  if (!grid) return null;
  const fn = compileExpression(solid.expression) as (x: number) => number;
  const { u: NU, v: NV } = REVOLUTION_RES;
  const screen = grid.map((row) => row.map((c) => proj.at(c.x, c.y, c.z)));
  // Un hueco del perfil (valor no definido) no genera celdas.
  const defined = Array.from({ length: NU + 1 }, (_, i) => Number.isFinite(fn(solid.uMin + ((solid.uMax - solid.uMin) * i) / NU)));
  const items: RevolutionMesh['items'] = [];
  // Cada trozo lleva su profundidad en el propio elemento (sin grupos extra: menos nodos que montar).
  const add = (depth: number, ...shapes: string[]) =>
    items.push({ depth, svg: shapes.map((shape) => shape.replace(' ', ` data-mm-depth="${f(depth)}" `)).join('') });
  for (let i = 0; i < NU; i++) {
    if (!defined[i] || !defined[i + 1]) continue;
    for (let j = 0; j < NV; j++) {
      const q = [screen[i][j], screen[i + 1][j], screen[i + 1][j + 1], screen[i][j + 1]];
      const line = (a: Projected, b: Projected) => `M${f(a.x)},${f(a.y)}L${f(b.x)},${f(b.y)}`;
      let d = '';
      if (j % REVOLUTION_MERIDIAN_EVERY === 0) d += line(q[0], q[1]);
      if (i % REVOLUTION_PARALLEL_EVERY === 0) d += line(q[0], q[3]);
      if (i === NU - 1) d += line(q[1], q[2]);
      add(meanDepth(q), `<polygon points="${pointList(q)}" fill="${solid.color}" fill-opacity="${f(solid.opacity)}" stroke="none"/>`,
        ...(d ? [`<path d="${d}" fill="none" stroke="${solid.color}" stroke-opacity="0.65" stroke-width="1" stroke-linecap="round"/>`] : []));
    }
  }
  if (solid.showRings) {
    for (let k = 1; k <= REVOLUTION_RINGS; k++) {
      const u = solid.uMin + ((solid.uMax - solid.uMin) * k) / (REVOLUTION_RINGS + 1);
      if (!Number.isFinite(fn(u))) continue;
      const r = profileValue(fn, u);
      const ring = Array.from({ length: NV + 1 }, (_, j) => {
        const c = revolutionPoint(solid.axis, u, r, (2 * Math.PI * j) / NV);
        return proj.at(c.x, c.y, c.z);
      });
      for (let j = 0; j < NV; j++) {
        const [a, b] = [ring[j], ring[j + 1]];
        add(meanDepth([a, b]), `<path d="M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}" fill="none" stroke="#E5E7EB" stroke-opacity="0.45" stroke-width="1.2"/>`);
      }
    }
  }
  items.sort((a, b) => a.depth - b.depth);
  // Curva generatriz (v = π/2), encima de la malla para que f(x) se lea con claridad.
  let profile = '';
  if (solid.showProfile) {
    const d = curvePath(Array.from({ length: PLOT_SAMPLES + 1 }, (_, i) => {
      const u = solid.uMin + ((solid.uMax - solid.uMin) * i) / PLOT_SAMPLES;
      if (!Number.isFinite(fn(u))) return null;
      const c = revolutionPoint(solid.axis, u, profileValue(fn, u), Math.PI / 2);
      return proj.at(c.x, c.y, c.z);
    }));
    if (d) {
      profile = `<g data-mm-top="">`
        + `<path d="${d}" fill="none" stroke="${solid.color}" stroke-opacity="0.35" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>`
        + `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></g>`;
    }
  }
  const mesh = { items, profile };
  revolutionCache.set(key, mesh);
  while (revolutionCache.size > REVOLUTION_CACHE_SIZE) revolutionCache.delete(revolutionCache.keys().next().value as string);
  return mesh;
}

/** Un grupo `rev:<id>` por sólido: celdas, anillos y sectores del disco intercalados de lejos a cerca. */
function revolutionLayer(p: PlaneGeometry, proj: PlaneProjector, view: string): string[] {
  const out: string[] = [];
  for (const solid of p.revolutions ?? []) {
    if (!solid.visible) continue;
    const mesh = revolutionMesh(solid, p, proj, view);
    if (!mesh) continue;
    const sectors = solid.showSlice
      ? sliceSectors(solid, solid.slice, proj).map((s, k) => ({
        depth: s.depth,
        svg: `<g data-mm-slice="${k}"><polygon points="${s.points}" fill="${solid.sliceColor}" fill-opacity="0.45" stroke="none"/>`
          + `<path d="${s.d}" fill="none" stroke="${solid.sliceColor}" stroke-width="3" stroke-linecap="round"/></g>`,
      })).sort((a, b) => a.depth - b.depth)
      : [];
    let body = '';
    let next = 0;
    for (const item of mesh.items) {
      while (next < sectors.length && sectors[next].depth < item.depth) body += sectors[next++].svg;
      body += item.svg;
    }
    while (next < sectors.length) body += sectors[next++].svg;
    out.push(`<g data-mm-sub="rev:${solid.id}">${body}${mesh.profile}</g>`);
  }
  return out;
}

// ------------------------------------------------------------------ curvas paramétricas 3D y su proyección

/** Puntos de muestreo de una curva paramétrica 3D en `[tMin, tMax]`. */
const CURVE3D_SAMPLES = 160;
interface Vec3 { x: number; y: number; z: number }

/** Vértices `(x(t), y(t), z(t))` de una curva `parametric_3d` (unidades de datos), o `null` si una expresión no es válida. */
export function curve3dSamples(plot: Pick<PlanePlot, 'xExpr' | 'yExpr' | 'zExpr' | 'tMin' | 'tMax'>): Vec3[] | null {
  const fx = compileParametric(plot.xExpr ?? '');
  const fy = compileParametric(plot.yExpr ?? '');
  const fz = compileParametric(plot.zExpr ?? '');
  const tMin = plot.tMin ?? PARAMETRIC_3D_DEFAULTS.tMin;
  const tMax = plot.tMax ?? PARAMETRIC_3D_DEFAULTS.tMax;
  if (!fx || !fy || !fz || !(tMax > tMin)) return null;
  return Array.from({ length: CURVE3D_SAMPLES }, (_, i) => {
    const t = tMin + ((tMax - tMin) * i) / (CURVE3D_SAMPLES - 1);
    return { x: fx(t), y: fy(t), z: fz(t) };
  });
}

/** Trazo `d` por los puntos proyectados; los vértices no finitos cortan la curva. */
function curvePath(points: readonly (Projected | null)[]): string {
  let d = '';
  let connected = false;
  for (const q of points) {
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) { connected = false; continue; }
    d += `${connected ? 'L' : 'M'}${f(q.x)} ${f(q.y)}`;
    connected = true;
  }
  return d;
}

/** Halo (opcional) + trazo de una curva con el color, grosor y estilo de la gráfica. */
function curveStroke(plot: PlanePlot, d: string): string {
  const outline = plot.outlineWidth && plot.outlineWidth > 0
    ? `<path data-mm-outline="" d="${d}" fill="none" stroke="${plot.outlineColor ?? '#000000'}" stroke-width="${f(plot.width + 2 * plot.outlineWidth)}" stroke-linejoin="round"${dashAttrs(plot.strokeDash, plot.width)}/>`
    : '';
  return `${outline}<path d="${d}" fill="none" stroke="${plot.color}" stroke-width="${plot.width}" stroke-linejoin="round"${dashAttrs(plot.strokeDash, plot.width)}/>`;
}

/** Curva `parametric_3d` proyectada con `project3D` (vía el proyector del plano) en su grupo animable `plot:<id>`. */
function curve3dGroup(plot: PlanePlot, proj: PlaneProjector, shift: Shift3 = NO_SHIFT): string {
  const samples = curve3dSamples(plot);
  if (!samples || plot.width <= 0) return '';
  const d = curvePath(samples.map((s) => (Number.isFinite(s.x + s.y + s.z) ? proj.at(s.x + shift.x, s.y + shift.y, s.z + shift.z) : null)));
  return d ? `<g data-mm-sub="plot:${plot.id}">${curveStroke(plot, d)}</g>` : '';
}

/** Cada cuántos vértices se dibuja una línea guía entre la curva original y su proyección. */
const PROJECTION_GUIDE_EVERY = 8;

/**
 * Copias proyectadas de curvas 3D: cada vértice `(x, y, z)` viaja en línea recta hacia su sombra ortogonal sobre `XY`
 * (`z = z0`), `XZ` (`y = ay0`) o `YZ` (`x = ax0`) con el progreso `k` (0 → 1); con `k = 1` la copia queda sobre el plano.
 */
function projectionsSvg(p: PlaneGeometry, proj: PlaneProjector, projections: readonly PlaneProjection[], shifts: readonly PlaneShift[] = []): string[] {
  const { zMin, zMax } = zAxisOf(p);
  const z0 = clamp(0, zMin, zMax);
  const ax0 = clamp(0, p.xMin, p.xMax);
  const ay0 = clamp(0, p.yMin, p.yMax);
  const out: string[] = [];
  for (const projection of projections) {
    const plot = p.plots?.find((entry) => entry.id === projection.plotId);
    if (!plot || plot.kind !== 'parametric_3d' || !plot.visible || plot.width <= 0) continue;
    // La sombra sigue a su curva de origen cuando un clip `shift3d` la desplaza.
    const shift = shiftOf(shifts, `plot:${plot.id}`);
    const samples = curve3dSamples(plot)?.map((s): Vec3 => ({ x: s.x + shift.x, y: s.y + shift.y, z: s.z + shift.z }));
    if (!samples) continue;
    const { k, plane } = projection;
    const moved = samples.map((s): Vec3 => {
      const land = plane === 'xy' ? { x: s.x, y: s.y, z: z0 } : plane === 'xz' ? { x: s.x, y: ay0, z: s.z } : { x: ax0, y: s.y, z: s.z };
      return { x: s.x + (land.x - s.x) * k, y: s.y + (land.y - s.y) * k, z: s.z + (land.z - s.z) * k };
    });
    const at = (s: Vec3) => (Number.isFinite(s.x + s.y + s.z) ? proj.at(s.x, s.y, s.z) : null);
    const d = curvePath(moved.map(at));
    if (!d) continue;
    const guides: string[] = [];
    if (projection.guides) {
      for (let i = 0; i < samples.length; i += PROJECTION_GUIDE_EVERY) {
        const a = at(samples[i]);
        const b = at(moved[i]);
        if (a && b && Math.hypot(a.x - b.x, a.y - b.y) > 1e-6) {
          guides.push(`<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${plot.color}" stroke-width="1" stroke-opacity="0.5" fill="none"${dashAttrs('dotted', 1)}/>`);
        }
      }
    }
    out.push(`<g data-mm-projection="${projection.id}">${guides.join('')}${curveStroke(plot, d)}</g>`);
  }
  return out;
}

const svgLine = (x1: number, y1: number, x2: number, y2: number, color: string, width: number, opacity: number, cap = 'butt') =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linecap="${cap}" fill="none"/>`;
const svgText = (x: number, y: number, anchor: string, size: number, color: string, content: string, italic = false, opacity = 1) =>
  `<text x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" font-family="${SERIF}" font-size="${f(size)}"${italic ? ' font-style="italic"' : ''} fill="${color}"${opacity < 1 ? ` fill-opacity="${f(opacity)}"` : ''} xml:space="preserve">${escapeXml(content)}</text>`;
/** Base afín de un texto en pantalla (y hacia abajo): `u` = dirección de lectura, `v` = dirección «abajo» del texto. */
interface TextBasis { ux: number; uy: number; vx: number; vy: number }
/**
 * Texto con su base afín: se ancla en `at + u·dx + v·dy` y se transforma con `matrix(...)` alrededor de ese punto.
 * Con la base identidad (`u = (1,0)`, `v = (0,1)`) no añade `transform`: queda idéntico al texto plano.
 */
const svgTextB = (at: Projected, dx: number, dy: number, b: TextBasis, anchor: string, size: number, color: string, content: string, italic = false, opacity = 1) => {
  const x = at.x + b.ux * dx + b.vx * dy;
  const y = at.y + b.uy * dx + b.vy * dy;
  const identity = Math.abs(b.ux - 1) < 1e-6 && Math.abs(b.uy) < 1e-6 && Math.abs(b.vx) < 1e-6 && Math.abs(b.vy - 1) < 1e-6;
  const text = svgText(x, y, anchor, size, color, content, italic, opacity);
  if (identity) return text;
  const m = [b.ux, b.uy, b.vx, b.vy, x - b.ux * x - b.vx * y, y - b.uy * x - b.vy * y].map(f).join(' ');
  return text.replace('<text ', `<text transform="matrix(${m})" `);
};
const phaseGroup = (phase: string, layer: string, items: string[], extra = '') =>
  items.length ? `<g data-mm-phase="${phase}" data-mm-layer="${layer}"${extra}>${items.join('')}</g>` : '';

/**
 * Plano en 3D (`ThreeDAxes` estilo 3Blue1Brown): cuadrícula `XY` sobre `z = 0`, ejes X, Y y **Z** con marcas y
 * números, curvas `y = f(x)` acostadas en el plano, puntos `(x, y, z)` con guías y superficies `z = f(x, y)`.
 * Mismas fases (`data-mm-phase`) y sub-elementos (`data-mm-sub`) que el plano 2D: `Create` y los clips por gráfica
 * y punto funcionan igual.
 */
function planeSvg3D(p: PlaneGeometry, tilt: number, yaw: number, projections: readonly PlaneProjection[] = [], shifts: readonly PlaneShift[] = []): string {
  const W = p.width;
  const H = p.height;
  const proj = makeProjector(p, tilt, yaw);
  const { zMin, zMax, zStep, zLabel, zColor } = zAxisOf(p);
  // El eje Z nace con la inclinación (en 0° es un punto): su opacidad crece de 0 a 1 en los primeros 12°.
  const zOp = planeIs3D(p, { tilt, yaw }) && tilt > 0 ? Math.min(1, tilt / 12) : 0;
  const xStep = drawableStep(p.xMin, p.xMax, p.xStep);
  const yStep = drawableStep(p.yMin, p.yMax, p.yStep);
  const zStepD = drawableStep(zMin, zMax, zStep);
  const xs = gridValues(p.xMin, p.xMax, xStep, p.subdivisions);
  const ys = gridValues(p.yMin, p.yMax, yStep, p.subdivisions);
  const zs = gridValues(zMin, zMax, zStepD, 1);
  const z0 = clamp(0, zMin, zMax);
  const ax0 = clamp(0, p.xMin, p.xMax);
  const ay0 = clamp(0, p.yMin, p.yMax);
  const seg = (a: Projected, b: Projected, color: string, width: number, opacity: number, cap = 'butt') =>
    svgLine(a.x, a.y, b.x, b.y, color, width, opacity, cap);

  // Vistas de perfil (tilt → 90°): el plano XY se pliega a una línea, así que su cuadrícula se desvanece y aparece la del
  // plano vertical activo (XZ si la cámara mira de frente, YZ si mira de lado; mezcla continua entre ambos).
  const side = sideBlend(tilt);
  const cy = Math.cos(yaw * RAD);
  const sy = Math.sin(yaw * RAD);
  const cp = Math.cos(tilt * RAD);
  const wXZ = side * cy * cy;
  const wYZ = side * sy * sy;
  // Ejes de canto: un eje que se proyecta casi a un punto (Y en XZ, X en YZ) pierde ejes, marcas y números.
  const edgeFade = (len: number) => 1 - side * (1 - Math.min(1, Math.max(0, (len - 0.1) / 0.3)));
  const opX = edgeFade(Math.hypot(cy, cp * sy));
  const opY = edgeFade(Math.hypot(sy, cp * cy));
  const activeXZ = wXZ >= wYZ;

  // Bases afines (vectores unitarios proyectados, y hacia abajo) para acostar el texto en su plano.
  const sp = Math.sin(tilt * RAD);
  const ex = [cy, cp * sy];
  const ey = [sy, -cp * cy];
  // Nunca invertido: si la dirección de lectura apunta a la izquierda, la base gira 180° (el determinante es cos φ ≥ 0).
  const orient = (u: number[], v: number[]): TextBasis =>
    u[0] < -1e-9 ? { ux: -u[0], uy: -u[1], vx: -v[0], vy: -v[1] } : { ux: u[0], uy: u[1], vx: v[0], vy: v[1] };
  /** Texto de X / Y: acostado en el plano XY (se lee a lo largo de X) y, hacia el perfil, en el plano vertical activo. */
  const floorBasis = (read: 'x' | 'y') => {
    const u = read === 'x' ? ex : ey;
    const vFloor = read === 'x' ? [-ey[0], -ey[1]] : [ex[0], ex[1]];
    return orient(u, [vFloor[0] * (1 - side), vFloor[1] * (1 - side) + sp * side]);
  };
  /** Texto de Z: en el plano vertical del eje Z (arriba = eje Z proyectado; se lee a lo largo del eje horizontal activo). */
  const zBasis = () => orient(Math.abs(cy) >= Math.abs(sy) ? ex : ey, [0, Math.max(sp, 0.35)]);

  // Cuadrícula sobre el plano z = z0.
  const sub: string[] = [];
  const main: string[] = [];
  const gridLine = (a: Projected, b: Projected, isMain: boolean, k: number) => {
    if (k <= 0.01) return;
    if (isMain && p.showGrid && p.gridWidth > 0) main.push(seg(a, b, p.gridColor, p.gridWidth, p.gridOpacity * k));
    else if (!isMain && p.showSubGrid && p.subGridWidth > 0) sub.push(seg(a, b, p.subGridColor, p.subGridWidth, p.subGridOpacity * k));
  };
  const grid = (values: typeof xs, vertical: boolean) => {
    for (const { value, main: isMain } of values) {
      const a = vertical ? proj.at(value, p.yMin, z0) : proj.at(p.xMin, value, z0);
      const b = vertical ? proj.at(value, p.yMax, z0) : proj.at(p.xMax, value, z0);
      gridLine(a, b, isMain, 1 - side);
    }
  };
  grid(xs, true);
  grid(ys, false);
  // Cuadrícula del plano vertical (XZ en y = ay0, YZ en x = ax0).
  const zsGrid = gridValues(zMin, zMax, zStepD, p.subdivisions);
  const verticalGrid = (isXZ: boolean, k: number) => {
    if (k <= 0.01) return;
    const hs = isXZ ? xs : ys;
    const hMin = isXZ ? p.xMin : p.yMin;
    const hMax = isXZ ? p.xMax : p.yMax;
    const at = (h: number, z: number) => (isXZ ? proj.at(h, ay0, z) : proj.at(ax0, h, z));
    for (const { value, main: isMain } of hs) gridLine(at(value, zMin), at(value, zMax), isMain, k);
    for (const { value, main: isMain } of zsGrid) gridLine(at(hMin, value), at(hMax, value), isMain, k);
  };
  verticalGrid(true, wXZ);
  verticalGrid(false, wYZ);

  const axis: string[] = [];
  const labels: string[] = [];
  if (p.showAxes) {
    const tipLength = Math.min(9 + 3.2 * p.axisWidth, Math.min(W, H) / 4);
    const any = p.arrowTips !== 'none';
    const both = p.arrowTips === 'both';
    const drawAxis = (from: Projected, to: Projected, color: string, key: string, opacity: number, nominal: number) => {
      const len = Math.hypot(to.x - from.x, to.y - from.y);
      if (len < 1e-3 || opacity <= 0) return;
      const ux = (to.x - from.x) / len;
      const uy = (to.y - from.y) / len;
      // La punta escala con el acortamiento del eje en perspectiva (mínimo 35 % para que no desaparezca).
      const tl = Math.min(tipLength * clamp(len / nominal, 0.35, 1), len / 3);
      const inset = tl * NOTCH;
      axis.push(svgLine(
        from.x + (both ? ux * inset : 0), from.y + (both ? uy * inset : 0),
        to.x - (any ? ux * inset : 0), to.y - (any ? uy * inset : 0), color, p.axisWidth, opacity));
      const theta = Math.atan2(uy, ux);
      const tip = (at: Projected, angle: number, id: string) =>
        `<polygon data-mm-tip="${id}" points="${stealthTip(at.x, at.y, angle, tl, tl * 0.38)}" fill="${color}" fill-opacity="${f(opacity)}" stroke="none"/>`;
      if (any) axis.push(tip(to, theta, key));
      if (both) axis.push(tip(from, theta + Math.PI, `${key}0`));
    };
    const xEnd = proj.at(p.xMax, ay0, z0);
    const yEnd = proj.at(ax0, p.yMax, z0);
    const zEnd = proj.at(ax0, ay0, zMax);
    drawAxis(proj.at(p.xMin, ay0, z0), xEnd, p.axisColor, 'x', opX, W);
    drawAxis(proj.at(ax0, p.yMin, z0), yEnd, p.axisColor, 'y', opY, H);
    drawAxis(proj.at(ax0, ay0, zMin), zEnd, zColor, 'z', zOp, ((zMax - zMin) * H) / (p.yMax - p.yMin));

    const half = p.showTicks ? p.tickLength / 2 : 0;
    const crosses = (min: number, max: number) => min <= 0 && max >= 0;
    if (p.showTicks && p.tickLength > 0) {
      const tickWidth = Math.max(1, p.axisWidth * 0.8);
      // En perfil las marcas de X e Y pasan de la dirección Y / X de escena a la vertical Z (siguen siendo perpendiculares al eje).
      for (const { value, main: isMain } of xs) {
        if (!isMain || opX <= 0.01 || (value === 0 && crosses(p.xMin, p.xMax))) continue;
        axis.push(seg(proj.atOffset(value, ay0, z0, 0, -half * (1 - side), -half * side), proj.atOffset(value, ay0, z0, 0, half * (1 - side), half * side), p.axisColor, tickWidth, opX));
      }
      for (const { value, main: isMain } of ys) {
        if (!isMain || opY <= 0.01 || (value === 0 && crosses(p.yMin, p.yMax))) continue;
        axis.push(seg(proj.atOffset(ax0, value, z0, -half * (1 - side), 0, -half * side), proj.atOffset(ax0, value, z0, half * (1 - side), 0, half * side), p.axisColor, tickWidth, opY));
      }
      if (zOp > 0) {
        // Marcas de Z siempre horizontales en pantalla: en YZ se orientan según la dirección Y de la escena.
        const zdx = (1 - side) + side * cy;
        const zdy = side * sy;
        for (const { value, main: isMain } of zs) {
          if (!isMain || (value === 0 && crosses(zMin, zMax))) continue;
          axis.push(seg(proj.atOffset(ax0, ay0, value, -half * zdx, -half * zdy, 0), proj.atOffset(ax0, ay0, value, half * zdx, half * zdy, 0), zColor, tickWidth, zOp));
        }
      }
    }
    if (p.showNumbers) {
      const bx = floorBasis('x');
      for (const { value, main: isMain } of xs) {
        if (!isMain || opX <= 0.01 || (value === 0 && crosses(p.xMin, p.xMax))) continue;
        labels.push(svgTextB(proj.at(value, ay0, z0), 0, half + 5 + p.numberSize * 0.76, bx, 'middle', p.numberSize, p.numberColor, formatPlaneNumber(value, xStep), false, opX));
      }
      // En YZ el eje Y es horizontal: sus números van debajo del eje y se leen a lo largo de Y, como los de X.
      const yInYZ = side > 0.5 && !activeXZ;
      const by = floorBasis(yInYZ ? 'y' : 'x');
      for (const { value, main: isMain } of ys) {
        if (!isMain || opY <= 0.01 || (value === 0 && crosses(p.yMin, p.yMax))) continue;
        const c = proj.at(ax0, value, z0);
        if (yInYZ) labels.push(svgTextB(c, 0, half + 5 + p.numberSize * 0.76, by, 'middle', p.numberSize, p.numberColor, formatPlaneNumber(value, yStep), false, opY));
        else labels.push(svgTextB(c, -half - 6, p.numberSize * 0.34, by, 'end', p.numberSize, p.numberColor, formatPlaneNumber(value, yStep)));
      }
      if (zOp > 0) {
        const bz = zBasis();
        for (const { value, main: isMain } of zs) {
          if (!isMain || (value === 0 && crosses(zMin, zMax))) continue;
          labels.push(svgTextB(proj.at(ax0, ay0, value), -half - 6, p.numberSize * 0.34, bz, 'end', p.numberSize, p.numberColor, formatPlaneNumber(value, zStepD), false, zOp));
        }
      }
      const originCrosses = side > 0.5
        ? (activeXZ ? crosses(p.xMin, p.xMax) : crosses(p.yMin, p.yMax)) && crosses(zMin, zMax)
        : crosses(p.xMin, p.xMax) && crosses(p.yMin, p.yMax);
      if (p.showOriginZero && originCrosses) {
        labels.push(svgTextB(proj.at(0, 0, z0), -half - 6, half + 5 + p.numberSize * 0.76, bx, 'end', p.numberSize, p.numberColor, '0'));
      }
    }
    if (p.showAxisLabels) {
      const size = p.numberSize * 1.5;
      const margin = Math.max(tipLength * 0.38, half);
      if (p.xLabel.trim() && opX > 0.01) labels.push(svgTextB(xEnd, -3, -margin - 7, floorBasis('x'), 'end', size, p.axisColor, p.xLabel.trim(), true, opX));
      if (p.yLabel.trim() && opY > 0.01) labels.push(svgTextB(yEnd, margin + 9, size * 0.85, floorBasis(side > 0.5 && !activeXZ ? 'y' : 'x'), 'start', size, p.axisColor, p.yLabel.trim(), true, opY));
      if (zOp > 0 && zLabel.trim()) labels.push(svgTextB(zEnd, margin + 9, size * 0.4, zBasis(), 'start', size, zColor, zLabel.trim(), true, zOp));
    }
  }

  // Gráficas: curvas y = f(x) acostadas en el plano z = z0 (recortadas a la caja) y superficies z = f(x, y).
  const ky = H / (p.yMax - p.yMin);
  const plotPaths: string[] = [];
  const surfacePaths: string[] = surfaceLayer(p.plots ?? [], p, proj, `${tilt},${yaw}`, shifts);
  const tol = 1e-9;
  for (const plot of p.plots ?? []) {
    if (!plot.visible) continue;
    if (plot.kind === 'z_of_xy') continue; // las superficies se dibujan juntas tras el bucle (`surfaceLayer`)
    if (plot.kind === 'parametric_3d') {
      const curve = curve3dGroup(plot, proj, shiftOf(shifts, `plot:${plot.id}`));
      if (curve) plotPaths.push(curve);
      continue;
    }
    const fn = compileExpression(plot.expression);
    const a = clamp(plot.xStart ?? p.xMin, p.xMin, p.xMax);
    const b = clamp(plot.xEnd ?? p.xMax, p.xMin, p.xMax);
    if (!fn || !(b > a) || plot.width <= 0) continue;
    const shift = shiftOf(shifts, `plot:${plot.id}`);
    let d = '';
    let connected = false;
    let previous: { x: number; y: number; inside: boolean } | null = null;
    const moveTo = (x: number, y: number) => {
      const q = proj.at(x + shift.x, y + shift.y, z0 + shift.z);
      d += `${connected ? 'L' : 'M'}${f(q.x)} ${f(q.y)}`;
      connected = true;
    };
    for (let i = 0; i <= PLOT_SAMPLES; i++) {
      const x = a + ((b - a) * i) / PLOT_SAMPLES;
      const y = fn(x);
      if (!Number.isFinite(y)) { connected = false; previous = null; continue; }
      // Salto de signo con gran desplazamiento vertical = asíntota: no se une con una línea.
      if (previous && Math.sign(y) !== Math.sign(previous.y) && Math.abs(y - previous.y) * ky > 1.5 * H) { connected = false; previous = null; }
      const inside = y >= p.yMin - tol && y <= p.yMax + tol;
      if (!inside) {
        if (previous?.inside && connected) {
          const yb = y > p.yMax ? p.yMax : p.yMin;
          moveTo(previous.x + ((x - previous.x) * (yb - previous.y)) / (y - previous.y), yb);
        }
        connected = false;
        previous = { x, y, inside: false };
        continue;
      }
      if (previous && !previous.inside) {
        const yb = previous.y > p.yMax ? p.yMax : p.yMin;
        connected = false;
        moveTo(previous.x + ((x - previous.x) * (yb - previous.y)) / (y - previous.y), yb);
      }
      moveTo(x, y);
      previous = { x, y, inside: true };
    }
    if (!d) continue;
    const outline = plot.outlineWidth && plot.outlineWidth > 0
      ? `<path data-mm-outline="" d="${d}" fill="none" stroke="${plot.outlineColor ?? '#000000'}" stroke-width="${f(plot.width + 2 * plot.outlineWidth)}" stroke-linejoin="round"${dashAttrs(plot.strokeDash, plot.width)}/>`
      : '';
    plotPaths.push(`<g data-mm-sub="plot:${plot.id}">${outline}<path d="${d}" fill="none" stroke="${plot.color}" stroke-width="${plot.width}" stroke-linejoin="round"${dashAttrs(plot.strokeDash, plot.width)}/></g>`);
  }

  // Puntos (x, y, z), de lejos a cerca. Las guías caen al plano XY, van hacia los ejes X e Y y hacia el eje Z.
  const visiblePoints = (p.points ?? [])
    .map((point) => {
      const shift = shiftOf(shifts, `point:${point.id}`);
      return { point, X: point.x + shift.x, Y: point.y + shift.y, Z: (point.z ?? 0) + shift.z };
    })
    .filter(({ point, X, Y, Z }) => point.visible && X >= p.xMin - tol && X <= p.xMax + tol && Y >= p.yMin - tol && Y <= p.yMax + tol
      && (!Z || (Z >= zMin - tol && Z <= zMax + tol)))
    .map((entry) => ({ ...entry, c: proj.at(entry.X, entry.Y, entry.Z) }))
    .sort((u, v) => u.c.depth - v.c.depth);
  const pointItems: string[] = [];
  for (const { point, X, Y, Z, c } of visiblePoints) {
    const z = Z;
    const parts: string[] = [];
    if (point.showGuideLines) {
      const width = point.guideWidth ?? DEFAULT_GUIDE_WIDTH;
      const style = `stroke="${point.guideColor ?? point.color}" stroke-width="${f(width)}" stroke-opacity="0.85" fill="none"${dashAttrs(point.guideDash ?? 'dashed', width)}`;
      const base = proj.at(X, Y, z0);
      const pairs: [Projected, Projected][] = [
        [base, proj.at(X, ay0, z0)],
        [base, proj.at(ax0, Y, z0)],
      ];
      if (Math.abs(z - z0) > 1e-9) pairs.unshift([c, base]), pairs.push([c, proj.at(ax0, ay0, z)]);
      const lines = pairs.filter(([u, v]) => Math.hypot(u.x - v.x, u.y - v.y) > 1e-6)
        .map(([u, v]) => `<line x1="${f(u.x)}" y1="${f(u.y)}" x2="${f(v.x)}" y2="${f(v.y)}" ${style}/>`);
      if (lines.length) parts.push(`<g data-mm-sub="guide:${point.id}">${lines.join('')}</g>`);
    }
    const ring = point.strokeWidth && point.strokeWidth > 0
      ? `stroke="${point.strokeColor ?? '#FFFFFF'}" stroke-width="${f(point.strokeWidth)}"`
      : 'stroke="none"';
    parts.push(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(point.radius)}" fill="${point.color}" ${ring}/>`);
    if (point.label) {
      parts.push(`<text x="${f(c.x + point.radius + 4)}" y="${f(c.y - point.radius - 3)}" text-anchor="start" font-family="${SERIF}" font-size="${f(p.numberSize * 1.3)}" fill="${point.color}" xml:space="preserve">${escapeXml(point.label)}</text>`);
    }
    pointItems.push(`<g data-mm-sub="point:${point.id}" data-mm-pivot="${f(c.x)},${f(c.y)}">${parts.join('')}</g>`);
  }

  surfacePaths.push(...revolutionLayer(p, proj, `${tilt}|${yaw}`));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${f(W)} ${f(H)}" overflow="visible">`
    + phaseGroup('grid', 'subGrid', sub) + phaseGroup('grid', 'grid', main) + phaseGroup('plot', 'surfaces', surfacePaths)
    + phaseGroup('axis', 'axes', axis) + phaseGroup('label', 'labels', labels) + phaseGroup('plot', 'plots', plotPaths)
    // Campos vectoriales: en 3D (inclinación > 0) se muestrea también en Z; con solo giro, la vista cenital usa z = 0.
    + phaseGroup('vector-field', 'vectorFields', vectorFieldLayer(p, proj, tilt > 0))
    + phaseGroup('plot', 'projections', projectionsSvg(p, proj, projections, shifts)) + phaseGroup('point', 'points', pointItems)
    + '</svg>';
}

// ------------------------------------------------------------------ campos vectoriales (ArrowVectorField)

/** Cantidad de múltiplos de `step` dentro de `[min, max]` (alineados al origen, como la cuadrícula). */
function axisCount(min: number, max: number, step: number) {
  return Math.max(0, Math.floor(max / step + 1e-9) - Math.ceil(min / step - 1e-9) + 1);
}
function axisSamples(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  const last = Math.floor(max / step + 1e-9);
  for (let k = Math.ceil(min / step - 1e-9); k <= last && out.length < 4000; k++) out.push(clean(k * step));
  return out;
}

/** Rejilla de muestreo efectiva de un campo vectorial (pasos ya ampliados si hacía falta). */
export interface VectorFieldGrid { xs: number[]; ys: number[]; zs: number[]; stepX: number; stepY: number; stepZ: number; threeD: boolean }

/**
 * Rejilla de muestreo de un campo: múltiplos de `(stepX, stepY[, stepZ])` dentro del rango visible. Si el total supera
 * el tope (`VECTOR_FIELD_MAX_ARROWS` en 2D, `VECTOR_FIELD_MAX_ARROWS_3D` en 3D) todos los pasos se amplían por el
 * mismo factor, de modo que la densidad baja de forma uniforme y el render sigue siendo instantáneo.
 * En 2D (`threeD = false`) solo se muestrea `z = 0` (acotado a `[zMin, zMax]`).
 */
export function vectorFieldGrid(field: Pick<VectorFieldConfig, 'stepX' | 'stepY' | 'stepZ'>, p: PlaneGeometry, threeD: boolean): VectorFieldGrid {
  const { zMin, zMax } = zAxisOf(p);
  const L = VECTOR_FIELD_LIMITS.step;
  const sx = clamp(finite(field.stepX, 1), L.min, L.max);
  const sy = clamp(finite(field.stepY, 1), L.min, L.max);
  const sz = clamp(finite(field.stepZ, 2), L.min, L.max);
  const cap = threeD ? VECTOR_FIELD_MAX_ARROWS_3D : VECTOR_FIELD_MAX_ARROWS;
  const count = (a: number, b: number, c: number) => axisCount(p.xMin, p.xMax, a) * axisCount(p.yMin, p.yMax, b) * (threeD ? axisCount(zMin, zMax, c) : 1);
  const total = (k: number) => count(sx * k, sy * k, sz * k);
  let k = 1;
  if (total(1) > cap) {
    // Búsqueda binaria del menor factor que respeta el tope (el conteo es escalonado: la estimación directa se queda corta).
    let lo = 1;
    let hi = Math.max(2, 2 * (total(1) / cap) ** (1 / (threeD ? 3 : 2)));
    while (total(hi) > cap) hi *= 2;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (total(mid) > cap) lo = mid;
      else hi = mid;
    }
    k = hi;
  }
  // Pasos ampliados redondeados hacia arriba a milésimas: valores limpios (también en Python) y siempre dentro del tope.
  const up = (step: number) => (k === 1 ? step : Math.ceil(step * 1000 - 1e-6) / 1000);
  let [stepX, stepY, stepZ] = [up(sx * k), up(sy * k), up(sz * k)];
  // El redondeo puede devolver justo un paso «exacto» que vuelve a incluir los extremos: se corrige al alza.
  for (let i = 0; i < 400 && count(stepX, stepY, stepZ) > cap; i++) [stepX, stepY, stepZ] = [up(stepX * 1.002), up(stepY * 1.002), up(stepZ * 1.002)];
  return {
    xs: axisSamples(p.xMin, p.xMax, stepX), ys: axisSamples(p.yMin, p.yMax, stepY),
    zs: threeD ? axisSamples(zMin, zMax, stepZ) : [clamp(0, zMin, zMax)],
    stepX, stepY, stepZ, threeD,
  };
}

/** Color de la paleta para `t` ∈ [0, 1] (interpolación lineal entre paradas). */
export function vectorFieldColor(palette: VectorFieldPalette, t: number): string {
  const stops = VECTOR_FIELD_PALETTES[palette] ?? VECTOR_FIELD_PALETTES.manim;
  const u = clamp(Number.isFinite(t) ? t : 0, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  return mixHex(stops[i], hexRgb(stops[i + 1]), u - i);
}

/** Vector muestreado: base `(x, y, z)`, componentes y magnitud. */
export interface VectorSample { x: number; y: number; z: number; vx: number; vy: number; vz: number; m: number }

/**
 * Muestras finitas y no nulas de un campo (las componentes `NaN` / `±Infinity` se omiten) y su magnitud máxima.
 * `null` si alguna expresión necesaria no es válida. En 2D `R` no se evalúa (`vz = 0`).
 */
export function vectorFieldSamples(field: VectorFieldConfig, p: PlaneGeometry, threeD: boolean): { grid: VectorFieldGrid; samples: VectorSample[]; maxMag: number } | null {
  const fx = compileExpression3(field.exprX);
  const fy = compileExpression3(field.exprY);
  const fz = threeD ? compileExpression3(field.exprZ) : () => 0;
  if (!fx || !fy || !fz) return null;
  const grid = vectorFieldGrid(field, p, threeD);
  const samples: VectorSample[] = [];
  let maxMag = 0;
  for (const z of grid.zs) for (const y of grid.ys) for (const x of grid.xs) {
    const ez = threeD ? z : 0;
    const vx = fx(x, y, ez);
    const vy = fy(x, y, ez);
    const vz = fz(x, y, ez);
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) continue;
    const m = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (!Number.isFinite(m) || m < 1e-12) continue;
    samples.push({ x, y, z, vx, vy, vz, m });
    if (m > maxMag) maxMag = m;
  }
  return { grid, samples, maxMag };
}

/** Curva de longitud: `tanh` suave normalizada (la magnitud máxima mide exactamente `maxLength`). */
const VF_CURVE = 1.5;
export function vectorFieldLength(field: Pick<VectorFieldConfig, 'maxLength' | 'normalize'>, m: number, maxMag: number) {
  if (field.normalize || maxMag <= 0) return field.maxLength;
  return (field.maxLength * Math.tanh((VF_CURVE * m) / maxMag)) / Math.tanh(VF_CURVE);
}

/**
 * Campos vectoriales del plano como flechas SVG (asta `<line>` + punta triangular `<polygon>` orientada según el
 * vector proyectado). Cada campo vive en su grupo animable `data-mm-sub="vf:<id>"`; cada flecha lleva `data-vf-dist`
 * (distancia normalizada 0–1 al origen, para la onda radial de `Create`) y `data-vf-origin` (base en px, desde donde
 * crece). En 3D las flechas de cada campo se ordenan de lejos a cerca (algoritmo del pintor).
 */
function vectorFieldLayer(p: PlaneGeometry, proj: PlaneProjector, threeD: boolean): string[] {
  const out: string[] = [];
  const { zMin, zMax } = zAxisOf(p);
  const ox = clamp(0, p.xMin, p.xMax);
  const oy = clamp(0, p.yMin, p.yMax);
  const oz = clamp(0, zMin, zMax);
  for (const field of p.vectorFields ?? []) {
    if (!field.visible || field.opacity <= 0) continue;
    const data = vectorFieldSamples(field, p, threeD);
    if (!data || !data.samples.length) continue;
    const { samples, maxMag } = data;
    const dist = samples.map((s) => Math.hypot((s.x - ox) / (p.xMax - p.xMin), (s.y - oy) / (p.yMax - p.yMin), threeD ? (s.z - oz) / (zMax - zMin) : 0));
    const maxDist = Math.max(1e-9, ...dist);
    const sw = field.strokeWidth;
    const op = f(field.opacity);
    const arrows: { depth: number; svg: string }[] = [];
    samples.forEach((s, index) => {
      const L = vectorFieldLength(field, s.m, maxMag);
      const a = proj.at(s.x, s.y, s.z);
      const b = proj.at(s.x + (L * s.vx) / s.m, s.y + (L * s.vy) / s.m, s.z + (L * s.vz) / s.m);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (!Number.isFinite(len) || len < 0.5) return;
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const tip = Math.min(len * 0.45, 5 + 2.4 * sw);
      const half = tip * 0.42;
      const color = field.colorMode === 'solid' ? field.color : vectorFieldColor(field.palette, s.m / maxMag);
      const base = { x: b.x - ux * tip, y: b.y - uy * tip };
      const shaftEnd = { x: b.x - ux * tip * 0.85, y: b.y - uy * tip * 0.85 };
      const points = `${f(b.x)},${f(b.y)} ${f(base.x - uy * half)},${f(base.y + ux * half)} ${f(base.x + uy * half)},${f(base.y - ux * half)}`;
      arrows.push({
        depth: (a.depth + b.depth) / 2,
        svg: `<g data-vf-id="${field.id}" data-vf-dist="${f(dist[index] / maxDist)}" data-vf-origin="${f(a.x)},${f(a.y)}">`
          + `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(shaftEnd.x)}" y2="${f(shaftEnd.y)}" stroke="${color}" stroke-width="${f(sw)}" stroke-opacity="${op}" stroke-linecap="round" fill="none"/>`
          + `<polygon points="${points}" fill="${color}" fill-opacity="${op}" stroke="none"/></g>`,
      });
    });
    if (!arrows.length) continue;
    if (threeD) arrows.sort((u, v) => u.depth - v.depth);
    out.push(`<g data-mm-sub="vf:${field.id}">${arrows.map((arrow) => arrow.svg).join('')}</g>`);
  }
  return out;
}

/**
 * SVG del plano cartesiano en coordenadas del propio objeto (`0..width` × `0..height`).
 * `view` fija la cámara (inclinación φ y rotación θ, en grados); por defecto, la propia del plano. A 0°/0° se
 * dibuja el plano 2D de siempre (idéntico a versiones anteriores); con inclinación o giro, la escena 3D proyectada.
 */
export function planeSvg(plane: PlaneGeometry, view?: PlaneView, projections: readonly PlaneProjection[] = [], shifts: readonly PlaneShift[] = []): string {
  const p = normalizePlane(plane);
  const tilt = clampTilt(view?.tilt ?? p.tiltAngle ?? 0);
  const yaw = clampYaw(view?.yaw ?? p.yawAngle ?? 0);
  return tilt === 0 && yaw === 0 ? planeSvg2D(p, projections, shifts) : planeSvg3D(p, tilt, yaw, projections, shifts);
}
