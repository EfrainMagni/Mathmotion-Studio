import { inkShapes, peekAt } from './inkCharacter';
import { inkGestureOf, normalizeInk, ARC_FILL_OPACITY, centeredToStage, moveSpecOf, stageToCentered,
  DEFAULT_GUIDE_WIDTH, SCENE_GRID_LINE_WIDTH, STAGE_SIZES, disappearModeOf, focusSpecOf, groupTransformOf, isEntranceClip, isPathTool, planeSubElementOf, projectionSpecOf, resolveSceneBackground, solidSubElementOf, shapeSubElementOf,
  sceneBackgroundGeometry, sceneDuration, sweepSpecOf, type PlaneRevolution, cameraSpecOf, planeIs3D, tableHighlightOf, tableRevealOf, rotate3dSpecOf, VECTOR_FIELD_PALETTES, type Clip, type TableData, type TableRevealSpec, type NodeStyle, type Obj2D, type PlaneDash, type PlaneGeometry, type PlanePlot, type PlaneSubKind, type Project, type SceneObject, type VectorFieldConfig,
} from '../types';
import { svgWithVertices } from './vertices';
import { hasMarks, shapeAnnotations, shapeVertices, type ShapeAngleMark } from './angles2d';
import { cellTex } from './mathTable';
import { REVOLUTION_RES, dashPattern, expressionToPython, expressionToPython2, expressionToPython3, formatPlaneNumber, normalizePlane, parametricToPython, resolveSurface, surfacePalette, vectorFieldSamples, zAxisOf } from './cartesianPlane';
import { RIGHT_ANGLE_SIDE, solidAnglesAt, solidAnnotations, solidFaces, solidLatexFailed, solidMesh, solidPolyhedron } from './solids3d';
import { clipGlyphs, directedGlyphClips, directedTargets, entranceScope, findGlyphElements, glyphRuns } from './glyphs';
import { VECTOR_FILL, VECTOR_STROKE, VECTOR_STROKE_WIDTH, arcAsPath, arcCircle, arcHasTips, arcInnerRadius, arcSweep, isLinearVector, pathBody } from './vector';

const n = (value: number) => Number(value.toFixed(7)).toString();
const quoted = (value: string) => JSON.stringify(value);
const point = (x: number, y: number) => `np.array([${n(x)}, ${n(y)}, 0.0])`;
const FRAME_HEIGHT = 8;

function stagePoint(object: Obj2D, width: number, height: number) {
  const unit = FRAME_HEIGHT / height;
  return point((object.x - width / 2) * unit, (height / 2 - object.y) * unit);
}

function cssColor(value: string | undefined) {
  if (!value || value === 'none' || value === 'currentColor' || value === 'transparent') return undefined;
  if (/^#[\da-f]{3,8}$/i.test(value)) {
    const hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) return '#' + [...hex.slice(0, 3)].map((char) => char + char).join('');
    if (hex.length === 6 || hex.length === 8) return '#' + hex.slice(0, 6);
  }
  const rgb = value.match(/^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)(?:[, /]+[\d.]+)?\s*\)$/);
  if (rgb) return '#' + rgb.slice(1, 4).map((channel) => Math.min(255, Number(channel)).toString(16).padStart(2, '0')).join('');
  return undefined;
}

/** `Arc`, `Sector` o `AnnularSector` con centro en el origen (Manim también mide los ángulos en sentido antihorario). */
function arcConstructor(object: Obj2D, unit: number) {
  const arc = object.vector!.arc!;
  const radius = arcCircle(object.bw, object.bh).r;
  const inner = arcInnerRadius(arc, radius);
  const sweep = arcSweep(arc.sweepAngle);
  if (!sweep) return 'VMobject()';
  const angles = `start_angle=${n(arc.startAngle)} * DEGREES, angle=${n(sweep)} * DEGREES`;
  const radii = `inner_radius=${n(inner * unit)}, outer_radius=${n(radius * unit)}`;
  // Vuelta completa: `Sector` dejaría un radio dibujado en la unión.
  if (Math.abs(sweep) === 360 && arc.arcMode !== 'arc') return inner > 0 ? `Annulus(${radii})` : `Circle(radius=${n(radius * unit)})`;
  if (arc.arcMode !== 'sector') return `Arc(radius=${n(radius * unit)}, ${angles})`;
  return inner > 0 ? `AnnularSector(${radii}, ${angles})` : `Sector(radius=${n(radius * unit)}, ${angles})`;
}

function vectorConstructor(object: Obj2D, unit: number) {
  const vector = object.vector!;
  const w = object.bw * unit;
  const h = object.bh * unit;
  if (vector.tool === 'polygon') {
    const vertices = vector.vertices!.map(({ x, y }) => point((x - object.bw / 2) * unit, (object.bh / 2 - y) * unit));
    return `Polygon(${vertices.join(', ')})`;
  }
  if (vector.tool === 'rectangle') return `Rectangle(width=${n(w)}, height=${n(h)})`;
  if (vector.tool === 'ellipse') {
    return Math.abs(w - h) < 0.00001 ? `Circle(radius=${n(w / 2)})` : `Ellipse(width=${n(w)}, height=${n(h)})`;
  }
  if (vector.tool === 'text') {
    // Tipografía del catálogo (11 familias): Manim usa Pango, así que la fuente debe estar instalada en el sistema.
    const style = vector.textStyle;
    const font = style ? [`font=${quoted(style.fontFamily)}`, style.fontWeight === 700 ? 'weight=BOLD' : style.fontWeight === 600 ? 'weight=SEMIBOLD' : null,
      style.italic ? 'slant=ITALIC' : null].filter(Boolean) : [];
    return `Text(${[quoted(vector.text?.trim() ? vector.text : ' '), ...font].join(', ')})`;
  }
  if (isPathTool(vector.tool) || arcHasTips(vector)) return 'VMobject()';
  if (vector.tool === 'arc') return arcConstructor(object, unit);
  // Extremos editados con Selección Directa: se exportan tal cual, relativos al centro de la caja.
  if (vector.endpoints) {
    const ends = vector.endpoints.map(({ x, y }) => point((x - object.bw / 2) * unit, (object.bh / 2 - y) * unit));
    return `Line(${ends.join(', ')})`;
  }
  const dx = object.bw <= 1 ? 0 : (vector.reverseX ? -w : w) / 2;
  const dy = object.bh <= 1 ? 0 : (vector.reverseY ? h : -h) / 2;
  return `Line(${point(-dx, -dy)}, ${point(dx, dy)})`;
}

/**
 * Indexación de glifos en Manim. Si la fórmula es «simple» (un glifo por carácter) se construye
 * con una parte de MathTex por glifo: `eq[5]` es el glifo 5 y TransformMatchingTex empareja símbolos
 * iguales. En otro caso es un único MathTex y los glifos cuelgan de `eq[0]` (índices aproximados).
 */
interface TexInfo {
  tokens: string[] | null;
  count: number;
}

