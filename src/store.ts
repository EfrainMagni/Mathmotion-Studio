import { History } from './engine/history';
import { prepareSvg } from './engine/svgImport';
import { INK_HEIGHT, INK_WIDTH, inkSvg } from './engine/inkCharacter';
import { VECTOR_LABEL, nodesBounds, scaleVector, toggleNodeType, translateNodes, vectorSvg } from './engine/vector';
import { ensureShapeLatex, hasMarks, shapeSvg } from './engine/angles2d';
import { normalizePlane, planeSvg } from './engine/cartesianPlane';
import { ensureSolidLatex, newSolid, normalizeSolid, solidBoxSize, solidFaces, solidSvg } from './engine/solids3d';
import { booleanOp, bridgeHoles, isBooleanCompatible, objectRings, simplifyRing, SIMPLIFY_TOLERANCE } from './engine/booleanOps';
import { ensureTableLatex, fillTableFormula, fillTableSeries, keepTableSize, normalizeTable, sampleTable, tableSvg } from './engine/mathTable';
import { useSyncExternalStore } from 'react';
import { ARC_LIMITS, migrateArcVector,
  inkGestureLabel,
  normalizeInk,
  type InkConfig,
  type InkGesture,
  SOLID_TYPES,
  STAGE_SIZES,
  MOVE_DEFAULT_OFFSET,
  MOVE_LIMIT,
  centeredToStage,
  placementOf,
  positionAt,
  setEditPoints,
  stageToCentered,
  type Placement,
  type SolidGeometry,
  type ShapeMarks,
  type SolidType,
  SAVED_GROUP_NAME_MAX,
  DEFAULT_FOCUS,
  focusParams,
  focusSpecOf,
  groupTransformParams,
  mergeFocusTargets,
  pruneFocusClips,
  pruneGroupClips,
  pruneSavedGroups,
  type SavedGroup,
  type BooleanOp,
  BOOLEAN_OP_LABEL,
  type Clip,
  type ClipParams,
  type ClipType,
  planeSubElementOf,
  type FocusParams,
  type FocusTarget,
  type GlyphStyle,
  type NodeStyle,
  type Obj2D,
  type PathNode,
  type PlaneGeometry,
  type Project,
  type SoundId,
  type SceneObject,
  type StageBackground,
  type SceneBackground,
  type SceneBackgroundType,
  type TableData,
  TABLE_HIGHLIGHT_DEFAULTS,
  GRID_BG_COLOR,
  normalizeSceneBackground,
  resolveSceneBackground,
  type StageFormat,
  type Box,
  type VoiceMeta,
  type VectorGeometry,
  type VectorTool,
  type Vertex,
} from './types';

/** Modos de alineación estilo Illustrator (bordes y centros de la caja envolvente). */
export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export type RecordingPhase = 'idle' | 'picker' | 'preparing' | 'recording' | 'finishing';

export interface RecordingState {
  phase: RecordingPhase;
  message: string | null;
  captureSize: { w: number; h: number } | null;
  lastFile: { url: string; name: string; size: number; mime: string } | null;
}

export type SolidFaceRef = { objectId: string; faceId: string };

export interface UIState {
  selection: string | null;
  /**
   * Selección múltiple (marquesina o Mayús+clic): ids de objetos raíz. Vacía en selección simple; cuando tiene
   * elementos, `selection` es el objeto principal (el último añadido) y el inspector lo muestra.
   */
  multiSelection: string[];
  selectedClip: string | null;
  /** Cara de un sólido 3D elegida o bajo el cursor (solo interfaz: ni se guarda ni entra en el historial). */
  solidFace: SolidFaceRef | null;
  solidFaceHover: SolidFaceRef | null;
  time: number;
  playing: boolean;
  speed: 0.5 | 1 | 1.5;
  vectorTool: VectorTool | null;
  pointerTool: 'select' | 'direct' | 'hand';
  polygonSides: number;
  polygonRadius: number;
  polygonRequest: Vertex | 'options' | null;
  vectorText: string;
  showGuides: boolean;
  recordQuality: 'light' | 'standard' | 'hd' | 'max';
  recording: RecordingState;
  notice: { kind: 'error' | 'info'; text: string } | null;
  /** Se incrementa cuando cambia el árbol de nodos SVG montado. */
  treeVersion: number;
  /** Fórmula en «Modo Edición de Términos» (sus glifos son seleccionables). */
  termEdit: string | null;
  /** Índices de los glifos seleccionados dentro de `termEdit`. */
  glyphSel: number[];
  /** Nodo activo del trazado Bézier seleccionado (Selección Directa), o `null`. */
  pathNode: number | null;
  /**
   * Grupo origen fijado para una «Transformación de Grupo» (paso 1), a la espera de que el usuario seleccione el
   * grupo destino (paso 2). Estado temporal de la interfaz: no forma parte del proyecto ni del historial.
   */
  pendingTransformSourceIds: string[] | null;
  /**
   * Objetivos acumulados para un clip Enfoque / Spotlight (glifos de distintas ecuaciones y/u objetos completos),
   * a la espera de «Crear Animación Focus». Estado temporal de la interfaz: no forma parte del proyecto ni del historial.
   */
  focusSelection: FocusTarget[];
}

export interface State {
  project: Project;
  ui: UIState;
}

export function defaultProject(): Project {
  return {
    format: '16:9',
    background: 'board',
    objects: [],
    styles: {},
    clips: [],
    voice: null,
    counters: { obj: 0, clip: 0 },
  };
}

function defaultUI(): UIState {
  return {
    selection: null,
    multiSelection: [],
    selectedClip: null,
    solidFace: null,
    solidFaceHover: null,
    time: 0,
    playing: false,
    speed: 1,
    vectorTool: null,
    pointerTool: 'select',
    polygonSides: 5,
    polygonRadius: 160,
    polygonRequest: null,
    vectorText: 'Texto',
    showGuides: true,
    recordQuality: 'hd',
    recording: { phase: 'idle', message: null, captureSize: null, lastFile: null },
    notice: null,
    treeVersion: 0,
    termEdit: null,
    glyphSel: [],
    pathNode: null,
    pendingTransformSourceIds: null,
    focusSelection: [],
  };
}

let state: State = { project: defaultProject(), ui: defaultUI() };
const listeners = new Set<() => void>();

let projectGeneration = 0;
let objectSerial = 0;
let history = new History<Project>();

/** Una selección múltiple de menos de dos objetos equivale a una selección simple. */
const NO_MULTI: string[] = [];
function keepMulti(ids: string[]): string[] {
  return ids.length > 1 ? ids : NO_MULTI;
}

/** Conserva solo los ids del grupo origen pendiente que siguen existiendo (o `null` si no queda ninguno). */
function keepPending(ids: string[] | null, exists: (id: string) => boolean): string[] | null {
  if (!ids) return null;
  const kept = ids.filter(exists);
  return kept.length ? kept : null;
}

/** Conserva solo los objetivos de enfoque cuyos objetos siguen existiendo (misma lista si no cambia nada). */
function keepFocus(list: FocusTarget[], exists: (id: string) => boolean): FocusTarget[] {
  const kept = list.filter((entry) => exists(entry.objectId));
  return kept.length === list.length ? list : kept;
}

/** Ids de los objetos raíz seleccionados (uno o varios). */
export function selectedObjectIds(ui: Pick<UIState, 'selection' | 'multiSelection'>): string[] {
  if (ui.multiSelection.length) return ui.multiSelection;
  const root = ui.selection?.split('.')[0];
  return root ? [root] : [];
}

/**
 * Redibuja las figuras con ángulos o etiquetas que hayan cambiado (vértices, tamaño o giro): sus marcas se calculan a
 * partir de la geometría. Un solo punto cubre todas las vías de edición.
 */
function syncShapeMarks(previous: Project, next: Project): Project {
  if (previous.objects === next.objects) return next;
  const unchanged = new Set(previous.objects);
  let changed = false;
  const objects = next.objects.map((object) => {
    if (unchanged.has(object) || !object.vector?.marks) return object;
    const sourceSvg = shapeSvg(object.vector, object.bw, object.bh, object.rotation);
    if (sourceSvg === object.sourceSvg) return object;
    changed = true;
    return { ...object, sourceSvg, markup: prepareSvg(sourceSvg, object.id).markup };
  });
  return changed ? { ...next, objects } : next;
}

function restoreHistory(direction: 'undo' | 'redo') {
  const project = history[direction](state.project);
  if (!project) return;
  const { selection, selectedClip, termEdit } = state.ui;
  const editing = project.objects.some((object) => object.id === termEdit);
  state = {
    project,
    ui: {
      ...state.ui,
      selection: project.objects.some((object) => object.id === selection?.split('.')[0]) ? selection : null,
      multiSelection: keepMulti(state.ui.multiSelection.filter((id) => project.objects.some((object) => object.id === id))),
      selectedClip: project.clips.some((clip) => clip.id === selectedClip) ? selectedClip : null,
      termEdit: editing ? termEdit : null,
      glyphSel: editing ? state.ui.glyphSel : [],
      pendingTransformSourceIds: keepPending(state.ui.pendingTransformSourceIds, (id) => project.objects.some((object) => object.id === id)),
      focusSelection: keepFocus(state.ui.focusSelection, (id) => project.objects.some((object) => object.id === id)),
    },
  };
  listeners.forEach((listener) => listener());
}

/** Arcos del autoguardado anteriores a `arcMode`: misma conversión que al abrir un `.mathmotion`. */
function completeArcs(p: Project): Project {
  const stale = (o: Obj2D) => !!o.vector?.arc && o.vector.arc.sweepAngle === undefined;
  if (!p.objects.some(stale)) return p;
  return { ...p, objects: p.objects.map((o) => (stale(o) ? { ...o, vector: migrateArcVector(o.vector!) } : o)) };
}

