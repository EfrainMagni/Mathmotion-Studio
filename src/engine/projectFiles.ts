import { z } from 'zod';
import { MOVE_EASINGS, MOVE_LIMIT,
  INK_EMOTIONS, INK_PEEK_EDGES, INK_PEEK_SIDES, normalizeInk, type InkConfig,
  FOCUS_LIMITS, FOCUS_TARGETS_RE, FONT_IDS, INDICATE_STROKE_LIMITS, PLANE_3D_LIMITS, PLANE_SUB_ID, REVOLUTION_LIMITS, SHAPE_SUB_ID, shapeSubElementOf, SOLID_SUB_ID, planeSubElementOf, solidSubElementOf, sweepSpecOf, SAVED_GROUP_NAME_MAX, SCENE_BG_LIMITS, SFX_VOLUME_MAX, SHIFT3D_LIMIT, SOUND_IDS, parseFocusTargets, parseObjectIds, projectionSpecOf, pruneFocusClips, pruneGroupClips, shift3dSpecOf,
  pruneSavedGroups, migrateArcVector, type Obj2D, type Project, type TableData, type VectorGeometry,
} from '../types';
import { prepareSvg } from './svgImport';
import { INK_HEIGHT, INK_WIDTH, inkSvg } from './inkCharacter';
import { normalizePlane, planeSvg } from './cartesianPlane';
import { solidFaces, normalizeSolid, solidBoxSize, solidSvg } from './solids3d';
import { normalizeMarks, shapeSvg, supportsMarks } from './angles2d';
import { normalizeTable } from './mathTable';

