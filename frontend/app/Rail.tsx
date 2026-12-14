// Rail de navigation : marque, vues (Desk, Regime, Back-test, Portfolio, Assistant), volet agent ⌘J (absent sur l'Assistant),
// recherche ⌘K, invitations et compte. Colonne d'icônes à gauche sur grand écran, barre horizontale en haut sur mobile
// (sans le bouton d'invitation, qui reste dans la palette ⌘K) ; une info-bulle nomme chaque icône.

import { BriefcaseBusiness, Compass, History, LayoutGrid, LogOut, MessageSquare, RotateCcw, Search, Sparkles, UserPlus, type LucideIcon } from 'lucide-react';
import { useAgent } from '../agent/store.ts';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../dashboard/api.ts';
import { useDesk, useUi } from '../dashboard/store.ts';
import { ICON, Kbd, MOD_KEY, useDismiss } from '../dashboard/ui.tsx';
import { hashOf, type Route } from './route.ts';

/** Marque : une courbe des taux d'un trait dans un carré, la même que sur la page de connexion. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" width={24} height={24} aria-hidden="true">
      <rect x="0.5" y="0.5" width="23" height="23" rx="4" />
      <path d="M5 17.5 C 8 12.5, 10.5 11, 13 10.5 S 17 9.4, 19 9" />
      <circle cx="19" cy="9" r="1.6" />
    </svg>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return <span className="rail-tip" aria-hidden="true">{children}</span>;
}

function RailLink({ href, icon: Icon, label, current }: { href: string; icon: LucideIcon; label: string; current: boolean }) {
  return (
    <a className="rail-item" href={href} aria-label={label} aria-current={current ? 'page' : undefined}>
      <Icon {...ICON} aria-hidden="true" />
      <Tip>{label}</Tip>
    </a>
  );
}

function RailButton({ icon: Icon, label, hint, onClick, pressed, className }: { icon: LucideIcon; label: string; hint?: ReactNode; onClick: () => void; pressed?: boolean; className?: string }) {
  return (
    <button type="button" className={className ? `rail-item ${className}` : 'rail-item'} aria-label={label} aria-pressed={pressed} onClick={onClick}>
      <Icon {...ICON} aria-hidden="true" />
      <Tip>{label}{hint}</Tip>
    </button>
  );
}

export function Rail({ route }: { route: Route }) {
  const openUi = useUi((s) => s.open);
  const agentOpen = useAgent((s) => s.open);
  const toggleAgent = useAgent((s) => s.toggle);
  return (
    <nav className="rail" aria-label="Main">
      <a className="rail-brand" href={`#${hashOf('desk')}`} aria-label="macroAdvisor, go to the Desk">
        <BrandMark />
      </a>
      <div className="rail-group">
        <RailLink href={`#${hashOf('desk')}`} icon={LayoutGrid} label="Desk" current={route === 'desk'} />
        <RailLink href={`#${hashOf('regime')}`} icon={Compass} label="Macro regime" current={route === 'regime'} />
        <RailLink href={`#${hashOf('backtest')}`} icon={History} label="Back-test" current={route === 'backtest'} />
        <RailLink href={`#${hashOf('portfolio')}`} icon={BriefcaseBusiness} label="Portfolio" current={route === 'portfolio'} />
        <RailLink href={`#${hashOf('assistant')}`} icon={Sparkles} label="Assistant" current={route === 'assistant'} />
      </div>
      <div className="rail-group rail-end">
        {route !== 'assistant' && (
          <RailButton icon={MessageSquare} label="Agent panel" hint={<Kbd>{MOD_KEY}J</Kbd>} pressed={agentOpen} onClick={() => toggleAgent()} />
        )}
        <RailButton icon={Search} label="Search and commands" hint={<Kbd>{MOD_KEY}K</Kbd>} onClick={() => openUi({ palette: true })} />
        <RailButton icon={UserPlus} label="Invite a colleague" className="rail-optional" onClick={() => openUi({ invite: true })} />
        <AccountMenu />
      </div>
    </nav>
  );
}

function AccountMenu() {
  const { user, signOut } = useAuth();
  const reset = useDesk((s) => s.reset);
  const [open, setOpen] = useState(false);
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  const name = user?.username ?? '';
  return (
    <div className="menu rail-menu" ref={ref}>
      <button type="button" className="rail-item rail-avatar" aria-label={`Account: ${name}`} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
        {!open && <Tip>{name}</Tip>}
      </button>
      {open && (
        <div className="menu-pop rail-pop" role="menu" aria-label="Account">
          <p className="menu-head">
            <strong>{name}</strong>
            <span>Layout saved in this browser session only.</span>
          </p>
          <button type="button" role="menuitem" className="menu-item compact" onClick={() => (setOpen(false), reset(), (location.hash = hashOf('desk')))}>
            <RotateCcw {...ICON} /> <span><strong>Reset the layout</strong></span>
          </button>
          <button type="button" role="menuitem" className="menu-item compact" onClick={() => void signOut()}>
            <LogOut {...ICON} /> <span><strong>Sign out</strong></span>
          </button>
        </div>
      )}
    </div>
  );
}
