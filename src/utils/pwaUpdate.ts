export type AppExamLifecycleState = 'booting' | 'exam' | 'idle';

export interface PwaUpdateController {
  setExamState: (state: AppExamLifecycleState) => void;
  getExamState: () => AppExamLifecycleState;
  setUpdateServiceWorker: (fn: (() => Promise<void>) | null) => void;
  setCheckForUpdate: (fn: (() => Promise<'updated' | 'up_to_date' | 'offline' | 'error'>) | null) => void;
  checkAndApplyUpdate: () => Promise<'updated' | 'up_to_date' | 'offline' | 'error'>;
  notifyNeedRefresh: () => void;
  notifyNeedReload: () => void;
  notifyWaitingOnLaunch: () => void;
  applyDeferredUpdateAfterExam: () => Promise<boolean>;
  hasPendingUpdate: () => boolean;
}

const RELOAD_GUARD_KEY = 'jee_cbt_sw_last_reload_at';
const RELOAD_GUARD_WINDOW_MS = 10_000;

export function createPwaUpdateController(options?: {
  reload?: () => void;
  now?: () => number;
  getLastReloadAt?: () => number | null;
  setLastReloadAt?: (ts: number) => void;
}): PwaUpdateController {
  let examState: AppExamLifecycleState = 'booting';
  let updateSW: (() => Promise<void>) | null = null;
  let checkForUpdateFn: (() => Promise<'updated' | 'up_to_date' | 'offline' | 'error'>) | null = null;
  let pendingRefresh = false;
  let pendingReload = false;
  let waitingOnLaunch = false;
  let applyingUpdate = false;

  const now = options?.now ?? (() => Date.now());
  const reload =
    options?.reload ??
    (() => {
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    });
  const getLastReloadAt =
    options?.getLastReloadAt ??
    (() => {
      try {
        const raw = window.sessionStorage.getItem(RELOAD_GUARD_KEY);
        if (!raw) return null;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : null;
      } catch {
        return null;
      }
    });
  const setLastReloadAt =
    options?.setLastReloadAt ??
    ((ts: number) => {
      try {
        window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(ts));
      } catch {
        // Ignore sessionStorage restrictions
      }
    });

  const canSafelyReload = (): boolean => {
    const last = getLastReloadAt();
    if (last !== null && now() - last < RELOAD_GUARD_WINDOW_MS) {
      return false;
    }
    return true;
  };

  const triggerReload = (): boolean => {
    if (!canSafelyReload()) return false;
    pendingReload = false;
    pendingRefresh = false;
    waitingOnLaunch = false;
    setLastReloadAt(now());
    reload();
    return true;
  };

  const applyPendingUpdate = async (): Promise<boolean> => {
    if (examState !== 'idle' || applyingUpdate) {
      return false;
    }
    if (pendingReload) {
      return triggerReload();
    }
    if ((pendingRefresh || waitingOnLaunch) && updateSW) {
      if (!canSafelyReload()) {
        return false;
      }
      applyingUpdate = true;
      pendingRefresh = false;
      waitingOnLaunch = false;
      try {
        await updateSW();
        return true;
      } finally {
        applyingUpdate = false;
      }
    }
    return false;
  };

  return {
    setExamState(nextState: AppExamLifecycleState) {
      const prevState = examState;
      examState = nextState;

      // On launch (booting -> idle), if an update was already waiting before this launch,
      // apply it cleanly before the user starts an exam.
      if (prevState === 'booting' && nextState === 'idle' && (waitingOnLaunch || pendingReload)) {
        void applyPendingUpdate();
      }
    },

    getExamState() {
      return examState;
    },

    setUpdateServiceWorker(fn) {
      updateSW = fn;
      if (examState === 'idle' && waitingOnLaunch && updateSW) {
        void applyPendingUpdate();
      }
    },

    setCheckForUpdate(fn) {
      checkForUpdateFn = fn;
    },

    async checkAndApplyUpdate() {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return 'offline';
      }
      if (pendingRefresh || waitingOnLaunch || pendingReload) {
        const applied = await applyPendingUpdate();
        if (applied) return 'updated';
      }
      if (!checkForUpdateFn) {
        return 'up_to_date';
      }
      return checkForUpdateFn();
    },

    notifyNeedRefresh() {
      // Never reload mid-exam (or while booting before checking IndexedDB for an active exam).
      // Keep the new SW waiting so it applies right after exam submission or on the next launch.
      pendingRefresh = true;
    },

    notifyNeedReload() {
      if (examState === 'exam' || examState === 'booting') {
        pendingReload = true;
        return;
      }
      triggerReload();
    },

    notifyWaitingOnLaunch() {
      waitingOnLaunch = true;
      if (examState === 'idle' && updateSW) {
        void applyPendingUpdate();
      }
    },

    async applyDeferredUpdateAfterExam() {
      examState = 'idle';
      return applyPendingUpdate();
    },

    hasPendingUpdate() {
      return pendingRefresh || pendingReload || waitingOnLaunch;
    },
  };
}

export const pwaUpdateController = createPwaUpdateController();
