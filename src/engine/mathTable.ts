/**
 * Tablas matemáticas nativas (`MathTable` de Manim): datos → layout → SVG.
 * El SVG se genera siempre a partir de `TableData`; las celdas LaTeX usan el MathJax del proyecto y su resultado
 * queda en una caché (`ensureTableLatex` la rellena antes de generar), de modo que `tableSvg` es síncrona y el
 * `.mp4` muestra exactamente lo mismo que la vista previa (el SVG con las fórmulas ya va dentro del objeto).
 */
import { FONT_IDS, TABLE_LIMITS, fontStack, type FontId, type TableCell, type TableData, type TableInnerLines } from '../types';
import { texToSvg } from './mathjax';

const HEX_OR_CSS = /^(#[\da-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i;
const finite = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const f = (value: number) => String(Math.round(value * 1000) / 1000);
const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (value: unknown, fallback: string) => (typeof value === 'string' && HEX_OR_CSS.test(value.trim()) ? value.trim() : fallback);

/** Colores 3Blue1Brown / Manim usados por los presets. */
export const MANIM_BLUE = '#58C4DD';

export const DEFAULT_TABLE: Omit<TableData, 'cells'> = {
  rows: 3, cols: 3,
  hasHeaderRow: true, hasHeaderCol: false,
  headerBgColor: 'rgba(88, 196, 221, 0.18)', headerTextColor: MANIM_BLUE, textColor: '#F8FAFC',
  stripedRows: false,
  gridColor: '#E2E8F0', gridWidth: 1.5, outerBorder: true, innerLines: 'all',
  cellPaddingX: 22, cellPaddingY: 14, fontSize: 26, fontFamily: 'Inter', cornerRadius: 6,
  stretchX: 1, stretchY: 1,
};

export const emptyCell = (): TableCell => ({ value: '', isLatex: false });

/** Texto con `$` o `\` → LaTeX automático (el usuario puede desactivarlo después con el botón ∑). */
export const looksLikeLatex = (value: string) => /[$\\]/.test(value);

/** Tabla 3×3 de ejemplo: encabezado `x | f(x) | f'(x)` y dos filas de valores (f(x) = x²). */
export function sampleTable(): TableData {
  const row = (...values: string[]): TableCell[] => values.map((value) => ({ value, isLatex: true }));
  return normalizeTable({ cells: [row('x', 'f(x)', "f'(x)"), row('1', '1', '2'), row('2', '4', '4')] });
}

/** Presets de estilo (no tocan el contenido de las celdas). */
export type TablePresetId = 'manim' | 'grid' | 'blueGreen';
export const TABLE_PRESETS: { id: TablePresetId; label: string; patch: Partial<TableData> }[] = [
  {
    id: 'manim', label: 'Clásica Manim',
    patch: { innerLines: 'minimal', outerBorder: false, stripedRows: false, hasHeaderRow: true, hasHeaderCol: false, gridColor: '#E2E8F0', gridWidth: 2,
      headerBgColor: 'rgba(88, 196, 221, 0.18)', headerTextColor: MANIM_BLUE, textColor: '#F8FAFC', cornerRadius: 6 },
  },
  {
    id: 'grid', label: 'Cuadrícula completa',
    patch: { innerLines: 'all', outerBorder: true, stripedRows: false, gridColor: '#FFFFFF', gridWidth: 1.5,
      headerBgColor: 'rgba(255, 255, 255, 0.10)', headerTextColor: '#FFFFFF', textColor: '#F8FAFC', cornerRadius: 0 },
  },
  {
    id: 'blueGreen', label: 'Minimalista azul/verde',
    patch: { innerLines: 'horizontal', outerBorder: false, stripedRows: true, gridColor: '#83C167', gridWidth: 1.5,
      headerBgColor: 'rgba(88, 196, 221, 0.16)', headerTextColor: '#83C167', textColor: '#F8FAFC', cornerRadius: 8 },
  },
];

function normalizeCell(input: unknown): TableCell {
  const cell = (input && typeof input === 'object' ? input : {}) as Partial<TableCell>;
  const out: TableCell = { value: typeof cell.value === 'string' ? cell.value.slice(0, 400) : '', isLatex: cell.isLatex === true };
  if (typeof cell.textColor === 'string' && HEX_OR_CSS.test(cell.textColor)) out.textColor = cell.textColor;
  if (typeof cell.bgColor === 'string' && HEX_OR_CSS.test(cell.bgColor)) out.bgColor = cell.bgColor;
  if (cell.align === 'left' || cell.align === 'center' || cell.align === 'right') out.align = cell.align;
  return out;
}

/**
 * Completa y sanea una tabla (archivos antiguos, entradas libres): rangos de filas/columnas, `cells` con
 * exactamente `rows × cols` celdas, colores y tamaños válidos. `rows`/`cols` se ajustan a la matriz si faltan.
 */
export function normalizeTable(input: Partial<TableData> = {}): TableData {
  const d = DEFAULT_TABLE;
  const L = TABLE_LIMITS;
  const rawCells = Array.isArray(input.cells) ? input.cells : [];
  const rows = clamp(Math.round(finite(input.rows, rawCells.length || d.rows)), L.rows.min, L.rows.max);
  const cols = clamp(Math.round(finite(input.cols, (Array.isArray(rawCells[0]) ? rawCells[0].length : 0) || d.cols)), L.cols.min, L.cols.max);
  const cells: TableCell[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => normalizeCell(Array.isArray(rawCells[r]) ? rawCells[r][c] : undefined)));
  const lines: TableInnerLines = input.innerLines === 'horizontal' || input.innerLines === 'minimal' || input.innerLines === 'all' ? input.innerLines : d.innerLines;
  const family = typeof input.fontFamily === 'string' && input.fontFamily.trim() ? input.fontFamily.trim().slice(0, 60) : d.fontFamily;
  return {
    rows, cols, cells,
    hasHeaderRow: typeof input.hasHeaderRow === 'boolean' ? input.hasHeaderRow : d.hasHeaderRow,
    hasHeaderCol: typeof input.hasHeaderCol === 'boolean' ? input.hasHeaderCol : d.hasHeaderCol,
    headerBgColor: color(input.headerBgColor, d.headerBgColor),
    headerTextColor: color(input.headerTextColor, d.headerTextColor),
    textColor: color(input.textColor, d.textColor),
    stripedRows: typeof input.stripedRows === 'boolean' ? input.stripedRows : d.stripedRows,
    gridColor: color(input.gridColor, d.gridColor),
    gridWidth: clamp(finite(input.gridWidth, d.gridWidth), L.gridWidth.min, L.gridWidth.max),
    outerBorder: typeof input.outerBorder === 'boolean' ? input.outerBorder : d.outerBorder,
    innerLines: lines,
    cellPaddingX: clamp(finite(input.cellPaddingX, d.cellPaddingX), L.padX.min, L.padX.max),
    cellPaddingY: clamp(finite(input.cellPaddingY, d.cellPaddingY), L.padY.min, L.padY.max),
    fontSize: clamp(finite(input.fontSize, d.fontSize), L.fontSize.min, L.fontSize.max),
    fontFamily: family,
    cornerRadius: clamp(finite(input.cornerRadius, d.cornerRadius), L.cornerRadius.min, L.cornerRadius.max),
    stretchX: clamp(finite(input.stretchX, 1), L.stretch.min, L.stretch.max),
    stretchY: clamp(finite(input.stretchY, 1), L.stretch.min, L.stretch.max),
  };
}