const SIMPLE_TEX = /^[A-Za-z0-9+\-=<>()[\]|,.;:!/*\s]+$/;

function texInfo(object: Obj2D): TexInfo {
  let count = 0;
  if (typeof DOMParser !== 'undefined') {
    try {
      count = findGlyphElements(new DOMParser().parseFromString(object.sourceSvg, 'image/svg+xml').documentElement).length;
    } catch {
      count = 0;
    }
  }
  const tex = object.tex ?? '';
  if (SIMPLE_TEX.test(tex)) {
    const tokens = [...tex.replace(/\s+/g, '')];
    if (tokens.length === count) return { tokens, count };
  }
  return { tokens: null, count };
}

function glyphGroup(name: string, info: TexInfo, indices: number[]): string | null {
  const base = info.tokens ? name : `${name}[0]`;
  const refs = glyphRuns(indices.filter((index) => index < info.count))
    .map(([a, b]) => (a === b ? `${base}[${a}]` : `${base}[${a}:${b + 1}]`));
  if (!refs.length) return null;
  return refs.length === 1 ? refs[0] : `VGroup(${refs.join(', ')})`;
}

/** Expresión Python del alcance de un clip: toda la ecuación, un término o glifos sueltos. */
function selectionCode(object: Obj2D, params: Clip['parameters'], info: TexInfo): string {
  const indices = clipGlyphs(object, params);
  if (!indices) return object.id;
  const term = typeof params.term === 'string' ? object.terms?.find((entry) => entry.id === params.term) : undefined;
  if (term && glyphGroup(object.id, info, term.glyphs)) return `${object.id}_${term.id}`;
  return glyphGroup(object.id, info, indices) ?? object.id;
}

/** Estilos por glifo y términos con nombre, como `eq[0:2].set_color(...)`. */
function glyphCommands(object: Obj2D, info: TexInfo) {
  const commands: string[] = [];
  const groups = new Map<string, { indices: number[]; style: NonNullable<Obj2D['glyphStyles']>[string] }>();
  for (const [key, style] of Object.entries(object.glyphStyles ?? {})) {
    const id = JSON.stringify(style);
    const group = groups.get(id) ?? { indices: [], style };
    group.indices.push(Number(key));
    groups.set(id, group);
  }
  for (const { indices, style } of groups.values()) {
    const ref = glyphGroup(object.id, info, indices);
    if (!ref) continue;
    const color = cssColor(style.color);
    if (color) commands.push(`${ref}.set_color(${quoted(color)})`);
    if (style.opacity !== undefined && style.opacity !== 1) commands.push(`${ref}.set_opacity(${n(style.opacity)})`);
    if (style.scale !== undefined && style.scale !== 1) commands.push(`${ref}.scale(${n(style.scale)})`);
  }
  for (const term of object.terms ?? []) {
    const ref = glyphGroup(object.id, info, term.glyphs);
    if (ref) commands.push(`${object.id}_${term.id} = ${ref}  # término ${quoted(term.name.replace(/[\r\n]+/g, ' '))}`);
  }
  return commands;
}

/** Trazados Bézier (pluma / curva) y arcos: puntos de control cúbicos y polígonos de las puntas (coordenadas Manim). */
function pathCode(object: Obj2D, unit: number, strokeWidth: number) {
  const vector = object.vector!;
  const geometry = vector.tool === 'arc' ? arcAsPath(vector, object.bw, object.bh) : vector;
  const { segments, start, end } = pathBody(geometry, strokeWidth > 0 ? strokeWidth : 1);
  const local = (x: number, y: number) => `[${n((x - object.bw / 2) * unit)}, ${n((object.bh / 2 - y) * unit)}, 0.0]`;
  const points = segments.flatMap((segment) => segment.map(({ x, y }) => local(x, y)));
  const tip = (polygon: string | null) => polygon
    ? polygon.trim().split(/\s+/).map((pair) => pair.split(',').map(Number)).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
      .map(([x, y]) => `np.array(${local(x, y)})`)
    : null;
  return { points: points.length ? `np.array([${points.join(', ')}])` : null, tips: [tip(start), tip(end)].filter((list): list is string[] => !!list && list.length >= 3) };
}

/**
 * Estilo discontinuo / punteado → parámetros de Manim (`dash_length` en unidades de Manim y `dashed_ratio`).
 * `null` para trazo continuo. Los puntos se aproximan con guiones cortos de longitud igual al grosor.
 */
function manimDash(dash: PlaneDash | undefined, width: number, pxUnit: number) {
  const pattern = dashPattern(dash, width);
  if (!pattern) return null;
  const on = dash === 'dotted' ? Math.max(0.5, width) : pattern[0];
  const period = on + pattern[1];
  return { length: on * pxUnit, period: period * pxUnit, ratio: on / period };
}

/**
 * Campo vectorial → `ArrowVectorField` de Manim. `coords` es el objeto con `c2p` / `p2c` (el `NumberPlane` en 2D o los
 * `ThreeDAxes` en 3D): la función recibe la posición en la escena, la pasa a coordenadas del plano, evalúa
 * `(P, Q[, R])` y devuelve el vector otra vez en unidades de escena. Los rangos se calculan con `c2p` para que las
 * flechas caigan exactamente en la rejilla del editor (mismos pasos, ya ampliados si superaban el tope). La longitud
 * replica la curva `tanh` del editor (o longitud fija con «Normalizar») y el color usa la misma paleta por magnitud.
 * `null` si alguna componente no es válida o no queda ninguna flecha.
 */
function vectorFieldCode(field: VectorFieldConfig, plane: PlaneGeometry, coords: string, dims: 2 | 3, threeD: boolean, variable: string): string[] | null {
  const P = expressionToPython3(field.exprX);
  const Q = expressionToPython3(field.exprY);
  const R = threeD ? expressionToPython3(field.exprZ) : '0';
  const data = field.visible ? vectorFieldSamples(field, plane, threeD) : null;
  if (!P || !Q || !R || !data || !data.samples.length) return null;
  const { grid, maxMag } = data;
  const color = (value: string) => quoted(cssColor(value) ?? '#ffffff');
  const origin = dims === 3 ? `${coords}.c2p(0, 0, 0)` : `${coords}.c2p(0, 0)`;
  const at = (x: string, y: string, z: string) => (dims === 3 ? `${coords}.c2p(${x}, ${y}, ${z})` : `${coords}.c2p(${x}, ${y})`);
  const range = (values: number[], step: number, axis: 0 | 1 | 2) => {
    const pick = (v: number) => at(axis === 0 ? n(v) : '0', axis === 1 ? n(v) : '0', axis === 2 ? n(v) : '0');
    return `[${pick(values[0])}[${axis}], ${pick(values[values.length - 1])}[${axis}] + 0.5 * ${n(step)} * ${variable}_u${'xyz'[axis]}, ${n(step)} * ${variable}_u${'xyz'[axis]}]`;
  };
  const lines = [
    `${variable}_ux = ${at('1', '0', '0')}[0] - ${origin}[0]`,
    `${variable}_uy = ${at('0', '1', '0')}[1] - ${origin}[1]`,
    ...(threeD ? [`${variable}_uz = ${at('0', '0', '1')}[2] - ${origin}[2]`] : []),
    `${variable}_unit = (${variable}_ux + ${variable}_uy) / 2`,
    `def ${variable}_func(pos):`,
    threeD ? `    x, y, z = ${coords}.p2c(pos)[:3]` : `    x, y = ${coords}.p2c(pos)[:2]`,
    ...(threeD ? [] : ['    z = 0']),
    '    with np.errstate(all="ignore"):',
    `        v = np.array([${P}, ${Q}, ${R}], dtype=float)`,
    '    if not np.all(np.isfinite(v)):',
    '        return np.zeros(3)',
    `    return ${dims === 3 ? `${coords}.c2p(*v)` : `${coords}.c2p(v[0], v[1])`} - ${origin}`,
  ];
  const maxScene = `${n(maxMag)} * ${variable}_unit`;
  const length = field.normalize
    ? `lambda norm: ${n(field.maxLength)} * ${variable}_unit`
    : `lambda norm: ${n(field.maxLength)} * ${variable}_unit * np.tanh(1.5 * norm / (${maxScene})) / np.tanh(1.5)`;
  const paint = field.colorMode === 'solid'
    ? `color=${color(field.color)},`
    : `colors=[${VECTOR_FIELD_PALETTES[field.palette].map((entry) => quoted(entry)).join(', ')}], min_color_scheme_value=0, max_color_scheme_value=${maxScene},`;
  lines.push(
    `${variable} = ArrowVectorField(`,
    `    ${variable}_func,`,
    `    x_range=${range(grid.xs, grid.stepX, 0)},`,
    `    y_range=${range(grid.ys, grid.stepY, 1)},`,
    ...(threeD ? [`    z_range=${range(grid.zs, grid.stepZ, 2)}, three_dimensions=True,`] : []),
    `    length_func=${length},`,
    `    ${paint}`,
    `    opacity=${n(field.opacity)}, vector_config={"stroke_width": ${n(field.strokeWidth)}},`,
    ')',
  );
  return lines;
}

/**
 * Plano cartesiano → `NumberPlane` de Manim (cuadrícula, subcuadrícula, ejes con punta Stealth, coordenadas).
 * `ownGuides`: puntos cuyas líneas guía tienen clip propio (`guide:<id>`); sus líneas se añaden aparte del
 * VGroup del punto para que `Create(...)` las trace en su propio momento.
 */
function planeCode(object: Obj2D, style: NodeStyle, width: number, height: number, ownGuides: ReadonlySet<string> = new Set(), threeD = false, clips: readonly Clip[] = []) {
  if (threeD) return plane3dCode(object, style, width, height, ownGuides, clips);
  const plane = normalizePlane(object.plane);
  const name = object.id;
  const unit = FRAME_HEIGHT / height;
  const color = (value: string) => quoted(cssColor(value) ?? '#ffffff');
  const tip = Math.min(9 + 3.2 * plane.axisWidth, Math.min(plane.width, plane.height) / 4) * object.scale * unit;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(Math.min(plane.xStep, plane.yStep)) - 1e-9)));
  const axis = [
    `"color": ${color(plane.axisColor)}`, `"stroke_width": ${n(plane.axisWidth)}`,
    `"include_tip": ${plane.showAxes && plane.arrowTips !== 'none' ? 'True' : 'False'}`,
    `"tip_shape": StealthTip`, `"tip_width": ${n(tip * 0.76)}`, `"tip_height": ${n(tip)}`,
    `"include_ticks": ${plane.showTicks ? 'True' : 'False'}`, `"tick_size": ${n((plane.tickLength / 2) * object.scale * unit)}`,
    `"font_size": ${n(Math.max(4, plane.numberSize * object.scale * unit * 100))}`,
    `"decimal_number_config": {"num_decimal_places": ${decimals}, "color": ${color(plane.numberColor)}}`,
  ];
  const mainOpacity = plane.showGrid ? plane.gridOpacity : 0;
  const commands = [
    `${name} = NumberPlane(`,
    `    x_range=[${n(plane.xMin)}, ${n(plane.xMax)}, ${n(plane.xStep)}], y_range=[${n(plane.yMin)}, ${n(plane.yMax)}, ${n(plane.yStep)}],`,
    `    x_length=${n(plane.width * object.scale * unit)}, y_length=${n(plane.height * object.scale * unit)},`,
    `    background_line_style={"stroke_color": ${color(plane.gridColor)}, "stroke_width": ${n(plane.gridWidth)}, "stroke_opacity": ${n(mainOpacity)}},`,
    `    faded_line_style={"stroke_color": ${color(plane.subGridColor)}, "stroke_width": ${n(plane.subGridWidth)}, "stroke_opacity": ${n(plane.showSubGrid ? plane.subGridOpacity : 0)}},`,
    `    faded_line_ratio=${plane.showSubGrid ? plane.subdivisions : 1},`,
    `    axis_config={${axis.join(', ')}},`,
    ')',
  ];
  if (!plane.showAxes) commands.push(`${name}.x_axis.set_opacity(0)`, `${name}.y_axis.set_opacity(0)`);
  else {
    if (plane.arrowTips === 'both') commands.push(`${name}.x_axis.add_tip(tip_shape=StealthTip, at_start=True, tip_length=${n(tip)})`, `${name}.y_axis.add_tip(tip_shape=StealthTip, at_start=True, tip_length=${n(tip)})`);
    if (plane.showNumbers) commands.push(`${name}.add_coordinates()`);
    if (plane.showNumbers && plane.showOriginZero && plane.xMin <= 0 && plane.xMax >= 0 && plane.yMin <= 0 && plane.yMax >= 0) {
      const size = n(Math.max(4, plane.numberSize * object.scale * unit * 100));
      commands.push(`${name}.add(MathTex("0", font_size=${size}, color=${color(plane.numberColor)}).next_to(${name}.c2p(0, 0), DL, buff=${n(0.35 * plane.numberSize * object.scale * unit)}))`);
    }
    if (plane.showAxisLabels && (plane.xLabel.trim() || plane.yLabel.trim())) {
      const size = n(Math.max(4, plane.numberSize * 1.5 * object.scale * unit * 100));
      const label = (text: string) => (text.trim() ? `MathTex(${quoted(text.trim())}, font_size=${size}, color=${color(plane.axisColor)})` : 'VGroup()');
      commands.push(`${name}.add(${name}.get_axis_labels(x_label=${label(plane.xLabel)}, y_label=${label(plane.yLabel)}))`);
    }
  }
  // Gráficas y puntos se añaden al plano: heredan su posición, rotación y animaciones.
  const pxUnit = object.scale * unit;
  for (const plot of plane.plots ?? []) {
    const body = plot.visible ? expressionToPython(plot.expression) : null;
    const from = Math.max(plot.xStart ?? plane.xMin, plane.xMin);
    const to = Math.min(plot.xEnd ?? plane.xMax, plane.xMax);
    if (!body || !(to > from)) continue;
    const id = `${name}_${plot.id}`;
    commands.push(`${id} = ${name}.plot(lambda x: ${body}, x_range=[${n(from)}, ${n(to)}], color=${color(plot.color)}, stroke_width=${n(plot.width)})`);
    const dash = manimDash(plot.strokeDash, plot.width, pxUnit);
    if (dash) commands.push(`${id} = DashedVMobject(${id}, num_dashes=max(2, int(${id}.get_arc_length() / ${n(dash.period)})), dashed_ratio=${n(dash.ratio)})`);
    // Halo: trazo de fondo más ancho (background stroke), dibujado bajo la curva y animado con ella.
    if (plot.outlineWidth && plot.outlineWidth > 0) {
      commands.push(`${id}.set_stroke(color=${color(plot.outlineColor ?? '#000000')}, width=${n(plot.width + 2 * plot.outlineWidth)}, opacity=1, background=True)`);
    }
    commands.push(`${name}.add(${id})`);
  }
  // Campos vectoriales (ArrowVectorField): forman parte del plano y crecen con `Create(plano)`.
  for (const field of plane.vectorFields ?? []) {
    const id = `${name}_${field.id}`;
    const code = vectorFieldCode(field, plane, name, 2, false, id);
    if (code) commands.push(...code, `${name}.add(${id})`);
  }
  for (const point of plane.points ?? []) {
    // Igual que en el editor, los puntos fuera del rango del plano no se dibujan.
    if (!point.visible || point.x < plane.xMin || point.x > plane.xMax || point.y < plane.yMin || point.y > plane.yMax) continue;
    const id = `${name}_${point.id}`;
    const at = `${name}.c2p(${n(point.x)}, ${n(point.y)})`;
    const ring = point.strokeWidth && point.strokeWidth > 0
      ? `, stroke_color=${color(point.strokeColor ?? '#FFFFFF')}, stroke_width=${n(point.strokeWidth)}` : '';
    commands.push(`${id}_dot = Dot(${at}, color=${color(point.color)}, radius=${n(point.radius * pxUnit)}${ring})`);
    const parts = [`${id}_dot`];
    if (point.showGuideLines) {
      const guideWidth = point.guideWidth ?? DEFAULT_GUIDE_WIDTH;
      const dash = manimDash(point.guideDash ?? 'dashed', guideWidth, pxUnit);
      const lineFunc = dash
        ? `line_func=DashedLine, line_config={"dash_length": ${n(dash.length)}, "dashed_ratio": ${n(dash.ratio)}, "stroke_opacity": 0.85}`
        : 'line_func=Line, line_config={"stroke_opacity": 0.85}';
      commands.push(`${id}_lines = ${name}.get_lines_to_point(${at}, ${lineFunc}, color=${color(point.guideColor ?? point.color)}, stroke_width=${n(guideWidth)})`);
      if (ownGuides.has(point.id)) {
        // Guías con animación propia: se trazan desde el punto hacia los ejes (como en el editor) y no forman
        // parte del VGroup del punto, así `GrowFromPoint(punto)` y `Create(guías)` son independientes.
        commands.push(`for _line in ${id}_lines:`, '    _line.reverse_points()', '    _line.submobjects.reverse()', `${name}.add(${id}_lines)`);
      } else parts.push(`${id}_lines`);
    }
    if (point.label) {
      commands.push(`${id}_label = MathTex(${quoted(point.label)}, font_size=${n(Math.max(4, plane.numberSize * 1.3 * pxUnit * 100))}, color=${color(point.color)}).next_to(${id}_dot, UR, buff=${n(3 * pxUnit)})`);
      parts.push(`${id}_label`);
    }
    // El punto completo (círculo, líneas guía y etiqueta) es un VGroup: un clip lo anima como una unidad.
    commands.push(`${id} = VGroup(${parts.join(', ')})`, `${name}.add(${id})`);
  }
  const opacity = style.opacity ?? 1;
  if (opacity !== 1) commands.push(`${name}.fade(${n(1 - opacity)})`);
  if (object.rotation) commands.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, axis=OUT)`);
  commands.push(`${name}.move_to(${stagePoint(object, width, height)})`);
  return commands;
}

/**
 * ¿El plano se exporta en 3D? Con eje Z habilitado o inclinado, con un clip `camera3d`, con superficies `z = f(x, y)`
 * o con puntos de altura `z`; en cualquier otro caso se mantiene el `NumberPlane` 2D de siempre.
 */
function planeNeeds3D(object: Obj2D, clips: readonly Clip[]) {
  const plane = object.plane;
  return !!plane && (planeIs3D(plane) || clips.some((clip) => (clip.type === 'camera3d' || clip.type === 'projectCurve3d') && clip.targetId === object.id)
    || !!plane.plots?.some((plot) => (plot.kind === 'z_of_xy' || plot.kind === 'parametric_3d') && plot.visible)
    || !!plane.revolutions?.some((solid) => solid.visible) || !!plane.points?.some((entry) => !!entry.z));
}

/**
 * Plano cartesiano en 3D → `ThreeDAxes` de Manim (ejes X, Y, Z con marcas y números) con un `NumberPlane` como suelo
 * (z = 0), curvas `y = f(x)` acostadas en el plano (`ParametricFunction`), superficies `z = f(x, y)`
 * (`plot_surface` con degradado de altura) y puntos `Dot3D` con sus guías. El plano completo es un `VGroup`.
 */
/** Nombre Python de la copia proyectada creada por un clip `projectCurve3d`. */
const projectionVar = (objectId: string, clipId: string) => `${objectId}_proj_${clipId}`;

function plane3dCode(object: Obj2D, style: NodeStyle, width: number, height: number, ownGuides: ReadonlySet<string>, clips: readonly Clip[] = []) {
  const plane = normalizePlane(object.plane);
  const { zMin, zMax, zStep, zLabel, zColor } = zAxisOf(plane);
  const name = object.id;
  const axes = `${name}_axes`;
  const unit = FRAME_HEIGHT / height;
  const pxUnit = object.scale * unit;
  const color = (value: string) => quoted(cssColor(value) ?? '#ffffff');
  const tip = Math.min(9 + 3.2 * plane.axisWidth, Math.min(plane.width, plane.height) / 4) * pxUnit;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(Math.min(plane.xStep, plane.yStep, zStep)) - 1e-9)));
  // Una unidad de z mide en pantalla lo mismo que una de y (como en el editor).
  const zLength = (zMax - zMin) * (plane.height / (plane.yMax - plane.yMin)) * pxUnit;
  const axis = [
    `"color": ${color(plane.axisColor)}`, `"stroke_width": ${n(plane.axisWidth)}`,
    `"include_tip": ${plane.showAxes && plane.arrowTips !== 'none' ? 'True' : 'False'}`,
    `"tip_shape": StealthTip`, `"tip_width": ${n(tip * 0.76)}`, `"tip_height": ${n(tip)}`,
    `"include_ticks": ${plane.showTicks ? 'True' : 'False'}`, `"tick_size": ${n((plane.tickLength / 2) * pxUnit)}`,
    `"font_size": ${n(Math.max(4, plane.numberSize * pxUnit * 100))}`,
    `"decimal_number_config": {"num_decimal_places": ${decimals}, "color": ${color(plane.numberColor)}}`,
  ];
  const mainOpacity = plane.showGrid ? plane.gridOpacity : 0;
  const clampTo = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
  const z0 = clampTo(0, zMin, zMax);
  const ax0 = clampTo(0, plane.xMin, plane.xMax);
  const ay0 = clampTo(0, plane.yMin, plane.yMax);
  const at = (x: number, y: number, z: number) => `${axes}.c2p(${n(x)}, ${n(y)}, ${n(z)})`;
  const commands = [
    // Suelo: cuadrícula y subcuadrícula en z = 0 (sus ejes se ocultan: los dibuja ThreeDAxes).
    `${name}_grid = NumberPlane(`,
    `    x_range=[${n(plane.xMin)}, ${n(plane.xMax)}, ${n(plane.xStep)}], y_range=[${n(plane.yMin)}, ${n(plane.yMax)}, ${n(plane.yStep)}],`,
    `    x_length=${n(plane.width * pxUnit)}, y_length=${n(plane.height * pxUnit)},`,
    `    background_line_style={"stroke_color": ${color(plane.gridColor)}, "stroke_width": ${n(plane.gridWidth)}, "stroke_opacity": ${n(mainOpacity)}},`,
    `    faded_line_style={"stroke_color": ${color(plane.subGridColor)}, "stroke_width": ${n(plane.subGridWidth)}, "stroke_opacity": ${n(plane.showSubGrid ? plane.subGridOpacity : 0)}},`,
    `    faded_line_ratio=${plane.showSubGrid ? plane.subdivisions : 1},`,
    `    axis_config={"stroke_opacity": 0, "include_tip": False, "include_ticks": False},`,
    ')',
    `${axes} = ThreeDAxes(`,
    `    x_range=[${n(plane.xMin)}, ${n(plane.xMax)}, ${n(plane.xStep)}], y_range=[${n(plane.yMin)}, ${n(plane.yMax)}, ${n(plane.yStep)}], z_range=[${n(zMin)}, ${n(zMax)}, ${n(zStep)}],`,
    `    x_length=${n(plane.width * pxUnit)}, y_length=${n(plane.height * pxUnit)}, z_length=${n(zLength)},`,
    `    axis_config={${axis.join(', ')}},`,
    `    z_axis_config={"color": ${color(zColor)}},`,
    ')',
  ];
  let hasZNumbers = false;
  let hasLabels = false;
  if (!plane.showAxes) commands.push(`${axes}.x_axis.set_opacity(0)`, `${axes}.y_axis.set_opacity(0)`, `${axes}.z_axis.set_opacity(0)`);
  else {
    if (plane.arrowTips === 'both') {
      for (const letter of ['x', 'y', 'z']) commands.push(`${axes}.${letter}_axis.add_tip(tip_shape=StealthTip, at_start=True, tip_length=${n(tip)})`);
    }
    if (plane.showNumbers) {
      commands.push(`${axes}.add_coordinates()`);
      // Números del eje Z (add_coordinates solo numera X e Y): de pie, a la izquierda del eje.
      const zNumbers: string[] = [];
      const size = n(Math.max(4, plane.numberSize * pxUnit * 100));
      for (let k = Math.ceil(zMin / zStep - 1e-9); k * zStep <= zMax + 1e-9; k++) {
        const value = Math.round(k * zStep * 1e10) / 1e10;
        if (value === 0 && zMin <= 0 && zMax >= 0) continue;
        zNumbers.push(`MathTex(${quoted(formatPlaneNumber(value, zStep).replace('−', '-'))}, font_size=${size}, color=${color(plane.numberColor)}).rotate(PI / 2, axis=RIGHT).next_to(${at(ax0, ay0, value)}, LEFT, buff=${n(0.35 * plane.numberSize * pxUnit)})`);
      }
      if (zNumbers.length) {
        commands.push(`${name}_znums = VGroup(${zNumbers.join(', ')})`);
        hasZNumbers = true;
      }
    }
    if (plane.showAxisLabels && (plane.xLabel.trim() || plane.yLabel.trim() || zLabel.trim())) {
      const size = n(Math.max(4, plane.numberSize * 1.5 * pxUnit * 100));
      const label = (text: string, tint: string) => (text.trim() ? `MathTex(${quoted(text.trim())}, font_size=${size}, color=${color(tint)})` : 'VGroup()');
      commands.push(`${name}_labels = ${axes}.get_axis_labels(x_label=${label(plane.xLabel, plane.axisColor)}, y_label=${label(plane.yLabel, plane.axisColor)}, z_label=${label(zLabel, zColor)})`);
      hasLabels = true;
    }
  }
  // Todo cuelga de un único VGroup: hereda posición, rotación y animaciones del objeto.
  commands.push(`${name} = VGroup(${name}_grid, ${axes})`);
  if (hasZNumbers) commands.push(`${name}.add(${name}_znums)`);
  if (hasLabels) commands.push(`${name}.add(${name}_labels)`);

  /** Curva `(x(t), y(t), z(t))` como `ParametricFunction`; con `landing`, su sombra ortogonal sobre `xy` / `xz` / `yz`. */
  const curve3d = (id: string, plot: PlanePlot, body: { x: string; y: string; z: string }, landing?: 'xy' | 'xz' | 'yz') => {
    const X = landing === 'yz' ? n(ax0) : `${id}_x(t)`;
    const Y = landing === 'xz' ? n(ay0) : `${id}_y(t)`;
    const Z = landing === 'xy' ? n(z0) : `${id}_z(t)`;
    const lines = [`${id}_x = lambda t: ${body.x}`, `${id}_y = lambda t: ${body.y}`, `${id}_z = lambda t: ${body.z}`,
      `${id} = ParametricFunction(lambda t: ${axes}.c2p(${X}, ${Y}, ${Z}), t_range=[${n(plot.tMin ?? 0)}, ${n(plot.tMax ?? 6.2832)}], color=${color(plot.color)}, stroke_width=${n(plot.width)})`];
    const dash = manimDash(plot.strokeDash, plot.width, pxUnit);
    if (dash) lines.push(`${id} = DashedVMobject(${id}, num_dashes=max(2, int(${id}.get_arc_length() / ${n(dash.period)})), dashed_ratio=${n(dash.ratio)})`);
    if (plot.outlineWidth && plot.outlineWidth > 0) {
      lines.push(`${id}.set_stroke(color=${color(plot.outlineColor ?? '#000000')}, width=${n(plot.width + 2 * plot.outlineWidth)}, opacity=1, background=True)`);
    }
    return lines;
  };
  for (const plot of plane.plots ?? []) {
    if (!plot.visible) continue;
    const id = `${name}_${plot.id}`;
    if (plot.kind === 'parametric_3d') {
      const body = parametricToPython(plot);
      if (!body || !((plot.tMax ?? 6.2832) > (plot.tMin ?? 0))) continue;
      commands.push(...curve3d(id, plot, body), `${name}.add(${id})`);
      continue;
    }
    const from = Math.max(plot.xStart ?? plane.xMin, plane.xMin);
    const to = Math.min(plot.xEnd ?? plane.xMax, plane.xMax);
    if (plot.kind === 'z_of_xy') {
      const body = expressionToPython2(plot.expression);
      const r = resolveSurface(plot, plane);
      if (!body || !(r.x1 > r.x0) || !(r.y1 > r.y0)) continue;
      // Color: degradado de altura (`colorscale`), color sólido o tablero (`checkerboard_colors`).
      const palette = surfacePalette(plot.color, plot.colorB);
      const paint = r.colorMode === 'checkerboard'
        ? `checkerboard_colors=[${color(plot.color)}, ${color(r.colorB)}],`
        : r.colorMode === 'solid'
          ? `checkerboard_colors=False, fill_color=${color(plot.color)},`
          : `colorscale=[(${quoted(palette.low)}, ${n(zMin)}), (${quoted(palette.mid)}, ${n((zMin + zMax) / 2)}), (${quoted(palette.high)}, ${n(zMax)})], colorscale_axis=2,`;
      commands.push(
        `${id} = ${axes}.plot_surface(lambda x, y: ${body}, u_range=[${n(r.x0)}, ${n(r.x1)}], v_range=[${n(r.y0)}, ${n(r.y1)}], resolution=(${r.resolution}, ${r.resolution}),`,
        `    ${paint}`,
        `    fill_opacity=${n(r.opacity)}, stroke_width=${r.meshVisible ? n(r.meshWidth) : '0'}, stroke_color=${color(r.meshColor)}, stroke_opacity=${n(r.meshOpacity)})`,
        `${name}.add(${id})`,
      );
      if (r.borderVisible) {
        // Contorno perimetral: los 4 bordes de la superficie (u = uMin, u = uMax, v = vMin, v = vMax), independiente de la malla.
        const style = `color=${color(r.borderColor)}, stroke_width=${n(r.borderWidth)}, stroke_opacity=${n(r.borderOpacity)}`;
        const edge = (point: string, range: string) =>
          `ParametricFunction(lambda t: ${axes}.c2p(${point}, ${id}_fn(${point})), t_range=[${range}], ${style})`;
        commands.push(
          `${id}_fn = lambda x, y: ${body}`,
          `${id}_border = VGroup(`,
          `    ${edge(`t, ${n(r.y0)}`, `${n(r.x0)}, ${n(r.x1)}`)},`,
          `    ${edge(`${n(r.x1)}, t`, `${n(r.y0)}, ${n(r.y1)}`)},`,
          `    ${edge(`t, ${n(r.y1)}`, `${n(r.x0)}, ${n(r.x1)}`)},`,
          `    ${edge(`${n(r.x0)}, t`, `${n(r.y0)}, ${n(r.y1)}`)},`,
          `)`,
          `${name}.add(${id}_border)`,
        );
      }
      continue;
    }
    const body = expressionToPython(plot.expression);
    if (!body || !(to > from)) continue;
    // y = f(x) acostada en el plano z = 0 (ThreeDAxes.plot no admite z: se traza con ParametricFunction).
    commands.push(`${id}_fn = lambda x: ${body}`,
      `${id} = ParametricFunction(lambda t: ${axes}.c2p(t, ${id}_fn(t), ${n(z0)}), t_range=[${n(from)}, ${n(to)}], color=${color(plot.color)}, stroke_width=${n(plot.width)})`);
    const dash = manimDash(plot.strokeDash, plot.width, pxUnit);
    if (dash) commands.push(`${id} = DashedVMobject(${id}, num_dashes=max(2, int(${id}.get_arc_length() / ${n(dash.period)})), dashed_ratio=${n(dash.ratio)})`);
    if (plot.outlineWidth && plot.outlineWidth > 0) {
      commands.push(`${id}.set_stroke(color=${color(plot.outlineColor ?? '#000000')}, width=${n(plot.width + 2 * plot.outlineWidth)}, opacity=1, background=True)`);
    }
    commands.push(`${name}.add(${id})`);
  }
  // Copias proyectadas (clip `projectCurve3d`): nacen ocultas dentro del plano y `TransformFromCopy` las trae desde la curva.
  for (const clip of clips) {
    if (clip.type !== 'projectCurve3d' || clip.targetId !== object.id) continue;
    const spec = projectionSpecOf(clip.parameters);
    const plot = plane.plots?.find((entry) => entry.id === spec?.plotId && entry.kind === 'parametric_3d' && entry.visible);
    const body = plot ? parametricToPython(plot) : null;
    if (!spec || !plot || !body) continue;
    const id = projectionVar(name, clip.id);
    commands.push(...curve3d(id, plot, body, spec.plane), `${name}.add(${id})`);
  }
  for (const solid of plane.revolutions ?? []) {
    if (!solid.visible) continue;
    const code = revolutionCode(name, solid);
    if (code) commands.push(...code, `${name}.add(${name}_${solid.id})`);
  }
  // Campos vectoriales: con la cámara inclinada (o animada) se muestrean también en Z, como en el editor.
  const fieldsIn3D = (plane.tiltAngle ?? 0) > 0 || clips.some((clip) => clip.type === 'camera3d' && clip.targetId === object.id);
  for (const field of plane.vectorFields ?? []) {
    const id = `${name}_${field.id}`;
    const code = vectorFieldCode(field, plane, axes, 3, fieldsIn3D, id);
    if (code) commands.push(...code, `${name}.add(${id})`);
  }
  for (const dot of plane.points ?? []) {
    const z = dot.z ?? 0;
    if (!dot.visible || dot.x < plane.xMin || dot.x > plane.xMax || dot.y < plane.yMin || dot.y > plane.yMax
      || (z !== 0 && (z < zMin || z > zMax))) continue;
    const id = `${name}_${dot.id}`;
    commands.push(`${id}_dot = Dot3D(point=${at(dot.x, dot.y, z)}, radius=${n(dot.radius * pxUnit)}, color=${color(dot.color)})`);
    const parts = [`${id}_dot`];
    if (dot.showGuideLines) {
      const guideWidth = dot.guideWidth ?? DEFAULT_GUIDE_WIDTH;
      const dash = manimDash(dot.guideDash ?? 'dashed', guideWidth, pxUnit);
      const tint = color(dot.guideColor ?? dot.color);
      const line = (a: string, b: string) => dash
        ? `DashedLine(${a}, ${b}, dash_length=${n(dash.length)}, dashed_ratio=${n(dash.ratio)}, color=${tint}, stroke_width=${n(guideWidth)}, stroke_opacity=0.85)`
        : `Line(${a}, ${b}, color=${tint}, stroke_width=${n(guideWidth)}, stroke_opacity=0.85)`;
      // Igual que en el editor: caída al plano XY, perpendiculares a los ejes X e Y y línea hacia el eje Z.
      // Cada línea nace en el punto, así que `Create` la traza desde él hacia el eje.
      const base = at(dot.x, dot.y, z0);
      const lines: string[] = [];
      const lifted = Math.abs(z - z0) > 1e-9;
      if (lifted) lines.push(line(at(dot.x, dot.y, z), base));
      if (Math.abs(dot.y - ay0) > 1e-9) lines.push(line(base, at(dot.x, ay0, z0)));
      if (Math.abs(dot.x - ax0) > 1e-9) lines.push(line(base, at(ax0, dot.y, z0)));
      if (lifted) lines.push(line(at(dot.x, dot.y, z), at(ax0, ay0, z)));
      commands.push(`${id}_lines = VGroup(${lines.join(', ')})`);
      if (ownGuides.has(dot.id)) commands.push(`${name}.add(${id}_lines)`);
      else parts.push(`${id}_lines`);
    }
    if (dot.label) {
      commands.push(`${id}_label = MathTex(${quoted(dot.label)}, font_size=${n(Math.max(4, plane.numberSize * 1.3 * pxUnit * 100))}, color=${color(dot.color)}).next_to(${id}_dot, UR, buff=${n(3 * pxUnit)})`);
      parts.push(`${id}_label`);
    }
    commands.push(`${id} = VGroup(${parts.join(', ')})`, `${name}.add(${id})`);
  }
  const opacity = style.opacity ?? 1;
  if (opacity !== 1) commands.push(`${name}.fade(${n(1 - opacity)})`);
  if (object.rotation) commands.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, axis=OUT)`);
  // El centro de la caja X × Y × Z va al lugar del objeto en el escenario (la cámara orbita alrededor de él).
  const center = (a: number, b: number) => (a + b) / 2;
  commands.push(`${name}.shift(${stagePoint(object, width, height)} - ${at(center(plane.xMin, plane.xMax), center(plane.yMin, plane.yMax), center(zMin, zMax))})`);
  // Los discos van después de colocar el plano y fuera de su VGroup: `always_redraw` los recalcula en cada fotograma.
  for (const solid of plane.revolutions ?? []) {
    if (solid.visible && solid.showSlice) commands.push(...revolutionDiscCode(object, solid, style, clips));
  }
  return commands;
}

