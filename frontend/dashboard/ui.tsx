// Briques d'interface partagées par l'application : boîte de dialogue native, contrôle segmenté, tag d'avertissement,
// touche de clavier, horloge, fermeture des menus au clic extérieur.

import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Couleurs des séries d'une courbe, dans un ordre fixe (palette catégorielle validée pour fond sombre). */
export const SERIES_COLORS = ['#4a9cf0', '#ec7a3c', '#22b393', '#c99130'] as const;
export const ICON = { size: 16, strokeWidth: 1.6 } as const;
export const SMALL_ICON = { size: 14, strokeWidth: 1.6 } as const;

/** Touche de commande affichée selon le système : ⌘ sur Mac, Ctrl ailleurs. */
export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl ';

/** Horloge partagée pour les anciennetés (« 12 s ago ») : un seul intervalle par composant monté. */
export function useNow(every = 1_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

/** Ferme un menu au clic en dehors ou sur Échap, puis rend le focus au bouton qui l'a ouvert. */
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) closeRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeRef.current();
      ref.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    };
    addEventListener('pointerdown', onPointer);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('pointerdown', onPointer);
      removeEventListener('keydown', onKey);
    };
  }, [open]);
  return ref;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** <dialog> modal : focus piégé et touche Échap gérés par le navigateur. */
export function Dialog({ open, onClose, title, subtitle, children, footer, wide }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // showModal() donne le focus au premier bouton (Fermer) : on le rend au champ marqué data-autofocus.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={wide ? 'dialog wide' : 'dialog'}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // clic sur le voile
      }}
    >
      {open && (
        <div className="dialog-inner">
          <header className="dialog-head">
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
              <X {...ICON} />
            </button>
          </header>
          <div className="dialog-body">{children}</div>
          {footer && <footer className="dialog-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, size = 'm' }: {
  value: T;
  options: readonly T[] | readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
  size?: 's' | 'm';
}) {
  return (
    <div className={`segmented ${size}`} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const { value: v, label: text } = typeof option === 'string' ? { value: option, label: option } : option;
        return (
          <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** Signale qu'une série est alimentée par un substitut : jamais présentée comme la série du catalogue. */
export function ProxyTag({ warnings }: { warnings: string[] }) {
  const text = warnings.find((w) => w.startsWith('Valeurs stockées = substitut')) ?? 'Substitute data';
  return (
    <span className="tag proxy" title={text}>
      proxy
    </span>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} style={{ width: `${88 - i * 17}%` }} />
      ))}
    </div>
  );
}