/** Redimensiona la matriz conservando el contenido existente (celdas nuevas vacías). */
export function resizeTable(t: TableData, rows: number, cols: number): TableData {
  const R = clamp(Math.round(rows), TABLE_LIMITS.rows.min, TABLE_LIMITS.rows.max);
  const C = clamp(Math.round(cols), TABLE_LIMITS.cols.min, TABLE_LIMITS.cols.max);
  const cells = Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => t.cells[r]?.[c] ?? emptyCell()));
  return { ...t, rows: R, cols: C, cells };
}

/** Texto separado por tabulaciones (Excel) o comas (CSV, con comillas) → matriz de cadenas. */
export function parseTableText(text: string): string[][] {
  const source = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!source.trim()) return [];
  const lines = source.split('\n');
  const sep = lines.some((line) => line.includes('\t')) ? '\t' : ',';
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
      } else if (ch === '"' && cur === '') quoted = true;
      else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((cell) => cell.trim());
  };
  return lines.map(parseLine);
}

/** Construye una tabla con el contenido pegado (respeta los estilos de `base`); null si no hay datos. */
export function tableFromText(text: string, base: TableData): TableData | null {
  const grid = parseTableText(text);
  if (!grid.length) return null;
  const rows = Math.min(grid.length, TABLE_LIMITS.rows.max);
  const cols = Math.min(Math.max(...grid.map((line) => line.length)), TABLE_LIMITS.cols.max);
  const cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c): TableCell => {
    const value = grid[r][c] ?? '';
    return { value, isLatex: looksLikeLatex(value) };
  }));
  return normalizeTable({ ...base, rows, cols, cells });
}