/** Coordenadas Python del punto `(u, radio, v)` según el eje de revolución. */
const revolutionC2p = (axes: string, axis: PlaneRevolution['axis'], u: string, radius: string) => (axis === 'x'
  ? `${axes}.c2p(${u}, ${radius} * np.cos(v), ${radius} * np.sin(v))`
  : `${axes}.c2p(${radius} * np.cos(v), ${radius} * np.sin(v), ${u})`);

/** Sólido de revolución → `VGroup(Surface, anillos, curva perfil)` dentro del plano. `null` si el perfil no es válido. */
function revolutionCode(name: string, solid: PlaneRevolution): string[] | null {
  const body = expressionToPython(solid.expression);
  if (!body) return null;
  const id = `${name}_${solid.id}`;
  const axes = `${name}_axes`;
  const tint = quoted(cssColor(solid.color) ?? '#58C4DD');
  const range = `[${n(solid.uMin)}, ${n(solid.uMax)}]`;
  const lines = [
    `${id}_fn = lambda x: float(np.nan_to_num(${body}, nan=0.0, posinf=0.0, neginf=0.0))`,
    `${id}_surface = Surface(lambda u, v: ${revolutionC2p(axes, solid.axis, 'u', `${id}_fn(u)`)},`,
    `    u_range=${range}, v_range=[0, TAU], resolution=(${REVOLUTION_RES.u}, ${REVOLUTION_RES.v}), checkerboard_colors=False,`,
    `    fill_color=${tint}, fill_opacity=${n(solid.opacity)}, stroke_color=${tint}, stroke_width=0.6, stroke_opacity=0.65)`,
    `${id} = VGroup(${id}_surface)`,
  ];
  if (solid.showRings) {
    const step = (solid.uMax - solid.uMin) / 10;
    lines.push(
      `${id}.add(VGroup(*[ParametricFunction(lambda v, u=u: ${revolutionC2p(axes, solid.axis, 'u', `${id}_fn(u)`)},`,
      `    t_range=[0, TAU], color="#E5E7EB", stroke_width=1.2, stroke_opacity=0.45) for u in np.linspace(${n(solid.uMin + step)}, ${n(solid.uMax - step)}, 9)]))`,
    );
  }
  if (solid.showProfile) {
    const point = solid.axis === 'x' ? `${axes}.c2p(u, 0, ${id}_fn(u))` : `${axes}.c2p(0, ${id}_fn(u), u)`;
    lines.push(`${id}.add(ParametricFunction(lambda u: ${point}, t_range=${range}, color="#FFFFFF", stroke_width=3))`);
  }
  return lines;
}

/** Disco transversal móvil: `ValueTracker` para `x_slice` (y otro para su visibilidad) + `always_redraw`. */
function revolutionDiscCode(object: Obj2D, solid: PlaneRevolution, style: NodeStyle, clips: readonly Clip[]): string[] {
  if (!expressionToPython(solid.expression)) return [];
  const id = `${object.id}_${solid.id}`;
  const axes = `${object.id}_axes`;
  const tint = quoted(cssColor(solid.sliceColor) ?? '#facc15');
  const opacity = style.opacity ?? 1;
  // Si el plano o el sólido tienen una entrada (Create / FadeIn), el disco nace oculto y aparece con ella.
  const hidden = clips.some((clip) => revolutionVisibilityClip(clip, object.id, solid.id) && isEntranceClip(clip));
  return [
    `${id}_x = ValueTracker(${n(solid.slice)})`,
    `${id}_alpha = ValueTracker(${hidden ? 0 : 1})`,
    '',
    `def ${id}_build_disc():`,
    `    x = ${id}_x.get_value()`,
    `    r = abs(${id}_fn(x))`,
    `    shown = ${id}_alpha.get_value() * ${n(opacity)}`,
    `    fill = Surface(lambda s, v: ${revolutionC2p(axes, solid.axis, 'x', 's * r')},`,
    `        u_range=[0, 1], v_range=[0, TAU], resolution=(1, ${REVOLUTION_RES.v}), checkerboard_colors=False,`,
    `        fill_color=${tint}, fill_opacity=0.45 * shown, stroke_width=0)`,
    `    rim = ParametricFunction(lambda v: ${revolutionC2p(axes, solid.axis, 'x', 'r')},`,
    `        t_range=[0, TAU], color=${tint}, stroke_width=4, stroke_opacity=shown)`,
    `    return VGroup(fill, rim).set_z_index(${object.id}.z_index)`,
    '',
    `${id}_disc = always_redraw(${id}_build_disc)`,
    `self.add(${id}_disc)`,
  ];
}

/** Clips que muestran u ocultan un sólido: los del plano completo y los de su `rev:<id>`. */
const revolutionVisibilityClip = (clip: Clip, objectId: string, solidId: string) =>
  clip.targetId === objectId && (isEntranceClip(clip) || clip.type === 'disappear')
  && (clip.parameters.subElementId === undefined || clip.parameters.subElementId === `rev:${solidId}`);

/** Opacidad (0–1) de un `rgba(...)`; 1 para cualquier otro color. */
function cssAlpha(value: string | undefined) {
  const match = value?.match(/^rgba\(.*,\s*([\d.]+)\s*\)$/i);
  const alpha = match ? parseFloat(match[1]) : 1;
  return Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
}

const TEXT_ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '_': '\\_', '^': '\\^{}', '~': '\\~{}',
};

/** Contenido de una celda como cadena TeX (texto plano → `\text{…}`; vacía → `\phantom{0}`). */
function cellTexCode(cell: NonNullable<Obj2D['tableData']>['cells'][number][number]) {
  const tex = cellTex(cell);
  if (tex) return tex;
  const text = cell.value.trim();
  if (!text) return '\\phantom{0}';
  return `\\text{${text.replace(/[\\{}$&#%_^~]/g, (char) => TEXT_ESCAPES[char])}}`;
}

/**
 * Tabla matemática → `MathTable` de Manim: encabezados como `col_labels` / `row_labels`, colores y grosor de líneas,
 * fondos con `add_highlighted_cell`. Las líneas internas «horizontales» y «clásica» ocultan las que sobran.
 */
function tableCode(object: Obj2D, style: NodeStyle, width: number, height: number, clips: readonly Clip[] = []) {
  const t = object.tableData!;
  const name = object.id;
  const unit = FRAME_HEIGHT / height;
  const px = object.scale * unit;
  const fontSize = n(Math.max(4, t.fontSize * px * 100));
  const hr = t.hasHeaderRow && t.rows > 1;
  const hc = t.hasHeaderCol && t.cols > 1;
  const r0 = hr ? 1 : 0;
  const c0 = hc ? 1 : 0;
  const text = cssColor(t.textColor) ?? '#F8FAFC';
  const headerText = cssColor(t.headerTextColor) ?? text;
  const tex = (r: number, c: number) => quoted(cellTexCode(t.cells[r][c]));
  const label = (r: number, c: number) => `MathTex(${tex(r, c)}, color=${quoted(headerText)}, font_size=${fontSize})`;
  const data = Array.from({ length: t.rows - r0 }, (_, i) => `[${Array.from({ length: t.cols - c0 }, (_, j) => tex(i + r0, j + c0)).join(', ')}]`);
  const args = [
    `[${data.join(', ')}]`,
    hc ? `row_labels=[${Array.from({ length: t.rows - r0 }, (_, i) => label(i + r0, 0)).join(', ')}]` : '',
    hr ? `col_labels=[${Array.from({ length: t.cols - c0 }, (_, j) => label(0, j + c0)).join(', ')}]` : '',
    hr && hc ? `top_left_entry=${label(0, 0)}` : '',
    `include_outer_lines=${t.outerBorder ? 'True' : 'False'}`,
    `h_buff=${n(2 * t.cellPaddingX * px)}`, `v_buff=${n(2 * t.cellPaddingY * px)}`,
    `line_config={"stroke_width": ${n(t.gridWidth)}, "stroke_color": ${quoted(cssColor(t.gridColor) ?? '#E2E8F0')}}`,
    `element_to_mobject_config={"color": ${quoted(text)}, "font_size": ${fontSize}}`,
  ].filter(Boolean);
  const commands = [`${name} = MathTable(\n    ${args.join(',\n    ')},\n)`];
  // Colores propios de celda (posiciones de Manim: base 1, con encabezados incluidos).
  t.cells.forEach((row, r) => row.forEach((cell, c) => {
    const color = cssColor(cell.textColor);
    if (color) commands.push(`${name}.get_entries((${r + 1}, ${c + 1})).set_color(${quoted(color)})`);
  }));
  const highlight = (r: number, c: number, color: string | undefined, opacity: number) => {
    if (color && opacity > 0) commands.push(`${name}.add_highlighted_cell((${r + 1}, ${c + 1}), color=${quoted(color)}, fill_opacity=${n(opacity)})`);
  };
  const headerBg = cssColor(t.headerBgColor);
  const headerAlpha = cssAlpha(t.headerBgColor);
  if (t.stripedRows) {
    for (let r = r0; r < t.rows; r++) if ((r - r0) % 2 === 1) for (let c = 0; c < t.cols; c++) highlight(r, c, cssColor(t.gridColor), 0.07);
  }
  if (hr) for (let c = 0; c < t.cols; c++) highlight(0, c, headerBg, headerAlpha);
  if (hc) for (let r = r0; r < t.rows; r++) highlight(r, 0, headerBg, headerAlpha);
  t.cells.forEach((row, r) => row.forEach((cell, c) => highlight(r, c, cssColor(cell.bgColor), cssAlpha(cell.bgColor))));
  if (t.innerLines !== 'all') {
    // Con `include_outer_lines` el primer y el último trazo de cada grupo son los del marco.
    const inner = (group: string) => `list(${name}.${group}())${t.outerBorder ? '[1:-1]' : ''}`;
    const keep = (group: string, index: number | null) =>
      `for _i, _line in enumerate(${inner(group)}): _line.set_stroke(opacity=${index === null ? '0' : `1 if _i == ${index} else 0`})`;
    commands.push(keep('get_vertical_lines', t.innerLines === 'minimal' ? 0 : null));
    if (t.innerLines === 'minimal') commands.push(keep('get_horizontal_lines', hr ? 0 : null));
  }
  // Filas / columnas con `revealTableStep`: nacen ocultas y cada clip las revela con LaggedStart(FadeIn).
  for (const clip of clips) {
    if (clip.type !== 'revealTableStep' || clip.targetId !== object.id) continue;
    const parts = tableRevealParts(object.id, t, tableRevealOf(clip.parameters, t.rows, t.cols));
    commands.push(`for _m in ${parts.cells}: _m.set_opacity(0)`);
    if (parts.line) commands.push(`${parts.line}.set_stroke(opacity=0)`);
  }
  const opacity = style.opacity ?? 1;
  if (opacity !== 1) commands.push(`${name}.fade(${n(1 - opacity)})`);
  commands.push(`if ${name}.width > 0: ${name}.scale_to_fit_width(${n(object.bw * px)})`);
  if (object.rotation) commands.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, axis=OUT)`);
  commands.push(`${name}.move_to(${stagePoint(object, width, height)})`);
  return commands;
}

/**
 * Expresiones de Manim de la fila / columna de un `revealTableStep`: sus celdas (`get_rows()[r]` / `get_columns()[c]`,
 * base 0 con encabezados incluidos) y su línea divisora interna (borde superior / izquierdo), solo si es visible.
 */
function tableRevealParts(name: string, t: TableData, spec: TableRevealSpec) {
  const row = spec.axis === 'row';
  const cells = `${name}.${row ? 'get_rows' : 'get_columns'}()[${spec.index}]`;
  const visible = row
    ? t.innerLines === 'all' || t.innerLines === 'horizontal' || (t.innerLines === 'minimal' && t.hasHeaderRow && spec.index === 1)
    : t.innerLines === 'all' || (t.innerLines === 'minimal' && spec.index === 1);
  const line = spec.withLine && spec.index > 0 && t.gridWidth > 0 && visible
    ? `list(${name}.${row ? 'get_horizontal_lines' : 'get_vertical_lines'}())${t.outerBorder ? '[1:-1]' : ''}[${spec.index - 1}]`
    : null;
  return { cells, line };
}

/** `revealTableStep` → `LaggedStart(*[FadeIn(c) for c in tabla.get_rows()[r]])` (o `get_columns()[c]`), con `Create` de su línea. */
function tableRevealCode(clip: Clip, object: Obj2D) {
  const t = object.tableData!;
  const parts = tableRevealParts(object.id, t, tableRevealOf(clip.parameters, t.rows, t.cols));
  const d = n(clip.duration);
  const cells = `LaggedStart(*[FadeIn(_m.set_opacity(1)) for _m in ${parts.cells}], lag_ratio=0.3`;
  return parts.line
    ? `AnimationGroup(Create(${parts.line}.set_stroke(opacity=1)), ${cells}), lag_ratio=0.1, run_time=${d})`
    : `${cells}, run_time=${d})`;
}

/** Helpers Python de los sólidos 3D: misma matriz `Rz · Rx · Ry` y mismas fases de `Create` que el editor. */
const SOLID_HELPER = `def solid_matrix(rot_x, rot_y, rot_z):
    return rotation_matrix(rot_z * DEGREES, OUT) @ rotation_matrix(rot_x * DEGREES, RIGHT) @ rotation_matrix(rot_y * DEGREES, UP)


def solid_dashed(line, num_dashes):
    return DashedVMobject(line, num_dashes=num_dashes, dashed_ratio=0.55)
`;

const SOLID_CREATE_HELPER = `def create_solid(solid, run_time):
    # Primero se trazan las aristas y después se rellenan las caras.
    faces, edges = solid[0], solid[1]
    full_faces, full_edges = faces.copy(), edges.copy()
    if len(solid) > 4:
        full_notes, full_labels = solid[2].copy(), solid[4].copy()

    def update(_mob, alpha):
        drawn = min(1, alpha / 0.65)
        filled = smooth(max(0, (alpha - 0.65) / 0.35))
        for part, full in zip(edges.family_members_with_points(), full_edges.family_members_with_points()):
            part.pointwise_become_partial(full, 0, drawn)
        for part, full in zip(faces.family_members_with_points(), full_faces.family_members_with_points()):
            part.set_fill(opacity=full.get_fill_opacity() * filled)
        if len(solid) > 4:
            # Arcos y segmentos auxiliares con las aristas; etiquetas con las caras.
            for part, full in zip(solid[2].family_members_with_points(), full_notes.family_members_with_points()):
                part.pointwise_become_partial(full, 0, drawn)
            for part, full in zip(solid[4].family_members_with_points(), full_labels.family_members_with_points()):
                part.set_fill(opacity=full.get_fill_opacity() * filled)

    return UpdateFromAlphaFunc(solid, update, run_time=run_time, rate_func=linear)
`;

const SOLID_PART_HELPER = `def hide_part(*mobs):
    # Ángulo o etiqueta con entrada propia: sigue dentro del grupo del sólido (rota con él), pero invisible.
    for mob in mobs:
        for part in mob.family_members_with_points():
            part.saved_opacity = (part.get_stroke_opacity(), part.get_fill_opacity())
            part.set_stroke(opacity=0)
            part.set_fill(opacity=0)


def show_part(mob):
    for part in mob.family_members_with_points():
        if hasattr(part, "saved_opacity"):
            stroke, fill = part.saved_opacity
            part.set_stroke(opacity=stroke)
            part.set_fill(opacity=fill)
    return mob


def flash_edge(line, color, width, run_time):
    # Resalta una arista real: aparece y se desvanece sobre ella.
    def update(mob, alpha):
        mob.set_stroke(color=color, width=width, opacity=there_and_back(alpha))

    return UpdateFromAlphaFunc(line, update, run_time=run_time, rate_func=linear)