/**
 * El autoguardado (IndexedDB) devuelve los objetos tal como se guardaron, sin pasar por `parseProject`: un sólido
 * anterior a los ángulos y etiquetas no tiene esos campos y hay que completarlos antes de que nadie los lea.
 */
function completeSolids(p: Project): Project {
  const stale = (o: Obj2D) => !!o.solid && !(o.solid.angles && o.solid.labels && o.solid.labelSize);
  if (!p.objects.some(stale)) return p;
  return { ...p, objects: p.objects.map((o) => (stale(o) ? { ...o, solid: normalizeSolid(o.solid) } : o)) };
}

export const store = {
  projectGeneration: () => projectGeneration,
  getState: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  undo: () => restoreHistory('undo'),
  redo: () => restoreHistory('redo'),
  setProject(fn: (p: Project) => Project, group?: symbol) {
    const next = fn(state.project);
    if (next === state.project) return;
    history.record(state.project, group);
    state = { ...state, project: syncShapeMarks(state.project, next) };
    listeners.forEach((l) => l());
  },
  /** Regenera el dibujo de los sólidos y figuras anotadas indicados sin tocar el historial (solo si cambia). */
  redrawSolids(filter: (object: Obj2D) => boolean) {
    let changed = false;
    const objects = state.project.objects.map((object) => {
      if (!(object.solid || object.vector?.marks) || !filter(object)) return object;
      const sourceSvg = object.solid ? solidSvg(object.solid) : shapeSvg(object.vector!, object.bw, object.bh, object.rotation);
      if (sourceSvg === object.sourceSvg) return object;
      changed = true;
      return { ...object, sourceSvg, markup: prepareSvg(sourceSvg, object.id).markup };
    });
    if (!changed) return;
    state = { ...state, project: { ...state.project, objects } };
    listeners.forEach((l) => l());
  },
  setUi(patch: Partial<UIState>) {
    // Cambiar la selección principal a algo ajeno al grupo deshace la selección múltiple.
    const multi = state.ui.multiSelection;
    if ('selection' in patch && !('multiSelection' in patch) && multi.length && !multi.includes(patch.selection?.split('.')[0] ?? '')) {
      patch = { ...patch, multiSelection: NO_MULTI };
    }
    let changed = false;
    for (const k of Object.keys(patch) as (keyof UIState)[]) {
      if (state.ui[k] !== patch[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    state = { ...state, ui: { ...state.ui, ...patch } };
    listeners.forEach((l) => l());
  },
  /** Sustituye el proyecto y limpia la selección y los controles de reproducción. */
  replaceProject(input: Project) {
    const p = completeArcs(completeSolids(input));
    projectGeneration++;
    history = new History<Project>();
    objectSerial = p.counters.obj;
    state = {
      ...state,
      project: p,
      ui: {
        ...state.ui, selection: null, multiSelection: NO_MULTI, selectedClip: null, time: 0,
        playing: false, vectorTool: null, pointerTool: 'select', polygonRequest: null, notice: null,
        termEdit: null, glyphSel: [], pathNode: null, pendingTransformSourceIds: null, focusSelection: [],
      },
    };
    listeners.forEach((l) => l());
  },
};

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(state),
    () => selector(state),
  );
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function stripNodeKeys<T>(rec: Record<string, T>, objId: string): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k !== objId && !k.startsWith(objId + '.')) out[k] = v;
  }
  return out;
}

export function defaultClipParams(type: ClipType): ClipParams {
  switch (type) {
    case 'move':
      return { toX: MOVE_DEFAULT_OFFSET, toY: 0, easing: 'easeInOut' };
    case 'inkGesture':
      return { gesture: 'joy' };
    case 'radar':
      return { color: '#38bdf8' };
    case 'glow':
      return { color: '#fde047' };
    case 'appear':
      return { direction: 'up', distance: 120 };
    case 'rotate':
      return { mode: 'angle', angle: 360, speed: 90, axis: 'y' };
    case 'indicate':
      return { scale: 1.3, color: '#ffff00' };
    case 'circumscribe':
      return { color: '#ffff00' };
    case 'focus':
      return { color: '#888888', opacity: 0.2 };
    case 'colorChange':
      return { fillEnabled: true, targetFillColor: '#ffff00', strokeEnabled: true, targetStrokeColor: '#ffff00' };
    case 'groupTransform':
      return { keepSource: false };
    case 'disappear':
      return { mode: 'fade' };
    case 'highlightTable':
      return {
        tableHighlightScope: 'cell', tableRow: 0, tableCol: 0, highlightColor: TABLE_HIGHLIGHT_DEFAULTS.color,
        highlightFillOpacity: TABLE_HIGHLIGHT_DEFAULTS.fillOpacity, highlightStrokeWidth: TABLE_HIGHLIGHT_DEFAULTS.strokeWidth, revertOnEnd: true,
      };
    case 'revealTableStep':
      return { revealAxis: 'row', revealIndex: 0, revealWithLine: true };
    case 'rotate3d':
      return { rotX: 0, rotY: 360, rotZ: 0 };
    default:
      return {};
  }
}

/**
 * Animaciones estándar de objeto que pueden aplicarse de una vez a un Grupo Guardado o a una selección múltiple.
 * Cada una se traduce al mismo clip que crea el panel «Animaciones del Objeto», así que el motor (runtime,
 * grabación y exportación a Manim) las reproduce sin cambios.
 */
export type GroupAnimKind = 'write' | 'fadeIn' | 'pop' | 'indicate' | 'colorChange' | 'disappear';

const GROUP_ANIM_CLIP: Record<GroupAnimKind, { type: ClipType; parameters: ClipParams }> = {
  write: { type: 'draw', parameters: {} },
  // FadeIn sin deslizamiento salvo que el panel indique una dirección (el `appear` por defecto sube 120 px).
  fadeIn: { type: 'appear', parameters: { direction: 'none' } },
  pop: { type: 'appear', parameters: { mode: 'pop' } },
  indicate: { type: 'indicate', parameters: {} },
  colorChange: { type: 'colorChange', parameters: {} },
  // `mode: 'shrink'` en los parámetros convierte la salida en Contraer (ShrinkToCenter).
  disappear: { type: 'disappear', parameters: { mode: 'fade' } },
};

/** Retardo máximo (s) entre elementos consecutivos de una cascada (LaggedStart). */
export const GROUP_STAGGER_MAX = 2;

/** Fracción máxima del lienzo que ocupa una fórmula recién insertada. */
const FORMULA_MAX_W = 0.75;
const FORMULA_MAX_H = 0.35;

/** Tamaño mínimo (px del escenario) al que el escalado puede reducir un objeto en cada eje. */
export const MIN_SCALED_SIZE = 2;

/**
 * ¿Admite escalado no uniforme sobre la geometría? Vectores, planos cartesianos y tablas sin rotación: sus ejes locales
 * coinciden con los del escenario. El resto (fórmulas, SVG importado) no tiene escala independiente por eje.
 */
export function isScalable(object: Obj2D): boolean {
  return (!!object.vector || !!object.plane || !!object.tableData) && Math.abs(object.rotation % 360) < 1e-9;
}

/**
 * Objeto `base` (tal como estaba al empezar) escalado `fx`×`fy` respecto de `anchor` (px del escenario). Vectores:
 * se escalan sus puntos y `bw`/`bh`; planos: `width`/`height`. `scale` y el grosor del trazo no cambian.
 */
function scaledObject(base: Obj2D, anchor: { x: number; y: number }, fx: number, fy: number): Obj2D | null {
  if (!isScalable(base)) return null;
  // Eje sin extensión (p. ej. línea horizontal) no cambia; ningún eje baja de MIN_SCALED_SIZE ni crece por el mínimo.
  const axis = (size: number, f: number) => (size * base.scale < 1e-6 ? 1 : Math.max(f, Math.min(1, MIN_SCALED_SIZE / (size * base.scale))));
  const ex = axis(base.bw, fx);
  const ey = axis(base.bh, fy);
  if (base.plane) {
    const plane = normalizePlane({ ...base.plane, width: base.plane.width * ex, height: base.plane.height * ey });
    const sourceSvg = planeSvg(plane);
    // `normalizePlane` puede limitar el tamaño: el centro se calcula con el factor realmente aplicado.
    const ax = plane.width / base.plane.width;
    const ay = plane.height / base.plane.height;
    return {
      ...base, x: anchor.x + (base.x - anchor.x) * ax, y: anchor.y + (base.y - anchor.y) * ay,
      plane, sourceSvg, bw: plane.width, bh: plane.height, markup: prepareSvg(sourceSvg, base.id).markup,
    };
  }
  if (base.tableData) {
    // Tabla: las columnas y filas se estiran (`stretchX/Y`); el tamaño de letra y el grosor de las líneas no cambian.
    const tableData = normalizeTable({ ...base.tableData, stretchX: base.tableData.stretchX * ex, stretchY: base.tableData.stretchY * ey });
    const built = tableSvg(tableData);
    const ax = built.width / base.bw;
    const ay = built.height / base.bh;
    return {
      ...base, x: anchor.x + (base.x - anchor.x) * ax, y: anchor.y + (base.y - anchor.y) * ay,
      tableData, sourceSvg: built.svg, bw: built.width, bh: built.height, markup: prepareSvg(built.svg, base.id).markup,
    };
  }
  if (!base.vector) return null;
  const vector = scaleVector(base.vector, ex, ey);
  const bw = base.bw * ex;
  const bh = base.bh * ey;
  const sourceSvg = vectorSvg(vector, bw, bh);
  return {
    ...base, x: anchor.x + (base.x - anchor.x) * ex, y: anchor.y + (base.y - anchor.y) * ey,
    bw, bh, vector, sourceSvg, markup: prepareSvg(sourceSvg, base.id).markup,
  };
}

