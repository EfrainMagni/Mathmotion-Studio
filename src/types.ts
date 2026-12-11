export type StageFormat = '9:16' | '16:9';
export type StageBackground = 'board' | 'grid' | 'light';

/** Dimensiones lógicas del escenario (no son la resolución de captura). */
export const STAGE_SIZES: Record<StageFormat, { w: number; h: number }> = {
  '9:16': { w: 1080, h: 1920 },
  '16:9': { w: 1920, h: 1080 },
};

export const BACKGROUND_COLOR: Record<StageBackground, string> = {
  board: '#141414',
  grid: '#141414',
  light: '#f8fafc',
};

/** Plantillas de fondo de escena (se pintan en el lienzo y en la exportación MP4). */
export type SceneBackgroundType = 'solid' | 'grid-dots' | 'isometric-dots';

export interface SceneBackground {
  type: SceneBackgroundType;
  /** Color base del fondo. */
  bgColor: string;
  /** Color de las líneas y nodos de la retícula. */
  lineColor: string;
  /** Opacidad de líneas y nodos (0.05–1). */
  opacity: number;
  /** Espaciado de la retícula en px lógicos (24–160). */
  cellSize: number;
  /** Radio de los nodos en las intersecciones (0–6). */
  dotRadius: number;
}

export const SCENE_BG_LIMITS = {
  opacity: { min: 0.05, max: 1 },
  cellSize: { min: 24, max: 160 },
  dotRadius: { min: 0, max: 6 },
} as const;

/** Color base sugerido al pasar a una plantilla con retícula. */
export const GRID_BG_COLOR = '#0b121c';
/** Grosor de las líneas de la retícula (px lógicos). */
export const SCENE_GRID_LINE_WIDTH = 1.2;

export const DEFAULT_SCENE_BACKGROUND: SceneBackground = {
  type: 'solid', bgColor: GRID_BG_COLOR, lineColor: '#7c878e', opacity: 0.35, cellSize: 64, dotRadius: 2.2,
};

const clampTo = (v: number, { min, max }: { min: number; max: number }, fallback: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/** Normaliza (limita rangos) una configuración de fondo. */
export function normalizeSceneBackground(bg: SceneBackground): SceneBackground {
  const d = DEFAULT_SCENE_BACKGROUND;
  return {
    ...bg,
    opacity: clampTo(bg.opacity, SCENE_BG_LIMITS.opacity, d.opacity),
    cellSize: clampTo(bg.cellSize, SCENE_BG_LIMITS.cellSize, d.cellSize),
    dotRadius: clampTo(bg.dotRadius, SCENE_BG_LIMITS.dotRadius, d.dotRadius),
  };
}

/**
 * Fondo efectivo del proyecto. Sin `sceneBackground` se usa el fondo clásico (`background`) como sólido;
 * la cuadrícula clásica (`'grid'`) la dibuja cada renderizador con su propio estilo heredado.
 */
export function resolveSceneBackground(p: Pick<Project, 'background' | 'sceneBackground'>): SceneBackground {
  return p.sceneBackground
    ? normalizeSceneBackground(p.sceneBackground)
    : { ...DEFAULT_SCENE_BACKGROUND, bgColor: BACKGROUND_COLOR[p.background] };
}

/** Tamaño de la tesela del patrón: cuadrada `W×W`; isométrica `2W × 2H` con `H = W·tan 30°`. */
export function sceneBackgroundTile(bg: SceneBackground): { tw: number; th: number; w: number; h: number } {
  const w = bg.cellSize;
  const h = w * Math.tan(Math.PI / 6);
  return bg.type === 'isometric-dots' ? { tw: 2 * w, th: 2 * h, w, h } : { tw: w, th: w, w, h };
}

/**
 * Geometría de la retícula en un rectángulo `[x0,x1]×[y0,y1]`, con un nodo en `(ox, oy)`.
 * Devuelve segmentos `[x1,y1,x2,y2]` y nodos `[x,y]`. La usan el patrón SVG (una tesela) y el MP4 (cuadro completo).
 */
export function sceneBackgroundGeometry(
  bg: SceneBackground, ox: number, oy: number, x0: number, y0: number, x1: number, y1: number,
): { lines: [number, number, number, number][]; dots: [number, number][] } {
  const lines: [number, number, number, number][] = [];
  const dots: [number, number][] = [];
  if (bg.type === 'solid') return { lines, dots };
  const { w, h } = sceneBackgroundTile(bg);
  const eps = 1e-6;
  const k0 = Math.floor((x0 - ox) / w) - 1;
  const k1 = Math.ceil((x1 - ox) / w) + 1;
  for (let k = k0; k <= k1; k++) {
    const x = ox + k * w;
    if (x >= x0 - eps && x <= x1 + eps) lines.push([x, y0, x, y1]);
  }
  if (bg.type === 'grid-dots') {
    const j0 = Math.floor((y0 - oy) / w) - 1;
    const j1 = Math.ceil((y1 - oy) / w) + 1;
    for (let j = j0; j <= j1; j++) {
      const y = oy + j * w;
      if (y < y0 - eps || y > y1 + eps) continue;
      lines.push([x0, y, x1, y]);
      for (let k = k0; k <= k1; k++) {
        const x = ox + k * w;
        if (x >= x0 - eps && x <= x1 + eps) dots.push([x, y]);
      }
    }
    return { lines, dots };
  }
  // Isométrica: diagonales y - oy = ±t·(x - ox) + 2H·j, con t = tan 30°; se cruzan en los nodos con las verticales.
  const t = h / w;
  const span = t * (x1 - x0);
  for (const sign of [1, -1]) {
    // c = valor de (y - oy) - sign·t·(x - ox) en el rango del rectángulo.
    const ca = (y0 - oy) - sign * t * (x0 - ox);
    const cb = (y1 - oy) - sign * t * (x1 - ox);
    const cMin = Math.min(ca, cb) - span - 2 * h;
    const cMax = Math.max(ca, cb) + span + 2 * h;
    for (let j = Math.floor(cMin / (2 * h)); j <= Math.ceil(cMax / (2 * h)); j++) {
      const c = 2 * h * j;
      const ya = oy + sign * t * (x0 - ox) + c;
      const yb = oy + sign * t * (x1 - ox) + c;
      if (Math.max(ya, yb) < y0 - eps || Math.min(ya, yb) > y1 + eps) continue;
      lines.push([x0, ya, x1, yb]);
    }
  }
  for (let k = k0; k <= k1; k++) {
    const x = ox + k * w;
    if (x < x0 - eps || x > x1 + eps) continue;
    // En la columna k los nodos están en oy + k·H + 2H·j.
    const base = oy + k * h;
    for (let j = Math.floor((y0 - base) / (2 * h)) - 1; j <= Math.ceil((y1 - base) / (2 * h)) + 1; j++) {
      const y = base + 2 * h * j;
      if (y >= y0 - eps && y <= y1 + eps) dots.push([x, y]);
    }
  }
  return { lines, dots };
}

export const FPS = 30;

/** Rango de escala libre del inspector (ecuaciones, formas y glifos). */
export const SCALE_MIN = 0.005;
export const SCALE_MAX = 20;
export const SCALE_STEP = 0.005;

/**
 * Efectos de sonido sintetizados (Web Audio API, ver `engine/audio.ts`). Los cuatro primeros son los originales y se
 * conservan con su id para que los proyectos guardados sigan abriendo y sonando igual.
 */
export const SOUND_IDS = [
  'chalk', 'pop', 'radar', 'sparkle',
  'robot-type', 'tech-blip',
  'dot-pop', 'tick-click',
  'appear-chime', 'whoosh-morph', 'spotlight-hum',
  'disappear-whoosh', 'shrink-zip', 'success-bell',
] as const;
export type SoundId = typeof SOUND_IDS[number];

export type SoundCategory = 'typing' | 'points' | 'appear' | 'exit';
export const SOUND_CATEGORIES: { id: SoundCategory; label: string }[] = [
  { id: 'typing', label: 'Escritura & Robot' },
  { id: 'points', label: 'Puntos & Clics' },
  { id: 'appear', label: 'Aparición & Transformación' },
  { id: 'exit', label: 'Salida & Cierre' },
];

export interface SoundMeta {
  label: string;
  category: SoundCategory;
  /** Uso sugerido (tooltip del panel de audio). */
  hint: string;
  /** Duración natural (o por defecto, si es ajustable) en segundos. */
  duration: number;
  /** Rango de duración si el efecto se estira con su clip (escritura, barridos, zumbidos). */
  resizable?: { min: number; max: number };
}

export const SOUND_META: Record<SoundId, SoundMeta> = {
  chalk: { label: 'Trazo de tiza', category: 'typing', hint: 'Create / Write a mano alzada', duration: 0.8, resizable: { min: 0.2, max: 4 } },
  pop: { label: 'Pop suave', category: 'points', hint: 'Pop / GrowFromCenter', duration: 0.21 },
  radar: { label: 'Radar ping', category: 'appear', hint: 'Radar / Indicate', duration: 1.35 },
  sparkle: { label: 'Brillo de acierto', category: 'exit', hint: 'Resaltar un acierto', duration: 0.66 },
  'robot-type': {
    label: 'Escritura robótica', category: 'typing', hint: 'Write / Create: terminal o robot escribiendo datos',
    duration: 0.8, resizable: { min: 0.15, max: 6 },
  },
  'tech-blip': { label: 'Pitido de interfaz', category: 'typing', hint: 'Dato en pantalla, consola científica', duration: 0.2 },
  'dot-pop': { label: 'Pop de punto', category: 'points', hint: 'Brota un punto (x, y) o un vértice', duration: 0.2 },
  'tick-click': { label: 'Click de precisión', category: 'points', hint: 'Ticks, ejes o pasos rápidos', duration: 0.06 },
  'appear-chime': { label: 'Destello de aparición', category: 'appear', hint: 'FadeIn de una ecuación o resultado', duration: 1.3 },
  'whoosh-morph': {
    label: 'Whoosh de transformación', category: 'appear', hint: 'Transform / desplazamientos de grupo',
    duration: 0.7, resizable: { min: 0.3, max: 3 },
  },
  'spotlight-hum': {
    label: 'Zumbido de enfoque', category: 'appear', hint: 'Focus / Spotlight: oscurecer la escena',
    duration: 1.2, resizable: { min: 0.4, max: 4 },
  },
  'disappear-whoosh': { label: 'Desvanecer', category: 'exit', hint: 'FadeOut: salida suave', duration: 0.75 },
  'shrink-zip': { label: 'Contraer', category: 'exit', hint: 'ShrinkToCenter: cierre rápido', duration: 0.36 },
  'success-bell': { label: 'Campana de resultado', category: 'exit', hint: 'Cerrar la demostración o la respuesta final', duration: 1.9 },
};

export const SOUND_LABEL = Object.fromEntries(SOUND_IDS.map((id) => [id, SOUND_META[id].label])) as Record<SoundId, string>;

/** Duración efectiva de un efecto: la pedida (acotada) si es ajustable; si no, la natural. */
export function soundDuration(id: SoundId, requested?: number): number {
  const meta = SOUND_META[id];
  if (!meta.resizable || requested === undefined || !Number.isFinite(requested)) return meta.duration;
  return Math.min(meta.resizable.max, Math.max(meta.resizable.min, requested));
}

/** Efecto de sonido suelto en la línea de tiempo (pista «Efectos»), independiente de los clips de animación. */
export interface SfxClip {
  /** `s<n>` */
  id: string;
  sound: SoundId;
  /** Tiempo absoluto desde el inicio de la escena (s). */
  start: number;
  /** Solo cuenta en efectos ajustables (`SOUND_META[id].resizable`); en el resto se usa la duración natural. */
  duration: number;
  /** 0–1.5, como la pista de voz. */
  volume: number;
}

export const SFX_VOLUME_MAX = 1.5;

/** Siguiente id libre `s<n>` para un efecto suelto. */
export function nextSfxId(list: readonly SfxClip[] | undefined): string {
  let max = 0;
  for (const s of list ?? []) max = Math.max(max, Number(s.id.slice(1)) || 0);
  return `s${max + 1}`;
}

export type ClipType =
  | 'draw' | 'radar' | 'glow' | 'appear' | 'rotate'
  | 'indicate' | 'circumscribe' | 'focus' | 'transform' | 'transformMatch' | 'colorChange' | 'groupTransform'
  | 'disappear' | 'camera3d' | 'projectCurve3d' | 'shift3d' | 'highlightTable' | 'revealTableStep' | 'rotate3d' | 'sweepSlice' | 'move' | 'inkGesture';
/** Clips de entrada: ocultan su alcance antes de empezar (o desde el final de una salida previa). */
export const ENTRANCE_CLIPS: ReadonlySet<ClipType> = new Set<ClipType>(['draw', 'appear']);
export const isEntranceClip = (clip: Pick<Clip, 'type'>) => ENTRANCE_CLIPS.has(clip.type);
export const CLIP_LABEL: Record<ClipType, string> = {
  draw: 'Create / Write',
  radar: 'Radar',
  glow: 'Brillar',
  appear: 'FadeIn / Deslizar',
  rotate: 'Rotar',
  indicate: 'Indicate',
  circumscribe: 'Circumscribe',
  focus: 'FocusOn',
  transform: 'Transform',
  transformMatch: 'TransformMatchingTex',
  colorChange: 'Cambiar Color',
  groupTransform: 'Transformar Grupo',
  disappear: 'Desaparecer',
  camera3d: 'Cámara 3D (move_camera)',
  projectCurve3d: 'Proyectar Curva',
  shift3d: 'Desplazar 3D',
  highlightTable: 'Resaltar celda / fila / columna',
  revealTableStep: 'Revelar fila / columna',
  rotate3d: 'Rotar 3D',
  sweepSlice: 'Barrido de sección',
  move: 'Mover / Trasladar',
  inkGesture: 'Gesto de Ink',
};

/**
 * Animación de salida (`disappear`): `'fade'` = Desvanecer (`FadeOut`), `'shrink'` = Contraer (`ShrinkToCenter`).
 * Antes del clip no toca el objeto; durante él (curva `smooth`) baja la opacidad (y la escala, hacia su centro);
 * desde el final queda oculto hasta que un clip de entrada posterior (Write, FadeIn, Pop…) lo vuelva a mostrar.
 */
export type DisappearMode = 'fade' | 'shrink';
export const DISAPPEAR_MODES: { id: DisappearMode; label: string; manim: string }[] = [
  { id: 'fade', label: 'Desvanecer (FadeOut)', manim: 'FadeOut' },
  { id: 'shrink', label: 'Contraer (Shrink)', manim: 'ShrinkToCenter' },
];
export const disappearModeOf = (params: ClipParams): DisappearMode => (params.mode === 'shrink' ? 'shrink' : 'fade');

export type ClipParams = Record<string, number | string | boolean>;

/**
 * Parámetros del clip `colorChange` (viajan dentro de `ClipParams`). `revertOnEnd` (por defecto `false`):
 * 0–25 % entra al color nuevo, 25–75 % lo mantiene y 75–100 % regresa al color previo; si es `false`, permanente.
 */
export interface ColorChangeParams {
  fillEnabled?: boolean;
  targetFillColor?: string;
  targetFillOpacity?: number;
  strokeEnabled?: boolean;
  targetStrokeColor?: string;
  /** Grosor de trazo destino en px (0–20). En glifos sin contorno, 2 por defecto; crece hacia fuera. */
  targetStrokeWidth?: number;
  revertOnEnd?: boolean;
  /** Alcance en ecuaciones: glifos (`"0,2-4"`) o término con nombre. */
  glyphs?: string;
  term?: string;
}

/**
 * Parámetros del clip `indicate` (viajan dentro de `ClipParams` junto a `scale` y `color`). Relleno y contorno se
 * controlan por separado: `useFill === false` conserva el relleno original (solo pulsa escala, brillo y contorno);
 * con `strokeColor` el pulso añade un contorno exterior de `strokeWidth` px que crece y vuelve a su estado original.
 */
export interface IndicateParams {
  /** Teñir el relleno con `color` durante el pulso (por defecto `true`). */
  useFill?: boolean;
  /** Color del contorno exterior; sin él, Indicate no añade contorno propio. */
  strokeColor?: string;
  /** Grosor del contorno en px (0–20; 2 por defecto cuando hay `strokeColor`). */
  strokeWidth?: number;
}

export const INDICATE_STROKE_LIMITS = { min: 0, max: 20 } as const;
export const DEFAULT_INDICATE_STROKE_WIDTH = 2;

const clampStrokeWidth = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(INDICATE_STROKE_LIMITS.max, Math.max(INDICATE_STROKE_LIMITS.min, v)) : fallback;

/** Lectura normalizada de los parámetros de Indicate (`strokeColor: null` = sin contorno propio). */
export function indicateSpecOf(params: ClipParams): { useFill: boolean; strokeColor: string | null; strokeWidth: number } {
  return {
    useFill: params.useFill !== false,
    strokeColor: typeof params.strokeColor === 'string' && params.strokeColor ? params.strokeColor : null,
    strokeWidth: clampStrokeWidth(params.strokeWidth, DEFAULT_INDICATE_STROKE_WIDTH),
  };
}

/**
 * Parámetros del clip `highlightTable` (viajan dentro de `ClipParams`): resalta una celda, una fila o una columna de
 * una tabla. `tableRow` / `tableCol` son índices base 0 (la interfaz los muestra desde 1). Con `revertOnEnd` (por
 * defecto `true`): 0–25 % entra, 25–75 % se mantiene y 75–100 % se desvanece; si es `false`, queda activo tras el clip.
 */
export type TableHighlightScope = 'cell' | 'row' | 'col';
export const TABLE_HIGHLIGHT_SCOPES: { id: TableHighlightScope; label: string }[] = [
  { id: 'cell', label: 'Celda' }, { id: 'row', label: 'Fila' }, { id: 'col', label: 'Columna' },
];
export const TABLE_HIGHLIGHT_COLORS: { id: string; label: string }[] = [
  { id: '#F4D03F', label: 'Amarillo' }, { id: '#58C4DD', label: 'Cian' }, { id: '#83C167', label: 'Verde' }, { id: '#FC6255', label: 'Coral' },
];
export const TABLE_HIGHLIGHT_DEFAULTS = { color: '#F4D03F', fillOpacity: 0.24, strokeWidth: 3 } as const;
export const TABLE_HIGHLIGHT_LIMITS = { fillOpacity: { min: 0, max: 1 }, strokeWidth: { min: 0, max: 20 } } as const;

export interface TableHighlightSpec {
  scope: TableHighlightScope;
  /** Índices base 0 ya acotados a `rows` / `cols`. */
  row: number;
  col: number;
  color: string;
  fillOpacity: number;
  strokeWidth: number;
  revertOnEnd: boolean;
}

/** Lectura normalizada de un clip `highlightTable` para una tabla de `rows × cols` (valores ausentes o inválidos → defecto). */
export function tableHighlightOf(params: ClipParams, rows: number, cols: number): TableHighlightSpec {
  const index = (value: unknown, count: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(0, count - 1), Math.max(0, Math.round(value))) : 0);
  const limit = (value: unknown, fallback: number, lim: { min: number; max: number }) =>
    (typeof value === 'number' && Number.isFinite(value) ? Math.min(lim.max, Math.max(lim.min, value)) : fallback);
  const scope = params.tableHighlightScope;
  return {
    scope: scope === 'row' || scope === 'col' ? scope : 'cell',
    row: index(params.tableRow, rows),
    col: index(params.tableCol, cols),
    color: typeof params.highlightColor === 'string' && params.highlightColor ? params.highlightColor : TABLE_HIGHLIGHT_DEFAULTS.color,
    fillOpacity: limit(params.highlightFillOpacity, TABLE_HIGHLIGHT_DEFAULTS.fillOpacity, TABLE_HIGHLIGHT_LIMITS.fillOpacity),
    strokeWidth: limit(params.highlightStrokeWidth, TABLE_HIGHLIGHT_DEFAULTS.strokeWidth, TABLE_HIGHLIGHT_LIMITS.strokeWidth),
    revertOnEnd: params.revertOnEnd !== false,
  };
}

