import { createContext, useContext, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Palette, AlignCenter, AlignLeft, AlignRight, ChevronDown, ChevronRight, Copy, Italic, PenTool, Radio, RotateCw, Sparkles, MoveRight, Maximize, Minimize2, EyeOff, Trash2, Shapes, X, Bookmark, Pencil, Plus, Link, Unlink } from 'lucide-react';
import { GROUP_STAGGER_MAX, MIN_SCALED_SIZE, actions, booleanOperands, defaultClipParams, isScalable, selectedObjectIds, store, useStore, type AlignMode, type GroupAnimKind } from '../store';
import { ColorChangeFields, FocusStrokeFields, IndicateFields, patchParams } from './Timeline';
import { INK_EMOTIONS, INK_LIMITS, INK_PEEK_EDGES, INK_PEEK_SIDES, INK_PRESETS, inkGestureLabel, normalizeInk, type InkConfig, type InkGesture,
  activeMoveClip, placementOf, stageToCentered,
  PROJECTION_PLANES, SHIFT3D_LIMIT, type ProjectionPlaneId,
  ARC_FILL_OPACITY, ARC_LIMITS, ARC_MODES, DEFAULT_ARC, DEFAULT_CAMERA3D, DEFAULT_TEXT_STYLE, PLANE_3D_DEFAULTS, PLANE_3D_LIMITS, PLANE_VIEW_PRESETS, FONT_CATALOG, isPathTool, GRID_BG_COLOR, SCENE_BG_LIMITS, resolveSceneBackground, sceneBackgroundGeometry, PLANE_STYLE_3B1B, DEFAULT_GUIDE_WIDTH, PLANE_DASHES, PLANE_STROKE_LIMITS, SURFACE_LIMITS, SCALE_MAX, SCALE_MIN, SCALE_STEP, SOUND_IDS, SOUND_LABEL, STAGE_SIZES, fontInfo, fontStack, glyphIdOf,
  SAVED_GROUP_NAME_MAX, glyphTransformParams, DEFAULT_FOCUS, FOCUS_LIMITS, focusParams, mergeFocusTargets,
  type Box, type FocusTarget, type ClipParams, type ClipType, type FillGradient, type FontId, type FontWeight, type LineTip, type NodeStyle, type Obj2D, type PlaneArrowTips, type PlaneDash, type PlaneGeometry, type PlanePlot, type PlanePoint, type PlaneRevolution, REVOLUTION_LIMITS, type SceneBackground, type SceneBackgroundType, type SoundId, type SurfaceColorMode, type TableCell, type TableData, type TableInnerLines, type TextAlign, type TextStyle,
  SOLID_BASE_SIDES, SOLID_LIMITS, SOLID_TYPES, rotate3dSpecOf, type SolidAngle3D, type ShapeAngle2D, type ShapeMarks, type SolidGeometry, type SolidType,
  TABLE_LIMITS, TABLE_HIGHLIGHT_COLORS, TABLE_HIGHLIGHT_LIMITS, TABLE_HIGHLIGHT_SCOPES, tableHighlightOf, TABLE_REVEAL_AXES, tableRevealOf, type TableRevealAxis,
  BOOLEAN_OP_LABEL,
  type BooleanOp,
  VECTOR_FIELD_LIMITS, VECTOR_FIELD_MAX, VECTOR_FIELD_PALETTES, VECTOR_FIELD_PALETTE_LABELS,
  type VectorFieldConfig, type VectorFieldPalette,
} from '../types';
import { engine } from '../engine';
import { directedGlyphClips, directedTargets, entranceScope, formatGlyphList, parseGlyphList } from '../engine/glyphs';
import { FONT_GROUPS, preloadFont } from '../engine/fonts';
import { CURVE3D_EXAMPLES, VECTOR_FIELD_PRESETS, resolveSurface, compileExpression, compileExpression2, compileExpression3, compileParametric, newCurve3d, newPlot, newPoint, newRevolution, newSurface, revolutionRadius, newVectorField, vectorFieldGrid } from '../engine/cartesianPlane';
import { CLOSED_STROKE_WIDTH_MAX, CLOSED_STROKE_WIDTH_MIN, GRADIENT_PRESETS, LINE_TIPS, gradientCss, arcCircle, arcInnerRadius, isLinearVector, lineTips, makeGradient, newStopId } from '../engine/vector';
import { TABLE_PRESETS, compileTableFormula, firstDataRow, looksLikeLatex, resizeTable, tableFromText } from '../engine/mathTable';
import { Field, NumberInput, btn, btnPrimary, input } from './ui';
import {
  solidFaces,
  angle3d, newSolidAngle, normalizeSolid, solidAnglePresets, solidDimensions, solidEdgePairs, solidPointRefs, withSolidLabel,
} from '../engine/solids3d';
import {
  SHAPE_EXTENSION_LIMITS, angleGeometry, emptyMarks, isClosedShape, newShapeAngle, shapeVertices, sideName, supportsMarks, vertexName, withShapeLabel,
} from '../engine/angles2d';

// ------------------------------------------------------------------ acordeones del Inspector

/** Cambia con cada selección nueva: todas las secciones vuelven a su estado inicial (plegadas). */
const AccordionReset = createContext('');

/**
 * Acordeón del Inspector. Arranca plegado y se pliega de nuevo al seleccionar otro objeto, salvo que la sección sea
 * esencial para el contexto actual (`defaultOpen`). `nested` lo dibuja como subsección con borde propio.
 */
function Section({ title, icon, children, defaultOpen = false, nested = false }: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  nested?: boolean;
}) {
  const resetKey = useContext(AccordionReset);
  const [state, setState] = useState({ key: resetKey, open: defaultOpen });
  const open = state.key === resetKey ? state.open : defaultOpen;
  return (
    <section className={nested ? 'rounded border border-bezel' : 'border-b border-bezel'}>
      <button
        type="button"
        className={`flex min-h-6 w-full items-center gap-1 text-left text-[11px] font-semibold text-slate-300 hover:bg-white/5 ${nested ? 'px-1.5' : 'px-2'}`}
        onClick={() => setState({ key: resetKey, open: !open })}
        aria-expanded={open}
      >
        <ChevronRight size={12} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} />
        {icon}
        <span className="min-w-0 truncate">{title}</span>
      </button>
      {open && <div className={`space-y-1.5 pb-2 ${nested ? 'px-1.5' : 'px-2'}`}>{children}</div>}
    </section>
  );
}

function toHex(css: string | undefined): string | null {
  if (!css) return null;
  if (/^#[0-9a-f]{6}$/i.test(css)) return css.toLowerCase();
  const m = css.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('');
  const m3 = css.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`;
  return null;
}

const MODE_TABS = [['solid', 'Sólido'], ['linear', 'Lineal'], ['radial', 'Radial']] as const;

/** Pestañas Sólido | Lineal | Radial y, para degradados, vista previa, paradas de color, ángulo y presets. */
function GradientControls({ selection, gradient, solidHex }: { selection: string; gradient: FillGradient | undefined; solidHex: string | null }) {
  const mode = gradient && gradient.mode !== 'solid' ? gradient.mode : 'solid';
  const set = (next: FillGradient | undefined) => actions.setStyle(selection, { fillGradient: next });
  const pick = (m: 'solid' | 'linear' | 'radial') => {
    if (m === 'solid') return set(undefined);
    set(gradient ? { ...gradient, mode: m } : makeGradient(m, [solidHex ?? GRADIENT_PRESETS[0].colors[0], GRADIENT_PRESETS[0].colors[1]]));
  };
  const stops = gradient?.stops ?? [];
  const setStops = (next: FillGradient['stops']) => gradient && set({ ...gradient, stops: next });
  const patchStop = (id: string, patch: Partial<FillGradient['stops'][number]>) =>
    setStops(stops.map((stop) => (stop.id === id ? { ...stop, ...patch } : stop)));
  const addStop = () => {
    const sorted = [...stops].sort((a, b) => a.offset - b.offset);
    let best = 0;
    // Se inserta en el hueco más ancho entre dos paradas consecutivas.
    for (let i = 1; i < sorted.length; i++) if (sorted[i].offset - sorted[i - 1].offset > sorted[best + 1].offset - sorted[best].offset) best = i - 1;
    const offset = Math.round((sorted[best].offset + sorted[best + 1].offset) / 2);
    setStops([...stops, { id: newStopId(), offset, color: sorted[best].color }]);
  };
  return (
    <div className="space-y-1.5">
      <div role="tablist" aria-label="Tipo de relleno" className="grid grid-cols-3 gap-0.5 rounded bg-ink-900 p-0.5">
        {MODE_TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} onClick={() => pick(id)}
            className={`rounded px-1 py-0.5 text-[11px] ${mode === id ? 'bg-accent-soft text-accent-light' : 'text-slate-400 hover:bg-ink-600'}`}>
            {label}
          </button>
        ))}
      </div>
      {gradient && mode !== 'solid' && (
        <>
          <div className="h-4 rounded border border-bezel" style={{ background: gradientCss(gradient) }} aria-label="Vista previa del degradado" />
          <ul className="space-y-1">
            {stops.map((stop) => (
              <li key={stop.id} className="flex items-center gap-1">
                <input type="color" className="h-6 w-8 cursor-pointer rounded border border-bezel bg-transparent" aria-label="Color de la parada"
                  value={toHex(stop.color) ?? '#ffffff'} onChange={(e) => patchStop(stop.id, { color: e.target.value })} />
                <NumberInput className={`${input} w-16`} value={stop.offset} min={0} max={100} step={1} ariaLabel="Posición de la parada (%)"
                  onChange={(v) => patchStop(stop.id, { offset: Math.min(100, Math.max(0, v)) })} />
                <span className="text-[11px] text-slate-500">%</span>
                <button className="ml-auto text-slate-400 hover:text-red-300 disabled:opacity-30" disabled={stops.length <= 2}
                  aria-label="Eliminar parada" title="Eliminar parada" onClick={() => setStops(stops.filter((x) => x.id !== stop.id))}>
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
          <button className={`${btn} w-full justify-center text-[11px]`} disabled={stops.length >= 16} onClick={addStop}>+ Color</button>
          {mode === 'linear' && (
            <Field label="Ángulo (°)">
              <input type="range" className="min-w-0 flex-1 accent-sky-400" min={0} max={360} step={1} aria-label="Ángulo (control deslizante)"
                value={gradient.angle} onChange={(e) => set({ ...gradient, angle: parseFloat(e.target.value) })} />
              <NumberInput className={`${input} w-16`} value={gradient.angle} min={0} max={360} step={5} ariaLabel="Ángulo del degradado"
                onChange={(v) => set({ ...gradient, angle: Math.min(360, Math.max(0, v)) })} />
            </Field>
          )}
        </>
      )}
      <div className="grid grid-cols-2 gap-1" aria-label="Presets de degradado">
        {GRADIENT_PRESETS.map((preset) => (
          <button key={preset.id} className={`${btn} justify-start gap-1.5 text-[11px]`} title={preset.label}
            onClick={() => set(makeGradient(mode === 'radial' ? 'radial' : 'linear', preset.colors, gradient?.angle ?? 0))}>
            <span className="h-3 w-5 shrink-0 rounded-sm border border-bezel" style={{ background: `linear-gradient(90deg, ${preset.colors[0]}, ${preset.colors[1]})` }} />
            <span className="truncate">{preset.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const WEIGHT_LABEL: Record<FontWeight, string> = { 400: 'Regular 400', 600: 'SemiBold 600', 700: 'Bold 700' };
const ALIGNS: { id: TextAlign; label: string; icon: typeof AlignLeft }[] = [
  { id: 'left', label: 'Izquierda', icon: AlignLeft },
  { id: 'center', label: 'Centro', icon: AlignCenter },
  { id: 'right', label: 'Derecha', icon: AlignRight },
];

/** Sección «Carácter» (estilo Illustrator) de los objetos de texto. */
function TextTypography({ obj }: { obj: Obj2D }) {
  const style: TextStyle = obj.vector?.textStyle ?? DEFAULT_TEXT_STYLE;
  const info = fontInfo(style.fontFamily);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const sample = (obj.vector?.text ?? '').trim().slice(0, 18) || 'Aa Ββ 123';

  useEffect(() => {
    if (!open) return;
    for (const f of FONT_CATALOG) void preloadFont(f.id);
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const esc = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const apply = (patch: Partial<TextStyle>) => {
    const next = { ...style, ...patch };
    const f = fontInfo(next.fontFamily);
    if (!f.weights.includes(next.fontWeight)) next.fontWeight = f.weights.reduce((a, b) => (Math.abs(b - next.fontWeight) < Math.abs(a - next.fontWeight) ? b : a));
    if (!f.italic) next.italic = false;
    void preloadFont(next.fontFamily, next.fontWeight, next.italic);
    actions.editVector(obj, { textStyle: next });
  };

  const toggle = (on: boolean) => `h-6 min-w-6 rounded border px-1.5 text-[11px] disabled:opacity-30 ${on ? 'border-accent bg-accent-soft text-accent-light' : 'border-bezel bg-ink-700 text-slate-200 hover:bg-ink-600'}`;

  return (
    <div className="flex flex-col gap-1.5 rounded border border-bezel p-1.5" aria-label="Carácter">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Carácter</div>
      <div ref={box} className="relative">
        <button type="button" className={`${input} flex items-center justify-between gap-2 text-left`} aria-haspopup="listbox" aria-expanded={open}
          aria-label="Tipografía" onClick={() => setOpen(!open)}>
          <span className="truncate text-sm" style={{ fontFamily: fontStack(info.id) }}>{info.id}</span>
          <ChevronDown size={12} className="shrink-0 text-slate-400" />
        </button>
        {open && (
          <ul role="listbox" aria-label="Tipografías" className="absolute left-0 right-0 z-30 mt-0.5 max-h-80 overflow-auto rounded border border-bezel bg-ink-900 py-0.5 shadow-lg">
            {FONT_GROUPS.map((group) => (
              <li key={group.category} role="presentation">
                <div className="sticky top-0 bg-ink-900 px-2 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {group.label}
                </div>
                <ul role="group" aria-label={group.label}>
                  {group.fonts.map((f) => (
                    <li key={f.id} role="option" aria-selected={f.id === style.fontFamily}>
                      <button type="button" title={f.description}
                        className={`flex w-full items-baseline justify-between gap-2 px-2 py-0.5 text-left hover:bg-white/10 ${f.id === style.fontFamily ? 'bg-accent-soft' : ''}`}
                        onClick={() => { apply({ fontFamily: f.id as FontId }); setOpen(false); }}>
                        <span className="min-w-0 truncate text-[15px] leading-snug text-slate-50" style={{ fontFamily: fontStack(f.id) }}>{f.id}</span>
                        <span className="max-w-[45%] shrink-0 truncate text-[11px] text-slate-400" style={{ fontFamily: fontStack(f.id) }}>{sample}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Field label="Peso">
        <select className={input} aria-label="Peso" value={style.fontWeight}
          onChange={(event) => apply({ fontWeight: Number(event.target.value) as FontWeight })}>
          {info.weights.map((w) => <option key={w} value={w}>{WEIGHT_LABEL[w]}</option>)}
        </select>
        <button type="button" className={toggle(style.italic)} disabled={!info.italic} aria-pressed={style.italic}
          title={info.italic ? 'Cursiva / Italic' : 'Esta fuente no tiene cursiva'} aria-label="Cursiva" onClick={() => apply({ italic: !style.italic })}>
          <Italic size={12} />
        </button>
      </Field>
      <Field label="Alineación">
        {ALIGNS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className={toggle(style.align === id)} aria-pressed={style.align === id} title={label} aria-label={label}
            onClick={() => apply({ align: id })}>
            <Icon size={12} />
          </button>
        ))}
      </Field>
      <Field label="Espaciado (px)">
        <NumberInput className={`${input} w-20`} value={style.letterSpacing} min={-20} max={100} step={0.5}
          onChange={(v) => apply({ letterSpacing: v })} ariaLabel="Espaciado entre letras" />
      </Field>
    </div>
  );
}

function LineTipFields({ object }: { object: Obj2D }) {
  if (!object.vector) return null;
  const tips = lineTips(object.vector);
  const ends = [
    { key: 'startTip', label: 'Punta Inicio', value: tips.start },
    { key: 'endTip', label: 'Punta Fin', value: tips.end },
  ] as const;

  return (
    <>
      {ends.map(({ key, label, value }) => (
        <Field key={key} label={label}>
          <select className={input} aria-label={label} value={value}
            onChange={(event) => actions.editVector(object, { [key]: event.target.value as LineTip })}>
            {Object.entries(LINE_TIPS).map(([tip, name]) => <option key={tip} value={tip}>{name}</option>)}
          </select>
        </Field>
      ))}
      <Field label="Escala de punta">
        <NumberInput className={`${input} w-20`} value={tips.scale} min={0.5} max={3} step={0.1}
          onChange={(tipScale) => actions.editVector(object, { tipScale })} />
      </Field>
    </>
  );
}

const ARC_PRESETS = [30, 45, 60, 90, 120, 180, 270] as const;

/** Arco / sector / segmento circular: modo, radios y ángulos (los ángulos también se arrastran en el lienzo). */
function ArcFields({ object }: { object: Obj2D }) {
  const arc = object.vector?.arc ?? DEFAULT_ARC;
  const radius = Math.round(arcCircle(object.bw, object.bh).r * 100) / 100;
  const group = useRef<symbol>(Symbol('arc'));
  const restart = () => { group.current = Symbol('arc'); };
  const set = (patch: Partial<typeof arc>, step?: symbol) => {
    const next = { ...arc, ...patch };
    if ((Object.keys(patch) as (keyof typeof arc)[]).every((key) => next[key] === arc[key])) return;
    actions.editVector(object, { arc: next }, step);
  };
  const row = (label: string, unit: string, value: number, min: number, max: number, onValue: (value: number, step?: symbol) => void) => {
    const clamp = (v: number) => Math.min(max, Math.max(min, v));
    return (
      <div className="flex flex-col gap-0.5">
        <Field label={`${label} (${unit})`}>
          <NumberInput className={`${input} w-16`} value={value} min={min} max={max} step={1} ariaLabel={`${label} (${unit})`}
            onChange={(v) => onValue(clamp(v))} />
        </Field>
        <input type="range" className="w-full accent-accent" aria-label={label} min={min} max={max} step={1} value={clamp(value)}
          onPointerDown={restart} onKeyDown={restart} onChange={(e) => onValue(clamp(Number(e.target.value)), group.current)} />
      </div>
    );
  };
  return (
    <div className={BLOCK}>
      <div className={BLOCK_HEAD}><span>Arco / Sector circular</span></div>
      <div className="grid grid-cols-1 gap-1" role="group" aria-label="Modo de dibujo">
        {ARC_MODES.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={arc.arcMode === id}
            className={`${btn} justify-center text-[11px] ${arc.arcMode === id ? 'border-accent text-accent-light' : ''}`}
            onClick={() => set({ arcMode: id })}>
            {label}
          </button>
        ))}
      </div>
      {row('Radio', 'px', radius, ARC_LIMITS.radius.min, ARC_LIMITS.radius.max, (v, step) => actions.setArcRadius(object, v, step))}
      {arc.arcMode === 'sector' && row('Radio interior', 'px', Math.round(arcInnerRadius(arc, radius) * 100) / 100, 0,
        Math.max(0, Math.floor(radius - 1)), (innerRadius, step) => set({ innerRadius }, step))}
      {row('Ángulo inicial', '°', arc.startAngle, ARC_LIMITS.startAngle.min, ARC_LIMITS.startAngle.max, (startAngle, step) => set({ startAngle }, step))}
      {row('Apertura / Barrido', '°', arc.sweepAngle, ARC_LIMITS.sweepAngle.min, ARC_LIMITS.sweepAngle.max, (sweepAngle, step) => set({ sweepAngle }, step))}
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Aperturas rápidas">
        {ARC_PRESETS.map((degrees) => (
          <button key={degrees} type="button" className={`${btn} justify-center px-0 text-[10px] ${Math.abs(arc.sweepAngle) === degrees ? 'border-accent text-accent-light' : ''}`}
            title={`Apertura de ${degrees}° en el sentido actual`} onClick={() => set({ sweepAngle: arc.sweepAngle < 0 ? -degrees : degrees })}>
            {degrees}°
          </button>
        ))}
        <button type="button" className={`${btn} justify-center px-0 text-[10px]`} title="Invertir sentido (horario ↔ antihorario)"
          aria-label="Invertir sentido del arco" onClick={() => set({ sweepAngle: -arc.sweepAngle })}>⇄</button>
      </div>
      <p className="text-[10px] text-slate-500">Positivo = antihorario · negativo = horario. Arrastra los extremos en el lienzo.</p>
    </div>
  );
}

/** Trazado Bézier: tipo del nodo activo (Selección Directa) y apertura/cierre del camino. */
function PathNodeFields({ object }: { object: Obj2D }) {
  const pathNode = useStore((s) => s.ui.pathNode);
  const nodes = object.vector?.nodes ?? [];
  const node = pathNode !== null ? nodes[pathNode] : undefined;
  const closed = !!object.vector?.closed;
  const kinds = [['corner', 'Ángulo recto'], ['smooth', 'Curva suave']] as const;
  return (
    <div className={BLOCK}>
      <div className={BLOCK_HEAD}><span>Trazado · {nodes.length} nodos</span></div>
      {node && pathNode !== null ? (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-slate-400">Nodo {pathNode + 1}</span>
          <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Tipo de nodo">
            {kinds.map(([type, label]) => (
              <button key={type} type="button" role="radio" aria-checked={node.type === type}
                className={`${btn} justify-center px-1 text-[11px] ${node.type === type ? 'border-accent text-accent-light' : ''}`}
                onClick={() => { if (node.type !== type) actions.togglePathNode(object.id, pathNode); }}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">Con Selección Directa (A) elige un nodo; doble clic alterna ángulo ↔ curva.</p>
      )}
      <div className="flex items-center justify-between text-[11px] text-slate-300">
        <span>Trazado cerrado</span>
        <Switch label="Trazado cerrado" checked={closed}
          onChange={(on) => { if (on !== closed && (!on || nodes.length > 2)) actions.setPathNodes(object, nodes, undefined, { closed: on }); }} />
      </div>
    </div>
  );
}

const BLOCK = 'flex flex-col gap-1.5 rounded border border-bezel p-1.5';
const BLOCK_HEAD = 'flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-400';
const DEFAULT_FILL = '#58C4DD';
const DEFAULT_STROKE = '#FFFFFF';
const clampWidth = (v: number) => Math.min(CLOSED_STROKE_WIDTH_MAX, Math.max(CLOSED_STROKE_WIDTH_MIN, v));

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} title={label} onClick={() => onChange(!checked)}
      className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-ink-600'}`}>
      <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${checked ? 'left-3.5' : 'left-0.5'}`} />
    </button>
  );
}

/**
 * Bloques independientes «Relleno» y «Trazo / Contorno» (estilo Illustrator). Cada uno se activa por separado:
 * p. ej. relleno azul semitransparente con borde blanco o amarillo, como en Manim (`set_fill` + `set_stroke`).
 */
function PaintBlocks({ selection, style, fill, stroke, strokeWidth, linear, part }: {
  selection: string; style: NodeStyle; fill: string | undefined; stroke: string | undefined; strokeWidth: number; linear: boolean;
  /** Cada bloque vive en su propio acordeón del Inspector. */
  part: 'fill' | 'stroke';
}) {
  // Últimos colores usados, para que reactivar relleno/trazo recupere el color anterior.
  const lastFill = useRef<string | null>(null);
  const lastStroke = useRef<string | null>(null);
  const dragGroup = useRef<symbol | undefined>(undefined);
  const gradient = style.fillGradient && style.fillGradient.mode !== 'solid' ? style.fillGradient : undefined;
  const fillOn = !!gradient || (!!fill && fill !== 'none');
  const strokeOn = !!stroke && stroke !== 'none' && strokeWidth > 0;
  const fillHex = toHex(fill);
  const strokeHex = toHex(stroke);
  if (fillOn && fillHex) lastFill.current = fillHex;
  if (strokeOn && strokeHex) lastStroke.current = strokeHex;
  const set = (patch: Partial<NodeStyle>, group?: symbol) => actions.setStyle(selection, patch, group);
  const fillOpacity = style.fillOpacity ?? 1;
  const width = strokeOn ? strokeWidth : style.strokeWidth ?? 4;

  const toggleFill = (on: boolean) => on
    ? set({ fill: lastFill.current ?? DEFAULT_FILL })
    : set({ fill: 'none', fillGradient: undefined });
  const toggleStroke = (on: boolean) => on
    ? set({ stroke: lastStroke.current ?? DEFAULT_STROKE, strokeWidth: clampWidth(strokeWidth > 0 ? strokeWidth : 4) })
    : set({ stroke: 'none' });
  const slider = (onValue: (v: number, group: symbol) => void) => ({
    onPointerDown: () => { dragGroup.current = Symbol('slider'); },
    onPointerUp: () => { dragGroup.current = undefined; },
    onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(parseFloat(e.target.value), dragGroup.current ?? Symbol('slider')),
  });

  return (
    <>
      {part === 'fill' && !linear && (
        <div className={BLOCK} aria-label="Relleno">
          <div className={BLOCK_HEAD}>
            <span>Relleno</span>
            <Switch label="Activar relleno" checked={fillOn} onChange={toggleFill} />
          </div>
          {fillOn && (
            <>
              <GradientControls selection={selection} gradient={style.fillGradient} solidHex={fillHex} />
              {!gradient && (
                <Field label="Color">
                  <input type="color" aria-label="Color de relleno" value={fillHex ?? DEFAULT_FILL.toLowerCase()}
                    className="h-6 w-9 cursor-pointer rounded border border-bezel bg-transparent"
                    onChange={(e) => set({ fill: e.target.value })} />
                  {style.fill !== undefined && (
                    <button className="text-[11px] text-accent-light underline" title="Volver al valor original"
                      onClick={() => set({ fill: undefined })}>original</button>
                  )}
                </Field>
              )}
              <Field label="Opacidad (%)">
                <input type="range" className="min-w-0 flex-1 accent-sky-400" min={0} max={100} step={1} aria-label="Opacidad de relleno (control deslizante)"
                  value={Math.round(fillOpacity * 100)} {...slider((v, g) => set({ fillOpacity: v / 100 }, g))} />
                <NumberInput className={`${input} w-16`} value={Math.round(fillOpacity * 100)} min={0} max={100} step={5} ariaLabel="Opacidad de relleno"
                  onChange={(v) => set({ fillOpacity: Math.min(100, Math.max(0, v)) / 100 })} />
              </Field>
            </>
          )}
        </div>
      )}
      {part === 'fill' && linear && <GradientControls selection={selection} gradient={style.fillGradient} solidHex={strokeHex} />}

      {part === 'stroke' && (
      <div className={BLOCK} aria-label="Trazo / Contorno">
        <div className={BLOCK_HEAD}>
          <span>Trazo / Contorno</span>
          <Switch label="Activar trazo" checked={strokeOn} onChange={toggleStroke} />
        </div>
        {strokeOn && (
          <>
            {!(linear && gradient) && (
              <Field label="Color">
                <input type="color" aria-label="Color de trazo" value={strokeHex ?? '#ffffff'}
                  className="h-6 w-9 cursor-pointer rounded border border-bezel bg-transparent"
                  onChange={(e) => set({ stroke: e.target.value })} />
                {['#FFFFFF', '#FFFF00', '#58C4DD', '#FC6255'].map((c) => (
                  <button key={c} type="button" title={c} aria-label={`Trazo ${c}`} onClick={() => set({ stroke: c })}
                    className="h-4 w-4 shrink-0 rounded-sm border border-bezel" style={{ background: c }} />
                ))}
              </Field>
            )}
            <Field label="Grosor (px)">
              <input type="range" className="min-w-0 flex-1 accent-sky-400" aria-label="Grosor de trazo (control deslizante)"
                min={CLOSED_STROKE_WIDTH_MIN} max={CLOSED_STROKE_WIDTH_MAX} step={0.5} value={clampWidth(width)}
                {...slider((v, g) => set({ strokeWidth: clampWidth(v) }, g))} />
              <NumberInput className={`${input} w-16`} value={width} min={CLOSED_STROKE_WIDTH_MIN} max={CLOSED_STROKE_WIDTH_MAX} step={0.5}
                ariaLabel="Grosor de trazo" onChange={(v) => set({ strokeWidth: clampWidth(v) })} />
            </Field>
            <Field label="Estilo">
              <select className={input} aria-label="Estilo de línea" value={style.lineStyle ?? 'solid'} onChange={(event) => {
                const value = event.target.value;
                set({ lineStyle: value === 'dashed' || value === 'dotted' ? value : 'solid' });
              }}>
                <option value="solid">Continua</option>
                <option value="dashed">Discontinua</option>
                <option value="dotted">Punteada</option>
              </select>
            </Field>
            {(style.lineStyle === 'dashed' || style.lineStyle === 'dotted') && (
              <Field label="Separación (px)">
                <NumberInput className={`${input} w-20`} min={0.1} step={0.5}
                  value={style.dashGap ?? (width || 1) * (style.lineStyle === 'dashed' ? 2 : 2.5)}
                  onChange={(dashGap) => set({ dashGap })} />
              </Field>
            )}
            {linear ? (
              <Field label="Remate de extremo">
                <select className={input} aria-label="Remate de extremo" value={style.lineCap ?? ''} onChange={(event) => {
                  const value = event.target.value;
                  set({ lineCap: value === 'butt' || value === 'round' ? value : undefined });
                }}>
                  <option value="">Original</option>
                  <option value="butt">Plano / Butt</option>
                  <option value="round">Redondeado / Round</option>
                </select>
              </Field>
            ) : (
              <Field label="Esquinas">
                <select className={input} aria-label="Unión de esquinas" value={style.lineJoin ?? 'miter'}
                  onChange={(event) => set({ lineJoin: event.target.value === 'round' ? 'round' : 'miter' })}>
                  <option value="miter">Afilada / Miter</option>
                  <option value="round">Redondeada / Round</option>
                </select>
              </Field>
            )}
            {style.stroke !== undefined && (
              <button className="self-start text-[11px] text-accent-light underline" title="Volver al trazo original"
                onClick={() => set({ stroke: undefined, strokeWidth: undefined, lineStyle: undefined, dashGap: undefined, lineJoin: undefined })}>
                trazo original
              </button>
            )}
          </>
        )}
      </div>
      )}
    </>
  );
}

/** Iconos de 16×16 dibujados a trazo (estilo lucide) para la barra de alineación. */
const ALIGN_ICON_PATHS: Record<AlignMode | 'distX' | 'distY', string> = {
  left: 'M2 1v14M5 4h9v3H5zM5 9h5v3H5z',
  hcenter: 'M8 1v14M3 4h10v3H3zM5 9h6v3H5z',
  right: 'M14 1v14M2 4h9v3H2zM6 9h5v3H6z',
  top: 'M1 2h14M4 5v9h3V5zM9 5v5h3V5z',
  vcenter: 'M1 8h14M4 3v10h3V3zM9 5v6h3V5z',
  bottom: 'M1 14h14M4 2v9h3V2zM9 6v5h3V6z',
  distX: 'M1 1v14M15 1v14M5 4v8h2V4zM9 4v8h2V4z',
  distY: 'M1 1h14M1 15h14M4 5h8v2H4zM4 9h8v2H4z',
};

function AlignIcon({ name }: { name: keyof typeof ALIGN_ICON_PATHS }) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinejoin="round" aria-hidden="true">
      <path d={ALIGN_ICON_PATHS[name]} />
    </svg>
  );
}

/** Cajas actuales en el escenario de los objetos raíz indicados (los ocultos se omiten). */
function currentBoxes(ids: string[]): Record<string, Box> {
  const out: Record<string, Box> = {};
  for (const id of ids) {
    const box = engine.runtime?.getBox(id);
    if (box) out[id] = box;
  }
  return out;
}

/**
 * Barra compacta de alineación (estilo Illustrator). Con un objeto: centrar en el escenario. Con 2 o más:
 * alinear bordes/centros entre sí y distribuir con espaciado idéntico (requiere 3 o más).
 */
function AlignBar() {
  const selection = useStore((s) => s.ui.selection);
  const multi = useStore((s) => s.ui.multiSelection);
  const ids = selectedObjectIds({ selection, multiSelection: multi });
  if (!ids.length) return null;
  const align = (mode: AlignMode) => actions.alignObjects(currentBoxes(ids), mode);
  const button = (name: keyof typeof ALIGN_ICON_PATHS, label: string, onClick: () => void, disabled = false) => (
    <button key={name} type="button" className={`${btn} justify-center px-0 py-1 disabled:opacity-30`} title={label} aria-label={label}
      disabled={disabled} onClick={onClick}>
      <AlignIcon name={name} />
    </button>
  );
  if (ids.length === 1) {
    return (
      <div className="space-y-1" role="group" aria-label="Alinear en el escenario">
        <div className="text-[10px] uppercase tracking-wide text-slate-500">Alinear al escenario</div>
        <div className="grid grid-cols-2 gap-1">
          {button('hcenter', 'Centrar horizontalmente en el escenario', () => align('hcenter'))}
          {button('vcenter', 'Centrar verticalmente en el escenario', () => align('vcenter'))}
        </div>
      </div>
    );
  }
  const canDistribute = ids.length >= 3;
  const distributeHint = canDistribute ? '' : ' (necesita 3 o más objetos)';
  return (
    <div className="space-y-1" role="group" aria-label="Alinear y distribuir objetos">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">Alinear objetos ({ids.length})</div>
      <div className="grid grid-cols-6 gap-1">
        {button('left', 'Alinear a la izquierda', () => align('left'))}
        {button('hcenter', 'Alinear al centro horizontal', () => align('hcenter'))}
        {button('right', 'Alinear a la derecha', () => align('right'))}
        {button('top', 'Alinear arriba', () => align('top'))}
        {button('vcenter', 'Alinear al centro vertical', () => align('vcenter'))}
        {button('bottom', 'Alinear abajo', () => align('bottom'))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        {button('distY', `Distribuir verticalmente con espaciado idéntico${distributeHint}`, () => actions.distributeObjects(currentBoxes(ids), 'y'), !canDistribute)}
        {button('distX', `Distribuir horizontalmente con espaciado idéntico${distributeHint}`, () => actions.distributeObjects(currentBoxes(ids), 'x'), !canDistribute)}
      </div>
    </div>
  );
}

/**
 * Ancho y alto (px del escenario: caja × escala) de vectores y planos, con candado para vincular la proporción.
 * Cambia la geometría respecto del centro, igual que los tiradores del lienzo, sin tocar el grosor del trazo.
 */
function SizeFields({ obj }: { obj: Obj2D }) {
  const [linked, setLinked] = useState(true);
  const width = obj.bw * obj.scale;
  const height = obj.bh * obj.scale;
  const apply = (fx: number, fy: number) => {
    const { project, ui } = store.getState();
    actions.scaleObjects([obj], placementOf(project, obj, ui.time).shown, fx, fy);
  };
  const setWidth = (v: number) => {
    if (!(v > 0) || !(width > 0)) return;
    const f = v / width;
    apply(f, linked ? f : 1);
  };
  const setHeight = (v: number) => {
    if (!(v > 0) || !(height > 0)) return;
    const f = v / height;
    apply(linked ? f : 1, f);
  };
  const round = (v: number) => Math.round(v * 10) / 10;
  return (
    <Field label="Tamaño (px)">
      <NumberInput className={`${input} w-16`} value={round(width)} min={MIN_SCALED_SIZE} step={1} onChange={setWidth} ariaLabel="Ancho" />
      <button type="button" className={`${btn} px-1.5`} onClick={() => setLinked((v) => !v)} aria-pressed={linked}
        aria-label={linked ? 'Desvincular proporción' : 'Vincular proporción'} title={linked ? 'Proporción vinculada' : 'Proporción libre'}>
        {linked ? <Link size={12} /> : <Unlink size={12} />}
      </button>
      <NumberInput className={`${input} w-16`} value={round(height)} min={MIN_SCALED_SIZE} step={1} onChange={setHeight} ariaLabel="Alto" />
    </Field>
  );
}

/** Iconos geométricos del Buscatrazos (cuadrado del fondo arriba a la izquierda, el de delante abajo a la derecha). */
function BooleanIcon({ op }: { op: BooleanOp }) {
  const ghost = <path d="M1.5 1.5h8v8h-8zM6.5 6.5h8v8h-8z" fill="none" stroke="currentColor" strokeWidth={0.8} strokeDasharray="1.4 1.2" opacity={0.55} />;
  const shapes: Record<BooleanOp, ReactNode> = {
    union: <path d="M1.5 1.5h8v5h5v8h-8v-5h-5z" fill="currentColor" />,
    intersect: <>{ghost}<path d="M6.5 6.5h3v3h-3z" fill="currentColor" /></>,
    subtract: <>{ghost}<path d="M1.5 1.5h8v5h-3v3h-5z" fill="currentColor" /></>,
    exclude: <path d="M1.5 1.5h8v8h-8zM6.5 6.5h8v8h-8z" fill="currentColor" fillRule="evenodd" />,
    divide: (
      <g fill="currentColor">
        <path d="M1.5 1.5h8v4.2H5.7v3.8H1.5z" opacity={0.55} />
        <path d="M6.5 6.5h3v3h-3z" />
        <path d="M10.3 6.5h4.2v8h-8v-4.2h3.8z" opacity={0.55} />
      </g>
    ),
  };
  return <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">{shapes[op]}</svg>;
}

const BOOLEAN_HINT: Record<BooleanOp, string> = {
  union: 'Unir: fusiona todas las figuras en una sola pieza',
  intersect: 'Intersecar: conserva solo el cruce común a todas las figuras',
  subtract: 'Restar frente: recorta con las figuras superiores la figura del fondo',
  exclude: 'Excluir: deja hueco donde las figuras se superponen (regiones cubiertas un número impar de veces)',
  divide: 'Dividir: separa en todos los pedazos independientes (p. ej. 2 círculos → 3 piezas; Venn de 3 → 7)',
};

/** Buscatrazos (Combinar formas) estilo Illustrator: visible con 2 o más figuras cerradas seleccionadas. */
export function BooleanBar() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.ui.selection);
  const multi = useStore((s) => s.ui.multiSelection);
  const ids = selectedObjectIds({ selection, multiSelection: multi });
  if (ids.length < 2) return null;
  const count = booleanOperands(project, ids).length;
  if (count < 2) return null;
  const skipped = ids.length - count;
  return (
    <div className="space-y-1" role="group" aria-label="Buscatrazos (Combinar formas)">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">Buscatrazos · Combinar formas ({count})</div>
      <div className="grid grid-cols-5 gap-1">
        {(['union', 'intersect', 'subtract', 'exclude', 'divide'] as BooleanOp[]).map((op) => (
          <button key={op} type="button" className={`${btn} flex-col justify-center gap-0.5 px-0 py-1 text-[9px]`} title={BOOLEAN_HINT[op]}
            aria-label={BOOLEAN_HINT[op]} onClick={() => actions.applyBooleanOp(op)}>
            <BooleanIcon op={op} />
            <span>{BOOLEAN_OP_LABEL[op]}</span>
          </button>
        ))}
      </div>
      {skipped > 0 && (
        <p className="text-[10px] text-slate-500">{skipped === 1 ? '1 objeto seleccionado no es una figura cerrada y se ignora.' : `${skipped} objetos seleccionados no son figuras cerradas y se ignoran.`}</p>
      )}
    </div>
  );
}

/** Coordenadas matemáticas del centro del objeto: (0, 0) = centro del lienzo, +X derecha, +Y arriba. */
function PositionSection({ object }: { object: Obj2D }) {
  const project = useStore((s) => s.project);
  const time = useStore((s) => s.ui.time);
  const clip = activeMoveClip(project.clips, object.id, time);
  const at = stageToCentered(project.format, placementOf(project, object, time).edit);
  return (
    <Section title="Posición (Centro = 0, 0)" defaultOpen>
      {(['x', 'y'] as const).map((axis) => (
        <Field key={axis} label={axis.toUpperCase()}>
          <NumberInput className={`${input} w-20`} value={Math.round(at[axis] * 100) / 100} step={10} ariaLabel={`Posición ${axis.toUpperCase()}`}
            onChange={(v) => actions.setObjectPosition(object.id, { [axis]: v })} />
        </Field>
      ))}
      <button className={`${btn} w-full justify-center`} onClick={() => actions.setObjectPosition(object.id, { x: 0, y: 0 })}>
        Centrar (0, 0)
      </button>
      <p className="text-[10px] leading-snug text-slate-500" aria-live="polite">
        {clip
          ? `Editando el destino del clip Mover de ${clip.start.toFixed(2)}–${(clip.start + clip.duration).toFixed(2)} s.`
          : 'Editando la posición inicial.'}
      </p>
    </Section>
  );
}

function Inspector() {
  const selection = useStore((s) => s.ui.selection);
  const project = useStore((s) => s.project);
  useStore((s) => s.ui.treeVersion);
  const multiCount = useStore((s) => s.ui.multiSelection.length);

  if (!selection) {
    return <p className="px-2 py-1.5 text-xs text-slate-500">Selecciona un objeto en el lienzo o en el árbol.</p>;
  }
  const info = engine.runtime?.getNodeInfo(selection) ?? null;
  const obj = project.objects.find((o) => o.id === (info?.objId ?? selection));
  if (!info || !obj) {
    return <p className="px-2 py-1.5 text-xs text-slate-500">El elemento seleccionado ya no existe.</p>;
  }
  const style = project.styles[selection] ?? {};
  const paint = engine.runtime?.getPaint(selection) ?? null;
  const fill = style.fill ?? paint?.fill;
  const stroke = style.stroke ?? paint?.stroke;
  const strokeWidth = style.strokeWidth ?? paint?.strokeWidth ?? 0;
  const scale = info.isRoot ? obj.scale : style.scale ?? 1;
  const setScale = (v: number) => (info.isRoot ? actions.updateObject(obj.id, { scale: v }) : actions.setStyle(selection, { scale: v }));
  const linear = info.isRoot && isLinearVector(obj.vector);

  return (
    <>
      {/* Lo esencial del objeto seleccionado siempre visible; el resto, en acordeones plegados. */}
      <div className="space-y-1.5 border-b border-bezel px-2 py-1.5">
        <div className="flex items-start gap-1.5 rounded bg-ink-900 p-1.5 text-xs">
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-slate-100" title={info.name}>{info.name}</div>
            <div className="font-mono text-[10px] text-slate-500">
              {selection} · {info.tag}
            </div>
          </div>
          <button type="button" className={`${btn} shrink-0 gap-1 px-1.5 text-[11px]`} onClick={() => actions.duplicateSelection()}
            title={multiCount > 1 ? `Duplicar ${multiCount} objetos (Ctrl+D)` : 'Duplicar (Ctrl+D)'} aria-label="Duplicar (Ctrl+D)">
            <Copy size={12} /> Duplicar
          </button>
        </div>
        {multiCount > 1 && (
          <p className="rounded border border-accent/40 bg-accent-soft px-1.5 py-1 text-[11px] text-accent-light" aria-live="polite">
            {multiCount} objetos seleccionados · arrástralos o usa las flechas para moverlos juntos. El inspector muestra el último.
          </p>
        )}
        <AlignBar />
        <BooleanBar />
      </div>

      <Section title="Estilo">
        {!obj.plane && !obj.tableData && !obj.solid && !obj.ink && !paint && <p className="text-[11px] text-slate-500">Este elemento no tiene geometría con relleno ni trazo.</p>}
        <Field label="Opacidad (%)">
          <NumberInput className={`${input} w-20`} value={(style.opacity ?? 1) * 100} min={0} max={100} step={5}
            onChange={(value) => actions.setStyle(selection, { opacity: value / 100 })} />
        </Field>
        {isPathTool(obj.vector?.tool) && <PathNodeFields object={obj} />}
        {obj.vector?.tool === 'arc' && <ArcFields object={obj} />}
        {isLinearVector(obj.vector) && <LineTipFields object={obj} />}
      </Section>

      {!obj.plane && !obj.tableData && !obj.solid && paint && (
        <Section title="Relleno">
          <PaintBlocks part="fill" selection={selection}
            style={info.isRoot && obj.vector?.tool === 'arc' ? { ...style, fillOpacity: style.fillOpacity ?? ARC_FILL_OPACITY } : style} fill={fill} stroke={stroke} strokeWidth={strokeWidth} linear={linear} />
        </Section>
      )}
      {!obj.plane && !obj.tableData && !obj.solid && paint && (
        <Section title="Trazo / Contorno">
          <PaintBlocks part="stroke" selection={selection} style={style} fill={fill} stroke={stroke} strokeWidth={strokeWidth} linear={linear} />
        </Section>
      )}

      {obj.vector?.tool === 'text' && (
        <Section title="Tipografía / LaTeX">
          <Field label="Contenido del texto">
            <input className={input} value={obj.vector.text ?? ''} maxLength={250}
              onChange={(event) => actions.editVector(obj, { text: event.target.value })} />
          </Field>
          <TextTypography obj={obj} />
        </Section>
      )}

      {info.isRoot && <PositionSection key={obj.id} object={obj} />}

      <Section title="Transformación">
        <Field label="Escala">
          <input type="range" className="min-w-0 flex-1 accent-sky-400" aria-label="Escala (control deslizante)"
            min={SCALE_MIN} max={SCALE_MAX} step={SCALE_STEP} value={Math.min(SCALE_MAX, Math.max(SCALE_MIN, scale))}
            onChange={(e) => setScale(parseFloat(e.target.value))} />
          <NumberInput className={`${input} w-20`} value={scale} min={SCALE_MIN} max={SCALE_MAX} step={SCALE_STEP} onChange={setScale} ariaLabel="Escala" />
        </Field>

        {info.isRoot && multiCount <= 1 && isScalable(obj) && <SizeFields obj={obj} />}

        {info.isRoot && (
          <Field label="Rotación (°)">
            <NumberInput className={`${input} w-20`} value={obj.rotation} step={5} onChange={(v) => actions.updateObject(obj.id, { rotation: v })} />
          </Field>
        )}

        {info.isRoot && (
          <div className="flex gap-2">
            <button
              className={btn}
              onClick={() => {
                const { w, h } = STAGE_SIZES[store.getState().project.format];
                const gesture = Symbol('fit');
                actions.updateObject(obj.id, {
                  rotation: 0,
                  scale: obj.kind === 'formula' ? Math.min((w * 0.7) / obj.bw, (h * 0.35) / obj.bh) : Math.min(w / obj.bw, h / obj.bh),
                }, gesture);
                actions.setObjectPosition(obj.id, { x: 0, y: 0 }, gesture);
              }}
              title="Centra el objeto y lo encaja completo en el lienzo"
            >
              <Maximize size={13} /> Ajustar al lienzo
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Orden">
          <button className={btn} onClick={() => actions.orderObject(obj.id, true)}>Traer al frente</button>
          <button className={btn} onClick={() => actions.orderObject(obj.id, false)}>Enviar atrás</button>
          <button className={btn} onClick={() => actions.duplicateSelection()} title="Ctrl+D">Duplicar objeto</button>
        </div>

        {!info.isRoot && (
          <button
            className={btn}
            onClick={() => actions.setStyle(selection, { fill: undefined, fillGradient: undefined, fillOpacity: undefined, stroke: undefined, strokeWidth: undefined, lineStyle: undefined, dashGap: undefined, lineCap: undefined, lineJoin: undefined, opacity: undefined, scale: undefined, tx: undefined, ty: undefined })}
          >
            Restablecer estilo y posición
          </button>
        )}
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ tabla matemática (MathTable)

const INNER_LINES: { id: TableInnerLines; label: string }[] = [
  { id: 'all', label: 'Todas' }, { id: 'horizontal', label: 'Horizontales' }, { id: 'minimal', label: 'Clásica Manim' },
];

/** Opacidad (0–1) de un color CSS `rgba(...)`; 1 si no lo es. */
function cssAlpha(css: string): number {
  const m = css.match(/^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/i);
  const a = m ? parseFloat(m[1]) : 1;
  return Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1;
}

function hexToRgba(hex: string, alpha: number): string {
  const h = toHex(hex) ?? '#58c4dd';
  const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgba(${v[0]}, ${v[1]}, ${v[2]}, ${Math.round(alpha * 100) / 100})`;
}