// ------------------------------------------------------------------ LaTeX por celda

interface LatexEntry { inner: string; vb: [number, number, number, number]; w: number; h: number }
/** `null` = LaTeX inválido (la celda se muestra como texto plano). */
const latexCache = new Map<string, LatexEntry | null>();
const pending = new Map<string, Promise<void>>();
/** Un ex de MathJax en fracciones de em: las fórmulas casan con el tamaño de letra de la tabla. */
const EX_EM = 0.45;

/** LaTeX de una celda (sin `$` envolventes) o `null` si es texto plano. */
export function cellTex(cell: TableCell): string | null {
  const value = cell.value.trim();
  if (!value) return null;
  if (value.length > 1 && value.startsWith('$') && value.endsWith('$')) {
    return value.replace(/^\${1,2}|\${1,2}$/g, '').trim() || null;
  }
  return cell.isLatex ? value : null;
}

function parseLatexSvg(svgText: string): LatexEntry | null {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.localName !== 'svg' || doc.querySelector('parsererror')) return null;
  const vb = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const ex = (name: string) => parseFloat(svg.getAttribute(name) ?? '');
  const wEx = ex('width');
  const hEx = ex('height');
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || !(wEx > 0) || !(hEx > 0)) return null;
  const inner = Array.from(svg.childNodes).map((node) => new XMLSerializer().serializeToString(node)).join('');
  return { inner, vb: vb as LatexEntry['vb'], w: wEx, h: hEx };
}

/** Compone (una vez por fórmula) las celdas LaTeX de la tabla con MathJax. Devuelve `true` si añadió algo nuevo. */
export async function ensureTableLatex(t: TableData): Promise<boolean> {
  const todo = new Set<string>();
  for (const row of t.cells) for (const cell of row) {
    const tex = cellTex(cell);
    if (tex && !latexCache.has(tex)) todo.add(tex);
  }
  if (!todo.size) return false;
  await Promise.all([...todo].map((tex) => {
    let job = pending.get(tex);
    if (!job) {
      job = texToSvg(tex, 'currentColor')
        .then(({ svgText }) => { latexCache.set(tex, parseLatexSvg(svgText)); })
        .catch(() => { latexCache.set(tex, null); })
        .finally(() => { pending.delete(tex); });
      pending.set(tex, job);
    }
    return job;
  }));
  return true;
}

// ------------------------------------------------------------------ medida y layout

let measureCtx: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, size: number, family: string, weight: number): number {
  if (measureCtx === undefined) {
    try { measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null; } catch { measureCtx = null; }
  }
  if (measureCtx) {
    measureCtx.font = `${weight} ${size}px ${family}`;
    const w = measureCtx.measureText(text).width;
    if (Number.isFinite(w) && w > 0) return w;
  }
  return text.length * size * 0.56;
}

const familyOf = (t: TableData) => ((FONT_IDS as readonly string[]).includes(t.fontFamily) ? fontStack(t.fontFamily as FontId) : t.fontFamily);

type Content =
  | { kind: 'latex'; entry: LatexEntry; w: number; h: number }
  | { kind: 'text'; text: string; w: number; h: number; weight: number }
  | { kind: 'empty'; w: 0; h: 0 };

const isHeader = (t: TableData, r: number, c: number) => (t.hasHeaderRow && r === 0) || (t.hasHeaderCol && c === 0);