/**
 * Parámetros del clip `revealTableStep` (viajan dentro de `ClipParams`): revela UNA fila o columna de una tabla en
 * sincronía con la línea de tiempo. `revealIndex` es base 0 (la interfaz lo muestra desde 1). Antes del clip esa
 * fila/columna está oculta; durante él aparece en cascada (y traza su línea divisora si `revealWithLine`); después
 * queda visible y se acumula con las anteriores. Las filas/columnas sin clip propio siguen el Create/FadeIn de la tabla.
 */
export type TableRevealAxis = 'row' | 'col';
export const TABLE_REVEAL_AXES: { id: TableRevealAxis; label: string }[] = [{ id: 'row', label: 'Fila' }, { id: 'col', label: 'Columna' }];

export interface TableRevealSpec {
  axis: TableRevealAxis;
  /** Índice base 0 ya acotado a `rows` / `cols`. */
  index: number;
  withLine: boolean;
}

/** Lectura normalizada de un clip `revealTableStep` para una tabla de `rows × cols` (valores ausentes o inválidos → defecto). */
export function tableRevealOf(params: ClipParams, rows: number, cols: number): TableRevealSpec {
  const axis: TableRevealAxis = params.revealAxis === 'col' ? 'col' : 'row';
  const count = axis === 'row' ? rows : cols;
  const raw = params.revealIndex;
  const index = typeof raw === 'number' && Number.isFinite(raw) ? Math.min(Math.max(0, count - 1), Math.max(0, Math.round(raw))) : 0;
  return { axis, index, withLine: params.revealWithLine !== false };
}

/** Un clip de animación. `start` es tiempo absoluto desde el inicio de la escena (s). */
export interface Clip {
  id: string;
  targetId: string;
  type: ClipType;
  start: number;
  duration: number;
  parameters: ClipParams;
  sound: SoundId | null;
}

/** Id estable de un glifo de fórmula: `<objeto>.g<índice>`. */
export const glyphIdOf = (objectId: string, index: number) => `${objectId}.g${index}`;

/**
 * Transformación dirigida glifo → glifo (`TransformFromCopy` / `ReplacementTransform` de submobjects).
 * Es un clip `transform` cuyos parámetros incluyen `targetGlyphIds`; se guardan como texto
 * (`"a.g0,a.g1"`) porque `ClipParams` solo admite escalares. `sourceGlyphIds[i]` viaja a `targetGlyphIds[i]`.
 */
export interface GlyphTransformSpec {
  sourceObjectId: string;
  sourceGlyphIds: string[];
  targetObjectId: string;
  targetGlyphIds: string[];
  /** `true` (por defecto): una copia viaja y el origen permanece. `false`: el origen se consume. */
  keepSource: boolean;
  /** Opcional: los conectores (`·`, `+`, `=`…) sin glifo dirigido brotan al aterrizar los vecinos. */
  revealConnectors?: boolean;
}

export function glyphTransformParams(spec: GlyphTransformSpec): ClipParams {
  return {
    to: spec.targetObjectId,
    sourceGlyphIds: spec.sourceGlyphIds.join(','),
    targetGlyphIds: spec.targetGlyphIds.join(','),
    keepSource: spec.keepSource,
    ...(spec.revealConnectors ? { revealConnectors: true } : {}),
  };
}

/** Índices de los ids `<objeto>.g<n>` que pertenecen a `objectId`, en el orden dado (sin ordenar ni deduplicar). */
export function parseGlyphIds(objectId: string, text: unknown): number[] {
  if (typeof text !== 'string') return [];
  const prefix = `${objectId}.g`;
  const out: number[] = [];
  for (const part of text.split(',')) {
    const id = part.trim();
    if (!id.startsWith(prefix)) continue;
    const index = Number(id.slice(prefix.length));
    if (Number.isInteger(index) && index >= 0) out.push(index);
  }
  return out;
}

/** Especificación dirigida de un clip, o `null` si no es una transformación glifo → glifo válida. */
export function glyphTransformOf(clip: Pick<Clip, 'type' | 'targetId' | 'parameters'>): GlyphTransformSpec | null {
  const p = clip.parameters;
  if (clip.type !== 'transform' || typeof p.to !== 'string' || typeof p.targetGlyphIds !== 'string') return null;
  const sourceObjectId = clip.targetId.split('.')[0];
  const sourceGlyphIds = parseGlyphIds(sourceObjectId, p.sourceGlyphIds).map((i) => glyphIdOf(sourceObjectId, i));
  const targetGlyphIds = parseGlyphIds(p.to, p.targetGlyphIds).map((i) => glyphIdOf(p.to as string, i));
  const n = Math.min(sourceGlyphIds.length, targetGlyphIds.length);
  if (!n || sourceObjectId === p.to) return null;
  return {
    sourceObjectId, targetObjectId: p.to, keepSource: p.keepSource !== false, revealConnectors: p.revealConnectors === true,
    sourceGlyphIds: sourceGlyphIds.slice(0, n), targetGlyphIds: targetGlyphIds.slice(0, n),
  };
}

/**
 * Transformación de grupo multi-objeto (`ReplacementTransform(VGroup(...), VGroup(...))`). Es un clip
 * `groupTransform` cuyo `targetId` es el primer objeto origen; las listas viajan como texto (`"o1,o2"`) porque
 * `ClipParams` solo admite escalares. `keepSource` (por defecto `false`): `true` equivale a `TransformFromCopy`.
 */
export interface GroupTransformSpec {
  sourceObjectIds: string[];
  targetObjectIds: string[];
  keepSource: boolean;
}