`;

interface SolidPartMobjects { strokes: string[]; labels: string[]; edges: string[] }

/**
 * Posición de cada ángulo y etiqueta dentro de los grupos `<id>_notes` / `<id>_labels` que genera `solidCode`:
 * `reveal` = lo que cada parte con entrada propia debe mostrar (un segmento compartido va con la primera que entra) y
 * `pulse` = lo que resalta su `Indicate`. `edges` son líneas invisibles sobre las aristas etiquetadas.
 */
function solidPartLayout(object: Obj2D, clips: readonly Clip[]) {
  const notes = solidAnnotations(object.solid!);
  const entrances = new Map<string, number>();
  const indicated = new Set<string>();
  for (const clip of clips) {
    const part = clip.targetId === object.id ? solidSubElementOf(clip)?.part : undefined;
    if (!part) continue;
    if (clip.type === 'indicate') indicated.add(part);
    else entrances.set(part, Math.min(entrances.get(part) ?? Infinity, clip.start));
  }
  const reveal = new Map<string, SolidPartMobjects>();
  const pulse = new Map<string, SolidPartMobjects>();
  const put = (map: Map<string, SolidPartMobjects>, part: string, kind: keyof SolidPartMobjects, ref: string) => {
    const entry = map.get(part) ?? { strokes: [], labels: [], edges: [] };
    map.set(part, entry);
    entry[kind].push(ref);
  };
  const add = (owners: string[], kind: keyof SolidPartMobjects, ref: string) => {
    for (const owner of owners) put(pulse, owner, kind, ref);
    if (!owners.every((owner) => entrances.has(owner))) return;
    put(reveal, [...owners].sort((a, b) => entrances.get(a)! - entrances.get(b)!)[0], kind, ref);
  };
  const arcs = notes.angles.filter((angle) => angle.points.length);
  const labels = notes.labels.filter((label) => !solidLatexFailed(label.tex));
  notes.segmentOwners.forEach((owners, i) => add(owners, 'strokes', `${object.id}_notes[${i}]`));
  arcs.forEach((angle, i) => add([`angle:${angle.id}`], 'strokes', `${object.id}_notes[${notes.segments.length + i}]`));
  labels.forEach((label, i) => add([label.part], 'labels', `${object.id}_labels[${i}]`));
  // Solo las aristas con `Indicate` necesitan una línea propia, a continuación de los arcos.
  const highlights = notes.labels.filter((label) => label.ends && indicated.has(label.part));
  highlights.forEach((label, i) => put(pulse, label.part, 'edges', `${object.id}_notes[${notes.segments.length + arcs.length + i}]`));
  return { reveal, pulse, highlights };
}

/** Animación de un clip de ángulo o etiqueta; `null` si no tiene nada que animar (ya no existe o no se exporta). */
function solidPartAnimation(clip: Clip, object: Obj2D, clips: readonly Clip[]): string | null {
  const sub = solidSubElementOf(clip)!;
  if (sub.kind === 'face') return solidFaceAnimation(clip, object, clips, sub.id);
  const part = sub.part;
  const layout = solidPartLayout(object, clips);
  const duration = `run_time=${n(clip.duration)}`;
  let items: string[] = [];
  if (clip.type === 'indicate') {
    const target = layout.pulse.get(part);
    if (!target) return null;
    const color = quoted(cssColor(String(clip.parameters.color)) ?? '#ffff00');
    const factor = n(typeof clip.parameters.scale === 'number' ? clip.parameters.scale : 1.3);
    items = [
      ...target.labels.map((ref) => `Indicate(${ref}, scale_factor=${factor}, color=${color}, ${duration})`),
      ...target.strokes.map((ref) => `Indicate(${ref}, scale_factor=1, color=${color}, ${duration})`),
      ...target.edges.map((ref) => `flash_edge(${ref}, ${color}, ${n(Math.max(2, object.solid!.strokeWidth) * 2.5 * object.scale)}, ${n(clip.duration)})`),
    ];
  } else {
    // Solo la primera entrada revela la parte: las posteriores no tienen nada oculto.
    const first = clips.filter((c) => c.targetId === object.id && c.parameters.subElementId === clip.parameters.subElementId && c.type !== 'indicate')
      .sort((a, b) => a.start - b.start)[0];
    const target = first === clip ? layout.reveal.get(part) : undefined;
    if (!target) return null;
    const draw = clip.type === 'draw';
    items = [
      ...target.strokes.map((ref) => `${draw ? 'Create' : 'FadeIn'}(show_part(${ref}), ${duration})`),
      ...target.labels.map((ref) => `${draw ? 'Write' : 'FadeIn'}(show_part(${ref}), ${duration})`),
    ];
  }
  return items.length ? `AnimationGroup(${items.join(', ')})` : null;
}

/** Animación de una cara: `Indicate`, «Cambiar Color» o `FadeIn` sobre su polígono dentro de `<id>[0]`. */
function solidFaceAnimation(clip: Clip, object: Obj2D, clips: readonly Clip[], faceId: string): string | null {
  const index = solidFaces(object.solid!).findIndex((face) => face.id === faceId);
  if (index < 0) return null;
  const face = `${object.id}[0][${index}]`;
  const params = clip.parameters;
  const timing = `run_time=${n(clip.duration)}`;
  if (clip.type === 'indicate') return `Indicate(${face}, scale_factor=1, color=${quoted(cssColor(String(params.color)) ?? '#ffff00')}, ${timing})`;
  if (clip.type === 'appear') {
    const first = clips.filter((c) => c.targetId === object.id && c.type === 'appear' && c.parameters.subElementId === params.subElementId)
      .sort((a, b) => a.start - b.start)[0];
    return first === clip ? `ApplyMethod(${face}.set_fill, None, ${n(object.solid!.fillOpacity)}, ${timing})` : null;
  }
  if (params.revertOnEnd === true) return colorChangeCode({ ...clip, parameters: { ...params, strokeEnabled: false } }, face);
  if (params.fillEnabled === false) return null;
  const fill = cssColor(typeof params.targetFillColor === 'string' ? params.targetFillColor : undefined);
  const opacity = typeof params.targetFillOpacity === 'number' ? Math.min(1, Math.max(0, params.targetFillOpacity)) : null;
  if (!fill && opacity === null) return null;
  return `ApplyMethod(${face}.set_fill, ${fill ? quoted(fill) : 'None'}${opacity !== null ? `, ${n(opacity)}` : ''}, ${timing}, rate_func=smooth)`;
}

const SOLID_ROTATE_HELPER = `def rotate_solid(solid, start, delta, center, roll, run_time):
    state = {"matrix": solid_matrix(*start)}
    screen = rotation_matrix(roll * DEGREES, OUT)

    def update(mob, alpha):
        now = solid_matrix(*(np.array(start) + np.array(delta) * alpha))
        matrix = screen @ now @ state["matrix"].T @ screen.T
        if len(mob) > 4:
            # Las etiquetas no se deforman: siguen a su punto de anclaje, que sí gira.
            for part in mob.submobjects[:4]:
                part.apply_matrix(matrix, about_point=center)
            for anchor, label in zip(mob[3], mob[4]):
                label.move_to(anchor.get_center())
        else:
            mob.apply_matrix(matrix, about_point=center)
        state["matrix"] = now

    return UpdateFromAlphaFunc(solid, update, run_time=run_time)
`;

/**
 * Cilindro, cono o esfera con regiones propias: una pieza por región, en el orden de `solidFaces` y ya con el eje
 * vertical, en lugar de la clase nativa (así `<id>[0][i]` es la región `i`).
 */
function solidRegionCode(solid: NonNullable<Obj2D['solid']>, faces: string, u: (v: number) => string): string[] {
  const r = u(solid.r), half = u(solid.h / 2);
  const surface = (point: string, vRange: string, resolution: string) =>
    `Surface(lambda u, v: np.array([${point}]), u_range=[0, TAU], v_range=[${vRange}], resolution=${resolution}, checkerboard_colors=False)`;
  const disc = (y: string) => `Circle(radius=${r}).rotate(PI / 2, axis=RIGHT).shift(${y} * UP)`;
  const regions = solid.type === 'sphere'
    ? ['0, PI / 2', '-PI / 2, 0'].map((range) => surface(`${r} * np.cos(v) * np.cos(u), ${r} * np.sin(v), ${r} * np.cos(v) * np.sin(u)`, range, '(24, 8)'))
    : solid.type === 'cylinder'
      ? [disc(half), disc(`-${half}`), surface(`${r} * np.cos(u), v, ${r} * np.sin(u)`, `-${half}, ${half}`, '(24, 1)')]
      : [disc(`-${half}`), surface(`${r} * (1 - v) * np.cos(u), -${half} + ${u(solid.h)} * v, ${r} * (1 - v) * np.sin(u)`, '0, 1', '(24, 8)')];
  return [`${faces} = VGroup(\n            ${regions.join(',\n            ')},\n        )`];
}

/**
 * Sólido 3D → `VGroup(caras, aristas)`. Las caras son las clases nativas (`Cube`, `Prism`, `Cylinder`, `Cone`,
 * `Sphere`; la pirámide, un `Polyhedron` porque Manim CE no tiene `Pyramid`). Las aristas, generatrices y arcos son
 * los mismos del editor para la vista inicial (las ocultas, discontinuas).
 */
function solidCode(object: Obj2D, style: NodeStyle, width: number, height: number, clips: readonly Clip[]): string[] {
  const solid = object.solid!;
  const name = object.id;
  const unit = FRAME_HEIGHT / height;
  const u = (v: number) => n(v * unit);
  const vec = (p: { x: number; y: number; z: number }) => `[${u(p.x)}, ${u(p.y)}, ${u(p.z)}]`;
  const faces = `${name}_faces`;
  const edges = `${name}_edges`;
  const lines: string[] = [];
  const ownFaces = solidFaces(solid);
  const usesFaces = Object.keys(solid.faceColors).length > 0
    || clips.some((c) => c.targetId === object.id && solidSubElementOf(c)?.kind === 'face');
  if (usesFaces && (solid.type === 'cylinder' || solid.type === 'cone' || solid.type === 'sphere')) {
    lines.push(...solidRegionCode(solid, faces, u));
  } else if (solid.type === 'box') {
    lines.push(solid.w === solid.h && solid.h === solid.d
      ? `${faces} = Cube(side_length=${u(solid.w)})`
      : `${faces} = Prism(dimensions=[${u(solid.w)}, ${u(solid.h)}, ${u(solid.d)}])`);
  } else if (solid.type === 'cylinder') {
    lines.push(`${faces} = Cylinder(radius=${u(solid.r)}, height=${u(solid.h)})`,
      `${faces}.rotate(-PI / 2, axis=RIGHT, about_point=ORIGIN)`);
  } else if (solid.type === 'cone') {
    lines.push(`${faces} = Cone(base_radius=${u(solid.r)}, height=${u(solid.h)}, show_base=True)`,
      `${faces}.rotate(-PI / 2, axis=RIGHT, about_point=ORIGIN)`, `${faces}.move_to(ORIGIN)`);
  } else if (solid.type === 'sphere') {
    lines.push(`${faces} = Sphere(radius=${u(solid.r)})`, `${faces}.rotate(-PI / 2, axis=RIGHT, about_point=ORIGIN)`);
  } else {
    const model = solidPolyhedron(solid)!;
    lines.push(`${faces} = Polyhedron(vertex_coords=[${model.vertices.map(vec).join(', ')}], faces_list=${JSON.stringify(model.faces)}).faces`);
  }
  if (solid.type === 'box' && usesFaces) {
    // Cada cara se elige por su dirección (antes de girar) y queda en el orden del editor.
    lines.push(`${faces} = VGroup(*[max(${faces}, key=lambda face: np.dot(face.get_center(), side)) for side in (OUT, IN, RIGHT, LEFT, UP, DOWN)])`);
  }
  lines.push(
    `${faces}.set_fill(color=${quoted(cssColor(solid.fill) ?? '#58C4DD')}, opacity=${n(solid.fillOpacity)})`,
    ...ownFaces.flatMap(({ id }, i) => {
      const own = cssColor(solid.faceColors[id]);
      return own ? [`${faces}[${i}].set_fill(color=${quoted(own)})`] : [];
    }),
    `${faces}.set_stroke(width=0)`,
    `${faces}.apply_matrix(solid_matrix(${n(solid.rotX)}, ${n(solid.rotY)}, ${n(solid.rotZ)}), about_point=ORIGIN)`,
  );
  const color = quoted(cssColor(solid.stroke) ?? '#FFFFFF');
  const parts = solidMesh(solid).edges
    .filter((edge) => solid.strokeWidth > 0 && (!edge.hidden || solid.dashedHiddenEdges))
    .map((edge) => {
      const guide = edge.kind === 'guide';
      const opacity = edge.hidden ? (guide ? 0.35 : 0.6) : guide ? 0.6 : 1;
      const line = `VMobject().set_points_as_corners([${edge.points.map(vec).join(', ')}])`
        + `.set_stroke(color=${color}, width=${n(solid.strokeWidth * (guide ? 0.6 : 1) * object.scale)}, opacity=${n(opacity)})`;
      if (!edge.hidden) return line;
      const length = edge.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - edge.points[i].x, p.y - edge.points[i].y), 0);
      return `solid_dashed(${line}, ${Math.max(2, Math.min(60, Math.round(length / 14)))})`;
    });
  const group = (items: string[]) => `VGroup(${items.length ? `\n            ${items.join(',\n            ')},\n        ` : ''})`;
  lines.push(`${edges} = ${group(parts)}`);
  const notes = solidAnnotations(solid);
  if (notes.angles.length || notes.segments.length || notes.labels.length) {
    const auxWidth = Math.max(1, solid.strokeWidth * 0.7) * object.scale;
    const strokes = notes.segments.map(([a, b]) => {
      const num = Math.max(2, Math.min(60, Math.round(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 14)));
      return `solid_dashed(Line(${vec(a)}, ${vec(b)}).set_stroke(color=${color}, width=${n(auxWidth)}, opacity=0.85), ${num})`;
    });
    for (const angle of notes.angles) {
      if (!angle.points.length) continue;
      const g = angle.geometry;
      // `Angle` y `RightAngle` solo calculan en el plano XY: se construyen ahí y se llevan al plano real.
      const length = g.radius * 1.5;
      const end = `[${u(length * Math.cos(g.theta))}, ${u(length * Math.sin(g.theta))}, 0]`;
      const rays = `Line(ORIGIN, [${u(length)}, 0, 0]), Line(ORIGIN, ${end})`;
      const shape = Math.PI - g.theta < 1e-4 ? `Arc(radius=${u(g.radius)}, start_angle=0, angle=PI)`
        : angle.right ? `RightAngle(${rays}, length=${u(g.radius * RIGHT_ANGLE_SIDE)})`
          : `Angle(${rays}, radius=${u(g.radius)})`;
      const normal = { x: g.u.y * g.w.z - g.u.z * g.w.y, y: g.u.z * g.w.x - g.u.x * g.w.z, z: g.u.x * g.w.y - g.u.y * g.w.x };
      const basis = [g.u, g.w, normal].map((p) => `[${n(p.x)}, ${n(p.y)}, ${n(p.z)}]`).join(', ');
      strokes.push(`${shape}.set_stroke(color=${quoted(cssColor(angle.color) ?? '#FFD166')}, width=${n(angle.width * object.scale)})`
        + `.apply_matrix(np.column_stack([${basis}]), about_point=ORIGIN).shift(${vec(g.vertex)})`);
    }
    const layout = solidPartLayout(object, clips);
    for (const label of layout.highlights) {
      strokes.push(`Line(${vec(label.ends![0])}, ${vec(label.ends![1])}).set_stroke(color=${color}, width=${n(solid.strokeWidth * object.scale)}, opacity=0)`);
    }
    const labels = notes.labels.filter((label) => !solidLatexFailed(label.tex));
    // Misma altura de letra que en el editor (en Manim, `font_size=48` equivale a 0,5 unidades de em).
    const fontSize = n(solid.labelSize * unit * 96);
    lines.push(
      `${name}_notes = ${group(strokes)}`,
      `${name}_anchors = ${group(labels.map((label) => `VectorizedPoint(${vec(label.at)})`))}`,
      `${name}_labels = ${group(labels.map((label) => `MathTex(${quoted(label.tex)}, font_size=${fontSize}, color=${quoted(cssColor(label.color) ?? '#FFFFFF')}).move_to(${vec(label.at)})`))}`,
      `${name} = VGroup(${faces}, ${edges}, ${name}_notes, ${name}_anchors, ${name}_labels)`,
    );
  } else {
    lines.push(`${name} = VGroup(${faces}, ${edges})`);
  }
  const opacity = style.opacity ?? 1;
  if (opacity !== 1) lines.push(`${name}.fade(${n(1 - opacity)})`);
  if (object.scale !== 1) lines.push(`${name}.scale(${n(object.scale)}, about_point=ORIGIN)`);
  if (object.rotation) lines.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, axis=OUT, about_point=ORIGIN)`);
  lines.push(`${name}.shift(${stagePoint(object, width, height)})`);
  const hidden = [...solidPartLayout(object, clips).reveal.values()].flatMap((part) => [...part.strokes, ...part.labels]);
  if (hidden.length) lines.push(`hide_part(${hidden.join(', ')})`);
  // Caras con FadeIn propio: transparentes hasta su clip.
  ownFaces.forEach(({ id }, i) => {
    const fades = clips.some((c) => c.targetId === object.id && c.type === 'appear' && c.parameters.subElementId === `solid-face:${id}`);
    if (fades) lines.push(`${name}[0][${i}].set_fill(opacity=0)`);
  });
  return lines;
}

/** Clips propios de un sólido; `undefined` = se usa la animación genérica (FadeIn, Pop, salidas…). */
function solidAnimation(clip: Clip, object: Obj2D, clips: readonly Clip[], width: number, height: number): string | null | undefined {
  const name = object.id;
  const params = clip.parameters;
  const duration = `run_time=${n(clip.duration)}`;
  if (clip.type === 'draw') return `create_solid(${name}, ${n(clip.duration)})`;
  if (clip.type === 'rotate3d') {
    const start = solidAnglesAt(object.solid!, clips.filter((c) => c !== clip && c.start < clip.start), name, Number.MAX_SAFE_INTEGER);
    const delta = rotate3dSpecOf(params);
    return `rotate_solid(${name}, (${n(start.rotX)}, ${n(start.rotY)}, ${n(start.rotZ)}), (${n(delta.x)}, ${n(delta.y)}, ${n(delta.z)}), `
      + `${stagePoint(object, width, height)}, ${n(-object.rotation)}, ${n(clip.duration)})`;
  }
  if (clip.type === 'rotate') {
    const degrees = params.mode === 'spin' && typeof params.speed === 'number'
      ? params.speed * clip.duration : typeof params.angle === 'number' ? params.angle : 360;
    return `Rotate(${name}, angle=${n(-degrees)} * DEGREES, axis=OUT, about_point=${stagePoint(object, width, height)}, ${duration})`;
  }
  if (clip.type === 'indicate') {
    return `Indicate(${name}, scale_factor=${n(typeof params.scale === 'number' ? params.scale : 1.3)}, color=${quoted(cssColor(String(params.color)) ?? '#ffff00')}, ${duration})`;
  }
  if (clip.type === 'colorChange') {
    // El relleno va a las caras y el contorno a las aristas.
    const changes = [
      colorChangeCode({ ...clip, parameters: { ...params, strokeEnabled: false } }, `${name}[0]`),
      colorChangeCode({ ...clip, parameters: { ...params, fillEnabled: false } }, `${name}[1]`),
    ].filter(Boolean);
    return changes.length ? `AnimationGroup(${changes.join(', ')})` : null;
  }
  return undefined;
}

