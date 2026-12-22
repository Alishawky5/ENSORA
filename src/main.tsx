import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW() {
      // PWA + Web Push handler active cleanly on root scope
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
