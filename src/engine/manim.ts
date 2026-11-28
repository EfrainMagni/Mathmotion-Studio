import {
  DEFAULT_GUIDE_WIDTH, SCENE_GRID_LINE_WIDTH, STAGE_SIZES, disappearModeOf, focusSpecOf, groupTransformOf, isEntranceClip, isPathTool, planeSubElementOf, resolveSceneBackground,
  sceneBackgroundGeometry, sceneDuration, type Clip, type NodeStyle, type Obj2D, type PlaneDash, type Project, type SceneObject,
} from '../types';
import { svgWithVertices } from './vertices';
import { dashPattern, expressionToPython, normalizePlane } from './cartesianPlane';
import { clipGlyphs, directedGlyphClips, directedTargets, entranceScope, findGlyphElements, glyphRuns } from './glyphs';
import { VECTOR_FILL, VECTOR_STROKE, VECTOR_STROKE_WIDTH, arcAsPath, isLinearVector, pathBody } from './vector';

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
  if (isPathTool(vector.tool) || vector.tool === 'arc') return 'VMobject()';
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
 * Plano cartesiano → `NumberPlane` de Manim (cuadrícula, subcuadrícula, ejes con punta Stealth, coordenadas).
 * `ownGuides`: puntos cuyas líneas guía tienen clip propio (`guide:<id>`); sus líneas se añaden aparte del
 * VGroup del punto para que `Create(...)` las trace en su propio momento.
 */
