// Monte l'application React dans l'élément donné. Appelé une fois par main.ts.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

export function mountApp(host: HTMLElement) {
  createRoot(host).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
