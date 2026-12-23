export interface OverlayBackEntry {
  id: string;
  onClose: () => void;
}

const overlayStack: OverlayBackEntry[] = [];
let ignoreNextPopCount = 0;

/**
 * Registers an open overlay/modal onto the browser history stack so pressing
 * Android / Browser Back closes the topmost overlay before navigating away.
 * Returns a cleanup function to call when the overlay closes normally (via X/Escape/Confirm).
 */
export function registerOverlayBackHandler(id: string, onClose: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const entry: OverlayBackEntry = { id, onClose };
  overlayStack.push(entry);

  try {
    const existingState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const curOverlay = existingState.jeeCbtOverlay as string | undefined;
    const curStillActive = Boolean(
      curOverlay && overlayStack.some((e) => e !== entry && e.id === curOverlay)
    );
    const nextState = { ...existingState, jeeCbtOverlay: id };
    if (curOverlay && !curStillActive) {
      window.history.replaceState(nextState, '');
    } else {
      window.history.pushState(nextState, '');
    }
  } catch {
    // Ignore history restrictions in sandboxed environments
  }

  let cleanedUp = false;
  return () => {
    if (cleanedUp) return;
    cleanedUp = true;

    const idx = overlayStack.lastIndexOf(entry);
    if (idx !== -1) {
      // Overlay closed programmatically (not via browser Back): remove from stack
      // and pop the matching history entry if it is still the active state.
      overlayStack.splice(idx, 1);
      try {
        if (
          window.history.state &&
          (window.history.state as { jeeCbtOverlay?: string }).jeeCbtOverlay === id
        ) {
          ignoreNextPopCount += 1;
          window.history.back();
        }
      } catch {
        // Ignore history restrictions
      }
    }
  };
}

/**
 * Removes an overlay entry from `overlayStack` WITHOUT triggering an asynchronous
 * `window.history.back()`. Use this when closing an overlay as part of an immediate
 * view transition (e.g., Confirm & Submit moving from `exam` to `review` via
 * `replaceState`) so an async `history.back()` never races with `replaceState`.
 */
export function dismissOverlaySilently(id: string): boolean {
  for (let i = overlayStack.length - 1; i >= 0; i -= 1) {
    if (overlayStack[i].id === id) {
      overlayStack.splice(i, 1);
      return true;
    }
  }
  return false;
}

/**
 * Called at the start of the app's `popstate` handler.
 * Returns:
 * - `'ignored'` if the popstate came from a programmatic overlay close (`history.back()`).
 * - `'overlay_closed'` if an open overlay was closed by this Back press.
 * - `'none'` if no overlay consumed the Back press (caller should handle view navigation).
 */
export function consumeOverlayPopstate(): 'ignored' | 'overlay_closed' | 'none' {
  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount -= 1;
    return 'ignored';
  }

  const top = overlayStack.pop();
  if (top) {
    top.onClose();
    return 'overlay_closed';
  }

  return 'none';
}

export function getOverlayStackLengthForTest(): number {
  return overlayStack.length;
}

export function resetOverlayBackStackForTest(): void {
  overlayStack.length = 0;
  ignoreNextPopCount = 0;
}