const OBJECT_ID_RE = /^o[1-9]\d*$/;

/** Lista de ids de objeto raíz (`"o1,o2"`), sin duplicados y en el orden dado. */
export function parseObjectIds(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  const out: string[] = [];
  for (const part of text.split(',')) {
    const id = part.trim();
    if (OBJECT_ID_RE.test(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export function groupTransformParams(spec: GroupTransformSpec): ClipParams {
  return {
    sourceObjectIds: spec.sourceObjectIds.join(','),
    targetObjectIds: spec.targetObjectIds.join(','),
    keepSource: spec.keepSource,
  };
}

/** Especificación de un clip de grupo, o `null` si no es válido (listas vacías o que se solapan). */
export function groupTransformOf(clip: Pick<Clip, 'type' | 'parameters'>): GroupTransformSpec | null {
  if (clip.type !== 'groupTransform') return null;
  const sourceObjectIds = parseObjectIds(clip.parameters.sourceObjectIds);
  const targetObjectIds = parseObjectIds(clip.parameters.targetObjectIds).filter((id) => !sourceObjectIds.includes(id));
  if (!sourceObjectIds.length || !targetObjectIds.length) return null;
  return { sourceObjectIds, targetObjectIds, keepSource: clip.parameters.keepSource === true };
}

/**
 * Quita de los clips de grupo los objetos eliminados. Si un grupo se queda vacío el clip desaparece; si se elimina
 * el objeto que hacía de `targetId`, el clip pasa al siguiente objeto origen. Los demás clips no se tocan.
 */
export function pruneGroupClips(clips: Clip[], removed: Set<string>): Clip[] {
  const out: Clip[] = [];
  for (const clip of clips) {
    if (clip.type !== 'groupTransform') {
      out.push(clip);
      continue;
    }
    const sources = parseObjectIds(clip.parameters.sourceObjectIds).filter((id) => !removed.has(id));
    const targets = parseObjectIds(clip.parameters.targetObjectIds).filter((id) => !removed.has(id));
    if (!sources.length || !targets.length) continue;
    out.push({
      ...clip,
      targetId: sources[0],
      parameters: { ...clip.parameters, sourceObjectIds: sources.join(','), targetObjectIds: targets.join(',') },
    });
  }
  return out;
}

/**
 * Enfoque / Spotlight (clip `focus` con `parameters.targets`): los objetivos (glifos de una o varias ecuaciones y/o
 * objetos completos) brillan en primer plano mientras todo lo demás se atenúa hasta `dimOpacity`.
 * Curva: 0–20 % entra (`smooth`), 20–80 % se mantiene, 80–100 % todo regresa a su estado normal.
 * Sin `targets`, el clip `focus` conserva el comportamiento clásico de `FocusOn` (compatibilidad con archivos antiguos).
 */
export interface FocusTarget {
  objectId: string;
  /** Índices de glifo dentro de una ecuación; sin ellos se enfoca el objeto completo. */
  glyphIndices?: number[];
}

export interface FocusParams {
  targets: FocusTarget[];
  /** Opacidad de todo lo que NO está enfocado (0.05–0.7). */
  dimOpacity: number;
  highlightColor: string;
  /** `false`: los objetivos conservan su color y solo brillan. */
  useHighlightColor: boolean;
  /** Realce de escala de los objetivos (1–1.5). */
  pulseScale: number;
  /** Contorno exterior luminoso de los objetivos (por defecto `false`); independiente del relleno. */
  useStrokeColor?: boolean;
  /** Color del contorno exterior (por defecto `#FFFF00`). */
  highlightStrokeColor?: string;
  /** Grosor del contorno exterior en px (0–20, por defecto 2). */
  highlightStrokeWidth?: number;
}

export const FOCUS_LIMITS = {
  dimOpacity: { min: 0.05, max: 0.7 },
  pulseScale: { min: 1, max: 1.5 },
  highlightStrokeWidth: { min: 0, max: 20 },
} as const;

export const DEFAULT_FOCUS: Required<Omit<FocusParams, 'targets'>> = {
  dimOpacity: 0.2, highlightColor: '#FFFF00', useHighlightColor: true, pulseScale: 1.12,
  useStrokeColor: false, highlightStrokeColor: '#FFFF00', highlightStrokeWidth: 2,
};

/** Fracciones del clip: entrada (0–20 %) y salida (80–100 %). */
export const FOCUS_EDGE = 0.2;

/** Formato serializado de `targets` (`ClipParams` solo admite escalares): `"o1:3,4;o2:3,4;o3"`. */
export const FOCUS_TARGETS_RE = /^o[1-9]\d*(:\d+(,\d+)*)?(;o[1-9]\d*(:\d+(,\d+)*)?)*$/;

/**
 * Normaliza una lista de objetivos: un objeto aparece una sola vez (sus glifos se unen, ordenados y sin duplicados)
 * y un objetivo de objeto completo absorbe cualquier selección de glifos del mismo objeto. Conserva el orden.
 */
export function mergeFocusTargets(list: FocusTarget[]): FocusTarget[] {
  const out: FocusTarget[] = [];
  for (const entry of list) {
    if (!OBJECT_ID_RE.test(entry.objectId)) continue;
    const glyphs = entry.glyphIndices?.filter((i) => Number.isInteger(i) && i >= 0);
    const whole = !glyphs || !glyphs.length;
    const found = out.find((item) => item.objectId === entry.objectId);
    if (!found) {
      out.push(whole ? { objectId: entry.objectId } : { objectId: entry.objectId, glyphIndices: [...new Set(glyphs)].sort((a, b) => a - b) });
    } else if (whole) {
      delete found.glyphIndices;
    } else if (found.glyphIndices) {
      found.glyphIndices = [...new Set([...found.glyphIndices, ...glyphs])].sort((a, b) => a - b);
    }
  }
  return out;
}

export function serializeFocusTargets(targets: FocusTarget[]): string {
  return mergeFocusTargets(targets)
    .map((entry) => (entry.glyphIndices?.length ? `${entry.objectId}:${entry.glyphIndices.join(',')}` : entry.objectId))
    .join(';');
}

export function parseFocusTargets(text: unknown): FocusTarget[] {
  if (typeof text !== 'string' || !FOCUS_TARGETS_RE.test(text)) return [];
  return mergeFocusTargets(text.split(';').map((part) => {
    const [objectId, glyphs] = part.split(':');
    return glyphs ? { objectId, glyphIndices: glyphs.split(',').map(Number) } : { objectId };
  }));
}

const clampFocus = (v: unknown, range: { min: number; max: number }, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(range.max, Math.max(range.min, v)) : fallback;

export function focusParams(spec: FocusParams): ClipParams {
  return {
    targets: serializeFocusTargets(spec.targets),
    dimOpacity: clampFocus(spec.dimOpacity, FOCUS_LIMITS.dimOpacity, DEFAULT_FOCUS.dimOpacity),
    highlightColor: spec.highlightColor || DEFAULT_FOCUS.highlightColor,
    useHighlightColor: spec.useHighlightColor,
    pulseScale: clampFocus(spec.pulseScale, FOCUS_LIMITS.pulseScale, DEFAULT_FOCUS.pulseScale),
    // Contorno: solo se guarda si está activo (los archivos sin estas claves quedan igual que antes).
    ...(spec.useStrokeColor ? {
      useStrokeColor: true,
      highlightStrokeColor: spec.highlightStrokeColor || DEFAULT_FOCUS.highlightStrokeColor,
      highlightStrokeWidth: clampFocus(spec.highlightStrokeWidth, FOCUS_LIMITS.highlightStrokeWidth, DEFAULT_FOCUS.highlightStrokeWidth),
    } : {}),
  };
}

/** Especificación de un clip Enfoque / Spotlight, o `null` (otro tipo, `FocusOn` clásico o sin objetivos válidos). */
export function focusSpecOf(clip: Pick<Clip, 'type' | 'parameters'>): FocusParams | null {
  if (clip.type !== 'focus' || typeof clip.parameters.targets !== 'string') return null;
  const targets = parseFocusTargets(clip.parameters.targets);
  if (!targets.length) return null;
  const p = clip.parameters;
  return {
    targets,
    dimOpacity: clampFocus(p.dimOpacity, FOCUS_LIMITS.dimOpacity, DEFAULT_FOCUS.dimOpacity),
    highlightColor: typeof p.highlightColor === 'string' && p.highlightColor ? p.highlightColor : DEFAULT_FOCUS.highlightColor,
    useHighlightColor: p.useHighlightColor !== false,
    pulseScale: clampFocus(p.pulseScale, FOCUS_LIMITS.pulseScale, DEFAULT_FOCUS.pulseScale),
    useStrokeColor: p.useStrokeColor === true,
    highlightStrokeColor: typeof p.highlightStrokeColor === 'string' && p.highlightStrokeColor ? p.highlightStrokeColor : DEFAULT_FOCUS.highlightStrokeColor,
    highlightStrokeWidth: clampFocus(p.highlightStrokeWidth, FOCUS_LIMITS.highlightStrokeWidth, DEFAULT_FOCUS.highlightStrokeWidth),
  };
}

/** Intensidad del enfoque (0–1) en el progreso `raw` del clip: entrada, sostenido y salida con curva `smooth`. */
export function focusEnvelope(raw: number): number {
  if (!(raw > 0) || raw >= 1) return 0;
  const smoothStep = (x: number) => x * x * (3 - 2 * x);
  if (raw < FOCUS_EDGE) return smoothStep(raw / FOCUS_EDGE);
  if (raw > 1 - FOCUS_EDGE) return smoothStep((1 - raw) / FOCUS_EDGE);
  return 1;
}

/**
 * Quita de los clips de enfoque los objetos eliminados; si no queda ningún objetivo el clip desaparece y, si se
 * elimina el objeto que hacía de `targetId`, el clip pasa al siguiente objetivo. Los demás clips no se tocan.
 */
export function pruneFocusClips(clips: Clip[], removed: Set<string>): Clip[] {
  const out: Clip[] = [];
  for (const clip of clips) {
    const spec = focusSpecOf(clip);
    if (!spec) {
      out.push(clip);
      continue;
    }
    const targets = spec.targets.filter((entry) => !removed.has(entry.objectId));
    if (!targets.length) continue;
    out.push({ ...clip, targetId: targets[0].objectId, parameters: { ...clip.parameters, targets: serializeFocusTargets(targets) } });
  }
  return out;
}

/** Etiqueta del clip (distingue la transformación dirigida de glifos de un Transform normal). */
export function clipLabel(clip: Pick<Clip, 'type' | 'targetId' | 'parameters'>): string {
  if (clip.type === 'inkGesture') return `Ink · ${inkGestureLabel(inkGestureOf(clip.parameters).gesture)}`;
  const focus = focusSpecOf(clip);
  if (focus) return `Focus (${focus.targets.length} ${focus.targets.length === 1 ? 'objetivo' : 'objetivos'})`;
  if (clip.type === 'appear' && clip.parameters.mode === 'pop') return 'GrowFromCenter (Pop)';
  if (clip.type === 'appear' && clip.parameters.direction === 'none') return 'FadeIn';
  if (clip.type === 'disappear') return DISAPPEAR_MODES.find((m) => m.id === disappearModeOf(clip.parameters))!.label;
  const group = groupTransformOf(clip);
  if (group) return `Transformar Grupo (${group.sourceObjectIds.length} → ${group.targetObjectIds.length} objetos)`;
  const spec = glyphTransformOf(clip);
  if (spec) return spec.keepSource ? 'TransformFromCopy' : 'ReplacementTransform (glifos)';
  return CLIP_LABEL[clip.type];
}

/**
 * Operaciones del Buscatrazos (estilo Illustrator) sobre 2 o más figuras cerradas: unir, intersecar, restar las
 * figuras superiores a la del fondo, excluir (regiones cubiertas un número impar de veces) y dividir en pedazos.
 */
export type BooleanOp = 'union' | 'intersect' | 'subtract' | 'exclude' | 'divide';
export const BOOLEAN_OP_LABEL: Record<BooleanOp, string> = {
  union: 'Unir', intersect: 'Intersecar', subtract: 'Restar', exclude: 'Excluir', divide: 'Dividir',
};

export type VectorTool = 'rectangle' | 'ellipse' | 'line' | 'arrow' | 'text' | 'polygon' | 'pen' | 'curve' | 'arc';
/** Herramientas que producen un trazado Bézier (`VectorGeometry.nodes`). */
export const isPathTool = (tool: VectorTool | null | undefined) => tool === 'pen' || tool === 'curve';
export type ArrowTip = 'triangle' | 'open' | 'both' | 'none';
export type LineTip = 'none' | 'stealth' | 'right';
/** Valores de puntas de proyectos antiguos; se normalizan a `stealth` o `right` al leerlos. */
export type LegacyLineTip = 'triangle' | 'open' | 'circle';
export interface Vertex { x: number; y: number }
/**
 * Nodo de un trazado Bézier (estilo Illustrator). `corner` = ángulo agudo; `smooth` = curva con manejadores
 * colineales. `in`/`out` son los manejadores (coordenadas absolutas del objeto); si faltan, coinciden con el nodo.
 */
export type PathNodeType = 'corner' | 'smooth';
export interface PathNode { x: number; y: number; type: PathNodeType; in?: Vertex; out?: Vertex }

/** Las 11 familias admitidas (editor, `.mathmotion` y exportación de vídeo). */
export const FONT_IDS = [
  'Inter', 'Space Grotesk', 'Montserrat', 'Poppins', 'Raleway',
  'Lora', 'Playfair Display', 'Merriweather', 'Libre Baskerville',
  'Great Vibes', 'Dancing Script',
] as const;
export type FontId = (typeof FONT_IDS)[number];
export type FontCategory = 'Sans-Serif' | 'Serif' | 'Caligráfica';
/** Orden y rótulo de las categorías en el selector tipográfico. */
export const FONT_CATEGORIES: { id: FontCategory; label: string }[] = [
  { id: 'Sans-Serif', label: 'Sans-Serif (Modernas)' },
  { id: 'Serif', label: 'Serif (Editoriales)' },
  { id: 'Caligráfica', label: 'Caligráficas (Letra corrida)' },
];
export type FontWeight = 400 | 600 | 700;
export type TextAlign = 'left' | 'center' | 'right';

export interface FontInfo {
  id: FontId;
  category: FontCategory;
  description: string;
  fallback: string;
  weights: FontWeight[];
  italic: boolean;
}

/** Catálogo curado; debe coincidir con el `<link>` de Google Fonts de `index.html`. */
export const FONT_CATALOG: FontInfo[] = [
  // Sans-Serif (Modernas)
  { id: 'Inter', category: 'Sans-Serif', description: 'Sans geométrica moderna', fallback: 'system-ui, sans-serif', weights: [400, 600, 700], italic: true },
  { id: 'Space Grotesk', category: 'Sans-Serif', description: 'Sans técnica contemporánea', fallback: 'system-ui, sans-serif', weights: [400, 600, 700], italic: false },
  { id: 'Montserrat', category: 'Sans-Serif', description: 'Geométrica para títulos impactantes', fallback: 'system-ui, sans-serif', weights: [400, 600, 700], italic: true },
  { id: 'Poppins', category: 'Sans-Serif', description: 'Moderna y didáctica, limpia', fallback: 'system-ui, sans-serif', weights: [400, 600, 700], italic: true },
  { id: 'Raleway', category: 'Sans-Serif', description: 'Elegante y minimalista', fallback: 'system-ui, sans-serif', weights: [400, 600, 700], italic: true },
  // Serif (Editoriales)
  { id: 'Lora', category: 'Serif', description: 'Serif editorial clásica', fallback: 'Georgia, serif', weights: [400, 600, 700], italic: true },
  { id: 'Playfair Display', category: 'Serif', description: 'Serif editorial de alto contraste', fallback: 'Georgia, serif', weights: [400, 600, 700], italic: true },
  { id: 'Merriweather', category: 'Serif', description: 'Editorial de lectura clara', fallback: 'Georgia, serif', weights: [400, 600, 700], italic: true },
  { id: 'Libre Baskerville', category: 'Serif', description: 'Clásica, estilo libro de matemáticas', fallback: 'Georgia, serif', weights: [400, 600, 700], italic: true },
  // Caligráficas (Letra corrida)
  { id: 'Great Vibes', category: 'Caligráfica', description: 'Caligráfica fluida y formal', fallback: 'cursive', weights: [400], italic: false },
  { id: 'Dancing Script', category: 'Caligráfica', description: 'Manuscrita moderna y legible', fallback: 'cursive', weights: [400, 600, 700], italic: false },
];
export const fontInfo = (id: string): FontInfo => FONT_CATALOG.find((f) => f.id === id) ?? FONT_CATALOG[0];
export const fontStack = (id: FontId) => `'${id}', ${fontInfo(id).fallback}`;

/** Tipografía de un objeto de texto. Si falta, se usa el aspecto original (sans-serif ajustada al cuadro). */
export interface TextStyle {
  fontFamily: FontId;
  fontWeight: FontWeight;
  italic: boolean;
  align: TextAlign;
  /** Espaciado entre letras en px lógicos. */
  letterSpacing: number;
}
export const DEFAULT_TEXT_STYLE: TextStyle = { fontFamily: 'Inter', fontWeight: 400, italic: false, align: 'left', letterSpacing: 0 };

export interface VectorGeometry {
  tool: VectorTool;
  reverseX?: boolean;
  reverseY?: boolean;
  tip?: ArrowTip;
  startTip?: LineTip | LegacyLineTip;
  endTip?: LineTip | LegacyLineTip;
  tipScale?: number;
  endpoints?: [Vertex, Vertex];
  text?: string;
  textStyle?: TextStyle;
  vertices?: Vertex[];
  /** Solo `pen`/`curve`: nodos del trazado Bézier. */
  nodes?: PathNode[];
  /** Solo `pen`/`curve`: trazado cerrado (admite relleno y degradado de relleno). */
  closed?: boolean;
  /** Solo `arc`: arco, sector o segmento circular inscrito en la caja. */
  arc?: ArcGeometry;
  /** Ángulos y etiquetas LaTeX de rectángulos, polígonos y líneas (`angles2d.ts`). */
  marks?: ShapeMarks;
}

/** Ángulo 2D en un vértice de una figura cerrada (`vertex` = índice del vértice: 0 = A, 1 = B…). */
export interface ShapeAngle2D {
  id: string;
  vertex: number;
  mode: 'interior' | 'exterior';
  /** Exterior: `false` prolonga el lado que llega desde el vértice anterior; `true`, el que viene del siguiente. */
  flip: boolean;
  /** Prolongación punteada (`true`) o continua, y su longitud (px del objeto). */
  dashed: boolean;
  extension: number;
  radius: number;
  color: string;
  width: number;
  /** `undefined` = automático (cuadradito si el ángulo mide 90° ± 0,5°). */
  rightAngle?: boolean;
  label: string;
  showValue: boolean;
  offset: number;
}

/** Etiqueta LaTeX de un lado (`side:i`, del vértice i al siguiente) o de un vértice (`vertex:i`). */
export interface ShapeLabel2D {
  target: string;
  tex: string;
  offset: number;
}

export interface ShapeMarks {
  angles: ShapeAngle2D[];
  labels: ShapeLabel2D[];
  labelSize: number;
  labelColor: string;
}

/** `arc`: solo la curva · `sector`: rebanada hasta el centro · `chord`: segmento cerrado por su cuerda. */
export type ArcMode = 'arc' | 'sector' | 'chord';
export const ARC_MODES: readonly { id: ArcMode; label: string }[] = [
  { id: 'arc', label: 'Arco abierto' }, { id: 'sector', label: 'Sector (pedazo de círculo)' }, { id: 'chord', label: 'Segmento (cuerda)' },
];

/** El radio exterior no se guarda aparte: es la mitad de la caja del objeto, centrada en su posición. */
export interface ArcGeometry {
  /** Ángulo inicial (0–360°), antihorario desde el eje +X. */
  startAngle: number;
  /** Apertura con signo (−360 a +360°): positiva antihoraria, negativa horaria. */
  sweepAngle: number;
  arcMode: ArcMode;
  /** Radio interior (px locales). Solo en `sector`: si es > 0 se dibuja un sector anular. */
  innerRadius: number;
}
export const DEFAULT_ARC: ArcGeometry = { startAngle: 0, sweepAngle: 90, arcMode: 'sector', innerRadius: 0 };
export const DEFAULT_ARC_RADIUS = 120;
export const ARC_LIMITS = {
  startAngle: { min: 0, max: 360 }, sweepAngle: { min: -360, max: 360 }, radius: { min: 1, max: 2000 },
} as const;
/** A partir de esta apertura (en valor absoluto) se dibuja la vuelta completa como dos arcos de 180°. */
export const ARC_FULL_SWEEP = 359.99;
/** Opacidad de relleno con la que nacen los sectores y segmentos. */
export const ARC_FILL_OPACITY = 0.35;

/**
 * Arcos guardados antes de `arcMode` (`{ startAngle, sweep }`): su ángulo inicial se medía en sentido horario y
 * llevaban punta de flecha al final aunque no se indicara. Se convierten sin cambiar su aspecto.
 */
export function migrateArcVector<V extends { arc?: unknown; endTip?: VectorGeometry['endTip'] }>(vector: V): V {
  const old = vector.arc as { startAngle: number; sweep?: number; sweepAngle?: number } | undefined;
  if (!old || old.sweepAngle !== undefined) return vector;
  const arc: ArcGeometry = { startAngle: (360 - old.startAngle) % 360, sweepAngle: old.sweep ?? 0, arcMode: 'arc', innerRadius: 0 };
  return { ...vector, arc, endTip: vector.endTip ?? 'right' };
}

export type PlaneArrowTips = 'both' | 'positive' | 'none';

/** Estilo de trazo de gráficas y líneas guía del plano: continua, discontinua o punteada. */
export type PlaneDash = 'solid' | 'dashed' | 'dotted';
export const PLANE_DASHES: readonly { id: PlaneDash; label: string }[] = [
  { id: 'solid', label: 'Continua' }, { id: 'dashed', label: 'Discontinua' }, { id: 'dotted', label: 'Punteada' },
];
/** Rangos de los controles de contorno y líneas guía (px lógicos del plano). */
export const PLANE_STROKE_LIMITS = {
  pointStroke: { min: 0, max: 12 },
  guideWidth: { min: 0.5, max: 8 },
  plotOutline: { min: 0, max: 24 },
} as const;
export const DEFAULT_GUIDE_WIDTH = 1.5;

export type PlotKind = 'y_of_x' | 'z_of_xy' | 'parametric_3d';

/** Gráfica `f(x)` dentro de un plano (estilo `plane.plot(...)` de Manim). `expression` usa `x`, `+ - * / ^`, funciones y `pi`/`e`. */
export interface PlanePlot {
  id: string;
  /**
   * `y_of_x` (por defecto): curva `y = f(x)` sobre el plano `z = 0` (variable `x`).
   * `z_of_xy`: superficie `z = f(x, y)` (variables `x` e `y`), dibujada como malla con degradado de altura.
   * `parametric_3d`: curva `(x(t), y(t), z(t))` (campos `xExpr`, `yExpr`, `zExpr`, `tMin`, `tMax`).
   */
  kind?: PlotKind;
  expression: string;
  color: string;
  width: number;
  /** Extremos del dominio; por defecto, los del plano. */
  xStart?: number;
  xEnd?: number;
  /** Solo `parametric_3d`: expresiones de `x(t)`, `y(t)`, `z(t)` (variable `t`, constante `pi`). */
  xExpr?: string;
  yExpr?: string;
  zExpr?: string;
  /** Solo `parametric_3d`: intervalo del parámetro (por defecto `0` y `2π`). */
  tMin?: number;
  tMax?: number;
  /** Estilo del trazo (por defecto `solid`): `dashed`/`dotted` para asíntotas o curvas auxiliares. */
  strokeDash?: PlaneDash;
  /** Halo / contorno exterior bajo la curva (contraste sobre la cuadrícula). Sin efecto si `outlineWidth` es 0. */
  outlineColor?: string;
  /** Grosor extra del halo en px a cada lado de la curva (0 = sin halo). */
  outlineWidth?: number;
  /**
   * Solo `z_of_xy` (todos opcionales; los valores por defecto están en `SURFACE_DEFAULTS` y se acotan a `SURFACE_LIMITS`).
   * `surfaceOpacity`: opacidad del relleno de las celdas. `meshVisible`/`meshColor`/`meshWidth`/`meshOpacity`: líneas de la malla.
   * `resolution`: divisiones de la malla por eje. `colorMode`: degradado por altura, color sólido o tablero (`checkerboard_colors`).
   * `colorB`: color secundario (extremo alto del degradado o segundo color del tablero).
   * `xRange`/`yRange`: dominio propio de la superficie; sin definir se usa el rango general del plano.
   */
  surfaceOpacity?: number;
  meshVisible?: boolean;
  meshColor?: string;
  meshWidth?: number;
  meshOpacity?: number;
  resolution?: number;
  colorMode?: SurfaceColorMode;
  colorB?: string;
  /** Contorno perimetral exterior de la superficie, independiente de la malla (`borderColor` por defecto = `color`). */
  borderVisible?: boolean;
  borderColor?: string;
  borderWidth?: number;
  borderOpacity?: number;
  xRange?: [number, number];
  yRange?: [number, number];
  visible: boolean;
}

export type SurfaceColorMode = 'height-gradient' | 'solid' | 'checkerboard';
export const SURFACE_COLOR_MODES: readonly SurfaceColorMode[] = ['height-gradient', 'solid', 'checkerboard'];
export const SURFACE_DEFAULTS = {
  surfaceOpacity: 0.65, meshVisible: true, meshColor: '#FFFFFF', meshWidth: 0.6, meshOpacity: 0.35, resolution: 18,
  borderVisible: true, borderWidth: 1.8, borderOpacity: 0.9,
  colorMode: 'height-gradient' as SurfaceColorMode,
} as const;
export const SURFACE_LIMITS = {
  surfaceOpacity: { min: 0, max: 1 }, meshWidth: { min: 0.2, max: 3 }, meshOpacity: { min: 0, max: 1 }, resolution: { min: 6, max: 36 },
  borderWidth: { min: 0.5, max: 6 }, borderOpacity: { min: 0, max: 1 },
} as const;

/** Punto coordenado `(x, y)` dentro de un plano (estilo `Dot(plane.c2p(x, y))`). */
export interface PlanePoint {
  id: string;
  x: number;
  y: number;
  /** Altura en el espacio `(x, y, z)` (por defecto 0: el punto vive sobre el plano `XY`). */
  z?: number;
  color: string;
  radius: number;
  label?: string;
  /** Líneas punteadas perpendiculares hacia los ejes. */
  showGuideLines?: boolean;
  /** Color del contorno del círculo (por defecto `#FFFFFF` cuando `strokeWidth` > 0). */
  strokeColor?: string;
  /** Grosor del contorno del círculo, 0–12 px (por defecto 0: sin contorno). */
  strokeWidth?: number;
  /** Color de las líneas guía hacia los ejes (por defecto, el color del punto). */
  guideColor?: string;
  /** Grosor de las líneas guía, 0.5–8 px (por defecto 1.5). */
  guideWidth?: number;
  /** Estilo de las líneas guía (por defecto `dashed`). */
  guideDash?: PlaneDash;
  visible: boolean;
}

/** Coloreado de un campo vectorial: por magnitud ‖F‖ (paleta) o color sólido. */
export type VectorFieldColorMode = 'magnitude' | 'solid';
/** Paletas de magnitud: `manim` (azul → cian → verde → amarillo → coral), `plasma` y `viridis`. */
export type VectorFieldPalette = 'manim' | 'plasma' | 'viridis';
export const VECTOR_FIELD_PALETTES: Record<VectorFieldPalette, readonly string[]> = {
  manim: ['#3B82F6', '#58C4DD', '#83C167', '#F4D03F', '#FC6255'],
  plasma: ['#0D0887', '#6A00A8', '#B12A90', '#E16462', '#FCA636', '#F0F921'],
  viridis: ['#440154', '#3B528B', '#21918C', '#5EC962', '#FDE725'],
};
export const VECTOR_FIELD_PALETTE_LABELS: Record<VectorFieldPalette, string> = { manim: 'Manim', plasma: 'Plasma', viridis: 'Viridis' };

/**
 * Campo vectorial `F(x, y, z) = (P, Q, R)` dentro de un plano (estilo `ArrowVectorField` de Manim). En 2D se evalúa
 * `(P, Q)` con `z = 0`; en 3D (inclinación > 0) se muestrea también en Z y se usa `R`. Las expresiones usan `x`, `y`, `z`.
 */
export interface VectorFieldConfig {
  id: string;
  label?: string;
  visible: boolean;
  exprX: string;
  exprY: string;
  exprZ: string;
  /** Espaciado de muestreo en unidades de cada eje (se amplía solo si el total supera `VECTOR_FIELD_MAX_ARROWS`). */
  stepX: number;
  stepY: number;
  stepZ: number;
  /** Longitud visual máxima de cada flecha, en unidades del plano. */
  maxLength: number;
  /** `true`: todas las flechas miden `maxLength` y la magnitud se lee solo en el color. */
  normalize: boolean;
  colorMode: VectorFieldColorMode;
  /** Color de las flechas con `colorMode === 'solid'`. */
  color: string;
  palette: VectorFieldPalette;
  strokeWidth: number;
  opacity: number;
}
export const VECTOR_FIELD_DEFAULTS = {
  exprX: '-y', exprY: 'x', exprZ: '0', stepX: 1, stepY: 1, stepZ: 2, maxLength: 0.85, normalize: false,
  colorMode: 'magnitude' as VectorFieldColorMode, color: '#58C4DD', palette: 'manim' as VectorFieldPalette, strokeWidth: 2, opacity: 0.95,
} as const;
export const VECTOR_FIELD_LIMITS = {
  step: { min: 0.05, max: 50 }, maxLength: { min: 0.05, max: 10 }, strokeWidth: { min: 0.5, max: 8 }, opacity: { min: 0, max: 1 },
} as const;
/** Tope de flechas por campo (2D) y en 3D: el paso se amplía automáticamente para mantener 60 FPS. */
export const VECTOR_FIELD_MAX_ARROWS = 600;
export const VECTOR_FIELD_MAX_ARROWS_3D = 500;
export const VECTOR_FIELD_MAX = 20;

/**
 * Geometría de un plano cartesiano estilo Manim `NumberPlane` (objeto nativo `cartesianPlane`).
 * `width`/`height` son px lógicos del escenario antes de aplicar `scale` del objeto; posición, rotación
 * y opacidad viven en el propio objeto (`x`, `y`, `rotation`) y en su estilo (`opacity`).
 */
export interface PlaneGeometry {
  width: number;
  height: number;
  xMin: number; xMax: number; xStep: number;
  yMin: number; yMax: number; yStep: number;
  /** Líneas de cuadrícula por cada paso principal (1 = sin subdivisión). */
  subdivisions: number;
  showAxes: boolean;
  axisColor: string;
  axisWidth: number;
  arrowTips: PlaneArrowTips;
  showAxisLabels: boolean;
  xLabel: string;
  yLabel: string;
  showGrid: boolean;
  gridColor: string;
  gridOpacity: number;
  gridWidth: number;
  showSubGrid: boolean;
  subGridColor: string;
  subGridOpacity: number;
  subGridWidth: number;
  showTicks: boolean;
  tickLength: number;
  showNumbers: boolean;
  numberColor: string;
  numberSize: number;
  showOriginZero: boolean;
  plots?: PlanePlot[];
  points?: PlanePoint[];
  /** Campos vectoriales 2D / 3D (opcional: los archivos antiguos no los tienen). */
  vectorFields?: VectorFieldConfig[];
  /** Sólidos de revolución (opcional: los archivos antiguos no los tienen). */
  revolutions?: PlaneRevolution[];
  /**
   * Modo 3D (`ThreeDAxes`), todo opcional y retrocompatible: un plano sin estos campos se dibuja exactamente igual
   * que antes. `enable3D` o una inclinación > 0 habilitan el eje Z y la proyección 3D.
   */
  enable3D?: boolean;
  /** Inclinación vertical φ en grados: 0 = vista cenital 2D pura `XY`; 90 = vista de perfil pura (`XZ` / `YZ`). */
  tiltAngle?: number;
  /** Rotación horizontal θ alrededor del eje Z en grados (−180 a 180). */
  yawAngle?: number;
  zMin?: number; zMax?: number; zStep?: number;
  zLabel?: string;
  zColor?: string;
}

/** Eje de revolución: `x` (horizontal) o `z` (vertical). */
export type RevolutionAxis = 'x' | 'z';

/** Sólido de revolución del perfil `f(x)` en `[uMin, uMax]`, con un disco de sección transversal en `slice`. */
export interface PlaneRevolution {
  id: string;
  expression: string;
  uMin: number;
  uMax: number;
  axis: RevolutionAxis;
  color: string;
  opacity: number;
  showProfile: boolean;
  showRings: boolean;
  showSlice: boolean;
  slice: number;
  sliceColor: string;
  visible: boolean;
}

export const REVOLUTION_DEFAULTS = {
  expression: '1.1 + 0.45*sin(1.2*x) - 0.25*cos(0.7*x)', uMin: -3.5, uMax: 3.5, color: '#58C4DD', opacity: 0.22, sliceColor: '#facc15',
} as const;
export const REVOLUTION_LIMITS = { count: 8, u: 1000, opacity: { min: 0.02, max: 1 } } as const;

/** Alias: configuración del plano cartesiano (`object.plane`). */
export type CartesianPlaneConfig = PlaneGeometry;

/** Valores por defecto y límites del modo 3D de un plano. */
export const PLANE_3D_DEFAULTS = { zMin: -3, zMax: 3, zStep: 1, zLabel: 'z', zColor: '#83C167' } as const;
export const PLANE_3D_LIMITS = { tilt: { min: 0, max: 90 }, yaw: { min: -180, max: 180 } } as const;

/** Vista de cámara de un plano: inclinación φ y rotación θ, en grados. */
export interface PlaneView { tilt: number; yaw: number }

/** ¿El plano muestra eje Z / proyección 3D con la vista dada (por defecto, la propia del plano)? */
export function planeIs3D(plane: Pick<PlaneGeometry, 'enable3D' | 'tiltAngle'> | undefined, view?: PlaneView): boolean {
  return !!plane && (plane.enable3D === true || (view?.tilt ?? plane.tiltAngle ?? 0) > 0);
}

/**
 * Parámetros del clip `camera3d` (viajan dentro de `ClipParams`): anima suavemente (`smooth`) la inclinación y la
 * rotación hacia `targetTilt` / `targetYaw`. Un parámetro ausente conserva el valor actual. Con `returnTo2D`
 * la cámara va al destino durante la primera mitad y regresa a la vista cenital 2D (0°, 0°) en la segunda.
 */
export interface Camera3dParams {
  targetTilt?: number;
  targetYaw?: number;
  returnTo2D?: boolean;
}
export const DEFAULT_CAMERA3D = { targetTilt: 65, targetYaw: -35 } as const;

/**
 * Vistas ortogonales rápidas de un plano. `XY` = cenital 2D; `XZ` = frontal (X horizontal, Z vertical);
 * `YZ` = lateral (Y horizontal, Z vertical); `3D` = perspectiva clásica. `enable3D: true` activa el eje Z
 * (en `XY` no se toca el interruptor: solo se fijan los ángulos).
 */
export type PlaneViewPresetId = 'xy' | 'xz' | 'yz' | '3d';
export interface PlaneViewPreset { id: PlaneViewPresetId; label: string; short: string; tilt: number; yaw: number; enable3D: boolean }
export const PLANE_VIEW_PRESETS: readonly PlaneViewPreset[] = [
  { id: 'xy', label: 'Plano XY', short: 'XY', tilt: 0, yaw: 0, enable3D: false },
  { id: 'xz', label: 'Plano XZ', short: 'XZ', tilt: 90, yaw: 0, enable3D: true },
  { id: 'yz', label: 'Plano YZ', short: 'YZ', tilt: 90, yaw: -90, enable3D: true },
  { id: '3d', label: 'Vista 3D', short: '3D', tilt: DEFAULT_CAMERA3D.targetTilt, yaw: DEFAULT_CAMERA3D.targetYaw, enable3D: true },
];

const clampNumber = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampTilt = (v: number) => clampNumber(v, PLANE_3D_LIMITS.tilt.min, PLANE_3D_LIMITS.tilt.max);
export const clampYaw = (v: number) => clampNumber(v, PLANE_3D_LIMITS.yaw.min, PLANE_3D_LIMITS.yaw.max);

/** Lectura normalizada de los parámetros de un clip `camera3d` (`null` = conservar ese ángulo). */
export function cameraSpecOf(params: ClipParams): { tilt: number | null; yaw: number | null; returnTo2D: boolean } {
  const read = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const tilt = read(params.targetTilt);
  const yaw = read(params.targetYaw);
  return { tilt: tilt === null ? null : clampTilt(tilt), yaw: yaw === null ? null : clampYaw(yaw), returnTo2D: params.returnTo2D === true };
}

/** `smooth` de Manim (sigmoide con inflexión 10), idéntica a la del runtime. */
function smoothProgress(p: number): number {
  const sig = (x: number) => 1 / (1 + Math.exp(-x));
  const err = sig(-5);
  return clampNumber((sig(10 * (p - 0.5)) - err) / (1 - 2 * err), 0, 1);
}

/**
 * Vista de cámara de un plano en el instante `t`: función pura de (plano, clips `camera3d`, t). Parte de la vista
 * propia del plano y encadena los clips por orden de inicio; cada uno interpola (`smooth`) desde donde dejó la cámara
 * el anterior y la deja en su destino al terminar (salvo `returnTo2D`, que regresa a 0°/0°).
 */
export function planeViewAt(plane: Pick<PlaneGeometry, 'tiltAngle' | 'yawAngle'>, clips: readonly Clip[], objectId: string, t: number): PlaneView {
  let tilt = clampTilt(plane.tiltAngle ?? 0);
  let yaw = clampYaw(plane.yawAngle ?? 0);
  const list = clips.filter((c) => c.type === 'camera3d' && c.targetId === objectId).sort((a, b) => a.start - b.start);
  for (let i = 0; i < list.length; i++) {
    const clip = list[i];
    const raw = (t - clip.start) / clip.duration;
    if (raw <= 0) break;
    const spec = cameraSpecOf(clip.parameters);
    const toTilt = spec.tilt ?? tilt;
    const toYaw = spec.yaw ?? yaw;
    const endTilt = spec.returnTo2D ? 0 : toTilt;
    const endYaw = spec.returnTo2D ? 0 : toYaw;
    const superseded = i + 1 < list.length && t >= list[i + 1].start;
    if (raw >= 1 || superseded) { tilt = endTilt; yaw = endYaw; continue; }
    // returnTo2D: 0–45 % va al destino, 45–55 % lo mantiene y 55–100 % regresa a la vista cenital 2D (0°, 0°).
    let tiltNow: number;
    let yawNow: number;
    if (spec.returnTo2D && raw >= 0.45) {
      const back = raw < 0.55 ? 0 : smoothProgress((raw - 0.55) / 0.45);
      tiltNow = toTilt * (1 - back);
      yawNow = toYaw * (1 - back);
    } else {
      const k = smoothProgress(spec.returnTo2D ? raw / 0.45 : raw);
      tiltNow = tilt + (toTilt - tilt) * k;
      yawNow = yaw + (toYaw - yaw) * k;
    }
    return { tilt: clampTilt(tiltNow), yaw: clampYaw(yawNow) };
  }
  return { tilt, yaw };
}

/** Valores por defecto de una curva paramétrica 3D. */
export const PARAMETRIC_3D_DEFAULTS = { tMin: 0, tMax: 6.2832, xExpr: 'sqrt(2)*cos(t)', yExpr: 'sqrt(2)*sin(t)', zExpr: '2' } as const;

/** Plano coordenado destino de una proyección de curva: `XY` (z = 0), `XZ` (y = 0) o `YZ` (x = 0). */
export type ProjectionPlaneId = 'xy' | 'xz' | 'yz';
export const PROJECTION_PLANES: readonly { id: ProjectionPlaneId; label: string }[] = [
  { id: 'xy', label: 'XY' }, { id: 'xz', label: 'XZ' }, { id: 'yz', label: 'YZ' },
];

/**
 * Parámetros del clip `projectCurve3d` (viajan dentro de `ClipParams`, sobre el plano completo): `sourcePlotId` es
 * una curva `parametric_3d`; `targetPlane` el plano donde aterriza su copia; `showGuides` (por defecto `true`) dibuja
 * líneas punteadas entre la curva original y su proyección.
 */
export function projectionSpecOf(params: ClipParams): { plotId: string; plane: ProjectionPlaneId; guides: boolean } | null {
  const plotId = typeof params.sourcePlotId === 'string' && /^[a-z]{1,3}\d{1,6}$/.test(params.sourcePlotId) ? params.sourcePlotId : null;
  const plane = params.targetPlane === 'xy' || params.targetPlane === 'xz' || params.targetPlane === 'yz' ? params.targetPlane : null;
  return plotId && plane ? { plotId, plane, guides: params.showGuides !== false } : null;
}

/** Proyección en curso o terminada de una curva sobre un plano coordenado (`k`: 0 = en su sitio, 1 = sobre el plano). */
export interface PlaneProjection { id: string; plotId: string; plane: ProjectionPlaneId; k: number; guides: boolean }

/**
 * Proyecciones activas de un plano en el instante `t`: función pura de (clips `projectCurve3d`, t). Cada clip aparece
 * al empezar, avanza con `smooth` y deja la copia proyectada fija desde `t >= start + duration`.
 */
export function planeProjectionsAt(clips: readonly Clip[], objectId: string, t: number): PlaneProjection[] {
  const out: PlaneProjection[] = [];
  for (const clip of clips) {
    if (clip.type !== 'projectCurve3d' || clip.targetId !== objectId) continue;
    const spec = projectionSpecOf(clip.parameters);
    const raw = (t - clip.start) / clip.duration;
    if (!spec || raw <= 0) continue;
    out.push({ id: clip.id, plotId: spec.plotId, plane: spec.plane, k: smoothProgress(raw), guides: spec.guides });
  }
  return out;
}

/**
 * Sub-elemento de un plano al que apunta un clip (`parameters.subElementId`): `plot:<id>`, `point:<id>` o
 * `guide:<pointId>` (las líneas guía de un punto, animables con independencia del propio punto) o `vf:<fieldId>`
 * (un campo vectorial completo), `rev:<id>` (un sólido de revolución) o `rev-slice:<id>` (su disco transversal).
 */
export const PLANE_SUB_ID = /^(plot|point|guide|vf|rev|rev-slice):([a-z]{1,3}\d{1,6})$/;
export type PlaneSubKind = 'plot' | 'point' | 'guide' | 'vf' | 'rev' | 'rev-slice';

export function planeSubElementOf(clip: Pick<Clip, 'parameters'>): { kind: PlaneSubKind; id: string } | null {
  const raw = clip.parameters.subElementId;
  const match = typeof raw === 'string' ? PLANE_SUB_ID.exec(raw) : null;
  return match ? { kind: match[1] as PlaneSubKind, id: match[2] } : null;
}

/**
 * Sub-elemento de un sólido 3D al que apunta un clip (`parameters.subElementId`): `solid-angle:<angleId>` o
 * `solid-label:<target>` (`edge:0-1`, `dim:h`, `point:v2`) o `solid-face:<faceId>` (`base`, `side-0`, `top`,
 * `lateral`, `north`…). El sólido es siempre `targetId`, así que al duplicarlo
 * los clips de la copia apuntan a la copia. `part` es la clave que usan el SVG, el runtime y Manim.
 */
export const SOLID_SUB_ID = /^solid-(?:angle:([A-Za-z0-9_-]{1,40})|label:((?:dim|edge|point):[A-Za-z0-9_-]{1,32})|face:(base|side-[0-5]|top|bottom|front|back|left|right|lateral|north|south))$/;
export type SolidSubElement = { kind: 'angle' | 'label' | 'face'; id: string; part: string };

export function solidSubElementOf(clip: Pick<Clip, 'parameters'>): SolidSubElement | null {
  const raw = clip.parameters.subElementId;
  const match = typeof raw === 'string' ? SOLID_SUB_ID.exec(raw) : null;
  if (!match) return null;
  const kind = match[1] !== undefined ? 'angle' : match[2] !== undefined ? 'label' : 'face';
  const id = match[1] ?? match[2] ?? match[3];
  return { kind, id, part: `${kind}:${id}` };
}

/**
 * Sub-elemento de una figura plana: `angle2d:<angleId>` o `label2d:<side|vertex>:<i>`. La figura es siempre `targetId`,
 * así que al duplicarla los clips de la copia apuntan a la copia. `part` es la clave del SVG, el runtime y Manim.
 */
export const SHAPE_SUB_ID = /^(?:angle2d:([A-Za-z0-9_-]{1,40})|label2d:((?:side|vertex):\d{1,2}))$/;
export type ShapeSubElement = { kind: 'angle' | 'label'; id: string; part: string };

export function shapeSubElementOf(clip: Pick<Clip, 'parameters'>): ShapeSubElement | null {
  const raw = clip.parameters.subElementId;
  const match = typeof raw === 'string' ? SHAPE_SUB_ID.exec(raw) : null;
  if (!match) return null;
  const kind = match[1] !== undefined ? 'angle' : 'label';
  const id = match[1] ?? match[2];
  return { kind, id, part: `${kind}:${id}` };
}

/** Límite (en unidades matemáticas de cada eje) de un desplazamiento `shift3d`. */
export const SHIFT3D_LIMIT = 1000;

/**
 * Parámetros del clip `shift3d` (viajan dentro de `ClipParams`, con `subElementId` = `plot:<id>` o `point:<id>`):
 * desplaza la gráfica (superficie, curva 3D, curva `y = f(x)`) o el punto en `(dx, dy, dz)`, en unidades de los
 * ejes X, Y y Z del plano. Con `revertOnEnd` vuelve a su sitio al terminar el clip; si no, se queda desplazado.
 */
export function shift3dSpecOf(clip: Pick<Clip, 'parameters'>): { key: string; dx: number; dy: number; dz: number; revert: boolean } | null {
  const sub = planeSubElementOf(clip);
  if (!sub || (sub.kind !== 'plot' && sub.kind !== 'point')) return null;
  const read = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? clampNumber(v, -SHIFT3D_LIMIT, SHIFT3D_LIMIT) : 0);
  const par = clip.parameters;
  return { key: `${sub.kind}:${sub.id}`, dx: read(par.dx), dy: read(par.dy), dz: read(par.dz), revert: par.revertOnEnd === true };
}

/** Desplazamiento acumulado de un sub-elemento (`plot:<id>` / `point:<id>`) en unidades matemáticas del plano. */
export interface PlaneShift { key: string; dx: number; dy: number; dz: number }

/**
 * Desplazamientos activos de los sub-elementos de un plano en el instante `t`: función pura de (clips `shift3d`, t).
 * Cada clip interpola con `smooth` de 0 a `(dx, dy, dz)`; los clips sucesivos sobre el mismo elemento se acumulan y,
 * con `revertOnEnd`, el clip deja de contar al terminar. Solo devuelve los elementos con desplazamiento no nulo.
 */
export function planeShiftsAt(clips: readonly Clip[], objectId: string, t: number): PlaneShift[] {
  const sums = new Map<string, PlaneShift>();
  for (const clip of clips) {
    if (clip.type !== 'shift3d' || clip.targetId !== objectId) continue;
    const spec = shift3dSpecOf(clip);
    const raw = (t - clip.start) / clip.duration;
    if (!spec || raw <= 0) continue;
    if (raw >= 1 && spec.revert) continue;
    const k = smoothProgress(raw);
    const acc = sums.get(spec.key) ?? { key: spec.key, dx: 0, dy: 0, dz: 0 };
    acc.dx += spec.dx * k; acc.dy += spec.dy * k; acc.dz += spec.dz * k;
    sums.set(spec.key, acc);
  }
  return [...sums.values()].filter((s) => Math.abs(s.dx) > 1e-9 || Math.abs(s.dy) > 1e-9 || Math.abs(s.dz) > 1e-9);
}

/** Parámetros del clip `sweepSlice` (`subElementId` = `rev-slice:<id>`): el disco va de `sliceFrom` a `sliceTo`. */
export function sweepSpecOf(clip: Pick<Clip, 'parameters'>): { id: string; from: number; to: number } | null {
  const sub = planeSubElementOf(clip);
  const { sliceFrom: from, sliceTo: to } = clip.parameters;
  if (sub?.kind !== 'rev-slice' || typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from + to)) return null;
  return { id: sub.id, from, to };
}

/**
 * Posición de cada disco barrido en el instante `t`: función pura de (clips `sweepSlice`, t). Antes de su primer clip
 * un disco no aparece en el mapa (manda el deslizador); después avanza con `smooth` y se queda en `sliceTo`.
 */
export function planeSlicesAt(clips: readonly Clip[], objectId: string, t: number): Map<string, number> {
  const out = new Map<string, number>();
  const list = clips.filter((c) => c.type === 'sweepSlice' && c.targetId === objectId).sort((a, b) => a.start - b.start);
  for (const clip of list) {
    const spec = sweepSpecOf(clip);
    const raw = (t - clip.start) / clip.duration;
    if (!spec || raw < 0) continue;
    out.set(spec.id, spec.from + (spec.to - spec.from) * smoothProgress(Math.min(1, raw)));
  }
  return out;
}

/** Nombre legible del sub-elemento de un plano (para la línea de tiempo): `f(x) = x^2`, `Punto (2, 2)` o `Guías (2, 2)`. */
export function planeSubLabel(plane: PlaneGeometry | undefined, sub: { kind: PlaneSubKind; id: string }): string {
  const round = (value: number) => String(Number(value.toFixed(2)));
  if (sub.kind === 'plot') {
    const plot = plane?.plots?.find((entry) => entry.id === sub.id);
    if (plot?.kind === 'z_of_xy') return `z = ${plot.expression.trim() || '…'}`;
    if (plot?.kind === 'parametric_3d') return `(${[plot.xExpr, plot.yExpr, plot.zExpr].map((e) => e?.trim() || '…').join(', ')})`;
    return plot ? `f(x) = ${plot.expression.trim() || '…'}` : 'f(x) (eliminada)';
  }
  if (sub.kind === 'rev' || sub.kind === 'rev-slice') {
    const solid = plane?.revolutions?.find((entry) => entry.id === sub.id);
    const name = sub.kind === 'rev' ? 'Sólido' : 'Sección';
    return solid ? `${name} r = ${solid.expression.trim() || '…'}` : `${name} (eliminado)`;
  }
  if (sub.kind === 'vf') {
    const field = plane?.vectorFields?.find((entry) => entry.id === sub.id);
    return field ? `${field.label?.trim() || 'Campo F'} = (${field.exprX.trim() || '…'}, ${field.exprY.trim() || '…'})` : 'Campo vectorial (eliminado)';
  }
  const point = plane?.points?.find((entry) => entry.id === sub.id);
  const name = sub.kind === 'guide' ? 'Guías' : 'Punto';
  const coords = point ? `${round(point.x)}, ${round(point.y)}${point.z ? `, ${round(point.z)}` : ''}` : '';
  return point ? `${name}${point.label ? ` ${point.label}` : ''} (${coords})` : `${name} (eliminado)`;
}

/** Colores clásicos 3Blue1Brown (cuadrícula principal, subcuadrícula, ejes). */
export const PLANE_STYLE_3B1B = {
  gridColor: '#58C4DD', gridOpacity: 0.45, subGridColor: '#29ABCA', subGridOpacity: 0.18, axisColor: '#FFFFFF',
} as const;

export const DEFAULT_PLANE: PlaneGeometry = {
  width: 720, height: 450,
  xMin: -5, xMax: 5, xStep: 1,
  yMin: -3, yMax: 3, yStep: 1,
  subdivisions: 2,
  showAxes: true, axisColor: '#FFFFFF', axisWidth: 2.2, arrowTips: 'positive',
  showAxisLabels: true, xLabel: 'x', yLabel: 'y',
  showGrid: true, gridColor: '#58C4DD', gridOpacity: 0.45, gridWidth: 1.1,
  showSubGrid: true, subGridColor: '#29ABCA', subGridOpacity: 0.18, subGridWidth: 0.6,
  showTicks: true, tickLength: 8,
  showNumbers: true, numberColor: '#E5E7EB', numberSize: 13, showOriginZero: false,
};

/** Celda de una tabla matemática (`MathTable`): texto plano o LaTeX. */
export interface TableCell {
  /** Texto de la celda (p. ej. `x`, `f(x)`, `\\frac{1}{2}`). */
  value: string;
  /** Si es `true` la celda se compone con MathJax; si no, es texto plano (`$…$` también activa LaTeX). */
  isLatex: boolean;
  textColor?: string;
  bgColor?: string;
  align?: 'left' | 'center' | 'right';
}

export type TableInnerLines = 'all' | 'horizontal' | 'minimal';

/** Datos de un objeto `table` (tabla matemática estilo Manim / 3Blue1Brown). */
export interface TableData {
  rows: number;
  cols: number;
  cells: TableCell[][];
  hasHeaderRow: boolean;
  hasHeaderCol: boolean;
  headerBgColor: string;
  headerTextColor: string;
  /** Color de texto de las celdas sin `textColor` propio. */
  textColor: string;
  stripedRows: boolean;
  gridColor: string;
  gridWidth: number;
  outerBorder: boolean;
  innerLines: TableInnerLines;
  cellPaddingX: number;
  cellPaddingY: number;
  fontSize: number;
  fontFamily: string;
  cornerRadius: number;
  /** Estiramiento de columnas / filas respecto de su tamaño natural (lo ajusta el escalado con los tiradores). */
  stretchX: number;
  stretchY: number;
}

export const TABLE_LIMITS = {
  rows: { min: 1, max: 15 }, cols: { min: 1, max: 12 },
  gridWidth: { min: 0, max: 12 }, padX: { min: 0, max: 200 }, padY: { min: 0, max: 200 },
  fontSize: { min: 6, max: 200 }, cornerRadius: { min: 0, max: 60 }, stretch: { min: 0.2, max: 20 },
} as const;

/** Propiedades propias de un glifo de fórmula (clave: índice del glifo). */
export interface GlyphStyle {
  color?: string;
  scale?: number;
  opacity?: number;
}

/** Selección de glifos con nombre, para animarla de forma independiente. */
export interface Term {
  id: string;
  name: string;
  glyphs: number[];
}

export type SolidType = 'box' | 'cylinder' | 'cone' | 'sphere' | 'pyramid';
export const SOLID_TYPES: readonly { id: SolidType; label: string }[] = [
  { id: 'box', label: 'Cubo / Paralelepípedo' }, { id: 'cylinder', label: 'Cilindro' }, { id: 'cone', label: 'Cono' },
  { id: 'sphere', label: 'Esfera' }, { id: 'pyramid', label: 'Pirámide' },
];
export const SOLID_BASE_SIDES = [3, 4, 5, 6] as const;

/**
 * Referencia a un punto del sólido (no son coordenadas: sobrevive a los cambios de dimensiones). `v3` = vértice,
 * `m0-1` = punto medio de una arista, `center` / `base` / `top` / `apex` y `rim0`…`rim3` / `top0`…`top3` (borde de las
 * bases o ecuador, cada 90°). Los puntos válidos de cada sólido los da `solidPointRefs` (`solids3d.ts`).
 */
export type SolidPointRef = string;

/** Ángulo espacial `A–V–B` de un sólido 3D. */
export interface SolidAngle3D {
  id: string;
  vertex: SolidPointRef;
  a: SolidPointRef;
  b: SolidPointRef;
  radius: number;
  color: string;
  width: number;
  /** `undefined` = automático (cuadradito si el ángulo mide 90° ± 0,5°). */
  rightAngle?: boolean;
  /** LaTeX (puede estar vacío). */
  label: string;
  /** Añade el valor real en grados a la etiqueta. */
  showValue: boolean;
  /** Separación en pantalla entre el arco y la etiqueta (px). */
  offset: number;
}

/** Etiqueta LaTeX anclada. `target`: `dim:<clave>`, `edge:<i>-<j>` o `point:<referencia>`. */
export interface SolidLabel {
  target: string;
  tex: string;
  offset: number;
}

/**
 * Sólido 3D (`solids3d.ts`): proyección ortográfica en SVG puro. Dimensiones en px del objeto y ángulos en grados:
 * `rotY` gira sobre el eje vertical del sólido, `rotX` lo inclina hacia la cámara y `rotZ` lo ladea en pantalla.
 * Cada tipo usa solo sus dimensiones (caja: `w`, `h`, `d`; esfera: `r`; el resto: `r`, `h`; pirámide además `sides`).
 */
export interface SolidGeometry {
  type: SolidType;
  w: number;
  d: number;
  h: number;
  r: number;
  sides: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeWidth: number;
  dashedHiddenEdges: boolean;
  angles: SolidAngle3D[];
  labels: SolidLabel[];
  /** Tamaño de letra de las etiquetas (px del objeto). */
  labelSize: number;
  /** Color de relleno propio por cara (`faceId` → hex); las que no figuran usan `fill`. */
  faceColors: Record<string, string>;
}
export const SOLID_DEFAULTS: SolidGeometry = {
  type: 'box', w: 220, d: 220, h: 220, r: 120, sides: 4, rotX: 22, rotY: -30, rotZ: 0,
  fill: '#58C4DD', fillOpacity: 0.28, stroke: '#FFFFFF', strokeWidth: 3, dashedHiddenEdges: true,
  angles: [], labels: [], labelSize: 28, faceColors: {},
};
export const SOLID_LIMITS = {
  size: { min: 10, max: 1600 }, angle: { min: -180, max: 180 }, strokeWidth: { min: 0, max: 20 }, spin: { min: -3600, max: 3600 },
  angleRadius: { min: 4, max: 800 }, angleWidth: { min: 0.5, max: 20 }, labelSize: { min: 8, max: 160 },
  labelOffset: { min: 0, max: 300 }, angles: 24, labels: 60, tex: 200,
} as const;

/** Parámetros del clip `rotate3d`: grados que se suman (`smooth`) a cada ángulo del sólido; se conservan al terminar. */
export function rotate3dSpecOf(params: ClipParams): { x: number; y: number; z: number } {
  const read = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(SOLID_LIMITS.spin.max, Math.max(SOLID_LIMITS.spin.min, v)) : 0);
  return { x: read(params.rotX), y: read(params.rotY), z: read(params.rotZ) };
}

export interface Obj2D {
  id: string;
  kind: 'svg' | 'formula';
  name: string;
  /** SVG saneado, con ids con prefijo, estilos con ámbito y `data-mm-id` en cada nodo. */
  markup: string;
  /** Tamaño natural (viewBox) en unidades de usuario. */
  bw: number;
  bh: number;
  /** Centro en coordenadas lógicas del escenario. */
  x: number;
  y: number;
  scale: number;
  rotation: number;
  tex?: string;
  vector?: VectorGeometry;
  /** Plano cartesiano nativo (`cartesianPlane`): su SVG se genera siempre a partir de esta geometría. */
  plane?: PlaneGeometry;
  /** Tabla matemática nativa (`MathTable`): su SVG se genera siempre a partir de estos datos. */
  tableData?: TableData;
  /** Sólido 3D nativo (`solids3d`): su SVG se genera siempre a partir de esta geometría. */
  solid?: SolidGeometry;
  /** Personaje Ink (`inkCharacter`): su SVG se genera siempre a partir de esta configuración. */
  ink?: InkConfig;
  /** SVG original o generado por MathJax, para reconstruir el objeto al abrir un archivo. */
  sourceSvg: string;
  /** Solo fórmulas: estilo por glifo (índice → propiedades). */
  glyphStyles?: Record<string, GlyphStyle>;
  /** Solo fórmulas: términos con nombre. */
  terms?: Term[];
}

/** El editor es 100% 2D: un objeto de escena es siempre un `Obj2D`. */
export type SceneObject = Obj2D;

export type GradientMode = 'solid' | 'linear' | 'radial';
/** Parada de color de un degradado; `offset` en % (0–100). */
export interface GradientStop { id: string; offset: number; color: string }
/** Relleno en degradado de un nodo (`solid` equivale a no tener degradado). `angle` en grados (solo lineal). */
export interface FillGradient { mode: GradientMode; angle: number; stops: GradientStop[] }

export interface NodeStyle {
  fill?: string;
  /** Tiene prioridad sobre `fill` cuando `mode` es `linear` o `radial`. */
  fillGradient?: FillGradient;
  stroke?: string;
  strokeWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  dashGap?: number;
  lineCap?: 'butt' | 'round';
  /** Unión de esquinas del trazo (estilo Illustrator): afilada (`miter`) o redondeada (`round`). */
  lineJoin?: 'miter' | 'round';
  /** Opacidad solo del relleno (0–1), independiente del trazo y de la opacidad global. */
  fillOpacity?: number;
  opacity?: number;
  vertices?: Vertex[];
  /** Solo nodos hijos; la escala de un objeto raíz vive en el propio objeto. */
  scale?: number;
  tx?: number;
  ty?: number;
}

export interface VoiceMeta {
  source: Blob;
  name: string;
  duration: number;
  start: number;
  volume: number;
}

export interface Project {
  format: StageFormat;
  background: StageBackground;
  /** Plantilla de fondo personalizada; si falta se usa el fondo clásico `background`. */
  sceneBackground?: SceneBackground;
  objects: SceneObject[];
  styles: Record<string, NodeStyle>;
  clips: Clip[];
  /**
   * Grupos guardados con etiqueta (conjuntos de selección con nombre), p. ej. «Triángulo» y «Pentágono»
   * superpuestos en el mismo sitio. Solo agrupan ids de objetos raíz: borrar una etiqueta no borra objetos.
   */
  savedGroups?: SavedGroup[];
  voice: VoiceMeta | null;
  /** Efectos de sonido sueltos (opcional: los proyectos antiguos no los tienen). */
  sfx?: SfxClip[];
  counters: { obj: number; clip: number };
}

/** Conjunto de selección con nombre. `id` tiene la forma `g<n>`. */
export interface SavedGroup {
  id: string;
  name: string;
  objectIds: string[];
}

/** Longitud máxima de la etiqueta de un grupo guardado. */
export const SAVED_GROUP_NAME_MAX = 60;

/**
 * Quita de los grupos guardados los objetos que ya no existen (sin duplicados) y descarta los grupos que se
 * quedan vacíos. Devuelve la misma lista si no cambia nada.
 */
export function pruneSavedGroups(groups: SavedGroup[] | undefined, exists: (id: string) => boolean): SavedGroup[] | undefined {
  if (!groups) return groups;
  let changed = false;
  const out: SavedGroup[] = [];
  for (const group of groups) {
    const objectIds = group.objectIds.filter((id, i) => exists(id) && group.objectIds.indexOf(id) === i);
    if (objectIds.length !== group.objectIds.length) changed = true;
    if (!objectIds.length) continue;
    out.push(objectIds.length === group.objectIds.length ? group : { ...group, objectIds });
  }
  return changed ? out : groups;
}

export function sceneDuration(p: Project): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, c.start + c.duration);
  if (p.voice) end = Math.max(end, p.voice.start + p.voice.duration);
  for (const s of p.sfx ?? []) end = Math.max(end, s.start + soundDuration(s.sound, s.duration));
  return Math.max(end, 0.5);
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Calidad de exportación de vídeo (fps y tasa de bits en `QUALITY` de `engine/recorder.ts`). */
export type RecordQuality = 'light' | 'standard' | 'hd' | 'max';

// ------------------------------------------------------------------ coordenadas centradas y clips «Mover»

/**
 * El proyecto sigue guardando `x`/`y` de cada objeto en px del escenario (origen arriba a la izquierda). Las
 * coordenadas matemáticas miden el centro de la caja del objeto respecto al centro del lienzo, con +Y hacia arriba.
 */
export function stageToCentered(format: StageFormat, point: Vertex): Vertex {
  const { w, h } = STAGE_SIZES[format];
  return { x: point.x - w / 2, y: h / 2 - point.y };
}
export function centeredToStage(format: StageFormat, point: Vertex): Vertex {
  const { w, h } = STAGE_SIZES[format];
  return { x: w / 2 + point.x, y: h / 2 - point.y };
}

export type MoveEasing = 'easeInOut' | 'linear' | 'easeOut';
export const MOVE_EASINGS: { id: MoveEasing; label: string; manim: string; ease: (p: number) => number }[] = [
  { id: 'easeInOut', label: 'easeInOut', manim: 'rate_functions.ease_in_out_cubic', ease: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2) },
  { id: 'linear', label: 'linear', manim: 'linear', ease: (p) => p },
  { id: 'easeOut', label: 'easeOut', manim: 'rate_functions.ease_out_cubic', ease: (p) => 1 - Math.pow(1 - p, 3) },
];
/** Desplazamiento en X con el que nace un clip «Mover», para que se vea al reproducir. */
export const MOVE_DEFAULT_OFFSET = 150;
export const MOVE_LIMIT = 100000;

