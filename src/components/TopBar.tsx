import { ManimExport } from './ManimExport';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { audio } from '../engine';
import { parseProject, serializeProject } from '../engine/projectFiles';
import { activateProject } from '../engine/projectStorage';
import { Check, ChevronDown, Crosshair, Download, Eye, FileCode2, FilePlus, FolderOpen, Loader2, Save, Square, Video } from 'lucide-react';
import { actions, defaultProject, store, useStore } from '../store';
import type { RecordQuality, StageBackground, StageFormat } from '../types';
import { QUALITY, beginRecording, hasWebCodecs, pickMime, stopRecording } from '../engine/recorder';

/** La resolución solo aparece en el tooltip y en el nombre accesible: el control visible es un pill compacto. */
const FORMATS: { id: StageFormat; label: string }[] = [
  { id: '9:16', label: '9:16 · 1080×1920' },
  { id: '16:9', label: '16:9 · 1920×1080' },
];
const BGS: { id: StageBackground; label: string }[] = [
  { id: 'board', label: 'Pizarra' },
  { id: 'grid', label: 'Cuadrícula' },
  { id: 'light', label: 'Claro' },
];

const seg = (on: boolean) =>
  `px-2 text-xs font-medium transition-colors ${on ? 'bg-accent-soft text-accent-light' : 'bg-ink-700 text-slate-200 hover:bg-ink-600'}`;

const MENU_ITEM =
  'flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs text-slate-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';

/**
 * Menú desplegable compacto (estilo Illustrator). Se cierra con clic fuera, Escape, al elegir una opción
 * (`close`) o al cerrarse un diálogo modal que viva dentro del menú (p. ej. «Exportar código Manim»).
 */
