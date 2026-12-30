// The record tab: how this deck has done in your games, from the matches kept in your profile.
// A game is recorded when it is played with the rules engine to its end.
import { identities, isLand, type Identities, type MatchRecord } from '@proxytable/shared';
import { act, onProfile, profile } from '../../progress/profile.js';
import { h, setChildren } from '../dom.js';
import { select, type EditorCtx } from './kit.js';

export interface Opponent {
  /** Who this is, whatever they were called (identities). */
  key: string;
  /** The name they had in the newest of these games. */
  name: string;
  games: number;
  wins: number;
  /** Other names they had in them. */
  also: string[];
  /** The merges that made this one row, for taking them apart. */
  merged: string[];
}

export interface DeckRecord {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  /** 0 to 1. */
  winRate: number;
  averagePlace: number;
  /** Over the games whose length is known; 0 when none is. */
  averageMinutes: number;
  averageTurns: number;
  /** The newest outcomes first. */
  form: MatchRecord['outcome'][];
  /** How you did with each other player at the table. */
  opponents: Opponent[];
  /** Cards you played: how many times, and in how many games. */
  played: Map<string, { times: number; games: number }>;
  /** Cards that were the card of the match. */
  best: [string, number][];
}

const average = (values: readonly number[]): number => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);

export function deckRecord(matches: readonly MatchRecord[], who: Identities = identities(matches)): DeckRecord {
  const opponents = new Map<string, { games: number; wins: number; names: Map<string, number> }>();
  const played = new Map<string, { times: number; games: number }>();
  const best = new Map<string, number>();
  for (const m of matches) {
    // Once a game, also when two of its seats have been merged into one person.
    const seen = new Set<string>();
    for (const p of m.table) {
      if (p.you) continue;
      const key = who.of(p);
      const o = opponents.get(key) ?? { games: 0, wins: 0, names: new Map<string, number>() };
      o.names.set(p.name, Math.max(o.names.get(p.name) ?? 0, m.at));
      opponents.set(key, o);
      if (seen.has(key)) continue;
      seen.add(key);
      o.games++;
      if (m.outcome === 'win') o.wins++;
    }
    for (const [name, times] of Object.entries(m.stats.played)) {
      const c = played.get(name) ?? { times: 0, games: 0 };
      played.set(name, { times: c.times + times, games: c.games + 1 });
    }
    if (m.mvp) best.set(m.mvp.name, (best.get(m.mvp.name) ?? 0) + 1);
  }
  const count = (outcome: MatchRecord['outcome']): number => matches.filter((m) => m.outcome === outcome).length;
  return {
    games: matches.length,
    wins: count('win'),
    losses: count('loss'),
    draws: count('draw'),
    winRate: matches.length === 0 ? 0 : count('win') / matches.length,
    averagePlace: average(matches.map((m) => m.place)),
    averageMinutes: average(matches.filter((m) => m.seconds > 0).map((m) => m.seconds / 60)),
    averageTurns: average(matches.map((m) => m.stats.ownTurns).filter((n) => n > 0)),
    form: [...matches].sort((a, b) => b.at - a.at).map((m) => m.outcome),
    opponents: [...opponents].map(([key, o]): Opponent => {
      const [name, ...also] = [...o.names].sort((a, b) => b[1] - a[1]).map(([n]) => n);
      return { key, name: name!, games: o.games, wins: o.wins, also, merged: who.merged(key) };
    }).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name, 'en')),
    played,
    best: [...best].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en')),
  };
}

const SCOPES = ['This deck', 'All my games'] as const;
const AGAINST = ['People and bots', 'People only', 'Bots only'] as const;
export interface Recorded {
  people: readonly MatchRecord[];
  bots: readonly MatchRecord[];
  /** The viewer's merges. */
  same?: Readonly<Record<string, string>>;
}
const WORD = { win: 'Won', loss: 'Lost', draw: 'Draw' } as const;

