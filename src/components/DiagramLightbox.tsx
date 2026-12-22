import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { registerOverlayBackHandler } from '../utils/historyNav';

interface DiagramLightboxProps {
  src: string;
  alt?: string;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const STEP_SCALE = 0.5;
const DOUBLE_TAP_WINDOW_MS = 320;
const DOUBLE_TAP_MAX_DRIFT_PX = 24;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(value.toFixed(2))));
}

function getTouchDistance(touches: React.TouchList): number {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

export const DiagramLightbox: React.FC<DiagramLightboxProps> = ({
  src,
  alt = 'Diagram preview',
  onClose,
}) => {
  const [scale, setScale] = useState(1);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const touchStartPointRef = useRef<{ x: number; y: number } | null>(null);
  const touchMovedRef = useRef<boolean>(false);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const zoomIn = useCallback(() => {
    setScale((prev) => clampScale(prev + STEP_SCALE));
  }, []);

  const zoomOut = useCallback(() => {
    setScale((prev) => clampScale(prev - STEP_SCALE));
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
  }, []);

  const toggleDoubleZoom = useCallback(() => {
    setScale((prev) => (prev > 1 ? 1 : 2));
  }, []);

  // Register on browser Back stack so Android Back closes the lightbox first
  useEffect(() => {
    return registerOverlayBackHandler('diagram-lightbox', () => {
      onCloseRef.current();
    });
  }, []);

  useEffect(() => {
    closeButtonRef.current?.focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomIn();
      } else if (e.key === '-') {
        e.preventDefault();
        zoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [resetZoom, zoomIn, zoomOut]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchStartDistRef.current = getTouchDistance(e.touches);
      pinchStartScaleRef.current = scale;
      touchStartPointRef.current = null;
      touchMovedRef.current = true;
    } else if (e.touches.length === 1) {
      touchStartPointRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
      };
      touchMovedRef.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current !== null && pinchStartDistRef.current > 0) {
      const dist = getTouchDistance(e.touches);
      const ratio = dist / pinchStartDistRef.current;
      setScale(clampScale(pinchStartScaleRef.current * ratio));
      return;
    }
    if (e.touches.length === 1 && touchStartPointRef.current) {
      const dx = Math.abs(e.touches[0].clientX - touchStartPointRef.current.x);
      const dy = Math.abs(e.touches[0].clientY - touchStartPointRef.current.y);
      if (dx > 10 || dy > 10) {
        touchMovedRef.current = true;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStartDistRef.current = null;
    }

    // Detect single-finger double-tap on the image to toggle 1x / 2x zoom cleanly
    if (
      e.touches.length === 0 &&
      !touchMovedRef.current &&
      touchStartPointRef.current &&
      e.target instanceof HTMLImageElement
    ) {
      const now = Date.now();
      const pt = touchStartPointRef.current;
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time <= DOUBLE_TAP_WINDOW_MS &&
        Math.hypot(pt.x - prevTap.x, pt.y - prevTap.y) <= DOUBLE_TAP_MAX_DRIFT_PX
      ) {
        lastTapRef.current = null;
        toggleDoubleZoom();
      } else {
        lastTapRef.current = { time: now, x: pt.x, y: pt.y };
      }
    }
    touchStartPointRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setScale((prev) => clampScale(prev + delta));
  };

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Diagram zoom viewer'}
      className="fixed inset-0 z-[80] flex flex-col bg-slate-950/90 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      {/* Top Controls Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950/80 px-4 py-3 text-white shrink-0">
        <p className="truncate text-xs font-medium text-slate-300 sm:text-sm">
          {alt || 'Diagram Viewer'}
        </p>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={zoomOut}
            disabled={scale <= MIN_SCALE}
            aria-label="Zoom out"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <span
            aria-live="polite"
            className="min-w-[3.5rem] text-center font-mono text-xs font-semibold tabular-nums text-white"
          >
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={scale >= MAX_SCALE}
            aria-label="Zoom in"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            disabled={scale === 1}
            aria-label="Reset zoom"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close diagram viewer"
            className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Scrollable / Pinch-Zoomable / Pan-Friendly Stage */}
      <div
        className="exam-scroll-container flex flex-1 overflow-auto p-4 sm:p-6"
        style={{ touchAction: 'pan-x pan-y' }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onWheel={handleWheel}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div
          className="diagram-white-frame m-auto shrink-0 rounded-md bg-white p-2 shadow-2xl"
          style={{
            width: scale > 1 ? `${Math.round(scale * 100)}%` : 'auto',
            maxWidth: scale > 1 ? 'none' : '100%',
          }}
        >
          <img
            src={src}
            alt={alt}
            onDoubleClick={toggleDoubleZoom}
            className="block h-auto w-auto select-none object-contain"
            style={
              scale > 1
                ? { width: '100%', maxWidth: 'none', maxHeight: 'none' }
                : { maxWidth: '100%', maxHeight: '82vh' }
            }
          />
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modal, document.body);
};