/**
 * Inspector de la tabla matemática seleccionada (`MathTable`): estructura, estilo y editor de celdas. Cada cambio pasa
 * por `actions.editTable` (reversible con Ctrl+Z). Todas las secciones nacen plegadas, como el resto del Inspector.
 */
function TableInspector() {
  const object = useStore((s) => {
    const id = s.ui.selection;
    return id && !id.includes('.') ? s.project.objects.find((o) => o.id === id && o.tableData) ?? null : null;
  });
  const [paste, setPaste] = useState({ owner: '', open: false, text: '' });
  if (!object?.tableData) return null;
  const t = object.tableData;
  const set = (patch: Partial<TableData>, group?: symbol) => actions.editTable(object, patch, group);
  const pasting = paste.owner === object.id && paste.open;
  const pasteText = paste.owner === object.id ? paste.text : '';
  const applyPaste = () => {
    const next = tableFromText(pasteText, t);
    if (!next) return;
    set({ rows: next.rows, cols: next.cols, cells: next.cells });
    setPaste({ owner: object.id, open: false, text: '' });
  };
  const resize = (rows: number, cols: number) => {
    const next = resizeTable(t, rows, cols);
    set({ rows: next.rows, cols: next.cols, cells: next.cells });
  };
  const setCell = (r: number, c: number, change: Partial<TableCell>) =>
    set({ cells: t.cells.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? { ...cell, ...change } : cell)) : row)) });
  const allLatex = t.cells.every((row) => row.every((cell) => cell.isLatex));
  const num = (label: string, key: 'gridWidth' | 'fontSize' | 'cellPaddingX' | 'cellPaddingY' | 'cornerRadius', lim: { min: number; max: number }, step: number) => (
    <Mini label={label}>
      <NumberInput className={compact} ariaLabel={label} value={t[key]} min={lim.min} max={lim.max} step={step}
        onChange={(value) => set({ [key]: Math.min(lim.max, Math.max(lim.min, value)) })} />
    </Mini>
  );
  const colorRow = (label: string, key: 'gridColor' | 'headerTextColor' | 'textColor') => (
    <Mini label={label}>
      <FrameColor label={label} value={toHex(t[key]) ?? '#ffffff'} onValue={(color, group) => set({ [key]: color }, group)} />
    </Mini>
  );
  return (
    <>
      <Section title="Tabla · Estructura">
        <div className="grid grid-cols-2 gap-1" role="group" aria-label="Filas y columnas">
          <button type="button" className={btn} disabled={t.rows >= TABLE_LIMITS.rows.max} onClick={() => resize(t.rows + 1, t.cols)}>+ Fila</button>
          <button type="button" className={btn} disabled={t.rows <= TABLE_LIMITS.rows.min} onClick={() => resize(t.rows - 1, t.cols)}>- Fila</button>
          <button type="button" className={btn} disabled={t.cols >= TABLE_LIMITS.cols.max} onClick={() => resize(t.rows, t.cols + 1)}>+ Columna</button>
          <button type="button" className={btn} disabled={t.cols <= TABLE_LIMITS.cols.min} onClick={() => resize(t.rows, t.cols - 1)}>- Columna</button>
        </div>
        <p className="text-[11px] text-slate-500">{t.rows} filas × {t.cols} columnas (máx. {TABLE_LIMITS.rows.max} × {TABLE_LIMITS.cols.max})</p>
        <div className={PLANE_HEADING}>Presets de estilo</div>
        <div className="grid grid-cols-1 gap-1" role="group" aria-label="Presets de estilo de tabla">
          {TABLE_PRESETS.map((preset) => (
            <button key={preset.id} type="button" className={btn} onClick={() => set(preset.patch)}>{preset.label}</button>
          ))}
        </div>
        <Toggle label="Fila encabezado" checked={t.hasHeaderRow} onChange={(hasHeaderRow) => set({ hasHeaderRow })} />
        <Toggle label="Columna encabezado" checked={t.hasHeaderCol} onChange={(hasHeaderCol) => set({ hasHeaderCol })} />
        <Toggle label="Filas alternas" checked={t.stripedRows} onChange={(stripedRows) => set({ stripedRows })} />
      </Section>

      <Section title="Tabla · Líneas y estilo">
        <Field label={`Tamaño de letra (${Math.round(t.fontSize)} px)`}>
          <FrameSlider label="Tamaño de letra de la tabla" value={Math.round(t.fontSize)} min={10} max={72} step={1}
            onValue={(fontSize, group) => set({ fontSize }, group)} />
        </Field>
        <button type="button" className={`${btn} w-full text-[11px]`}
          title="Recalcula el ancho y el alto de la tabla a partir del texto (vuelve al tamaño natural)"
          onClick={() => set({ stretchX: 1, stretchY: 1 })}>
          Ajustar tabla al texto
        </button>
        <p className="text-[10px] text-slate-500">El tamaño de letra no cambia el tamaño de la tabla; usa los tiradores del lienzo para redimensionarla.</p>
        <Field label="Líneas internas">
          <select className={compact} aria-label="Estilo de líneas" value={t.innerLines}
            onChange={(event) => set({ innerLines: event.target.value as TableInnerLines })}>
            {INNER_LINES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </Field>
        <Toggle label="Marco exterior" checked={t.outerBorder} onChange={(outerBorder) => set({ outerBorder })} />
        <div className="grid grid-cols-2 gap-1">
          {num('Grosor de líneas', 'gridWidth', TABLE_LIMITS.gridWidth, 0.5)}
          {colorRow('Color de líneas', 'gridColor')}
          {colorRow('Texto encabezado', 'headerTextColor')}
          {colorRow('Texto celdas', 'textColor')}
        </div>
        <div className="grid grid-cols-[auto_1fr] items-end gap-1">
          <Mini label="Fondo encabezado">
            <FrameColor label="Color de fondo del encabezado" value={toHex(t.headerBgColor) ?? '#58c4dd'}
              onValue={(color, group) => set({ headerBgColor: hexToRgba(color, cssAlpha(t.headerBgColor)) }, group)} />
          </Mini>
          <Mini label="Opacidad del fondo (%)">
            <NumberInput className={compact} ariaLabel="Opacidad del fondo del encabezado" value={Math.round(cssAlpha(t.headerBgColor) * 100)} min={0} max={100} step={5}
              onChange={(value) => set({ headerBgColor: hexToRgba(t.headerBgColor, Math.min(100, Math.max(0, value)) / 100) })} />
          </Mini>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {num('Radio de esquina', 'cornerRadius', TABLE_LIMITS.cornerRadius, 1)}
          {num('Relleno horiz.', 'cellPaddingX', TABLE_LIMITS.padX, 2)}
          {num('Relleno vert.', 'cellPaddingY', TABLE_LIMITS.padY, 2)}
        </div>
      </Section>

      <Section title="Tabla · Celdas">
        <div className="flex items-center gap-1">
          <button type="button" className={`${btn} flex-1`} aria-pressed={allLatex}
            title="Alterna LaTeX en todas las celdas (también por celda con el botón ∑)"
            onClick={() => set({ cells: t.cells.map((row) => row.map((cell) => ({ ...cell, isLatex: !allLatex }))) })}>
            ∑ {allLatex ? 'Todo texto' : 'Todo LaTeX'}
          </button>
          <select className={`${compact} w-24`} aria-label="Alinear todas las celdas" value=""
            onChange={(event) => {
              const align = event.target.value as TableCell['align'];
              if (align) set({ cells: t.cells.map((row) => row.map((cell) => ({ ...cell, align }))) });
            }}>
            <option value="">Alinear…</option>
            <option value="left">Izquierda</option>
            <option value="center">Centro</option>
            <option value="right">Derecha</option>
          </select>
        </div>
        <div className="scroll-thin max-h-64 overflow-auto rounded border border-bezel p-1" role="group" aria-label="Editor de celdas">
          <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${t.cols}, minmax(84px, 1fr))` }}>
            {t.cells.map((row, r) => row.map((cell, c) => (
              <div key={`${r}-${c}`} className="flex min-w-0 items-center gap-0.5">
                <CommitInput className={compact} label={`Celda fila ${r + 1}, columna ${c + 1}`} value={cell.value}
                  onCommit={(value) => setCell(r, c, { value, isLatex: cell.isLatex || looksLikeLatex(value) })} />
                <button type="button" className={`${btn} min-h-5 w-5 shrink-0 px-0 text-[11px] ${cell.isLatex ? 'border-accent text-accent-light' : ''}`}
                  aria-pressed={cell.isLatex} aria-label={`LaTeX en fila ${r + 1}, columna ${c + 1}`}
                  title={cell.isLatex ? 'Celda en modo LaTeX (clic para texto plano)' : 'Texto plano (clic para LaTeX)'}
                  onClick={() => setCell(r, c, { isLatex: !cell.isLatex })}>∑</button>
              </div>
            )))}
          </div>
        </div>
        <button type="button" className={btn} aria-expanded={pasting}
          onClick={() => setPaste({ owner: object.id, open: !pasting, text: pasteText })}>
          Pegar desde Excel / CSV
        </button>
        {pasting && (
          <div className="space-y-1">
            <textarea className={`${input} h-24 resize-y font-mono`} aria-label="Datos de Excel o CSV" spellCheck={false}
              placeholder={'x\tf(x)\n1\t1\n2\t4'} value={pasteText}
              onChange={(event) => setPaste({ owner: object.id, open: true, text: event.target.value })} />
            <p className="text-[10px] text-slate-500">Columnas separadas por tabulaciones o comas. Sustituye filas y columnas (máx. {TABLE_LIMITS.rows.max} × {TABLE_LIMITS.cols.max}).</p>
            <button type="button" className={`${btnPrimary} w-full`} disabled={!pasteText.trim()} onClick={applyPaste}>Aplicar datos</button>
          </div>
        )}
      </Section>

      <TableFormulaSection key={object.id} object={object} />
    </>
  );
}

/**
 * «Generador / Fórmula f(x)»: rellena una columna con una serie `x` (inicio, paso, filas) y calcula otra columna con
 * una fórmula `f(x)` (evaluador seguro, sin `eval`). Cada botón es un único paso de Ctrl+Z.
 */
function TableFormulaSection({ object }: { object: Obj2D }) {
  const t = object.tableData!;
  const dataRows = t.rows - firstDataRow(t);
  const [form, setForm] = useState({
    seriesCol: 0, start: -2, step: 1, count: dataRows,
    xCol: 0, yCol: Math.min(1, t.cols - 1), expr: 'x^2', fractions: false,
  });
  const [error, setError] = useState('');
  const patch = (change: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...change }));
  const col = (value: number) => Math.min(t.cols - 1, Math.max(0, value));
  const colSelect = (label: string, value: number, onChange: (value: number) => void) => (
    <select className={compact} aria-label={label} value={col(value)} onChange={(event) => onChange(Number(event.target.value))}>
      {Array.from({ length: t.cols }, (_, c) => <option key={c} value={c}>Col {c + 1}</option>)}
    </select>
  );
  const maxData = TABLE_LIMITS.rows.max - firstDataRow(t);
  const exprValid = !!compileTableFormula(form.expr);
  const calculate = () => {
    if (col(form.xCol) === col(form.yCol)) { setError('La columna destino debe ser distinta de la columna X.'); return; }
    if (!actions.fillTableFormula(object, col(form.xCol), col(form.yCol), form.expr, form.fractions)) { setError('Fórmula no válida.'); return; }
    setError('');
  };
  return (
    <Section title="Generador / Fórmula f(x)">
      <div className={PLANE_HEADING}>Generar columna X</div>
      <div className="grid grid-cols-2 gap-1">
        <Mini label="Columna base">{colSelect('Columna de la serie', form.seriesCol, (seriesCol) => patch({ seriesCol }))}</Mini>
        <Mini label="Filas de datos">
          <NumberInput className={compact} ariaLabel="Filas de datos" value={form.count} min={1} max={maxData} step={1}
            onChange={(value) => patch({ count: Math.min(maxData, Math.max(1, Math.round(value))) })} />
        </Mini>
        <Mini label="Inicio">
          <NumberInput className={compact} ariaLabel="Inicio de la serie" value={form.start} step={1} onChange={(start) => patch({ start })} />
        </Mini>
        <Mini label="Paso">
          <NumberInput className={compact} ariaLabel="Paso de la serie" value={form.step} step={0.5} onChange={(step) => patch({ step })} />
        </Mini>
      </div>
      <button type="button" className={`${btn} w-full`} title="Escribe inicio, inicio + paso, … en las filas de datos de la columna elegida"
        onClick={() => actions.fillTableSeries(object, col(form.seriesCol), form.start, form.step, form.count)}>
        Rellenar serie
      </button>

      <div className={PLANE_HEADING}>Calcular columna con fórmula</div>
      <div className="grid grid-cols-2 gap-1">
        <Mini label="Columna X (entrada)">{colSelect('Columna X de entrada', form.xCol, (xCol) => patch({ xCol }))}</Mini>
        <Mini label="Columna destino f(x)">{colSelect('Columna destino f(x)', form.yCol, (yCol) => patch({ yCol }))}</Mini>
      </div>
      <Mini label="f(x) =">
        <input className={`${compact} font-mono ${exprValid ? '' : 'border-rose-400/70'}`} aria-label="Fórmula f(x)" aria-invalid={!exprValid || undefined}
          spellCheck={false} placeholder="x^2 + 2x - 1" value={form.expr}
          onChange={(event) => { patch({ expr: event.target.value }); setError(''); }}
          onKeyDown={(event) => { if (event.key === 'Enter' && exprValid) calculate(); }} />
      </Mini>
      <p className="text-[10px] leading-snug text-slate-500">
        Admite + − * / ^, paréntesis, |x|, sin, cos, tan, sqrt, abs, ln, log, exp, pi, e y multiplicación implícita (2x, 3x^2). La división entre cero se muestra como ∞ o ∄.
      </p>
      <Toggle label="Formato fracción LaTeX" checked={form.fractions} onChange={(fractions) => patch({ fractions })} />
      <button type="button" className={`${btnPrimary} w-full`} disabled={!exprValid} onClick={calculate}>Calcular columna</button>
      {error && <p className="text-[11px] text-rose-300" role="alert">{error}</p>}
    </Section>
  );
}

// ------------------------------------------------------------------ plano cartesiano

const compact = 'min-h-5 w-full rounded border border-bezel bg-ink-900 px-1 py-0 text-[11px] text-slate-100 outline-none focus:border-accent disabled:opacity-40';
const colorInput = 'h-5 w-8 shrink-0 cursor-pointer rounded border border-bezel bg-transparent disabled:opacity-30';

function Mini({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-slate-400">
      <span className="truncate">{label}</span>
      {children}
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center gap-1 text-[11px] text-slate-300">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /> {label}
    </label>
  );
}

/** Campo de texto que confirma al salir o con Intro (evita una entrada de historial por cada tecla). */
function CommitInput({ value, onCommit, label, placeholder, invalid, className }: {
  value: string; onCommit: (value: string) => void; label: string; placeholder?: string; invalid?: boolean; className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <input className={`${className ?? compact} ${invalid ? 'border-rose-400/70' : ''}`} aria-label={label} aria-invalid={invalid || undefined}
      placeholder={placeholder} value={draft ?? value} spellCheck={false}
      onChange={(event) => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  );
}

/** Número opcional (vacío = valor por defecto del plano). */
function OptionalNumber({ value, placeholder, label, onCommit }: {
  value: number | undefined; placeholder: string; label: string; onCommit: (value: number | undefined) => void;
}) {
  return (
    <CommitInput label={label} placeholder={placeholder} value={value === undefined ? '' : String(value)}
      onCommit={(text) => {
        if (!text.trim()) return onCommit(undefined);
        const parsed = Number(text);
        if (Number.isFinite(parsed)) onCommit(parsed);
      }} />
  );
}

/** Crea un clip independiente para una gráfica, un punto o las líneas guía de un punto, en el instante actual del cabezal. */
function addPlaneClip(object: Obj2D, subElementId: string, type: ClipType, duration: number, extra: ClipParams = {}) {
  actions.addClip({
    targetId: object.id, type, start: Math.round(store.getState().ui.time * 100) / 100, duration,
    parameters: { ...extra, subElementId }, sound: null,
  });
}

/** Quita los clips de un sub-elemento eliminado (el elemento se borra primero: un solo paso de historial). */
function removePlaneClips(object: Obj2D, subElementId: string) {
  for (const clip of store.getState().project.clips) {
    if (clip.targetId === object.id && clip.parameters.subElementId === subElementId) actions.removeClip(clip.id);
  }
}

const SURFACE_MODE_LABEL: Record<SurfaceColorMode, string> = {
  'height-gradient': 'Degradado altura', solid: 'Color sólido', checkerboard: 'Tablero Manim',
};

/**
 * Valor con borrador local: la interfaz responde al instante y la actualización del proyecto (que redibuja el plano) se
 * agrupa en un `requestAnimationFrame`, de modo que arrastrar un selector de color o un deslizador no satura el hilo
 * principal con una actualización por evento. Al desmontar se confirma el último valor pendiente.
 */
function useFrameDraft<T>(value: T, commit: (next: T) => void): [T, (next: T) => void] {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const frame = useRef(0);
  const pending = useRef<{ value: T } | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => { setDraft(null); }, [value]);
  useEffect(() => () => {
    if (!frame.current) return;
    cancelAnimationFrame(frame.current);
    if (pending.current) commitRef.current(pending.current.value);
  }, []);
  const update = (next: T) => {
    setDraft({ value: next });
    pending.current = { value: next };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const last = pending.current;
      pending.current = null;
      if (last) commitRef.current(last.value);
    });
  };
  return [draft ? draft.value : value, update];
}

/** Selector de color cuyas actualizaciones al proyecto van sincronizadas con el fotograma; un arrastre = una entrada de historial. */
function FrameColor({ value, label, title, onValue }: {
  value: string; label: string; title?: string; onValue: (color: string, group: symbol) => void;
}) {
  const group = useRef<{ id: symbol; at: number }>({ id: Symbol('surface-color'), at: 0 });
  const [shown, update] = useFrameDraft(value, (color) => {
    const now = performance.now();
    // Cambios separados por más de 0,5 s son entradas de historial distintas.
    if (now - group.current.at > 500) group.current.id = Symbol('surface-color');
    group.current.at = now;
    onValue(color, group.current.id);
  });
  return <input type="color" className={colorInput} aria-label={label} title={title} value={shown} onChange={(event) => update(event.target.value)} />;
}

/** Deslizador + campo numérico de una superficie, con actualizaciones sincronizadas con el fotograma. */
function FrameSlider({ label, value, min, max, step, onValue }: {
  label: string; value: number; min: number; max: number; step: number; onValue: (value: number, group?: symbol) => void;
}) {
  const group = useRef<symbol | undefined>(undefined);
  const [shown, update] = useFrameDraft(value, (next) => onValue(next, group.current));
  return (
    <div className="flex items-center gap-1">
      <input type="range" className="min-w-0 flex-1 accent-accent" aria-label={`${label} (control deslizante)`} min={min} max={max} step={step} value={shown}
        onPointerDown={() => { group.current = Symbol('surface-slider'); }} onPointerUp={() => { group.current = undefined; }}
        onChange={(event) => update(Number(event.target.value))} />
      <NumberInput className={`${compact} w-12`} ariaLabel={label} value={shown} min={min} max={max} step={step}
        onChange={(v) => onValue(Math.min(max, Math.max(min, v)))} />
    </div>
  );
}

/** Sólidos de revolución del plano: perfil, malla, disco transversal y barrido en la línea de tiempo. */
function RevolutionControls({ object }: { object: Obj2D }) {
  const p = object.plane!;
  const solids = p.revolutions ?? [];
  const [sweeps, setSweeps] = useState<Record<string, { from?: number; to?: number }>>({});
  const add = () => {
    // Con la cámara cenital se pasa a la vista 3D clásica para que el sólido se vea como tal.
    const view = (p.tiltAngle ?? 0) > 0 ? {} : { tiltAngle: DEFAULT_CAMERA3D.targetTilt, yawAngle: DEFAULT_CAMERA3D.targetYaw };
    actions.editPlane(object, { revolutions: [...solids, newRevolution(p)], enable3D: true, ...view });
  };
  return (
    <>
      <div className={PLANE_HEADING}>Sólidos de revolución</div>
      {solids.map((solid) => {
        const patch = (change: Partial<PlaneRevolution>, group?: symbol) =>
          actions.editPlane(object, { revolutions: solids.map((entry) => (entry.id === solid.id ? { ...entry, ...change } : entry)) }, group);
        const from = sweeps[`${object.id}:${solid.id}`]?.from ?? solid.uMin;
        const to = sweeps[`${object.id}:${solid.id}`]?.to ?? solid.uMax;
        const setSweep = (change: { from?: number; to?: number }) =>
          setSweeps({ ...sweeps, [`${object.id}:${solid.id}`]: { ...sweeps[`${object.id}:${solid.id}`], ...change } });
        const number = (label: string, value: number, onChange: (value: number) => void) => (
          <Mini label={label}>
            <NumberInput className={compact} ariaLabel={`${label} de ${solid.id}`} value={value} step={0.1}
              min={-REVOLUTION_LIMITS.u} max={REVOLUTION_LIMITS.u} onChange={onChange} />
          </Mini>
        );
        const valid = !!compileExpression(solid.expression);
        return (
          <div key={solid.id} className="space-y-1 rounded border border-bezel p-1">
            <div className="flex items-center gap-1">
              <input type="checkbox" aria-label={`Mostrar ${solid.id}`} checked={solid.visible} onChange={(event) => patch({ visible: event.target.checked })} />
              <span className="shrink-0 font-mono text-[10px] text-slate-500">{solid.id}</span>
              <CommitInput label={`Perfil f(x) de ${solid.id}`} value={solid.expression} invalid={!valid} onCommit={(expression) => patch({ expression })} />
              <button className={btn} aria-label={`Eliminar ${solid.id}`} title="Eliminar este sólido y sus clips"
                onClick={() => actions.editPlane(object, { revolutions: solids.filter((entry) => entry.id !== solid.id) })}>✕</button>
            </div>
            {!valid && <p className="text-[10px] text-rose-300">Expresión no válida (usa x, + - * / ^, sin, cos, tan, sqrt, abs, ln, log, exp, pi, e).</p>}
            <div className="grid grid-cols-3 gap-1">
              {number('x mín', solid.uMin, (uMin) => patch({ uMin }))}
              {number('x máx', solid.uMax, (uMax) => patch({ uMax }))}
              <Mini label="Eje">
                <select className={compact} aria-label={`Eje de revolución de ${solid.id}`} value={solid.axis}
                  onChange={(event) => patch({ axis: event.target.value === 'z' ? 'z' : 'x' })}>
                  <option value="x">X (horizontal)</option>
                  <option value="z">Z (vertical)</option>
                </select>
              </Mini>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-300">
              Malla <FrameColor value={solid.color} label={`Color de malla de ${solid.id}`} onValue={(color, group) => patch({ color }, group)} />
              <div className="min-w-0 flex-1">
                <FrameSlider label={`Opacidad de ${solid.id}`} value={solid.opacity} min={REVOLUTION_LIMITS.opacity.min} max={REVOLUTION_LIMITS.opacity.max}
                  step={0.02} onValue={(opacity, group) => patch({ opacity }, group)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-2">
              <Toggle label="Curva perfil" checked={solid.showProfile} onChange={(showProfile) => patch({ showProfile })} />
              <Toggle label="Anillos internos" checked={solid.showRings} onChange={(showRings) => patch({ showRings })} />
              <Toggle label="Disco transversal" checked={solid.showSlice} onChange={(showSlice) => patch({ showSlice })} />
              <FrameColor value={solid.sliceColor} label={`Color del disco de ${solid.id}`} onValue={(sliceColor, group) => patch({ sliceColor }, group)} />
            </div>
            {solid.showSlice && (
              <Mini label={`x del disco · r = ${Number(revolutionRadius(solid, solid.slice).toFixed(3))}`}>
                <FrameSlider label={`Posición del disco de ${solid.id}`} value={solid.slice} min={solid.uMin} max={solid.uMax}
                  step={(solid.uMax - solid.uMin) / 200} onValue={(slice, group) => patch({ slice }, group)} />
              </Mini>
            )}
            <div className="grid grid-cols-2 gap-1">
              {number('Barrido desde', from, (value) => setSweep({ from: value }))}
              {number('Barrido hasta', to, (value) => setSweep({ to: value }))}
            </div>
            <button className={`${btn} w-full`} disabled={!valid || !solid.visible || !solid.showSlice}
              title="Crea en el cabezal un clip que desplaza el disco entre ambos valores (requiere el disco activado)"
              onClick={() => addPlaneClip(object, `rev-slice:${solid.id}`, 'sweepSlice', 4, { sliceFrom: from, sliceTo: to })}>
              Animar barrido de sección en Timeline
            </button>
            <div className="flex gap-1" role="group" aria-label={`Animar ${solid.id}`}>
              <button className={`${btn} flex-1`} onClick={() => addPlaneClip(object, `rev:${solid.id}`, 'draw', 2)}>Animar (Create)</button>
              <button className={`${btn} flex-1`} onClick={() => addPlaneClip(object, `rev:${solid.id}`, 'appear', 1)}>FadeIn</button>
            </div>
            <PlaneExitButtons object={object} subElementId={`rev:${solid.id}`} />
          </div>
        );
      })}
      <button className={btn} disabled={solids.length >= REVOLUTION_LIMITS.count}
        title="Sólido de revolución del perfil f(x) alrededor del eje X o Z, con disco de sección transversal" onClick={add}>
        + Sólido de Revolución
      </button>
    </>
  );
}

/**
 * Controles compactos de una superficie `z = f(x, y)`: apariencia, malla (wireframe), contorno y dominio propio. Cada
 * cambio pasa por `actions.editPlane` (reversible con Ctrl+Z); un arrastre de deslizador o de color es una sola entrada.
 */
function SurfaceControls({ plot, plane, patch }: {
  plot: PlanePlot; plane: PlaneGeometry; patch: (change: Partial<PlanePlot>, group?: symbol) => void;
}) {
  const r = resolveSurface(plot, plane);
  const eps = 0.001;
  const slider = (label: string, value: number, limits: { min: number; max: number }, step: number, apply: (v: number) => Partial<PlanePlot>, percent = false) => (
    <Mini label={label}>
      <FrameSlider label={`${label} de ${plot.id}`} value={percent ? Math.round(value * 100) : value}
        min={percent ? limits.min * 100 : limits.min} max={percent ? limits.max * 100 : limits.max} step={percent ? 1 : step}
        onValue={(v, group) => patch(apply(percent ? v / 100 : v), group)} />
    </Mini>
  );
  // El dominio propio sustituye al antiguo xStart/xEnd de la superficie.
  const setRange = (key: 'xRange' | 'yRange', range: [number, number]) =>
    patch(key === 'xRange' ? { xRange: range, xStart: undefined, xEnd: undefined } : { yRange: range });
  const domain = (label: string, key: 'xRange' | 'yRange', lo: number, hi: number) => (
    <>
      <Mini label={`${label} mín`}>
        <NumberInput className={compact} ariaLabel={`${label} mínimo de ${plot.id}`} value={lo} step={0.5} max={hi - eps}
          onChange={(v) => setRange(key, [v, hi])} />
      </Mini>
      <Mini label={`${label} máx`}>
        <NumberInput className={compact} ariaLabel={`${label} máximo de ${plot.id}`} value={hi} step={0.5} min={lo + eps}
          onChange={(v) => setRange(key, [lo, v])} />
      </Mini>
    </>
  );
  const customDomain = !!plot.xRange || !!plot.yRange || plot.xStart !== undefined || plot.xEnd !== undefined;
  const width = (label: string, value: number, limits: { min: number; max: number }, key: 'meshWidth' | 'borderWidth') => (
    <Mini label="Grosor (px)">
      <NumberInput className={compact} ariaLabel={`${label} de ${plot.id}`} value={value} min={limits.min} max={limits.max} step={0.1}
        onChange={(v) => patch({ [key]: Math.min(limits.max, Math.max(limits.min, v)) })} />
    </Mini>
  );
  return (
    <div className="space-y-1" role="group" aria-label={`Superficie ${plot.id}`}>
      <div className={PLANE_HEADING}>Apariencia</div>
      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-1">
        <Mini label="Modo de color">
          <select className={compact} aria-label={`Modo de color de ${plot.id}`} value={r.colorMode}
            onChange={(event) => patch({ colorMode: event.target.value as SurfaceColorMode })}>
            {(Object.keys(SURFACE_MODE_LABEL) as SurfaceColorMode[]).map((mode) => <option key={mode} value={mode}>{SURFACE_MODE_LABEL[mode]}</option>)}
          </select>
        </Mini>
        <Mini label="Color">
          <FrameColor label={`Color principal de ${plot.id}`} value={plot.color} onValue={(color, group) => patch({ color }, group)} />
        </Mini>
        {r.colorMode !== 'solid' && (
          <Mini label="Color 2">
            <FrameColor label={`Color secundario de ${plot.id}`} value={r.colorB} onValue={(colorB, group) => patch({ colorB }, group)}
              title={r.colorMode === 'checkerboard' ? 'Segundo color del tablero' : 'Color de la parte alta del degradado'} />
          </Mini>
        )}
      </div>
      {slider('Opacidad de superficie', r.opacity, SURFACE_LIMITS.surfaceOpacity, 0.05, (v) => ({ surfaceOpacity: v }), true)}

      <div className={PLANE_HEADING}>Malla (Wireframe)</div>
      <Toggle label="Mostrar malla" checked={r.meshVisible} onChange={(meshVisible) => patch({ meshVisible })} />
      {r.meshVisible && (
        <>
          <div className="grid grid-cols-[auto_1fr] items-end gap-1">
            <Mini label="Color">
              <FrameColor label={`Color de malla de ${plot.id}`} value={r.meshColor} onValue={(meshColor, group) => patch({ meshColor }, group)} />
            </Mini>
            {width('Grosor de malla', r.meshWidth, SURFACE_LIMITS.meshWidth, 'meshWidth')}
          </div>
          {slider('Opacidad de malla', r.meshOpacity, SURFACE_LIMITS.meshOpacity, 0.05, (v) => ({ meshOpacity: v }), true)}
        </>
      )}
      {slider('Resolución', r.resolution, SURFACE_LIMITS.resolution, 1, (v) => ({ resolution: Math.round(v) }))}

      <div className={PLANE_HEADING}>Contorno perimetral</div>
      <Toggle label="Mostrar contorno" checked={r.borderVisible} onChange={(borderVisible) => patch({ borderVisible })} />
      {r.borderVisible && (
        <>
          <div className="grid grid-cols-[auto_1fr] items-end gap-1">
            <Mini label="Color">
              <FrameColor label={`Color de contorno de ${plot.id}`} value={r.borderColor} onValue={(borderColor, group) => patch({ borderColor }, group)}
                title="Por defecto, el color principal de la superficie" />
            </Mini>
            {width('Grosor de contorno', r.borderWidth, SURFACE_LIMITS.borderWidth, 'borderWidth')}
          </div>
          {slider('Opacidad de contorno', r.borderOpacity, SURFACE_LIMITS.borderOpacity, 0.05, (v) => ({ borderOpacity: v }), true)}
          {plot.borderColor !== undefined && (
            <button className="text-[11px] text-accent-light underline" onClick={() => patch({ borderColor: undefined })}>usar color de la superficie</button>
          )}
        </>
      )}

      <div className={PLANE_HEADING}>Dominio propio (opcional)</div>
      <div className="grid grid-cols-2 gap-1">
        {domain('X', 'xRange', r.x0, r.x1)}
        {domain('Y', 'yRange', r.y0, r.y1)}
      </div>
      {customDomain && (
        <button className="text-[11px] text-accent-light underline" title="Vuelve al rango general del plano"
          onClick={() => patch({ xRange: undefined, yRange: undefined, xStart: undefined, xEnd: undefined })}>
          usar rango del plano
        </button>
      )}
    </div>
  );
}

const PLANE_HEADING = 'pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500';

/** Selector compacto de estilo de trazo (continua / discontinua / punteada). */
function DashSelect({ value, label, disabled, onChange }: { value: PlaneDash; label: string; disabled?: boolean; onChange: (value: PlaneDash) => void }) {
  return (
    <select className={compact} aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as PlaneDash)}>
      {PLANE_DASHES.map((dash) => <option key={dash.id} value={dash.id}>{dash.label}</option>)}
    </select>
  );
}

/** Salida de una gráfica o un punto: Desvanecer (FadeOut) o Contraer (ShrinkToCenter) en el cabezal. */
function PlaneExitButtons({ object, subElementId }: { object: Obj2D; subElementId: string }) {
  return (
    <div className="flex gap-1" role="group" aria-label={`Salida de ${subElementId}`}>
      <button className={`${btn} flex-1`} title="Desvanecer (FadeOut) este elemento en el cabezal"
        onClick={() => addPlaneClip(object, subElementId, 'disappear', 0.8, { mode: 'fade' })}>FadeOut</button>
      <button className={`${btn} flex-1`} title="Contraer (ShrinkToCenter) este elemento en el cabezal"
        onClick={() => addPlaneClip(object, subElementId, 'disappear', 0.8, { mode: 'shrink' })}>Contraer</button>
    </div>
  );
}

/**
 * Desplazamiento 3D de una superficie, curva o punto: campos compactos `ΔX`, `ΔY`, `ΔZ` (unidades de los ejes del
 * plano) y botón que crea el clip `shift3d` en el cabezal (reversible con Ctrl+Z; viaja en `.mathmotion` y `.mp4`).
 */
function PlaneShiftControls({ object, subElementId }: { object: Obj2D; subElementId: string }) {
  const [delta, setDelta] = useState({ dx: '1', dy: '0', dz: '0' });
  const [revert, setRevert] = useState(false);
  const parse = (text: string) => {
    const value = Number(text.replace(',', '.'));
    return text.trim() !== '' && Number.isFinite(value) && Math.abs(value) <= SHIFT3D_LIMIT ? value : null;
  };
  const values = { dx: parse(delta.dx), dy: parse(delta.dy), dz: parse(delta.dz) };
  const valid = values.dx !== null && values.dy !== null && values.dz !== null && (values.dx !== 0 || values.dy !== 0 || values.dz !== 0);
  const fields: { key: 'dx' | 'dy' | 'dz'; label: string }[] = [
    { key: 'dx', label: 'ΔX' }, { key: 'dy', label: 'ΔY' }, { key: 'dz', label: 'ΔZ' },
  ];
  return (
    <div className="flex flex-col gap-1" role="group" aria-label={`Desplazar 3D ${subElementId}`}>
      <div className="grid grid-cols-3 gap-1">
        {fields.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-1 text-[11px] text-slate-400">
            {label}
            <input className={`${compact} ${parse(delta[key]) === null ? 'border-red-500' : ''}`} inputMode="decimal" aria-label={`${label} de ${subElementId}`}
              value={delta[key]} onChange={(event) => setDelta({ ...delta, [key]: event.target.value })} />
          </label>
        ))}
      </div>
      <label className="flex items-center gap-1 text-[11px] text-slate-400" title="Al terminar el clip, el elemento vuelve a su sitio">
        <input type="checkbox" checked={revert} onChange={(event) => setRevert(event.target.checked)} /> Volver al terminar
      </label>
      <button className={btn} disabled={!valid}
        title="Crea en el cabezal un clip shift3d que desliza este elemento (smooth) en Δx, Δy, Δz, en unidades de los ejes del plano"
        onClick={() => valid && addPlaneClip(object, subElementId, 'shift3d', 1.5, {
          dx: values.dx as number, dy: values.dy as number, dz: values.dz as number, ...(revert ? { revertOnEnd: true } : {}),
        })}>
        Desplazar 3D (Δx, Δy, Δz)
      </button>
    </div>
  );
}

/**
 * «Campos Vectoriales»: lista de campos `F = (P, Q, R)` del plano (estilo `ArrowVectorField`), presets famosos con 1 clic,
 * expresiones, densidad, longitud, normalización, color por magnitud (paleta) o sólido, grosor y animación por campo.
 */
function VectorFieldSection({ object, plane: p, show3D }: { object: Obj2D; plane: PlaneGeometry; show3D: boolean }) {
  const [open, setOpen] = useState<{ owner: string; ids: string[] }>({ owner: '', ids: [] });
  const openIds = open.owner === object.id ? open.ids : [];
  const fields = p.vectorFields ?? [];
  const full = fields.length >= VECTOR_FIELD_MAX;
  const add = (preset?: Partial<VectorFieldConfig>, threeD = false) => {
    const field = { ...newVectorField(p), ...preset };
    // Un preset 3D activa el eje Z y, si la cámara está cenital, la inclina a la vista 3D clásica para ver la componente R.
    const view = threeD && !((p.tiltAngle ?? 0) > 0) ? { tiltAngle: DEFAULT_CAMERA3D.targetTilt, yawAngle: DEFAULT_CAMERA3D.targetYaw } : {};
    actions.editPlane(object, { vectorFields: [...fields, field], ...(threeD ? { enable3D: true, ...view } : {}) });
    setOpen({ owner: object.id, ids: [...openIds, field.id] });
  };
  const toggle = (id: string) => setOpen({ owner: object.id, ids: openIds.includes(id) ? openIds.filter((entry) => entry !== id) : [...openIds, id] });
  const L = VECTOR_FIELD_LIMITS;
  const tilted = (p.tiltAngle ?? 0) > 0;
  return (
    <Section title="5. Campos Vectoriales F(x, y, z)">
      <div className={PLANE_HEADING}>Campos vectoriales</div>
      {fields.map((field) => {
        const patch = (change: Partial<VectorFieldConfig>, group?: symbol) =>
          actions.editPlane(object, { vectorFields: fields.map((entry) => (entry.id === field.id ? { ...entry, ...change } : entry)) }, group);
        const valid = {
          exprX: !!compileExpression3(field.exprX), exprY: !!compileExpression3(field.exprY), exprZ: !!compileExpression3(field.exprZ),
        };
        const ok = valid.exprX && valid.exprY && (!tilted || valid.exprZ);
        const expanded = openIds.includes(field.id);
        const grid = vectorFieldGrid(field, p, tilted);
        const arrows = grid.xs.length * grid.ys.length * grid.zs.length;
        const capped = grid.stepX !== field.stepX || grid.stepY !== field.stepY || (tilted && grid.stepZ !== field.stepZ);
        const summary = `${field.label?.trim() || 'F'} = (${field.exprX || '…'}, ${field.exprY || '…'}${show3D ? `, ${field.exprZ || '…'}` : ''})`;
        return (
          <div key={field.id} className="space-y-1 rounded border border-bezel p-1">
            <div className="flex items-center gap-1">
              <input type="checkbox" aria-label={`Mostrar ${field.id}`} checked={field.visible} onChange={(event) => patch({ visible: event.target.checked })} />
              <span className="shrink-0 font-mono text-[10px] text-slate-500">{field.id}</span>
              <button type="button" className={`min-w-0 flex-1 truncate text-left text-[11px] ${ok ? 'text-slate-300' : 'text-rose-300'}`}
                title={ok ? summary : `${summary} (expresión no válida)`} aria-label={`Expandir ${field.id}`} aria-expanded={expanded}
                onClick={() => toggle(field.id)}>
                {summary}
              </button>
              <button type="button" className="shrink-0 text-slate-400 hover:text-slate-100" aria-expanded={expanded}
                aria-label={expanded ? `Contraer ${field.id}` : `Expandir ${field.id}`} title={expanded ? 'Minimizar' : 'Expandir para editar'}
                onClick={() => toggle(field.id)}>
                {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
              <button className="shrink-0 text-slate-400 hover:text-rose-300" title="Eliminar campo vectorial" aria-label={`Eliminar ${field.id}`}
                onClick={() => {
                  actions.editPlane(object, { vectorFields: fields.filter((entry) => entry.id !== field.id) });
                  removePlaneClips(object, `vf:${field.id}`);
                }}>
                <Trash2 size={12} />
              </button>
            </div>
            {expanded && (<>
              <Mini label="Etiqueta">
                <CommitInput label={`Etiqueta de ${field.id}`} value={field.label ?? ''} placeholder="F(x,y)"
                  onCommit={(label) => patch({ label: label.trim() ? label.slice(0, 24) : undefined })} />
              </Mini>
              <div className="grid grid-cols-3 gap-1">
                {([['P(x, y, z)', 'exprX', '-y'], ['Q(x, y, z)', 'exprY', 'x'], ['R(x, y, z)', 'exprZ', '0']] as const).map(([label, key, placeholder]) => (
                  <label key={key} className={`flex min-w-0 flex-col gap-0.5 text-[10px] ${key === 'exprZ' ? (show3D ? 'text-accent-light' : 'text-slate-500') : 'text-slate-400'}`}
                    title={key === 'exprZ' ? (show3D ? 'Componente Z: se usa al inclinar la cámara (modo 3D)' : 'Componente Z: solo se usa en modo 3D (inclinación > 0)') : undefined}>
                    <span className="truncate">{label}</span>
                    <CommitInput label={`${label} de ${field.id}`} value={field[key]} placeholder={placeholder} invalid={!valid[key]}
                      onCommit={(text) => patch({ [key]: text })} />
                  </label>
                ))}
              </div>
              {!ok && (
                <p className="text-[10px] text-rose-300">Expresión no válida (usa x, y, z, + - * / ^, sin, cos, tan, sqrt, abs, ln, log, exp, pi, e).</p>
              )}
              <div className={PLANE_HEADING}>Densidad / paso</div>
              <div className="grid grid-cols-3 gap-1">
                {([['Paso X', 'stepX'], ['Paso Y', 'stepY'], ['Paso Z', 'stepZ']] as const).map(([label, key]) => (
                  <Mini key={key} label={label}>
                    <NumberInput className={compact} ariaLabel={`${label} de ${field.id}`} value={field[key]} min={L.step.min} max={L.step.max} step={0.25}
                      onChange={(value) => patch({ [key]: Math.min(L.step.max, Math.max(L.step.min, value)) })} />
                  </Mini>
                ))}
              </div>
              <p className={`text-[10px] ${capped ? 'text-amber-300' : 'text-slate-500'}`}>
                {arrows} flechas{capped ? ` · paso ampliado a ${grid.stepX} × ${grid.stepY}${tilted ? ` × ${grid.stepZ}` : ''} para mantener 60 FPS` : ''}
              </p>
              <div className="grid grid-cols-2 gap-1">
                <Mini label="Longitud máx.">
                  <NumberInput className={compact} ariaLabel={`Longitud máxima de ${field.id}`} value={field.maxLength}
                    min={L.maxLength.min} max={L.maxLength.max} step={0.05}
                    onChange={(maxLength) => patch({ maxLength: Math.min(L.maxLength.max, Math.max(L.maxLength.min, maxLength)) })} />
                </Mini>
                <Mini label="Grosor">
                  <NumberInput className={compact} ariaLabel={`Grosor de ${field.id}`} value={field.strokeWidth}
                    min={L.strokeWidth.min} max={L.strokeWidth.max} step={0.5}
                    onChange={(strokeWidth) => patch({ strokeWidth: Math.min(L.strokeWidth.max, Math.max(L.strokeWidth.min, strokeWidth)) })} />
                </Mini>
              </div>
              <Toggle label="Normalizar longitud (magnitud solo en el color)" checked={field.normalize} onChange={(normalize) => patch({ normalize })} />
              <div className="grid grid-cols-[1fr_1fr_3.5rem] items-end gap-1">
                <Mini label="Modo de color">
                  <select className={compact} aria-label={`Modo de color de ${field.id}`} value={field.colorMode}
                    onChange={(event) => patch({ colorMode: event.target.value === 'solid' ? 'solid' : 'magnitude' })}>
                    <option value="magnitude">Por magnitud</option>
                    <option value="solid">Color sólido</option>
                  </select>
                </Mini>
                {field.colorMode === 'magnitude' ? (
                  <Mini label="Paleta">
                    <select className={compact} aria-label={`Paleta de ${field.id}`} value={field.palette}
                      onChange={(event) => patch({ palette: event.target.value as VectorFieldPalette })}>
                      {(Object.keys(VECTOR_FIELD_PALETTES) as VectorFieldPalette[]).map((id) => <option key={id} value={id}>{VECTOR_FIELD_PALETTE_LABELS[id]}</option>)}
                    </select>
                  </Mini>
                ) : (
                  <Mini label="Color">
                    <FrameColor label={`Color de ${field.id}`} value={field.color} onValue={(color, group) => patch({ color }, group)} />
                  </Mini>
                )}
                <Mini label="Opac. %">
                  <NumberInput className={compact} ariaLabel={`Opacidad de ${field.id}`} value={Math.round(field.opacity * 100)} min={0} max={100} step={5}
                    onChange={(value) => patch({ opacity: Math.min(1, Math.max(0, value / 100)) })} />
                </Mini>
              </div>
              {field.colorMode === 'magnitude' && (
                <div className="h-1.5 rounded" aria-hidden="true" title="‖F‖ baja → alta"
                  style={{ background: `linear-gradient(90deg, ${VECTOR_FIELD_PALETTES[field.palette].join(', ')})` }} />
              )}
              <div className="flex gap-1" role="group" aria-label={`Animar ${field.id}`}>
                <button className={`${btn} flex-1`} title="Crea un clip Create del campo en el cabezal: las flechas crecen con una onda radial desde el origen"
                  onClick={() => addPlaneClip(object, `vf:${field.id}`, 'draw', 1.5)}>Animar (Create)</button>
                <button className={`${btn} flex-1`} title="Crea un clip Indicate del campo en el cabezal"
                  onClick={() => addPlaneClip(object, `vf:${field.id}`, 'indicate', 1)}>Indicate</button>
              </div>
              <PlaneExitButtons object={object} subElementId={`vf:${field.id}`} />
            </>)}
          </div>
        );
      })}
      <button className={btn} disabled={full} title="Campo clásico rotacional F = (−y, x, 0), coloreado por magnitud"
        onClick={() => add()}>
        + Agregar Campo Vectorial
      </button>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Presets de campos vectoriales">
        {VECTOR_FIELD_PRESETS.map((preset) => (
          <button key={preset.id} className={btn} disabled={full}
            title={`F = (${preset.exprX}, ${preset.exprY}, ${preset.exprZ})${preset.threeD ? ' · activa el eje Z' : ''}`}
            onClick={() => add({ exprX: preset.exprX, exprY: preset.exprY, exprZ: preset.exprZ, label: preset.label.split(' (')[0] }, preset.threeD)}>
            {preset.label}
          </button>
        ))}
      </div>
    </Section>
  );
}

/** Inspector del plano cartesiano (`NumberPlane`): intervalos, ejes y flechas, cuadrícula, números y marcas. */
function PlaneInspector() {
  const object = useStore((s) => {
    const id = s.ui.selection;
    return id && !id.includes('.') ? s.project.objects.find((o) => o.id === id && o.plane) ?? null : null;
  });
  // Un arrastre de deslizador (inclinación / rotación) = una sola entrada de historial (Ctrl+Z).
  const dragGroup = useRef<symbol>(Symbol('plane-3d'));
  // Plano destino elegido para proyectar cada curva 3D (por id de gráfica).
  const [projectionTarget, setProjectionTarget] = useState<Record<string, ProjectionPlaneId>>({});
  // Tarjetas de funciones/superficies/curvas abiertas: todas empiezan minimizadas (y se reinician al cambiar de plano).
  const [cards, setCards] = useState<{ owner: string; open: string[] }>({ owner: '', open: [] });
  if (!object?.plane) return null;
  const p = object.plane;
  const openCards = cards.owner === object.id ? cards.open : [];
  const toggleCard = (id: string) =>
    setCards({ owner: object.id, open: openCards.includes(id) ? openCards.filter((entry) => entry !== id) : [...openCards, id] });
  /** Añade una gráfica y deja su tarjeta abierta para editarla. */
  const addPlot = (plot: PlanePlot, extra: Partial<PlaneGeometry> = {}) => {
    set({ plots: [...(p.plots ?? []), plot], ...extra });
    setCards({ owner: object.id, open: [...openCards, plot.id] });
  };
  const set = (patch: Partial<PlaneGeometry>) => actions.editPlane(object, patch);
  const tilt = p.tiltAngle ?? 0;
  const yaw = p.yawAngle ?? 0;
  const show3D = p.enable3D === true || tilt > 0 || yaw !== 0;
  const showZ = show3D || !!p.points?.some((entry) => entry.z);
  const restartDrag = () => { dragGroup.current = Symbol('plane-3d'); };
  const angle = (label: string, key: 'tiltAngle' | 'yawAngle', limits: { min: number; max: number }) => (
    <div className="flex flex-col gap-0.5">
      <Field label={label}>
        <NumberInput className={`${input} w-16`} value={p[key] ?? 0} min={limits.min} max={limits.max} step={1} ariaLabel={`${label} (grados)`}
          onChange={(value) => set({ [key]: Math.min(limits.max, Math.max(limits.min, value)) })} />
      </Field>
      <input type="range" className="w-full accent-accent" aria-label={label} min={limits.min} max={limits.max} step={1} value={p[key] ?? 0}
        onPointerDown={restartDrag} onKeyDown={restartDrag}
        onChange={(event) => actions.editPlane(object, { [key]: Number(event.target.value) }, dragGroup.current)} />
    </div>
  );
  const zNumber = (label: string, key: 'zMin' | 'zMax' | 'zStep', extra: { min?: number; max?: number; step?: number } = {}) => (
    <Mini label={label}>
      <NumberInput className={compact} ariaLabel={label} value={p[key] ?? PLANE_3D_DEFAULTS[key]} step={extra.step ?? 0.5}
        min={extra.min} max={extra.max} onChange={(value) => set({ [key]: value })} />
    </Mini>
  );
  const n = (label: string, key: keyof PlaneGeometry, extra: { min?: number; max?: number; step?: number } = {}) => (
    <Mini label={label}>
      <NumberInput className={compact} ariaLabel={label} value={p[key] as number} step={extra.step ?? 0.5}
        min={extra.min} max={extra.max} onChange={(value) => set({ [key]: value })} />
    </Mini>
  );
  const eps = 0.001;
  return (
    <>
      <Section title="1. Ejes y Rangos 2D">
      <div className={PLANE_HEADING}>Intervalos</div>
      <div className="grid grid-cols-3 gap-1">
        {n('X mín', 'xMin', { max: p.xMax - eps })}
        {n('X máx', 'xMax', { min: p.xMin + eps })}
        {n('Paso X', 'xStep', { min: eps, step: 0.25 })}
        {n('Y mín', 'yMin', { max: p.yMax - eps })}
        {n('Y máx', 'yMax', { min: p.yMin + eps })}
        {n('Paso Y', 'yStep', { min: eps, step: 0.25 })}
        {n('Subdiv.', 'subdivisions', { min: 1, max: 10, step: 1 })}
        {n('Ancho', 'width', { min: 20, step: 10 })}
        {n('Alto', 'height', { min: 20, step: 10 })}
      </div>

      <div className={PLANE_HEADING}>Ejes y flechas</div>
      <div className="flex items-center justify-between gap-2">
        <Toggle label="Mostrar ejes" checked={p.showAxes} onChange={(showAxes) => set({ showAxes })} />
        <input type="color" className={colorInput} aria-label="Color de ejes" value={p.axisColor}
          onChange={(event) => set({ axisColor: event.target.value })} />
        <NumberInput className={`${compact} w-12`} ariaLabel="Grosor de ejes" value={p.axisWidth} min={0} step={0.2}
          onChange={(axisWidth) => set({ axisWidth })} />
      </div>
      <Field label="Puntas">
        <select className={compact} aria-label="Puntas de flecha" value={p.arrowTips}
          onChange={(event) => set({ arrowTips: event.target.value as PlaneArrowTips })}>
          <option value="positive">Positivas</option>
          <option value="both">Ambos lados</option>
          <option value="none">Sin puntas</option>
        </select>
      </Field>
      <div className="flex items-center gap-1.5">
        <Toggle label="Etiquetas" checked={p.showAxisLabels} onChange={(showAxisLabels) => set({ showAxisLabels })} />
        <input className={compact} aria-label="Etiqueta del eje x" value={p.xLabel} maxLength={12} disabled={!p.showAxisLabels}
          onChange={(event) => set({ xLabel: event.target.value })} />
        <input className={compact} aria-label="Etiqueta del eje y" value={p.yLabel} maxLength={12} disabled={!p.showAxisLabels}
          onChange={(event) => set({ yLabel: event.target.value })} />
      </div>

      <div className={PLANE_HEADING}>Cuadrícula</div>
      {([
        ['Principal', 'showGrid', 'gridColor', 'gridWidth', 'gridOpacity'],
        ['Subcuadrícula', 'showSubGrid', 'subGridColor', 'subGridWidth', 'subGridOpacity'],
      ] as const).map(([label, show, color, width, opacity]) => (
        <div key={show} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Toggle label={label} checked={p[show]} onChange={(value) => set({ [show]: value })} />
            <input type="color" className={colorInput} aria-label={`Color de ${label.toLowerCase()}`} value={p[color]}
              onChange={(event) => set({ [color]: event.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-1">
            <Mini label="Grosor">
              <NumberInput className={compact} ariaLabel={`Grosor de ${label.toLowerCase()}`} value={p[width]} min={0} step={0.1}
                onChange={(value) => set({ [width]: value })} />
            </Mini>
            <Mini label="Opacidad (%)">
              <NumberInput className={compact} ariaLabel={`Opacidad de ${label.toLowerCase()}`} value={p[opacity] * 100} min={0} max={100} step={5}
                onChange={(value) => set({ [opacity]: value / 100 })} />
            </Mini>
          </div>
        </div>
      ))}
      <button className={btn} onClick={() => set({ ...PLANE_STYLE_3B1B })}
        title="Restaura los colores clásicos cian / blanco de 3Blue1Brown">
        Estilo 3B1B
      </button>

      <div className={PLANE_HEADING}>Números y marcas</div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        <Toggle label="Marcas (ticks)" checked={p.showTicks} onChange={(showTicks) => set({ showTicks })} />
        <Toggle label="Números" checked={p.showNumbers} onChange={(showNumbers) => set({ showNumbers })} />
        <Toggle label="Mostrar 0 en origen" checked={p.showOriginZero} onChange={(showOriginZero) => set({ showOriginZero })} />
      </div>
      <div className="grid grid-cols-3 gap-1">
        <Mini label="Largo marca">
          <NumberInput className={compact} ariaLabel="Largo de marca" value={p.tickLength} min={0} step={1} onChange={(tickLength) => set({ tickLength })} />
        </Mini>
        <Mini label="Tamaño núm.">
          <NumberInput className={compact} ariaLabel="Tamaño de números" value={p.numberSize} min={4} step={1} onChange={(numberSize) => set({ numberSize })} />
        </Mini>
        <Mini label="Color núm.">
          <input type="color" className={colorInput} aria-label="Color de números" value={p.numberColor}
            onChange={(event) => set({ numberColor: event.target.value })} />
        </Mini>
      </div>
      </Section>
      <Section title="2. Funciones y Curvas (y=f(x) / 3D)">
      <div className={PLANE_HEADING}>Funciones f(x) y superficies z = f(x, y)</div>
      {(p.plots ?? []).map((plot) => {
        const patch = (change: Partial<PlanePlot>, group?: symbol) =>
          actions.editPlane(object, { plots: (p.plots ?? []).map((entry) => (entry.id === plot.id ? { ...entry, ...change } : entry)) }, group);
        const surface = plot.kind === 'z_of_xy';
        const curve = plot.kind === 'parametric_3d';
        const valid = curve
          ? !!compileParametric(plot.xExpr ?? '') && !!compileParametric(plot.yExpr ?? '') && !!compileParametric(plot.zExpr ?? '')
          : surface ? !!compileExpression2(plot.expression) : !!compileExpression(plot.expression);
        const target = projectionTarget[plot.id] ?? 'xy';
        const expanded = openCards.includes(plot.id);
        const summary = curve ? 'Curva 3D (x(t), y(t), z(t))' : `${surface ? 'z' : 'y'} = ${plot.expression.trim() || '…'}`;
        return (
          <div key={plot.id} className="space-y-1 rounded border border-bezel p-1">
            <div className="flex items-center gap-1">
              <input type="checkbox" aria-label={`Mostrar ${plot.id}`} checked={plot.visible} onChange={(event) => patch({ visible: event.target.checked })} />
              <span className="shrink-0 font-mono text-[10px] text-slate-500">{plot.id}</span>
              {expanded && !curve
                ? <CommitInput label={`Expresión de ${plot.id}`} value={plot.expression} placeholder={surface ? 'sin(x)*cos(y)' : '2*x + 1'}
                  invalid={!valid} onCommit={(expression) => patch({ expression })} />
                : (
                  <button type="button" className={`min-w-0 flex-1 truncate text-left text-[11px] ${valid ? 'text-slate-300' : 'text-rose-300'}`}
                    title={valid ? summary : `${summary} (expresión no válida)`} aria-label={`Expandir ${plot.id}`} aria-expanded={expanded}
                    onClick={() => toggleCard(plot.id)}>
                    {summary}
                  </button>
                )}
              <FrameColor label={`Color de ${plot.id}`} value={plot.color} onValue={(color, group) => patch({ color }, group)} />
              <button type="button" className="shrink-0 text-slate-400 hover:text-slate-100" aria-expanded={expanded}
                aria-label={expanded ? `Contraer ${plot.id}` : `Expandir ${plot.id}`} title={expanded ? 'Minimizar' : 'Expandir para editar'}
                onClick={() => toggleCard(plot.id)}>
                {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
              <button className="shrink-0 text-slate-400 hover:text-rose-300" title="Eliminar función" aria-label={`Eliminar ${plot.id}`}
                onClick={() => {
                  set({ plots: (p.plots ?? []).filter((entry) => entry.id !== plot.id) });
                  removePlaneClips(object, `plot:${plot.id}`);
                  for (const clip of store.getState().project.clips) {
                    if (clip.type === 'projectCurve3d' && clip.targetId === object.id && clip.parameters.sourcePlotId === plot.id) actions.removeClip(clip.id);
                  }
                }}>
                <Trash2 size={12} />
              </button>
            </div>
            {expanded && (<>
            {!valid && (
              <p className="text-[10px] text-rose-300">
                Expresión no válida (usa {curve ? 't' : surface ? 'x, y' : 'x'}, + - * / ^, sin, cos, tan, sqrt, abs, ln, log, exp, pi, e).
              </p>
            )}
            {curve && (
              <div className="grid grid-cols-3 gap-1">
                {([['x(t)', 'xExpr'], ['y(t)', 'yExpr'], ['z(t)', 'zExpr']] as const).map(([label, key]) => (
                  <Mini key={key} label={label}>
                    <CommitInput label={`${label} de ${plot.id}`} value={plot[key] ?? ''} placeholder="sqrt(2)*cos(t)"
                      invalid={!compileParametric(plot[key] ?? '')} onCommit={(text) => patch({ [key]: text })} />
                  </Mini>
                ))}
              </div>
            )}
            {surface ? <SurfaceControls plot={plot} plane={p} patch={patch} /> : (
            <div className="grid grid-cols-3 gap-1">
              <Mini label="Grosor">
                <NumberInput className={compact} ariaLabel={`Grosor de ${plot.id}`} value={plot.width} min={0.5} step={0.5} onChange={(width) => patch({ width })} />
              </Mini>
              {curve ? (
                <>
                  <Mini label="t mín">
                    <NumberInput className={compact} ariaLabel={`t mínimo de ${plot.id}`} value={plot.tMin ?? 0} step={0.5}
                      onChange={(tMin) => patch({ tMin, tMax: (plot.tMax ?? 6.2832) > tMin ? plot.tMax : tMin + 1 })} />
                  </Mini>
                  <Mini label="t máx">
                    <NumberInput className={compact} ariaLabel={`t máximo de ${plot.id}`} value={plot.tMax ?? 6.2832} step={0.5}
                      onChange={(tMax) => patch({ tMax: tMax > (plot.tMin ?? 0) ? tMax : (plot.tMin ?? 0) + 0.001 })} />
                  </Mini>
                </>
              ) : (
                <>
                  <Mini label="x desde">
                    <OptionalNumber label={`x inicial de ${plot.id}`} placeholder={String(p.xMin)} value={plot.xStart} onCommit={(xStart) => patch({ xStart })} />
                  </Mini>
                  <Mini label="x hasta">
                    <OptionalNumber label={`x final de ${plot.id}`} placeholder={String(p.xMax)} value={plot.xEnd} onCommit={(xEnd) => patch({ xEnd })} />
                  </Mini>
                </>
              )}
            </div>
            )}
            {!surface && <div className="grid grid-cols-[1fr_auto_3.5rem] items-end gap-1">
              <Mini label="Estilo de trazo">
                <DashSelect label={`Estilo de trazo de ${plot.id}`} value={plot.strokeDash ?? 'solid'}
                  onChange={(strokeDash) => patch({ strokeDash: strokeDash === 'solid' ? undefined : strokeDash })} />
              </Mini>
              <Mini label="Halo">
                <input type="color" className={colorInput} aria-label={`Color del contorno (halo) de ${plot.id}`} value={plot.outlineColor ?? '#000000'}
                  title="Contorno exterior bajo la curva: da contraste sobre la cuadrícula"
                  onChange={(event) => patch({ outlineColor: event.target.value, outlineWidth: plot.outlineWidth || 2 })} />
              </Mini>
              <Mini label="Halo px">
                <NumberInput className={compact} ariaLabel={`Grosor del contorno (halo) de ${plot.id}`} value={plot.outlineWidth ?? 0}
                  min={PLANE_STROKE_LIMITS.plotOutline.min} max={PLANE_STROKE_LIMITS.plotOutline.max} step={0.5}
                  onChange={(outlineWidth) => patch({ outlineWidth: outlineWidth > 0 ? outlineWidth : undefined })} />
              </Mini>
            </div>}
            <div className="flex gap-1" role="group" aria-label={`Animar ${plot.id}`}>
              <button className={`${btn} flex-1`} title="Crea un clip Create de esta gráfica en el cabezal"
                onClick={() => addPlaneClip(object, `plot:${plot.id}`, 'draw', 1.5)}>Animar (Create)</button>
              <button className={`${btn} flex-1`} title="Crea un clip Indicate de esta gráfica en el cabezal"
                onClick={() => addPlaneClip(object, `plot:${plot.id}`, 'indicate', 1)}>Indicate</button>
              <button className={`${btn} flex-1`} title="Cambiar Color permanente de esta gráfica (edítalo en la línea de tiempo)"
                onClick={() => addPlaneClip(object, `plot:${plot.id}`, 'colorChange', 1)}>Color</button>
            </div>
            {curve && (
              <div className="grid grid-cols-[auto_1fr] gap-1" role="group" aria-label={`Proyectar ${plot.id}`}>
                <select className={compact} aria-label={`Plano de proyección de ${plot.id}`} value={target}
                  onChange={(event) => setProjectionTarget({ ...projectionTarget, [plot.id]: event.target.value as ProjectionPlaneId })}>
                  {PROJECTION_PLANES.map((plane) => <option key={plane.id} value={plane.id}>{plane.label}</option>)}
                </select>
                <button className={btn} disabled={!valid}
                  title="Crea en el cabezal la copia proyectada y su clip de traslado (smooth) hacia el plano elegido; la curva original queda en su altura 3D"
                  onClick={() => actions.addClip({
                    targetId: object.id, type: 'projectCurve3d', start: Math.round(store.getState().ui.time * 100) / 100, duration: 2.5,
                    parameters: { sourcePlotId: plot.id, targetPlane: target, showGuides: true }, sound: null,
                  })}>
                  Proyectar al Plano {target.toUpperCase()}
                </button>
              </div>
            )}
            <PlaneShiftControls object={object} subElementId={`plot:${plot.id}`} />
            <PlaneExitButtons object={object} subElementId={`plot:${plot.id}`} />
            </>)}
          </div>
        );
      })}
      <button className={btn} disabled={(p.plots?.length ?? 0) >= 50} onClick={() => addPlot(newPlot(p))}>
        + Función / Recta f(x)
      </button>
      <button className={btn} disabled={(p.plots?.length ?? 0) >= 50}
        title="Superficie z = f(x, y), p. ej. sin(x)*cos(y) o x^2 + y^2: malla con degradado de altura (se ve desde arriba hasta inclinar la cámara)"
        onClick={() => addPlot(newSurface(p))}>
        + Superficie z = f(x, y)
      </button>

      <button className={btn} disabled={(p.plots?.length ?? 0) >= 50}
        title="Curva paramétrica (x(t), y(t), z(t)), p. ej. la intersección de un cilindro y un plano: se puede proyectar animada sobre XY, XZ o YZ"
        onClick={() => addPlot(newCurve3d(p), { enable3D: true })}>
        + Curva 3D (x(t), y(t), z(t))
      </button>
      <select className={compact} aria-label="Ejemplos rápidos de curvas 3D" value="" disabled={(p.plots?.length ?? 0) >= 50}
        onChange={(event) => {
          const example = CURVE3D_EXAMPLES.find((entry) => entry.id === event.target.value);
          if (!example) return;
          const { id: _id, label: _label, ...fields } = example;
          addPlot({ ...newCurve3d(p), ...fields }, { enable3D: true });
        }}>
        <option value="">Ejemplos rápidos de curva 3D…</option>
        {CURVE3D_EXAMPLES.map((example) => <option key={example.id} value={example.id}>{example.label}</option>)}
      </select>
      <RevolutionControls object={object} />
      </Section>
      <Section title="3. Puntos y Líneas Guía (x, y, z)">
      <div className={PLANE_HEADING}>{showZ ? 'Puntos (x, y, z)' : 'Puntos (x, y)'}</div>
      {(p.points ?? []).map((point) => {
        const patch = (change: Partial<PlanePoint>) =>
          set({ points: (p.points ?? []).map((entry) => (entry.id === point.id ? { ...entry, ...change } : entry)) });
        return (
          <div key={point.id} className="space-y-1 rounded border border-bezel p-1">
            <div className="flex items-center gap-1">
              <input type="checkbox" aria-label={`Mostrar ${point.id}`} checked={point.visible} onChange={(event) => patch({ visible: event.target.checked })} />
              <span className="shrink-0 font-mono text-[10px] text-slate-500">{point.id}</span>
              <NumberInput className={compact} ariaLabel={`x de ${point.id}`} value={point.x} step={0.5} onChange={(x) => patch({ x })} />
              <NumberInput className={compact} ariaLabel={`y de ${point.id}`} value={point.y} step={0.5} onChange={(y) => patch({ y })} />
              {showZ && <NumberInput className={compact} ariaLabel={`z de ${point.id}`} value={point.z ?? 0} step={0.5} onChange={(z) => patch({ z: z || undefined })} />}
              <input type="color" className={colorInput} aria-label={`Color de ${point.id}`} value={point.color}
                onChange={(event) => patch({ color: event.target.value })} />
              <button className="shrink-0 text-slate-400 hover:text-rose-300" title="Eliminar punto" aria-label={`Eliminar ${point.id}`}
                onClick={() => {
                  set({ points: (p.points ?? []).filter((entry) => entry.id !== point.id) });
                  removePlaneClips(object, `point:${point.id}`);
                  removePlaneClips(object, `guide:${point.id}`);
                }}>
                <Trash2 size={12} />
              </button>
            </div>
            <div className="grid grid-cols-[3.5rem_1fr] items-end gap-1">
              <Mini label="Radio">
                <NumberInput className={compact} ariaLabel={`Radio de ${point.id}`} value={point.radius} min={1} step={1} onChange={(radius) => patch({ radius })} />
              </Mini>
              <Mini label="Etiqueta">
                <CommitInput label={`Etiqueta de ${point.id}`} value={point.label ?? ''} placeholder="A" onCommit={(label) => patch({ label: label.trim() ? label : undefined })} />
              </Mini>
            </div>
            <div className="grid grid-cols-[auto_1fr] items-end gap-1">
              <Mini label="Contorno">
                <input type="color" className={colorInput} aria-label={`Color del contorno de ${point.id}`} value={point.strokeColor ?? '#FFFFFF'}
                  onChange={(event) => patch({ strokeColor: event.target.value, strokeWidth: point.strokeWidth || 2 })} />
              </Mini>
              <Mini label="Grosor contorno (px)">
                <NumberInput className={compact} ariaLabel={`Grosor del contorno de ${point.id}`} value={point.strokeWidth ?? 0}
                  min={PLANE_STROKE_LIMITS.pointStroke.min} max={PLANE_STROKE_LIMITS.pointStroke.max} step={0.5}
                  onChange={(strokeWidth) => patch({ strokeWidth: strokeWidth > 0 ? strokeWidth : undefined })} />
              </Mini>
            </div>
            <Toggle label="Líneas guía a los ejes" checked={point.showGuideLines === true}
              onChange={(showGuideLines) => patch({ showGuideLines: showGuideLines || undefined })} />
            {point.showGuideLines && (
              <div className="grid grid-cols-[auto_3.5rem_1fr] items-end gap-1" role="group" aria-label={`Líneas guía de ${point.id}`}>
                <Mini label="Color guía">
                  <input type="color" className={colorInput} aria-label={`Color de las líneas guía de ${point.id}`}
                    title="Por defecto, el color del punto" value={point.guideColor ?? point.color}
                    onChange={(event) => patch({ guideColor: event.target.value })} />
                </Mini>
                <Mini label="Px">
                  <NumberInput className={compact} ariaLabel={`Grosor de las líneas guía de ${point.id}`} value={point.guideWidth ?? DEFAULT_GUIDE_WIDTH}
                    min={PLANE_STROKE_LIMITS.guideWidth.min} max={PLANE_STROKE_LIMITS.guideWidth.max} step={0.5}
                    onChange={(guideWidth) => patch({ guideWidth })} />
                </Mini>
                <Mini label="Estilo">
                  <DashSelect label={`Estilo de las líneas guía de ${point.id}`} value={point.guideDash ?? 'dashed'}
                    onChange={(guideDash) => patch({ guideDash })} />
                </Mini>
              </div>
            )}
            <div className="grid grid-cols-2 gap-1" role="group" aria-label={`Animar ${point.id}`}>
              <button className={btn} title="Crea un clip de brotar (Pop) de este punto en el cabezal"
                onClick={() => addPlaneClip(object, `point:${point.id}`, 'appear', 0.6, { mode: 'pop' })}>Brotar Punto (Pop)</button>
              <button className={btn} disabled={!point.showGuideLines}
                title={point.showGuideLines
                  ? 'Crea un clip Create de las líneas guía (del punto hacia los ejes) en el cabezal, independiente del punto'
                  : 'Activa «Líneas guía a los ejes» para animarlas'}
                onClick={() => addPlaneClip(object, `guide:${point.id}`, 'draw', 1)}>Animar Guías (Create)</button>
              <button className={btn} title="Crea un clip Indicate de este punto en el cabezal"
                onClick={() => addPlaneClip(object, `point:${point.id}`, 'indicate', 1)}>Indicate</button>
              <button className={btn} title="Cambiar Color permanente de este punto (edítalo en la línea de tiempo)"
                onClick={() => addPlaneClip(object, `point:${point.id}`, 'colorChange', 1)}>Color</button>
            </div>
            <PlaneShiftControls object={object} subElementId={`point:${point.id}`} />
            <PlaneExitButtons object={object} subElementId={`point:${point.id}`} />
          </div>
        );
      })}
      <button className={btn} disabled={(p.points?.length ?? 0) >= 200} onClick={() => set({ points: [...(p.points ?? []), newPoint(p)] })}>
        {showZ ? '+ Punto (x, y, z)' : '+ Punto (x, y)'}
      </button>
      </Section>
      <Section title="4. Cámara 3D, Eje Z y Vistas (XY / XZ / YZ)">
      <div className={PLANE_HEADING}>Modo 3D y Eje Z</div>
      <Toggle label="Habilitar Eje Z / 3D" checked={p.enable3D === true}
        onChange={(enable3D) => set({ enable3D: enable3D || undefined })} />
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Vistas rápidas">
        {PLANE_VIEW_PRESETS.map((view) => (
          <button key={view.id} className={btn} aria-label={view.label}
            title={`${view.label}: inclinación ${view.tilt}°, rotación ${view.yaw}°`}
            onClick={() => set({ ...(view.enable3D ? { enable3D: true } : {}), tiltAngle: view.tilt, yawAngle: view.yaw })}>
            {view.label}
          </button>
        ))}
      </div>
      {show3D && (
        <div className="space-y-1" role="group" aria-label="Cámara y eje Z">
          {angle('Inclinación (°)', 'tiltAngle', PLANE_3D_LIMITS.tilt)}
          {angle('Rotación (°)', 'yawAngle', PLANE_3D_LIMITS.yaw)}
          <div className="grid grid-cols-3 gap-1">
            {zNumber('Z mín', 'zMin', { max: (p.zMax ?? PLANE_3D_DEFAULTS.zMax) - eps })}
            {zNumber('Z máx', 'zMax', { min: (p.zMin ?? PLANE_3D_DEFAULTS.zMin) + eps })}
            {zNumber('Paso Z', 'zStep', { min: eps, step: 0.25 })}
          </div>
          <div className="grid grid-cols-[1fr_auto] items-end gap-1">
            <Mini label="Etiqueta Z">
              <CommitInput label="Etiqueta del eje Z" value={p.zLabel ?? PLANE_3D_DEFAULTS.zLabel} placeholder="z"
                onCommit={(zLabel) => set({ zLabel })} />
            </Mini>
            <Mini label="Color Z">
              <input type="color" className={colorInput} aria-label="Color del eje Z" value={p.zColor ?? PLANE_3D_DEFAULTS.zColor}
                onChange={(event) => set({ zColor: event.target.value })} />
            </Mini>
          </div>
        </div>
      )}
      <button className={btn} title="Crea un clip de cámara 3D en el cabezal: inclina y rota la cámara (smooth) para revelar el eje Z; edítalo en la línea de tiempo"
        onClick={() => actions.addClip({
          targetId: object.id, type: 'camera3d', start: Math.round(store.getState().ui.time * 100) / 100, duration: 2,
          parameters: { targetTilt: DEFAULT_CAMERA3D.targetTilt, targetYaw: DEFAULT_CAMERA3D.targetYaw }, sound: null,
        })}>
        + Animar Inclinación 3D
      </button>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Animar a vista rápida">
        {PLANE_VIEW_PRESETS.map((view) => (
          <button key={view.id} className={btn} aria-label={`Animar a ${view.label}`}
            title={`Crea un clip camera3d en el cabezal hacia ${view.label} (inclinación ${view.tilt}°, rotación ${view.yaw}°)`}
            onClick={() => actions.addClip({
              targetId: object.id, type: 'camera3d', start: Math.round(store.getState().ui.time * 100) / 100, duration: 2,
              parameters: { targetTilt: view.tilt, targetYaw: view.yaw }, sound: null,
            })}>
            Animar → {view.short}
          </button>
        ))}
      </div>
      </Section>
      <VectorFieldSection object={object} plane={p} show3D={show3D} />
    </>
  );
}

const DIRS: { id: string; label: string }[] = [
  { id: 'none', label: 'Solo opacidad' },
  { id: 'left', label: 'Desde la izquierda' },
  { id: 'right', label: 'Desde la derecha' },
  { id: 'up', label: 'Desde arriba' },
  { id: 'down', label: 'Desde abajo' },
];

const GROUP_HEADING = 'text-[10px] font-semibold uppercase tracking-wide text-slate-500';

/**
 * Tablas · «Resaltar Celda / Fila / Columna»: crea un clip `highlightTable` en el cabezal con los valores por defecto
 * (amarillo, relleno 0.24, trazo 3, regresa a la normalidad al terminar). Solo aparece con una tabla seleccionada.
 */
function TableAnimations() {
  const object = useStore((s) => {
    const id = s.ui.selection;
    return id && !id.includes('.') ? s.project.objects.find((o) => o.id === id && o.tableData) ?? null : null;
  });
  const time = useStore((s) => s.ui.time);
  const clips = useStore((s) => s.project.clips);
  if (!object?.tableData) return null;
  const t = object.tableData;
  const start = Math.round(time * 100) / 100;
  // Siguiente fila libre: la primera fila de datos (o la siguiente a la última revelada) sin clip `revealTableStep`.
  const revealed = clips.filter((c) => c.type === 'revealTableStep' && c.targetId === object.id)
    .map((c) => tableRevealOf(c.parameters, t.rows, t.cols)).filter((spec) => spec.axis === 'row').map((spec) => spec.index);
  const last = revealed.length ? Math.max(...revealed) : firstDataRow(t) - 1;
  const nextRow = [...Array.from({ length: t.rows - last - 1 }, (_, k) => last + 1 + k), ...Array.from({ length: t.rows }, (_, k) => k)]
    .find((r) => !revealed.includes(r)) ?? Math.min(t.rows - 1, last + 1);
  const addReveal = () => actions.addClip({
    targetId: object.id, type: 'revealTableStep', start, duration: 1,
    parameters: { ...defaultClipParams('revealTableStep'), revealIndex: nextRow }, sound: null,
  });
  return (
    <Section title="Tabla · Resaltado" defaultOpen>
      <p className="text-[11px] leading-snug text-slate-500">
        Resalta una celda, fila o columna con un marco y relleno translúcido estilo Manim. Se crea en el cabezal ({start.toFixed(2)} s); ajústalo después seleccionando el clip en la línea de tiempo.
      </p>
      <button className={`${btn} w-full justify-start`} title="Crea un clip «Resaltar celda / fila / columna» sobre esta tabla"
        onClick={() => actions.addClip({ targetId: object.id, type: 'highlightTable', start, duration: 1.5, parameters: defaultClipParams('highlightTable'), sound: null })}>
        <Sparkles size={14} /> Resaltar Celda / Fila / Columna
      </button>
      <p className="text-[11px] leading-snug text-slate-500">
        Revela la tabla paso a paso: cada clip muestra una fila (o columna) en cascada y se acumula con las anteriores. Las filas sin clip propio siguen el Create / FadeIn de la tabla.
      </p>
      <button className={`${btn} w-full justify-start`} title={`Crea un clip «Revelar fila / columna» (sugerida: Fila ${nextRow + 1})`} onClick={addReveal}>
        <MoveRight size={14} /> Revelar Fila / Columna <span className="ml-auto text-[10px] text-slate-500">Fila {nextRow + 1}</span>
      </button>
    </Section>
  );
}

/** Controles del clip `revealTableStep` seleccionado en la línea de tiempo: modo, número de fila/columna y línea divisora. */
function TableRevealClipInspector() {
  const clip = useStore((s) => {
    const found = s.ui.selectedClip ? s.project.clips.find((c) => c.id === s.ui.selectedClip) : undefined;
    return found && found.type === 'revealTableStep' ? found : null;
  });
  const table = useStore((s) => (clip ? s.project.objects.find((o) => o.id === clip.targetId)?.tableData ?? null : null));
  if (!clip) return null;
  if (!table) {
    return <p className="px-2 py-1.5 text-xs text-slate-500">El clip de revelado apunta a un objeto que ya no es una tabla.</p>;
  }
  const spec = tableRevealOf(clip.parameters, table.rows, table.cols);
  const count = spec.axis === 'row' ? table.rows : table.cols;
  const patch = (change: ClipParams) => actions.updateClip(clip.id, { parameters: { ...clip.parameters, ...change } });
  const noun = spec.axis === 'row' ? 'Fila' : 'Columna';
  return (
    <Section title="Revelar fila / columna" defaultOpen>
      <Field label="Modo">
        <select className={`${input} w-28`} value={spec.axis} aria-label="Modo de revelado"
          onChange={(e) => {
            const axis = e.target.value as TableRevealAxis;
            const max = (axis === 'row' ? table.rows : table.cols) - 1;
            patch({ revealAxis: axis, revealIndex: Math.min(max, spec.index) });
          }}>
          {TABLE_REVEAL_AXES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </Field>
      <Field label={`${noun} (1–${count})`}>
        <NumberInput className={`${input} w-16`} value={spec.index + 1} min={1} max={count} step={1} ariaLabel={`${noun} a revelar`}
          onChange={(v) => patch({ revealIndex: Math.min(count, Math.max(1, Math.round(v))) - 1 })} />
      </Field>
      <Toggle label="Trazar línea divisora" checked={spec.withLine} onChange={(v) => patch({ revealWithLine: v })} />
      <p className="text-[10px] leading-snug text-slate-500">
        Antes del clip la {noun.toLowerCase()} está oculta; durante él aparece en cascada ({spec.axis === 'row' ? 'izquierda → derecha' : 'arriba → abajo'}) y después queda visible.
      </p>
    </Section>
  );
}

/** Controles del clip `highlightTable` seleccionado en la línea de tiempo (no depende de la selección del lienzo). */
function TableHighlightClipInspector() {
  const clip = useStore((s) => {
    const found = s.ui.selectedClip ? s.project.clips.find((c) => c.id === s.ui.selectedClip) : undefined;
    return found && found.type === 'highlightTable' ? found : null;
  });
  const table = useStore((s) => (clip ? s.project.objects.find((o) => o.id === clip.targetId)?.tableData ?? null : null));
  const group = useRef<symbol | undefined>(undefined);
  if (!clip) return null;
  if (!table) {
    return <p className="px-2 py-1.5 text-xs text-slate-500">El clip de resaltado apunta a un objeto que ya no es una tabla.</p>;
  }
  const spec = tableHighlightOf(clip.parameters, table.rows, table.cols);
  const patch = (change: ClipParams, grouped?: symbol) =>
    actions.updateClip(clip.id, { parameters: { ...clip.parameters, ...change } }, grouped);
  const cell = table.cells[spec.row]?.[spec.col];
  const preview = cell ? (cell.value.trim() || '(vacía)') : '';
  return (
    <Section title="Resaltado de tabla" defaultOpen>
      <Field label="Objetivo">
        <select className={`${input} w-28`} value={spec.scope} aria-label="Objetivo del resaltado"
          onChange={(e) => patch({ tableHighlightScope: e.target.value })}>
          {TABLE_HIGHLIGHT_SCOPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </Field>
      {spec.scope !== 'col' && (
        <Field label={`Fila (1–${table.rows})`}>
          <NumberInput className={`${input} w-16`} value={spec.row + 1} min={1} max={table.rows} step={1} ariaLabel="Fila a resaltar"
            onChange={(v) => patch({ tableRow: Math.min(table.rows, Math.max(1, Math.round(v))) - 1 })} />
        </Field>
      )}
      {spec.scope !== 'row' && (
        <Field label={`Columna (1–${table.cols})`}>
          <NumberInput className={`${input} w-16`} value={spec.col + 1} min={1} max={table.cols} step={1} ariaLabel="Columna a resaltar"
            onChange={(v) => patch({ tableCol: Math.min(table.cols, Math.max(1, Math.round(v))) - 1 })} />
        </Field>
      )}
      {spec.scope === 'cell' && (
        <p className="truncate text-[11px] text-slate-400" title={preview}>Celda: <span className="font-mono text-slate-200">{preview}</span></p>
      )}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Color del resaltado">
        {TABLE_HIGHLIGHT_COLORS.map((c) => (
          <button key={c.id} type="button" title={c.label} aria-label={c.label} aria-pressed={spec.color.toLowerCase() === c.id.toLowerCase()}
            onClick={() => patch({ highlightColor: c.id })}
            className={`h-5 w-5 rounded-full border-2 ${spec.color.toLowerCase() === c.id.toLowerCase() ? 'border-white' : 'border-transparent'}`}
            style={{ background: c.id }} />
        ))}
        <input type="color" aria-label="Color personalizado" value={/^#[0-9a-f]{6}$/i.test(spec.color) ? spec.color : '#F4D03F'}
          onChange={(e) => patch({ highlightColor: e.target.value })} className="h-5 w-6 cursor-pointer bg-transparent" />
      </div>
      <Field label="Opacidad del relleno">
        <NumberInput className={`${input} w-16`} value={spec.fillOpacity} min={TABLE_HIGHLIGHT_LIMITS.fillOpacity.min} max={TABLE_HIGHLIGHT_LIMITS.fillOpacity.max} step={0.05}
          ariaLabel="Opacidad del relleno" onChange={(v) => patch({ highlightFillOpacity: Math.min(1, Math.max(0, v)) })} />
      </Field>
      <Field label="Grosor del trazo">
        <NumberInput className={`${input} w-16`} value={spec.strokeWidth} min={TABLE_HIGHLIGHT_LIMITS.strokeWidth.min} max={TABLE_HIGHLIGHT_LIMITS.strokeWidth.max} step={0.5}
          ariaLabel="Grosor del trazo" onChange={(v) => patch({ highlightStrokeWidth: Math.min(20, Math.max(0, v)) })} />
      </Field>
      <Toggle label="Regresar a la normalidad al terminar" checked={spec.revertOnEnd} onChange={(v) => patch({ revertOnEnd: v })} />
    </Section>
  );
}

/**
 * Animaciones del Objeto: disponibles para TODO objeto del lienzo (figuras, trazados, textos, planos cartesianos y
 * ecuaciones completas). Las herramientas glifo a glifo viven aparte, en «Animaciones de Glifos y Fórmulas».
 */
/** Propiedades de un sólido 3D: tipo, dimensiones, ángulos, caras y aristas. Todo es reversible con Ctrl+Z. */
function SolidInspector() {
  const object = useStore((s) => {
    const id = s.ui.selection;
    return id ? s.project.objects.find((o) => o.id === id && o.solid) ?? null : null;
  });
  if (!object?.solid) return null;
  // Geometría siempre completa: un campo ausente aquí dejaba toda la aplicación en negro.
  const solid = normalizeSolid(object.solid);
  const patch = (change: Partial<SolidGeometry>, group?: symbol) => actions.editSolid(object, change, group);
  const dimension = (key: 'w' | 'd' | 'h' | 'r', label: string) => (
    <Field label={label}>
      <NumberInput className={`${input} w-20`} value={solid[key]} min={SOLID_LIMITS.size.min} max={SOLID_LIMITS.size.max} step={10}
        ariaLabel={label} onChange={(value) => patch({ [key]: value })} />
    </Field>
  );
  const angle = (key: 'rotX' | 'rotY' | 'rotZ', label: string) => (
    <Mini label={label}>
      <FrameSlider label={label} value={Math.round(solid[key])} min={SOLID_LIMITS.angle.min} max={SOLID_LIMITS.angle.max} step={1}
        onValue={(value, group) => patch({ [key]: value }, group)} />
    </Mini>
  );
  return (
    <>
      <Section title="Sólido 3D" defaultOpen>
        <Field label="Tipo">
          <select className={`${input} w-36`} value={solid.type} aria-label="Tipo de sólido"
            onChange={(event) => patch({ type: event.target.value as SolidType })}>
            {SOLID_TYPES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        {solid.type === 'box' && <>{dimension('w', 'Ancho (w)')}{dimension('d', 'Profundidad (d)')}{dimension('h', 'Alto (h)')}</>}
        {solid.type !== 'box' && dimension('r', 'Radio (r)')}
        {(solid.type === 'cylinder' || solid.type === 'cone' || solid.type === 'pyramid') && dimension('h', 'Altura (h)')}
        {solid.type === 'pyramid' && (
          <Field label="Lados de la base">
            <select className={`${input} w-20`} value={solid.sides} aria-label="Lados de la base"
              onChange={(event) => patch({ sides: Number(event.target.value) })}>
              {SOLID_BASE_SIDES.map((sides) => <option key={sides} value={sides}>{sides}</option>)}
            </select>
          </Field>
        )}
        {angle('rotX', 'Inclinación (rotX)')}
        {angle('rotY', 'Giro (rotY)')}
        {angle('rotZ', 'Ladeo (rotZ)')}
      </Section>
      <Section title="Caras y aristas" defaultOpen>
        <Field label="Relleno">
          <FrameColor value={solid.fill} label="Color de relleno" onValue={(fill, group) => patch({ fill }, group)} />
        </Field>
        <Mini label="Opacidad de caras">
          <FrameSlider label="Opacidad de caras" value={solid.fillOpacity} min={0} max={1} step={0.02}
            onValue={(fillOpacity, group) => patch({ fillOpacity }, group)} />
        </Mini>
        <Field label="Contorno">
          <FrameColor value={solid.stroke} label="Color de contorno" onValue={(stroke, group) => patch({ stroke }, group)} />
        </Field>
        <Field label="Grosor">
          <NumberInput className={`${input} w-20`} value={solid.strokeWidth} min={SOLID_LIMITS.strokeWidth.min} max={SOLID_LIMITS.strokeWidth.max}
            step={0.5} ariaLabel="Grosor de aristas" onChange={(strokeWidth) => patch({ strokeWidth })} />
        </Field>
        <Toggle label="Aristas ocultas discontinuas" checked={solid.dashedHiddenEdges}
          onChange={(dashedHiddenEdges) => patch({ dashedHiddenEdges })} />
      </Section>
      <SolidFacesSection key={`faces-${object.id}`} objectId={object.id} solid={solid} patch={patch} />
      <SolidLabelsSection key={object.id} objectId={object.id} solid={solid} patch={patch} />
      <SolidAnglesSection objectId={object.id} solid={solid} patch={patch} />
    </>
  );
}

type SolidPatch = (change: Partial<SolidGeometry>, group?: symbol) => void;

/** Animación propia de un ángulo o etiqueta en la línea de tiempo (sin separarlo del sólido). */
function SolidPartControls({ objectId, subElementId, name }: { objectId: string; subElementId: string; name: string }) {
  const clips = useStore((s) => s.project.clips);
  const entrance = clips.find((c) => c.targetId === objectId && c.parameters.subElementId === subElementId && (c.type === 'draw' || c.type === 'appear'));
  const now = () => Math.round(store.getState().ui.time * 100) / 100;
  const button = (active: boolean) => `${btn} flex-1 justify-center text-[10px] ${active ? 'border-accent bg-accent-soft' : ''}`;
  return (
    <div className="flex gap-1" role="group" aria-label={`Animar ${name} en el Timeline`}>
      {([['draw', 'Create', 1.5], ['appear', 'FadeIn', 0.8]] as const).map(([type, label, duration]) => (
        <button key={type} className={button(entrance?.type === type)} aria-pressed={entrance?.type === type} aria-label={`${label} de ${name}`}
          title={entrance?.type === type ? 'Quitar su entrada propia (vuelve a entrar con la figura)' : 'Entrada propia: oculto hasta que empiece el clip'}
          onClick={() => actions.toggleSolidPartEntrance(objectId, subElementId, type, now(), duration)}>{label}</button>
      ))}
      <button className={button(false)} aria-label={`Indicate de ${name}`} title="Añade un pulso que resalta el elemento en el cabezal"
        onClick={() => actions.addClip({ targetId: objectId, type: 'indicate', start: now(), duration: 1, parameters: { subElementId } })}>Indicate</button>
    </div>
  );
}

/** Ángulos 2D y etiquetas LaTeX de rectángulos, polígonos, líneas y flechas seleccionados. */
function ShapeMarksInspector() {
  const object = useStore((s) => {
    const id = s.ui.selection;
    return id ? s.project.objects.find((o) => o.id === id && supportsMarks(o.vector)) ?? null : null;
  });
  if (!object?.vector) return null;
  const vector = object.vector;
  const marks = vector.marks ?? emptyMarks();
  const points = shapeVertices(vector, object.bw, object.bh);
  const closed = isClosedShape(vector);
  const patch = (change: Partial<ShapeMarks>, group?: symbol) => actions.editMarks(object.id, { ...marks, ...change }, group);
  const edit = (id: string, change: Partial<ShapeAngle2D>, group?: symbol) =>
    patch({ angles: marks.angles.map((a) => (a.id === id ? { ...a, ...change } : a)) }, group);
  const targets = [
    ...(closed ? points.map((_, i) => ({ target: `side:${i}`, label: `Lado ${sideName(i, points.length)}`, example: vertexName(i).toLowerCase() }))
      : [{ target: 'side:0', label: 'Lado AB', example: 'a' }]),
    ...points.map((_, i) => ({ target: `vertex:${i}`, label: `Vértice ${vertexName(i)}`, example: vertexName(i) })),
  ];
  return (
    <>
      {closed && (
        <Section title="Ángulos 2D">
          <button className={`${btn} w-full`} disabled={marks.angles.length >= SOLID_LIMITS.angles}
            onClick={() => patch({ angles: [...marks.angles, newShapeAngle(marks, marks.angles.length % points.length)] })}>
            <Plus size={14} /> Añadir ángulo 2D
          </button>
          {marks.angles.map((angle, index) => {
            const name = `Ángulo ${index + 1}`;
            const g = angleGeometry(points, angle);
            const right = angle.rightAngle ?? (!!g && Math.abs(g.degrees - 90) <= 0.5);
            return (
              <div key={angle.id} className="space-y-1 rounded border border-bezel p-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>{name} · {g ? `${Math.round(g.degrees * 10) / 10}°` : 'no definido'}</span>
                  <button className={btn} aria-label={`Quitar ${name}`} onClick={() => patch({ angles: marks.angles.filter((a) => a.id !== angle.id) })}>
                    <Trash2 size={12} />
                  </button>
                </div>
                <Field label="Vértice">
                  <select className={`${input} w-36`} aria-label={`Vértice de ${name}`} value={angle.vertex}
                    onChange={(event) => edit(angle.id, { vertex: Number(event.target.value) })}>
                    {points.map((_, i) => <option key={i} value={i}>{vertexName(i)}</option>)}
                  </select>
                </Field>
                <Field label="Tipo">
                  <select className={`${input} w-36`} aria-label={`Tipo de ${name}`} value={angle.mode}
                    onChange={(event) => edit(angle.id, { mode: event.target.value === 'exterior' ? 'exterior' : 'interior' })}>
                    <option value="interior">Interior</option>
                    <option value="exterior">Exterior</option>
                  </select>
                </Field>
                {angle.mode === 'exterior' && (
                  <>
                    <Toggle label={`Invertir lado prolongado (ahora ${vertexName((angle.vertex + (angle.flip ? 1 : points.length - 1)) % points.length)}${vertexName(angle.vertex)})`}
                      checked={angle.flip} onChange={(flip) => edit(angle.id, { flip })} />
                    <Toggle label="Prolongación punteada" checked={angle.dashed} onChange={(dashed) => edit(angle.id, { dashed })} />
                    <Field label="Longitud">
                      <NumberInput className={`${input} w-20`} ariaLabel={`Longitud de la prolongación de ${name}`} value={angle.extension}
                        min={SHAPE_EXTENSION_LIMITS.min} max={SHAPE_EXTENSION_LIMITS.max} step={10} onChange={(extension) => edit(angle.id, { extension })} />
                    </Field>
                    {g?.concave && <p className="text-[10px] text-amber-300">Vértice cóncavo: se muestra |180° − interior|.</p>}
                  </>
                )}
                <Toggle label="Ángulo recto (90°)" checked={right} onChange={(rightAngle) => edit(angle.id, { rightAngle })} />
                {right && g && Math.abs(g.degrees - 90) > 0.5 && <p className="text-[10px] text-amber-300">El ángulo real no mide 90°.</p>}
                <Field label="Radio">
                  <NumberInput className={`${input} w-20`} ariaLabel={`Radio de ${name}`} value={angle.radius}
                    min={SOLID_LIMITS.angleRadius.min} max={SOLID_LIMITS.angleRadius.max} step={5} onChange={(radius) => edit(angle.id, { radius })} />
                </Field>
                <Field label="Color y grosor">
                  <div className="flex items-center gap-1">
                    <FrameColor value={angle.color} label={`Color de ${name}`} onValue={(color, group) => edit(angle.id, { color }, group)} />
                    <NumberInput className={`${input} w-14`} ariaLabel={`Grosor de ${name}`} value={angle.width}
                      min={SOLID_LIMITS.angleWidth.min} max={SOLID_LIMITS.angleWidth.max} step={0.5} onChange={(width) => edit(angle.id, { width })} />
                  </div>
                </Field>
                <Mini label="Etiqueta LaTeX">
                  <CommitInput label={`Etiqueta de ${name}`} placeholder="\alpha" value={angle.label} onCommit={(label) => edit(angle.id, { label: label.slice(0, SOLID_LIMITS.tex) })} />
                </Mini>
                <Toggle label="Mostrar valor en grados" checked={angle.showValue} onChange={(showValue) => edit(angle.id, { showValue })} />
                <Field label="Separación">
                  <NumberInput className={`${input} w-20`} ariaLabel={`Separación de la etiqueta de ${name} (px)`} value={angle.offset}
                    min={SOLID_LIMITS.labelOffset.min} max={SOLID_LIMITS.labelOffset.max} step={2} onChange={(offset) => edit(angle.id, { offset })} />
                </Field>
                <SolidPartControls objectId={object.id} subElementId={`angle2d:${angle.id}`} name={name} />
              </div>
            );
          })}
        </Section>
      )}
      <Section title="Etiquetas de lados / vértices">
        {targets.map(({ target, label, example }) => {
          const found = marks.labels.find((l) => l.target === target);
          return (
            <div key={`${object.id}-${target}`} className="space-y-0.5">
              <span className="block text-[10px] text-slate-400">{label}</span>
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <LiveTexInput label={`LaTeX de ${label}`} placeholder={`Ej: ${example}`} value={found?.tex ?? ''} onFocus={() => {}}
                    onValue={(tex, group) => patch({ labels: withShapeLabel(marks.labels, target, { tex }) }, group)} />
                </div>
                {found && (
                  <div className="w-14 shrink-0" title="Separación (px)">
                    <NumberInput className={compact} ariaLabel={`Separación de ${label} (px)`} value={found.offset}
                      min={SOLID_LIMITS.labelOffset.min} max={SOLID_LIMITS.labelOffset.max} step={2}
                      onChange={(offset) => patch({ labels: withShapeLabel(marks.labels, target, { offset }) })} />
                  </div>
                )}
              </div>
              {found && <SolidPartControls objectId={object.id} subElementId={`label2d:${target}`} name={label} />}
            </div>
          );
        })}
        <Field label="Letra y color">
          <div className="flex items-center gap-1">
            <FrameColor value={marks.labelColor} label="Color de las etiquetas" onValue={(labelColor, group) => patch({ labelColor }, group)} />
            <NumberInput className={`${input} w-14`} ariaLabel="Tamaño de letra de las etiquetas" value={marks.labelSize}
              min={SOLID_LIMITS.labelSize.min} max={SOLID_LIMITS.labelSize.max} step={2} onChange={(labelSize) => patch({ labelSize })} />
          </div>
        </Field>
      </Section>
    </>
  );
}

/** Caras o regiones de un sólido: selección, color propio y animaciones en el Timeline. */
function SolidFacesSection({ objectId, solid, patch }: { objectId: string; solid: SolidGeometry; patch: SolidPatch }) {
  const picked = useStore((s) => (s.ui.solidFace?.objectId === objectId ? s.ui.solidFace.faceId : null));
  const hovered = useStore((s) => (s.ui.solidFaceHover?.objectId === objectId ? s.ui.solidFaceHover.faceId : null));
  const clips = useStore((s) => s.project.clips);
  const [target, setTarget] = useState('#ff6b6b');
  const group = useRef<symbol | undefined>(undefined);
  const faces = solidFaces(solid);
  if (!faces.length) return null;
  const now = () => Math.round(store.getState().ui.time * 100) / 100;
  const hover = (faceId: string | null) => store.setUi({ solidFaceHover: faceId ? { objectId, faceId } : null });
  const swatch = 'h-6 w-8 shrink-0 cursor-pointer rounded border border-bezel bg-transparent';
  const button = `${btn} flex-1 justify-center text-[10px]`;
  return (
    <Section title="Caras / Regiones del sólido" defaultOpen>
      {faces.map(({ id, name }) => {
        const own = solid.faceColors[id];
        const active = picked === id;
        const subElementId = `solid-face:${id}`;
        const fades = clips.some((c) => c.targetId === objectId && c.type === 'appear' && c.parameters.subElementId === subElementId);
        return (
          <div key={id} onMouseEnter={() => hover(id)} onMouseLeave={() => hover(null)}
            className={`space-y-1 rounded border p-1.5 ${active ? 'border-accent bg-accent-soft' : hovered === id ? 'border-accent' : 'border-bezel'}`}>
            <button className="flex w-full items-center gap-2 text-left text-[11px] text-slate-300" aria-pressed={active}
              onClick={() => store.setUi({ solidFace: active ? null : { objectId, faceId: id } })}>
              <span className="h-3 w-3 rounded-sm border border-bezel" style={{ background: own ?? solid.fill }} />
              {name}
            </button>
            {active && (
              <>
                <div className="flex items-center justify-between gap-1 text-[11px] text-slate-300">
                  <span>Relleno</span>
                  <input type="color" className={swatch} aria-label={`Color de ${name}`} value={own ?? (/^#[\da-f]{6}$/i.test(solid.fill) ? solid.fill : '#58c4dd')}
                    onPointerDown={() => { group.current = Symbol('solid-face'); }} onFocus={() => { group.current = Symbol('solid-face'); }}
                    onChange={(e) => patch({ faceColors: { ...solid.faceColors, [id]: e.target.value } }, group.current)} />
                  <button className={btn} disabled={!own} title="Volver al color base del sólido"
                    onClick={() => patch({ faceColors: Object.fromEntries(Object.entries(solid.faceColors).filter(([key]) => key !== id)) })}>Restablecer</button>
                </div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-slate-300">
                  <span>Color destino</span>
                  <input type="color" className={swatch} aria-label={`Color destino de ${name}`} value={target} onChange={(e) => setTarget(e.target.value)} />
                </div>
                <div className="flex gap-1" role="group" aria-label={`Animar ${name} en el Timeline`}>
                  <button className={button} title="Destello de color y brillo en el cabezal"
                    onClick={() => actions.addClip({ targetId: objectId, type: 'indicate', start: now(), duration: 1, parameters: { subElementId, scale: 1 } })}>Indicate</button>
                  <button className={button} title="Transición suave al color destino"
                    onClick={() => actions.addClip({ targetId: objectId, type: 'colorChange', start: now(), duration: 1,
                      parameters: { subElementId, fillEnabled: true, targetFillColor: target, strokeEnabled: false } })}>Cambiar Color</button>
                  <button className={`${button} ${fades ? 'border-accent bg-accent-soft' : ''}`} aria-pressed={fades} title="Oculta hasta que empiece el clip"
                    onClick={() => actions.toggleSolidPartEntrance(objectId, subElementId, 'appear', now(), 0.8)}>FadeIn</button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </Section>
  );
}

/** Campo LaTeX que aplica cada pulsación; una sesión de escritura es una sola entrada de historial. */
function LiveTexInput({ value, label, placeholder, onFocus, onValue }: {
  value: string; label: string; placeholder: string; onFocus: () => void; onValue: (tex: string, group?: symbol) => void;
}) {
  // El borrador conserva lo escrito aunque el sólido no lo guarde (p. ej. solo espacios).
  const [draft, setDraft] = useState<string | null>(null);
  const group = useRef<symbol | undefined>(undefined);
  return (
    <input className={compact} aria-label={label} placeholder={placeholder} value={draft ?? value} spellCheck={false} maxLength={SOLID_LIMITS.tex}
      onFocus={() => { group.current = Symbol('solid-tex'); onFocus(); }}
      onChange={(event) => { setDraft(event.target.value); onValue(event.target.value, group.current); }}
      onBlur={() => setDraft(null)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  );
}

/** Etiquetas LaTeX de dimensiones principales, otras aristas y vértices. Vaciar el campo quita la etiqueta. */
function SolidLabelsSection({ objectId, solid, patch }: { objectId: string; solid: SolidGeometry; patch: SolidPatch }) {
  // Filas añadidas a mano o en edición: siguen visibles aunque se vacíe su texto.
  const [kept, setKept] = useState<string[]>([]);
  const keep = (target: string) => setKept((current) => (!target || current.includes(target) ? current : [...current, target]));
  const points = solidPointRefs(solid);
  const nameOf = (ref: string) => points.find((p) => p.ref === ref)?.label ?? ref;
  const letter = (i: number) => nameOf(`v${i}`).replace('Vértice ', '');
  const apex = solid.type === 'cone' ? 'apex' : solid.type === 'pyramid' ? `v${solid.sides}` : null;
  const main = [
    ...solidDimensions(solid).map((d) => ({ target: `dim:${d.key}`, label: d.label, example: d.key === 'diag' ? '\\sqrt{2}' : d.key === 'ap' ? 'a_p' : d.key })),
    ...(apex ? [{ target: `point:${apex}`, label: 'Ápice', example: 'V' }] : []),
  ];
  const others = [
    ...solidEdgePairs(solid).map(([i, j]) => ({ target: `edge:${i}-${j}`, label: `Arista ${letter(i)}${letter(j)}`, example: 'x^2' })),
    ...points.filter((p) => !p.ref.startsWith('m') && p.ref !== apex).map((p) => ({ target: `point:${p.ref}`, label: p.label, example: 'P' })),
  ];
  const used = others.filter((o) => kept.includes(o.target) || solid.labels.some((l) => l.target === o.target));
  return (
    <Section title="Etiquetas de aristas y vértices">
      {[...main, ...used].map(({ target, label, example }) => {
        const found = solid.labels.find((l) => l.target === target);
        return (
          <div key={target} className="space-y-0.5">
            <span className="block text-[10px] text-slate-400">{label}</span>
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <LiveTexInput label={`LaTeX de ${label}`} placeholder={`Ej: ${example}`} value={found?.tex ?? ''} onFocus={() => keep(target)}
                  onValue={(tex, group) => patch({ labels: withSolidLabel(solid.labels, target, { tex }) }, group)} />
              </div>
              {/* El ancho va en el contenedor: la clase del campo ya trae `w-full`. */}
              {found && (
                <div className="w-14 shrink-0" title="Separación (px)">
                  <NumberInput className={compact} ariaLabel={`Separación de ${label} (px)`} value={found.offset}
                    min={SOLID_LIMITS.labelOffset.min} max={SOLID_LIMITS.labelOffset.max} step={2}
                    onChange={(offset) => patch({ labels: withSolidLabel(solid.labels, target, { offset }) })} />
                </div>
              )}
            </div>
            {found && <SolidPartControls objectId={objectId} subElementId={`solid-label:${target}`} name={label} />}
          </div>
        );
      })}
      <select className={input} value="" aria-label="Añadir etiqueta a otra arista o vértice" onChange={(event) => keep(event.target.value)}>
        <option value="">+ Otra arista o vértice…</option>
        {others.map((o) => <option key={o.target} value={o.target}>{o.label}</option>)}
      </select>
      <Field label="Tamaño de letra">
        <NumberInput className={`${input} w-20`} ariaLabel="Tamaño de letra de las etiquetas" value={solid.labelSize}
          min={SOLID_LIMITS.labelSize.min} max={SOLID_LIMITS.labelSize.max} step={2} onChange={(labelSize) => patch({ labelSize })} />
      </Field>
    </Section>
  );
}

/** Ángulos espaciales del sólido: preset o puntos `A–V–B`, apariencia y etiqueta. */
function SolidAnglesSection({ objectId, solid, patch }: { objectId: string; solid: SolidGeometry; patch: SolidPatch }) {
  const points = solidPointRefs(solid);
  const presets = solidAnglePresets(solid);
  const edit = (id: string, change: Partial<SolidAngle3D>, group?: symbol) =>
    patch({ angles: solid.angles.map((a) => (a.id === id ? { ...a, ...change } : a)) }, group);
  const measure = (angle: SolidAngle3D) => {
    const at = (ref: string) => points.find((p) => p.ref === ref)!.at;
    return angle3d(at(angle.vertex), at(angle.a), at(angle.b), angle.radius);
  };
  return (
    <Section title="Ángulos 3D">
      <button className={`${btn} w-full`} disabled={solid.angles.length >= SOLID_LIMITS.angles}
        onClick={() => patch({ angles: [...solid.angles, newSolidAngle(solid)] })}>
        <Plus size={14} /> Añadir ángulo 3D
      </button>
      {solid.angles.map((angle, index) => {
        const name = `Ángulo ${index + 1}`;
        const g = measure(angle);
        const right = angle.rightAngle ?? (!!g && Math.abs(g.degrees - 90) <= 0.5);
        const preset = presets.find((p) => p.vertex === angle.vertex && p.a === angle.a && p.b === angle.b);
        return (
          <div key={angle.id} className="space-y-1 rounded border border-bezel p-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span>{name} · {g ? `${Math.round(g.degrees * 10) / 10}°` : 'no definido'}</span>
              <button className={btn} aria-label={`Quitar ${name}`} onClick={() => patch({ angles: solid.angles.filter((a) => a.id !== angle.id) })}>
                <Trash2 size={12} />
              </button>
            </div>
            <select className={input} aria-label={`Preset de ${name}`} value={preset?.id ?? ''} onChange={(event) => {
              const next = presets.find((p) => p.id === event.target.value);
              if (next) edit(angle.id, { vertex: next.vertex, a: next.a, b: next.b });
            }}>
              <option value="">Personalizado</option>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            {([['vertex', 'Vértice'], ['a', 'Lado A'], ['b', 'Lado B']] as const).map(([key, label]) => (
              <Field key={key} label={label}>
                <select className={`${input} w-36`} aria-label={`${label} de ${name}`} value={angle[key]}
                  onChange={(event) => edit(angle.id, { [key]: event.target.value })}>
                  {points.map((p) => (
                    // El vértice y los extremos de los lados no pueden coincidir.
                    <option key={p.ref} value={p.ref} disabled={key === 'vertex' ? p.ref === angle.a || p.ref === angle.b : p.ref === angle.vertex}>{p.label}</option>
                  ))}
                </select>
              </Field>
            ))}
            <Field label="Radio">
              <NumberInput className={`${input} w-20`} ariaLabel={`Radio de ${name}`} value={angle.radius}
                min={SOLID_LIMITS.angleRadius.min} max={SOLID_LIMITS.angleRadius.max} step={5} onChange={(radius) => edit(angle.id, { radius })} />
            </Field>
            <Field label="Color y grosor">
              <div className="flex items-center gap-1">
                <FrameColor value={angle.color} label={`Color de ${name}`} onValue={(color, group) => edit(angle.id, { color }, group)} />
                <NumberInput className={`${input} w-14`} ariaLabel={`Grosor de ${name}`} value={angle.width}
                  min={SOLID_LIMITS.angleWidth.min} max={SOLID_LIMITS.angleWidth.max} step={0.5} onChange={(width) => edit(angle.id, { width })} />
              </div>
            </Field>
            <Toggle label="Ángulo recto (90°)" checked={right} onChange={(rightAngle) => edit(angle.id, { rightAngle })} />
            {right && g && Math.abs(g.degrees - 90) > 0.5 && (
              <p className="text-[10px] text-amber-300">El ángulo real no mide 90°.</p>
            )}
            <Mini label="Etiqueta LaTeX">
              <CommitInput label={`Etiqueta de ${name}`} placeholder="\theta" value={angle.label} onCommit={(label) => edit(angle.id, { label })} />
            </Mini>
            <Toggle label="Mostrar valor en grados" checked={angle.showValue} onChange={(showValue) => edit(angle.id, { showValue })} />
            <Field label="Separación">
              <NumberInput className={`${input} w-20`} ariaLabel={`Separación de la etiqueta de ${name} (px)`} value={angle.offset}
                min={SOLID_LIMITS.labelOffset.min} max={SOLID_LIMITS.labelOffset.max} step={2} onChange={(offset) => edit(angle.id, { offset })} />
            </Field>
            <SolidPartControls objectId={objectId} subElementId={`solid-angle:${angle.id}`} name={name} />
          </div>
        );
      })}
    </Section>
  );
}

/** Edición de un clip «Rotar 3D» seleccionado en la línea de tiempo. */
function SolidRotationClipInspector() {
  const clip = useStore((s) => {
    const found = s.ui.selectedClip ? s.project.clips.find((c) => c.id === s.ui.selectedClip) : undefined;
    return found && found.type === 'rotate3d' ? found : null;
  });
  if (!clip) return null;
  const spec = rotate3dSpecOf(clip.parameters);
  return (
    <Section title="Rotar 3D (clip)" defaultOpen>
      {([['rotX', 'Δ Inclinación (°)', spec.x], ['rotY', 'Δ Giro (°)', spec.y], ['rotZ', 'Δ Ladeo (°)', spec.z]] as const).map(([key, label, value]) => (
        <Field key={key} label={label}>
          <NumberInput className={`${input} w-20`} value={value} min={SOLID_LIMITS.spin.min} max={SOLID_LIMITS.spin.max} step={15} ariaLabel={label}
            onChange={(next) => actions.updateClip(clip.id, { parameters: { ...clip.parameters, [key]: next } })} />
        </Field>
      ))}
    </Section>
  );
}

function Animations() {
  const selection = useStore((s) => s.ui.selection);
  const time = useStore((s) => s.ui.time);
  useStore((s) => s.ui.treeVersion);
  const [duration, setDuration] = useState(1.5);
  const [sound, setSound] = useState<SoundId | ''>('');
  const [dir, setDir] = useState('none');
  const [dist, setDist] = useState(150);
  const [rotMode, setRotMode] = useState<'angle' | 'spin'>('angle');
  const [angle, setAngle] = useState(360);
  const [speed, setSpeed] = useState(90);
  const [factor, setFactor] = useState(1.3);
  // Indicate: color de relleno (`color`), relleno activable (`useFill`) y contorno propio (`strokeColor`, `strokeWidth`).
  const [indicateParams, setIndicateParams] = useState<ClipParams>({ color: '#ffff00' });
  const [colorParams, setColorParams] = useState<ClipParams>(() => defaultClipParams('colorChange'));

  const isSolid = useStore((s) => s.project.objects.some((o) => o.id === selection && !!o.solid));
  const isInk = useStore((s) => s.project.objects.some((o) => o.id === selection && !!o.ink));
  const [spin, setSpin] = useState({ rotX: 0, rotY: 360, rotZ: 0 });

  const info = selection ? engine.runtime?.getNodeInfo(selection) ?? null : null;
  const enabled = !!selection && !!info;
  const start = Math.round(time * 100) / 100;
  const reason = enabled ? undefined : 'Selecciona un objeto primero';

  const add = (type: ClipType, parameters: ClipParams = {}) => {
    if (!selection) return;
    actions.addClip({ targetId: selection, type, start, duration, parameters, sound: sound || null });
  };
  const button = `${btn} w-full justify-start`;

  return (
    <>
      <div className="space-y-1.5 border-b border-bezel px-2 py-1.5">
      <p className="text-[11px] leading-snug text-slate-500">
        Para cualquier objeto (figura, trazado, texto, plano o ecuación completa). Cada botón crea un clip en el cabezal ({start.toFixed(2)} s).
      </p>
      <Field label="Duración (s)">
        <NumberInput className={`${input} w-20`} value={duration} min={0.1} step={0.1} onChange={setDuration} />
      </Field>
      <Field label="Sonido">
        <select className={`${input} w-36`} value={sound} onChange={(e) => setSound(e.target.value as SoundId | '')}>
          <option value="">Sin sonido</option>
          {SOUND_IDS.map((id) => (
            <option key={id} value={id}>{SOUND_LABEL[id]}</option>
          ))}
        </select>
      </Field>
      </div>

      <Section title="Movimiento" defaultOpen>
        <button className={button} disabled={!enabled}
          title={reason ?? 'Traslada el objeto hasta (Destino X, Destino Y); edítalos en la línea de tiempo o arrastrando con el cabezal pasado el inicio'}
          onClick={() => selection && actions.addMoveClip(selection.split('.')[0], { start, duration, sound: sound || null })}>
          <MoveRight size={14} /> + Mover / Trasladar
        </button>
      </Section>

      <Section title="Entrada">
        <button className={button} disabled={!enabled || isInk} title={reason ?? 'Create / Write: dibuja el contorno (o escribe el texto) y rellena al final'} onClick={() => add('draw')}>
          <PenTool size={14} /> Create / Write
        </button>
        <button className={button} disabled={!enabled} title={reason ?? 'FadeIn: aparece con fundido; elige una dirección para que además se deslice'}
          onClick={() => add('appear', { direction: dir, distance: dist })}>
          <Sparkles size={14} /> {dir === 'none' ? 'FadeIn' : 'FadeIn + deslizar'}
        </button>
        <div className="flex gap-1.5">
          <select className={input} value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Dirección de entrada">
            {DIRS.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
          <NumberInput className={`${input} w-16`} value={dist} min={0} step={10} onChange={setDist} ariaLabel="Distancia (px)" disabled={dir === 'none'} />
        </div>
        <button className={button} disabled={!enabled} title={reason ?? 'Brotar (GrowFromCenter): crece desde su centro (0 → 1.2 → 1) con fundido'}
          onClick={() => add('appear', { mode: 'pop' })}>
          <Maximize size={14} /> Brotar (Pop)
        </button>
      </Section>

      <Section title="Énfasis y Color">
        <div className="flex items-center gap-1.5">
          <button className={`${btn} flex-1 justify-start`} disabled={!enabled} title={reason ?? 'Indicate: pulso de escala, relleno y/o contorno que vuelve al estado original'}
            onClick={() => add('indicate', { ...indicateParams, scale: factor })}>
            <Sparkles size={14} /> Indicate
          </button>
          <NumberInput className={`${input} w-14`} value={factor} min={0.1} max={10} step={0.1} onChange={setFactor} ariaLabel="Escala de Indicate" />
        </div>
        <IndicateFields compact value={indicateParams} onChange={(patch) => setIndicateParams((current) => patchParams(current, patch))} />
        <button className={button} disabled={!enabled || isInk}
          title={reason ?? (colorParams.revertOnEnd === true ? 'Cambia el color y regresa al original al terminar' : 'Cambia el color de forma permanente (se mantiene tras el clip)')}
          onClick={() => add('colorChange', colorParams)}>
          <Palette size={14} /> Cambiar Color
        </button>
        <ColorChangeFields compact value={colorParams} onChange={(patch) => setColorParams((current) => patchParams(current, patch))} />
        <div className={GROUP_HEADING}>Otros efectos</div>
        <div className="grid grid-cols-2 gap-1.5">
          <button className={`${btn} justify-start`} disabled={!enabled} title={reason} onClick={() => add('radar')}>
            <Radio size={14} /> Radar
          </button>
          <button className={`${btn} justify-start`} disabled={!enabled} title={reason} onClick={() => add('glow')}>
            <Sparkles size={14} /> Brillar
          </button>
        </div>
        <button className={button} disabled={!enabled} title={reason}
          onClick={() => add('rotate', rotMode === 'angle' ? { mode: 'angle', angle } : { mode: 'spin', speed })}>
          <RotateCw size={14} /> Rotar
        </button>
        <div className="flex gap-1.5">
          <select className={input} value={rotMode} onChange={(e) => setRotMode(e.target.value as 'angle' | 'spin')} aria-label="Modo de giro">
            <option value="angle">Ángulo exacto (°)</option>
            <option value="spin">Giro sostenido (°/s)</option>
          </select>
          <NumberInput
            className={`${input} w-16`}
            value={rotMode === 'angle' ? angle : speed}
            step={rotMode === 'angle' ? 15 : 10}
            onChange={rotMode === 'angle' ? setAngle : setSpeed}
            ariaLabel={rotMode === 'angle' ? 'Ángulo' : 'Velocidad'}
          />
        </div>
      </Section>

      {isSolid && (
        <Section title="Rotación 3D" defaultOpen>
          <button className={button} title="Gira el sólido en 3D; los ángulos se conservan al terminar" onClick={() => add('rotate3d', spin)}>
            <RotateCw size={14} /> Rotar 3D
          </button>
          {([['rotX', 'Δ Inclinación (°)'], ['rotY', 'Δ Giro (°)'], ['rotZ', 'Δ Ladeo (°)']] as const).map(([key, label]) => (
            <Field key={key} label={label}>
              <NumberInput className={`${input} w-20`} value={spin[key]} step={15} ariaLabel={label}
                onChange={(value) => setSpin((current) => ({ ...current, [key]: value }))} />
            </Field>
          ))}
        </Section>
      )}

      <Section title="Salida">
        <button className={button} disabled={!enabled} title={reason ?? 'FadeOut: la opacidad baja de 1 a 0 y el objeto queda oculto hasta una nueva entrada'}
          onClick={() => add('disappear', { mode: 'fade' })}>
          <EyeOff size={14} /> Desvanecer (FadeOut)
        </button>
        <button className={button} disabled={!enabled} title={reason ?? 'ShrinkToCenter: se contrae hacia su centro mientras se desvanece'}
          onClick={() => add('disappear', { mode: 'shrink' })}>
          <Minimize2 size={14} /> Contraer (ShrinkToCenter)
        </button>
      </Section>
    </>
  );
}

// ------------------------------------------------------------------ personaje Ink

/** Ink seleccionado (objeto completo), o `null`. */
const useInk = () => useStore((s) => s.project.objects.find((o) => o.id === s.ui.selection && !!o.ink) ?? null);

/** Clips de gesto en el cabezal: aparecen en la sub-pista `↳ Gesto` y su duración se ajusta allí o aquí. */
function InkGestures() {
  const object = useInk();
  const time = useStore((s) => s.ui.time);
  const clips = useStore((s) => s.project.clips);
  const [duration, setDuration] = useState(1.5);
  if (!object) return null;
  const mine = clips.filter((c) => c.type === 'inkGesture' && c.targetId === object.id).sort((a, b) => a.start - b.start);
  const add = (gesture: InkGesture) => actions.addInkGesture(object.id, gesture, Math.round(time * 100) / 100, duration);
  return (
    <Section title="Clips de Gesto en Timeline" defaultOpen>
      <Field label="Duración (s)">
        <NumberInput className={`${input} w-20`} value={duration} min={0.1} step={0.1} onChange={setDuration} ariaLabel="Duración del gesto" />
      </Field>
      <div className="grid grid-cols-2 gap-1">
        {INK_EMOTIONS.map((e) => (
          <button key={e.id} type="button" className={`${btn} justify-start text-[11px]`} onClick={() => add(e.id)}>+ {e.label}</button>
        ))}
      </div>
      {mine.map((clip) => (
        <div key={clip.id} className="flex items-center gap-1 text-[11px] text-slate-400">
          <button type="button" className="min-w-0 flex-1 truncate text-left hover:text-slate-200" onClick={() => store.setUi({ selectedClip: clip.id })}>
            ↳ {inkGestureLabel(clip.parameters.gesture as InkGesture)} · {clip.start.toFixed(2)} s
          </button>
          <NumberInput className={`${input} w-14`} value={clip.duration} min={0.05} step={0.1} ariaLabel={`Duración de ${clip.id}`}
            onChange={(v) => actions.updateClip(clip.id, { duration: v })} />
          <button type="button" className={btn} onClick={() => actions.removeClip(clip.id)} aria-label={`Eliminar ${clip.id}`}><Trash2 size={12} /></button>
        </div>
      ))}
    </Section>
  );
}

function InkInspector() {
  const object = useInk();
  const objects = useStore((s) => s.project.objects);
  const time = useStore((s) => s.ui.time);
  // Un arrastre de color o deslizador = una sola entrada de historial (Ctrl+Z).
  const drag = useRef<symbol>(Symbol('ink'));
  if (!object) return null;
  const ink = normalizeInk(object.ink);
  const set = (patch: Partial<InkConfig>) => actions.editInk(object, patch);
  const live = (patch: Partial<InkConfig>) => actions.editInk(object, patch, drag.current);
  const startDrag = () => { drag.current = Symbol('ink'); };
  const others = objects.filter((o) => o.id !== object.id);
  const peek = (patch: Partial<InkConfig['peek']>) => set({ peek: { ...ink.peek, ...patch } });
  const color = (key: 'fillColorStart' | 'fillColorEnd' | 'strokeColor', label: string) => (
    <Field label={label}>
      <input type="color" className="h-6 w-10 cursor-pointer rounded border border-bezel bg-transparent" aria-label={label}
        value={ink[key]} onPointerDown={startDrag} onFocus={startDrag} onChange={(e) => live({ [key]: e.target.value })} />
    </Field>
  );
  const slider = (label: string, value: number, min: number, max: number, step: number, patch: (v: number) => Partial<InkConfig>) => (
    <Field label={label}>
      <input type="range" className="min-w-0 flex-1 accent-sky-400" aria-label={label} min={min} max={max} step={step} value={value}
        onPointerDown={startDrag} onKeyDown={startDrag} onChange={(e) => live(patch(Number(e.target.value)))} />
      <span className="w-8 text-right font-mono text-[10px] text-slate-500">{Math.round(value * 100) / 100}</span>
    </Field>
  );

  return (
    <>
      <Section title="Expresión y Mirada" defaultOpen>
        <Field label="Estado">
          <select className={`${input} w-36`} value={ink.emotion} aria-label="Estado emocional" onChange={(e) => set({ emotion: e.target.value as InkConfig['emotion'] })}>
            {INK_EMOTIONS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select>
        </Field>
        <Field label="Mirada">
          <select className={`${input} w-36`} value={ink.lookMode} aria-label="Modo de mirada" onChange={(e) => set({ lookMode: e.target.value as InkConfig['lookMode'] })}>
            <option value="point">Hacia un punto</option>
            <option value="angle">Hacia un ángulo</option>
          </select>
        </Field>
        {ink.lookMode === 'point' ? (['lookX', 'lookY'] as const).map((key) => (
          <Field key={key} label={key === 'lookX' ? 'Mirar X' : 'Mirar Y'}>
            <NumberInput className={`${input} w-20`} value={ink[key]} step={20} ariaLabel={key === 'lookX' ? 'Mirar X' : 'Mirar Y'} onChange={(v) => set({ [key]: v })} />
          </Field>
        )) : slider('Ángulo (°)', ink.lookAngle, 0, 360, 5, (lookAngle) => ({ lookAngle }))}
        {slider('Estirar', ink.stretch, INK_LIMITS.stretch.min, INK_LIMITS.stretch.max, 0.05, (stretch) => ({ stretch }))}
        {slider('Inercia', ink.inertia, INK_LIMITS.inertia.min, INK_LIMITS.inertia.max, 0.1, (inertia) => ({ inertia }))}
        <Field label="Voltear (flipX)">
          <Switch label="Voltear (flipX)" checked={ink.flipX} onChange={(flipX) => set({ flipX })} />
        </Field>
      </Section>

      <Section title="Color y Degradado" defaultOpen>
        <div className="grid grid-cols-2 gap-1">
          {INK_PRESETS.map(({ id, label, fillColorStart, fillColorEnd, strokeColor }) => (
            <button key={id} type="button" className={`${btn} justify-start gap-1 text-[11px]`} onClick={() => set({ fillColorStart, fillColorEnd, strokeColor })}>
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg, ${fillColorStart}, ${fillColorEnd})` }} />
              {label}
            </button>
          ))}
        </div>
        <Field label="Relleno">
          <select className={`${input} w-36`} aria-label="Modo de relleno" value={ink.fillMode === 'solid' ? 'solid' : ink.gradientType}
            onChange={(e) => set(e.target.value === 'solid' ? { fillMode: 'solid' } : { fillMode: 'gradient', gradientType: e.target.value as InkConfig['gradientType'] })}>
            <option value="radial">Degradado radial</option>
            <option value="linear">Degradado lineal</option>
            <option value="solid">Sólido</option>
          </select>
        </Field>
        {color('fillColorStart', ink.fillMode === 'solid' ? 'Color' : 'Color inicial')}
        {ink.fillMode === 'gradient' && color('fillColorEnd', 'Color final')}
        {ink.fillMode === 'gradient' && ink.gradientType === 'linear' && slider('Ángulo (°)', ink.gradientAngle, 0, 360, 5, (gradientAngle) => ({ gradientAngle }))}
        {color('strokeColor', 'Contorno')}
        {slider('Grosor', ink.strokeWidth, INK_LIMITS.strokeWidth.min, INK_LIMITS.strokeWidth.max, 0.5, (strokeWidth) => ({ strokeWidth }))}
      </Section>

      <Section title="Asomarse (Peek)">
        <button type="button" className={`${btn} w-full justify-center`}
          onClick={() => actions.addInkGesture(object.id, 'peek', Math.round(time * 100) / 100, 2, {
            peekSide: ink.peek.side === 'none' ? 'left' : ink.peek.side, peekEdge: ink.peek.edge, peekAmount: ink.peek.amount,
            peekObject: ink.peek.objectId ?? '',
          })}>
          Asomarse (Peek)
        </button>
        <Field label="Fijo tras">
          <select className={`${input} w-36`} value={ink.peek.side} aria-label="Peek fijo tras"
            onChange={(e) => peek({ side: e.target.value as InkConfig['peek']['side'], ...(e.target.value === 'object' && !ink.peek.objectId ? { objectId: others[0]?.id } : {}) })}>
            <option value="none">Nada (visible)</option>
            {INK_PEEK_SIDES.map((s) => <option key={s.id} value={s.id} disabled={s.id === 'object' && !others.length}>{s.label}</option>)}
          </select>
        </Field>
        {ink.peek.side === 'object' && (
          <>
            <Field label="Objeto">
              <select className={`${input} w-36`} value={ink.peek.objectId ?? ''} aria-label="Objeto que lo oculta" onChange={(e) => peek({ objectId: e.target.value })}>
                {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
            <Field label="Se asoma">
              <select className={`${input} w-36`} value={ink.peek.edge} aria-label="Lado por el que se asoma" onChange={(e) => peek({ edge: e.target.value as InkConfig['peek']['edge'] })}>
                {INK_PEEK_EDGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </Field>
          </>
        )}
        {slider('Visible', ink.peek.amount, INK_LIMITS.amount.min, INK_LIMITS.amount.max, 0.05, (amount) => ({ peek: { ...ink.peek, amount } }))}
      </Section>

      <InkGestures />
    </>
  );
}