/** Parámetros de un clip `move`: destino en coordenadas centradas y curva de suavizado. */
export function moveSpecOf(params: ClipParams): { x: number; y: number; easing: (typeof MOVE_EASINGS)[number] } {
  const read = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return { x: read(params.toX), y: read(params.toY), easing: MOVE_EASINGS.find((e) => e.id === params.easing) ?? MOVE_EASINGS[0] };
}

/** Clips «Mover» de un objeto en orden de inicio (a igual inicio, en orden de creación). */
export const moveClipsOf = (clips: readonly Clip[], objectId: string): Clip[] =>
  clips.filter((c) => c.type === 'move' && c.targetId === objectId).sort((a, b) => a.start - b.start);

/**
 * Centro del objeto en el instante `t` (px del escenario). Manda el último clip «Mover» ya iniciado: parte de donde
 * estaba el objeto en ese momento (así los clips encadenados, incluso solapados, no dan saltos) y va a su destino.
 */
export function positionAt(project: Pick<Project, 'format' | 'clips'>, object: Pick<Obj2D, 'id' | 'x' | 'y'>, t: number): Vertex {
  const moves = moveClipsOf(project.clips, object.id);
  if (!moves.length || t <= moves[0].start) return { x: object.x, y: object.y };
  const base = stageToCentered(project.format, object);
  const valueAt = (clip: Clip, from: Vertex, time: number): Vertex => {
    const to = moveSpecOf(clip.parameters);
    const e = to.easing.ease(Math.min(1, Math.max(0, (time - clip.start) / clip.duration)));
    return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
  };
  let clip = moves[0];
  let from = base;
  for (const next of moves.slice(1)) {
    if (next.start > t) break;
    from = valueAt(clip, from, next.start);
    clip = next;
  }
  return centeredToStage(project.format, valueAt(clip, from, t));
}