const number = z.number();
const lineTip = z.enum(['none', 'stealth', 'right', 'triangle', 'open', 'circle']);
const vertex = z.object({ x: number, y: number });
const positive = number.positive();
const nonnegative = number.nonnegative();
const objectId = z.string().regex(/^o[1-9]\d*$/);
const targetId = z.string().regex(/^o[1-9]\d*(\.[1-9]\d*)?$/);
const clipId = z.string().regex(/^c[1-9]\d*$/);
const paint = z.string().refine((value) =>
  /^(none|currentColor|transparent|#[\da-f]{3,8}|rgba?\([\d\s.,%/+-]+\)|hsla?\([\d\s.,%/+-]+\))$/i.test(value));
const glyphStyle = z.object({ color: paint.optional(), scale: positive.optional(), opacity: number.min(0).max(1).optional() });
const term = z.object({
  id: z.string().regex(/^t[1-9]\d*$/), name: z.string().max(60), glyphs: z.array(z.int().nonnegative()).max(2000),
});
const hex = z.string().regex(/^#[\da-f]{3,8}$/i);
const planeItemId = z.string().regex(/^[a-z]{1,3}\d{1,6}$/);
const planeDash = z.enum(['solid', 'dashed', 'dotted']);
const planePlot = z.object({
  // `kind`: opcional (planos antiguos = `y_of_x`); `z_of_xy` es una superficie z = f(x, y).
  id: planeItemId, kind: z.enum(['y_of_x', 'z_of_xy', 'parametric_3d']).optional(), expression: z.string().max(200), color: hex, width: positive,
  xStart: number.optional(), xEnd: number.optional(),
  // Curva paramétrica 3D (opcional: archivos antiguos no la tienen); `normalizePlane` completa los valores por defecto.
  xExpr: z.string().max(200).optional(), yExpr: z.string().max(200).optional(), zExpr: z.string().max(200).optional(),
  tMin: number.optional(), tMax: number.optional(),
  // Estilo de trazo y halo: opcionales (proyectos antiguos); `normalizePlane` acota los rangos al abrir.
  strokeDash: planeDash.optional(), outlineColor: hex.optional(), outlineWidth: nonnegative.optional(),
  // Superficie z = f(x, y): opcionales; `normalizePlane` acota los rangos y aplica los valores por defecto retrocompatibles.
  surfaceOpacity: number.optional(), meshVisible: z.boolean().optional(), meshColor: hex.optional(), meshWidth: number.optional(),
  meshOpacity: number.optional(), resolution: number.optional(), colorMode: z.enum(['height-gradient', 'solid', 'checkerboard']).optional(),
  colorB: hex.optional(), borderVisible: z.boolean().optional(), borderColor: hex.optional(), borderWidth: number.optional(),
  borderOpacity: number.optional(), xRange: z.tuple([number, number]).optional(), yRange: z.tuple([number, number]).optional(),
  visible: z.boolean(),
});
const planePoint = z.object({
  id: planeItemId, x: number, y: number, z: number.optional(), color: hex, radius: positive,
  label: z.string().max(24).optional(), showGuideLines: z.boolean().optional(),
  // Contorno del punto y estilo de sus líneas guía: opcionales, con valores por defecto seguros.
  strokeColor: hex.optional(), strokeWidth: nonnegative.optional(),
  guideColor: hex.optional(), guideWidth: positive.optional(), guideDash: planeDash.optional(),
  visible: z.boolean(),
});
/** Campo vectorial `F = (P, Q, R)`: campos opcionales salvo id/expresiones; `normalizePlane` acota y completa al abrir. */
const planeVectorField = z.object({
  id: planeItemId, label: z.string().max(24).optional(), visible: z.boolean().optional(),
  exprX: z.string().max(200), exprY: z.string().max(200), exprZ: z.string().max(200).optional(),
  stepX: positive.optional(), stepY: positive.optional(), stepZ: positive.optional(), maxLength: positive.optional(),
  normalize: z.boolean().optional(), colorMode: z.enum(['magnitude', 'solid']).optional(), color: hex.optional(),
  palette: z.enum(['manim', 'plasma', 'viridis']).optional(), strokeWidth: positive.optional(), opacity: number.min(0).max(1).optional(),
});
/** Sólido de revolución: `normalizePlane` acota y completa al abrir. */
const planeRevolution = z.object({
  id: planeItemId, expression: z.string().max(200), uMin: number, uMax: number, axis: z.enum(['x', 'z']),
  color: hex, opacity: number.min(0).max(1), showProfile: z.boolean(), showRings: z.boolean(), showSlice: z.boolean(),
  slice: number, sliceColor: hex, visible: z.boolean(),
}).partial().required({ id: true, expression: true });
/** Plano cartesiano: todos los campos son opcionales; `normalizePlane` completa y sanea al abrir. */
const plane = z.object({
  width: positive, height: positive,
  xMin: number, xMax: number, xStep: positive, yMin: number, yMax: number, yStep: positive,
  subdivisions: z.int().min(1).max(10),
  showAxes: z.boolean(), axisColor: hex, axisWidth: nonnegative, arrowTips: z.enum(['both', 'positive', 'none']),
  showAxisLabels: z.boolean(), xLabel: z.string().max(12), yLabel: z.string().max(12),
  showGrid: z.boolean(), gridColor: hex, gridOpacity: number.min(0).max(1), gridWidth: nonnegative,
  showSubGrid: z.boolean(), subGridColor: hex, subGridOpacity: number.min(0).max(1), subGridWidth: nonnegative,
  showTicks: z.boolean(), tickLength: nonnegative, showNumbers: z.boolean(), numberColor: hex,
  numberSize: positive, showOriginZero: z.boolean(),
  plots: z.array(planePlot).max(50), points: z.array(planePoint).max(200),
  // Campos vectoriales 2D / 3D: opcionales (archivos antiguos no los tienen).
  vectorFields: z.array(planeVectorField).max(20),
  // Sólidos de revolución: opcionales (archivos antiguos no los tienen).
  revolutions: z.array(planeRevolution).max(8),
  // Modo 3D (ThreeDAxes): opcional; `normalizePlane` acota ángulos y rango Z y descarta lo que sea el valor por defecto.
  enable3D: z.boolean(), tiltAngle: number, yawAngle: number,
  zMin: number, zMax: number, zStep: positive, zLabel: z.string().max(12), zColor: hex,
}).partial();
/**
 * Tabla matemática: todos los campos son opcionales (compatibilidad); `normalizeTable` completa y sanea al abrir.
 * Las celdas son matrices de objetos parciales: cualquier clave ausente toma su valor por defecto.
 */
const tableCell = z.object({
  value: z.string().max(400), isLatex: z.boolean(),
  textColor: z.string().max(60), bgColor: z.string().max(60), align: z.enum(['left', 'center', 'right']),
}).partial();
const tableData = z.object({
  rows: z.int().min(1).max(15), cols: z.int().min(1).max(12),
  cells: z.array(z.array(tableCell).max(12)).max(15),
  hasHeaderRow: z.boolean(), hasHeaderCol: z.boolean(),
  headerBgColor: z.string().max(60), headerTextColor: z.string().max(60), textColor: z.string().max(60),
  stripedRows: z.boolean(), gridColor: z.string().max(60), gridWidth: number, outerBorder: z.boolean(),
  innerLines: z.enum(['all', 'horizontal', 'minimal']),
  cellPaddingX: number, cellPaddingY: number, fontSize: number, fontFamily: z.string().max(60), cornerRadius: number,
  stretchX: number, stretchY: number,
}).partial();
const baseObject = { id: objectId, name: z.string(), scale: positive, rotation: number };
// Sólido 3D (opcional: los archivos antiguos no lo tienen). `normalizeSolid` completa y recorta los valores.
const solid = z.object({
  type: z.enum(['box', 'cylinder', 'cone', 'sphere', 'pyramid']),
  w: positive.optional(), d: positive.optional(), h: positive.optional(), r: positive.optional(), sides: z.int().min(3).max(6).optional(),
  rotX: number.optional(), rotY: number.optional(), rotZ: number.optional(),
  fill: hex.optional(), fillOpacity: number.min(0).max(1).optional(), stroke: hex.optional(), strokeWidth: nonnegative.optional(),
  dashedHiddenEdges: z.boolean().optional(),
  angles: z.array(z.object({
    id: z.string().max(40), vertex: z.string().max(20), a: z.string().max(20), b: z.string().max(20),
    radius: positive, color: hex, width: positive, rightAngle: z.boolean().optional(),
    label: z.string().max(200), showValue: z.boolean(), offset: nonnegative,
  })).max(24).optional(),
  labels: z.array(z.object({ target: z.string().max(40), tex: z.string().max(200), offset: nonnegative })).max(60).optional(),
  labelSize: positive.optional(),
  faceColors: z.record(z.string().max(10), hex).optional(),
});
// Ángulos y etiquetas de figuras planas (opcionales: los archivos antiguos no los tienen).
const shapeMarks = z.object({
  angles: z.array(z.object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), vertex: z.int().min(0).max(19), mode: z.enum(['interior', 'exterior']),
    flip: z.boolean(), dashed: z.boolean(), extension: positive, radius: positive, color: hex, width: positive,
    rightAngle: z.boolean().optional(), label: z.string().max(200), showValue: z.boolean(), offset: nonnegative,
  })).max(24),
  labels: z.array(z.object({ target: z.string().regex(/^(side|vertex):\d{1,2}$/), tex: z.string().max(200), offset: nonnegative })).max(60),
  labelSize: positive, labelColor: hex,
});
const object2D = z.object({
  ...baseObject, kind: z.enum(['svg', 'formula']), sourceSvg: z.string(),
  vector: z.object({
    tool: z.enum(['rectangle', 'ellipse', 'line', 'arrow', 'text', 'polygon', 'pen', 'curve', 'arc']),
    reverseX: z.boolean().optional(), reverseY: z.boolean().optional(),
    tip: z.enum(['triangle', 'open', 'both', 'none']).optional(), text: z.string().optional(),
    startTip: lineTip.optional(), endTip: lineTip.optional(),
    tipScale: number.min(0.5).max(3).optional(), endpoints: z.tuple([vertex, vertex]).optional(),
    textStyle: z.object({
      // Cualquiera de las 11 familias del catálogo (Sans-Serif, Serif y Caligráficas).
      fontFamily: z.enum(FONT_IDS),
      fontWeight: z.union([z.literal(400), z.literal(600), z.literal(700)]), italic: z.boolean(),
      align: z.enum(['left', 'center', 'right']), letterSpacing: z.number().min(-50).max(200),
    }).optional(),
    vertices: z.array(vertex).min(3).max(20).optional(),
    // Trazados Bézier (pluma / curva suavizada): nodos con tipo y manejadores opcionales.
    nodes: z.array(z.object({
      x: number, y: number, type: z.enum(['corner', 'smooth']), in: vertex.optional(), out: vertex.optional(),
    })).min(2).max(4096).optional(),
    closed: z.boolean().optional(),
    // Arco / sector / segmento circular. La segunda forma es la de los archivos antiguos (se migra al abrir).
    arc: z.union([
      z.object({
        startAngle: number.min(0).max(360), sweepAngle: number.min(-360).max(360),
        arcMode: z.enum(['arc', 'sector', 'chord']), innerRadius: nonnegative,
      }),
      z.object({ startAngle: number.min(0).max(360), sweep: number.min(-360).max(360) }),
    ]).optional(),
    marks: shapeMarks.optional(),
  }).refine((vector) => vector.tool !== 'polygon' || !!vector.vertices)
    .refine((vector) => (vector.tool !== 'pen' && vector.tool !== 'curve') || !!vector.nodes)
    .refine((vector) => vector.tool !== 'arc' || !!vector.arc).optional(),
  plane: plane.optional(),
  tableData: tableData.optional(),
  solid: solid.optional(),
  // Personaje Ink (opcional). `normalizeInk` completa y recorta cada campo al abrir.
  ink: z.record(z.string(), z.unknown()).optional(),
  x: number, y: number, bw: positive, bh: positive, tex: z.string().optional(),
  glyphStyles: z.record(z.string().regex(/^\d+$/), glyphStyle).optional(), terms: z.array(term).optional(),
});
/** Compatibilidad: los archivos antiguos pueden traer objetos 3D; se leen solo para descartarlos. */
const legacyObject3D = z.object({ id: objectId, kind: z.literal('shape3d') });
const gradientStop = z.object({ id: z.string().min(1).max(40), offset: number.min(0).max(100), color: paint });
const fillGradient = z.object({
  mode: z.enum(['solid', 'linear', 'radial']), angle: number.min(0).max(360),
  stops: z.array(gradientStop).min(2).max(16),
});
const style = z.object({
  fill: paint.optional(), fillGradient: fillGradient.optional(), stroke: paint.optional(), strokeWidth: nonnegative.optional(),
  lineStyle: z.enum(['solid', 'dashed', 'dotted']).optional(),
  dashGap: positive.optional(), lineCap: z.enum(['butt', 'round']).optional(),
  lineJoin: z.enum(['miter', 'round']).optional(), fillOpacity: number.min(0).max(1).optional(),
  opacity: number.min(0).max(1).optional(),
  vertices: z.array(vertex).min(2).max(2048).optional(),
  scale: positive.optional(), tx: number.optional(), ty: number.optional(),
});
const objectIdList = z.string().max(20000).regex(/^o[1-9]\d*(,o[1-9]\d*)*$/);
const parameters = z.record(z.string(), z.union([number, z.string(), z.boolean()])).superRefine((input, ctx) => {
  if (
    (input.color !== undefined && !paint.safeParse(input.color).success) ||
    (input.targetFillColor !== undefined && !paint.safeParse(input.targetFillColor).success) ||
    (input.targetStrokeColor !== undefined && !paint.safeParse(input.targetStrokeColor).success) ||
    (input.revertOnEnd !== undefined && typeof input.revertOnEnd !== 'boolean') ||
    (input.targetStrokeWidth !== undefined && (typeof input.targetStrokeWidth !== 'number' || input.targetStrokeWidth < 0 || input.targetStrokeWidth > 20)) ||
    (input.targetFillOpacity !== undefined && (typeof input.targetFillOpacity !== 'number' || input.targetFillOpacity < 0 || input.targetFillOpacity > 1)) ||
    (input.axis !== undefined && input.axis !== 'x' && input.axis !== 'y' && input.axis !== 'z') ||
    (input.to !== undefined && !objectId.safeParse(input.to).success) ||
    (input.term !== undefined && !/^t[1-9]\d*$/.test(String(input.term))) ||
    (input.toTerm !== undefined && !/^t[1-9]\d*$/.test(String(input.toTerm))) ||
    (input.glyphs !== undefined && !/^[\d,\s-]*$/.test(String(input.glyphs))) ||
    (input.subElementId !== undefined && !PLANE_SUB_ID.test(String(input.subElementId)) && !SOLID_SUB_ID.test(String(input.subElementId)) && !SHAPE_SUB_ID.test(String(input.subElementId))) ||
    // Desplazamiento 3D: `dx`/`dy`/`dz` numéricos y acotados.
    (['dx', 'dy', 'dz'] as const).some((key) => input[key] !== undefined &&
      (typeof input[key] !== 'number' || Math.abs(input[key] as number) > SHIFT3D_LIMIT)) ||
    // Barrido de sección: extremos numéricos y acotados.
    (['sliceFrom', 'sliceTo'] as const).some((key) => input[key] !== undefined &&
      (typeof input[key] !== 'number' || Math.abs(input[key] as number) > REVOLUTION_LIMITS.u)) ||
    // Transformación de grupo: listas de ids de objeto raíz separadas por comas.
    (input.sourceObjectIds !== undefined && !objectIdList.safeParse(input.sourceObjectIds).success) ||
    (input.targetObjectIds !== undefined && !objectIdList.safeParse(input.targetObjectIds).success) ||
    (input.keepSource !== undefined && typeof input.keepSource !== 'boolean') ||
    // Enfoque / Spotlight: objetivos `"o1:3,4;o2:3,4;o3"` y controles dentro de sus rangos.
    (input.targets !== undefined && (typeof input.targets !== 'string' || input.targets.length > 20000 || !FOCUS_TARGETS_RE.test(input.targets))) ||
    (input.dimOpacity !== undefined && (typeof input.dimOpacity !== 'number' ||
      input.dimOpacity < FOCUS_LIMITS.dimOpacity.min || input.dimOpacity > FOCUS_LIMITS.dimOpacity.max)) ||
    (input.pulseScale !== undefined && (typeof input.pulseScale !== 'number' ||
      input.pulseScale < FOCUS_LIMITS.pulseScale.min || input.pulseScale > FOCUS_LIMITS.pulseScale.max)) ||
    // Resaltado de tabla: alcance, índices (base 0) y valores dentro de sus rangos; el color ya se valida arriba.
    (input.tableHighlightScope !== undefined && input.tableHighlightScope !== 'cell' && input.tableHighlightScope !== 'row' && input.tableHighlightScope !== 'col') ||
    (['tableRow', 'tableCol'] as const).some((key) => input[key] !== undefined &&
      (typeof input[key] !== 'number' || !Number.isInteger(input[key]) || (input[key] as number) < 0 || (input[key] as number) > 14)) ||
    (input.highlightFillOpacity !== undefined && (typeof input.highlightFillOpacity !== 'number' ||
      input.highlightFillOpacity < 0 || input.highlightFillOpacity > 1)) ||
    (input.highlightStrokeWidth !== undefined && (typeof input.highlightStrokeWidth !== 'number' ||
      input.highlightStrokeWidth < 0 || input.highlightStrokeWidth > 20)) ||
    (input.highlightColor !== undefined && !paint.safeParse(input.highlightColor).success) ||
    (input.useHighlightColor !== undefined && typeof input.useHighlightColor !== 'boolean') ||
    // Revelado progresivo de tabla: eje fila/columna, índice base 0 (máx. 15 filas / 12 columnas) y trazo de línea.
    (input.revealAxis !== undefined && input.revealAxis !== 'row' && input.revealAxis !== 'col') ||
    (input.revealIndex !== undefined && (typeof input.revealIndex !== 'number' || !Number.isInteger(input.revealIndex) || input.revealIndex < 0 || input.revealIndex > 14)) ||
    (input.revealWithLine !== undefined && typeof input.revealWithLine !== 'boolean') ||
    // Contorno de Enfoque / Spotlight: interruptor, color y grosor (px, 0–20).
    (input.useStrokeColor !== undefined && typeof input.useStrokeColor !== 'boolean') ||
    (input.highlightStrokeColor !== undefined && !paint.safeParse(input.highlightStrokeColor).success) ||
    (input.highlightStrokeWidth !== undefined && (typeof input.highlightStrokeWidth !== 'number' ||
      input.highlightStrokeWidth < FOCUS_LIMITS.highlightStrokeWidth.min || input.highlightStrokeWidth > FOCUS_LIMITS.highlightStrokeWidth.max)) ||
    // Indicate: relleno activable y contorno propio (color + grosor en px, 0–20).
    (input.useFill !== undefined && typeof input.useFill !== 'boolean') ||
    (input.strokeColor !== undefined && !paint.safeParse(input.strokeColor).success) ||
    (input.strokeWidth !== undefined && (typeof input.strokeWidth !== 'number' ||
      input.strokeWidth < INDICATE_STROKE_LIMITS.min || input.strokeWidth > INDICATE_STROKE_LIMITS.max)) ||
    // Cámara 3D: inclinación objetivo (0–90°), rotación objetivo (−180–180°) y regreso a la vista 2D.
    (input.targetTilt !== undefined && (typeof input.targetTilt !== 'number' ||
      input.targetTilt < PLANE_3D_LIMITS.tilt.min || input.targetTilt > PLANE_3D_LIMITS.tilt.max)) ||
    (input.targetYaw !== undefined && (typeof input.targetYaw !== 'number' ||
      input.targetYaw < PLANE_3D_LIMITS.yaw.min || input.targetYaw > PLANE_3D_LIMITS.yaw.max)) ||
    (input.returnTo2D !== undefined && typeof input.returnTo2D !== 'boolean') ||
    // Gestos de Ink.
    (input.gesture !== undefined && input.gesture !== 'peek' && !INK_EMOTIONS.some((e) => e.id === input.gesture)) ||
    (input.peekSide !== undefined && !INK_PEEK_SIDES.some((e) => e.id === input.peekSide)) ||
    (input.peekEdge !== undefined && !INK_PEEK_EDGES.some((e) => e.id === input.peekEdge)) ||
    (input.peekObject !== undefined && input.peekObject !== '' && !objectId.safeParse(input.peekObject).success) ||
    (input.peekAmount !== undefined && typeof input.peekAmount !== 'number')
  ) ctx.addIssue({ code: 'custom', message: 'Parámetros de animación no válidos.' });
});
// Catálogo completo de efectos (los 4 originales siguen siendo válidos: los proyectos antiguos abren igual).
const sound = z.enum(SOUND_IDS);
const sfxClip = z.object({
  id: z.string().regex(/^s[1-9]\d*$/), sound, start: nonnegative, duration: positive.max(60),
  volume: number.min(0).max(SFX_VOLUME_MAX),
});
const voice = z.object({
  name: z.string(), start: nonnegative, duration: positive, volume: number.min(0).max(1.5),
});
const voiceFile = voice.extend({ mime: z.string(), base64: z.base64() });
const project = z.object({
  format: z.enum(['9:16', '16:9']),
  background: z.enum(['board', 'grid', 'light']),
  // Plantilla de fondo (opcional: los archivos antiguos no la tienen y usan `background`).
  sceneBackground: z.object({
    type: z.enum(['solid', 'grid-dots', 'isometric-dots']),
    bgColor: hex,
    lineColor: hex,
    opacity: number.min(SCENE_BG_LIMITS.opacity.min).max(SCENE_BG_LIMITS.opacity.max),
    cellSize: number.min(SCENE_BG_LIMITS.cellSize.min).max(SCENE_BG_LIMITS.cellSize.max),
    dotRadius: number.min(SCENE_BG_LIMITS.dotRadius.min).max(SCENE_BG_LIMITS.dotRadius.max),
  }).optional(),
  objects: z.array(z.union([object2D, legacyObject3D])),
  styles: z.record(targetId, style),
  clips: z.array(z.object({
    id: clipId, targetId, type: z.enum([
      'draw', 'radar', 'glow', 'appear', 'rotate', 'orbit', // 'orbit' es legado 3D: se descarta al abrir
      'indicate', 'circumscribe', 'focus', 'transform', 'transformMatch', 'colorChange', 'groupTransform', 'disappear', 'camera3d', 'projectCurve3d', 'shift3d', 'highlightTable', 'revealTableStep', 'rotate3d', 'sweepSlice', 'move', 'inkGesture',
    ]),
    start: nonnegative, duration: positive, sound: sound.nullable(),
    parameters,
  }).refine((clip) => clip.parameters.targets === undefined || clip.type === 'focus', { message: 'Objetivos de enfoque en un clip que no es Focus.' })
    .refine((clip) => clip.type !== 'disappear' || clip.parameters.mode === undefined || clip.parameters.mode === 'fade' || clip.parameters.mode === 'shrink',
    { message: 'Modo de salida no válido.' })
    // Mover / Trasladar: sobre un objeto completo, con destino numérico y curva conocida.
    .refine((clip) => clip.type !== 'move' || (!clip.targetId.includes('.')
      && [clip.parameters.toX, clip.parameters.toY].every((v) => typeof v === 'number' && Math.abs(v) <= MOVE_LIMIT)
      && MOVE_EASINGS.some((e) => e.id === clip.parameters.easing)), { message: 'Clip «Mover» no válido.' })
    // Cámara 3D: solo sobre el objeto raíz (un plano cartesiano) y con ángulos dentro de sus límites.
    .refine((clip) => clip.type !== 'camera3d' || !clip.targetId.includes('.'), { message: 'La cámara 3D se aplica a un plano completo.' })
    .refine((clip) => clip.type !== 'projectCurve3d' || !clip.targetId.includes('.'), { message: 'La proyección de curva se aplica a un plano completo.' })
    // Partes de un sólido, apuntando al sólido completo. Ángulos y etiquetas: Create, FadeIn e Indicate; caras:
    // FadeIn, Indicate y Cambiar Color.
    .refine((clip) => {
      const sub = solidSubElementOf(clip);
      if (!sub) return true;
      const own = sub.kind === 'face' ? 'colorChange' : 'draw';
      return !clip.targetId.includes('.') && (clip.type === own || clip.type === 'appear' || clip.type === 'indicate');
    }, { message: 'Animación de ángulo, etiqueta o cara no válida.' })
    .refine((clip) => !shapeSubElementOf(clip) || (!clip.targetId.includes('.') && ['draw', 'appear', 'indicate'].includes(clip.type)),
      { message: 'Animación de ángulo o etiqueta 2D no válida.' })
    // Desplazamiento 3D: sobre un plano completo y apuntando a `plot:<id>` o `point:<id>`.
    .refine((clip) => clip.type !== 'shift3d' || (!clip.targetId.includes('.') && /^(plot|point):/.test(String(clip.parameters.subElementId ?? ''))),
    { message: 'El desplazamiento 3D se aplica a una gráfica o un punto de un plano.' })
    // Barrido de sección: sobre un plano completo y apuntando a `rev-slice:<id>` (que no admite otros clips).
    .refine((clip) => (clip.type === 'sweepSlice') === String(clip.parameters.subElementId ?? '').startsWith('rev-slice:')
      && (clip.type !== 'sweepSlice' || (!clip.targetId.includes('.') && sweepSpecOf(clip) !== null)),
    { message: 'El barrido de sección se aplica al disco de un sólido de revolución.' })),
  // Grupos guardados con etiqueta (opcional: los archivos antiguos no los tienen).
  savedGroups: z.array(z.object({
    id: z.string().regex(/^g[1-9]\d*$/),
    name: z.string().trim().min(1).max(SAVED_GROUP_NAME_MAX),
    objectIds: z.array(objectId).max(5000),
  })).max(500).optional(),
  // Efectos de sonido sueltos de la pista «Efectos» (opcional: los archivos antiguos no los tienen).
  sfx: z.array(sfxClip).max(2000).optional(),
  // `camera` (3D) de archivos antiguos se ignora: zod descarta las claves desconocidas.
  counters: z.object({ obj: z.int().nonnegative(), clip: z.int().nonnegative() }),
});
const projectFile = z.object({
  version: z.literal(1),
  project: project.extend({ voice: voiceFile.nullable() }),
});

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.readAsDataURL(blob);
  });
}