function planeCode(object: Obj2D, style: NodeStyle, width: number, height: number, ownGuides: ReadonlySet<string> = new Set()) {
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

function objectCode(object: SceneObject, style: NodeStyle, width: number, height: number, styles: Project['styles'], ownGuides?: ReadonlySet<string>) {
  if (object.plane) return planeCode(object, style, width, height, ownGuides);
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
  const path = vector && (isPathTool(vector.tool) || vector.tool === 'arc')
    ? pathCode(object, unit, style.strokeWidth ?? VECTOR_STROKE_WIDTH) : null;
  if (path?.points) commands.push(`${name}.set_points(${path.points})`);
  if (vector?.tool === 'text' || !vector) {
    commands.push(`if ${name}.width > 0: ${name}.scale_to_fit_width(${n(object.bw * unit)})`);
    if (vector?.tool === 'text') commands.push(`if ${name}.height > 0: ${name}.stretch_to_fit_height(${n(object.bh * unit)})`);
  }

  const defaultFormulaColor = object.kind === 'formula'
    ? object.markup.match(/style="[^"]*\bcolor:(#[\da-f]{6})/i)?.[1] : undefined;
  const fill = strokeOnly ? undefined : cssColor(style.fill) ?? (vector ? VECTOR_FILL : defaultFormulaColor);
  const stroke = cssColor(style.stroke) ?? (strokeOnly ? VECTOR_STROKE : undefined);
  // Arcos y trazados abiertos no tienen relleno (las líneas y flechas de Manim tampoco lo muestran).
  const hiddenFill = !!path && strokeOnly ? true : style.fill === 'none' || style.fill === 'transparent';
  const hiddenStroke = style.stroke === 'none' || style.stroke === 'transparent';
  const opacity = style.opacity ?? 1;
  if (fill || hiddenFill) {
    commands.push(`${name}.set_fill(${fill ? `color=${quoted(fill)}, ` : ''}opacity=${hiddenFill ? 0 : 1})`);
  }
  const strokeWidth = style.strokeWidth ?? (strokeOnly ? VECTOR_STROKE_WIDTH : vector ? 0 : undefined);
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
    commands.push(strokeOnly ? `${name}.set_stroke(color=${colors})` : `${name}.set_fill(color=${colors}, opacity=1)`);
    const angle = gradient.mode === 'linear' ? (gradient.angle * Math.PI) / 180 : Math.PI / 4;
    commands.push(`${name}.set_sheen_direction(${point(Math.cos(angle), -Math.sin(angle))})`);
  }
  if (vector?.tool === 'arrow' && vector.tip !== 'none') {
    const tip = vector.tip === 'open' ? 'ArrowTriangleTip' : 'ArrowTriangleFilledTip';
    const tipLength = n(Math.min(0.16, 0.25 * Math.hypot(object.bw, object.bh) * unit));
    commands.push(`${name}.add_tip(tip_shape=${tip}, tip_length=${tipLength})`);
    if (vector.tip === 'both') commands.push(`${name}.add_tip(at_start=True, tip_length=${tipLength})`);
  }
  if (style.lineStyle === 'dotted' && !hiddenStroke && (strokeWidth ?? 1) > 0) {
    const count = Math.max(2, Math.min(180, Math.round(object.bw / ((strokeWidth ?? 4) * 2.5))));
    const outline = `DashedVMobject(${name}.copy().set_fill(opacity=0), num_dashes=${count}, dashed_ratio=0.18)`;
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
  const pivot = vector?.tool === 'polygon' || path ? ', about_point=ORIGIN' : '';
  if (object.scale !== 1) commands.push(`${name}.scale(${n(object.scale)}${pivot})`);
  if (object.rotation) commands.push(`${name}.rotate(${n(-object.rotation)} * DEGREES, axis=OUT${pivot})`);
  commands.push(`${name}.${pivot ? 'shift' : 'move_to'}(${stagePoint(object, width, height)})`);
  if (info) commands.push(...glyphCommands(object, info));
  return commands;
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
function planeSubAnimation(clip: Clip, plane: NonNullable<Obj2D['plane']>, variable: string, kind: 'plot' | 'point' | 'guide', id: string) {
  const geometry = normalizePlane(plane);
  const duration = `run_time=${n(clip.duration)}`;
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
      const pivot = object.vector?.tool === 'polygon'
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
    for start, length, mob, entrance, build, opts in events:
        if mob not in seen and entrance:
            hidden[mob] = mob.copy()
            mob.set_opacity(0)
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
                if opts.get("overlay"):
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
            if mob in hidden:
                mob.become(hidden.pop(mob))
            if opts.get("exit"):
                # Salida (FadeOut / ShrinkToCenter): se guarda el estado previo para una re-entrada posterior.
                exits[mob] = mob.copy()
            elif entrance and mob in exits:
                mob.become(exits.pop(mob))
            for other in opts.get("reveal", []):
                if other in hidden:
                    other.become(hidden.pop(other))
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
  const svg = project.objects.some((object) => !object.vector && !object.plane && (object.kind === 'svg' || !object.tex));
  const notes = new Set<string>();
  const byId = new Map(project.objects.map((object) => [object.id, object]));
  const ends = new Map<string, number>();
  const events: { start: number; time: number; id: string; code: string; entrance: boolean; overlay: boolean; keep?: boolean; exit?: boolean; reveal: string[] }[] = [];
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
  for (const clip of [...project.clips].sort((a, b) => a.start - b.start)) {
    const object = byId.get(clip.targetId.split('.')[0]);
    if (!object) continue;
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
      events.push({ start, time: clip.duration, id: object.id, code: built.code, entrance: false, overlay: built.overlay, keep: built.keep, reveal: built.reveal });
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
    const code = animation(clip, object, w, h, scoped);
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
  events.sort((a, b) => a.start - b.start);
  if (project.objects.some((object) => object.plane?.plots?.length)) notes.add('Gráficas f(x): Manim no recorta al área del plano; las funciones con dominio restringido o asíntotas pueden requerir ajustar x_range o discontinuities.');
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
  const body = [
    ...backgroundCode(background, w, h),
    ...project.objects.flatMap((object, index) =>
      [...objectCode(object, project.styles[object.id] ?? {}, w, h, project.styles, ownGuides.get(object.id)), `${object.id}.set_z_index(${index})`, '']),
  ];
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
      const entries = [event.overlay && '"overlay": True', event.keep && '"keep": True', event.exit && '"exit": True',
        event.reveal.length && `"reveal": [${event.reveal.join(', ')}]`].filter(Boolean);
      return `{${entries.join(', ')}}`;
    };
    body.push('events = [', ...events.map((event) => `    (${n(event.start)}, ${n(event.time)}, ${event.id}, ${event.entrance ? 'True' : 'False'}, lambda: ${event.code}, ${options(event)}),`),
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
      ...(svg ? ['from pathlib import Path', 'from tempfile import TemporaryDirectory'] : []),
      '',
      `config.pixel_width = ${w}`, `config.pixel_height = ${h}`,
      `config.frame_width = ${n(FRAME_HEIGHT * w / h)}`, `config.frame_height = ${FRAME_HEIGHT}`,
      `config.background_color = ${quoted(cssColor(background.bgColor) ?? '#141414')}`, '',
      ...(svg ? [SVG_HELPER] : []), ...(events.length ? [TIMELINE_HELPER] : []), ...(spotlight ? [FOCUS_HELPER] : []),
      `class EscenaMathMotion(Scene):`,
      '    def construct(self):', ...body.map((line) => line ? '        ' + line : ''), '',
    ].join('\n'),
  };
}
