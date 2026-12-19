import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/retro-diner.css';
import { App } from './ui/App';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found in index.html');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