export async function serializeProject(p: Project): Promise<string> {
  const objects = p.objects.map(({ markup, ...rest }) => rest);
  let track: z.infer<typeof voiceFile> | null = null;
  if (p.voice) {
    const { source, ...metadata } = p.voice;
    track = { ...metadata, mime: source.type, base64: await toBase64(source) };
  }
  return JSON.stringify({ version: 1, project: { ...p, objects, voice: track } });
}

export function parseProject(text: string): Project {
  const result = projectFile.safeParse(JSON.parse(text));
  if (!result.success) throw new Error('El archivo no es un proyecto MathMotion válido de la versión 1.');
  const data = result.data.project;
  // Proyecto 100% 2D: se ignoran objetos 3D, clips de cámara y todo lo que dependa de ellos.
  const dropped = new Set(data.objects.filter((object) => object.kind === 'shape3d').map((object) => object.id));
  const owner = (id: string) => id.split('.')[0];
  const p = {
    ...data,
    styles: Object.fromEntries(Object.entries(data.styles).filter(([id]) => !dropped.has(owner(id)))),
    clips: data.clips.filter((clip) =>
      clip.type !== 'orbit' && (clip.type === 'groupTransform' || (clip.type === 'focus' && clip.parameters.targets !== undefined)
        || !dropped.has(owner(clip.targetId)))
      && !dropped.has(String(clip.parameters.to ?? ''))),
  };
  const objects = data.objects.flatMap((entry): Obj2D[] => {
    if (entry.kind === 'shape3d') return [];
    // Tras `migrateArcVector` el arco ya tiene la forma actual.
    const { ink: rawInk, ...rest } = entry;
    const object = (rest.vector ? { ...rest, vector: migrateArcVector(rest.vector) as VectorGeometry } : rest) as
      Omit<typeof rest, 'vector'> & { vector?: VectorGeometry };
    if (rawInk) {
      // El SVG de Ink se regenera siempre desde su configuración (saneada).
      const ink = normalizeInk(rawInk as Partial<InkConfig>);
      const markup = inkSvg(object.id, ink);
      return [{ ...object, vector: undefined, plane: undefined, tableData: undefined, solid: undefined, ink, sourceSvg: markup, markup, bw: INK_WIDTH, bh: INK_HEIGHT }];
    }
    if (object.plane) {
      // El SVG de un plano se regenera siempre desde su geometría (saneada).
      const plane = normalizePlane(object.plane);
      const sourceSvg = planeSvg(plane);
      // Un plano nunca lleva tabla: se descarta el `tableData` crudo del esquema (no es un `TableData` saneado).
      return [{ ...object, plane, tableData: undefined, solid: undefined, sourceSvg, bw: plane.width, bh: plane.height, markup: prepareSvg(sourceSvg, object.id).markup }];
    }
    if (object.solid) {
      // El SVG de un sólido se regenera siempre desde su geometría (saneada).
      const geometry = normalizeSolid(object.solid);
      const sourceSvg = solidSvg(geometry);
      const size = solidBoxSize(geometry);
      return [{ ...object, plane: undefined, tableData: undefined, solid: geometry, sourceSvg, bw: size, bh: size, markup: prepareSvg(sourceSvg, object.id).markup }];
    }
    if (object.tableData) {
      // Tabla: se sanean los datos; el SVG guardado ya incluye las fórmulas LaTeX compuestas (no hace falta MathJax al abrir).
      const tableData = normalizeTable(object.tableData as Partial<TableData>);
      const { markup } = prepareSvg(object.sourceSvg, object.id);
      return [{ ...object, plane: undefined, tableData, solid: undefined, markup }];
    }
    if (object.vector?.marks && supportsMarks(object.vector)) {
      // Figura con ángulos o etiquetas: el SVG se regenera desde su geometría.
      const vector = { ...object.vector, marks: normalizeMarks(object.vector.marks) };
      const sourceSvg = shapeSvg(vector, object.bw, object.bh, object.rotation);
      return [{ ...object, plane: undefined, tableData: undefined, solid: undefined, vector, sourceSvg, markup: prepareSvg(sourceSvg, object.id).markup }];
    }
    // El archivo nunca se monta directamente. Se reconstruyen los mismos IDs de nodo.
    const { markup } = prepareSvg(object.sourceSvg, object.id);
    return [{ ...object, plane: undefined, tableData: undefined, solid: undefined, markup }];
  });
  const targets = new Set(objects.map((object) => object.id));
  // Gestos: solo sobre un Ink.
  const inkIds = new Set(objects.filter((object) => object.ink).map((object) => object.id));
  p.clips = p.clips.filter((clip) => clip.type !== 'inkGesture' || inkIds.has(clip.targetId));
  // Un clip de cámara 3D solo tiene sentido sobre un plano cartesiano: sobre otro objeto se descarta.
  const planeIds = new Set(objects.filter((object) => object.plane).map((object) => object.id));
  p.clips = p.clips.filter((clip) => clip.type !== 'camera3d' || planeIds.has(clip.targetId));
  // Rotación 3D: solo sobre un sólido.
  const solidIds = new Set(objects.filter((object) => object.solid).map((object) => object.id));
  p.clips = p.clips.filter((clip) => clip.type !== 'rotate3d' || solidIds.has(clip.targetId));
  // Ángulos, etiquetas y caras: solo sobre un sólido; los de un ángulo (su id se reutiliza) o cara que ya no existe se
  // descartan.
  p.clips = p.clips.filter((clip) => {
    const sub = solidSubElementOf(clip);
    if (!sub) return true;
    const solid = objects.find((object) => object.id === clip.targetId)?.solid;
    if (!solid) return false;
    if (sub.kind === 'face') return solidFaces(solid).some((face) => face.id === sub.id);
    return sub.kind === 'label' || !!solid.angles?.some((angle) => angle.id === sub.id);
  });
  // Ángulos y etiquetas 2D: solo sobre una figura que los admita; los de un ángulo que ya no existe se descartan.
  p.clips = p.clips.filter((clip) => {
    const sub = shapeSubElementOf(clip);
    if (!sub) return true;
    const vector = objects.find((object) => object.id === clip.targetId)?.vector;
    if (!vector || !supportsMarks(vector as VectorGeometry)) return false;
    return sub.kind === 'label' || !!vector.marks?.angles.some((angle) => angle.id === sub.id);
  });
  // Desplazamiento 3D: solo sobre un plano cuyo sub-elemento (gráfica o punto) exista.
  p.clips = p.clips.filter((clip) => {
    if (clip.type !== 'shift3d') return true;
    const spec = shift3dSpecOf(clip);
    const plane = objects.find((object) => object.id === clip.targetId)?.plane;
    return !!spec && !!plane && (spec.key.startsWith('plot:')
      ? !!plane.plots?.some((plot) => `plot:${plot.id}` === spec.key)
      : !!plane.points?.some((point) => `point:${point.id}` === spec.key));
  });
  // Sólidos de revolución y sus discos: se descartan los clips cuyo sólido ya no existe.
  p.clips = p.clips.filter((clip) => {
    const sub = planeSubElementOf(clip);
    if (sub?.kind !== 'rev' && sub?.kind !== 'rev-slice') return true;
    const owner = objects.find((object) => object.id === clip.targetId.split('.')[0]);
    return !!owner?.plane?.revolutions?.some((solid) => solid.id === sub.id);
  });
  // Proyección de curva 3D: solo sobre un plano que tenga la curva paramétrica de origen y un plano destino válido.
  p.clips = p.clips.filter((clip) => {
    if (clip.type !== 'projectCurve3d') return true;
    const spec = projectionSpecOf(clip.parameters);
    const owner = objects.find((object) => object.id === clip.targetId);
    return !!spec && !!owner?.plane?.plots?.some((plot) => plot.id === spec.plotId && plot.kind === 'parametric_3d');
  });
  // Transformaciones de grupo: ambas listas deben existir y referirse a objetos del archivo; los objetos 3D
  // descartados se quitan de las listas (y el clip desaparece si un grupo queda vacío).
  if (p.clips.some((clip) => clip.type === 'groupTransform' && (
    !parseObjectIds(clip.parameters.sourceObjectIds).length || !parseObjectIds(clip.parameters.targetObjectIds).length ||
    [...parseObjectIds(clip.parameters.sourceObjectIds), ...parseObjectIds(clip.parameters.targetObjectIds)]
      .some((id) => !targets.has(id) && !dropped.has(id))
  ))) throw new Error('El archivo contiene una transformación de grupo con objetos inexistentes.');
  // Enfoque / Spotlight: todos sus objetivos deben existir (los objetos 3D descartados se quitan después).
  if (p.clips.some((clip) => clip.type === 'focus' && clip.parameters.targets !== undefined && (
    !parseFocusTargets(clip.parameters.targets).length ||
    parseFocusTargets(clip.parameters.targets).some((entry) => !targets.has(entry.objectId) && !dropped.has(entry.objectId))
  ))) throw new Error('El archivo contiene un enfoque con objetos inexistentes.');
  // Grupos guardados: ids únicos; se quitan los miembros inexistentes (o 3D descartados) y los grupos vacíos.
  if (p.savedGroups && new Set(p.savedGroups.map((group) => group.id)).size !== p.savedGroups.length) {
    throw new Error('El archivo contiene grupos guardados con identificadores repetidos.');
  }
  const savedGroups = pruneSavedGroups(p.savedGroups, (id) => targets.has(id));
  p.savedGroups = savedGroups?.length ? savedGroups : undefined;
  const droppedIds = new Set([...dropped].map(String));
  p.clips = pruneFocusClips(pruneGroupClips(p.clips as Project['clips'], droppedIds), droppedIds) as typeof p.clips;
  const clipIds = new Set(p.clips.map((clip) => clip.id));
  if (
    targets.size !== objects.length || clipIds.size !== p.clips.length ||
    objects.some(({ id }) => Number(id.slice(1)) > p.counters.obj) ||
    p.clips.some(({ id }) => Number(id.slice(1)) > p.counters.clip) ||
    [...Object.keys(p.styles), ...p.clips.map((clip) => clip.targetId)]
      .some((id) => !targets.has(id.split('.')[0]))
  ) throw new Error('El archivo contiene identificadores de escena inconsistentes.');

  if (p.sfx && new Set(p.sfx.map((s) => s.id)).size !== p.sfx.length) {
    throw new Error('El archivo contiene efectos de sonido con identificadores repetidos.');
  }
  p.sfx = p.sfx?.length ? p.sfx : undefined;

  let track: Project['voice'] = null;
  if (p.voice) {
    const { base64, mime, ...metadata } = p.voice;
    const bytes = Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0));
    track = { ...metadata, source: new Blob([bytes], { type: mime }) };
  }
  return { ...p, clips: p.clips as Project['clips'], objects, voice: track };
}
