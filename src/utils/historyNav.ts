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
    window.history.pushState({ jeeCbtOverlay: id }, '');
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
        if (window.history.state && (window.history.state as { jeeCbtOverlay?: string }).jeeCbtOverlay === id) {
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

export function resetOverlayBackStackForTest(): void {
  overlayStack.length = 0;
  ignoreNextPopCount = 0;
}