/** Ink: gota con `set_fill([inicio, fin])`, reflejos y ojos como polígonos (pose de reposo). */
function inkCode(object: Obj2D, width: number, height: number): string[] {
  const ink = normalizeInk(object.ink);
  const unit = FRAME_HEIGHT / height;
  const shapes = inkShapes(ink);
  const name = object.id;
  const corners = (points: { x: number; y: number }[]) => points.map((p) => `[${n(p.x * unit)}, ${n(-p.y * unit)}, 0]`).join(', ');
  const part = (suffix: string, points: { x: number; y: number }[], color: string, opacity: number) =>
    `${name}_${suffix} = Polygon(${corners(points)}).set_fill(${quoted(color)}, opacity=${n(opacity)}).set_stroke(width=0)`;
  const angle = (ink.gradientAngle * Math.PI) / 180;
  const direction = ink.gradientType === 'linear' ? [Math.cos(angle), -Math.sin(angle)] : [0.7, -0.7];
  const fill = ink.fillMode === 'solid' ? quoted(ink.fillColorStart) : `[${quoted(ink.fillColorStart)}, ${quoted(ink.fillColorEnd)}]`;
  const lines = [
    `${name}_body = VMobject()`,
    `${name}_body.set_points_as_corners([${corners([...shapes.body, shapes.body[0]])}])`,
    ...(ink.fillMode === 'gradient' ? [`${name}_body.set_sheen_direction(np.array([${n(direction[0])}, ${n(direction[1])}, 0.0]))`] : []),
    `${name}_body.set_fill(${fill}, opacity=1)`,
    `${name}_body.set_stroke(color=${quoted(ink.strokeColor)}, width=${n(ink.strokeWidth)})`,
    part('specular', shapes.specular, shapes.shine, 0.5),
    part('spark', shapes.spark, shapes.shine, 0.8),
    ...shapes.eyes.flatMap((eye, i) => [part(`eye${i}`, eye.white, '#FFFFFF', 1), part(`pupil${i}`, eye.pupil, '#07080D', 1)]),
    `${name} = VGroup(${name}_body, ${name}_specular, ${name}_spark, ${name}_eye0, ${name}_pupil0, ${name}_eye1, ${name}_pupil1)`,
    `${name}.scale(${n(object.scale)}, about_point=ORIGIN)`,
  ];
  if (object.rotation) lines.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, about_point=ORIGIN)`);
  lines.push(`${name}.shift(${stagePoint(object, width, height)})`);
  return lines;
}

const INK_HELPER = `def ink_gesture(ink, kind, run_time):
    # Aproximación de los estados de Ink: estiramiento con área constante, salto y temblor.
    saved = ink.copy()

    def update(mob, alpha):
        mob.become(saved)
        t = alpha * run_time
        env = max(0.0, min(1.0, alpha * 5, (1 - alpha) * 5))
        s, dx, dy, lean = 1.0, 0.0, 0.0, 0.0
        if kind == "calm":
            s = 1 + 0.025 * np.sin(TAU * 0.45 * t)
        elif kind == "curiosity":
            s, lean = 1.06, -8 * DEGREES
        elif kind == "joy":
            jumps = max(1, round(run_time / 1.2))
            u = (t * jumps / run_time) % 1
            if u < 0.18:
                s = 1 - 0.24 * np.sin(u / 0.18 * PI / 2)
            elif u < 0.66:
                a = (u - 0.18) / 0.48
                dy, s = 0.9 * 4 * a * (1 - a), 1 + 0.25 * abs(1 - 2 * a)
            else:
                q = (u - 0.66) / 0.34
                s = 1 - 0.3 * np.sin(q * TAU) * (1 - q)
        elif kind == "surprise":
            s = 1.08 + 0.26 * np.exp(-t / 0.22) * np.cos(TAU * 3 * t)
        elif kind == "confusion":
            lean = 6 * DEGREES * np.sin(TAU * 0.55 * t)
        elif kind == "fear":
            s, dx = 0.74, 0.035 * np.sin(TAU * 13 * t)
        elif kind == "anger":
            s, dx = 0.94, 0.015 * np.sin(TAU * 17 * t)
        elif kind == "sadness":
            s = 0.86
        s = 1 + (s - 1) * env
        base = mob.get_bottom()
        mob.stretch(1 / s, 0, about_point=base)
        mob.stretch(s, 1, about_point=base)
        mob.rotate(lean * env, about_point=base)
        mob.shift([dx * env, dy * env, 0])

    return UpdateFromAlphaFunc(ink, update, run_time=run_time, rate_func=linear)


def ink_peek(ink, hidden, shown, run_time):
    # Asomarse: entra desde el escondite, se queda y vuelve a ocultarse; al final regresa a su sitio.
    saved = ink.copy()

    def update(mob, alpha):
        mob.become(saved)
        if alpha >= 1:
            return
        ramp = min(0.45, run_time * 0.3) / run_time
        q = smooth(max(0.0, min(1.0, alpha / ramp, (1 - alpha) / ramp)))
        mob.shift(np.array(hidden) * (1 - q) + np.array(shown) * q)

    return UpdateFromAlphaFunc(ink, update, run_time=run_time, rate_func=linear)
`;

function objectCode(object: SceneObject, style: NodeStyle, width: number, height: number, styles: Project['styles'], ownGuides?: ReadonlySet<string>, threeD = false, clips: readonly Clip[] = []) {
  if (object.solid) return solidCode(object, style, width, height, clips);
  if (object.ink) return inkCode(object, width, height);
  if (object.plane) return planeCode(object, style, width, height, ownGuides, threeD, clips);
  if (object.tableData) return tableCode(object, style, width, height, clips);
  const name = object.id;
  const unit = FRAME_HEIGHT / height;
  const info = object.kind === 'formula' && object.tex && !object.vector ? texInfo(object) : null;
  let constructor: string;
  if (object.vector) constructor = vectorConstructor(object, unit);
  else if (object.kind === 'formula' && object.tex) constructor = `MathTex(${info?.tokens ? info.tokens.map(quoted).join(', ') : quoted(object.tex)})`;
  else constructor = `embedded_svg(${quoted(svgWithVertices(object.markup, object.id, styles))})`;

  const commands = [`${name} = ${constructor}`];
  const vector = object.vector;
  /** Líneas, flechas, arcos y trazados abiertos: su pintura principal es el trazo. */
  const strokeOnly = isLinearVector(vector);
  const path = vector && (isPathTool(vector.tool) || arcHasTips(vector))
    ? pathCode(object, unit, style.strokeWidth ?? VECTOR_STROKE_WIDTH) : null;
  if (path?.points) commands.push(`${name}.set_points(${path.points})`);
  const arc = vector?.tool === 'arc' ? vector.arc : undefined;
  /** Sector o segmento: relleno translúcido y contorno, como en el editor. */
  const filledArc = !!arc && !strokeOnly;
  // Segmento: la cuerda une el final del arco con su inicio.
  if (arc?.arcMode === 'chord' && arcSweep(arc.sweepAngle) && Math.abs(arcSweep(arc.sweepAngle)) < 360) {
    commands.push(`${name}.add_line_to(${name}.get_start())`);
  }
  const fillAlpha = filledArc ? style.fillOpacity ?? ARC_FILL_OPACITY : 1;
  if (vector?.tool === 'text' || !vector) {
    commands.push(`if ${name}.width > 0: ${name}.scale_to_fit_width(${n(object.bw * unit)})`);
    if (vector?.tool === 'text') commands.push(`if ${name}.height > 0: ${name}.stretch_to_fit_height(${n(object.bh * unit)})`);
  }

  const defaultFormulaColor = object.kind === 'formula'
    ? object.markup.match(/style="[^"]*\bcolor:(#[\da-f]{6})/i)?.[1] : undefined;
  const fill = strokeOnly ? undefined : cssColor(style.fill) ?? (vector ? VECTOR_FILL : defaultFormulaColor);
  const stroke = cssColor(style.stroke) ?? (strokeOnly || filledArc ? VECTOR_STROKE : undefined);
  // Arcos y trazados abiertos no tienen relleno (las líneas y flechas de Manim tampoco lo muestran).
  const hiddenFill = (!!path || !!arc) && strokeOnly ? true : style.fill === 'none' || style.fill === 'transparent';
  const hiddenStroke = style.stroke === 'none' || style.stroke === 'transparent';
  const opacity = style.opacity ?? 1;
  if (fill || hiddenFill) {
    commands.push(`${name}.set_fill(${fill ? `color=${quoted(fill)}, ` : ''}opacity=${hiddenFill ? 0 : n(fillAlpha)})`);
  }
  const strokeWidth = style.strokeWidth ?? (strokeOnly || filledArc ? VECTOR_STROKE_WIDTH : vector ? 0 : undefined);
  if (stroke || hiddenStroke || strokeWidth !== undefined) {
    const args = [stroke && `color=${quoted(stroke)}`, strokeWidth !== undefined && `width=${n(strokeWidth)}`,
      `opacity=${hiddenStroke ? 0 : 1}`].filter(Boolean);
    commands.push(`${name}.set_stroke(${args.join(', ')})`);
  }
  // Degradado (lineal o radial): Manim lo aproxima con un degradado lineal en la dirección del ángulo.
  const gradient = style.fillGradient && style.fillGradient.mode !== 'solid' ? style.fillGradient : undefined;
  const stops = gradient ? [...gradient.stops].sort((a, b) => a.offset - b.offset).map((stop) => cssColor(stop.color)).filter((c): c is string => !!c) : [];
  if (gradient && stops.length >= 2) {
    const colors = `[${stops.map(quoted).join(', ')}]`;
    commands.push(strokeOnly ? `${name}.set_stroke(color=${colors})` : `${name}.set_fill(color=${colors}, opacity=${n(fillAlpha)})`);
    const angle = gradient.mode === 'linear' ? (gradient.angle * Math.PI) / 180 : Math.PI / 4;
    commands.push(`${name}.set_sheen_direction(${point(Math.cos(angle), -Math.sin(angle))})`);
  }
  if (vector?.tool === 'arrow' && vector.tip !== 'none') {
    const tip = vector.tip === 'open' ? 'ArrowTriangleTip' : 'ArrowTriangleFilledTip';
    const tipLength = n(Math.min(0.16, 0.25 * Math.hypot(object.bw, object.bh) * unit));
    commands.push(`${name}.add_tip(tip_shape=${tip}, tip_length=${tipLength})`);
    if (vector.tip === 'both') commands.push(`${name}.add_tip(at_start=True, tip_length=${tipLength})`);
  }
  const dashedArc = !!arc && style.lineStyle === 'dashed';
  if ((style.lineStyle === 'dotted' || dashedArc) && !hiddenStroke && (strokeWidth ?? 1) > 0) {
    // Arcos: los guiones se reparten por el perímetro con el mismo periodo que en el editor.
    const sw = strokeWidth ?? 4;
    const length = arc ? (Math.abs(arcSweep(arc.sweepAngle)) * Math.PI / 180) * (arcCircle(object.bw, object.bh).r
      + arcInnerRadius(arc, arcCircle(object.bw, object.bh).r)) : object.bw;
    const period = dashedArc ? 3 * sw + (style.dashGap ?? 2 * sw) : sw * 2.5;
    const count = Math.max(2, Math.min(180, Math.round(length / period)));
    const ratio = dashedArc ? n((3 * sw) / period) : '0.18';
    const outline = `DashedVMobject(${name}.copy().set_fill(opacity=0), num_dashes=${count}, dashed_ratio=${ratio})`;
    if (vector?.tool === 'arrow' && vector.tip !== 'none') {
      commands.push(`${name} = VGroup(${outline}, *${name}.get_tips())`);
    } else if (!strokeOnly) {
      commands.push(`${name} = VGroup(${name}.copy().set_stroke(width=0), ${outline})`);
    } else {
      commands.push(`${name} = ${outline}`);
    }
  }
  if (path?.tips.length) {
    // Puntas de los trazados abiertos y arcos: los mismos polígonos del editor, del color del trazo.
    const tipColor = (strokeOnly && stops.length ? stops[stops.length - 1] : undefined) ?? stroke ?? VECTOR_STROKE;
    const tips = path.tips.map((pts) => `Polygon(${pts.join(', ')}, stroke_width=0, fill_color=${quoted(tipColor)}, fill_opacity=${hiddenStroke ? 0 : 1})`);
    commands.push(`${name} = VGroup(${name}, ${tips.join(', ')})`);
  }
  if (opacity !== 1) commands.push(`${name}.fade(${n(1 - opacity)})`);
  // Polígonos, trazados y arcos: geometría relativa al centro de su caja (se escalan y giran sobre ese punto).
  const pivot = vector?.tool === 'polygon' || vector?.endpoints || path || arc ? ', about_point=ORIGIN' : '';
  if (object.scale !== 1) commands.push(`${name}.scale(${n(object.scale)}${pivot})`);
  if (object.rotation) commands.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, axis=OUT${pivot})`);
  commands.push(`${name}.${pivot ? 'shift' : 'move_to'}(${stagePoint(object, width, height)})`);
  if (info) commands.push(...glyphCommands(object, info));
  if (hasMarks(vector)) {
    const marks = shapeMarksCode(object, width, height, clips);
    if (marks.length && opacity !== 1) marks.push(`${name}[1].fade(${n(1 - opacity)})`);
    commands.push(...marks);
  }
  return commands;
}

/** Figuras cuyo centro geométrico (con sus marcas) no es el de la caja: giran y se trasladan respecto de él. */
const offCenter = (vector: Obj2D['vector']) => !!vector && (vector.tool === 'polygon' || vector.tool === 'arc' || !!vector.endpoints || hasMarks(vector));

/** Posición de cada ángulo y etiqueta dentro de `<id>_notes` / `<id>_labels` y lo que cada parte muestra o resalta. */
function shapePartLayout(object: Obj2D) {
  const notes = shapeAnnotations(object.vector!, object.bw, object.bh, object.rotation);
  const drawn = notes.angles.filter((angle) => angle.sweep >= 1e-4 && angle.radius > 0);
  const labels = notes.labels.filter((label) => !solidLatexFailed(label.tex));
  const strokes: { part: string; angle: ShapeAngleMark; extension: boolean }[] = drawn.flatMap((angle) => [
    ...(angle.extension ? [{ part: `angle:${angle.id}`, angle, extension: true }] : []),
    { part: `angle:${angle.id}`, angle, extension: false },
  ]);
  return { strokes, labels, edges: labels.filter((label) => label.ends) };
}

/** Marcas de una figura plana: `Angle`, `RightAngle`, `DashedLine` y `MathTex`, en las coordenadas de la figura. */
function shapeMarksCode(object: Obj2D, width: number, height: number, clips: readonly Clip[]): string[] {
  const name = object.id;
  const unit = FRAME_HEIGHT / height;
  const at = (x: number, y: number) => point((x - object.bw / 2) * unit, (object.bh / 2 - y) * unit);
  const { strokes, labels, edges } = shapePartLayout(object);
  if (!strokes.length && !labels.length) return [];
  const color = (value: string) => quoted(cssColor(value) ?? '#FFFFFF');
  const shapes = strokes.map(({ angle, extension }) => {
    const { vertex, start, sweep, radius } = angle;
    const paint = (w: number) => `.set_stroke(color=${color(angle.color)}, width=${n(w * object.scale)})`;
    if (extension) {
      const [a, b] = angle.extension!;
      return `${angle.dashed ? 'DashedLine' : 'Line'}(${at(a.x, a.y)}, ${at(b.x, b.y)})${paint(Math.max(1, angle.width * 0.8))}`;
    }
    const ray = (theta: number) => `Line(${at(vertex.x, vertex.y)}, ${at(vertex.x + 2 * radius * Math.cos(theta), vertex.y + 2 * radius * Math.sin(theta))})`;
    // En Manim el eje y sube: el barrido antihorario va del rayo final al inicial del editor.
    const rays = `${ray(start + sweep)}, ${ray(start)}`;
    const collinear = Math.abs(Math.sin(sweep)) < 1e-3;
    const code = collinear ? `Arc(radius=${n(radius * unit)}, start_angle=${n(-(start + sweep))}, angle=${n(sweep)}, arc_center=${at(vertex.x, vertex.y)})`
      : angle.right ? `RightAngle(${rays}, length=${n(radius * RIGHT_ANGLE_SIDE * unit)})`
        : `Angle(${rays}, radius=${n(radius * unit)})`;
    return `${code}${paint(angle.width)}`;
  });
  shapes.push(...edges.map((label) => {
    const [a, b] = label.ends!;
    return `Line(${at(a.x, a.y)}, ${at(b.x, b.y)}).set_stroke(color=${color(label.color)}, width=${n(4 * object.scale)}, opacity=0)`;
  }));
  const fontSize = n(object.vector!.marks!.labelSize * unit * 96);
  // El giro propio de cada fórmula compensa el de la figura: quedan derechas, como en el editor.
  const upright = object.rotation ? `.rotate(${n(object.rotation)} * DEGREES)` : '';
  const texts = labels.map((label) => `MathTex(${quoted(label.tex)}, font_size=${fontSize}, color=${color(label.color)}).move_to(${at(label.x, label.y)})${upright}`);
  const group = (items: string[]) => (items.length ? `VGroup(\n            ${items.join(',\n            ')},\n        )` : 'VGroup()');
  const lines = [
    `${name}_notes = ${group(shapes)}`,
    `${name}_labels = ${group(texts)}`,
    `${name}_marks = VGroup(${name}_notes, ${name}_labels)`,
  ];
  if (object.scale !== 1) lines.push(`${name}_marks.scale(${n(object.scale)}, about_point=ORIGIN)`);
  if (object.rotation) lines.push(`${name}_marks.rotate(${n(-object.rotation)} * DEGREES, axis=OUT, about_point=ORIGIN)`);
  lines.push(`${name}_marks.shift(${stagePoint(object, width, height)})`);
  // Las partes con entrada propia nacen ocultas.
  const own = new Set(clips.filter((c) => c.targetId === name && (c.type === 'draw' || c.type === 'appear'))
    .map((c) => shapeSubElementOf(c)?.part));
  const hidden = [
    ...strokes.flatMap((s, i) => (own.has(s.part) ? [`${name}_notes[${i}]`] : [])),
    ...labels.flatMap((label, i) => (own.has(label.part) ? [`${name}_labels[${i}]`] : [])),
  ];
  return [...lines, `${name} = VGroup(${name}, ${name}_marks)`, ...(hidden.length ? [`hide_part(${hidden.join(', ')})`] : [])];
}

/** Animación de un clip de ángulo o etiqueta 2D; `null` si no tiene nada propio que animar. */
function shapePartAnimation(clip: Clip, object: Obj2D, clips: readonly Clip[]): string | null {
  const part = shapeSubElementOf(clip)!.part;
  const { strokes, labels, edges } = shapePartLayout(object);
  const duration = `run_time=${n(clip.duration)}`;
  const own = (list: { part: string }[], group: string, offset = 0) =>
    list.flatMap((item, i) => (item.part === part ? [`${object.id}_${group}[${i + offset}]`] : []));
  let items: string[];
  if (clip.type === 'indicate') {
    const color = quoted(cssColor(String(clip.parameters.color)) ?? '#ffff00');
    const factor = n(typeof clip.parameters.scale === 'number' ? clip.parameters.scale : 1.3);
    items = [
      ...own(labels, 'labels').map((ref) => `Indicate(${ref}, scale_factor=${factor}, color=${color}, ${duration})`),
      ...own(strokes, 'notes').map((ref) => `Indicate(${ref}, scale_factor=1, color=${color}, ${duration})`),
      ...own(edges, 'notes', strokes.length).map((ref) => `flash_edge(${ref}, ${color}, ${n(10 * object.scale)}, ${n(clip.duration)})`),
    ];
  } else {
    const first = clips.filter((c) => c.targetId === object.id && c.parameters.subElementId === clip.parameters.subElementId && c.type !== 'indicate')
      .sort((a, b) => a.start - b.start)[0];
    if (first !== clip) return null;
    const draw = clip.type === 'draw';
    const lines = own(strokes, 'notes').map((ref) => `${draw ? 'Create' : 'FadeIn'}(show_part(${ref}), ${duration})`);
    const texts = own(labels, 'labels').map((ref) => `${draw ? 'Write' : 'FadeIn'}(show_part(${ref}), ${duration})`);
    // `Create`: primero el arco y la prolongación, después la fórmula.
    if (draw && lines.length && texts.length) {
      const half = (list: string[]) => list.map((item) => item.replace(duration, `run_time=${n(clip.duration / 2)}`)).join(', ');
      return `Succession(AnimationGroup(${half(lines)}), AnimationGroup(${half(texts)}))`;
    }
    items = [...lines, ...texts];
  }
  return items.length ? `AnimationGroup(${items.join(', ')})` : null;
}

