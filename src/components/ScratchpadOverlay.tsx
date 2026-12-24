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
  color: string;
  size: number;
  isEraser: boolean;
  points: StrokePoint[];
}

interface ScratchpadOverlayProps {
  isOpen: boolean;
  questionKey: string;
  questionLabel: string;
  onClose: () => void;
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
 * Upgraded for iPad / tablet: supports Apple Pencil palm rejection, smooth curves,
 * gentle pressure sensitivity, 40px touch buttons, and side-by-side docked mode.
 */
export const ScratchpadOverlay: React.FC<ScratchpadOverlayProps> = ({
  isOpen,
  questionKey,
  questionLabel,
  onClose,
}) => {
  const [docked, setDocked] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : false
  );
  const [stylusOnly, setStylusOnly] = useState(false);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [eraser, setEraser] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);

  // Only lock background page scroll when displayed as a centered modal overlay.
  useBodyScrollLock(isOpen && !docked);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesByQuestionRef = useRef<Record<string, Stroke[]>>({});
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const drawSingleStroke = useCallback(
    (ctx: CanvasRenderingContext2D, stroke: Stroke, palette: { bg: string; isDark: boolean }) => {
      const pts = stroke.points;
      if (pts.length === 0) return;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke.isEraser ? palette.bg : resolveInkColor(stroke.color, palette.isDark);

      if (pts.length === 1) {
        const p0 = pts[0];
        ctx.lineWidth = stroke.isEraser ? 24 : strokeWidthForPressure(stroke.size, p0.pressure);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x + 0.1, p0.y + 0.1);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (stroke.isEraser) {
        ctx.lineWidth = 24;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2;
          const midY = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Smooth quadratic curves with gentle per-segment pressure variation
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const midX = (prev.x + curr.x) / 2;
        const midY = (prev.y + curr.y) / 2;
        ctx.lineWidth = strokeWidthForPressure(stroke.size, (prev.pressure + curr.pressure) / 2);
        ctx.beginPath();
        if (i === 1) {
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(midX, midY);
        } else {
          const prevPrev = pts[i - 2];
          const prevMidX = (prevPrev.x + prev.x) / 2;
          const prevMidY = (prevPrev.y + prev.y) / 2;
          ctx.moveTo(prevMidX, prevMidY);
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
        }
        ctx.stroke();
      }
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
    for (const s of strokes) drawSingleStroke(ctx, s, palette);
    if (activeStrokeRef.current) drawSingleStroke(ctx, activeStrokeRef.current, palette);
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
    setStrokeCount((strokesByQuestionRef.current[questionKey] ?? []).length);
    const frame = window.requestAnimationFrame(resizeAndRedraw);
    window.addEventListener('resize', resizeAndRedraw);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', resizeAndRedraw);
    };
  }, [isOpen, questionKey, docked, resizeAndRedraw]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pressure: e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (stylusOnly && e.pointerType === 'touch') return;
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p0 = getPoint(e);
    const stroke: Stroke = {
      color: penColor,
      size: 2.3,
      isEraser: eraser,
      points: [p0],
    };
    activeStrokeRef.current = stroke;

    // Fast dot draw immediately
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const palette = getCanvasPalette();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSingleStroke(ctx, stroke, palette);
      ctx.restore();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current || activePointerIdRef.current !== e.pointerId) return;
    const stroke = activeStrokeRef.current;
    const nextPt = getPoint(e);
    const pts = stroke.points;
    const lastPt = pts[pts.length - 1];
    if (Math.hypot(nextPt.x - lastPt.x, nextPt.y - lastPt.y) < 0.75) return;
    pts.push(nextPt);

    // Incremental segment draw for smooth 60–120fps Apple Pencil response
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const palette = getCanvasPalette();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
    activePointerIdRef.current = null;
    if (!activeStrokeRef.current) return;
    const completed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    const prev = strokesByQuestionRef.current[questionKey] ?? [];
    strokesByQuestionRef.current[questionKey] = [...prev, completed];
    setStrokeCount(strokesByQuestionRef.current[questionKey].length);
  };

  const handleUndo = () => {
    const prev = strokesByQuestionRef.current[questionKey] ?? [];
    if (prev.length === 0) return;
    strokesByQuestionRef.current[questionKey] = prev.slice(0, -1);
    setStrokeCount(strokesByQuestionRef.current[questionKey].length);
    redrawCanvas();
  };

  const handleClear = () => {
    strokesByQuestionRef.current[questionKey] = [];
    setStrokeCount(0);
    redrawCanvas();
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className={
        docked
          ? 'pointer-events-none fixed inset-y-0 right-0 z-[80] flex w-full justify-end p-2 sm:p-3 md:w-[48vw] lg:w-[46vw] max-w-[680px]'
          : 'fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 backdrop-blur-[1px] sm:items-center sm:p-4'
      }
      role="dialog"
      aria-modal={!docked}
      aria-label={`Rough Scratchpad for ${questionLabel}`}
      onClick={!docked ? onClose : undefined}
    >
      <div
        className={`pointer-events-auto flex flex-col overflow-hidden border border-slate-200 bg-white shadow-2xl ${
          docked
            ? 'h-full w-full rounded-2xl'
            : 'h-[80dvh] w-full max-w-4xl rounded-t-3xl sm:h-[76dvh] sm:rounded-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Toolbar — 40px tablet-friendly touch targets */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 sm:px-4">
          <div className="flex items-center gap-2 min-w-0">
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
                    className="h-4 w-4 rounded-full border border-black/10"
                    style={{ backgroundColor: c.hex }}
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
              onClick={() => setDocked((v) => !v)}
              aria-label={docked ? 'Expand scratchpad to center' : 'Dock scratchpad to side'}
              title={docked ? 'Expand center' : 'Dock side-by-side'}
              className="hidden md:inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            >
              {docked ? (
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
        <div className="relative min-h-0 flex-1 select-none bg-white pb-[env(safe-area-inset-bottom)]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`h-full w-full touch-none select-none ${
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
    </div>,
    document.body
  );
};
