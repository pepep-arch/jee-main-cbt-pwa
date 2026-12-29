import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Eraser,
  Maximize2,
  PanelRight,
  PenTool,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
}

interface Stroke {
  questionKey: string;
  color: string;
  size: number;
  isEraser: boolean;
  refWidth: number;
  refHeight: number;
  points: StrokePoint[];
}

interface ScratchpadOverlayProps {
  isOpen: boolean;
  questionKey: string;
  questionLabel: string;
  onClose: () => void;
  /** Controlled docked preference on desktop/tablet (>=768px). */
  docked?: boolean;
  onDockedChange?: (next: boolean) => void;
}

const PEN_COLORS = [
  { id: 'slate', hex: '#0F172A', darkHex: '#E5EDF8', label: 'Primary ink' },
  { id: 'blue', hex: '#2563EB', darkHex: '#60A5FA', label: 'Blue ink' },
  { id: 'red', hex: '#DC2626', darkHex: '#F87171', label: 'Red ink' },
] as const;

function getCanvasPalette() {
  const theme =
    typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'light';
  if (theme === 'dark') {
    return {
      isDark: true,
      bg: '#131C2E',
      grid: '#24324B',
    };
  }
  if (theme === 'warm') {
    return {
      isDark: false,
      bg: '#FAF4E8',
      grid: '#E8DCC8',
    };
  }
  return {
    isDark: false,
    bg: '#FFFFFF',
    grid: '#E2E8F0',
  };
}

function resolveInkColor(baseHex: string, isDark: boolean): string {
  const match = PEN_COLORS.find((c) => c.hex === baseHex);
  if (!match) return baseHex;
  return isDark ? match.darkHex : match.hex;
}

function strokeWidthForPressure(baseSize: number, pressure: number): number {
  const p = Number.isFinite(pressure) && pressure > 0 ? Math.min(1, pressure) : 0.5;
  return baseSize * (0.65 + p * 0.9);
}

/**
 * Optional, in-memory rough-work canvas sheet scoped per question during an exam.
 * Upgraded for iPad / tablet: supports Apple Pencil palm rejection, smooth curves
 * with exact final endpoints, live theme redraws, proportional resize scaling,
 * 40px touch buttons, and true side-by-side docked layout on >=768px screens.
 */
