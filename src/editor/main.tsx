import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { EditorApp } from './EditorApp';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <EditorApp />
  </StrictMode>,
);
