// Palette ⌘K (Ctrl+K hors Mac) : chercher une série et l'ajouter au Desk (Entrée : courbe, Maj+Entrée : chiffre clé),
// lancer une commande (vues, dont le portefeuille, widgets, volet agent, régime ou back-test expliqués par l'agent), ou poser une question
// libre à l'agent (« Ask the agent », dans le volet de droite), depuis n'importe quelle vue. Sur la vue Assistant,
// qui a sa propre saisie, les commandes du volet agent et la question libre sont masquées.
// Liste au format combobox + listbox : les flèches déplacent la sélection, le focus reste dans le champ.
// La recherche elle-même est dans palette.ts (module pur, testé).

import { ArrowRight, BriefcaseBusiness, ChartSpline, Compass, CornerDownLeft, Gauge, History, LayoutGrid, LogOut, PanelRight, RotateCcw, Rss, Search, Sparkles, UserPlus, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useAuth, useCatalog } from '../dashboard/api.ts';
import { frequencyName, zoneCode } from '../dashboard/format.ts';
import { showNewWidget, useDesk, useUi } from '../dashboard/store.ts';
import { Kbd, MOD_KEY, ProxyTag, SMALL_ICON } from '../dashboard/ui.tsx';
import { askAgent, useAgent } from '../agent/store.ts';
import { assessPrompt } from '../backtest/model.ts';
import { hashOf, type Route } from './route.ts';
import { buildPalette, flatten, step, type Command, type PaletteItem } from './palette.ts';
import { explainPrompt } from '../regime/model.ts';

type CommandId =
  | 'go-desk' | 'go-regime' | 'go-backtest' | 'go-portfolio' | 'go-assistant' | 'toggle-agent' | 'ask-regime' | 'ask-backtest'
  | 'add-chart' | 'add-stat' | 'add-feed' | 'add-regime' | 'add-agent' | 'invite' | 'reset' | 'sign-out';

const COMMANDS: (Command & { id: CommandId; icon: LucideIcon })[] = [
  { id: 'go-desk', title: 'Go to the Desk', hint: 'View', keywords: 'dashboard home grid widgets', icon: LayoutGrid },
  { id: 'go-regime', title: 'Open the macro regime', hint: 'View', keywords: 'engine quadrant regime fixed income views segments rules signals', icon: Compass },
  { id: 'go-backtest', title: 'Open the back-test', hint: 'View', keywords: 'engine strategy history performance basis points captured hit rate replay', icon: History },
  { id: 'go-portfolio', title: 'Open the portfolio', hint: 'View', keywords: 'isin positions exposure holdings securities favourites saved advice', icon: BriefcaseBusiness },
  { id: 'go-assistant', title: 'Open the Assistant', hint: 'View', keywords: 'chat claude conversation', icon: Sparkles },
  { id: 'toggle-agent', title: 'Show or hide the agent panel', hint: `${MOD_KEY}J`, keywords: 'claude chat side panel conversations threads history', icon: PanelRight },
  { id: 'ask-regime', title: 'Ask Claude to explain the regime', hint: 'Agent', keywords: 'engine macro regime why explain quadrant views get_regime', icon: Sparkles },
  { id: 'ask-backtest', title: 'Ask Claude to assess the back-test', hint: 'Agent', keywords: 'engine strategy history performance get_backtest', icon: Sparkles },
  { id: 'add-chart', title: 'Add a chart…', hint: 'Widget', keywords: 'new plot line curve series', icon: ChartSpline },
  { id: 'add-stat', title: 'Add a key figure…', hint: 'Widget', keywords: 'new stat number kpi tile', icon: Gauge },
  { id: 'add-feed', title: 'Add the release feed', hint: 'Widget', keywords: 'new latest releases vintages publications', icon: Rss },
  { id: 'add-regime', title: 'Add the macro regime panel', hint: 'Widget', keywords: 'new engine quadrant fixed income views', icon: Compass },
  { id: 'add-agent', title: 'Add an agent', hint: 'Widget', keywords: 'new claude question ask', icon: Sparkles },
  { id: 'invite', title: 'Invite a colleague', hint: 'Account', keywords: 'link user account join', icon: UserPlus },
  { id: 'reset', title: 'Reset the layout', hint: 'Desk', keywords: 'default restore widgets', icon: RotateCcw },
  { id: 'sign-out', title: 'Sign out', hint: 'Account', keywords: 'logout log out leave', icon: LogOut },
];
const ICONS = new Map(COMMANDS.map((c) => [c.id, c.icon]));