/** Objetos seleccionados que admite el Buscatrazos, en orden de apilamiento (el primero es el del fondo). */
export function booleanOperands(project: Project, ids: string[]): Obj2D[] {
  const set = new Set(ids);
  return project.objects.filter((object) => set.has(object.id) && isBooleanCompatible(object));
}

/** Límite de nodos de un trazado al guardar el proyecto (`projectFiles`). */
const PATH_NODES_MAX = 4000;
const BOOLEAN_PIECE_NAME: Record<BooleanOp, string> = {
  union: 'Unión', intersect: 'Intersección', subtract: 'Resta', exclude: 'Exclusión', divide: 'Pieza',
};

/**
 * Objeto `pen` cerrado (nodos de ángulo, editables con Selección Directa) a partir de un anillo en coordenadas
 * del lienzo: sin rotación, escala 1 y caja ajustada al anillo.
 */
function ringObject(id: string, name: string, ring: Vertex[]): Obj2D {
  let points = ring;
  for (let tolerance = SIMPLIFY_TOLERANCE * 2; points.length > PATH_NODES_MAX && tolerance < 64; tolerance *= 2) points = simplifyRing(ring, tolerance);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const bw = Math.max(1, Math.max(...xs) - minX);
  const bh = Math.max(1, Math.max(...ys) - minY);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const nodes: PathNode[] = points.map((p) => ({ x: r3(p.x - minX), y: r3(p.y - minY), type: 'corner' }));
  const vector: VectorGeometry = { tool: 'pen', nodes, closed: true };
  const sourceSvg = vectorSvg(vector, bw, bh);
  return { id, kind: 'svg', name, markup: prepareSvg(sourceSvg, id).markup, sourceSvg, bw, bh, x: minX + bw / 2, y: minY + bh / 2, scale: 1, rotation: 0, vector };
}

/** Estilos de `source` copiados a `target` (sin transformaciones ni vértices propios de los nodos de origen). */
function inheritStyles(styles: Record<string, NodeStyle>, source: Obj2D, target: string): Record<string, NodeStyle> {
  const out: Record<string, NodeStyle> = {};
  for (const [key, style] of Object.entries(styles)) {
    if (key !== source.id && !key.startsWith(source.id + '.')) continue;
    const { vertices: _v, tx: _x, ty: _y, scale: _s, ...rest } = style;
    // La pieza nace con escala 1: el contorno conserva el grosor visible que tenía la figura escalada.
    if (rest.strokeWidth !== undefined && source.scale !== 1) rest.strokeWidth = Math.round(rest.strokeWidth * source.scale * 100) / 100;
    if (Object.keys(rest).length) out[target + key.slice(source.id.length)] = rest;
  }
  return out;
}