/** Clip «Mover» cuyo destino se edita al arrastrar en `t`: el último que ya empezó; `null` = la posición inicial. */
export function activeMoveClip(clips: readonly Clip[], objectId: string, t: number): Clip | null {
  return moveClipsOf(clips, objectId).filter((c) => c.start < t - 1e-9).pop() ?? null;
}

/** `edit` = punto que cambian el arrastre y los campos X/Y; `shown` = centro que se ve en `t` (px del escenario). */
export interface Placement { edit: Vertex; shown: Vertex }
export function placementOf(project: Pick<Project, 'format' | 'clips'>, object: Pick<Obj2D, 'id' | 'x' | 'y'>, t: number): Placement {
  const clip = activeMoveClip(project.clips, object.id, t);
  const to = clip && moveSpecOf(clip.parameters);
  return { edit: to ? centeredToStage(project.format, to) : { x: object.x, y: object.y }, shown: positionAt(project, object, t) };
}

/** Lleva el punto editable de cada objeto (px del escenario): su posición inicial o el destino del clip activo. */
export function setEditPoints(project: Project, points: Record<string, Vertex>, t: number): Project {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const targets = new Map<string, Vertex>();
  let changed = false;
  const objects = project.objects.map((object) => {
    const point = points[object.id];
    if (!point) return object;
    const clip = activeMoveClip(project.clips, object.id, t);
    if (clip) {
      targets.set(clip.id, stageToCentered(project.format, point));
      return object;
    }
    if (point.x === object.x && point.y === object.y) return object;
    changed = true;
    return { ...object, x: point.x, y: point.y };
  });
  const clips = project.clips.map((clip) => {
    const to = targets.get(clip.id);
    if (!to || (round(to.x) === clip.parameters.toX && round(to.y) === clip.parameters.toY)) return clip;
    changed = true;
    return { ...clip, parameters: { ...clip.parameters, toX: round(to.x), toY: round(to.y) } };
  });
  return changed ? { ...project, objects, clips } : project;
}

