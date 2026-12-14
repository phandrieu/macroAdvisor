// Monte le dashboard (React) dans l'élément donné et renvoie la fonction de démontage. Appelé par main.ts.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DashboardApp } from './App.tsx';
import './dashboard.css';

export function mountDashboard(host: HTMLElement): () => void {
  const root = createRoot(host);
  root.render(<StrictMode><DashboardApp /></StrictMode>);
  return () => root.unmount();
}