export const ScratchpadOverlay: React.FC<ScratchpadOverlayProps> = ({
  isOpen,
  questionKey,
  questionLabel,
  onClose,
  docked: controlledDocked,
  onDockedChange,
}) => {
  const [internalDocked, setInternalDocked] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : false
  );
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : false
  );
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.dataset.theme === 'dark' : false
  );
  const [stylusOnly, setStylusOnly] = useState(false);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [eraser, setEraser] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);

  const dockedPref = controlledDocked ?? internalDocked;
  const effectiveDocked = dockedPref && isDesktop;

  const setDockedPref = useCallback(
    (next: boolean) => {
      if (onDockedChange) onDockedChange(next);
      else setInternalDocked(next);
    },
    [onDockedChange]
  );

  // Track tablet/desktop breakpoint so resizing below 768px cleanly returns to modal mode.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Only lock background page scroll when displayed as a centered modal overlay.
  useBodyScrollLock(isOpen && !effectiveDocked);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const strokesByQuestionRef = useRef<Record<string, Stroke[]>>({});
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const prevQuestionKeyRef = useRef<string>(questionKey);

  const commitStroke = useCallback((stroke: Stroke) => {
    const prev = strokesByQuestionRef.current[stroke.questionKey] ?? [];
    strokesByQuestionRef.current[stroke.questionKey] = [...prev, stroke];
  }, []);

  const resetActiveStroke = useCallback(
    (commitToOrigin = false) => {
      const pending = activeStrokeRef.current;
      activeStrokeRef.current = null;
      activePointerIdRef.current = null;
      if (commitToOrigin && pending && pending.points.length > 0) {
        commitStroke(pending);
      }
    },
    [commitStroke]
  );

  const drawSingleStroke = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      stroke: Stroke,
      palette: { bg: string; isDark: boolean },
      viewWidth: number,
      viewHeight: number
    ) => {
      const pts = stroke.points;
      if (pts.length === 0) return;

      // Proportionally fit strokes captured at a different viewport/orientation size
      const sameSize =
        Math.abs(stroke.refWidth - viewWidth) < 1 && Math.abs(stroke.refHeight - viewHeight) < 1;
      const scale = sameSize
        ? 1
        : Math.min(
            viewWidth / Math.max(1, stroke.refWidth),
            viewHeight / Math.max(1, stroke.refHeight)
          );
      const offsetX = sameSize ? 0 : (viewWidth - stroke.refWidth * scale) / 2;
      const offsetY = sameSize ? 0 : (viewHeight - stroke.refHeight * scale) / 2;
      const tx = (x: number) => x * scale + offsetX;
      const ty = (y: number) => y * scale + offsetY;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke.isEraser ? palette.bg : resolveInkColor(stroke.color, palette.isDark);

      if (pts.length === 1) {
        const p0 = pts[0];
        ctx.lineWidth = (stroke.isEraser ? 24 : strokeWidthForPressure(stroke.size, p0.pressure)) * scale;
        ctx.beginPath();
        ctx.moveTo(tx(p0.x), ty(p0.y));
        ctx.lineTo(tx(p0.x) + 0.1, ty(p0.y) + 0.1);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (stroke.isEraser) {
        ctx.lineWidth = 24 * scale;
        ctx.beginPath();
        ctx.moveTo(tx(pts[0].x), ty(pts[0].y));
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (tx(pts[i].x) + tx(pts[i + 1].x)) / 2;
          const midY = (ty(pts[i].y) + ty(pts[i + 1].y)) / 2;
          ctx.quadraticCurveTo(tx(pts[i].x), ty(pts[i].y), midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(tx(last.x), ty(last.y));
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Smooth quadratic curves with per-segment pressure variation
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const midX = (tx(prev.x) + tx(curr.x)) / 2;
        const midY = (ty(prev.y) + ty(curr.y)) / 2;
        ctx.lineWidth =
          strokeWidthForPressure(stroke.size, (prev.pressure + curr.pressure) / 2) * scale;
        ctx.beginPath();
        if (i === 1) {
          ctx.moveTo(tx(prev.x), ty(prev.y));
          ctx.lineTo(midX, midY);
        } else {
          const prevPrev = pts[i - 2];
          const prevMidX = (tx(prevPrev.x) + tx(prev.x)) / 2;
          const prevMidY = (ty(prevPrev.y) + ty(prev.y)) / 2;
          ctx.moveTo(prevMidX, prevMidY);
          ctx.quadraticCurveTo(tx(prev.x), ty(prev.y), midX, midY);
        }
        ctx.stroke();
      }

      // Final half-segment so strokes always reach the exact pointer-up point
      const prev = pts[pts.length - 2];
      const last = pts[pts.length - 1];
      ctx.lineWidth = strokeWidthForPressure(stroke.size, last.pressure) * scale;
      ctx.beginPath();
      ctx.moveTo((tx(prev.x) + tx(last.x)) / 2, (ty(prev.y) + ty(last.y)) / 2);
      ctx.lineTo(tx(last.x), ty(last.y));
      ctx.stroke();
      ctx.restore();
    },
    []
  );

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = getCanvasPalette();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);

    // Subtle ruled grid background for neat rough math
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 0.75;
    const grid = 28;
    for (let x = grid; x < width; x += grid) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = grid; y < height; y += grid) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const strokes = strokesByQuestionRef.current[questionKey] ?? [];
    for (const s of strokes) drawSingleStroke(ctx, s, palette, width, height);
    if (activeStrokeRef.current && activeStrokeRef.current.questionKey === questionKey) {
      drawSingleStroke(ctx, activeStrokeRef.current, palette, width, height);
    }
    ctx.restore();
  }, [questionKey, drawSingleStroke]);

  const resizeAndRedraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    redrawCanvas();
  }, [redrawCanvas]);

  // Reset any active stroke when closing or switching questions (committing to origin on question switch)
  useEffect(() => {
    if (!isOpen) {
      resetActiveStroke(false);
    }
  }, [isOpen, resetActiveStroke]);

  useEffect(() => {
    if (prevQuestionKeyRef.current !== questionKey) {
      resetActiveStroke(true);
      prevQuestionKeyRef.current = questionKey;
    }
    if (isOpen) {
      setStrokeCount((strokesByQuestionRef.current[questionKey] ?? []).length);
    }
  }, [isOpen, questionKey, resetActiveStroke]);

  // Live theme switch redraw (supports OS Auto Dark Mode via themeMode="system")
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsDarkTheme(document.documentElement.dataset.theme === 'dark');
      redrawCanvas();
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, [isOpen, redrawCanvas]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(resizeAndRedraw);
    window.addEventListener('resize', resizeAndRedraw);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && wrapperRef.current) {
      ro = new ResizeObserver(() => resizeAndRedraw());
      ro.observe(wrapperRef.current);
    }
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', resizeAndRedraw);
      ro?.disconnect();
    };
  }, [isOpen, questionKey, effectiveDocked, resizeAndRedraw]);

  const strokeCacheRef = useRef<{
    rect: DOMRect;
    ctx: CanvasRenderingContext2D;
    dpr: number;
    palette: ReturnType<typeof getCanvasPalette>;
  } | null>(null);

  const getPointFromRect = (e: React.PointerEvent<HTMLCanvasElement>, rect: DOMRect): StrokePoint => ({
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
    pressure: e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (stylusOnly && e.pointerType === 'touch') return;
    if (activePointerIdRef.current !== null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Some webviews/Safari states reject pointer capture transiently
    }

    const p0 = getPointFromRect(e, rect);
    const stroke: Stroke = {
      questionKey,
      color: penColor,
      size: 2.3,
      isEraser: eraser,
      refWidth: rect.width,
      refHeight: rect.height,
      points: [p0],
    };
    activeStrokeRef.current = stroke;

    // Fast dot draw immediately & cache stroke resources for 120Hz moves
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const palette = getCanvasPalette();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      strokeCacheRef.current = { rect, ctx, dpr, palette };
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSingleStroke(ctx, stroke, palette, rect.width, rect.height);
      ctx.restore();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current || activePointerIdRef.current !== e.pointerId) return;
    const cache = strokeCacheRef.current;
    if (!cache) return;
    const stroke = activeStrokeRef.current;
    const nextPt = getPointFromRect(e, cache.rect);
    const pts = stroke.points;
    const lastPt = pts[pts.length - 1];
    if (Math.hypot(nextPt.x - lastPt.x, nextPt.y - lastPt.y) < 0.75) return;
    pts.push(nextPt);

    // Incremental segment draw for smooth 60–120fps Apple Pencil / stylus response
    const { ctx, palette, dpr } = cache;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.isEraser ? palette.bg : resolveInkColor(stroke.color, palette.isDark);
    ctx.lineWidth = stroke.isEraser
      ? 24
      : strokeWidthForPressure(stroke.size, (lastPt.pressure + nextPt.pressure) / 2);

    ctx.beginPath();
    if (pts.length === 2) {
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo((lastPt.x + nextPt.x) / 2, (lastPt.y + nextPt.y) / 2);
    } else {
      const prevPrev = pts[pts.length - 3];
      ctx.moveTo((prevPrev.x + lastPt.x) / 2, (prevPrev.y + lastPt.y) / 2);
      ctx.quadraticCurveTo(lastPt.x, lastPt.y, (lastPt.x + nextPt.x) / 2, (lastPt.y + nextPt.y) / 2);
    }
    ctx.stroke();
    ctx.restore();
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e && activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }
    const completed = activeStrokeRef.current;
    activePointerIdRef.current = null;
    activeStrokeRef.current = null;
    strokeCacheRef.current = null;
    if (!completed) return;

    commitStroke(completed);
    if (completed.questionKey === questionKey) {
      setStrokeCount((strokesByQuestionRef.current[questionKey] ?? []).length);
    }
    redrawCanvas();
  };

  const handleUndo = () => {
    resetActiveStroke(false);
    const prev = strokesByQuestionRef.current[questionKey] ?? [];
    if (prev.length === 0) {
      redrawCanvas();
      return;
    }
    strokesByQuestionRef.current[questionKey] = prev.slice(0, -1);
    setStrokeCount(strokesByQuestionRef.current[questionKey].length);
    redrawCanvas();
  };

  const handleClear = () => {
    resetActiveStroke(false);
    strokesByQuestionRef.current[questionKey] = [];
    setStrokeCount(0);
    redrawCanvas();
  };

  if (!isOpen) return null;

  const sheetContent = (
    <div
      className={`pointer-events-auto flex flex-col overflow-hidden bg-white ${
        effectiveDocked
          ? 'h-full w-full'
          : 'h-[80dvh] w-full max-w-4xl rounded-t-3xl border border-slate-200 shadow-2xl sm:h-[76dvh] sm:rounded-2xl'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header Toolbar — 40px tablet-friendly touch targets */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1E3A8A]/10 text-[#1E3A8A]">
            <PenTool className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-xs font-bold text-slate-900 sm:text-sm">
              Scratchpad · {questionLabel}
            </h2>
            <p className="truncate text-[10px] text-slate-500">
              {stylusOnly ? 'Stylus-only mode on (palm rejected)' : 'Saved per question during exam'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PEN_COLORS.map((c) => {
            const active = !eraser && penColor === c.hex;
            const swatchColor = isDarkTheme ? c.darkHex : c.hex;
            return (
              <button
                key={c.id}
                type="button"
                aria-label={c.label}
                aria-pressed={active}
                onClick={() => {
                  setEraser(false);
                  setPenColor(c.hex);
                }}
                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-all ${
                  active
                    ? 'border-[#1E3A8A] bg-white ring-2 ring-[#2563EB]/30'
                    : 'border-slate-300 bg-white/70'
                }`}
              >
                <span
                  className="h-4 w-4 rounded-full border border-black/15"
                  style={{ backgroundColor: swatchColor }}
                />
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setEraser((v) => !v)}
            aria-label="Eraser"
            aria-pressed={eraser}
            title="Eraser"
            className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
              eraser
                ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Eraser className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setStylusOnly((v) => !v)}
            aria-label="Stylus only palm rejection"
            aria-pressed={stylusOnly}
            title="Palm rejection (Apple Pencil / stylus only)"
            className={`inline-flex h-10 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
              stylusOnly
                ? 'border-[#059669] bg-[#ECFDF5] text-[#065F46]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Stylus</span>
          </button>

          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={handleUndo}
            aria-label="Undo last stroke"
            title="Undo"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={strokeCount === 0}
            onClick={handleClear}
            aria-label="Clear sheet"
            title="Clear sheet"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setDockedPref(!effectiveDocked)}
            aria-label={effectiveDocked ? 'Expand scratchpad to center' : 'Dock scratchpad to side'}
            title={effectiveDocked ? 'Expand center' : 'Dock side-by-side'}
            className="hidden h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 md:inline-flex"
          >
            {effectiveDocked ? (
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close scratchpad"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-200/80 text-slate-700 hover:bg-slate-300"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Drawing Canvas */}
      <div
        ref={wrapperRef}
        className="relative min-h-0 flex-1 select-none bg-white pb-[env(safe-area-inset-bottom)] [-webkit-touch-callout:none]"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={handlePointerUp}
          className={`h-full w-full touch-none select-none [-webkit-touch-callout:none] ${
            eraser ? 'cursor-cell' : 'cursor-crosshair'
          }`}
        />
        {strokeCount === 0 && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-xs font-medium text-slate-400">
            {stylusOnly
              ? 'Stylus-only active — write with your Apple Pencil or pen'
              : 'Draw rough equations or diagrams here'}
          </p>
        )}
      </div>
    </div>
  );

  // Side-by-side docked mode renders inline inside ExamInterface's flex workspace so <main> shrinks beside it.
  if (effectiveDocked) {
    return (
      <aside
        role="complementary"
        aria-label={`Rough Scratchpad for ${questionLabel}`}
        className="flex h-full w-[44vw] min-w-[300px] max-w-[600px] shrink-0 flex-col border-l border-slate-200 bg-white"
      >
        {sheetContent}
      </aside>
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Rough Scratchpad for ${questionLabel}`}
      onClick={onClose}
    >
      {sheetContent}
    </div>,
    document.body
  );
};