// ------------------------------------------------------------------ personaje Ink (gota de tinta)

export const INK_EMOTIONS = [
  { id: 'calm', label: 'Calma' }, { id: 'curiosity', label: 'Curiosidad' }, { id: 'joy', label: 'Alegría (salto)' },
  { id: 'surprise', label: 'Sorpresa' }, { id: 'confusion', label: 'Confusión' }, { id: 'fear', label: 'Miedo' },
  { id: 'anger', label: 'Enojo' }, { id: 'sadness', label: 'Tristeza' },
] as const;
export type InkEmotion = (typeof INK_EMOTIONS)[number]['id'];
export type InkGesture = InkEmotion | 'peek';
export const inkGestureLabel = (id: InkGesture) => (id === 'peek' ? 'Asomarse (Peek)' : INK_EMOTIONS.find((e) => e.id === id)!.label);

export const INK_PEEK_SIDES = [
  { id: 'left', label: 'Borde izquierdo' }, { id: 'right', label: 'Borde derecho' },
  { id: 'bottom', label: 'Borde inferior' }, { id: 'object', label: 'Detrás de un objeto' },
] as const;
export type InkPeekSide = (typeof INK_PEEK_SIDES)[number]['id'];
export const INK_PEEK_EDGES = [{ id: 'top', label: 'Por arriba' }, { id: 'left', label: 'Por la izquierda' }, { id: 'right', label: 'Por la derecha' }] as const;
export type InkPeekEdge = (typeof INK_PEEK_EDGES)[number]['id'];
export interface InkPeek {
  side: InkPeekSide | 'none';
  /** Solo `object`: objeto que lo oculta y borde por el que se asoma. */
  objectId?: string;
  edge: InkPeekEdge;
  /** Fracción visible del cuerpo (0.2–0.9). */
  amount: number;
}

