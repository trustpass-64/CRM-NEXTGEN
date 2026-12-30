import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import './index.css';

// Google Maps Platform demo-project quota & auth-failure listener (must install before React mounts)
declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

const dispatchGmpQuota = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const prevAuthFailure = window.gm_authFailure;
window.gm_authFailure = () => {
  dispatchGmpQuota();
  if (typeof prevAuthFailure === 'function') prevAuthFailure();
};

const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args
    .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : ''))
    .join(' ');
  if (/OverQuotaMapError|QuotaExceededError|Google Maps JavaScript API error/i.test(joined)) {
    dispatchGmpQuota();
  }
  originalConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