const FULL = 'The desk is full (24 widgets). Remove one, then try again.';
const optionId = (index: number) => `palette-option-${index}`;
const groupId = (label: string) => `palette-group-${label.toLowerCase().replace(/\s+/g, '-')}`;

export function CommandPalette({ route }: { route: Route }) {
  const open = useUi((s) => s.palette);
  const openUi = useUi((s) => s.open);
  const series = useCatalog((s) => s.series);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [notice, setNotice] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery('');
      setActive(0);
      setNotice('');
      dialog.showModal();
      inputRef.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const panel = route !== 'assistant'; // le volet agent n'existe pas sur la vue Assistant
  const commands = useMemo(() => COMMANDS.filter((c) => {
    if (c.id === `go-${route}`) return false;
    return panel || !['toggle-agent', 'ask-regime', 'ask-backtest'].includes(c.id);
  }), [route, panel]);
  const groups = useMemo(() => buildPalette(query, series, commands, 8, panel), [query, series, commands, panel]);
  const items = useMemo(() => flatten(groups), [groups]);
  const index = items.length ? Math.min(active, items.length - 1) : -1;

  useEffect(() => {
    if (index >= 0) document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const close = () => openUi({ palette: false });
  const added = (id: string | null) => (id === null ? setNotice(FULL) : close());

  function run(item: PaletteItem, alternate: boolean) {
    if (item.type === 'ask') return (close(), askAgent(item.query));
    if (item.type === 'series') return added(showNewWidget(alternate ? 'stat' : 'chart', { series: [item.series.code] }));
    switch (item.command.id as CommandId) {
      case 'go-desk': close(); location.hash = hashOf('desk'); return;
      case 'go-regime': close(); location.hash = hashOf('regime'); return;
      case 'go-backtest': close(); location.hash = hashOf('backtest'); return;
      case 'go-portfolio': close(); location.hash = hashOf('portfolio'); return;
      case 'go-assistant': close(); location.hash = hashOf('assistant'); return;
      case 'toggle-agent': close(); useAgent.getState().toggle(); return;
      case 'add-chart': openUi({ palette: false, picker: 'chart' }); return;
      case 'add-stat': openUi({ palette: false, picker: 'stat' }); return;
      case 'add-feed': return added(showNewWidget('feed'));
      case 'add-regime': return added(showNewWidget('regime'));
      case 'ask-regime': close(); askAgent(explainPrompt()); return;
      case 'ask-backtest': close(); askAgent(assessPrompt()); return;
      case 'add-agent': return added(showNewWidget('agent'));
      case 'invite': openUi({ palette: false, invite: true }); return;
      case 'reset': useDesk.getState().reset(); close(); location.hash = hashOf('desk'); return;
      case 'sign-out': close(); void useAuth.getState().signOut(); return;
    }
  }

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(step(index, event.key === 'ArrowDown' ? 1 : -1, items.length));
    } else if (event.key === 'Enter' && index >= 0) {
      event.preventDefault();
      run(items[index], event.shiftKey);
    }
  };

  let position = -1;
  return (
    <dialog
      ref={dialogRef}
      className="palette"
      aria-label="Search and commands"
      onClose={close}
      onCancel={(e) => (e.preventDefault(), close())}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {open && (
        <div className="palette-inner">
          <div className="palette-search">
            <Search size={17} strokeWidth={1.6} aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => (setQuery(e.target.value), setActive(0), setNotice(''))}
              onKeyDown={onKey}
              placeholder={panel ? 'Search a series, run a command, or ask the agent…' : 'Search a series or run a command…'}
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-autocomplete="list"
              aria-activedescendant={index >= 0 ? optionId(index) : undefined}
              aria-label="Search series and commands, or type a question"
              spellCheck={false}
              autoComplete="off"
            />
            <Kbd>esc</Kbd>
          </div>

          {notice && <p className="palette-notice" role="alert">{notice}</p>}

          <div id="palette-list" className="palette-list" role="listbox" aria-label="Results">
            {items.length === 0 && (
              <p className="palette-empty">Nothing matches “{query}”.{panel ? ' Type a few more characters to ask the agent instead.' : ''}</p>
            )}
            {groups.map((group) => (
              <div key={group.label} role="group" aria-labelledby={groupId(group.label)}>
                <p className="palette-group" id={groupId(group.label)} role="presentation">{group.label}</p>
                {group.items.map((item) => {
                  position += 1;
                  const at = position;
                  return <Row key={item.id} item={item} id={optionId(at)} selected={at === index} onHover={() => at !== index && setActive(at)} onRun={(alternate) => run(item, alternate)} />;
                })}
              </div>
            ))}
          </div>

          <footer className="palette-foot" aria-hidden="true">
            <span><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
            <span><Kbd>↵</Kbd> open</span>
            <span><Kbd>⇧</Kbd><Kbd>↵</Kbd> series as key figure</span>
            <span className="palette-count num">{items.length} results</span>
          </footer>
        </div>
      )}
    </dialog>
  );
}