function Menu({ label, icon, summary, title, children }: {
  label: string;
  icon?: ReactNode;
  summary?: ReactNode;
  title?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const node = root.current;
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !node?.contains(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onDialogClose = () => setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    // «close» no burbujea: se escucha en fase de captura.
    node?.addEventListener('close', onDialogClose, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      node?.removeEventListener('close', onDialogClose, true);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        title={title}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`inline-flex items-center gap-1 rounded-md border border-bezel px-2 text-xs font-medium text-slate-200 hover:bg-ink-600 ${open ? 'bg-ink-600' : 'bg-ink-700'}`}
      >
        {icon}
        <span>{label}</span>
        {summary}
        <ChevronDown size={12} aria-hidden="true" className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 min-w-[230px] rounded-md border border-bezel bg-ink-800 p-1 shadow-2xl">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, label, name, hint, pressed, disabled, onClick }: {
  icon?: ReactNode;
  label: string;
  /** Nombre accesible cuando difiere del texto visible. */
  name?: string;
  hint?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={MENU_ITEM} aria-label={name} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <span className="grid h-4 w-4 shrink-0 place-items-center text-slate-400" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {pressed !== undefined && (
        <Check size={12} aria-hidden="true" className={`shrink-0 text-accent-light ${pressed ? '' : 'invisible'}`} />
      )}
      {hint && <kbd className="shrink-0 font-sans text-[10px] text-slate-500" aria-hidden="true">{hint}</kbd>}
    </button>
  );
}

const MENU_SEPARATOR = <div role="separator" className="my-1 border-t border-bezel" />;

export function TopBar() {
  const format = useStore((s) => s.project.format);
  const background = useStore((s) => s.project.background);
  const showGuides = useStore((s) => s.ui.showGuides);
  const quality = useStore((s) => s.ui.recordQuality);
  const rec = useStore((s) => s.ui.recording);
  const busy = rec.phase !== 'idle';
  const [working, setWorking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function confirmReplacement(message: string) {
    const project = store.getState().project;
    return (!project.objects.length && !project.clips.length && !project.voice) || window.confirm(message);
  }

  async function openProject(file?: File) {
    if (!file) return;
    setWorking(true);
    try {
      const project = parseProject(await file.text());
      if (project.voice) await audio.decodeVoice(project.voice.source);
      if (store.getState().ui.recording.phase !== 'idle') return;
      if (!confirmReplacement('¿Reemplazar el proyecto actual por el del archivo?')) return;
      activateProject(project);
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      actions.notify('error', `No se pudo abrir el proyecto. ${detail}`);
    } finally {
      setWorking(false);
    }
  }

  async function saveProject() {
    setWorking(true);
    try {
      const text = await serializeProject(store.getState().project);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'proyecto.mathmotion';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      actions.notify('error', 'No se pudo guardar el archivo del proyecto.');
    } finally {
      setWorking(false);
    }
  }

  function newProject() {
    if (confirmReplacement('¿Crear un proyecto nuevo y reemplazar el proyecto actual?')) {
      activateProject(defaultProject());
    }
  }

  // Atajos del menú Archivo (Ctrl/Cmd+S guarda, Ctrl/Cmd+O abre): el manejador lee siempre el estado más reciente.
  const shortcut = useRef<(key: 's' | 'o') => void>(() => {});
  shortcut.current = (key) => {
    if (busy || working) return;
    if (key === 's') void saveProject();
    else input.current?.click();
  };
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      if ((key !== 's' && key !== 'o') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      shortcut.current(key);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const supported = hasWebCodecs() || (!!pickMime() && 'captureStream' in HTMLCanvasElement.prototype);
  const backgroundLabel = BGS.find((b) => b.id === background)?.label ?? '';

  return (
    <header className="studio-toolbar flex h-10 shrink-0 items-center gap-2 border-b border-bezel bg-ink-700 px-2">
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="grid h-6 w-6 place-items-center rounded-md border border-bezel bg-ink-600 text-sm font-semibold text-slate-300">∫</div>
        <span className="text-sm font-semibold tracking-tight">MathMotion<span className="hidden min-[1440px]:inline"> Studio</span></span>
      </div>

      <input
        ref={input}
        type="file"
        accept=".mathmotion,.json,application/json"
        aria-label="Archivo de proyecto"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void openProject(file);
        }}
      />

      <Menu label="Archivo" title="Proyecto: nuevo, abrir, guardar y exportar">
        {(close) => (
          <>
            <MenuItem icon={<FilePlus size={14} />} label="Nuevo proyecto" name="Nuevo proyecto" disabled={busy || working}
              onClick={() => { close(); newProject(); }} />
            <MenuItem icon={<FolderOpen size={14} />} label="Abrir proyecto (.mathmotion)" name="Abrir proyecto" hint="Ctrl+O" disabled={busy || working}
              onClick={() => { input.current?.click(); close(); }} />
            <MenuItem icon={<Save size={14} />} label="Guardar proyecto (.mathmotion)" name="Guardar proyecto" hint="Ctrl+S" disabled={busy || working}
              onClick={() => { close(); void saveProject(); }} />
            {MENU_SEPARATOR}
            {/* El diálogo de exportación vive dentro del menú, que se cierra solo al cerrarlo. */}
            <div className="relative [&>button]:h-auto [&>button]:w-full [&>button]:justify-start [&>button]:rounded [&>button]:border-transparent [&>button]:bg-transparent [&>button]:py-1 [&>button]:pl-8 [&>button]:pr-2 [&>button]:text-left [&>button]:font-normal [&>button:hover:enabled]:bg-white/10">
              <FileCode2 size={14} aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <ManimExport disabled={busy || working} />
            </div>
          </>
        )}
      </Menu>

      <div className="flex shrink-0 overflow-hidden rounded-md border border-bezel" role="group" aria-label="Formato">
        {FORMATS.map((f) => (
          <button key={f.id} className={seg(format === f.id)} disabled={busy} aria-label={f.label} aria-pressed={format === f.id}
            title={f.label} onClick={() => actions.setFormat(f.id)}>
            {f.id}
          </button>
        ))}
      </div>

      <Menu
        label="Vista"
        icon={<Eye size={14} aria-hidden="true" />}
        title="Fondo del lienzo y guías"
        summary={(
          <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1 text-[10px] leading-4 text-accent-light">
            <span className="hidden min-[1100px]:inline">{backgroundLabel}</span>
            {showGuides && <Crosshair size={10} aria-hidden="true" />}
          </span>
        )}
      >
        {() => (
          <>
            {BGS.map((b) => (
              <MenuItem key={b.id} label={b.label} pressed={background === b.id} disabled={busy}
                onClick={() => actions.setBackground(b.id)} />
            ))}
            {MENU_SEPARATOR}
            <MenuItem icon={<Crosshair size={14} />} label="Guías" name="Guías" pressed={showGuides}
              onClick={() => store.setUi({ showGuides: !showGuides })} />
            <p className="px-2 pb-0.5 pt-1 text-[10px] leading-snug text-slate-500">Las guías se ocultan al reproducir y grabar.</p>
          </>
        )}
      </Menu>

      <div className="ml-auto flex min-w-0 items-center gap-2">
        {rec.message && (
          <span className="max-w-[260px] truncate text-xs text-amber-200" title={rec.message}>
            {rec.phase !== 'recording' && <Loader2 size={12} className="mr-1 inline animate-spin" />}
            {rec.message}
            {rec.captureSize && ` · captura ${rec.captureSize.w}×${rec.captureSize.h}`}
          </span>
        )}
        {rec.lastFile && rec.phase === 'idle' && (
          <a
            className="inline-flex shrink-0 items-center gap-1 text-xs text-accent-light underline"
            href={rec.lastFile.url}
            download={rec.lastFile.name}
            title={`${rec.lastFile.name} · ${(rec.lastFile.size / 1e6).toFixed(1)} MB`}
          >
            <Download size={12} /> Descargar de nuevo
          </a>
        )}
        <div className="flex shrink-0 items-center gap-1.5">
          <select
            className="max-w-[200px] rounded-md border border-bezel bg-ink-700 px-2 py-1 text-xs"
            value={quality}
            disabled={busy}
            onChange={(e) => store.setUi({ recordQuality: e.target.value as RecordQuality })}
            aria-label="Calidad de grabación"
          >
            {(Object.keys(QUALITY) as RecordQuality[]).map((q) => (
              <option key={q} value={q}>
                {QUALITY[q].label}
              </option>
            ))}
          </select>
          {rec.phase === 'idle' ? (
            <button
              className="inline-flex items-center gap-1.5 rounded-md bg-rose-500 px-2 py-0.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-40"
              onClick={beginRecording}
              disabled={!supported || working}
              title={supported ? 'Graba el lienzo limpio (sin interfaz) con voz y efectos en MP4 (H.264), fotograma a fotograma sin saltos; duración mínima 3 s' : 'Este navegador no admite la grabación del lienzo'}
            >
              <Video size={14} /> Grabar video
            </button>
          ) : (
            <button
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-200 px-2 py-0.5 text-xs font-semibold text-ink-950 hover:bg-white"
              onClick={stopRecording}
            >
              <Square size={14} /> {rec.phase === 'recording' ? 'Detener' : 'Cancelar'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