function contentOf(t: TableData, r: number, c: number): Content {
  const cell = t.cells[r][c];
  const value = cell.value.trim();
  if (!value) return { kind: 'empty', w: 0, h: 0 };
  const tex = cellTex(cell);
  const entry = tex ? latexCache.get(tex) : null;
  if (entry) {
    const k = t.fontSize * EX_EM;
    return { kind: 'latex', entry, w: entry.w * k, h: entry.h * k };
  }
  const weight = isHeader(t, r, c) ? 600 : 400;
  const text = tex ?? cell.value;
  return { kind: 'text', text, w: textWidth(text, t.fontSize, familyOf(t), weight), h: t.fontSize * 1.2, weight };
}

export interface TableLayout {
  colW: number[]; rowH: number[];
  /** Bordes de columnas / filas (longitud `cols + 1` / `rows + 1`), con el margen del trazo incluido. */
  xs: number[]; ys: number[];
  width: number; height: number; pad: number;
}

export function tableLayout(t: TableData): { layout: TableLayout; content: Content[][] } {
  const content = t.cells.map((row, r) => row.map((_, c) => contentOf(t, r, c)));
  const minW = t.fontSize * 1.2;
  const colW = Array.from({ length: t.cols }, (_, c) =>
    Math.max(minW, ...content.map((row) => row[c].w)) + 2 * t.cellPaddingX);
  const rowH = Array.from({ length: t.rows }, (_, r) =>
    Math.max(t.fontSize * 1.2, ...content[r].map((cell) => cell.h)) + 2 * t.cellPaddingY);
  const sw = colW.map((w) => w * t.stretchX);
  const sh = rowH.map((h) => h * t.stretchY);
  const pad = t.gridWidth / 2;
  const edges = (sizes: number[]) => sizes.reduce<number[]>((acc, s) => [...acc, acc[acc.length - 1] + s], [pad]);
  const xs = edges(sw);
  const ys = edges(sh);
  return {
    layout: { colW: sw, rowH: sh, xs, ys, width: xs[xs.length - 1] + pad, height: ys[ys.length - 1] + pad, pad },
    content,
  };
}

/**
 * Ajusta `stretchX/Y` para que la tabla ocupe exactamente `width × height` (px del SVG, con el margen del trazo).
 * Sirve para cambiar el tamaño de letra sin cambiar la caja exterior: solo cambia el texto dentro de las celdas.
 * Los estiramientos se limitan a `TABLE_LIMITS.stretch`; si un límite actúa, la caja se acerca al tamaño pedido.
 */
export function keepTableSize(t: TableData, width: number, height: number): TableData {
  const { layout } = tableLayout({ ...t, stretchX: 1, stretchY: 1 });
  const L = TABLE_LIMITS.stretch;
  const fit = (target: number, natural: number, fallback: number) => (natural > 0 && target > 2 * layout.pad ? clamp((target - 2 * layout.pad) / natural, L.min, L.max) : fallback);
  return {
    ...t,
    stretchX: fit(width, layout.width - 2 * layout.pad, t.stretchX),
    stretchY: fit(height, layout.height - 2 * layout.pad, t.stretchY),
  };
}

export interface TableRect { x: number; y: number; w: number; h: number }

/**
 * Geometría exacta de la tabla renderizada, en las mismas coordenadas del SVG (`0 … width`, `0 … height`):
 * rectángulo de cada celda `(r, c)`, de cada fila (todo el ancho de la rejilla) y de cada columna (todo su alto).
 * Índices base 0; los fuera de rango se acotan.
 */
export interface TableGeometry {
  width: number; height: number;
  cell: (r: number, c: number) => TableRect;
  row: (r: number) => TableRect;
  col: (c: number) => TableRect;
}

export function tableGeometry(t: TableData): TableGeometry {
  const { xs, ys, width, height } = tableLayout(t).layout;
  const ci = (c: number) => Math.min(t.cols - 1, Math.max(0, Math.round(c)));
  const ri = (r: number) => Math.min(t.rows - 1, Math.max(0, Math.round(r)));
  const x0 = xs[0];
  const y0 = ys[0];
  const gridW = xs[xs.length - 1] - x0;
  const gridH = ys[ys.length - 1] - y0;
  return {
    width, height,
    cell: (r, c) => ({ x: xs[ci(c)], y: ys[ri(r)], w: xs[ci(c) + 1] - xs[ci(c)], h: ys[ri(r) + 1] - ys[ri(r)] }),
    row: (r) => ({ x: x0, y: ys[ri(r)], w: gridW, h: ys[ri(r) + 1] - ys[ri(r)] }),
    col: (c) => ({ x: xs[ci(c)], y: y0, w: xs[ci(c) + 1] - xs[ci(c)], h: gridH }),
  };
}

