// The right rail: the room's name and its buttons on top, then tabs (the log with chat under it, the
// card being looked at, the mana sources), and the turn bar docked at the bottom. It folds away to
// leave the table the whole width; the turn bar then floats in the bottom right corner.
import { getPref, onPref, setPref } from '../prefs.js';
import { h } from './dom.js';

export type RailTab = 'log' | 'chat' | 'card' | 'mana' | 'words';
export const RAIL_TABS: readonly RailTab[] = ['log', 'chat', 'card', 'mana', 'words'];
const TAB_LABEL: Readonly<Record<RailTab, string>> = { log: 'Log', chat: 'Chat', card: 'Card', mana: 'Mana', words: 'Keywords' };
const TAB_TITLE: Readonly<Record<RailTab, string>> = {
  log: 'What happened at the table',
  chat: 'Only what people have said',
  card: 'The card you last pointed at, with its full text',
  mana: 'What your lands and other cards tap for',
  words: 'What flying, reach, menace and every other keyword mean',
};
export const RAIL_PREF = 'rail';

interface RailPrefs {
  collapsed?: boolean;
  tab?: RailTab;
}

export function railPrefs(): Required<RailPrefs> {
  const stored = getPref<RailPrefs>(RAIL_PREF, {});
  return { collapsed: stored.collapsed === true, tab: RAIL_TABS.includes(stored.tab as RailTab) ? (stored.tab as RailTab) : 'log' };
}

export interface RailParts {
  /** The first row: the mark, the room title, Settings, Leave. The fold button is added at its end. */
  brand: HTMLElement;
  /** Something of the table's own under the first row. */
  extra?: HTMLElement;
  panels: Record<RailTab, HTMLElement>;
  /** The turn bar. */
  dock: HTMLElement;
}

export class Rail {
  readonly element: HTMLElement;
  /** The panel area, for add-ons with a panel of their own. */
  readonly body: HTMLElement;
  /** Where the turn bar sits. */
  readonly dock: HTMLElement;
  private readonly tabs: Record<RailTab, HTMLButtonElement>;
  private readonly toggle: HTMLButtonElement;
  private readonly available = new Set<RailTab>(RAIL_TABS);
  private tab: RailTab;
  private collapsed: boolean;
  private seenLog = -1;
  private host: HTMLElement | null = null;
  /** Folded or opened from the Settings window. */
  private readonly unsubscribe: () => void;

  constructor(private readonly parts: RailParts) {
    const prefs = railPrefs();
    this.tab = prefs.tab;
    this.collapsed = prefs.collapsed;
    const tab = (id: RailTab): HTMLButtonElement =>
      h('button.rail-tab', { type: 'button', role: 'tab', title: TAB_TITLE[id], dataset: { tab: id }, onclick: () => this.select(id) }, TAB_LABEL[id]);
    this.tabs = { log: tab('log'), chat: tab('chat'), card: tab('card'), mana: tab('mana'), words: tab('words') };
    this.toggle = h('button.btn.ghost.small.rail-toggle', { type: 'button', onclick: () => this.setCollapsed(!this.collapsed) });
    parts.brand.append(this.toggle);
    for (const id of RAIL_TABS) parts.panels[id].classList.add('rail-panel');
    this.body = h('div.rail-body', null, ...RAIL_TABS.map((id) => parts.panels[id]));
    this.dock = h('div.turn-dock', null, parts.dock);
    this.element = h('aside.side', null, parts.brand, ...(parts.extra ? [parts.extra] : []), h('div.rail-tabs', { role: 'tablist' }, ...RAIL_TABS.map((id) => this.tabs[id])), this.body, this.dock);
    this.draw();
    this.unsubscribe = onPref(RAIL_PREF, () => {
      const collapsed = railPrefs().collapsed;
      if (collapsed === this.collapsed) return;
      this.collapsed = collapsed;
      this.draw();
    });
  }

  destroy(): void {
    this.unsubscribe();
  }

  /** The table's root gets a class while the rail is folded, so the play area can use the room. */
  attach(host: HTMLElement): void {
    this.host = host;
    this.draw();
  }

  get current(): RailTab {
    return this.tab;
  }

  get isCollapsed(): boolean {
    return this.collapsed;
  }

  select(tab: RailTab, remember = true): void {
    if (!this.available.has(tab)) return;
    this.tab = tab;
    if (remember) this.save();
    this.draw();
  }

  /** A tab that does not apply to this table (mana sources in a rules game) is left out. */
  setAvailable(tab: RailTab, on: boolean): void {
    if (on === this.available.has(tab)) return;
    if (on) this.available.add(tab);
    else this.available.delete(tab);
    if (!on && this.tab === tab) this.tab = 'log';
    this.draw();
  }

  setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.save();
    this.draw();
  }

  private seenChat = 0;
  /** How much has been said, as last told. */
  private heardChat = 0;

  /** Told how much has been said: a dot marks the Chat tab while some of it is unread. */
  noteChat(said: number): void {
    this.heardChat = said;
    if (!this.collapsed && this.tab === 'chat') this.seenChat = said;
    this.tabs.chat.classList.toggle('unread', said > this.seenChat);
  }

  /** Told how long the log is: a dot marks the Log tab while there are lines the player has not seen. */
  noteLog(lines: number): void {
    const watching = !this.collapsed && this.tab === 'log';
    if (watching || this.seenLog < 0 || lines < this.seenLog) this.seenLog = lines;
    const unread = lines > this.seenLog;
    this.tabs.log.classList.toggle('unread', unread);
    this.toggle.classList.toggle('unread', unread && this.collapsed);
  }

  private save(): void {
    setPref(RAIL_PREF, { collapsed: this.collapsed, tab: this.tab });
  }

  private draw(): void {
    for (const id of RAIL_TABS) {
      const on = id === this.tab;
      this.tabs[id].classList.toggle('current', on);
      this.tabs[id].setAttribute('aria-selected', String(on));
      this.tabs[id].hidden = !this.available.has(id);
      this.parts.panels[id].hidden = !on || !this.available.has(id);
    }
    this.element.classList.toggle('collapsed', this.collapsed);
    this.element.dataset.tab = this.tab;
    this.host?.classList.toggle('rail-collapsed', this.collapsed);
    this.toggle.textContent = this.collapsed ? '◂ Log' : '▸';
    this.toggle.title = this.collapsed ? 'Show the log, chat and card details' : 'Hide this panel to give the table the whole width';
    this.toggle.setAttribute('aria-label', this.collapsed ? 'Show the side panel' : 'Hide the side panel');
    this.toggle.setAttribute('aria-expanded', String(!this.collapsed));
    if (!this.collapsed && this.tab === 'chat') {
      this.tabs.chat.classList.remove('unread');
      this.seenChat = this.heardChat;
    }
    if (!this.collapsed && this.tab === 'log') {
      this.tabs.log.classList.remove('unread');
      this.toggle.classList.remove('unread');
      this.seenLog = -1;
    }
  }
}
