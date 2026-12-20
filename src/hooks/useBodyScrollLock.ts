import { useEffect } from 'react';
import type React from 'react';

let lockCount = 0;
let savedOverflow = '';

/**
 * Reference-counted body scroll lock for full-screen modals and drawers.
 * Safe when multiple overlays are stacked (e.g., Bug Report over Scorecard).
 */
export function useBodyScrollLock(active: boolean = true): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    if (lockCount === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        document.body.style.overflow = savedOverflow;
      }
    };
  }, [active]);
}

/**
 * Scrolls the focused input into the center of the visible area after a short
 * delay so Android/iOS virtual keyboards never hide the active field.
 */
export function scrollFieldIntoViewOnFocus(
  e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
): void {
  const target = e.currentTarget;
  window.setTimeout(() => {
    try {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // Ignore unsupported smooth scroll options on older webviews
    }
  }, 180);
}