export const actions = {
  reserveObjectId(): string {
    objectSerial = Math.max(objectSerial, state.project.counters.obj) + 1;
    return `o${objectSerial}`;
  },

  setFormat(format: StageFormat) {
    store.setProject((p) => {
      if (p.format === format) return p;
      const a = STAGE_SIZES[p.format];
      const b = STAGE_SIZES[format];
      const dx = (b.w - a.w) / 2;
      const dy = (b.h - a.h) / 2;
      // Conserva la posición relativa al centro del lienzo (cambio reversible).
      const objects = p.objects.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy }));
      return { ...p, format, objects };
    });
  },

  setBackground(background: StageBackground) {
    // El selector clásico sustituye a cualquier plantilla personalizada.
    store.setProject((p) => (p.background === background && !p.sceneBackground ? p : { ...p, background, sceneBackground: undefined }));
  },

  /** Cambia la plantilla de fondo (sólido, cuadrícula con nodos o isométrica con nodos). */
  setSceneBackgroundType(type: SceneBackgroundType) {
    store.setProject((p) => {
      const current = resolveSceneBackground(p);
      if (p.sceneBackground && current.type === type) return p;
      // Al pasar de sólido a retícula se propone el azul noche por defecto; en sólido se conserva el color actual.
      const bgColor = type !== 'solid' && current.type === 'solid' ? GRID_BG_COLOR : current.bgColor;
      return { ...p, sceneBackground: { ...current, type, bgColor } };
    });
  },

  /** Ajusta parámetros de la plantilla de fondo (con `group` se agrupa un arrastre en una sola entrada de historial). */
  setSceneBackground(patch: Partial<Omit<SceneBackground, 'type'>>, group?: symbol) {
    store.setProject((p) => {
      const current = resolveSceneBackground(p);
      const next = normalizeSceneBackground({ ...current, ...patch });
      const same = p.sceneBackground && (Object.keys(next) as (keyof SceneBackground)[]).every((k) => next[k] === current[k]);
      return same ? p : { ...p, sceneBackground: next };
    }, group);
  },

  addObject2D(o: Omit<Obj2D, 'x' | 'y' | 'scale' | 'rotation'> & { fit: number; position?: { x: number; y: number } }) {
    store.setProject((p) => {
      const { w, h } = STAGE_SIZES[p.format];
      const { fit, position, ...rest } = o;
      // Las fórmulas LaTeX nacen ajustadas: nunca más del 75 % del ancho ni del 35 % del alto del formato actual.
      const scale = rest.kind === 'formula' && rest.bw > 0 && rest.bh > 0
        ? Math.min(w * FORMULA_MAX_W / rest.bw, h * FORMULA_MAX_H / rest.bh)
        : fit;
      const obj: Obj2D = { ...rest, x: position?.x ?? w / 2, y: position?.y ?? h / 2, scale, rotation: 0 };
      return { ...p, objects: [...p.objects, obj], counters: { ...p.counters, obj: Math.max(p.counters.obj, Number(o.id.slice(1))) } };
    });
    actions.select(o.id);
  },

  removeObject(id: string) {
    store.setProject((p) => ({
      ...p,
      objects: p.objects.filter((o) => o.id !== id),
      styles: stripNodeKeys(p.styles, id),
      clips: pruneFocusClips(pruneGroupClips(p.clips, new Set([id])), new Set([id]))
        .filter((c) => c.targetId !== id && !c.targetId.startsWith(id + '.') && c.parameters.to !== id),
      savedGroups: pruneSavedGroups(p.savedGroups, (entry) => entry !== id),
    }));
    const ui = store.getState().ui;
    const affected = (s: string | null) => s !== null && (s === id || s.startsWith(id + '.'));
    const clipStill = store.getState().project.clips.some((c) => c.id === ui.selectedClip);
    store.setUi({
      selection: affected(ui.selection) ? null : ui.selection,
      multiSelection: keepMulti(ui.multiSelection.filter((entry) => entry !== id)),
      selectedClip: clipStill ? ui.selectedClip : null,
      pendingTransformSourceIds: keepPending(ui.pendingTransformSourceIds, (entry) => entry !== id),
      focusSelection: keepFocus(ui.focusSelection, (entry) => entry !== id),
      ...(ui.termEdit === id ? { termEdit: null, glyphSel: [] } : {}),
    });
  },

  /** Inserta a Ink centrado en el lienzo, `(0, 0)`, y lo deja seleccionado. */
  addInk() {
    const id = actions.reserveObjectId();
    const ink = normalizeInk(undefined);
    const markup = inkSvg(id, ink);
    const n = state.project.objects.filter((o) => o.ink).length + 1;
    actions.addObject2D({
      id, kind: 'svg', name: n === 1 ? 'Ink' : `Ink ${n}`, ink, bw: INK_WIDTH, bh: INK_HEIGHT, fit: 1,
      // Sin `prepareSvg`: el SVG lo genera la propia app y sus ids (`ink-grad-<id>`) ya son únicos por instancia.
      sourceSvg: markup, markup,
    });
  },

  editInk(object: Obj2D, patch: Partial<InkConfig>, group?: symbol) {
    if (!object.ink) return;
    const ink = normalizeInk({ ...object.ink, ...patch });
    const markup = inkSvg(object.id, ink);
    actions.updateObject(object.id, { ink, sourceSvg: markup, markup }, group);
  },

  /** Crea un clip de gesto (estado emocional o `peek`) en la sub-pista `↳ Gesto` de Ink. */
  addInkGesture(objectId: string, gesture: InkGesture, start: number, duration: number, extra: ClipParams = {}): string | null {
    if (!state.project.objects.some((o) => o.id === objectId && o.ink)) {
      actions.notify('error', `Selecciona un Ink para añadir «${inkGestureLabel(gesture)}».`);
      return null;
    }
    return actions.addClip({ targetId: objectId, type: 'inkGesture', start, duration, parameters: { gesture, ...extra } });
  },

  addVector(vector: VectorGeometry, bw: number, bh: number, position: { x: number; y: number }) {
    const id = actions.reserveObjectId();
    const sourceSvg = vectorSvg(vector, bw, bh);
    actions.addObject2D({
      id, kind: 'svg', name: VECTOR_LABEL[vector.tool], vector, bw, bh, position, fit: 1,
      sourceSvg, markup: prepareSvg(sourceSvg, id).markup,
    });
  },

  editVector(object: Obj2D, patch: Partial<VectorGeometry>, group?: symbol) {
    if (!object.vector) return;
    const vector = { ...object.vector, ...patch };
    const sourceSvg = vectorSvg(vector, object.bw, object.bh);
    actions.updateObject(object.id, { vector, sourceSvg, markup: prepareSvg(sourceSvg, object.id).markup }, group);
  },

  /** Radio exterior de un arco: la caja es el cuadrado de su círculo y el centro no se mueve. */
  setArcRadius(object: Obj2D, radius: number, group?: symbol) {
    if (object.vector?.tool !== 'arc' || !Number.isFinite(radius)) return;
    const size = 2 * Math.max(ARC_LIMITS.radius.min, Math.min(ARC_LIMITS.radius.max, radius));
    if (size === object.bw && size === object.bh) return;
    const sourceSvg = vectorSvg(object.vector, size, size);
    actions.updateObject(object.id, { bw: size, bh: size, sourceSvg, markup: prepareSvg(sourceSvg, object.id).markup }, group);
  },

  /**
   * Sustituye los nodos de un trazado Bézier. `base` es el objeto tal como estaba al empezar la edición y `nodes`
   * están en su sistema local: la caja se recalcula para envolver nodos y manejadores, y el centro se desplaza
   * (teniendo en cuenta escala y rotación) para que el trazado no se mueva en el escenario.
   */
  setPathNodes(base: Obj2D, nodes: PathNode[], group?: symbol, patch: Partial<VectorGeometry> = {}) {
    if (!base.vector || !nodes.length) return;
    const box = nodesBounds(nodes);
    const bw = Math.max(1, box.w);
    const bh = Math.max(1, box.h);
    const cx = box.x + bw / 2 - base.bw / 2;
    const cy = box.y + bh / 2 - base.bh / 2;
    const th = (base.rotation * Math.PI) / 180;
    const x = base.x + base.scale * (cx * Math.cos(th) - cy * Math.sin(th));
    const y = base.y + base.scale * (cx * Math.sin(th) + cy * Math.cos(th));
    const vector: VectorGeometry = { ...base.vector, ...patch, nodes: translateNodes(nodes, -box.x, -box.y) };
    const sourceSvg = vectorSvg(vector, bw, bh);
    const markup = prepareSvg(sourceSvg, base.id).markup;
    store.setProject((p) => {
      const current = p.objects.find((o) => o.id === base.id);
      if (!current) return p;
      // Los destinos de «Mover» son centros de caja: se corrigen lo mismo que el centro para no deformar el recorrido.
      const dx = x - current.x;
      const dy = y - current.y;
      const clips = dx || dy
        ? p.clips.map((c) => (c.type === 'move' && c.targetId === base.id
          ? { ...c, parameters: { ...c.parameters, toX: Number(c.parameters.toX) + dx, toY: Number(c.parameters.toY) - dy } }
          : c))
        : p.clips;
      return { ...p, clips, objects: p.objects.map((o) => (o === current ? { ...o, x, y, bw, bh, vector, sourceSvg, markup } : o)) };
    }, group);
  },

  /** Alterna un nodo del trazado entre ángulo (`corner`) y curva suave (`smooth`). */
  togglePathNode(objectId: string, index: number) {
    const object = state.project.objects.find((o) => o.id === objectId);
    const nodes = object?.vector?.nodes;
    if (!object || !nodes?.[index]) return;
    actions.setPathNodes(object, toggleNodeType(nodes, index, !!object.vector?.closed));
  },

  /** Inserta un plano cartesiano estilo Manim `NumberPlane` centrado en el lienzo y lo deja seleccionado. */
  addCartesianPlane(position?: { x: number; y: number }) {
    const id = actions.reserveObjectId();
    const plane = normalizePlane();
    const sourceSvg = planeSvg(plane);
    const n = state.project.objects.filter((o) => o.plane).length + 1;
    actions.addObject2D({
      id, kind: 'svg', name: n === 1 ? 'Plano cartesiano' : `Plano cartesiano ${n}`, plane, bw: plane.width, bh: plane.height,
      position, fit: 1, sourceSvg, markup: prepareSvg(sourceSvg, id).markup,
    });
  },

  /**
   * Edita la geometría de un plano y regenera su SVG (dimensiones incluidas). `extra` permite mover el
   * objeto en la misma entrada de historial (p. ej. al redimensionar desde una esquina).
   */
  editPlane(object: Obj2D, patch: Partial<PlaneGeometry>, group?: symbol, extra?: Partial<SceneObject>) {
    if (!object.plane) return;
    const plane = normalizePlane({ ...object.plane, ...patch });
    const sourceSvg = planeSvg(plane);
    // Un sólido de revolución eliminado arrastra sus clips (su id se reutiliza) en la misma entrada de historial.
    const kept = new Set((plane.revolutions ?? []).map((solid) => solid.id));
    const orphan = (clip: Clip) => {
      const sub = clip.targetId === object.id ? planeSubElementOf(clip) : null;
      return (sub?.kind === 'rev' || sub?.kind === 'rev-slice') && !kept.has(sub.id);
    };
    const prune = state.project.clips.some(orphan);
    const step = group ?? (prune ? Symbol('plane-edit') : undefined);
    actions.updateObject(object.id, {
      ...extra, plane, sourceSvg, bw: plane.width, bh: plane.height, markup: prepareSvg(sourceSvg, object.id).markup,
    }, step);
    if (!prune) return;
    store.setProject((p) => ({ ...p, clips: p.clips.filter((clip) => !orphan(clip)) }), step);
    if (!state.project.clips.some((clip) => clip.id === state.ui.selectedClip)) store.setUi({ selectedClip: null });
  },

  /** Inserta un sólido 3D (`solids3d`) centrado en el lienzo y lo deja seleccionado. */
  addSolid(type: SolidType, position?: { x: number; y: number }) {
    const id = actions.reserveObjectId();
    const solid = newSolid(type);
    const sourceSvg = solidSvg(solid);
    const size = solidBoxSize(solid);
    const label = SOLID_TYPES.find((entry) => entry.id === type)?.label ?? 'Sólido 3D';
    const n = state.project.objects.filter((o) => o.solid?.type === type).length + 1;
    actions.addObject2D({
      id, kind: 'svg', name: n === 1 ? label : `${label} ${n}`, solid, bw: size, bh: size,
      position, fit: 1, sourceSvg, markup: prepareSvg(sourceSvg, id).markup,
    });
  },

  /** Edita un sólido 3D y regenera su SVG; el centro del objeto no se mueve. */
  editSolid(object: Obj2D, patch: Partial<SolidGeometry>, group?: symbol) {
    const current = state.project.objects.find((entry) => entry.id === object.id)?.solid;
    if (!current) return;
    const solid = normalizeSolid({ ...current, ...patch });
    if ((Object.keys(solid) as (keyof SolidGeometry)[]).every((key) => JSON.stringify(solid[key]) === JSON.stringify(current[key]))) return;
    const sourceSvg = solidSvg(solid);
    const size = solidBoxSize(solid);
    // Un ángulo eliminado arrastra sus clips (su id se reutiliza) en la misma entrada de historial. Los de etiquetas se
    // conservan, inactivos, para no perderlos al vaciar el campo mientras se reescribe.
    // Igual con las caras que dejan de existir (menos lados u otro tipo de sólido).
    const kept = new Set([...solid.angles.map((angle) => `solid-angle:${angle.id}`), ...solidFaces(solid).map((face) => `solid-face:${face.id}`)]);
    const orphan = (clip: Clip) => clip.targetId === object.id
      && /^solid-(angle|face):/.test(String(clip.parameters.subElementId ?? '')) && !kept.has(String(clip.parameters.subElementId));
    const prune = state.project.clips.some(orphan);
    const step = group ?? (prune ? Symbol('solid-edit') : undefined);
    actions.updateObject(object.id, { solid, sourceSvg, bw: size, bh: size, markup: prepareSvg(sourceSvg, object.id).markup }, step);
    if (!prune) return;
    store.setProject((p) => ({ ...p, clips: p.clips.filter((clip) => !orphan(clip)) }), step);
    if (!state.project.clips.some((clip) => clip.id === state.ui.selectedClip)) store.setUi({ selectedClip: null });
  },

  /** Edita los ángulos y etiquetas de una figura plana. Un ángulo eliminado arrastra sus clips (su id se reutiliza). */
  editMarks(objectId: string, marks: ShapeMarks, group?: symbol) {
    const object = state.project.objects.find((entry) => entry.id === objectId);
    if (!object?.vector || JSON.stringify(object.vector.marks) === JSON.stringify(marks)) return;
    const kept = new Set(marks.angles.map((angle) => `angle2d:${angle.id}`));
    const orphan = (clip: Clip) => clip.targetId === objectId
      && String(clip.parameters.subElementId ?? '').startsWith('angle2d:') && !kept.has(String(clip.parameters.subElementId));
    const prune = state.project.clips.some(orphan);
    const step = group ?? (prune ? Symbol('marks-edit') : undefined);
    actions.editVector(object, { marks }, step);
    if (!prune) return;
    store.setProject((p) => ({ ...p, clips: p.clips.filter((clip) => !orphan(clip)) }), step);
    if (!state.project.clips.some((clip) => clip.id === state.ui.selectedClip)) store.setUi({ selectedClip: null });
  },

  /**
   * Entrada propia (Create / FadeIn) de un ángulo o etiqueta de un sólido: la crea, le cambia el efecto conservando
   * inicio y duración, o la quita si ya tenía ese mismo efecto. Siempre es una sola entrada de historial.
   */
  toggleSolidPartEntrance(objectId: string, subElementId: string, type: 'draw' | 'appear', start: number, duration: number) {
    const mine = (clip: Clip) => clip.targetId === objectId && clip.parameters.subElementId === subElementId
      && (clip.type === 'draw' || clip.type === 'appear');
    const found = state.project.clips.find(mine);
    if (!found) {
      actions.addClip({ targetId: objectId, type, start, duration, parameters: { subElementId } });
    } else if (found.type === type) {
      store.setProject((p) => ({ ...p, clips: p.clips.filter((clip) => !mine(clip)) }));
      if (!state.project.clips.some((clip) => clip.id === state.ui.selectedClip)) store.setUi({ selectedClip: null });
    } else {
      store.setProject((p) => ({
        ...p,
        clips: p.clips.map((clip) => (mine(clip) ? { ...clip, type, parameters: { ...defaultClipParams(type), subElementId } } : clip)),
      }));
      store.setUi({ selectedClip: found.id });
    }
  },

  /**
   * Compone con MathJax las etiquetas pendientes de los sólidos y regenera su SVG **sin** entrada de historial: el
   * contenido no cambia, solo su dibujo (al editar, abrir un archivo o deshacer).
   */
  async refreshSolidLatex() {
    const annotated = (o: Obj2D) => !!(o.solid?.labels?.length || o.solid?.angles?.length) || hasMarks(o.vector);
    await Promise.all(state.project.objects.filter(annotated).map((o) =>
      (o.solid ? ensureSolidLatex(o.solid) : ensureShapeLatex(o.vector!, o.bw, o.bh)).catch(() => false)));
    store.redrawSolids(annotated);
  },

  /**
   * Inserta una tabla matemática 3×3 de ejemplo (`x | f(x) | f'(x)`) centrada en el lienzo y la deja seleccionada.
   * Las fórmulas LaTeX se componen primero con MathJax, de modo que la tabla nace ya completa.
   */
  async addTable(position?: { x: number; y: number }, data: TableData = sampleTable()) {
    const id = actions.reserveObjectId();
    const tableData = normalizeTable(data);
    await ensureTableLatex(tableData).catch(() => false);
    const built = tableSvg(tableData);
    const n = state.project.objects.filter((o) => o.tableData).length + 1;
    actions.addObject2D({
      id, kind: 'svg', name: n === 1 ? 'Tabla' : `Tabla ${n}`, tableData, bw: built.width, bh: built.height,
      position, fit: 1, sourceSvg: built.svg, markup: prepareSvg(built.svg, id).markup,
    });
  },

  /**
   * Edita los datos de una tabla y regenera su SVG (dimensiones incluidas). `extra` permite mover el objeto en la
   * misma entrada de historial. Si hay fórmulas LaTeX sin componer, se muestra el texto mientras MathJax termina y
   * la tabla se regenera después dentro de la misma entrada de historial (un solo Ctrl+Z).
   */
  editTable(object: Obj2D, patch: Partial<TableData>, group?: symbol, extra?: Partial<SceneObject>, opts?: { keepBox?: boolean }) {
    if (!object.tableData) return;
    const gesture = group ?? Symbol('table');
    // Cambiar solo el tamaño de letra no agranda ni encoge la tabla: se conserva su caja exterior (ancho y alto) y
    // los estiramientos de columnas y filas absorben la diferencia. «Ajustar tabla al texto» envía `stretchX/Y = 1`.
    const keysChanged = Object.keys(patch);
    // `opts.keepBox` lo fuerza el generador de columnas: una tabla ya ajustada a mano conserva su caja exterior.
    const keepBox = opts?.keepBox ?? (patch.fontSize !== undefined && patch.fontSize !== object.tableData.fontSize
      && !keysChanged.some((key) => key === 'rows' || key === 'cols' || key === 'cells' || key === 'stretchX' || key === 'stretchY'));
    const build = (base: TableData, box: { w: number; h: number }) => {
      const next = normalizeTable({ ...base, ...patch });
      const tableData = keepBox ? keepTableSize(next, box.w, box.h) : next;
      return { tableData, built: tableSvg(tableData) };
    };
    const { tableData, built } = build(object.tableData, { w: object.bw, h: object.bh });
    actions.updateObject(object.id, {
      ...extra, tableData, sourceSvg: built.svg, bw: built.width, bh: built.height, markup: prepareSvg(built.svg, object.id).markup,
    }, gesture);
    void ensureTableLatex(tableData).then((changed) => {
      if (!changed) return;
      const current = state.project.objects.find((entry) => entry.id === object.id);
      // Si entretanto se editó otra cosa, esa edición ya regenerará la tabla con la caché completa.
      if (!current || current.tableData !== tableData) return;
      const finalData = keepBox ? keepTableSize(tableData, object.bw, object.bh) : tableData;
      const next = tableSvg(finalData);
      actions.updateObject(object.id, { tableData: finalData, sourceSvg: next.svg, bw: next.width, bh: next.height, markup: prepareSvg(next.svg, object.id).markup }, gesture);
    }).catch(() => undefined);
  },

  /**
   * Generador de la columna `x`: rellena `col` (base 0) con `start, start + step, …` en las filas de datos (con `count`,
   * ajusta antes el número de filas de datos). Un solo paso de Ctrl+Z. Si la tabla estaba estirada a mano (y no
   * cambia el número de filas) conserva su ancho y alto; si no, se recalcula a partir del texto.
   */
  fillTableSeries(object: Obj2D, col: number, start: number, step: number, count?: number) {
    if (!object.tableData || !Number.isFinite(start) || !Number.isFinite(step)) return;
    const t = object.tableData;
    const next = fillTableSeries(t, col, start, step, count);
    const stretched = t.stretchX !== 1 || t.stretchY !== 1;
    actions.editTable(object, { rows: next.rows, cols: next.cols, cells: next.cells }, undefined, undefined, { keepBox: stretched && next.rows === t.rows });
  },

  /**
   * Calcula la columna `yCol` como `f(x)` (con `x` de `xCol`, índices base 0) en un solo paso de Ctrl+Z, conservando la
   * caja de una tabla estirada a mano. Devuelve `false` si la fórmula no es válida (no cambia nada).
   */
  fillTableFormula(object: Obj2D, xCol: number, yCol: number, expr: string, fractions: boolean): boolean {
    if (!object.tableData) return false;
    const t = object.tableData;
    const next = fillTableFormula(t, xCol, yCol, expr, fractions);
    if (!next) return false;
    actions.editTable(object, { cells: next.cells }, undefined, undefined, { keepBox: t.stretchX !== 1 || t.stretchY !== 1 });
    return true;
  },

  /**
   * Escalado no uniforme (estilo Illustrator) de uno o varios objetos respecto de `anchor`. `bases` son los objetos
   * tal como estaban al empezar el arrastre (así no se acumula error); todo el gesto comparte `group` y forma una
   * sola entrada de historial.
   */
  scaleObjects(bases: Obj2D[], anchor: { x: number; y: number }, fx: number, fy: number, group?: symbol, from?: Record<string, Placement>) {
    if (!bases.length || !(fx > 0) || !(fy > 0) || !Number.isFinite(fx) || !Number.isFinite(fy)) return;
    const byId = new Map(bases.map((base) => [base.id, base]));
    const time = state.ui.time;
    store.setProject((p) => {
      let changed = false;
      const points: Record<string, Vertex> = {};
      const objects = p.objects.map((object) => {
        const base = byId.get(object.id);
        if (!base) return object;
        // Se escala la caja tal como se ve (ya trasladada); el desplazamiento resultante va al punto editable.
        const start = from?.[object.id] ?? placementOf(p, base, time);
        const next = scaledObject({ ...base, ...start.shown }, anchor, fx, fy);
        if (!next) return object;
        changed = true;
        points[object.id] = { x: start.edit.x + (next.x - start.shown.x), y: start.edit.y + (next.y - start.shown.y) };
        return { ...next, x: object.x, y: object.y };
      });
      return changed ? setEditPoints({ ...p, objects }, points, time) : p;
    }, group);
  },

  orderObject(id: string, front: boolean) {
    store.setProject((project) => {
      const object = project.objects.find((entry) => entry.id === id);
      if (!object || project.objects[front ? project.objects.length - 1 : 0] === object) return project;
      const remaining = project.objects.filter((entry) => entry.id !== id);
      return { ...project, objects: front ? [...remaining, object] : [object, ...remaining] };
    });
  },

  /** Duplica un objeto (+24 px) y selecciona la copia; ver `duplicateObjects`. */
  duplicateObject(id: string) {
    actions.duplicateObjects([id]);
  },

  /** Duplica la selección actual (uno o varios objetos). Devuelve los ids de las copias. */
  duplicateSelection(): string[] {
    return actions.duplicateObjects(selectedObjectIds(state.ui));
  },

  /**
   * Duplica varios objetos (con estilos, degradados, fórmulas, planos y clips) desplazados `offset` px, en una
   * sola entrada de historial (o en la del gesto `group`), y deja seleccionadas las copias. Devuelve sus ids.
   */
  duplicateObjects(ids: string[], offset = 24, group?: symbol): string[] {
    // En el orden de `ids`: la copia i corresponde a ids[i] (lo usa Alt+arrastrar para mapear posiciones).
    const sources = [...new Set(ids)].map((id) => state.project.objects.find((object) => object.id === id)).filter((o): o is Obj2D => !!o);
    if (!sources.length) return [];
    const pairs = sources.map((object) => ({ object, nextId: actions.reserveObjectId() }));
    store.setProject((project) => {
      const styles = { ...project.styles };
      const objects = [...project.objects];
      const clips = [...project.clips];
      let clip = project.counters.clip;
      for (const { object, nextId } of pairs) {
        const id = object.id;
        objects.push({ ...object, id: nextId, name: `${object.name} (copia)`, x: object.x + offset, y: object.y + offset,
          ...(object.ink ? { sourceSvg: inkSvg(nextId, object.ink), markup: inkSvg(nextId, object.ink) }
            : { markup: prepareSvg(object.sourceSvg, nextId).markup }) });
        for (const [target, style] of Object.entries(project.styles)) {
          if (target === id || target.startsWith(id + '.')) styles[nextId + target.slice(id.length)] = style;
        }
        for (const entry of project.clips) {
          // Las transformaciones de grupo y los enfoques enlazan varios objetos: no se copian al duplicar uno de ellos.
          if (entry.type === 'groupTransform' || focusSpecOf(entry)) continue;
          if (entry.targetId === id || entry.targetId.startsWith(id + '.')) {
            // Glifo → glifo: los ids de glifo origen llevan el prefijo del objeto (`o1.g0`); sin reescribirlos, la copia
            // dejaría de ser una transformación dirigida y se reproduciría como un Transform de objeto completo.
            const glyphs = entry.parameters.sourceGlyphIds;
            const parameters = typeof glyphs === 'string'
              ? { ...entry.parameters, sourceGlyphIds: glyphs.split(',').map((g) => (g.trim().startsWith(`${id}.g`) ? nextId + g.trim().slice(id.length) : g)).join(',') }
              : entry.parameters;
            // Los destinos de «Mover» se desplazan con la copia para que no acabe encima del original.
            const placed = entry.type === 'move'
              ? { ...parameters, toX: Number(parameters.toX) + offset, toY: Number(parameters.toY) - offset }
              : parameters;
            clips.push({ ...entry, id: `c${++clip}`, targetId: nextId + entry.targetId.slice(id.length), parameters: placed });
          }
        }
      }
      const obj = Math.max(project.counters.obj, ...pairs.map(({ nextId }) => Number(nextId.slice(1))));
      return { ...project, styles, objects, clips, counters: { obj, clip } };
    }, group);
    const copies = pairs.map(({ nextId }) => nextId);
    actions.selectMany(copies);
    return copies;
  },

  /** Elimina varios objetos (y sus estilos y clips) en una sola acción reversible. */
  removeObjects(ids: string[]) {
    const set = new Set(ids.filter((id) => state.project.objects.some((object) => object.id === id)));
    if (!set.size) return;
    const owned = (target: string) => set.has(target.split('.')[0]);
    store.setProject((p) => ({
      ...p,
      objects: p.objects.filter((o) => !set.has(o.id)),
      styles: Object.fromEntries(Object.entries(p.styles).filter(([key]) => !owned(key))),
      clips: pruneFocusClips(pruneGroupClips(p.clips, set), set)
        .filter((c) => !owned(c.targetId) && !(typeof c.parameters.to === 'string' && set.has(c.parameters.to))),
      savedGroups: pruneSavedGroups(p.savedGroups, (entry) => !set.has(entry)),
    }));
    const ui = store.getState().ui;
    const clipStill = store.getState().project.clips.some((c) => c.id === ui.selectedClip);
    store.setUi({
      selection: ui.selection && owned(ui.selection) ? null : ui.selection,
      multiSelection: keepMulti(ui.multiSelection.filter((entry) => !set.has(entry))),
      selectedClip: clipStill ? ui.selectedClip : null,
      pendingTransformSourceIds: keepPending(ui.pendingTransformSourceIds, (entry) => !set.has(entry)),
      focusSelection: keepFocus(ui.focusSelection, (entry) => !set.has(entry)),
      ...(ui.termEdit && set.has(ui.termEdit) ? { termEdit: null, glyphSel: [] } : {}),
    });
  },

  updateObject(id: string, patch: Partial<SceneObject>, group?: symbol) {
    store.setProject((p) => {
      const object = p.objects.find((entry) => entry.id === id);
      if (!object || Object.entries(patch).every(([key, value]) => Reflect.get(object, key) === value)) return p;
      const updated = { ...object, ...patch } as SceneObject;
      return { ...p, objects: p.objects.map((entry) => entry === object ? updated : entry) };
    }, group);
  },

  /** Aplica un estilo. Un valor `undefined` elimina el override de esa propiedad. */
  setStyle(nodeId: string, patch: Partial<NodeStyle>, group?: symbol) {
    store.setProject((p) => {
      const previous = p.styles[nodeId] ?? {};
      if (Object.entries(patch).every(([key, value]) => Reflect.get(previous, key) === value)) return p;
      const cur: NodeStyle = { ...previous };
      for (const k of Object.keys(patch) as (keyof NodeStyle)[]) {
        const v = patch[k];
        if (v === undefined) delete cur[k];
        else (cur as Record<string, unknown>)[k] = v;
      }
      const styles = { ...p.styles };
      if (Object.keys(cur).length === 0) delete styles[nodeId];
      else styles[nodeId] = cur;
      return { ...p, styles };
    }, group);
  },

  addClip(args: {
    targetId: string;
    type: ClipType;
    start: number;
    duration: number;
    parameters?: ClipParams;
    sound?: SoundId | null;
  }): string {
    let id = '';
    store.setProject((p) => {
      id = `c${p.counters.clip + 1}`;
      const clip: Clip = {
        id,
        targetId: args.targetId,
        type: args.type,
        start: Math.max(0, r2(args.start)),
        duration: Math.max(0.05, r2(args.duration)),
        // Enfoque / Spotlight (`targets`) no hereda los parámetros por defecto del FocusOn clásico.
        parameters: args.type === 'focus' && args.parameters?.targets !== undefined
          ? { ...args.parameters }
          : { ...defaultClipParams(args.type), ...(args.parameters ?? {}) },
        sound: args.sound ?? null,
      };
      return { ...p, clips: [...p.clips, clip], counters: { ...p.counters, clip: p.counters.clip + 1 } };
    });
    store.setUi({ selectedClip: id });
    return id;
  },

  updateClip(id: string, patch: Partial<Pick<Clip, 'start' | 'duration' | 'sound' | 'parameters'>>, group?: symbol) {
    store.setProject((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        next.start = Math.max(0, r2(next.start));
        next.duration = Math.max(0.05, r2(next.duration));
        return next;
      }),
    }), group);
  },

  /**
   * Aplica una animación estándar a varios objetos a la vez (selección múltiple o Grupo Guardado) en UNA sola
   * entrada de historial (Ctrl+Z la deshace entera). Crea un clip por objeto, en el orden de `objectIds`:
   * con `staggerSec` = 0 todos empiezan en `start`; con `staggerSec` > 0 el i-ésimo empieza en
   * `start + i · staggerSec` (cascada estilo Manim `LaggedStart`). Devuelve los ids de los clips creados.
   */
  addClipToSelection(
    objectIds: string[],
    kind: GroupAnimKind,
    options: { start: number; duration: number; parameters?: ClipParams; staggerSec?: number },
  ): string[] {
    const ids = objectIds.filter((id, i) => objectIds.indexOf(id) === i && state.project.objects.some((object) => object.id === id));
    if (!ids.length) return [];
    const { type, parameters: base } = GROUP_ANIM_CLIP[kind];
    const rawStagger = options.staggerSec ?? 0;
    const stagger = Number.isFinite(rawStagger) ? Math.min(GROUP_STAGGER_MAX, Math.max(0, rawStagger)) : 0;
    const parameters: ClipParams = { ...defaultClipParams(type), ...base, ...(options.parameters ?? {}) };
    const created: string[] = [];
    store.setProject((p) => {
      let counter = p.counters.clip;
      const clips = ids.map((targetId, i): Clip => {
        const id = `c${++counter}`;
        created.push(id);
        return {
          id,
          targetId,
          type,
          start: Math.max(0, r2(options.start + i * stagger)),
          duration: Math.max(0.05, r2(options.duration)),
          parameters: { ...parameters },
          sound: null,
        };
      });
      return { ...p, clips: [...p.clips, ...clips], counters: { ...p.counters, clip: counter } };
    });
    return created;
  },

  /** Igual que `addClipToSelection`, pero con los objetos vigentes de un Grupo Guardado (en su orden guardado). */
  addClipToGroup(
    groupId: string,
    kind: GroupAnimKind,
    options: { start: number; duration: number; parameters?: ClipParams; staggerSec?: number },
  ): string[] {
    const group = state.project.savedGroups?.find((entry) => entry.id === groupId);
    return group ? actions.addClipToSelection(group.objectIds, kind, options) : [];
  },

  /** Paso 1 de la «Transformación de Grupo»: fija los objetos indicados como grupo origen (o lo cancela con `null`). */
  setPendingTransformSource(ids: string[] | null) {
    const existing = ids?.filter((id, i) => ids.indexOf(id) === i && state.project.objects.some((object) => object.id === id)) ?? [];
    store.setUi({ pendingTransformSourceIds: existing.length ? existing : null });
  },

  /**
   * Crea el clip `groupTransform` de `sourceIds` hacia `targetIds` (una sola acción reversible): desde el grupo
   * origen pendiente (paso 2) o directamente desde dos grupos guardados. Los objetos que estén en ambos grupos se
   * quitan del destino. Devuelve el id del clip, o `null` si no es válido.
   */
  addGroupTransform(
    sourceIds: string[], targetIds: string[], options: { start: number; duration?: number; keepSource?: boolean },
  ): string | null {
    const sources = sourceIds.filter((id, i) => sourceIds.indexOf(id) === i && state.project.objects.some((object) => object.id === id));
    const targets = targetIds.filter((id, i) => targetIds.indexOf(id) === i && !sources.includes(id)
      && state.project.objects.some((object) => object.id === id));
    if (!sources.length || !targets.length) return null;
    const id = actions.addClip({
      targetId: sources[0],
      type: 'groupTransform',
      start: options.start,
      duration: options.duration ?? 2,
      parameters: groupTransformParams({ sourceObjectIds: sources, targetObjectIds: targets, keepSource: options.keepSource === true }),
    });
    return id;
  },

  // ---------------------------------------------------------------- enfoque / spotlight

  /** Objetivos que aporta la selección actual: los glifos marcados en Modo Edición de Términos o los objetos raíz. */
  currentFocusTargets(): FocusTarget[] {
    const { termEdit, glyphSel } = state.ui;
    if (termEdit && glyphSel.length && state.project.objects.some((object) => object.id === termEdit)) {
      return [{ objectId: termEdit, glyphIndices: [...glyphSel] }];
    }
    return selectedObjectIds(state.ui)
      .filter((id) => state.project.objects.some((object) => object.id === id))
      .map((objectId) => ({ objectId }));
  },

  /** Suma la selección actual (glifos de una ecuación u objetos completos) al acumulador del enfoque. */
  addCurrentToFocusSelection() {
    const next = actions.currentFocusTargets();
    if (!next.length) return;
    store.setUi({ focusSelection: mergeFocusTargets([...state.ui.focusSelection, ...next]) });
  },

  /** Quita un objetivo del acumulador (chip `×`). */
  removeFromFocusSelection(index: number) {
    const list = state.ui.focusSelection;
    if (index < 0 || index >= list.length) return;
    store.setUi({ focusSelection: list.filter((_, i) => i !== index) });
  },

  clearFocusSelection() {
    if (state.ui.focusSelection.length) store.setUi({ focusSelection: [] });
  },

  /**
   * Crea el clip Enfoque / Spotlight con los objetivos acumulados (una sola acción reversible con Ctrl+Z) y vacía
   * el acumulador. Devuelve el id del clip, o `null` si no hay objetivos válidos.
   */
  createFocusClip(options: { start: number; duration?: number } & Partial<Omit<FocusParams, 'targets'>>): string | null {
    const targets = mergeFocusTargets(state.ui.focusSelection)
      .filter((entry) => state.project.objects.some((object) => object.id === entry.objectId));
    if (!targets.length) return null;
    const id = actions.addClip({
      targetId: targets[0].objectId,
      type: 'focus',
      start: options.start,
      duration: options.duration ?? 3,
      parameters: focusParams({
        targets,
        dimOpacity: options.dimOpacity ?? DEFAULT_FOCUS.dimOpacity,
        highlightColor: options.highlightColor ?? DEFAULT_FOCUS.highlightColor,
        useHighlightColor: options.useHighlightColor ?? DEFAULT_FOCUS.useHighlightColor,
        pulseScale: options.pulseScale ?? DEFAULT_FOCUS.pulseScale,
      }),
    });
    store.setUi({ focusSelection: [] });
    return id;
  },

  // ---------------------------------------------------------------- grupos guardados con etiqueta

  /**
   * Guarda los objetos seleccionados bajo una etiqueta (una sola acción reversible). Si ya existe un grupo con
   * ese nombre (sin distinguir mayúsculas), se actualizan sus miembros. Devuelve el id del grupo, o `null`.
   */
  saveSelectionAsGroup(name: string): string | null {
    const ids = selectedObjectIds(state.ui).filter((id) => state.project.objects.some((object) => object.id === id));
    if (!ids.length) return null;
    const groups = state.project.savedGroups ?? [];
    const label = name.trim().slice(0, SAVED_GROUP_NAME_MAX) || `Grupo ${groups.length + 1}`;
    const existing = groups.find((group) => group.name.toLocaleLowerCase() === label.toLocaleLowerCase());
    const id = existing?.id ?? `g${groups.reduce((max, group) => Math.max(max, Number(group.id.slice(1)) || 0), 0) + 1}`;
    const next: SavedGroup = { id, name: label, objectIds: ids };
    store.setProject((p) => ({
      ...p,
      savedGroups: existing
        ? (p.savedGroups ?? []).map((group) => (group.id === id ? next : group))
        : [...(p.savedGroups ?? []), next],
    }));
    return id;
  },

  /** Selecciona en el lienzo todos los objetos vigentes del grupo guardado (no modifica el proyecto). */
  selectSavedGroup(groupId: string) {
    const group = state.project.savedGroups?.find((entry) => entry.id === groupId);
    if (!group) return;
    actions.selectMany(group.objectIds.filter((id) => state.project.objects.some((object) => object.id === id)));
  },

  renameSavedGroup(groupId: string, name: string) {
    const label = name.trim().slice(0, SAVED_GROUP_NAME_MAX);
    if (!label) return;
    store.setProject((p) => {
      const group = p.savedGroups?.find((entry) => entry.id === groupId);
      if (!group || group.name === label) return p;
      return { ...p, savedGroups: p.savedGroups!.map((entry) => (entry.id === groupId ? { ...entry, name: label } : entry)) };
    });
  },

  /** Elimina solo la etiqueta: los objetos del lienzo se conservan. */
  deleteSavedGroup(groupId: string) {
    store.setProject((p) => {
      if (!p.savedGroups?.some((entry) => entry.id === groupId)) return p;
      const savedGroups = p.savedGroups.filter((entry) => entry.id !== groupId);
      return { ...p, savedGroups: savedGroups.length ? savedGroups : undefined };
    });
  },

  removeClip(id: string) {
    store.setProject((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== id) }));
    if (store.getState().ui.selectedClip === id) store.setUi({ selectedClip: null });
  },

  setVoice(v: VoiceMeta | null) {
    store.setProject((p) => ({ ...p, voice: v }));
  },

  updateVoice(patch: Partial<VoiceMeta>, group?: symbol) {
    store.setProject((p) => (p.voice ? { ...p, voice: { ...p.voice, ...patch } } : p), group);
  },

  select(id: string | null) {
    const { termEdit } = store.getState().ui;
    store.setUi({
      selection: id,
      multiSelection: NO_MULTI,
      selectedClip: null,
      ...(termEdit && id?.split('.')[0] !== termEdit ? { termEdit: null, glyphSel: [] } : {}),
    });
  },

  /** Selecciona varios objetos raíz a la vez (marquesina). El último es el principal del inspector. */
  selectMany(ids: string[]) {
    const unique = [...new Set(ids)].filter((id) => state.project.objects.some((object) => object.id === id));
    if (unique.length <= 1) {
      actions.select(unique[0] ?? null);
      return;
    }
    const current = state.ui.multiSelection;
    const same = current.length === unique.length && unique.every((id, i) => id === current[i]);
    store.setUi({
      selection: unique[unique.length - 1],
      multiSelection: same ? current : unique,
      selectedClip: null,
      ...(state.ui.termEdit ? { termEdit: null, glyphSel: [] } : {}),
    });
  },

  /** Mayús+clic: suma el objeto a la selección o lo quita si ya estaba. */
  toggleSelection(objectId: string) {
    const current = selectedObjectIds(state.ui);
    actions.selectMany(current.includes(objectId) ? current.filter((id) => id !== objectId) : [...current, objectId]);
  },

  /**
   * Traslada varios objetos a la vez conservando sus distancias relativas, en una sola entrada de historial.
   * `origins` fija la posición de partida de cada uno (arrastre); sin ella, se suma al valor actual (flechas).
   */
  translateObjects(ids: string[], dx: number, dy: number, group?: symbol, origins?: Record<string, { x: number; y: number }>) {
    if (!ids.length) return;
    const set = new Set(ids);
    const time = state.ui.time;
    store.setProject((p) => {
      const points: Record<string, Vertex> = {};
      for (const object of p.objects) {
        if (!set.has(object.id)) continue;
        const from = origins?.[object.id] ?? placementOf(p, object, time).edit;
        points[object.id] = { x: from.x + dx, y: from.y + dy };
      }
      return setEditPoints(p, points, time);
    }, group);
  },

  /** Campos X / Y (coordenadas centradas) y «Centrar (0, 0)»: cambian la posición inicial o el destino activo. */
  setObjectPosition(id: string, position: Partial<Vertex>, group?: symbol) {
    const time = state.ui.time;
    store.setProject((p) => {
      const object = p.objects.find((o) => o.id === id);
      if (!object) return p;
      const clamp = (v: number) => Math.min(MOVE_LIMIT, Math.max(-MOVE_LIMIT, v));
      const next = { ...stageToCentered(p.format, placementOf(p, object, time).edit), ...position };
      return setEditPoints(p, { [id]: centeredToStage(p.format, { x: clamp(next.x), y: clamp(next.y) }) }, time);
    }, group);
  },

  /** Crea un clip «Mover» cuyo destino queda 150 px a la derecha de donde está el objeto al empezar. */
  addMoveClip(objectId: string, options: { start: number; duration: number; sound?: SoundId | null }): string | null {
    const object = state.project.objects.find((o) => o.id === objectId);
    if (!object) return null;
    const from = stageToCentered(state.project.format, positionAt(state.project, object, options.start));
    const round = (v: number) => Math.round(v * 1000) / 1000;
    return actions.addClip({
      targetId: objectId, type: 'move', start: options.start, duration: options.duration, sound: options.sound,
      parameters: { toX: round(from.x + MOVE_DEFAULT_OFFSET), toY: round(from.y) },
    });
  },

  /**
   * Desplaza varios objetos raíz en una sola entrada de historial. `offsets` = desplazamiento (px del escenario)
   * de cada objeto; los nulos se ignoran.
   */
  shiftObjects(offsets: Record<string, Vertex>) {
    const time = state.ui.time;
    store.setProject((p) => {
      const points: Record<string, Vertex> = {};
      for (const object of p.objects) {
        const off = offsets[object.id];
        if (!off || (Math.abs(off.x) < 0.005 && Math.abs(off.y) < 0.005)) continue;
        const from = placementOf(p, object, time).edit;
        points[object.id] = { x: r2(from.x + off.x), y: r2(from.y + off.y) };
      }
      return setEditPoints(p, points, time);
    });
  },

  /**
   * Alinea objetos según sus cajas en el escenario (`boxes`, en px lógicos). Con un único objeto, o con
   * `toStage`, la referencia es el propio escenario; si no, la caja envolvente de la selección.
   */
  alignObjects(boxes: Record<string, Box>, mode: AlignMode, toStage = false) {
    const ids = Object.keys(boxes).filter((id) => state.project.objects.some((object) => object.id === id));
    if (!ids.length) return;
    let ref: Box;
    if (toStage || ids.length === 1) {
      const { w, h } = STAGE_SIZES[state.project.format];
      ref = { x: 0, y: 0, w, h };
    } else {
      const x1 = Math.min(...ids.map((id) => boxes[id].x));
      const y1 = Math.min(...ids.map((id) => boxes[id].y));
      const x2 = Math.max(...ids.map((id) => boxes[id].x + boxes[id].w));
      const y2 = Math.max(...ids.map((id) => boxes[id].y + boxes[id].h));
      ref = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }
    const offsets: Record<string, Vertex> = {};
    for (const id of ids) {
      const b = boxes[id];
      let dx = 0;
      let dy = 0;
      if (mode === 'left') dx = ref.x - b.x;
      else if (mode === 'hcenter') dx = ref.x + ref.w / 2 - (b.x + b.w / 2);
      else if (mode === 'right') dx = ref.x + ref.w - (b.x + b.w);
      else if (mode === 'top') dy = ref.y - b.y;
      else if (mode === 'vcenter') dy = ref.y + ref.h / 2 - (b.y + b.h / 2);
      else dy = ref.y + ref.h - (b.y + b.h);
      offsets[id] = { x: dx, y: dy };
    }
    actions.shiftObjects(offsets);
  },

  /**
   * Distribuye 3 o más objetos con espaciado idéntico entre sus cajas a lo largo de `axis`: los extremos quedan
   * fijos y los huecos intermedios se igualan (ideal para columnas de ecuaciones).
   */
  distributeObjects(boxes: Record<string, Box>, axis: 'x' | 'y') {
    const ids = Object.keys(boxes).filter((id) => state.project.objects.some((object) => object.id === id));
    if (ids.length < 3) return;
    const start = (b: Box) => (axis === 'x' ? b.x : b.y);
    const size = (b: Box) => (axis === 'x' ? b.w : b.h);
    const sorted = [...ids].sort((a, b) => start(boxes[a]) + size(boxes[a]) / 2 - (start(boxes[b]) + size(boxes[b]) / 2));
    const first = boxes[sorted[0]];
    const last = boxes[sorted[sorted.length - 1]];
    const span = start(last) + size(last) - start(first);
    const total = sorted.reduce((sum, id) => sum + size(boxes[id]), 0);
    const gap = (span - total) / (sorted.length - 1);
    const offsets: Record<string, Vertex> = {};
    let cursor = start(first);
    for (const id of sorted) {
      const d = cursor - start(boxes[id]);
      offsets[id] = axis === 'x' ? { x: d, y: 0 } : { x: 0, y: d };
      cursor += size(boxes[id]) + gap;
    }
    actions.shiftObjects(offsets);
  },

  /** Entra en el modo de edición de términos de una fórmula. */
  enterTermEdit(objectId: string) {
    store.setUi({ selection: objectId, multiSelection: NO_MULTI, selectedClip: null, termEdit: objectId, glyphSel: [] });
  },

  exitTermEdit() {
    store.setUi({ termEdit: null, glyphSel: [] });
  },

  selectGlyphs(indices: number[]) {
    const next = [...new Set(indices)].sort((a, b) => a - b);
    const current = store.getState().ui.glyphSel;
    if (next.length === current.length && next.every((value, i) => value === current[i])) return;
    store.setUi({ glyphSel: next });
  },

  /** Aplica propiedades a varios glifos de una fórmula. `undefined` elimina el override. */
  setGlyphStyle(objectId: string, indices: number[], patch: Partial<GlyphStyle>, group?: symbol) {
    store.setProject((p) => {
      const object = p.objects.find((entry) => entry.id === objectId);
      if (!object || !indices.length) return p;
      const styles = { ...object.glyphStyles };
      for (const index of indices) {
        const cur: GlyphStyle = { ...styles[index] };
        for (const key of Object.keys(patch) as (keyof GlyphStyle)[]) {
          const value = patch[key];
          if (value === undefined) delete cur[key];
          else (cur as Record<string, unknown>)[key] = value;
        }
        if (Object.keys(cur).length) styles[index] = cur;
        else delete styles[index];
      }
      const before = object.glyphStyles ?? {};
      const same = Object.keys(styles).length === Object.keys(before).length &&
        Object.entries(styles).every(([key, value]) => JSON.stringify(before[key]) === JSON.stringify(value));
      if (same) return p;
      const updated: Obj2D = { ...object, glyphStyles: Object.keys(styles).length ? styles : undefined };
      return { ...p, objects: p.objects.map((entry) => entry === object ? updated : entry) };
    }, group);
  },

  /** Guarda la selección de glifos como término con nombre. Devuelve su id. */
  saveTerm(objectId: string, name: string, indices: number[]): string | null {
    const label = name.trim().slice(0, 60);
    if (!label || !indices.length) return null;
    let id: string | null = null;
    store.setProject((p) => {
      const object = p.objects.find((entry) => entry.id === objectId);
      if (!object) return p;
      const terms = object.terms ?? [];
      id = `t${terms.reduce((max, term) => Math.max(max, Number(term.id.slice(1))), 0) + 1}`;
      const updated: Obj2D = { ...object, terms: [...terms, { id, name: label, glyphs: [...new Set(indices)].sort((a, b) => a - b) }] };
      return { ...p, objects: p.objects.map((entry) => entry === object ? updated : entry) };
    });
    return id;
  },

  removeTerm(objectId: string, termId: string) {
    store.setProject((p) => {
      const object = p.objects.find((entry) => entry.id === objectId);
      if (!object || !object.terms?.some((term) => term.id === termId)) return p;
      const terms = object.terms.filter((term) => term.id !== termId);
      const updated: Obj2D = { ...object, terms: terms.length ? terms : undefined };
      return { ...p, objects: p.objects.map((entry) => entry === object ? updated : entry) };
    });
  },

  /**
   * Buscatrazos: combina las figuras seleccionadas (2 o más rectángulos, elipses, polígonos o trazados cerrados) con
   * `op` y las sustituye por las piezas resultantes en una sola entrada de historial, dejándolas seleccionadas.
   * Las piezas heredan relleno, contorno y opacidad de la figura base (la superior; en `subtract`, la del fondo;
   * en `divide`, la figura superior que cubre cada pieza). Si el resultado es vacío no cambia nada.
   */
  applyBooleanOp(op: BooleanOp): boolean {
    const operands = booleanOperands(state.project, selectedObjectIds(state.ui));
    if (operands.length < 2) {
      actions.notify('info', 'Selecciona 2 o más figuras cerradas (rectángulos, elipses, polígonos o trazados cerrados).');
      return false;
    }
    const pieces = booleanOp(operands.map(objectRings), op);
    if (!pieces.length) {
      actions.notify('info', op === 'intersect' ? 'Las figuras no se superponen: la intersección está vacía.' : 'La operación no produce ninguna forma.');
      return false;
    }
    const base = op === 'subtract' ? operands[0] : operands[operands.length - 1];
    const label = BOOLEAN_PIECE_NAME[op];
    const created = pieces.map((piece, i) => {
      const source = op === 'divide' ? operands[Math.max(...piece.sources)] ?? base : base;
      const name = pieces.length > 1 ? `${label} ${i + 1}` : label;
      return { object: ringObject(actions.reserveObjectId(), name, piece.holes.length ? bridgeHoles(piece) : piece.outer), source };
    });
    const removed = new Set(operands.map((object) => object.id));
    const owned = (target: string) => removed.has(target.split('.')[0]);
    store.setProject((p) => {
      // Las piezas ocupan en la pila el lugar de la figura superior.
      const top = p.objects.findIndex((object) => object.id === operands[operands.length - 1].id);
      const kept = p.objects.filter((object) => !removed.has(object.id));
      const at = p.objects.slice(0, top).filter((object) => !removed.has(object.id)).length;
      const objects = [...kept.slice(0, at), ...created.map((entry) => entry.object), ...kept.slice(at)];
      const styles = Object.fromEntries(Object.entries(p.styles).filter(([key]) => !owned(key)));
      for (const { object, source } of created) Object.assign(styles, inheritStyles(p.styles, source, object.id));
      return {
        ...p, objects, styles,
        clips: pruneFocusClips(pruneGroupClips(p.clips, removed), removed)
          .filter((c) => !owned(c.targetId) && !(typeof c.parameters.to === 'string' && removed.has(c.parameters.to))),
        savedGroups: pruneSavedGroups(p.savedGroups, (entry) => !removed.has(entry)),
        counters: { ...p.counters, obj: Math.max(p.counters.obj, ...created.map(({ object }) => Number(object.id.slice(1)))) },
      };
    });
    const ui = store.getState().ui;
    store.setUi({
      selection: null,
      multiSelection: NO_MULTI,
      selectedClip: store.getState().project.clips.some((c) => c.id === ui.selectedClip) ? ui.selectedClip : null,
      pendingTransformSourceIds: keepPending(ui.pendingTransformSourceIds, (entry) => !removed.has(entry)),
      focusSelection: keepFocus(ui.focusSelection, (entry) => !removed.has(entry)),
      pathNode: null,
      ...(ui.termEdit && removed.has(ui.termEdit) ? { termEdit: null, glyphSel: [] } : {}),
    });
    actions.selectMany(created.map(({ object }) => object.id));
    actions.notify('info', `${BOOLEAN_OP_LABEL[op]}: ${created.length} ${created.length === 1 ? 'forma nueva' : 'formas nuevas'}.`);
    return true;
  },

  notify(kind: 'error' | 'info', text: string) {
    store.setUi({ notice: { kind, text } });
  },
};