// ------------------------------------------------------------------ SVG

export interface TableBuild { svg: string; width: number; height: number }

/**
 * SVG de la tabla. Estructura (usada por la animación `Create` del runtime):
 * `[data-mm-phase="bg"]` fondos, `[data-mm-phase="grid"]` líneas (`pathLength="1"`) y
 * `[data-mm-phase="cells"] > [data-mm-cell]` contenido de cada celda.
 * Para el revelado progresivo (`revealTableStep`) cada celda lleva `data-cell-r` / `data-cell-c`, cada línea divisora
 * interna `data-grid-row="i"` (borde superior de la fila `i`) o `data-grid-col="j"` (borde izquierdo de la columna `j`),
 * y los fondos `data-bg-row` / `data-bg-col` (franjas y encabezados) o `data-bg-r` + `data-bg-c` (fondo propio de celda).
 */
export function tableSvg(input: TableData): TableBuild {
  const t = input;
  const { layout: L, content } = tableLayout(t);
  const { xs, ys } = L;
  const x0 = xs[0];
  const y0 = ys[0];
  const x1 = xs[xs.length - 1];
  const y1 = ys[ys.length - 1];
  const W = x1 - x0;
  const H = y1 - y0;
  const family = escapeXml(familyOf(t));
  const rect = (x: number, y: number, w: number, h: number, fill: string, extra = '') =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${escapeXml(fill)}"${extra}/>`;

  // Fondos (recortados por la esquina redondeada)
  const bg: string[] = [];
  const firstData = t.hasHeaderRow ? 1 : 0;
  if (t.stripedRows) {
    for (let r = firstData; r < t.rows; r++) {
      if ((r - firstData) % 2 === 1) bg.push(rect(x0, ys[r], W, ys[r + 1] - ys[r], t.gridColor, ` fill-opacity="0.07" data-bg-row="${r}"`));
    }
  }
  if (t.hasHeaderRow) bg.push(rect(x0, y0, W, ys[1] - y0, t.headerBgColor, ' data-bg-row="0"'));
  if (t.hasHeaderCol) bg.push(rect(x0, ys[firstData], xs[1] - x0, y1 - ys[firstData], t.headerBgColor, ' data-bg-col="0"'));
  t.cells.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.bgColor) bg.push(rect(xs[c], ys[r], xs[c + 1] - xs[c], ys[r + 1] - ys[r], cell.bgColor, ` data-bg-r="${r}" data-bg-c="${c}"`));
  }));
  const radius = Math.min(t.cornerRadius, W / 2, H / 2);
  const clip = radius > 0 && bg.length
    ? `<defs><clipPath id="mm-table-clip"><rect x="${f(x0)}" y="${f(y0)}" width="${f(W)}" height="${f(H)}" rx="${f(radius)}"/></clipPath></defs>`
    : '';
  const bgGroup = bg.length ? `<g data-mm-phase="bg"${clip ? ' clip-path="url(#mm-table-clip)"' : ''}>${bg.join('')}</g>` : '';

  // Líneas
  const lines: string[] = [];
  const stroke = `fill="none" pathLength="1"`;
  const horizontal = (i: number) => t.innerLines === 'all' || t.innerLines === 'horizontal' || (t.innerLines === 'minimal' && t.hasHeaderRow && i === 1);
  const vertical = (j: number) => t.innerLines === 'all' || (t.innerLines === 'minimal' && j === 1);
  if (t.gridWidth > 0) {
    for (let i = 1; i < t.rows; i++) if (horizontal(i)) lines.push(`<path data-grid-row="${i}" d="M${f(x0)} ${f(ys[i])}H${f(x1)}" ${stroke}/>`);
    for (let j = 1; j < t.cols; j++) if (vertical(j)) lines.push(`<path data-grid-col="${j}" d="M${f(xs[j])} ${f(y0)}V${f(y1)}" ${stroke}/>`);
    if (t.outerBorder) {
      lines.unshift(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(W)}" height="${f(H)}" rx="${f(radius)}" ${stroke}/>`);
    }
  }
  const gridGroup = lines.length
    ? `<g data-mm-phase="grid" stroke="${escapeXml(t.gridColor)}" stroke-width="${f(t.gridWidth)}" stroke-linecap="round" stroke-linejoin="round">${lines.join('')}</g>`
    : '';

  // Contenido de las celdas
  const cells: string[] = [];
  t.cells.forEach((row, r) => row.forEach((cell, c) => {
    const item = content[r][c];
    if (item.kind === 'empty') return;
    const cx0 = xs[c];
    const cw = xs[c + 1] - cx0;
    const cy = (ys[r] + ys[r + 1]) / 2;
    const align = cell.align ?? 'center';
    const left = cx0 + t.cellPaddingX;
    const right = cx0 + cw - t.cellPaddingX;
    const paint = cell.textColor ?? (isHeader(t, r, c) ? t.headerTextColor : t.textColor);
    const place = (w: number) => (align === 'left' ? left : align === 'right' ? right - w : cx0 + (cw - w) / 2);
    let body: string;
    if (item.kind === 'latex') {
      const [vx, vy, vw, vh] = item.entry.vb;
      body = `<svg x="${f(place(item.w))}" y="${f(cy - item.h / 2)}" width="${f(item.w)}" height="${f(item.h)}" viewBox="${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}" overflow="visible" style="color:${escapeXml(paint)}">${item.entry.inner}</svg>`;
    } else {
      const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
      const x = align === 'left' ? left : align === 'right' ? right : cx0 + cw / 2;
      body = `<text x="${f(x)}" y="${f(cy + t.fontSize * 0.35)}" text-anchor="${anchor}" font-size="${f(t.fontSize)}" font-family="${family}" font-weight="${item.weight}" fill="${escapeXml(paint)}">${escapeXml(item.text)}</text>`;
    }
    cells.push(`<g data-mm-cell="${r},${c}" data-cell-r="${r}" data-cell-c="${c}">${body}</g>`);
  }));
  const cellGroup = cells.length ? `<g data-mm-phase="cells">${cells.join('')}</g>` : '';

  // Área de clic: una tabla sin fondos ni líneas también se selecciona pulsando dentro de una celda vacía.
  const hit = `<rect data-mm-hit="1" x="0" y="0" width="${f(L.width)}" height="${f(L.height)}" fill="none" stroke="none" pointer-events="all"/>`;
  const width = L.width;
  const height = L.height;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(width)} ${f(height)}" width="${f(width)}" height="${f(height)}">${clip}${hit}${bgGroup}${gridGroup}${cellGroup}</svg>`;
  return { svg, width, height };
}

