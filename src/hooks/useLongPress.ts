import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';

export interface UseLongPressOptions {
  delayMs?: number;
  moveThresholdPx?: number;
  disabled?: boolean;
  onLongPress: () => void;
}

export interface LongPressHandlers {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onClickCapture: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('button, a, input, textarea, select, label, [role="button"], [data-no-longpress="true"]')
  );
}

/**
 * Fires `onLongPress` after holding a pointer/touch for ~450ms without dragging > 10px.
 * Automatically ignores interactive child controls (buttons, stars, inputs) and suppresses
 * the trailing click event after a successful long press.
 */
export function useLongPress({
  delayMs = 450,
  moveThresholdPx = 10,
  disabled = false,
  onLongPress,
}: UseLongPressOptions): LongPressHandlers {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef(false);
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isInteractiveTarget(e.target)) return;

      triggeredRef.current = false;
      startPosRef.current = { x: e.clientX, y: e.clientY };

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        startPosRef.current = null;
        triggeredRef.current = true;
        try {
          navigator.vibrate?.(15);
        } catch {
          // Ignore environments without vibration support
        }
        onLongPressRef.current();
      }, delayMs);
    },
    [delayMs, disabled]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!startPosRef.current || timerRef.current === null) return;
      const dx = Math.abs(e.clientX - startPosRef.current.x);
      const dy = Math.abs(e.clientY - startPosRef.current.y);
      if (dx > moveThresholdPx || dy > moveThresholdPx) {
        clearTimer();
      }
    },
    [clearTimer, moveThresholdPx]
  );

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (triggeredRef.current) {
      triggeredRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (disabled || isInteractiveTarget(e.target)) return;
      // Avoid native mobile long-press context menu interrupting folder sheet gesture
      if (triggeredRef.current || timerRef.current !== null) {
        e.preventDefault();
      }
    },
    [disabled]
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: clearTimer,
    onPointerCancel: clearTimer,
    onPointerLeave: clearTimer,
    onClickCapture,
    onContextMenu,
  };
}