/** `Cambiar Color` → `mob.animate(run_time=…).set_fill(...).set_stroke(...)` (cambio permanente). */
function colorChangeCode(clip: Clip, variable: string, defaultStrokeWidth?: number): string | null {
  const params = clip.parameters;
  const fill = params.fillEnabled === false ? null : cssColor(typeof params.targetFillColor === 'string' ? params.targetFillColor : undefined);
  const stroke = params.strokeEnabled === false ? null : cssColor(typeof params.targetStrokeColor === 'string' ? params.targetStrokeColor : undefined);
  const opacity = params.fillEnabled !== false && typeof params.targetFillOpacity === 'number' ? Math.min(1, Math.max(0, params.targetFillOpacity)) : null;
  const calls: string[] = [];
  if (fill || opacity !== null) calls.push(`.set_fill(${[fill ? quoted(fill) : null, opacity !== null ? `opacity=${n(opacity)}` : null].filter(Boolean).join(', ')})`);
  const width = typeof params.targetStrokeWidth === 'number' ? Math.min(20, Math.max(0, params.targetStrokeWidth)) : defaultStrokeWidth;
  if (stroke) calls.push(`.set_stroke(color=${quoted(stroke)}${width !== undefined ? `, width=${n(width)}` : ''})`);
  if (!calls.length) return null;
  if (params.revertOnEnd === true) {
    // Ida y vuelta: 25 % hacia el color nuevo, espera del 50 % y regreso al estado previo. `variable.copy()` se
    // evalúa al construir la animación (antes de teñir), así que la vuelta restaura los colores exactos de antes.
    const quarter = n(clip.duration * 0.25);
    return `Succession(${variable}.animate(run_time=${quarter}, rate_func=smooth)${calls.join('')}, `
      + `Wait(${n(clip.duration * 0.5)}), Transform(${variable}, ${variable}.copy(), run_time=${quarter}, rate_func=smooth))`;
  }
  return `${variable}.animate(run_time=${n(clip.duration)}, rate_func=smooth)${calls.join('')}`;
}

/**
 * Animación Manim de un clip dirigido a una gráfica (`o1_f1`), a un punto (`o1_pt1`, VGroup con su círculo,
 * líneas guía y etiqueta) o a las líneas guía de un punto (`o1_pt1_lines`) de un plano.
 * `null` si el elemento no existe o no se exportó.
 */
function planeSubAnimation(clip: Clip, plane: NonNullable<Obj2D['plane']>, variable: string, kind: PlaneSubKind, id: string) {
  const geometry = normalizePlane(plane);
  const duration = `run_time=${n(clip.duration)}`;
  if (kind === 'rev') {
    const solid = geometry.revolutions?.find((entry) => entry.id === id);
    if (!solid?.visible || !expressionToPython(solid.expression)) return null;
    if (clip.type === 'draw') return `Create(${variable}, lag_ratio=0.02, ${duration})`;
    if (clip.type === 'appear') return `FadeIn(${variable}, ${duration})`;
    if (clip.type === 'disappear') return disappearCode(clip, variable);
    return null;
  }
  if (kind === 'vf') {
    // Campo vectorial completo (`ArrowVectorField`): Create hace crecer sus flechas con un leve escalonado.
    const field = geometry.vectorFields?.find((entry) => entry.id === id);
    if (!field?.visible || !expressionToPython3(field.exprX) || !expressionToPython3(field.exprY)) return null;
    if (clip.type === 'draw') return `Create(${variable}, lag_ratio=0.02, ${duration})`;
    if (clip.type === 'appear') return `FadeIn(${variable}, ${duration})`;
    if (clip.type === 'indicate') return `Indicate(${variable}, scale_factor=1, color=${quoted(cssColor(String(clip.parameters.color)) ?? '#ffff00')}, ${duration})`;
    if (clip.type === 'colorChange') return colorChangeCode(clip, variable);
    if (clip.type === 'disappear') return disappearCode(clip, variable);
    return null;
  }
  if (kind === 'guide') {
    const point = geometry.points?.find((entry) => entry.id === id);
    if (!point?.visible || !point.showGuideLines || point.x < geometry.xMin || point.x > geometry.xMax
      || point.y < geometry.yMin || point.y > geometry.yMax) return null;
    // Create / Write: cada línea se traza desde el punto hacia su eje, con un leve escalonado entre ambas.
    if (clip.type === 'draw') return `AnimationGroup(*[Create(_line) for _line in ${variable}], lag_ratio=0.6, ${duration})`;
    if (clip.type === 'appear') return `FadeIn(${variable}, ${duration})`;
    if (clip.type === 'indicate') return `Indicate(${variable}, scale_factor=1, color=${quoted(cssColor(String(clip.parameters.color)) ?? '#ffff00')}, ${duration})`;
    if (clip.type === 'colorChange') return colorChangeCode(clip, variable);
    if (clip.type === 'disappear') return disappearCode(clip, variable);
    return null;
  }
  if (kind === 'plot') {
    const plot = geometry.plots?.find((entry) => entry.id === id);
    if (!plot?.visible || !expressionToPython(plot.expression)) return null;
    if (clip.type === 'draw') return `Create(${variable}, ${duration})`;
    if (clip.type === 'appear') return `FadeIn(${variable}, ${duration})`;
    if (clip.type === 'indicate') return `Indicate(${variable}, scale_factor=${n(typeof clip.parameters.scale === 'number' ? clip.parameters.scale : 1.3)}, color=${quoted(cssColor(String(clip.parameters.color)) ?? '#ffff00')}, ${duration})`;
    if (clip.type === 'colorChange') return colorChangeCode(clip, variable);
    if (clip.type === 'disappear') return disappearCode(clip, variable);
    return null;
  }
  const point = geometry.points?.find((entry) => entry.id === id);
  if (!point?.visible || point.x < geometry.xMin || point.x > geometry.xMax || point.y < geometry.yMin || point.y > geometry.yMax) return null;
  const bare = !point.showGuideLines && !point.label;
  const grow = bare ? `GrowFromCenter(${variable}, ${duration})` : `GrowFromPoint(${variable}, ${variable}[0].get_center(), ${duration})`;
  if (clip.type === 'draw' || (clip.type === 'appear' && clip.parameters.mode === 'pop')) return grow;
  if (clip.type === 'appear') return `FadeIn(${variable}, ${duration})`;
  if (clip.type === 'indicate') return `Indicate(${variable}, scale_factor=${n(typeof clip.parameters.scale === 'number' ? clip.parameters.scale : 1.3)}, color=${quoted(cssColor(String(clip.parameters.color)) ?? '#ffff00')}, ${duration})`;
  if (clip.type === 'colorChange') return colorChangeCode(clip, variable);
  if (clip.type === 'disappear') return disappearCode(clip, variable);
  return null;
}

/** Desaparecer → `FadeOut(obj)` o `ShrinkToCenter(obj)`. */
function disappearCode(clip: Clip, variable: string) {
  return `${disappearModeOf(clip.parameters) === 'shrink' ? 'ShrinkToCenter' : 'FadeOut'}(${variable}, run_time=${n(clip.duration)})`;
}

/**
 * `highlightTable` → `SurroundingRectangle` (buff=0) sobre `get_cell` de la celda, o sobre el grupo de celdas de la fila /
 * columna (así cubre la casilla completa y no solo el texto). Con `revertOnEnd`: Create (25 %) → Wait (50 %) → FadeOut (25 %);
 * si no, solo Create y el rectángulo se queda en escena (`stay`).
 */
function tableHighlightCode(clip: Clip, object: Obj2D) {
  const t = object.tableData!;
  const spec = tableHighlightOf(clip.parameters, t.rows, t.cols);
  const row = spec.row + 1;
  const col = spec.col + 1;
  const target = spec.scope === 'row' ? `VGroup(*[${object.id}.get_cell((${row}, _c + 1)) for _c in range(${t.cols})])`
    : spec.scope === 'col' ? `VGroup(*[${object.id}.get_cell((_r + 1, ${col})) for _r in range(${t.rows})])`
      : `${object.id}.get_cell((${row}, ${col}))`;
  const color = quoted(cssColor(spec.color) ?? '#F4D03F');
  const rect = `SurroundingRectangle(${target}, color=${color}, buff=0, stroke_width=${n(spec.strokeWidth)}, fill_color=${color}, fill_opacity=${n(spec.fillOpacity)})`;
  const d = clip.duration;
  const code = spec.revertOnEnd
    ? `(lambda _box: Succession(Create(_box, run_time=${n(d * 0.25)}), Wait(run_time=${n(d * 0.5)}), FadeOut(_box, run_time=${n(d * 0.25)})))(${rect})`
    : `Create(${rect}, run_time=${n(d)})`;
  return { code, stay: !spec.revertOnEnd };
}

function animation(clip: Clip, object: SceneObject, width: number, height: number, scoped?: string) {
  const unit = FRAME_HEIGHT / height;
  const id = scoped ?? object.id;
  const params = clip.parameters;
  const duration = `run_time=${n(clip.duration)}`;
  switch (clip.type) {
    case 'draw': {
      const write = (object.kind === 'formula' || object.vector?.tool === 'text');
      const lag = write && typeof params.lagRatio === 'number' && params.lagRatio >= 0 ? `, lag_ratio=${n(params.lagRatio)}` : '';
      if (object.plane) return `Create(${id}, lag_ratio=0.02, ${duration})`;
      if (object.tableData) return `Create(${id}, lag_ratio=0.05, ${duration})`;
      return `${write ? 'Write' : 'Create'}(${id}${lag}, ${duration})`;
    }
    case 'appear': {
      if (params.mode === 'pop') return `GrowFromCenter(${id}, ${duration})`;
      const direction: Record<string, string> = { left: 'RIGHT', right: 'LEFT', up: 'DOWN', down: 'UP' };
      const offset = direction[String(params.direction)];
      const distance = typeof params.distance === 'number' ? params.distance : 120;
      return `FadeIn(${id}${offset ? `, shift=${offset} * ${n(distance * unit)}` : ''}, ${duration})`;
    }
    case 'rotate': {
      const degrees = params.mode === 'spin' && typeof params.speed === 'number'
        ? params.speed * clip.duration : typeof params.angle === 'number' ? params.angle : 360;
      const pivot = offCenter(object.vector) || object.ink
        ? `, about_point=${stagePoint(object, width, height)}` : '';
      return `Rotate(${id}, angle=${n(-degrees)} * DEGREES, axis=OUT${pivot}, ${duration})`;
    }
    case 'disappear':
      return disappearCode(clip, id);
    case 'glow':
    case 'radar':
      return `Indicate(${id}, color=${quoted(cssColor(String(params.color)) ?? '#fde047')}, ${duration})`;
    default:
      return undefined;
  }
}

const EQUATION_CLIPS = new Set<Clip['type']>(['indicate', 'colorChange', 'circumscribe', 'focus', 'transform', 'transformMatch']);

interface EquationEvent {
  code: string;
  /** Clave de serialización: los clips sobre el mismo alcance se encadenan. */
  key: string;
  overlay: boolean;
  /** «Mantener ecuación origen»: la copia se anima y el destino se restaura al terminar. */
  keep?: boolean;
  /** Mobjects destino que solo aparecen cuando empieza la transformación. */
  reveal: string[];
}

/** Énfasis y transformaciones de ecuaciones (Indicate, Circumscribe, FocusOn, Transform…). */
function equationAnimation(
  clip: Clip, object: Obj2D, project: Project, info: (object: Obj2D) => TexInfo, notes: Set<string>, unit: number,
): EquationEvent | null {
  const params = clip.parameters;
  const duration = `run_time=${n(clip.duration)}`;
  const own = object.kind === 'formula' && !object.vector ? info(object) : { tokens: null, count: 0 };
  const selection = selectionCode(object, params, own);
  if (own.count && !own.tokens && clipGlyphs(object, params)) notes.add('Ecuaciones complejas: los índices de glifos pueden diferir de los de MathTex (verifica con eq[0][i]).');
  const key = `${object.id}|${selection}`;
  const color = cssColor(typeof params.color === 'string' ? params.color : undefined) ?? '#ffff00';
  const destination = typeof params.to === 'string' && params.to !== object.id ? project.objects.find((entry) => entry.id === params.to) : undefined;
  const target = destination;

  switch (clip.type) {
    case 'indicate':
      return { key, overlay: false, reveal: [], code: `Indicate(${selection}, scale_factor=${n(typeof params.scale === 'number' ? params.scale : 1.3)}, color=${quoted(color)}, ${duration})` };
    case 'colorChange': {
      const code = colorChangeCode(clip, selection, own.count ? 2 : undefined);
      return code ? { key, overlay: false, reveal: [], code } : null;
    }
    case 'circumscribe':
      return { key, overlay: true, reveal: [], code: `Circumscribe(${selection}, color=${quoted(color)}, ${duration})` };
    case 'focus':
      return {
        key, overlay: true, reveal: [],
        code: `FocusOn(${selection}, color=${quoted(cssColor(typeof params.color === 'string' ? params.color : undefined) ?? '#888888')}, opacity=${n(typeof params.opacity === 'number' ? params.opacity : 0.2)}, ${duration})`,
      };
    case 'transform': {
      if (target) {
        const targetInfo = target.kind === 'formula' && !target.vector ? info(target) : { tokens: null, count: 0 };
        const termId = typeof params.toTerm === 'string' ? params.toTerm : '';
        const term = termId ? target.terms?.find((entry) => entry.id === termId) : undefined;
        const destCode = term && glyphGroup(target.id, targetInfo, term.glyphs) ? `${target.id}_${term.id}` : target.id;
        const type = params.replace ? 'ReplacementTransform' : 'Transform';
        // «Mantener ecuación origen»: se anima una copia y el origen permanece en escena.
        const keep = params.keep === true;
        return { key, overlay: keep, keep, reveal: [destCode], code: `${type}(${selection}${keep ? '.copy()' : ''}, ${destCode}, ${duration})` };
      }
      const chain: string[] = [];
      const factor = typeof params.scale === 'number' ? params.scale : 1;
      const turn = typeof params.rotation === 'number' ? params.rotation : 0;
      const dx = typeof params.dx === 'number' ? params.dx : 0;
      const dy = typeof params.dy === 'number' ? params.dy : 0;
      const opacity = typeof params.opacity === 'number' ? params.opacity : 1;
      const tint = cssColor(typeof params.color === 'string' ? params.color : undefined);
      if (factor !== 1) chain.push(`.scale(${n(factor)})`);
      if (turn) chain.push(`.rotate(${n(-turn)} * DEGREES)`);
      if (dx || dy) chain.push(`.shift(${point(dx * unit, -dy * unit)})`);
      if (tint) chain.push(`.set_color(${quoted(tint)})`);
      if (opacity !== 1) chain.push(`.set_opacity(${n(opacity)})`);
      return { key, overlay: false, reveal: [], code: `Transform(${selection}, ${selection}.copy()${chain.join('')}, ${duration})` };
    }
    case 'transformMatch': {
      if (!target || target.kind !== 'formula' || target.vector || object.kind !== 'formula' || !object.tex || !target.tex) return null;
      const exact = !!own.tokens && !!info(target).tokens;
      if (!exact) notes.add('TransformMatchingTex usa TransformMatchingShapes en ecuaciones complejas (empareja por forma de glifo).');
      const keep = params.keep === true;
      return {
        key: object.id, overlay: keep, keep, reveal: [target.id],
        code: `${exact ? 'TransformMatchingTex' : 'TransformMatchingShapes'}(${object.id}${keep ? '.copy()' : ''}, ${target.id}, ${duration})`,
      };
    }
    default:
      return null;
  }
}

/** Plantilla de fondo con retícula (cuadrícula o isométrica): líneas y nodos detrás de todos los objetos. */
function backgroundCode(bg: ReturnType<typeof resolveSceneBackground>, width: number, height: number): string[] {
  if (bg.type === 'solid') return [];
  const unit = FRAME_HEIGHT / height;
  const { lines, dots } = sceneBackgroundGeometry(bg, width / 2, height / 2, 0, 0, width, height);
  const c = (v: number) => Number(v.toFixed(4)).toString();
  const xy = (x: number, y: number) => `${c((x - width / 2) * unit)}, ${c((height / 2 - y) * unit)}`;
  const color = quoted(cssColor(bg.lineColor) ?? '#7c878e');
  const out = ['# Plantilla de fondo de la escena', 'scene_grid = VGroup()'];
  if (lines.length) {
    out.push(`for x1, y1, x2, y2 in [${lines.map(([x1, y1, x2, y2]) => `(${xy(x1, y1)}, ${xy(x2, y2)})`).join(', ')}]:`,
      `    scene_grid.add(Line(np.array([x1, y1, 0.0]), np.array([x2, y2, 0.0]), stroke_color=${color}, stroke_width=${n(SCENE_GRID_LINE_WIDTH)}, stroke_opacity=${n(bg.opacity)}))`);
  }
  if (dots.length && bg.dotRadius > 0) {
    out.push(`for x, y in [${dots.map(([x, y]) => `(${xy(x, y)})`).join(', ')}]:`,
      `    scene_grid.add(Dot(np.array([x, y, 0.0]), radius=${n(bg.dotRadius * unit)}, color=${color}, fill_opacity=${n(bg.opacity)}, stroke_width=0))`);
  }
  out.push('scene_grid.set_z_index(-1000)', 'self.add(scene_grid)', '');
  return out;
}

const SVG_HELPER = `def embedded_svg(markup):
    with TemporaryDirectory() as folder:
        path = Path(folder) / "shape.svg"
        path.write_text(markup, encoding="utf-8")
        return SVGMobject(str(path), use_svg_cache=False)
`;