function Row({ item, id, selected, onHover, onRun }: { item: PaletteItem; id: string; selected: boolean; onHover: () => void; onRun: (alternate: boolean) => void }) {
  const common = {
    id,
    role: 'option' as const,
    'aria-selected': selected,
    className: `palette-item palette-${item.type}`,
    onMouseMove: onHover,
    onMouseDown: (e: MouseEvent) => e.preventDefault(), // le focus reste dans le champ
    onClick: (e: MouseEvent) => onRun(e.shiftKey),
  };

  if (item.type === 'ask') {
    return (
      <div {...common}>
        <span className="palette-icon accent"><Sparkles {...SMALL_ICON} /></span>
        <span className="palette-text">
          <span className="palette-title">Ask the agent: “{item.query}”</span>
          <span className="palette-sub">Opens a new conversation in the agent panel, saved to your account</span>
        </span>
        <span className="palette-hint">{selected ? <Kbd><CornerDownLeft size={11} strokeWidth={2} /></Kbd> : <ArrowRight {...SMALL_ICON} />}</span>
      </div>
    );
  }

  if (item.type === 'series') {
    const s = item.series;
    return (
      <div {...common}>
        <span className="palette-icon zone">{zoneCode(s.geo_zone)}</span>
        <span className="palette-text">
          <span className="palette-title">{s.name}{s.substitute && <ProxyTag warnings={[]} />}</span>
          <span className="palette-sub"><code>{s.code}</code> · {s.identifier} · {frequencyName(s.frequency)} · {s.unit_label ?? 'unit unknown'}</span>
        </span>
        <span className="palette-hint">{selected ? <>chart <Kbd>↵</Kbd> figure <Kbd>⇧↵</Kbd></> : null}</span>
      </div>
    );
  }

  const Icon = ICONS.get(item.command.id as CommandId) ?? ArrowRight;
  return (
    <div {...common}>
      <span className="palette-icon"><Icon {...SMALL_ICON} /></span>
      <span className="palette-text">
        <span className="palette-title">{item.command.title}</span>
      </span>
      <span className="palette-hint">{item.command.hint}</span>
    </div>
  );
}
