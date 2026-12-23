import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eraser, PenTool, Trash2, Undo2, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface StrokePoint {
  x: number;
  y: number;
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
  { id: 'slate', hex: '#0F172A', label: 'Dark ink' },
  { id: 'blue', hex: '#2563EB', label: 'Blue ink' },
  { id: 'red', hex: '#DC2626', label: 'Red ink' },
] as const;

/**
 * Optional, in-memory rough-work canvas sheet scoped per question during an exam.
 * Preserves strokes while switching between questions without bloating IndexedDB.
 */
export const ScratchpadOverlay: React.FC<ScratchpadOverlayProps> = ({
  isOpen,
  questionKey,
  questionLabel,
  onClose,
}) => {
  useBodyScrollLock(isOpen);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesByQuestionRef = useRef<Record<string, Stroke[]>>({});
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [eraser, setEraser] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    // Subtle ruled grid background for neat rough math
    ctx.strokeStyle = '#E2E8F0';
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
    const drawSingle = (stroke: Stroke) => {
      if (stroke.points.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (stroke.isEraser) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 20;
      } else {
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
      }
      ctx.beginPath();
      const first = stroke.points[0];
      ctx.moveTo(first.x, first.y);
      if (stroke.points.length === 1) {
        ctx.lineTo(first.x + 0.1, first.y + 0.1);
      } else {
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    for (const s of strokes) drawSingle(s);
    if (activeStrokeRef.current) drawSingle(activeStrokeRef.current);
    ctx.restore();
  }, [questionKey]);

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
  }, [isOpen, questionKey, resizeAndRedraw]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke: Stroke = {
      color: penColor,
      size: 2.25,
      isEraser: eraser,
      points: [getPoint(e)],
    };
    activeStrokeRef.current = stroke;
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current || activePointerIdRef.current !== e.pointerId) return;
    activeStrokeRef.current.points.push(getPoint(e));
    redrawCanvas();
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
    redrawCanvas();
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
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 backdrop-blur-[1px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Rough Scratchpad for ${questionLabel}`}
      onClick={onClose}
    >
      <div
        className="flex h-[78dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:h-[74dvh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#1E3A8A]/10 text-[#1E3A8A]">
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-slate-900 sm:text-sm">
                Rough Scratchpad · {questionLabel}
              </h2>
              <p className="text-[10px] text-slate-500">Saved per question while this exam stays open</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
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
                  className={`flex h-7 w-7 items-center justify-center rounded-full border transition-all ${
                    active ? 'border-[#1E3A8A] ring-2 ring-[#2563EB]/30' : 'border-slate-300'
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full"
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
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                eraser
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Eraser className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={strokeCount === 0}
              onClick={handleUndo}
              aria-label="Undo last stroke"
              title="Undo"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={strokeCount === 0}
              onClick={handleClear}
              aria-label="Clear sheet"
              title="Clear sheet"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close scratchpad"
              className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-200/80 text-slate-700 hover:bg-slate-300"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Drawing Canvas */}
        <div className="relative min-h-0 flex-1 bg-white pb-[env(safe-area-inset-bottom)]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`h-full w-full touch-none ${eraser ? 'cursor-cell' : 'cursor-crosshair'}`}
          />
          {strokeCount === 0 && (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-400">
              Draw rough equations or diagrams here
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