// ------------------------------------------------------------------ generador de serie y fórmula f(x)

/** Función compilada de una fórmula `f(x)`; devuelve `NaN` donde no está definida. */
export type TableFormula = (x: number) => number;

const FUNCS: Record<string, (v: number) => number> = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const CONSTS: Record<string, number> = { pi: Math.PI, 'π': Math.PI, e: Math.E };
/** Nombres reconocidos, del más largo al más corto (para separar `2xsin` en `2 · x · sin`). */
const NAMES = [...Object.keys(FUNCS), ...Object.keys(CONSTS), 'x'].sort((a, b) => b.length - a.length);

type Token = { k: 'num'; v: number } | { k: 'x' } | { k: 'const'; v: number } | { k: 'fn'; f: (v: number) => number } | { k: 'op'; v: string };

function tokenize(source: string): Token[] | null {
  const text = source.replace(/[−–]/g, '-').replace(/[·×]/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^').replace(/²/g, '^2').replace(/³/g, '^3');
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(i));
    if (num) { out.push({ k: 'num', v: Number(num[1]) }); i += num[1].length; continue; }
    if ('+-*/^()|'.includes(ch)) { out.push({ k: 'op', v: ch }); i++; continue; }
    const word = /^[a-zπ]+/i.exec(text.slice(i));
    if (!word) return null;
    // Separa una racha de letras en nombres conocidos (coincidencia más larga primero): `xe` → x · e.
    let rest = word[0].toLowerCase();
    while (rest) {
      const name = NAMES.find((entry) => rest.startsWith(entry));
      if (!name) return null;
      if (name === 'x') out.push({ k: 'x' });
      else if (name in FUNCS) out.push({ k: 'fn', f: FUNCS[name] });
      else out.push({ k: 'const', v: CONSTS[name] });
      rest = rest.slice(name.length);
    }
    i += word[0].length;
  }
  return out;
}