export interface InkConfig {
  emotion: InkEmotion;
  /** Estiramiento vertical fijo; el ancho se escala 1/s, así el área 2D no cambia. */
  stretch: number;
  flipX: boolean;
  lookMode: 'point' | 'angle';
  /** Grados antihorarios desde +X (modo `angle`). */
  lookAngle: number;
  /** Punto observado en coordenadas centradas (modo `point`). */
  lookX: number;
  lookY: number;
  fillMode: 'gradient' | 'solid';
  gradientType: 'radial' | 'linear';
  gradientAngle: number;
  fillColorStart: string;
  fillColorEnd: string;
  strokeColor: string;
  strokeWidth: number;
  /** Intensidad de la inercia en los traslados (0 = rígido). */
  inertia: number;
  peek: InkPeek;
}

export const INK_PRESETS = [
  { id: 'classic', label: 'Tinta Clásica', fillColorStart: '#4a5578', fillColorEnd: '#0b0e1a', strokeColor: '#8b98c4' },
  { id: 'cyan', label: 'Cian 3B1B', fillColorStart: '#9ce7f7', fillColorEnd: '#1c758a', strokeColor: '#c7f2fb' },
  { id: 'indigo', label: 'Índigo Física', fillColorStart: '#8f8cff', fillColorEnd: '#26206b', strokeColor: '#bab8ff' },
  { id: 'emerald', label: 'Esmeralda', fillColorStart: '#7ee7b0', fillColorEnd: '#0f5c43', strokeColor: '#b4f3d2' },
] as const;

