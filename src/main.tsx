import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import 'katex/dist/katex.min.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { pwaUpdateController } from './utils/pwaUpdate';

// Register offline-first Service Worker without reloading during an active exam.
// New deployments stay waiting until after exam submission or the next launch.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      pwaUpdateController.notifyNeedRefresh();
    },
    onNeedReload() {
      pwaUpdateController.notifyNeedReload();
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration?.waiting) {
        pwaUpdateController.notifyWaitingOnLaunch();
      }
    },
  });
  pwaUpdateController.setUpdateServiceWorker(() => updateSW(true));
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