/**
 * Compila una fórmula `f(x)` con un analizador descendente recursivo (sin `eval`). Admite `x`, `+ - * / ^`,
 * paréntesis, `|x|`, `sin cos tan sqrt abs ln log exp`, `pi`/`π`, `e` y multiplicación implícita (`2x`, `3x^2`,
 * `2(x+1)`, `x sin(x)`). `-x^2` = −(x²) y `^` asocia por la derecha. `null` si la expresión no es válida.
 */
export function compileTableFormula(expr: string): TableFormula | null {
  const tokens = tokenize(expr.slice(0, 400));
  if (!tokens || !tokens.length) return null;
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => { const tk = peek(); return !!tk && tk.k === 'op' && tk.v === v; };
  const startsPrimary = () => { const tk = peek(); return !!tk && (tk.k !== 'op' || tk.v === '('); };
  type Node = TableFormula;
  const expression = (): Node => {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as { v: string }).v;
      const a = left, b = term();
      left = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return left;
  };
  const term = (): Node => {
    let left = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = (tokens[pos++] as { v: string }).v;
        const a = left, b = unary();
        left = op === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (startsPrimary()) {
        const a = left, b = power();
        left = (x) => a(x) * b(x);
      } else return left;
    }
  };
  const unary = (): Node => {
    if (isOp('-')) { pos++; const a = unary(); return (x) => -a(x); }
    if (isOp('+')) { pos++; return unary(); }
    return power();
  };
  const power = (): Node => {
    const base = primary();
    if (!isOp('^')) return base;
    pos++;
    const exp = unary();
    return (x) => base(x) ** exp(x);
  };
  const primary = (): Node => {
    const tk = tokens[pos++];
    if (!tk) throw new Error('fin inesperado');
    if (tk.k === 'num') { const v = tk.v; return () => v; }
    if (tk.k === 'const') { const v = tk.v; return () => v; }
    if (tk.k === 'x') return (x) => x;
    if (tk.k === 'fn') {
      const fn = tk.f;
      const arg = isOp('(') ? primary() : unary();
      return (x) => fn(arg(x));
    }
    if (tk.v === '(') {
      const inner = expression();
      if (!isOp(')')) throw new Error('falta )');
      pos++;
      return inner;
    }
    if (tk.v === '|') {
      const inner = expression();
      if (!isOp('|')) throw new Error('falta |');
      pos++;
      return (x) => Math.abs(inner(x));
    }
    throw new Error('símbolo inesperado');
  };
  try {
    const node = expression();
    return pos === tokens.length ? node : null;
  } catch {
    return null;
  }
}