export const INK_LIMITS = { stretch: { min: 0.5, max: 2 }, strokeWidth: { min: 0, max: 12 }, inertia: { min: 0, max: 2 }, amount: { min: 0.2, max: 0.9 } } as const;

export const DEFAULT_INK: InkConfig = {
  emotion: 'calm', stretch: 1, flipX: false, lookMode: 'point', lookAngle: 0, lookX: 0, lookY: 0,
  fillMode: 'gradient', gradientType: 'radial', gradientAngle: 90,
  fillColorStart: INK_PRESETS[0].fillColorStart, fillColorEnd: INK_PRESETS[0].fillColorEnd,
  strokeColor: INK_PRESETS[0].strokeColor, strokeWidth: 1.5, inertia: 1,
  peek: { side: 'none', edge: 'top', amount: 0.72 },
};

const inkNumber = (v: unknown, d: number, min: number, max: number) =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const inkColor = (v: unknown, d: string) => (typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly { id: T }[], d: T): T => list.find((e) => e.id === v)?.id ?? d;

/** Completa y recorta una configuración parcial (archivos guardados o ediciones del inspector). */
export function normalizeInk(raw: Partial<InkConfig> | undefined): InkConfig {
  const r = raw ?? {};
  const d = DEFAULT_INK;
  const peek: Partial<InkPeek> = r.peek ?? {};
  return {
    emotion: oneOf<InkEmotion>(r.emotion, INK_EMOTIONS, d.emotion),
    stretch: inkNumber(r.stretch, d.stretch, INK_LIMITS.stretch.min, INK_LIMITS.stretch.max),
    flipX: r.flipX === true,
    lookMode: r.lookMode === 'angle' ? 'angle' : 'point',
    lookAngle: inkNumber(r.lookAngle, d.lookAngle, -360, 360),
    lookX: inkNumber(r.lookX, d.lookX, -MOVE_LIMIT, MOVE_LIMIT),
    lookY: inkNumber(r.lookY, d.lookY, -MOVE_LIMIT, MOVE_LIMIT),
    fillMode: r.fillMode === 'solid' ? 'solid' : 'gradient',
    gradientType: r.gradientType === 'linear' ? 'linear' : 'radial',
    gradientAngle: inkNumber(r.gradientAngle, d.gradientAngle, 0, 360),
    fillColorStart: inkColor(r.fillColorStart, d.fillColorStart),
    fillColorEnd: inkColor(r.fillColorEnd, d.fillColorEnd),
    strokeColor: inkColor(r.strokeColor, d.strokeColor),
    strokeWidth: inkNumber(r.strokeWidth, d.strokeWidth, INK_LIMITS.strokeWidth.min, INK_LIMITS.strokeWidth.max),
    inertia: inkNumber(r.inertia, d.inertia, INK_LIMITS.inertia.min, INK_LIMITS.inertia.max),
    peek: {
      side: peek.side === 'none' ? 'none' : oneOf<InkPeekSide | 'none'>(peek.side, INK_PEEK_SIDES, 'none'),
      ...(typeof peek.objectId === 'string' && peek.objectId ? { objectId: peek.objectId } : {}),
      edge: oneOf<InkPeekEdge>(peek.edge, INK_PEEK_EDGES, 'top'),
      amount: inkNumber(peek.amount, d.peek.amount, INK_LIMITS.amount.min, INK_LIMITS.amount.max),
    },
  };
}

/** Parámetros de un clip `inkGesture`. */
export function inkGestureOf(params: ClipParams): { gesture: InkGesture; peek: InkPeek } {
  const gesture: InkGesture = params.gesture === 'peek' ? 'peek' : oneOf<InkEmotion>(params.gesture, INK_EMOTIONS, 'joy');
  const peek = normalizeInk({
    peek: { side: params.peekSide, objectId: params.peekObject, edge: params.peekEdge, amount: params.peekAmount } as InkPeek,
  }).peek;
  return { gesture, peek: peek.side === 'none' ? { ...peek, side: 'left' } : peek };
}