/** Retardo por elemento que propone la casilla «Cascada (LaggedStart)» al activarse. */
const DEFAULT_STAGGER = 0.08;

/**
 * Animaciones del Grupo / Selección: con 2 o más objetos seleccionados (marquesina, Mayús+clic o el chip de un
 * Grupo Guardado) aplica las animaciones estándar de objeto a todos a la vez, en una sola acción reversible.
 */
function GroupAnimations() {
  const multi = useStore((s) => s.ui.multiSelection);
  const time = useStore((s) => s.ui.time);
  const objects = useStore((s) => s.project.objects);
  const groups = useStore((s) => s.project.savedGroups);
  const [duration, setDuration] = useState(1.5);
  const [cascade, setCascade] = useState(false);
  const [stagger, setStagger] = useState(DEFAULT_STAGGER);
  const [dir, setDir] = useState('none');
  const [dist, setDist] = useState(150);
  const [factor, setFactor] = useState(1.3);
  const [indicateParams, setIndicateParams] = useState<ClipParams>({ color: '#ffff00' });
  const [colorParams, setColorParams] = useState<ClipParams>(() => defaultClipParams('colorChange'));

  const ids = multi.filter((id) => objects.some((object) => object.id === id));
  if (ids.length < 2) return null;

  // Si la selección coincide exactamente con un Grupo Guardado, se usa su orden (y su nombre en la cabecera).
  const group = groups?.find((entry) => {
    const members = entry.objectIds.filter((id) => ids.includes(id));
    return members.length === ids.length && entry.objectIds.every((id) => ids.includes(id) || !objects.some((object) => object.id === id));
  });
  const nameOf = (id: string) => objects.find((object) => object.id === id)?.name ?? id;
  const start = Math.round(time * 100) / 100;
  const staggerSec = cascade ? stagger : 0;
  const lastStart = Math.round((start + (ids.length - 1) * staggerSec) * 100) / 100;

  const add = (kind: GroupAnimKind, parameters: ClipParams = {}) => {
    const options = { start, duration, parameters, staggerSec };
    if (group) actions.addClipToGroup(group.id, kind, options);
    else actions.addClipToSelection(ids, kind, options);
  };
  const button = `${btn} w-full justify-start`;

  return (
    <Section title={`Animaciones del Grupo (${ids.length} objetos)`} defaultOpen>
      <p className="text-[11px] leading-snug text-slate-500" title={ids.map(nameOf).join(', ')}>
        {group ? <>Grupo «{group.name}». </> : null}
        Cada botón crea un clip por objeto en el cabezal ({start.toFixed(2)} s); Ctrl+Z los deshace juntos.
      </p>
      <Field label="Duración (s)">
        <NumberInput className={`${input} w-20`} value={duration} min={0.1} step={0.1} onChange={setDuration} />
      </Field>
      <div className="flex items-center gap-1.5">
        <label className="flex flex-1 items-center gap-1.5 text-[11px] text-slate-300"
          title="Activo: cada elemento entra con un retardo respecto al anterior (Manim LaggedStart). Inactivo: todos a la vez.">
          <input type="checkbox" checked={cascade} onChange={(event) => setCascade(event.target.checked)} />
          Cascada (LaggedStart)
        </label>
        <NumberInput className={`${input} w-16`} value={stagger} min={0.01} max={GROUP_STAGGER_MAX} step={0.01} onChange={setStagger}
          ariaLabel="Retardo por elemento (s)" disabled={!cascade} />
      </div>
      <p className="text-[10px] leading-snug text-slate-500">
        {cascade
          ? `Efecto dominó: ${stagger.toFixed(2)} s por elemento (el último empieza en ${lastStart.toFixed(2)} s), en el orden ${group ? 'del grupo' : 'de selección'}.`
          : 'Simultáneo: todos empiezan a la vez.'}
      </p>

      <Section title="Entrada" nested>
        <button className={button} title="Create / Write en cada objeto: dibuja el contorno (o escribe el texto) y rellena al final"
          onClick={() => add('write')}>
          <PenTool size={14} /> Create / Write
        </button>
        <button className={button} title="FadeIn en cada objeto; elige una dirección para que además se deslice"
          onClick={() => add('fadeIn', { direction: dir, distance: dist })}>
          <Sparkles size={14} /> {dir === 'none' ? 'FadeIn' : 'FadeIn + deslizar'}
        </button>
        <div className="flex gap-1.5">
          <select className={input} value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Dirección de entrada del grupo">
            {DIRS.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
          <NumberInput className={`${input} w-16`} value={dist} min={0} step={10} onChange={setDist} ariaLabel="Distancia (px)" disabled={dir === 'none'} />
        </div>
        <button className={button} title="Brotar (GrowFromCenter) en cada objeto: crece desde su centro (0 → 1.2 → 1) con fundido"
          onClick={() => add('pop')}>
          <Maximize size={14} /> Brotar (Pop)
        </button>
      </Section>

      <Section title="Énfasis y Color" nested>
        <div className="flex items-center gap-1.5">
          <button className={`${btn} flex-1 justify-start`} title="Indicate en cada objeto: pulso de escala, relleno y/o contorno que vuelve al estado original"
            onClick={() => add('indicate', { ...indicateParams, scale: factor })}>
            <Sparkles size={14} /> Indicate
          </button>
          <NumberInput className={`${input} w-14`} value={factor} min={0.1} max={10} step={0.1} onChange={setFactor} ariaLabel="Escala de Indicate del grupo" />
        </div>
        <IndicateFields compact value={indicateParams} onChange={(patch) => setIndicateParams((current) => patchParams(current, patch))} />
        <button className={button}
          title={colorParams.revertOnEnd === true ? 'Cambia el color de cada objeto y regresa al original al terminar' : 'Cambia el color de cada objeto de forma permanente'}
          onClick={() => add('colorChange', colorParams)}>
          <Palette size={14} /> Cambiar Color
        </button>
        <ColorChangeFields compact value={colorParams} onChange={(patch) => setColorParams((current) => patchParams(current, patch))} />
      </Section>

      <Section title="Salida" nested>
        <button className={button} title="FadeOut en cada objeto: la opacidad baja de 1 a 0 y queda oculto hasta una nueva entrada"
          onClick={() => add('disappear', { mode: 'fade' })}>
          <EyeOff size={14} /> Desvanecer (FadeOut)
        </button>
        <button className={button} title="ShrinkToCenter en cada objeto: se contrae hacia su centro mientras se desvanece"
          onClick={() => add('disappear', { mode: 'shrink' })}>
          <Minimize2 size={14} /> Contraer (ShrinkToCenter)
        </button>
      </Section>
    </Section>
  );
}

/** Fórmula seleccionada (objeto raíz) o null. */
function useFormula() {
  const selection = useStore((s) => s.ui.selection);
  const objects = useStore((s) => s.project.objects);
  const object = objects.find((o) => o.id === selection?.split('.')[0]);
  return object && object.kind === 'formula' && !object.vector ? object : null;
}

function GlyphPanel() {
  const obj = useFormula();
  const termEdit = useStore((s) => s.ui.termEdit);
  const glyphSel = useStore((s) => s.ui.glyphSel);
  useStore((s) => s.ui.treeVersion);
  const [name, setName] = useState('');
  const group = useRef(Symbol());
  if (!obj) return null;

  const glyphs = engine.runtime?.getGlyphs(obj.id) ?? [];
  const editing = termEdit === obj.id;
  const sel = editing ? glyphSel : [];
  const first = sel.length ? obj.glyphStyles?.[sel[0]] ?? {} : {};
  const pick = (indices: number[]) => {
    if (!editing) actions.enterTermEdit(obj.id);
    actions.selectGlyphs(indices);
  };
  const edit = (patch: Parameters<typeof actions.setGlyphStyle>[2]) => actions.setGlyphStyle(obj.id, sel, patch, group.current);
  const renew = () => {
    group.current = Symbol();
  };

  return (
    <Section title="Glifos y Términos (MathTex)">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">{glyphs.length} glifos · doble clic en el lienzo</span>
        <button className={editing ? btnPrimary : btn} aria-pressed={editing}
          onClick={() => (editing ? actions.exitTermEdit() : actions.enterTermEdit(obj.id))}
          title="Modo Edición de Términos (Esc para salir)">
          {editing ? 'Salir' : 'Editar términos'}
        </button>
      </div>

      <div className="flex flex-wrap gap-0.5" role="group" aria-label="Glifos de la ecuación">
        {glyphs.map((g) => {
          const on = sel.includes(g.index);
          return (
            <button key={g.index} data-glyph-chip={g.index} aria-pressed={on} title={`#${g.index} · ${g.glyphId}`}
              className={`h-5 min-w-5 rounded border px-1 font-mono text-[11px] ${on ? 'border-accent bg-accent-soft text-accent-light' : 'border-bezel bg-ink-700 text-slate-200 hover:bg-ink-600'}`}
              onClick={(e) => pick(e.shiftKey ? (on ? sel.filter((i) => i !== g.index) : [...sel, g.index]) : [g.index])}>
              {g.char || '·'}
            </button>
          );
        })}
      </div>

      <Field label="Glifos">
        <input key={formatGlyphList(sel)} className={`${input} w-28 font-mono`} defaultValue={formatGlyphList(sel)} placeholder="0-1,4"
          aria-label="Índices de glifos"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => pick(parseGlyphList(e.target.value).filter((i) => i < glyphs.length))} />
      </Field>

      {sel.length > 0 && (
        <>
          <Field label="Color">
            <input type="color" className="h-6 w-9 cursor-pointer rounded border border-bezel bg-transparent"
              value={toHex(first.color) ?? '#f8fafc'} aria-label="Color de los glifos"
              onBlur={renew} onChange={(e) => edit({ color: e.target.value })} />
            {first.color !== undefined && (
              <button className="text-[11px] text-accent-light underline" onClick={() => edit({ color: undefined })}>original</button>
            )}
          </Field>
          <Field label="Escala local">
            <NumberInput className={`${input} w-20`} value={first.scale ?? 1} min={SCALE_MIN} max={SCALE_MAX} step={SCALE_STEP}
              onChange={(v) => edit({ scale: v === 1 ? undefined : v })} ariaLabel="Escala local" />
          </Field>
          <Field label="Opacidad (%)">
            <NumberInput className={`${input} w-20`} value={(first.opacity ?? 1) * 100} min={0} max={100} step={5}
              onChange={(v) => edit({ opacity: v >= 100 ? undefined : v / 100 })} ariaLabel="Opacidad de los glifos" />
          </Field>
          <button className={btn} onClick={() => edit({ color: undefined, scale: undefined, opacity: undefined })}>
            Restablecer glifos
          </button>
          <div className="flex gap-1.5">
            <input className={input} value={name} maxLength={60} placeholder="Nombre del término (ej. 4x)"
              aria-label="Nombre del término" onChange={(e) => setName(e.target.value)} />
            <button className={btn} disabled={!name.trim()}
              onClick={() => actions.saveTerm(obj.id, name, sel) && setName('')}>
              Guardar
            </button>
          </div>
        </>
      )}

      {!!obj.terms?.length && (
        <ul className="space-y-0.5" aria-label="Términos con nombre">
          {obj.terms.map((term) => (
            <li key={term.id} className="flex items-center gap-1 text-xs" data-term={term.id}>
              <button className="min-w-0 flex-1 truncate rounded px-1 text-left hover:bg-white/5" onClick={() => pick(term.glyphs)}
                title={`Seleccionar glifos ${formatGlyphList(term.glyphs)}`}>
                <span className="font-medium text-slate-100">{term.name}</span>{' '}
                <span className="font-mono text-[10px] text-slate-500">{formatGlyphList(term.glyphs)}</span>
              </button>
              <button className="p-0.5 text-slate-400 hover:text-rose-300" aria-label={`Eliminar término ${term.name}`}
                onClick={() => actions.removeTerm(obj.id, term.id)}>
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function EquationAnimations() {
  const obj = useFormula();
  const objects = useStore((s) => s.project.objects);
  const time = useStore((s) => s.ui.time);
  const termEdit = useStore((s) => s.ui.termEdit);
  const glyphSel = useStore((s) => s.ui.glyphSel);
  useStore((s) => s.ui.treeVersion);
  const [destGlyphs, setDestGlyphs] = useState<number[]>([]);
  const [copyMode, setCopyMode] = useState(true);
  const [connectors, setConnectors] = useState(false);
  const clips = useStore((s) => s.project.clips);
  const [duration, setDuration] = useState(1);
  const [scope, setScope] = useState('all');
  const [lag, setLag] = useState(0.1);
  const [factor, setFactor] = useState(1.3);
  const [color, setColor] = useState('#ffff00');
  const [glyphColor, setGlyphColor] = useState('#58C4DD');
  // Indicate por glifo: relleno activable y contorno propio (el color de relleno es el `color` compartido).
  const [glyphIndicate, setGlyphIndicate] = useState<ClipParams>({});
  const [glyphRevert, setGlyphRevert] = useState(false);
  const [glyphStroke, setGlyphStroke] = useState(false);
  const [glyphStrokeColor, setGlyphStrokeColor] = useState('#ffff00');
  const [glyphStrokeWidth, setGlyphStrokeWidth] = useState(2);
  const [dest, setDest] = useState('');
  const [destTerm, setDestTerm] = useState('');
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const [moveScale, setMoveScale] = useState(1);
  const [turn, setTurn] = useState(0);
  const [fade, setFade] = useState(100);
  const [keepSource, setKeepSource] = useState(false);
  const [tint, setTint] = useState(false);
  if (!obj) return null;

  const sel = termEdit === obj.id ? glyphSel : [];
  const start = Math.round(time * 100) / 100;
  const target = objects.find((o) => o.id === dest && o.id !== obj.id);
  const targetFormula = target && target.kind === 'formula' && !target.vector ? target : null;
  const term = scope.startsWith('term:') ? obj.terms?.find((entry) => entry.id === scope.slice(5)) : undefined;
  const chosen = scope === 'sel' && sel.length ? sel : term ? term.glyphs : null;
  const scopeParams = (): Record<string, number | string | boolean> => {
    if (scope === 'sel' && sel.length) return { glyphs: formatGlyphList(sel) };
    return term ? { term: term.id, glyphs: formatGlyphList(term.glyphs) } : {};
  };
  const add = (type: ClipType, parameters: Record<string, number | string | boolean> = {}) =>
    actions.addClip({ targetId: obj.id, type, start, duration, parameters, sound: null });
  const targetGlyphs = targetFormula ? engine.runtime?.getGlyphs(targetFormula.id) ?? [] : [];
  const pairsReady = !!targetFormula && sel.length > 0 && sel.length === destGlyphs.length;
  const charOf = (glyphs: { index: number; char: string }[], index: number) => glyphs.find((g) => g.index === index)?.char || '·';
  const sourceGlyphs = engine.runtime?.getGlyphs(obj.id) ?? [];
  const toggleDest = (index: number) =>
    setDestGlyphs((list) => (list.includes(index) ? list.filter((i) => i !== index) : [...list, index]));
  /** Glifo → glifo: sel[i] (origen, en orden) viaja a destGlyphs[i] (destino, en orden de marcado). */
  const glyphTransform = () => {
    if (!targetFormula || !pairsReady) return;
    actions.addClip({
      targetId: obj.id, type: 'transform', start, duration, sound: null,
      parameters: glyphTransformParams({
        sourceObjectId: obj.id, sourceGlyphIds: sel.map((i) => glyphIdOf(obj.id, i)),
        targetObjectId: targetFormula.id, targetGlyphIds: destGlyphs.map((j) => glyphIdOf(targetFormula.id, j)),
        keepSource: copyMode, revealConnectors: connectors,
      }),
    });
  };
  // Glifos de la ecuación destino que ningún clip dirigido ni de entrada (Write/FadeIn) cubre todavía.
  const remaining = (() => {
    if (!targetFormula) return [];
    const set = directedTargets(directedGlyphClips(clips)).get(targetFormula.id);
    if (!set?.size) return [];
    return targetGlyphs.map((g) => g.index).filter((i) => !set.has(i)
      && !clips.some((k) => (k.type === 'draw' || k.type === 'appear') && k.targetId === targetFormula.id
        && entranceScope(targetFormula, k.parameters, set, targetGlyphs.length)?.includes(i)));
  })();
  const selectRemaining = () => {
    if (!targetFormula) return;
    actions.enterTermEdit(targetFormula.id);
    actions.selectGlyphs(remaining);
    setScope('sel');
  };
  /** Brotar (Pop): un clip independiente por selección; encadena tras un Pop previo que cubra el cabezal. */
  const pop = () => {
    const parameters = scope === 'all' && sel.length ? { glyphs: formatGlyphList(sel) } : scopeParams();
    const busy = clips.filter((k) => k.targetId === obj.id && k.type === 'appear' && k.parameters.mode === 'pop'
      && k.start <= start + 1e-6 && k.start + k.duration > start + 1e-6);
    const at = busy.reduce((max, k) => Math.max(max, k.start + k.duration), start);
    actions.addClip({ targetId: obj.id, type: 'appear', start: Math.round(at * 100) / 100, duration, parameters: { ...parameters, mode: 'pop' }, sound: null });
  };
  const transform = (replace: boolean) => add('transform', target
    ? { ...scopeParams(), to: target.id, replace, ...(destTerm ? { toTerm: destTerm } : {}), ...(keepSource ? { keep: true } : {}) }
    : { ...scopeParams(), replace, dx, dy, scale: moveScale, rotation: turn, opacity: fade / 100, ...(tint ? { color } : {}) });

  return (
    <Section title="Animaciones de Glifos y Fórmulas">
      <p className="text-[11px] leading-snug text-slate-500">
        Solo para ecuaciones (MathTex): actúan sobre el alcance elegido (toda la ecuación, la selección de glifos o un término).
        Crean un clip en el cabezal ({start.toFixed(2)} s).
      </p>
      <Field label="Duración (s)">
        <NumberInput className={`${input} w-20`} value={duration} min={0.1} step={0.1} onChange={setDuration} />
      </Field>
      <Field label="Alcance">
        <select className={input} value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Alcance de la animación">
          <option value="all">Toda la ecuación</option>
          <option value="sel" disabled={!sel.length}>Selección actual ({sel.length})</option>
          {obj.terms?.map((entry) => <option key={entry.id} value={`term:${entry.id}`}>Término «{entry.name}»</option>)}
        </select>
      </Field>

      <div className="space-y-1.5 rounded border border-bezel p-2">
        <button className={`${btn} w-full justify-start`} onClick={() => add('draw', { ...scopeParams(), lagRatio: lag })}
          title="Con alcance «Selección» o «Término», solo aparecen esos glifos">
          <PenTool size={14} /> Write por glifo
        </button>
        <button className={`${btn} w-full justify-start`} onClick={() => add('appear', { ...scopeParams(), direction: 'up', distance: 40 })}
          title="FadeIn del alcance elegido (por ejemplo «+» o paréntesis de la ecuación destino)">
          <Sparkles size={14} /> FadeIn por glifo
        </button>
        <button className={`${btn} w-full justify-start`} disabled={!chosen && !sel.length} onClick={pop}
          title={chosen || sel.length ? 'GrowFromCenter: el glifo seleccionado brota desde su centro (0 → 1.2 → 1)' : 'Selecciona glifos con los chips de «Términos de la ecuación»'}>
          <Maximize size={14} /> Brotar (Pop) por glifo
        </button>
        <Field label="lag_ratio">
          <NumberInput className={`${input} w-16`} value={lag} min={0} max={5} step={0.05} onChange={setLag} ariaLabel="lag_ratio" />
        </Field>
      </div>

      <div className="space-y-1.5 rounded border border-bezel p-2">
        <button className={`${btn} w-full justify-start`} onClick={() => add('indicate', { ...scopeParams(), ...glyphIndicate, scale: factor, color })}
          title="Pulso de escala con relleno y/o contorno exterior de los glifos; vuelve al estado original">
          <Sparkles size={14} /> Indicate por glifo
        </button>
        <IndicateFields compact value={{ ...glyphIndicate, color }} onChange={({ color: fill, ...rest }) => {
          if (typeof fill === 'string') setColor(fill);
          if (Object.keys(rest).length) setGlyphIndicate((current) => patchParams(current, rest));
        }} />
        <div className="flex items-center gap-1.5">
          <button className={`${btn} flex-1 justify-start`}
            title={glyphRevert ? 'Tiñe los glifos elegidos y regresa a su color al terminar' : 'Cambio de color permanente de los glifos elegidos'}
            onClick={() => add('colorChange', {
              ...scopeParams(), fillEnabled: true, targetFillColor: glyphColor, ...(glyphStroke ? { strokeEnabled: true, targetStrokeColor: glyphStrokeColor, targetStrokeWidth: glyphStrokeWidth } : { strokeEnabled: false }),
              ...(glyphRevert ? { revertOnEnd: true } : {}),
            })}>
            <Palette size={14} /> Color por glifo
          </button>
          <input type="color" className="h-6 w-8 shrink-0 cursor-pointer rounded border border-bezel bg-transparent"
            aria-label="Nuevo color de los glifos" title="Nuevo color de los glifos" value={glyphColor} onChange={(e) => setGlyphColor(e.target.value)} />
        </div>
        <label className="flex items-center gap-1 text-[11px] text-slate-300" title="25 % entra al color, 50 % lo mantiene y 25 % regresa al color previo">
          <input type="checkbox" checked={glyphRevert} onChange={(e) => setGlyphRevert(e.target.checked)} />
          Regresar al terminar
        </label>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
          <label className="flex flex-1 items-center gap-1" title="Añade un contorno exterior a los glifos">
            <input type="checkbox" checked={glyphStroke} onChange={(e) => setGlyphStroke(e.target.checked)} />
            Trazo
          </label>
          <input type="color" className="h-6 w-8 shrink-0 cursor-pointer rounded border border-bezel bg-transparent disabled:opacity-30" disabled={!glyphStroke}
            aria-label="Color de trazo de los glifos" title="Color de trazo de los glifos" value={glyphStrokeColor} onChange={(e) => setGlyphStrokeColor(e.target.value)} />
          <NumberInput className={`${input} w-14`} value={glyphStrokeWidth} min={0.5} max={20} step={0.5} disabled={!glyphStroke}
            ariaLabel="Grosor (px)" onChange={(v) => setGlyphStrokeWidth(Math.min(20, Math.max(0.5, v)))} />
        </div>
        <button className={`${btn} w-full justify-start`} onClick={() => add('circumscribe', { ...scopeParams(), color })}>
          <Radio size={14} /> Circumscribe
        </button>
        <button className={`${btn} w-full justify-start`} onClick={() => add('focus', { ...scopeParams(), color: '#888888', opacity: 0.2 })}>
          <Maximize size={14} /> FocusOn
        </button>
        <div className="flex gap-1.5" role="group" aria-label="Salida de glifos">
          <button className={`${btn} flex-1 justify-start`} onClick={() => add('disappear', { ...scopeParams(), mode: 'fade' })}
            title="FadeOut del alcance elegido: los glifos se desvanecen y quedan ocultos">
            <EyeOff size={14} /> FadeOut
          </button>
          <button className={`${btn} flex-1 justify-start`} onClick={() => add('disappear', { ...scopeParams(), mode: 'shrink' })}
            title="ShrinkToCenter del alcance elegido: los glifos se contraen hacia su centro">
            <Minimize2 size={14} /> Contraer
          </button>
        </div>
        <Field label="Escala">
          <NumberInput className={`${input} w-16`} value={factor} min={0.1} max={10} step={0.1} onChange={setFactor} ariaLabel="Escala del énfasis" />
        </Field>
        <Field label="Color">
          <input type="color" className="h-6 w-9 cursor-pointer rounded border border-bezel bg-transparent" value={color}
            onChange={(e) => setColor(e.target.value)} aria-label="Color del énfasis" />
        </Field>
      </div>

      <div className="space-y-1.5 rounded border border-bezel p-2">
        <Field label="Destino">
          <select className={input} value={dest} onChange={(e) => { setDest(e.target.value); setDestTerm(''); setDestGlyphs([]); }} aria-label="Objeto destino">
            <option value="">Estado (sin objeto)</option>
            {objects.filter((o) => o.id !== obj.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Field>
        {targetFormula?.terms?.length ? (
          <Field label="Término destino">
            <select className={input} value={destTerm} onChange={(e) => setDestTerm(e.target.value)} aria-label="Término destino">
              <option value="">Toda la ecuación</option>
              {targetFormula.terms.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </Field>
        ) : null}
        {!target && (
          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-400">
            <label>Δx<NumberInput className={input} value={dx} step={10} onChange={setDx} ariaLabel="Desplazamiento X" /></label>
            <label>Δy<NumberInput className={input} value={dy} step={10} onChange={setDy} ariaLabel="Desplazamiento Y" /></label>
            <label>Escala<NumberInput className={input} value={moveScale} min={0.1} step={0.1} onChange={setMoveScale} ariaLabel="Escala destino" /></label>
            <label>Giro (°)<NumberInput className={input} value={turn} step={15} onChange={setTurn} ariaLabel="Giro destino" /></label>
            <label>Opacidad %<NumberInput className={input} value={fade} min={0} max={100} step={10} onChange={setFade} ariaLabel="Opacidad destino" /></label>
            <label className="flex items-end gap-1 pb-1"><input type="checkbox" checked={tint} onChange={(e) => setTint(e.target.checked)} /> Color</label>
          </div>
        )}
        <label className="flex items-center gap-1.5 text-[11px] text-slate-300"
          title="La ecuación origen se queda fija y una copia viaja hacia el destino (Manim: origen.copy())">
          <input type="checkbox" checked={keepSource} disabled={!target} onChange={(e) => setKeepSource(e.target.checked)} />
          Mantener ecuación origen
        </label>
        <button className={`${btn} w-full justify-start`} onClick={() => transform(false)}>
          <MoveRight size={14} /> Transform
        </button>
        <button className={`${btn} w-full justify-start`} disabled={!target} title={target ? undefined : 'Elige un objeto destino'} onClick={() => transform(true)}>
          <MoveRight size={14} /> ReplacementTransform
        </button>
        <button className={`${btn} w-full justify-start`} disabled={!targetFormula || !!chosen}
          title={targetFormula ? chosen ? 'TransformMatchingTex usa la ecuación completa' : undefined : 'Elige otra ecuación como destino'}
          onClick={() => add('transformMatch', { to: targetFormula!.id, ...(keepSource ? { keep: true } : {}) })}>
          <RotateCw size={14} /> TransformMatchingTex
        </button>
      </div>

      <div className="space-y-1.5 rounded border border-bezel p-2" aria-label="Transformación dirigida de glifos">
        <div className="text-[11px] font-semibold text-slate-300">Glifo → glifo (TransformFromCopy)</div>
        <p className="text-[11px] leading-snug text-slate-500">
          1) Doble clic en esta ecuación y elige glifos origen ({sel.length}). 2) Elige el objeto Destino. 3) Marca los glifos destino
          en orden: el i-ésimo origen viaja al i-ésimo destino.
        </p>
        {targetFormula ? (
          <>
            <div className="flex flex-wrap gap-0.5" role="group" aria-label="Glifos de la ecuación destino">
              {targetGlyphs.map((g) => {
                const order = destGlyphs.indexOf(g.index);
                return (
                  <button key={g.index} data-dest-glyph={g.index} aria-pressed={order >= 0} title={`#${g.index} · ${g.glyphId}`}
                    className={`h-5 min-w-5 rounded border px-1 font-mono text-[11px] ${order >= 0 ? 'border-accent bg-accent-soft text-accent-light' : 'border-bezel bg-ink-700 text-slate-200 hover:bg-ink-600'}`}
                    onClick={() => toggleDest(g.index)}>
                    {g.char || '·'}{order >= 0 && <sup className="ml-0.5 text-[8px]">{order + 1}</sup>}
                  </button>
                );
              })}
            </div>
            {(sel.length > 0 || destGlyphs.length > 0) && (
              <div className="font-mono text-[10px] text-slate-400" data-glyph-pairs>
                {Array.from({ length: Math.max(sel.length, destGlyphs.length) }, (_, i) => (
                  <span key={i} className="mr-1.5 inline-block">
                    {i < sel.length ? charOf(sourceGlyphs, sel[i]) : '?'}→{i < destGlyphs.length ? charOf(targetGlyphs, destGlyphs[i]) : '?'}
                  </span>
                ))}
              </div>
            )}
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300"
              title="Activo: una copia viaja y el origen queda en su sitio. Inactivo: el origen se mueve (ReplacementTransform)">
              <input type="checkbox" checked={copyMode} onChange={(e) => setCopyMode(e.target.checked)} />
              Mantener origen (copia)
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300"
              title="Los operadores y paréntesis sin glifo dirigido brotan (escala 0.4→1 y fundido) en el último 40 % del clip que completa a sus vecinos">
              <input type="checkbox" checked={connectors} onChange={(e) => setConnectors(e.target.checked)} />
              Revelar conectores (·, +, =) al aterrizar
            </label>
            <button className={`${btn} w-full justify-start`} disabled={!pairsReady} onClick={glyphTransform}
              title={pairsReady ? undefined : `Origen (${sel.length}) y destino (${destGlyphs.length}) deben tener el mismo número de glifos`}>
              <MoveRight size={14} /> {copyMode ? 'TransformFromCopy' : 'ReplacementTransform (glifos)'}
            </button>
            {destGlyphs.length > 0 && (
              <button className="text-[11px] text-accent-light underline" onClick={() => setDestGlyphs([])}>limpiar destino</button>
            )}
            {remaining.length > 0 && (
              <button className={`${btn} w-full justify-start`} onClick={selectRemaining}
                title="Selecciona en la ecuación destino los glifos sin clip (p. ej. + o =) para aplicarles Write o FadeIn">
                Seleccionar restantes ({remaining.length})
              </button>
            )}
          </>
        ) : (
          <p className="text-[11px] text-slate-500">Elige una ecuación como Destino para marcar sus glifos.</p>
        )}
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ escena / fondo

const BG_TEMPLATES: { id: SceneBackgroundType; label: string }[] = [
  { id: 'solid', label: 'Sólido' },
  { id: 'grid-dots', label: 'Cuadrícula' },
  { id: 'isometric-dots', label: 'Isométrico' },
];

/** Miniatura de cada plantilla (geometría real con una celda de 12 px). */
function BackgroundThumb({ type, bgColor, lineColor }: { type: SceneBackgroundType; bgColor: string; lineColor: string }) {
  const w = 56;
  const h = 32;
  const sample: SceneBackground = { type, bgColor, lineColor, opacity: 0.8, cellSize: 12, dotRadius: 1.3 };
  const { lines, dots } = sceneBackgroundGeometry(sample, w / 2, h / 2, 0, 0, w, h);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block rounded-sm" aria-hidden="true">
      <rect width={w} height={h} fill={bgColor} />
      <g opacity={sample.opacity}>
        <g stroke={lineColor} strokeWidth={0.6}>
          {lines.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />)}
        </g>
        <g fill={lineColor}>{dots.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={sample.dotRadius} />)}</g>
      </g>
    </svg>
  );
}

/** Plantillas de fondo de escena: selector visual y parámetros de la retícula. */
function SceneBackgroundPanel() {
  const background = useStore((s) => s.project.background);
  const sceneBackground = useStore((s) => s.project.sceneBackground);
  const bg = resolveSceneBackground({ background, sceneBackground });
  const active = sceneBackground ? bg.type : null;
  const grid = bg.type !== 'solid';
  // Un arrastre (deslizador o selector de color) = una sola entrada de historial.
  const dragGroup = useRef<symbol>(Symbol('scene-bg'));
  const startGroup = () => { dragGroup.current = Symbol('scene-bg'); };
  const set = (patch: Parameters<typeof actions.setSceneBackground>[0]) => actions.setSceneBackground(patch, dragGroup.current);
  const range = (key: 'cellSize' | 'dotRadius' | 'opacity', step: number, label: string, format: (v: number) => string) => (
    <Field label={label}>
      <input type="range" className="w-full min-w-0 accent-accent" aria-label={label} disabled={!grid}
        min={SCENE_BG_LIMITS[key].min} max={SCENE_BG_LIMITS[key].max} step={step} value={bg[key]}
        onPointerDown={startGroup} onKeyDown={startGroup} onChange={(e) => set({ [key]: parseFloat(e.target.value) } as { [K in typeof key]?: number })} />
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-slate-400">{format(bg[key])}</span>
    </Field>
  );
  return (
    <Section title="Escena / Fondo" defaultOpen>
      <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Plantilla de fondo">
        {BG_TEMPLATES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={active === t.id} title={t.label}
            className={`flex flex-col items-center gap-0.5 rounded border p-1 text-[10px] ${active === t.id ? 'border-accent text-slate-100' : 'border-bezel text-slate-400 hover:border-slate-500'}`}
            onClick={() => actions.setSceneBackgroundType(t.id)}>
            <BackgroundThumb type={t.id} bgColor={t.id === 'solid' ? bg.bgColor : (grid ? bg.bgColor : GRID_BG_COLOR)} lineColor={bg.lineColor} />
            {t.label}
          </button>
        ))}
      </div>
      <Field label="Color de fondo">
        <input type="color" className={colorInput} aria-label="Color de fondo" value={toHex(bg.bgColor) ?? '#000000'}
          onFocus={startGroup} onPointerDown={startGroup} onChange={(e) => set({ bgColor: e.target.value })} />
      </Field>
      <Field label="Color de retícula">
        <input type="color" className={colorInput} aria-label="Color de retícula" value={toHex(bg.lineColor) ?? '#7c878e'} disabled={!grid}
          onFocus={startGroup} onPointerDown={startGroup} onChange={(e) => set({ lineColor: e.target.value })} />
      </Field>
      {range('cellSize', 1, 'Celda (px)', (v) => String(Math.round(v)))}
      {range('dotRadius', 0.1, 'Nodo', (v) => v.toFixed(1))}
      {range('opacity', 0.01, 'Opacidad', (v) => `${Math.round(v * 100)}%`)}
    </Section>
  );
}

/**
 * «Transformación de Grupo»: (a) dos pasos con la selección (fijar origen → transformar aquí), (b) grupos guardados con
 * etiqueta para seleccionar de un clic conjuntos superpuestos y (c) transformación directa «Origen → Destino» por etiqueta.
 */
function GroupTransformPanel() {
  const multi = useStore((s) => s.ui.multiSelection);
  const selection = useStore((s) => s.ui.selection);
  const pending = useStore((s) => s.ui.pendingTransformSourceIds);
  const time = useStore((s) => s.ui.time);
  const objects = useStore((s) => s.project.objects);
  const groups = useStore((s) => s.project.savedGroups) ?? [];
  const [duration, setDuration] = useState(2);
  const [keepSource, setKeepSource] = useState(false);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const selected = selectedObjectIds({ selection, multiSelection: multi });
  if (!pending && !selected.length && !groups.length) return null;

  const exists = (id: string) => objects.some((object) => object.id === id);
  const nameOf = (id: string) => objects.find((object) => object.id === id)?.name ?? id;
  const membersOf = (groupId: string) => groups.find((group) => group.id === groupId)?.objectIds.filter(exists) ?? [];
  const targets = pending ? selected.filter((id) => !pending.includes(id)) : [];
  const sameAsSource = !!pending && selected.length === pending.length && selected.every((id) => pending.includes(id));
  const start = Math.round(time * 100) / 100;
  const stepTwo = !!pending && targets.length > 0 && !sameAsSource;

  // Selectores Origen / Destino: valores válidos por defecto (los dos primeros grupos).
  const source = groups.find((group) => group.id === fromId) ?? groups[0];
  const target = groups.find((group) => group.id === toId && group.id !== source?.id) ?? groups.find((group) => group.id !== source?.id);
  const byLabel = groups.length >= 2 && !!source && !!target;

  const save = () => {
    if (!selected.length) return;
    if (actions.saveSelectionAsGroup(newName)) setNewName('');
  };
  const commitRename = () => {
    if (editing) actions.renameSavedGroup(editing.id, editing.name);
    setEditing(null);
  };
  const isActive = (groupId: string) => {
    const members = membersOf(groupId);
    return members.length > 0 && members.length === selected.length && members.every((id) => selected.includes(id));
  };
  const options = (
    <>
      <Field label="Duración (s)">
        <NumberInput className={`${input} w-20`} value={duration} min={0.1} step={0.1} onChange={setDuration} />
      </Field>
      <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
        <input type="checkbox" checked={keepSource} onChange={(event) => setKeepSource(event.target.checked)} />
        Mantener grupo origen
      </label>
    </>
  );

  return (
    <Section title="Grupos Guardados">
      {/* Paso 1 / paso 2 con la selección del lienzo */}
      {!pending && selected.length >= 2 && (
        <button className={`${btn} w-full justify-start`} onClick={() => actions.setPendingTransformSource(selected)}
          title={selected.map(nameOf).join(', ')}>
          <Shapes size={14} /> 1. Fijar como Grupo Origen ({selected.length} objetos)
        </button>
      )}
      {pending && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 rounded border border-accent bg-accent-soft px-2 py-1 text-[11px] text-accent-light"
            role="status" title={pending.map(nameOf).join(', ')}>
            <span className="truncate">Grupo Origen fijado: {pending.length} objetos</span>
            <button type="button" className="shrink-0 rounded p-0.5 hover:bg-white/10" aria-label="Cancelar grupo origen"
              onClick={() => actions.setPendingTransformSource(null)}>
              <X size={12} />
            </button>
          </div>
          {stepTwo ? (
            <>
              {options}
              <button className={`${btnPrimary} w-full justify-start`} title={targets.map(nameOf).join(', ')}
                onClick={() => {
                  if (actions.addGroupTransform(pending, targets, { start, duration, keepSource })) actions.setPendingTransformSource(null);
                }}>
                <MoveRight size={14} /> 2. Transformar Grupo Origen → aquí ({targets.length} objetos)
              </button>
              <p className="text-[10px] leading-snug text-slate-500">
                Se crea en el cabezal ({start.toFixed(2)} s). {keepSource ? 'TransformFromCopy: el origen permanece.' : 'ReplacementTransform: el origen se reemplaza.'}
              </p>
            </>
          ) : (
            <p className="text-[11px] leading-snug text-slate-500">Selecciona ahora en el lienzo los objetos del grupo destino.</p>
          )}
        </div>
      )}

      {/* Guardar la selección con etiqueta */}
      {selected.length > 0 && (
        <div className="flex gap-1" aria-label="Guardar selección con etiqueta">
          <input className={`${input} min-w-0 flex-1`} value={newName} maxLength={SAVED_GROUP_NAME_MAX} placeholder="Nombre (ej. Triángulo)"
            aria-label="Nombre del grupo" onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                save();
              }
              event.stopPropagation();
            }} />
          <button className={`${btn} shrink-0`} onClick={save} title={`Guardar ${selected.length} objeto(s) con esta etiqueta (Enter)`}>
            <Bookmark size={13} /> Guardar grupo
          </button>
        </div>
      )}

      {/* Grupos guardados: clic = seleccionar todos sus objetos */}
      {groups.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Grupos guardados</div>
          <div className="flex flex-wrap gap-1" role="list">
            {groups.map((group) => {
              const count = membersOf(group.id).length;
              if (editing?.id === group.id) {
                return (
                  <input key={group.id} autoFocus className={`${input} h-6 w-28`} value={editing.name} maxLength={SAVED_GROUP_NAME_MAX}
                    aria-label={`Renombrar ${group.name}`} onChange={(event) => setEditing({ id: group.id, name: event.target.value })}
                    onBlur={commitRename}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitRename();
                      if (event.key === 'Escape') setEditing(null);
                      event.stopPropagation();
                    }} />
                );
              }
              return (
                <span key={group.id} role="listitem"
                  className={`inline-flex max-w-full items-center rounded border text-[11px] ${isActive(group.id) ? 'border-accent bg-accent-soft text-accent-light' : 'border-bezel bg-ink-700 text-slate-200'}`}>
                  <button type="button" className="min-w-0 truncate px-1.5 py-0.5 hover:bg-white/10" title={`Seleccionar: ${membersOf(group.id).map(nameOf).join(', ')}`}
                    onClick={() => actions.selectSavedGroup(group.id)}>
                    {group.name} ({count})
                  </button>
                  <button type="button" className="px-0.5 py-0.5 text-slate-400 hover:text-slate-100" aria-label={`Renombrar ${group.name}`} title="Renombrar"
                    onClick={() => setEditing({ id: group.id, name: group.name })}>
                    <Pencil size={10} />
                  </button>
                  <button type="button" className="px-0.5 py-0.5 text-slate-400 hover:text-rose-300" aria-label={`Quitar etiqueta ${group.name}`}
                    title="Quitar etiqueta (los objetos se conservan)" onClick={() => actions.deleteSavedGroup(group.id)}>
                    <X size={11} />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Transformación directa por etiqueta */}
      {byLabel && (
        <div className="space-y-1.5 rounded border border-bezel p-1.5" aria-label="Transformar por etiqueta">
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-1.5 gap-y-1 text-[11px] text-slate-400">
            <span>Origen:</span>
            <select className={input} value={source.id} aria-label="Grupo origen" onChange={(event) => setFromId(event.target.value)}>
              {groups.map((group) => <option key={group.id} value={group.id}>{group.name} ({membersOf(group.id).length})</option>)}
            </select>
            <span>Destino:</span>
            <select className={input} value={target.id} aria-label="Grupo destino" onChange={(event) => setToId(event.target.value)}>
              {groups.filter((group) => group.id !== source.id).map((group) => <option key={group.id} value={group.id}>{group.name} ({membersOf(group.id).length})</option>)}
            </select>
          </div>
          {!stepTwo && options}
          <button className={`${btnPrimary} w-full justify-start`} disabled={!membersOf(source.id).length || !membersOf(target.id).length}
            title={`${source.name} → ${target.name} en el cabezal (${start.toFixed(2)} s)`}
            onClick={() => actions.addGroupTransform(membersOf(source.id), membersOf(target.id), { start, duration, keepSource })}>
            <MoveRight size={14} /> → Transformar Grupo
          </button>
        </div>
      )}
    </Section>
  );
}

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const SUP_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/**
 * Rótulo legible de unos glifos (p. ej. `x₁`): un dígito más pequeño que el glifo anterior se escribe como
 * subíndice (si queda más bajo) o superíndice (si queda más alto).
 */
function glyphText(objectId: string, indices: number[]): string {
  const glyphs = engine.runtime?.getGlyphs(objectId) ?? [];
  const text = indices.map((index) => {
    const g = glyphs.find((entry) => entry.index === index);
    if (!g) return '·';
    const prev = glyphs.find((entry) => entry.index === index - 1);
    const digit = /^\d$/.test(g.char) ? Number(g.char) : -1;
    if (digit >= 0 && prev && g.box.h < prev.box.h * 0.85) {
      const below = g.box.y + g.box.h / 2 > prev.box.y + prev.box.h / 2;
      return (below ? SUB_DIGITS : SUP_DIGITS)[digit];
    }
    return g.char || '·';
  }).join('');
  return text.length > 12 ? `${text.slice(0, 11)}…` : text;
}

/**
 * «Enfoque / Spotlight» (estilo 3Blue1Brown): se suman a una lista glifos de distintas ecuaciones (p. ej. x₁ de P₁ y
 * x₂ de P₂) y/u objetos completos; el clip hace brillar esos objetivos mientras el resto de la escena se atenúa.
 */
function FocusPanel() {
  const selection = useStore((s) => s.ui.selection);
  const multi = useStore((s) => s.ui.multiSelection);
  const termEdit = useStore((s) => s.ui.termEdit);
  const glyphSel = useStore((s) => s.ui.glyphSel);
  const focusSelection = useStore((s) => s.ui.focusSelection);
  const objects = useStore((s) => s.project.objects);
  const time = useStore((s) => s.ui.time);
  useStore((s) => s.ui.treeVersion);
  const [duration, setDuration] = useState(3);
  const [dim, setDim] = useState<number>(DEFAULT_FOCUS.dimOpacity);
  const [useColor, setUseColor] = useState(DEFAULT_FOCUS.useHighlightColor);
  const [color, setColor] = useState(DEFAULT_FOCUS.highlightColor.toLowerCase());
  const [pulse, setPulse] = useState<number>(DEFAULT_FOCUS.pulseScale);
  const [stroke, setStroke] = useState({
    useStrokeColor: DEFAULT_FOCUS.useStrokeColor,
    highlightStrokeColor: DEFAULT_FOCUS.highlightStrokeColor.toLowerCase(),
    highlightStrokeWidth: DEFAULT_FOCUS.highlightStrokeWidth,
  });
  // Se recalcula con cada cambio de selección (las suscripciones de arriba fuerzan el render).
  void selection; void multi; void termEdit; void glyphSel;
  const current = actions.currentFocusTargets();
  if (!current.length && !focusSelection.length) return null;

  const start = Math.round(time * 100) / 100;
  const nameOf = (id: string) => objects.find((object) => object.id === id)?.name ?? id;
  const adding = current.reduce((sum, entry) => sum + (entry.glyphIndices?.length ?? 1), 0);
  const chipLabel = (entry: FocusTarget) =>
    entry.glyphIndices?.length ? `${nameOf(entry.objectId)} · ${glyphText(entry.objectId, entry.glyphIndices)}` : nameOf(entry.objectId);
  const chipTitle = (entry: FocusTarget) =>
    entry.glyphIndices?.length ? `${nameOf(entry.objectId)} · glifos ${formatGlyphList(entry.glyphIndices)}` : `${nameOf(entry.objectId)} (objeto completo)`;
  const create = () => {
    // Igual que `actions.createFocusClip`, pero con el contorno incluido: un solo clip, una sola entrada de historial.
    const targets = mergeFocusTargets(focusSelection).filter((entry) => objects.some((object) => object.id === entry.objectId));
    if (!targets.length) return;
    actions.addClip({
      targetId: targets[0].objectId, type: 'focus', start, duration, sound: null,
      parameters: focusParams({ targets, dimOpacity: dim, highlightColor: color, useHighlightColor: useColor, pulseScale: pulse, ...stroke }),
    });
    store.setUi({ focusSelection: [] });
  };

  return (
    <Section title="Enfoque / Spotlight">
      <p className="text-[11px] leading-snug text-slate-500">
        Suma glifos de distintas ecuaciones (Modo Edición de Términos) u objetos completos: brillarán en primer plano mientras el resto se atenúa.
      </p>
      {current.length > 0 && (
        <button className={`${btn} w-full justify-start`} onClick={() => actions.addCurrentToFocusSelection()}
          title={current.map(chipTitle).join(', ')}>
          <Plus size={14} /> Sumar a Enfoque ({adding} {adding === 1 ? 'elemento' : 'elementos'})
        </button>
      )}
      {focusSelection.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className={GROUP_HEADING}>Objetivos ({focusSelection.length})</span>
            <button type="button" className="text-[10px] text-slate-400 hover:text-rose-300" onClick={() => actions.clearFocusSelection()}>
              Vaciar
            </button>
          </div>
          <div className="flex flex-wrap gap-1" role="list" aria-label="Objetivos del enfoque">
            {focusSelection.map((entry, index) => (
              <span key={`${entry.objectId}:${entry.glyphIndices?.join(',') ?? '*'}`} role="listitem" title={chipTitle(entry)}
                className="inline-flex max-w-full items-center rounded border border-accent/60 bg-accent-soft text-[11px] text-accent-light">
                <span className="min-w-0 truncate px-1.5 py-0.5">{chipLabel(entry)}</span>
                <button type="button" className="px-0.5 py-0.5 text-slate-300 hover:text-rose-300" aria-label={`Quitar ${chipLabel(entry)}`}
                  onClick={() => actions.removeFromFocusSelection(index)}>
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      <Field label="Oscurecer resto">
        <input type="range" className="w-full min-w-0 accent-accent" aria-label="Opacidad del resto de la escena (dimOpacity)"
          min={FOCUS_LIMITS.dimOpacity.min * 100} max={FOCUS_LIMITS.dimOpacity.max * 100} step={1} value={Math.round(dim * 100)}
          onChange={(e) => setDim(parseFloat(e.target.value) / 100)} />
        <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-slate-400">{Math.round(dim * 100)}%</span>
      </Field>
      <Field label="Brillo / Relleno">
        <Switch label="Teñir el relleno de los objetivos con el color de enfoque" checked={useColor} onChange={setUseColor} />
        <input type="color" className={colorInput} aria-label="Color de enfoque" value={color} disabled={!useColor}
          onChange={(e) => setColor(e.target.value)} />
      </Field>
      <div className="space-y-1.5" role="group" aria-label="Contorno de enfoque">
        <FocusStrokeFields compact value={stroke} onChange={(patch) => setStroke((current) => ({ ...current, ...patch }))} />
      </div>
      <Field label="Realce de tamaño">
        <input type="range" className="w-full min-w-0 accent-accent" aria-label="Realce de escala de los objetivos (pulseScale)"
          min={FOCUS_LIMITS.pulseScale.min} max={FOCUS_LIMITS.pulseScale.max} step={0.01} value={pulse}
          onChange={(e) => setPulse(parseFloat(e.target.value))} />
        <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-slate-400">{pulse.toFixed(2)}×</span>
      </Field>
      <Field label="Duración (s)">
        <NumberInput className={`${input} w-20`} value={duration} min={0.3} step={0.1} onChange={setDuration} />
      </Field>
      <button className={`${btnPrimary} w-full justify-start`} disabled={!focusSelection.length} onClick={create}
        title={focusSelection.length ? `Crea el clip en el cabezal (${start.toFixed(2)} s): 20 % entrada, 60 % sostenido, 20 % salida` : 'Suma al menos un objetivo'}>
        <Sparkles size={14} /> Crear Animación Focus
      </button>
    </Section>
  );
}

type InspectorTab = 'props' | 'graphs' | 'anim';
const INSPECTOR_TABS: { id: InspectorTab; label: string }[] = [
  { id: 'props', label: 'Propiedades' },
  { id: 'graphs', label: 'Gráficas y 3D' },
  { id: 'anim', label: 'Animaciones' },
];

export function RightPanel() {
  const selection = useStore((s) => s.ui.selection);
  const multiSelection = useStore((s) => s.ui.multiSelection);
  const hasPlane = useStore((s) => {
    const id = s.ui.selection;
    return !!id && !id.includes('.') && s.project.objects.some((o) => o.id === id && !!o.plane);
  });
  const [tab, setTab] = useState<InspectorTab>('props');
  const hasSelection = !!selection || multiSelection.length > 0;
  // Cada selección nueva vuelve a plegar todas las secciones secundarias.
  const resetKey = `${selection ?? ''}|${multiSelection.join(',')}`;
  return (
    <aside className="flex w-[248px] shrink-0 flex-col border-l border-bezel bg-ink-800" aria-label="Inspector">
      <div role="tablist" aria-label="Secciones del Inspector" className="flex shrink-0 border-b border-bezel bg-ink-700">
        {INSPECTOR_TABS.map(({ id, label }) => (
          <button key={id} type="button" role="tab" id={`inspector-tab-${id}`} aria-selected={tab === id} aria-controls="inspector-panel"
            onClick={() => setTab(id)}
            className={`min-w-0 flex-1 truncate border-b-2 px-1 py-1.5 text-[11px] font-medium transition-colors ${tab === id ? 'border-accent bg-ink-800 text-accent-light' : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'}`}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="inspector-panel" aria-labelledby={`inspector-tab-${tab}`} className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <AccordionReset.Provider value={resetKey}>
          {tab === 'props' && (
            <>
              <Inspector />
              <InkInspector />
              <SolidInspector />
              <ShapeMarksInspector />
              <SolidRotationClipInspector />
              <TableInspector />
              <TableHighlightClipInspector />
              <TableRevealClipInspector />
              {!hasSelection && <SceneBackgroundPanel />}
              {/* Bloque aparte, solo con una ecuación (MathTex) seleccionada: glifos y términos. */}
              <GlyphPanel />
            </>
          )}
          {tab === 'graphs' && (hasPlane ? <PlaneInspector /> : (
            <p className="px-2 py-1.5 text-xs text-slate-500">
              Selecciona un Plano cartesiano (tecla G para insertarlo) para editar ejes y rangos, funciones, puntos y cámara 3D.
            </p>
          ))}
          {tab === 'anim' && (
            <>
              <InkGestures />
              <Animations />
              <SolidRotationClipInspector />
              <TableAnimations />
              <TableHighlightClipInspector />
              <TableRevealClipInspector />
              <GroupAnimations />
              <EquationAnimations />
              <FocusPanel />
              <GroupTransformPanel />
            </>
          )}
        </AccordionReset.Provider>
      </div>
    </aside>
  );
}