/** Ruido de coma flotante (`sin(π)` ≈ 1e-16) → 0; magnitudes enormes (`tan(π/2)`) → ±∞. */
function tidy(value: number): number {
  if (!Number.isFinite(value)) return value;
  if (Math.abs(value) > 1e12) return value > 0 ? Infinity : -Infinity;
  const rounded = Math.round(value * 1e10) / 1e10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Evalúa `expr` en `x = xVal` de forma segura. `null` = no definida (0/0, √ de negativo, expresión inválida);
 * `±Infinity` = división de un número no nulo entre cero (o valor desbordado).
 */
export function evaluateTableFormula(expr: string, xVal: number): number | null {
  const fn = compileTableFormula(expr);
  if (!fn || !Number.isFinite(xVal)) return null;
  const value = tidy(fn(xVal));
  return Number.isNaN(value) ? null : value;
}

/**
 * Formatea un resultado para una celda: enteros exactos (`4`), decimales con hasta 4 cifras sin ceros sobrantes
 * (`0.25`) o, con `fractions`, fracciones simples exactas en LaTeX (`\frac{1}{2}`, `-\frac{3}{2}`). `null` → `∄`,
 * `±Infinity` → `∞` (`\nexists` / `\infty` en LaTeX).
 */
export function formatTableNumber(value: number | null, opts: { fractions?: boolean; latex?: boolean } = {}): TableCell {
  const latex = !!opts.latex || !!opts.fractions;
  if (value === null || Number.isNaN(value)) return latex ? { value: '\\nexists', isLatex: true } : { value: '∄', isLatex: false };
  if (!Number.isFinite(value)) {
    const sign = value < 0 ? '-' : '';
    return latex ? { value: `${sign}\\infty`, isLatex: true } : { value: `${sign}∞`, isLatex: false };
  }
  const v = tidy(value);
  if (Math.abs(v - Math.round(v)) < 1e-9) return { value: String(Math.round(v)), isLatex: latex };
  if (opts.fractions) {
    for (let d = 2; d <= 12; d++) {
      const num = Math.round(Math.abs(v) * d);
      if (Math.abs(Math.abs(v) * d - num) < 1e-9 && num > 0) {
        let a = num, b = d;
        while (b) [a, b] = [b, a % b];
        if (d / a !== d) continue; // fracción reducible: la encuentra un denominador menor
        return { value: `${v < 0 ? '-' : ''}\\frac{${num}}{${d}}`, isLatex: true };
      }
    }
  }
  const text = v.toFixed(4).replace(/\.?0+$/, '');
  return { value: text === '-0' ? '0' : text, isLatex: latex };
}

/** Número escrito en una celda (`-2`, `0.5`, `$\frac{1}{2}$`, `-\dfrac{3}{2}`, `\pi`, `2\sqrt{2}`); `null` si no hay número. */
export function parseCellNumber(raw: string): number | null {
  let text = raw.trim().replace(/^\${1,2}|\${1,2}$/g, '').trim();
  if (!text) return null;
  text = text
    .replace(/\\left|\\right|\\,|\;|\\!/g, '')
    .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\(cdot|times)/g, '*').replace(/\\div/g, '/')
    .replace(/\\pi/g, 'pi').replace(/[{}]/g, '').replace(/,/g, '.');
  if (/x/i.test(text) || /\\/.test(text)) return null;
  const fn = compileTableFormula(text);
  if (!fn) return null;
  const value = tidy(fn(0));
  return Number.isFinite(value) ? value : null;
}

/** Primera fila de datos (salta la fila de encabezado). */
export const firstDataRow = (t: TableData) => (t.hasHeaderRow && t.rows > 1 ? 1 : 0);

/**
 * Rellena la columna `col` (base 0) con la serie `start, start + step, …` en las filas de datos. Con `count`, la tabla
 * se redimensiona antes para tener exactamente ese número de filas de datos (dentro de `TABLE_LIMITS`).
 */
export function fillTableSeries(t: TableData, col: number, start: number, step: number, count?: number): TableData {
  const r0 = firstDataRow(t);
  const base = count !== undefined && Number.isFinite(count) ? resizeTable(t, r0 + Math.max(1, Math.round(count)), t.cols) : t;
  const c = clamp(Math.round(col), 0, base.cols - 1);
  const cells = base.cells.map((row, r) => row.map((cell, j) => {
    if (j !== c || r < r0) return cell;
    const out = formatTableNumber(start + (r - r0) * step, { latex: cell.isLatex });
    return { ...cell, value: out.value, isLatex: out.isLatex };
  }));
  return { ...base, cells };
}

/**
 * Calcula la columna `yCol` como `f(x)` con `x` leído de `xCol` en cada fila de datos. Las filas cuya celda `x` no es
 * un número se dejan intactas. Devuelve `null` si la fórmula no es válida.
 */
export function fillTableFormula(t: TableData, xCol: number, yCol: number, expr: string, fractions = false): TableData | null {
  const fn = compileTableFormula(expr);
  if (!fn) return null;
  const r0 = firstDataRow(t);
  const xc = clamp(Math.round(xCol), 0, t.cols - 1);
  const yc = clamp(Math.round(yCol), 0, t.cols - 1);
  const cells = t.cells.map((row, r) => {
    if (r < r0) return row;
    const x = parseCellNumber(row[xc]?.value ?? '');
    if (x === null) return row;
    const raw = tidy(fn(x));
    const out = formatTableNumber(Number.isNaN(raw) ? null : raw, { fractions, latex: fractions || row[yc].isLatex });
    return row.map((cell, j) => (j === yc ? { ...cell, value: out.value, isLatex: out.isLatex } : cell));
  });
  return { ...t, cells };
}