const TIMELINE_HELPER = `def play_timeline(scene, objects, events, duration):
    # Los eventos de distintos objetos avanzan en paralelo.
    hidden = {}
    exits = {}
    seen = set()
    moved = set()

    def restore(mob, state):
        # Recupera la apariencia guardada sin deshacer un traslado (Mover) posterior a la copia.
        center = mob.get_center() if mob in moved else None
        mob.become(state)
        if center is not None:
            mob.move_to(center)

    for start, length, mob, entrance, build, opts in events:
        if mob not in seen and entrance and not opts.get("move"):
            hidden[mob] = mob.copy()
            mob.set_opacity(0)
        if not opts.get("move"):
            seen.add(mob)
        for other in opts.get("reveal", []):
            # Destino de una transformación: solo aparece cuando esta empieza.
            if other not in hidden:
                hidden[other] = other.copy()
                other.set_opacity(0)
    active = []
    cursor = 0

    def finish_until(time):
        remaining = []
        for end, start, animation, opts in active:
            if end <= time + 1e-9:
                animation.finish()
                if opts.get("overlay") and not opts.get("stay"):
                    scene.remove(animation.mobject)
                for other, final in opts.get("finals", []):
                    # Mantener ecuación origen: la copia desaparece y el destino queda visible.
                    other.become(final)
            else:
                remaining.append((end, start, animation, opts))
        active[:] = remaining

    def update(_group, alpha):
        nonlocal cursor
        time = alpha * duration
        while cursor < len(events) and events[cursor][0] <= time + 1e-9:
            start, length, mob, entrance, build, opts = events[cursor]
            finish_until(start)
            if opts.get("move"):
                moved.add(mob)
            elif mob in hidden:
                restore(mob, hidden.pop(mob))
            if opts.get("exit"):
                # Salida (FadeOut / ShrinkToCenter): se guarda el estado previo para una re-entrada posterior.
                exits[mob] = mob.copy()
            elif entrance and mob in exits:
                restore(mob, exits.pop(mob))
            for other in opts.get("reveal", []):
                if other in hidden:
                    restore(other, hidden.pop(other))
            if opts.get("keep"):
                opts = dict(opts)
                opts["finals"] = [(other, other.copy()) for other in opts.get("reveal", [])]
            animation = build()
            if opts.get("overlay"):
                scene.add(animation.mobject)
            animation.begin()
            for other in opts.get("reveal", []):
                other.set_opacity(0)
            active.append((start + length, start, animation, opts))
            cursor += 1
        finish_until(time)
        for end, start, animation, opts in active:
            animation.interpolate(max(0, min(1, (time - start) / (end - start))))

    scene.play(UpdateFromAlphaFunc(Group(*objects), update, run_time=duration, rate_func=linear))
`;

const FOCUS_HELPER = `def focus_spotlight(focused, others, dim_opacity, color, pulse, run_time):
    # Enfoque / Spotlight: 20 % atenúa el resto y resalta los objetivos, 60 % mantiene, 20 % restaura el estado previo.
    edge = run_time * 0.2
    for mob in [*focused, *others]:
        mob.save_state()

    def dimmed(mob):
        # Multiplica la opacidad actual: lo que aún está oculto sigue oculto.
        target = mob.copy()
        for part in target.family_members_with_points():
            part.set_fill(opacity=part.get_fill_opacity() * dim_opacity, family=False)
            part.set_stroke(opacity=part.get_stroke_opacity() * dim_opacity, family=False)
        return target

    def lit(mob):
        target = mob.copy().scale(pulse)
        if color is not None:
            target.set_color(color)
        return target

    enter = [Transform(mob, dimmed(mob)) for mob in others] + [Transform(mob, lit(mob)) for mob in focused]
    leave = [Restore(mob) for mob in [*focused, *others]]
    return Succession(
        AnimationGroup(*enter, run_time=edge),
        Wait(run_time=run_time - 2 * edge),
        AnimationGroup(*leave, run_time=edge),
    )
`;

/** Objetos raíz que anima un clip (origen, destino, grupos y objetivos de enfoque). */
function clipObjectIds(clip: Clip): string[] {
  const ids = [clip.targetId.split('.')[0]];
  if (typeof clip.parameters.to === 'string') ids.push(clip.parameters.to);
  const group = groupTransformOf(clip);
  if (group) ids.push(...group.sourceObjectIds, ...group.targetObjectIds);
  const focus = focusSpecOf(clip);
  if (focus) ids.push(...focus.targets.map((entry) => entry.objectId));
  return ids;
}

/**
 * Enfoque / Spotlight → `focus_spotlight(...)` (Succession: atenuar el resto a `dimOpacity` → mantener →
 * `Restore`). Cada tramo contiguo de glifos enfocados es un mobject propio para que crezca sobre su centro.
 * El resto de la escena excluye los objetos que otro clip anima a la vez (`Restore` desharía esa animación).
 */
function focusEvent(
  clip: Clip, project: Project, info: (object: Obj2D) => TexInfo, notes: Set<string>,
): { code: string; id: string } | null {
  const spec = focusSpecOf(clip);
  if (!spec) return null;
  const end = clip.start + clip.duration;
  const busy = new Set(project.clips
    .filter((other) => other !== clip && other.start < end - 1e-9 && other.start + other.duration > clip.start + 1e-9)
    .flatMap(clipObjectIds));
  const focused: string[] = [];
  const others: string[] = [];
  let skipped = false;
  for (const object of project.objects) {
    const target = spec.targets.find((entry) => entry.objectId === object.id);
    const own = object.kind === 'formula' && !object.vector ? info(object) : null;
    if (!target) {
      if (busy.has(object.id)) skipped = true;
      else others.push(object.id);
      continue;
    }
    const indices = own && target.glyphIndices ? target.glyphIndices.filter((index) => index < own.count) : [];
    if (!own || !indices.length) {
      focused.push(object.id);
      continue;
    }
    if (!own.tokens) notes.add('Ecuaciones complejas: los índices de glifos pueden diferir de los de MathTex (verifica con eq[0][i]).');
    for (const [a, b] of glyphRuns(indices)) {
      const ref = glyphGroup(object.id, own, Array.from({ length: b - a + 1 }, (_, k) => a + k));
      if (ref) focused.push(ref);
    }
    const rest = Array.from({ length: own.count }, (_, index) => index).filter((index) => !indices.includes(index));
    const restRef = rest.length ? glyphGroup(object.id, own, rest) : null;
    if (restRef) {
      if (busy.has(object.id)) skipped = true;
      else others.push(restRef);
    }
  }
  if (!focused.length) return null;
  if (skipped) notes.add('Enfoque / Spotlight: los objetos animados por otro clip durante el enfoque no se atenúan en Manim.');
  notes.add('Enfoque / Spotlight: se exporta como Succession (atenuar resto → mantener → Restore); el resplandor drop-shadow no tiene equivalente en Manim.');
  const color = spec.useHighlightColor ? quoted(cssColor(spec.highlightColor) ?? '#ffff00') : 'None';
  return {
    id: spec.targets[0].objectId,
    code: `focus_spotlight([${focused.join(', ')}], [${others.join(', ')}], ${n(spec.dimOpacity)}, ${color}, ${n(spec.pulseScale)}, ${n(clip.duration)})`,
  };
}

