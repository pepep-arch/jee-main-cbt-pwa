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

const blurListeners = new Set<() => void>();
let blurListenerAttached = false;

function handleSharedBlur() {
  for (const fn of blurListeners) fn();
}

function subscribeSharedBlur(fn: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  blurListeners.add(fn);
  if (!blurListenerAttached) {
    blurListenerAttached = true;
    window.addEventListener('blur', handleSharedBlur);
  }
  return () => {
    blurListeners.delete(fn);
    if (blurListeners.size === 0 && blurListenerAttached) {
      blurListenerAttached = false;
      window.removeEventListener('blur', handleSharedBlur);
    }
  };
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
  const resetTriggerTimerRef = useRef<number | null>(null);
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

  const scheduleTriggerReset = useCallback(() => {
    if (resetTriggerTimerRef.current !== null) {
      window.clearTimeout(resetTriggerTimerRef.current);
    }
    // Clear trailing click suppression shortly after pointer release so opening a
    // portaled modal (whose backdrop absorbs the real click) cannot leave it stuck.
    resetTriggerTimerRef.current = window.setTimeout(() => {
      resetTriggerTimerRef.current = null;
      triggeredRef.current = false;
    }, 350);
  }, []);

  useEffect(() => {
    const handleBlur = () => {
      clearTimer();
      triggeredRef.current = false;
    };
    const unsubscribeBlur = subscribeSharedBlur(handleBlur);
    return () => {
      unsubscribeBlur();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      if (resetTriggerTimerRef.current !== null) {
        window.clearTimeout(resetTriggerTimerRef.current);
      }
    };
  }, [clearTimer]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabled) return;
      if (!e.isPrimary) {
        clearTimer();
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isInteractiveTarget(e.target)) return;

      triggeredRef.current = false;
      if (resetTriggerTimerRef.current !== null) {
        window.clearTimeout(resetTriggerTimerRef.current);
        resetTriggerTimerRef.current = null;
      }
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
        scheduleTriggerReset();
      }, delayMs);
    },
    [clearTimer, delayMs, disabled, scheduleTriggerReset]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!e.isPrimary || !startPosRef.current || timerRef.current === null) return;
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
      if (resetTriggerTimerRef.current !== null) {
        window.clearTimeout(resetTriggerTimerRef.current);
        resetTriggerTimerRef.current = null;
      }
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
