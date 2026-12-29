import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import 'katex/dist/katex.min.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { pwaUpdateController } from './utils/pwaUpdate';

// Register offline-first Service Worker only in production builds so dev HMR-less
// preview never runs a stale dev SW. In dev, unregister any leftover SW automatically.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        pwaUpdateController.notifyNeedRefresh();
      },
      onNeedReload() {
        pwaUpdateController.notifyNeedReload();
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        if (registration.waiting) {
          pwaUpdateController.notifyWaitingOnLaunch();
        }
        const UPDATE_CHECK_COOLDOWN_MS = 10 * 60 * 1000;
        let lastCheckAt = Date.now();
        const checkUpdate = (force = false) => {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          const now = Date.now();
          if (!force && now - lastCheckAt < UPDATE_CHECK_COOLDOWN_MS) return;
          lastCheckAt = now;
          void registration.update().catch(() => {
            // Ignore transient network errors when checking for SW updates
          });
        };
        window.addEventListener('online', () => checkUpdate(true));
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkUpdate(false);
          }
        });
      },
    });
    pwaUpdateController.setUpdateServiceWorker(() => updateSW(true));
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          const url = reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
          if (url.includes('dev-sw') || url.includes('sw.js')) {
            void reg.unregister();
          }
        }
      })
      .catch(() => {
        // Ignore SW cleanup errors in restricted browser contexts
      });
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