export class RecordView {
  readonly element: HTMLElement;
  private readonly body = h('div.de-an-scroll');
  private scope: (typeof SCOPES)[number] = 'This deck';
  private against: (typeof AGAINST)[number] = 'People and bots';
  private visible = false;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly ctx: EditorCtx,
    private readonly matches: () => Recorded = () => ({ people: profile().matches, bots: profile().botMatches, same: profile().same }),
  ) {
    this.element = h(
      'section.de-record',
      { 'aria-label': 'Record' },
      h(
        'div.de-db-tools',
        null,
        h('label.de-inline', null, 'Show', select('Which games', SCOPES, this.scope, (value) => ((this.scope = value), this.draw()))),
        h('label.de-inline', null, 'Against', select('Against whom', AGAINST, this.against, (value) => ((this.against = value), this.draw()))),
      ),
      this.body,
    );
    this.offs.push(ctx.state.onDeck(() => this.visible && this.draw()), onProfile(() => this.visible && this.draw()));
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.draw();
  }

  private draw(): void {
    const { state } = this.ctx;
    const { people, bots, same } = this.matches();
    const all = this.against === 'People only' ? people : this.against === 'Bots only' ? bots : [...people, ...bots];
    // As the lobby records it: trimmed here on both sides, and an unnamed deck by its stand-in name.
    const named = (deck: string): string => deck.trim() || 'Untitled deck';
    // A game recorded with a deck's id is that deck's, whatever either is called now. One recorded
    // before ids were kept, or played from a deck in the card folder, can only go by the name.
    const ours = (m: MatchRecord): boolean => (m.deckId !== undefined ? m.deckId === state.deck.id : named(m.deck) === named(state.deck.name));
    const mine = this.scope === 'All my games' ? all : all.filter(ours);
    if (mine.length === 0) {
      return setChildren(this.body, [
        h('p.de-empty', null, this.scope === 'This deck' && all.length > 0 ? 'No finished game with this deck yet.' : 'No games recorded yet.'),
        h('p.de-dim', null, 'A game is recorded when it is played with the rules engine, to its end.' + (this.scope === 'This deck' ? ' Older games, and games with a deck from your card folder, are matched by the deck’s name.' : '')),
      ]);
    }
    // Told apart by the whole history, not only the games shown.
    const r = deckRecord(mine, identities([...people, ...bots], same));
    const panel = (title: string, ...children: (HTMLElement | null)[]): HTMLElement => h('section.de-an-panel', null, h('header', null, h('h3', null, title)), ...children);
    const stat = (value: string, label: string): HTMLElement => h('div.de-rec-stat', null, h('b', null, value), h('span', null, label));
    const table = (heads: string[], rows: (string | HTMLElement)[][]): HTMLElement =>
      h('table.de-table', null, h('thead', null, h('tr', null, ...heads.map((t) => h('th', null, t)))), h('tbody', null, ...rows.map(([first, ...rest]) => h('tr', null, h('th', { scope: 'row' }, first!), ...rest.map((c) => h('td', null, c))))));
    const card = (cardName: string): HTMLElement => {
      const found = state.index.byName.get(cardName);
      return h('button.de-link', { type: 'button', onclick: () => found && state.show(state.printingOf(found)) }, cardName);
    };

    const most = [...r.played].sort((a, b) => b[1].times - a[1].times || a[0].localeCompare(b[0], 'en')).slice(0, 15);
    // Only for one deck: across all of them "never played" means nothing.
    const idle = this.scope === 'This deck' ? [...new Set(state.deck.entries.filter((e) => e.zone === 'main' && !isLand({ typeLine: state.cardOf(e)?.typeLine ?? '' })).map((e) => e.name))].filter((n) => !r.played.has(n)) : [];
    setChildren(this.body, [
      h(
        'div.de-rec-stats',
        null,
        stat(String(r.games), r.games === 1 ? 'game' : 'games'),
        stat(Math.round(r.winRate * 100) + '%', r.wins + ' won, ' + r.losses + ' lost' + (r.draws ? ', ' + r.draws + ' drawn' : '')),
        stat(r.averagePlace.toFixed(1), 'average place'),
        stat(r.averageMinutes > 0 ? Math.round(r.averageMinutes) + ' min' : '—', 'average game'),
        stat(r.averageTurns > 0 ? r.averageTurns.toFixed(1) : '—', 'your turns a game'),
      ),
      h('div.de-rec-form', { role: 'img', 'aria-label': 'Newest games first: ' + r.form.slice(0, 20).map((o) => WORD[o]).join(', ') }, h('span.de-dim', null, 'Newest first'), ...r.form.slice(0, 20).map((o) => h('span.de-rec-dot', { dataset: { outcome: o }, title: WORD[o] }, o === 'win' ? 'W' : o === 'loss' ? 'L' : 'D'))),
      h(
        'div.de-rec-panels',
        null,
        panel('Cards you play most', most.length === 0 ? h('p.de-dim', null, 'No plays counted.') : table(['Card', 'Times', 'Games'], most.map(([n, c]) => [card(n), String(c.times), String(c.games)]))),
        panel('Card of the match', r.best.length === 0 ? h('p.de-dim', null, 'None yet.') : table(['Card', 'Times'], r.best.slice(0, 10).map(([n, t]) => [card(n), String(t)]))),
        panel('Who you played', table(['Player', 'Games', 'You won', ''], r.opponents.map((o) => [this.named(o), String(o.games), String(o.wins), this.sameControls(o, r.opponents)]))),
        idle.length === 0 ? null : panel('Never played yet (' + idle.length + ')', h('p.de-dim', null, 'Nonland cards in the deck that you have not played in these games.'), h('div.de-rec-idle', null, ...idle.map(card))),
      ),
    ].filter((n) => n !== null));
  }

  private named(o: Opponent): HTMLElement {
    return h('span', null, o.name, o.also.length === 0 ? null : h('small.de-dim', null, ' also ' + o.also.join(', ')));
  }

  /** Say that a row is somebody else in the list, or take such a merge apart. */
  private sameControls(o: Opponent, all: readonly Opponent[]): HTMLElement {
    const others = all.filter((x) => x.key !== o.key);
    // Filled when first reached for: every row listing every other opponent at once is far too many.
    let filled = false;
    const fill = (): void => {
      if (filled) return;
      filled = true;
      pick.append(...others.map((x, i) => h('option', { value: String(i) }, x.name)));
    };
    const pick: HTMLElement = h(
      'select.de-rec-same',
      {
        'aria-label': 'Same person as ' + o.name,
        onfocus: fill,
        onpointerdown: fill,
        onchange: () => {
          const into = others[Number((pick as HTMLSelectElement).value)];
          if (into) void act({ k: 'merge', from: o.key, into: into.key });
        },
      },
      h('option', { value: '' }, 'Same person as…'),
    );
    return h(
      'span.de-rec-merge',
      null,
      others.length === 0 ? null : pick,
      o.merged.length === 0 ? null : h('button.de-link', { type: 'button', onclick: () => void act({ k: 'unmerge', from: o.merged }) }, 'Separate'),
    );
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