export function generateManim(project: Project): { script: string; notes: string[] } {
  const { w, h } = STAGE_SIZES[project.format];
  const svg = project.objects.some((object) => !object.vector && !object.plane && !object.tableData && !object.solid && !object.ink && (object.kind === 'svg' || !object.tex));
  // Planos en 3D (ThreeDAxes): la escena pasa a ser una ThreeDScene.
  const threeDIds = new Set(project.objects.filter((object) => planeNeeds3D(object, project.clips)).map((object) => object.id));
  const solids = project.objects.filter((object) => object.solid);
  // Los sólidos necesitan una ThreeDScene (orden por profundidad); van fijos al marco, en proyección ortográfica.
  const scene3d = threeDIds.size > 0 || solids.length > 0;
  const notes = new Set<string>();
  const byId = new Map(project.objects.map((object) => [object.id, object]));
  const ends = new Map<string, number>();
  const events: { start: number; time: number; id: string; code: string; entrance: boolean; overlay: boolean; keep?: boolean; stay?: boolean; exit?: boolean; move?: boolean; reveal: string[] }[] = [];
  const infos = new Map<string, TexInfo>();
  const infoOf = (object: Obj2D) => {
    let info = infos.get(object.id);
    if (!info) infos.set(object.id, (info = texInfo(object)));
    return info;
  };
  // Transformaciones dirigidas glifo → glifo: Manim recibe un TransformFromCopy por pareja de glifos.
  const directed = directedGlyphClips(project.clips);
  const directedOf = new Map(directed.map((entry) => [entry.clip, entry]));
  const targeted = directedTargets(directed);
  const isEntrance = isEntranceClip;
  let spotlight = false;
  // Centro vigente de cada objeto trasladado: los giros con pivote explícito usan el punto al que ya se movió.
  const placed = new Map<string, { x: number; y: number }>();
  const posed = (object: Obj2D): Obj2D => ({ ...object, ...placed.get(object.id) });
  // Ink con peek fijo: nace ya colocado en su escondite (sin contar los clips de gesto).
  const still = { ...project, clips: project.clips.filter((c) => c.type !== 'inkGesture') };
  for (const object of project.objects) {
    const peek = object.ink ? peekAt(still, object, 0) : null;
    if (peek) placed.set(object.id, peek.center);
  }
  for (const clip of [...project.clips].sort((a, b) => a.start - b.start)) {
    const object = byId.get(clip.targetId.split('.')[0]);
    if (!object) continue;
    if (clip.type === 'inkGesture') {
      if (!object.ink) continue;
      const spec = inkGestureOf(clip.parameters);
      const unit = FRAME_HEIGHT / h;
      let code = `ink_gesture(${object.id}, ${quoted(spec.gesture)}, run_time=${n(clip.duration)})`;
      if (spec.gesture === 'peek') {
        const at = posed(object);
        const offset = (time: number) => {
          const peek = peekAt(project, object, time);
          return peek ? `[${n((peek.center.x - at.x) * unit)}, ${n((at.y - peek.center.y) * unit)}, 0]` : null;
        };
        const hidden = offset(clip.start);
        const shown = offset(clip.start + clip.duration / 2);
        if (!hidden || !shown) {
          notes.add('Se omitieron clips «Asomarse» sin objeto válido.');
          continue;
        }
        code = `ink_peek(${object.id}, ${hidden}, ${shown}, run_time=${n(clip.duration)})`;
      }
      const start = Math.max(clip.start, ends.get(object.id) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(object.id, start + clip.duration);
      events.push({ start, time: clip.duration, id: object.id, code, entrance: false, overlay: false, reveal: [] });
      continue;
    }
    if (clip.type === 'move') {
      const spec = moveSpecOf(clip.parameters);
      const unit = FRAME_HEIGHT / h;
      const from = stageToCentered(project.format, posed(object));
      const start = [...ends].filter(([key]) => key === object.id || key.startsWith(`${object.id}:solid-`) || key.startsWith(`${object.id}:angle2d:`) || key.startsWith(`${object.id}:label2d:`))
        .reduce((max, [, end]) => Math.max(max, end), clip.start);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(object.id, start + clip.duration);
      // Sólidos, polígonos, trazados, arcos y planos 3D se colocan con `shift` (el centro de su geometría no es el de
      // la caja del editor): se desplazan la diferencia. El resto usa `move_to` hacia el destino.
      const tool = object.vector?.tool;
      const relative = !!object.solid || !!object.ink || offCenter(object.vector) || tool === 'arc' || isPathTool(tool) || threeDIds.has(object.id);
      const call = relative
        ? `shift([${n((spec.x - from.x) * unit)}, ${n((spec.y - from.y) * unit)}, 0])`
        : `move_to([${n(spec.x * unit)}, ${n(spec.y * unit)}, 0])`;
      events.push({ start, time: clip.duration, id: object.id, entrance: false, overlay: false, move: true, reveal: [],
        code: `${object.id}.animate(run_time=${n(clip.duration)}, rate_func=${spec.easing.manim}).${call}.build()` });
      placed.set(object.id, centeredToStage(project.format, spec));
      if (project.clips.some((c) => c.type === 'projectCurve3d' && c.targetId === object.id)) {
        notes.add('Las curvas proyectadas son objetos aparte y no se trasladan con su plano.');
      }
      continue;
    }
    if (clip.type === 'camera3d') {
      // Cámara 3D: orientación (φ, θ) de ThreeDScene. Equivale a `self.move_camera(phi=..., theta=...)`, pero como
      // animaciones interpolables (ApplyMethod sobre los trackers de la cámara, justo lo que usa move_camera por
      // dentro) para que corran dentro de `play_timeline`, en paralelo al resto de la escena.
      const spec = cameraSpecOf(clip.parameters);
      if (!object.plane || (spec.tilt === null && spec.yaw === null && !spec.returnTo2D)) {
        notes.add('Se omitieron clips de cámara 3D sin plano o sin ángulos de destino.');
        continue;
      }
      notes.add('Cámara 3D: se exporta como animaciones de los trackers de la cámara (lo que usa self.move_camera(phi=..., theta=...) por dentro), para que corra en paralelo al resto de la línea de tiempo.');
      const key = `${object.id}:camera`;
      const start = Math.max(clip.start, ends.get(key) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(key, start + clip.duration);
      const move = (tilt: number | null, yaw: number | null, time: number) => {
        const parts = [
          tilt !== null && `ApplyMethod(self.camera.phi_tracker.set_value, ${n(tilt)} * DEGREES, run_time=${n(time)})`,
          yaw !== null && `ApplyMethod(self.camera.theta_tracker.set_value, ${n(-90 + yaw)} * DEGREES, run_time=${n(time)})`,
        ].filter(Boolean);
        return `AnimationGroup(${parts.join(', ')})`;
      };
      // returnTo2D: 45 % hasta el destino, 10 % quieta y 45 % de regreso a la vista cenital 2D (φ = 0°, θ = −90°).
      const toTarget = spec.tilt !== null || spec.yaw !== null;
      const code = spec.returnTo2D
        ? (toTarget
          ? `Succession(${move(spec.tilt, spec.yaw, 0.45 * clip.duration)}, Wait(${n(0.1 * clip.duration)}), ${move(0, 0, 0.45 * clip.duration)})`
          : move(0, 0, clip.duration))
        : move(spec.tilt, spec.yaw, clip.duration);
      events.push({ start, time: clip.duration, id: object.id, code, entrance: false, overlay: false, reveal: [] });
      continue;
    }
    if (clip.type === 'projectCurve3d') {
      // Proyección de una curva 3D: TransformFromCopy(curva, copia_proyectada); la copia queda sobre el plano destino.
      const spec = projectionSpecOf(clip.parameters);
      const plot = object.plane?.plots?.find((entry) => entry.id === spec?.plotId && entry.kind === 'parametric_3d' && entry.visible);
      if (!spec || !plot || !parametricToPython(plot) || !threeDIds.has(object.id)) {
        notes.add('Se omitieron proyecciones de curva 3D sin curva paramétrica válida.');
        continue;
      }
      notes.add('Proyección de curva 3D: se exporta como TransformFromCopy hacia la copia proyectada (las líneas guía punteadas no se exportan).');
      const target = projectionVar(object.id, clip.id);
      const start = Math.max(clip.start, ends.get(target) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(target, start + clip.duration);
      events.push({ start, time: clip.duration, id: target, code: `TransformFromCopy(${object.id}_${plot.id}, ${target}, run_time=${n(clip.duration)}, rate_func=smooth)`, entrance: false, overlay: false, reveal: [target] });
      continue;
    }
    if (shapeSubElementOf(clip)) {
      const code = hasMarks(object.vector) ? shapePartAnimation(clip, object, project.clips) : null;
      if (!code) {
        notes.add('Se omitieron clips de ángulos o etiquetas 2D que ya no existen o no tienen nada propio que animar.');
        continue;
      }
      // Van después de la entrada de la figura y de lo que ya la esté moviendo; entre sí pueden ir en paralelo.
      const key = `${object.id}:${clip.parameters.subElementId}`;
      const entrance = project.clips.filter((c) => c.targetId === object.id && !shapeSubElementOf(c) && isEntrance(c)).sort((a, b) => a.start - b.start)[0];
      const start = Math.max(clip.start, ends.get(key) ?? 0, ends.get(object.id) ?? 0, entrance ? entrance.start + entrance.duration : 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(key, start + clip.duration);
      events.push({ start, time: clip.duration, id: object.id, code, entrance: false, overlay: false, reveal: [] });
      continue;
    }
    if (object.solid && solidSubElementOf(clip)) {
      const code = solidPartAnimation(clip, object, project.clips);
      if (!code) {
        notes.add('Se omitieron clips de ángulos o etiquetas 3D que ya no existen o no tienen nada propio que animar.');
        continue;
      }
      // Van después de la entrada del sólido y de lo que ya lo esté modificando; entre sí pueden ir en paralelo.
      const key = `${object.id}:${clip.parameters.subElementId}`;
      const entrance = project.clips.filter((c) => c.targetId === object.id && !solidSubElementOf(c) && isEntrance(c)).sort((a, b) => a.start - b.start)[0];
      const start = Math.max(clip.start, ends.get(key) ?? 0, ends.get(object.id) ?? 0, entrance ? entrance.start + entrance.duration : 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(key, start + clip.duration);
      events.push({ start, time: clip.duration, id: object.id, code, entrance: false, overlay: false, reveal: [] });
      continue;
    }
    if (object.solid) {
      const code = solidAnimation(clip, posed(object), project.clips, w, h);
      if (code !== undefined) {
        if (!code) continue;
        // El sólido espera a los clips de sus ángulos y etiquetas que ya estén en marcha.
        const start = [...ends].filter(([key]) => key === object.id || key.startsWith(`${object.id}:solid-`))
          .reduce((max, [, end]) => Math.max(max, end), clip.start);
        if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
        ends.set(object.id, start + clip.duration);
        events.push({ start, time: clip.duration, id: object.id, code, entrance: isEntrance(clip), overlay: false, reveal: [] });
        continue;
      }
    }
    if (clip.type === 'sweepSlice') {
      const spec = sweepSpecOf(clip);
      const solid = object.plane?.revolutions?.find((entry) => entry.id === spec?.id);
      if (!spec || !solid?.visible || !solid.showSlice || !expressionToPython(solid.expression)) {
        notes.add('Se omitieron barridos de sección sin disco visible.');
        continue;
      }
      const tracker = `${object.id}_${solid.id}_x`;
      const inRange = (x: number) => Math.min(solid.uMax, Math.max(solid.uMin, x));
      const start = Math.max(clip.start, ends.get(tracker) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(tracker, start + clip.duration);
      events.push({ start, time: clip.duration, id: tracker, entrance: false, overlay: false, reveal: [],
        code: `UpdateFromAlphaFunc(${tracker}, lambda m, a: m.set_value(${n(inRange(spec.from))} + (${n(inRange(spec.to) - inRange(spec.from))}) * a), run_time=${n(clip.duration)}, rate_func=smooth)` });
      continue;
    }
    const sub = planeSubElementOf(clip);
    if (sub || clip.parameters.subElementId !== undefined) {
      // Clip independiente de una gráfica o punto del plano (`Create(graph)`, `GrowFromCenter(dot)`…).
      const target = sub ? `${object.id}_${sub.id}${sub.kind === 'guide' ? '_lines' : ''}` : '';
      const code = sub && object.plane ? planeSubAnimation(clip, object.plane, target, sub.kind, sub.id) : null;
      if (!sub || !code) {
        notes.add('Se omitieron clips de gráficas, puntos o líneas guía de un plano que ya no existen o no se exportan.');
        continue;
      }
      const start = Math.max(clip.start, ends.get(target) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(target, start + clip.duration);
      events.push({ start, time: clip.duration, id: target, code, entrance: isEntrance(clip), overlay: false, exit: clip.type === 'disappear', reveal: [] });
      continue;
    }
    if (clip.type === 'groupTransform') {
      // Transformación de grupo: ReplacementTransform(VGroup(origen…), VGroup(destino…)) o TransformFromCopy.
      const spec = groupTransformOf(clip);
      const sources = spec?.sourceObjectIds.filter((id) => byId.has(id)) ?? [];
      const targets = spec?.targetObjectIds.filter((id) => byId.has(id)) ?? [];
      if (!spec || !sources.length || !targets.length) {
        notes.add('Se omitieron transformaciones de grupo sin objetos válidos.');
        continue;
      }
      const ids = [...sources, ...targets];
      const start = Math.max(clip.start, ...ids.map((id) => ends.get(id) ?? 0));
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      for (const id of ids) ends.set(id, start + clip.duration);
      const groups = `VGroup(${sources.join(', ')}), VGroup(${targets.join(', ')})`;
      const run = `run_time=${n(clip.duration)}`;
      notes.add('Transformación de grupo: Manim empareja los submobjects de los VGroup por orden, no por tipo ni cercanía como el editor.');
      events.push(spec.keepSource
        ? { start, time: clip.duration, id: sources[0], code: `TransformFromCopy(${groups}, ${run})`, entrance: false, overlay: true, keep: true, reveal: targets }
        : { start, time: clip.duration, id: sources[0], code: `ReplacementTransform(${groups}, ${run})`, entrance: false, overlay: false, reveal: targets });
      continue;
    }
    if (focusSpecOf(clip)) {
      // Enfoque / Spotlight: varios objetos y glifos a la vez; corre en paralelo al resto de la línea de tiempo.
      const built = focusEvent(clip, project, infoOf, notes);
      if (!built) {
        notes.add('Se omitieron enfoques sin objetivos válidos.');
        continue;
      }
      spotlight = true;
      events.push({ start: clip.start, time: clip.duration, id: built.id, code: built.code, entrance: false, overlay: false, reveal: [] });
      continue;
    }
    const dg = directedOf.get(clip);
    if (dg) {
      const from = byId.get(dg.spec.sourceObjectId);
      const to = byId.get(dg.spec.targetObjectId);
      if (!from || !to) {
        notes.add('Se omitieron clips de ecuaciones sin objeto de destino válido.');
        continue;
      }
      const fromInfo = infoOf(from);
      const toInfo = infoOf(to);
      if (!fromInfo.tokens || !toInfo.tokens) notes.add('Ecuaciones complejas: los índices de glifos pueden diferir de los de MathTex (verifica con eq[0][i]).');
      const begin = Math.max(clip.start, ends.get(`dir:${clip.id}`) ?? 0);
      ends.set(`dir:${clip.id}`, begin + clip.duration);
      const run = `run_time=${n(clip.duration)}`;
      dg.src.forEach((sourceIndex, pair) => {
        const source = glyphGroup(from.id, fromInfo, [sourceIndex]);
        const destination = glyphGroup(to.id, toInfo, [dg.dst[pair]]);
        if (!source || !destination) return;
        // TransformFromCopy anima el glifo destino desde una copia del origen; sin copia, el origen se reemplaza.
        events.push(dg.spec.keepSource
          ? { start: begin, time: clip.duration, id: destination, code: `TransformFromCopy(${source}, ${destination}, ${run})`, entrance: true, overlay: false, reveal: [] }
          : { start: begin, time: clip.duration, id: source, code: `ReplacementTransform(${source}, ${destination}, ${run})`, entrance: false, overlay: false, reveal: [destination] });
      });
      continue;
    }
    if (clip.type === 'highlightTable') {
      if (!object.tableData) {
        notes.add('Se omitieron clips de resaltado de tabla sobre objetos que no son tablas.');
        continue;
      }
      const built = tableHighlightCode(clip, object);
      const key = `${object.id}:highlight`;
      const start = Math.max(clip.start, ends.get(key) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(key, start + clip.duration);
      events.push({ start, time: clip.duration, id: object.id, code: built.code, entrance: false, overlay: true, stay: built.stay, reveal: [] });
      continue;
    }
    if (clip.type === 'revealTableStep') {
      if (!object.tableData) {
        notes.add('Se omitieron clips de revelado de tabla sobre objetos que no son tablas.');
        continue;
      }
      notes.add('Revelado de tablas: cada fila/columna con clip propio nace oculta y aparece con LaggedStart(FadeIn); los fondos resaltados (add_highlighted_cell) no se ocultan.');
      ends.set(`${object.id}:reveal:${clip.id}`, clip.start + clip.duration);
      events.push({ start: clip.start, time: clip.duration, id: object.id, code: tableRevealCode(clip, object), entrance: false, overlay: false, reveal: [] });
      continue;
    }
    if (EQUATION_CLIPS.has(clip.type)) {
      // Énfasis (Indicate, Cambiar Color, Circumscribe, FocusOn) sobre un nodo SVG: se aplica al objeto completo.
      const wholeObject = clip.targetId === object.id || (clip.type !== 'transform' && clip.type !== 'transformMatch');
      const built = wholeObject ? equationAnimation(clip, object, project, infoOf, notes, FRAME_HEIGHT / h) : null;
      if (!built) {
        notes.add('Se omitieron clips de ecuaciones sin objeto de destino válido.');
        continue;
      }
      if (clip.targetId !== object.id) notes.add('Los clips de nodos SVG se aplican al objeto completo.');
      const start = Math.max(clip.start, ends.get(built.key) ?? 0);
      if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
      ends.set(built.key, start + clip.duration);
      // «Cambiar Color» pinta solo la figura (`[0]`): sus ángulos y etiquetas conservan sus colores.
      const code = clip.type === 'colorChange' && hasMarks(object.vector)
        ? built.code.replace(new RegExp(`\\b${object.id}\\b(?!\\[)`, 'g'), `${object.id}[0]`) : built.code;
      events.push({ start, time: clip.duration, id: object.id, code, entrance: false, overlay: built.overlay, keep: built.keep, reveal: built.reveal });
      continue;
    }
    let target = object.id;
    let scoped: string | undefined;
    if ((isEntrance(clip) || clip.type === 'disappear') && object.kind === 'formula' && !object.vector && object.tex && clip.targetId === object.id) {
      // Write / FadeIn / FadeOut sobre glifos concretos (o, en las entradas, sobre los que no llegan desde otro objeto).
      const info = infoOf(object);
      const scope = clip.type === 'disappear' ? clipGlyphs(object, clip.parameters) : entranceScope(object, clip.parameters, targeted.get(object.id), info.count);
      if (scope) {
        const ref = glyphGroup(object.id, info, scope);
        if (!ref) continue;
        if (!info.tokens) notes.add('Ecuaciones complejas: los índices de glifos pueden diferir de los de MathTex (verifica con eq[0][i]).');
        scoped = target = ref;
      }
    }
    const code = animation(clip, posed(object), w, h, scoped);
    if (clip.targetId !== object.id) notes.add('Los clips de nodos SVG se aplican al objeto completo.');
    if (clip.type === 'radar' || clip.type === 'glow') notes.add('Radar y brillo se aproximan con Indicate.');
    const start = Math.max(clip.start, ends.get(target) ?? 0);
    if (start > clip.start + 1e-9) notes.add('Los clips superpuestos de un mismo objeto se ejecutan en secuencia.');
    ends.set(target, start + clip.duration);
    if (!code) {
      notes.add(`Se omitieron clips sin equivalente en Manim (${clip.type}).`);
      continue;
    }
    events.push({ start, time: clip.duration, id: target, code, entrance: isEntrance(clip), overlay: false, exit: clip.type === 'disappear', reveal: [] });
  }
  // Glifos de una ecuación destino que no llegan de otro objeto ni tienen clip de entrada: aparecen al llegar el último.
  for (const [objectId, set] of targeted) {
    const object = byId.get(objectId);
    if (!object) continue;
    const info = infoOf(object);
    const last = directed.filter((entry) => entry.spec.targetObjectId === objectId)
      .reduce((max, entry) => Math.max(max, entry.clip.start + entry.clip.duration), 0);
    const rest = Array.from({ length: info.count }, (_, index) => index).filter((index) => !set.has(index)
      && !project.clips.some((clip) => isEntrance(clip) && clip.targetId === objectId
        && entranceScope(object, clip.parameters, set, info.count)?.includes(index)));
    const ref = rest.length ? glyphGroup(objectId, info, rest) : null;
    if (!ref) continue;
    ends.set(ref, last + 0.05);
    events.push({ start: last, time: 0.05, id: ref, code: `FadeIn(${ref}, run_time=0.05)`, entrance: true, overlay: false, reveal: [] });
  }
  // Los discos quedan fuera del VGroup del plano: su visibilidad sigue las entradas y salidas mediante un tracker.
  for (const object of project.objects) {
    for (const solid of object.plane?.revolutions ?? []) {
      if (!solid.visible || !solid.showSlice || !expressionToPython(solid.expression)) continue;
      const tracker = `${object.id}_${solid.id}_alpha`;
      for (const clip of project.clips.filter((c) => revolutionVisibilityClip(c, object.id, solid.id))) {
        events.push({ start: clip.start, time: clip.duration, id: tracker, entrance: false, overlay: false, reveal: [],
          code: `ApplyMethod(${tracker}.set_value, ${clip.type === 'disappear' ? 0 : 1}, run_time=${n(clip.duration)})` });
      }
    }
  }
  if (project.objects.some((object) => object.plane?.revolutions?.some((solid) => solid.visible))) {
    notes.add('Sólidos de revolución: se exportan como Surface y el disco con ValueTracker + always_redraw; el orden de profundidad entre disco y malla lo decide Manim y puede diferir del editor.');
  }
  // Duraciones de Ink: constantes agrupadas al inicio del script para ajustarlas en un solo sitio.
  const durations: string[] = [];
  const labels = new Map<(typeof events)[number], string>();
  for (const object of project.objects.filter((o) => o.ink)) {
    const own = project.clips.filter((c) => c.targetId === object.id).sort((a, b) => a.start - b.start);
    for (const event of events.filter((e) => e.id === object.id)) {
      const index = own.findIndex((c) => c.duration === event.time);
      if (index < 0) continue;
      const [clip] = own.splice(index, 1);
      const name = `DUR_${object.id}_${clip.id}`;
      durations.push(`${name} = ${n(clip.duration)}  # ${clip.type === 'inkGesture' ? inkGestureOf(clip.parameters).gesture : clip.type}`);
      event.code = event.code.split(`run_time=${n(clip.duration)}`).join(`run_time=${name}`);
      labels.set(event, name);
    }
  }
  events.sort((a, b) => a.start - b.start);
  if (project.objects.some((object) => object.ink)) {
    notes.add('Ink: el degradado radial se aproxima con uno lineal; las luces y los estados se simplifican (sin párpados animados, gotitas ni inercia de la punta).');
    if (project.objects.some((object) => object.ink?.peek.side === 'object') || project.clips.some((c) => c.type === 'inkGesture' && c.parameters.peekSide === 'object')) {
      notes.add('Ink asomado tras un objeto: Manim no aplica el recorte; ajusta el orden (z_index) si debe quedar oculto.');
    }
  }
  if (project.objects.some((object) => object.plane?.plots?.length)) notes.add('Gráficas f(x): Manim no recorta al área del plano; las funciones con dominio restringido o asíntotas pueden requerir ajustar x_range o discontinuities.');
  if (solids.length) notes.add('Sólidos 3D: las aristas visibles y ocultas se calculan para la vista inicial; durante una rotación giran con el sólido sin recalcularse, y el sombreado es el de Manim.');
  if (solids.some((object) => object.solid!.labels.length || object.solid!.angles.length)) {
    notes.add('Ángulos y etiquetas 3D: requieren LaTeX para MathTex; la separación de cada etiqueta se calcula para la vista inicial.');
    if (solids.some((object) => solidAnnotations(object.solid!).labels.some((label) => solidLatexFailed(label.tex)))) notes.add('Se omitieron etiquetas de sólidos con LaTeX no válido.');
  }
  if (project.objects.some((object) => hasMarks(object.vector))) {
    notes.add('Ángulos y etiquetas 2D: requieren LaTeX para MathTex.');
    if (project.objects.some((object) => hasMarks(object.vector) && shapeAnnotations(object.vector!, object.bw, object.bh).labels.some((label) => solidLatexFailed(label.tex)))) notes.add('Se omitieron etiquetas 2D con LaTeX no válido.');
    if (project.objects.some((object) => hasMarks(object.vector) && shapeVertices(object.vector!, object.bw, object.bh).length > 2
      && shapeAnnotations(object.vector!, object.bw, object.bh).angles.some((angle) => angle.concave && angle.extension))) {
      notes.add('Ángulo exterior en un vértice cóncavo: se exporta el valor absoluto |180° − interior|.');
    }
  }
  if (threeDIds.size > 0) {
    notes.add('Modo 3D: el plano se exporta como ThreeDAxes (con un NumberPlane como suelo) en una ThreeDScene; Manim usa su propia perspectiva y no recorta las superficies a [zMin, zMax].');
    notes.add('Modo 3D: los objetos que no son planos se fijan al marco (add_fixed_in_frame_mobjects) y no giran con la cámara; las etiquetas de ejes y puntos giran con la escena.');
    if (project.objects.some((object) => threeDIds.has(object.id) && object.plane?.points?.some((entry) => entry.strokeWidth))) notes.add('Modo 3D: los puntos son Dot3D (esferas) y no tienen contorno.');
  }
  if (project.objects.some((object) => object.tableData)) notes.add('Tablas: se exportan como MathTable (celdas en MathTex; el texto plano se envuelve en \\text{}). Los rellenos de encabezado, filas alternas y celdas usan add_highlighted_cell, y los tamaños y espaciados se aproximan a las unidades de Manim.');
  if (project.objects.some((object) => object.plane?.vectorFields?.some((field) => field.visible))) {
    notes.add('Campos vectoriales: se exportan como ArrowVectorField sobre la misma rejilla; el grosor de las puntas y la escala de longitud/color se aproximan a las unidades de Manim.');
  }
  if (project.objects.some((object) => object.plane)) notes.add('Planos cartesianos: se exportan como NumberPlane; el tamaño de los números, los grosores y los guiones (DashedLine / DashedVMobject) se aproximan a las unidades de Manim.');
  if (svg) notes.add('Los SVG se incrustan. Manim interpreta sus estilos y filtros según su compatibilidad.');
  if (project.voice || project.clips.some((clip) => clip.sound)) notes.add('El audio queda fuera del script.');
  const background = resolveSceneBackground(project);
  if (project.background === 'grid' && !project.sceneBackground) notes.add('La cuadrícula clásica se exporta como fondo liso (usa una plantilla de fondo para exportar la retícula).');
  if (Object.entries(project.styles).some(([id, style]) => id.includes('.') && Object.keys(style).some((key) => key !== 'vertices'))) notes.add('Los estilos del inspector aplicados a nodos SVG no se trasladan a Manim.');

  // Puntos cuyas líneas guía tienen clip propio (`guide:<id>`), por plano.
  const ownGuides = new Map<string, Set<string>>();
  for (const clip of project.clips) {
    const sub = planeSubElementOf(clip);
    if (sub?.kind !== 'guide') continue;
    const owner = clip.targetId.split('.')[0];
    ownGuides.set(owner, (ownGuides.get(owner) ?? new Set()).add(sub.id));
  }
  // Cámara 3D inicial: la vista propia del primer plano 3D (φ = inclinación, θ = −90° + rotación; −90° = vista 2D).
  const firstPlane = project.objects.find((object) => threeDIds.has(object.id))?.plane;
  const initialTilt = firstPlane?.tiltAngle ?? 0;
  const initialYaw = firstPlane?.yawAngle ?? 0;
  const body = [
    ...backgroundCode(background, w, h),
    ...(scene3d && (initialTilt || initialYaw) ? [`self.set_camera_orientation(phi=${n(initialTilt)} * DEGREES, theta=${n(-90 + initialYaw)} * DEGREES)`, ''] : []),
    ...project.objects.flatMap((object, index) =>
      [...objectCode(object.ink ? { ...object, ...(peekAt(still, object, 0)?.center ?? {}) } : object, project.styles[object.id] ?? {}, w, h, project.styles, ownGuides.get(object.id), threeDIds.has(object.id), project.clips), `${object.id}.set_z_index(${index})`, '']),
  ];
  // Etiquetas de sólidos: siempre de frente. Va antes de fijar al marco para no separar los grupos en la escena.
  for (const object of solids) {
    if (object.solid!.labels.length || object.solid!.angles.length) body.push(`self.add_fixed_orientation_mobjects(*${object.id}_labels)`);
  }
  if (scene3d) {
    // Lo que no es un plano 3D (textos, figuras, fondo) se queda quieto en pantalla mientras la cámara se mueve.
    const fixed = [...project.objects.filter((object) => !threeDIds.has(object.id)).map((object) => object.id), ...(background.type === 'solid' ? [] : ['scene_grid'])];
    if (fixed.length) body.push(`self.add_fixed_in_frame_mobjects(${fixed.join(', ')})`, '');
  }
  // Grupos guardados con etiqueta → VGroup con nombre (solo agrupan; no cambian el orden ni las animaciones).
  for (const group of project.savedGroups ?? []) {
    const members = group.objectIds.filter((id) => byId.has(id));
    if (/^g[1-9]\d*$/.test(group.id) && members.length) body.push(`group_${group.id} = VGroup(${members.join(', ')})  # ${quoted(group.name.replace(/[\r\n]+/g, ' '))}`);
  }
  if (project.savedGroups?.length) body.push('');
  const ids = project.objects.map((object) => object.id);
  const length = [...ends.values()].reduce((max, end) => Math.max(max, end), sceneDuration(project));
  if (events.length) {
    const options = (event: (typeof events)[number]) => {
      const entries = [event.overlay && '"overlay": True', event.stay && '"stay": True', event.keep && '"keep": True', event.exit && '"exit": True', event.move && '"move": True',
        event.reveal.length && `"reveal": [${event.reveal.join(', ')}]`].filter(Boolean);
      return `{${entries.join(', ')}}`;
    };
    body.push('events = [', ...events.map((event) => `    (${n(event.start)}, ${labels.get(event) ?? n(event.time)}, ${event.id}, ${event.entrance ? 'True' : 'False'}, lambda: ${event.code}, ${options(event)}),`),
      ']', `play_timeline(self, [${ids.join(', ')}], events, ${n(length)})`);
  } else {
    if (ids.length) body.push(`self.add(${ids.join(', ')})`);
    body.push(`self.wait(${n(length)})`);
  }
  return {
    notes: [...notes],
    script: [
      '# Ejecutar: manim escena.py EscenaMathMotion',
      ...[...notes].map((note) => '# ' + note),
      'from manim import *', 'import numpy as np',
      ...(project.clips.some((clip) => clip.type === 'move') ? ['from manim.utils import rate_functions'] : []),
      ...(svg ? ['from pathlib import Path', 'from tempfile import TemporaryDirectory'] : []),
      '',
      `config.pixel_width = ${w}`, `config.pixel_height = ${h}`,
      `config.frame_width = ${n(FRAME_HEIGHT * w / h)}`, `config.frame_height = ${FRAME_HEIGHT}`,
      `config.background_color = ${quoted(cssColor(background.bgColor) ?? '#141414')}`, '',
      ...(durations.length ? ['# Duraciones de Ink (s)', ...durations, ''] : []),
      ...(project.clips.some((clip) => clip.type === 'inkGesture') ? [INK_HELPER] : []),
      ...(svg ? [SVG_HELPER] : []),
      ...(solids.length ? [SOLID_HELPER] : []),
      ...(project.clips.some((clip) => clip.type === 'draw' && !solidSubElementOf(clip) && solids.some((object) => object.id === clip.targetId)) ? [SOLID_CREATE_HELPER] : []),
      ...(project.clips.some((clip) => (solidSubElementOf(clip) && solids.some((object) => object.id === clip.targetId))
        || (shapeSubElementOf(clip) && project.objects.some((object) => object.id === clip.targetId && hasMarks(object.vector)))) ? [SOLID_PART_HELPER] : []),
      ...(project.clips.some((clip) => clip.type === 'rotate3d' && solids.some((object) => object.id === clip.targetId)) ? [SOLID_ROTATE_HELPER] : []),
      ...(events.length ? [TIMELINE_HELPER] : []), ...(spotlight ? [FOCUS_HELPER] : []),
      `class EscenaMathMotion(${scene3d ? 'ThreeDScene' : 'Scene'}):`,
      '    def construct(self):', ...body.map((line) => line ? '        ' + line : ''), '',
    ].join('\n'),
  };
}
