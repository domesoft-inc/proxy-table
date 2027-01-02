// The booth: it tells what matters and not the rest, tells only what everyone can see, keeps it clean
// when asked, and never holds anything up. Invented cards only.
import { describe, expect, it } from 'vitest';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import { decide, newMemory } from '../bot/index.js';
import { basic, commander, creature, sorcery, type CardSpec } from '../testing/scenario.js';
import { newTable } from '../testing/table.js';
import type { SeatView } from '../contracts.js';
import type { GameEvent } from '../events.js';
import type { Seat } from '../state.js';
import { eventsFor, viewFor } from '../view.js';
import { Booth, Director, spoken, Talker, type Kind, type Moment } from './index.js';
import { CALLS, ROASTS } from './lines.js';
import { heard, toRecord } from './recording.js';
import { Story } from './story.js';

const dice = (seed: number) => (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const NAMES = ['Ann', 'Bob', 'Cat'];
const deck = (tag: string): CardSpec[] => [
  commander(tag + ' Elder, the First', '{1}{G}', 3, 3),
  ...Array.from({ length: 17 }, (_, i) => basic('Forest', tag + ' Wood ' + i)),
  ...Array.from({ length: 20 }, (_, i) => creature(tag + ' Beast ' + i, ['{G}', '{1}{G}', '{2}{G}', '{3}{G}'][i % 4]!, 1 + (i % 4), 1 + (i % 4))),
  ...Array.from({ length: 2 }, (_, i) => sorcery(tag + ' Plan ' + i, '{2}{G}', { text: 'Draw three cards.' })),
];

/** A whole game between computer players, as somebody without a seat sees it. */
function watch(seed: number): { moments: Moment[]; seen: string; hidden: Set<string>; winner: number } {
  const t = newTable(['Ash', 'Birch', 'Cedar'].map(deck), seed);
  const roll = dice(seed), memory = NAMES.map(() => newMemory()), booth = new Booth(3), moments: Moment[] = [];
  let state = t.state, seen = '';
  for (let n = 0; state.stage !== 'over' && n < 4000; n++) {
    const seat = waitingOn(state)[0]!.seat, view = viewFor(state, t.lib, seat);
    const own = (name: string) => (name.includes('Wood') ? { manaCost: '', typeLine: 'Basic Land \u2014 Forest', text: '' } : { manaCost: '{2}{G}', typeLine: 'Creature \u2014 Beast', text: '' });
    const r = apply(state, t.lib, seat, decide(view, memory[seat]!, { level: 'steady', own, dice: roll }) ?? defaultAnswer(state, t.lib, seat)!, state.v);
    if (!r.ok) continue;
    state = r.state;
    const events = eventsFor(state, t.lib, null, r.events), table = viewFor(state, t.lib, null);
    seen += JSON.stringify(events) + JSON.stringify(table.battlefield);
    moments.push(...booth.feed(events, table));
  }
  const hidden = new Set<string>();
  for (const zone of [...state.zones.hand, ...state.zones.library]) for (const id of zone) hidden.add(t.lib.defs[state.cards[state.objects[id]!.card!]!.def]!.name);
  return { moments, seen, hidden, winner: state.result!.winners[0]! };
}
const game = watch(3);
const at = (kind: Kind, over: Partial<Moment> = {}): Moment => ({ kind, heat: 5, turn: 9, a: 0, b: 1, v: 1, c: 'Ox', k: 'Zap', n: 4, life: 7, ...over });

describe('what it notices', () => {
  const kinds = game.moments.map((m) => m.kind);
  it('opens the game, tells every exit, and names the winner last', () => {
    expect(kinds[0]).toBe('start');
    expect(game.moments[0]!.n).toBe(3);
    expect(kinds.filter((k) => k === 'out' || k === 'outAlone')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'headsUp')).toHaveLength(1);
    expect(kinds.at(-1)).toBe('win');
    expect(game.moments.at(-1)!.a).toBe(game.winner);
  });
  it('greets a commander once, and counts its returns from two', () => {
    for (const seat of [0, 1, 2]) expect(game.moments.filter((m) => m.kind === 'commander' && m.a === seat).length).toBeLessThanOrEqual(1);
    for (const m of game.moments) if (m.kind === 'commanderAgain') expect(m.n!).toBeGreaterThan(1);
  });
  it('says nothing of a card the table was never shown', () => {
    for (const m of game.moments) for (const card of [m.c, m.k]) if (card) expect(game.seen).toContain(card);
  });
});

describe('a stack of tokens', () => {
  it('is as many as it stands for, made or swept away', () => {
    const view = { battlefield: [], players: [0, 1].map((seat) => ({ seat, life: 20, status: 'playing' })) } as unknown as SeatView;
    const lost = (controller: Seat, many?: number) => ({ e: { k: 'zone', old: 'o' + controller, new: null, from: 'battlefield', to: 'graveyard', cause: 'destroy', seat: controller, card: null, lki: { name: 'Frog', controller, types: ['creature'], manaValue: 0, commander: false, kind: 'token', many } } });
    const told = (events: object[]) => new Booth(2).feed(events as unknown as GameEvent[], view).map((m) => [m.kind, m.a, m.n]);
    expect(told([{ e: { k: 'created', obj: 'x', zone: 'battlefield', controller: 1, many: 1000 } }])).toEqual([['tokens', 1, 1000]]);
    expect(told([lost(0, 1000), lost(1)])).toEqual([['wipe', undefined, 1001]]);
  });
});

describe('who did it', () => {
  // Hand-made tables, with only what the booth looks at.
  const thing = (id: string, controller: Seat) => ({ id, controller, kind: 'card', def: { name: id + ' Ox' }, rules: { types: ['Creature'], commander: false, token: false, pt: [2, 2] } });
  const field = [0, 1, 2, 3].flatMap((s) => [thing('a' + s, s), thing('b' + s, s)]);
  const table = (out: Seat[] = []) => ({ battlefield: field, players: [0, 1, 2, 3].map((seat) => ({ seat, life: 20, status: out.includes(seat) ? 'lost' : 'playing' })) }) as unknown as SeatView;
  const ev = (e: object, source?: string) => ({ e, ...(source ? { source } : {}) }) as unknown as GameEvent;
  const hit = (src: string, player: Seat, combat: boolean) => ev({ k: 'damage', src, to: { player }, n: 5, combat, commander: null });
  const wound = (src: string, obj: string, combat = false) => ev({ k: 'damage', src, to: { obj }, n: 13, combat, commander: null });
  const dies = (id: string, controller: Seat, source?: string) => ev({ k: 'zone', from: 'battlefield', to: 'graveyard', old: id, new: null, seat: controller, cause: 'sba', lki: { name: id + ' Ox', controller, types: ['Creature'], manaValue: 2, commander: false, kind: 'card', faceDown: false } }, source);
  const exits = (b: Booth, events: GameEvent[], out: Seat[]) => b.feed(events, table(out)).filter((m) => m.kind === 'out' || m.kind === 'outAlone' || m.kind === 'headsUp');

  it('tells of a player who concedes or leaves, and counts on from there', () => {
    const b = new Booth(4);
    b.feed([hit('a0', 1, true)], table());
    expect(exits(b, [ev({ k: 'left', seat: 1, why: 'conceded' })], [1])).toMatchObject([{ kind: 'outAlone', v: 1, n: 3 }]);
    expect(exits(b, [ev({ k: 'left', seat: 2, why: 'left' })], [1, 2])).toMatchObject([{ kind: 'outAlone', v: 2, n: 2 }, { kind: 'headsUp', a: 0, b: 3 }]);
  });
  it('credits whoever hurt a player last, however they did it, and nobody when that is not known', () => {
    const dead = ev({ k: 'lost', seat: 1, why: 'life' });
    const after = (...events: GameEvent[]) => { const b = new Booth(4); b.feed([hit('a0', 1, true)], table()); return exits(b, [...events, dead], [1])[0]; };
    expect(after()).toMatchObject({ kind: 'out', a: 0 });
    expect(after(hit('a2', 1, false))).toMatchObject({ kind: 'out', a: 2 });
    expect(after(ev({ k: 'life', seat: 1, delta: -3, cause: 'loss' }, 'a3'))).toMatchObject({ kind: 'out', a: 3 });
    expect(after(ev({ k: 'life', seat: 1, delta: -3, cause: 'payment' }))).toMatchObject({ kind: 'outAlone' });
    expect(after(hit('a1', 1, false))).toMatchObject({ kind: 'outAlone' });
    const b = new Booth(4);
    b.feed([hit('a0', 1, true)], table());
    expect(exits(b, [ev({ k: 'lost', seat: 1, why: 'drewFromEmpty' })], [1])).toMatchObject([{ kind: 'outAlone' }]);
  });
  it('credits poison to whoever gave it', () => {
    const end = (source?: string) => { const b = new Booth(4); return exits(b, [hit('a0', 1, true), ev({ k: 'counters', on: { player: 1 }, kind: 'poison', delta: 10 }, source), ev({ k: 'lost', seat: 1, why: 'poison' })], [1])[0]; };
    expect(end('a3')).toMatchObject({ kind: 'out', a: 3 });
    expect(end()).toMatchObject({ kind: 'outAlone' });
  });
  it('finds a hit of seven worth a word, and one of four not', () => {
    const told = (n: number) => {
      const b = new Booth(4), d = new Director();
      const swing = ev({ k: 'damage', src: 'a0', to: { player: 1 }, n, combat: true, commander: null });
      d.add([...b.feed([swing], table()), ...b.feed([ev({ k: 'step', step: 'main2', active: 0 })], table())], 0);
      return d.next(0);
    };
    expect(told(7)).toMatchObject({ kind: 'hit', a: 0, v: 1, n: 7 });
    expect(told(4)).toBeNull();
  });
  it('counts the casts of a commander by its tax, so one taken back does not count', () => {
    const b = new Booth(4);
    const cast = (tax: number) => {
      const view = table() as unknown as { players: object[] };
      view.players[0] = { ...view.players[0], commanderTax: { k1: tax } };
      const moved = ev({ k: 'zone', from: 'command', to: 'stack', old: 'x', new: 'y', card: 'k1', seat: 0, cause: 'cast', lki: { name: 'Zz Elder', controller: 0, types: [], manaValue: 3, commander: true, kind: 'card', faceDown: false } });
      return b.feed([moved, ev({ k: 'cast', obj: 'y', controller: 0 })], view as unknown as SeatView)[0];
    };
    expect(cast(2)).toMatchObject({ kind: 'commander' });
    expect(cast(2)).toMatchObject({ kind: 'commander' });
    expect(cast(4)).toMatchObject({ kind: 'commanderAgain', n: 2 });
  });
  it('knows a board wipe by damage, and one without a source, from a big fight', () => {
    const all: [string, Seat][] = [['b0', 0], ['b1', 1], ['b2', 2], ['b3', 3]];
    const wipes = (events: GameEvent[]) => new Booth(4).feed(events, table()).filter((m) => m.kind === 'wipe');
    expect(wipes(all.map(([id, s]) => dies(id, s, 'a0')))).toMatchObject([{ a: 0, n: 4 }]);
    expect(wipes([...all.map(([id]) => wound('a2', id)), ...all.map(([id, s]) => dies(id, s))])).toMatchObject([{ a: 2, k: 'a2 Ox', n: 4 }]);
    expect(wipes([...all.map(([id]) => wound('a2', id, true)), ...all.map(([id, s]) => dies(id, s))])).toEqual([]);
    const nobody = wipes(all.map(([id, s]) => dies(id, s)));
    expect(nobody).toHaveLength(1);
    const t = new Talker({ dice: dice(4), names: NAMES });
    for (let i = 0; i < 6; i++) expect(t.lines(nobody[0]!).map((l) => l.text).join(' ')).not.toMatch(/somebody|a card/);
  });
});

describe('words', () => {
  const all = (clean: boolean): string => {
    const t = new Talker({ dice: dice(5), names: NAMES, clean });
    return (Object.keys(CALLS) as Kind[]).flatMap((k) => Array.from({ length: 12 }, () => t.lines(at(k, { heat: 9 })).map((l) => l.text))).flat().join('\n');
  };
  it('fills in every blank', () => {
    for (const clean of [true, false]) expect(all(clean)).not.toMatch(/[{}!]{2}|\{\w+\}|undefined|^!/m);
  });
  it('does not swear when asked not to, and there is still something to say about everything', () => {
    expect(all(true)).not.toMatch(/fuck|shit|damn|bastard|bloody|\bhell\b/i);
    for (const lines of [...Object.values(CALLS), ...Object.values(ROASTS)]) expect(lines.some((l) => !l.startsWith('!'))).toBe(true);
  });
  it('does not repeat itself while there is something else, and saves her best word', () => {
    const t = new Talker({ dice: dice(2), names: NAMES });
    const calls = Array.from({ length: 3 }, () => t.lines(at('killed'))[0]!.text);
    expect(new Set(calls).size).toBe(3);
    const said = Array.from({ length: 60 }, (_, i) => t.lines(at(i % 2 ? 'bigHit' : 'danger', { heat: 9 }))).flat().map((l) => /fucked/.test(l.text));
    const places = said.flatMap((yes, i) => (yes ? [i] : []));
    expect(places.length).toBeGreaterThan(1);
    for (let i = 1; i < places.length; i++) expect(places[i]! - places[i - 1]!).toBeGreaterThan(8);
  });
  it('sounds different in the next game, from the same dice', () => {
    const said = new Map<string, Set<number>>();
    const game = (): string => new Talker({ dice: dice(6), names: NAMES, said }).lines(at('commander', { heat: 9 })).map((l) => l.text).join(' ');
    expect(new Set([game(), game(), game(), game()]).size).toBe(4);
  });
  it('has something to hear in every line, and none of it is a name', () => {
    const recorded = new Set(toRecord().map((c) => c.who + c.text));
    for (const [who, book] of [['jarvis', CALLS], ['veronica', ROASTS]] as const)
      for (const line of Object.values(book).flat()) {
        const parts = heard(who, line.replace(/^!?(\?\w+ )?/, '').replace(/\[([^|\]]*)[^\]]*\]/g, '$1').replaceAll('{n}', '5').replaceAll('{life}', '5'));
        expect(parts.some((p) => recorded.has(who + p) || /\b5\b/.test(p))).toBe(true);
      }
    expect([...recorded].filter((text) => /[{}[\]|]/.test(text))).toEqual([]);
  });
  it('calls a legend by its own name', () => {
    expect(spoken('Mara, Queen of Dust', true)).toBe('Mara');
    expect(spoken('Mara of the Deep', true)).toBe('Mara');
    expect(spoken('Oak // Ash', false)).toBe('Oak');
  });
});

describe('what it remembers of the game', () => {
  const hit = at('hit', { a: 0, v: 1, life: 20 });
  it('knows first blood, and who owes whom a card', () => {
    const s = new Story(3);
    expect([...s.about(hit)]).toEqual(['first', 'early']);
    s.happened(hit);
    s.happened(at('killed', { a: 1, v: 0, c: 'Oak' }));
    expect(s.debt(hit)).toBe('Oak');
    expect(s.about(hit).has('first')).toBe(false);
    expect(s.about(hit).has('revenge')).toBe(true);
    // Paid back, and now it is the other one who is owed something.
    s.happened(at('killed', { a: 0, v: 1, c: 'Elm' }));
    expect(s.debt(hit)).toBeUndefined();
    expect(s.debt(at('hit', { a: 1, v: 0 }))).toBe('Elm');
  });
  it('forgets what an undo took back, and keeps what came before it', () => {
    const s = new Story(3);
    s.happened(at('killed', { a: 1, v: 0, c: 'Oak', turn: 4 }));
    s.happened(at('killed', { a: 2, v: 0, c: 'Elm', turn: 6 }));
    s.happened(at('hit', { a: 0, v: 1, life: 3, turn: 6 }));
    s.leads(1, 6);
    s.takeBack(6);
    expect(s.debt(at('hit', { a: 0, v: 1 }))).toBe('Oak');
    expect(s.debt(at('hit', { a: 0, v: 2 }))).toBeUndefined();
    expect(s.about(at('hit', { a: 0, v: 1 })).has('first')).toBe(true);
    expect(s.about(at('win', { a: 1, life: 30 })).has('comeback')).toBe(false);
    expect(s.about(at('out', { v: 1 })).has('leader')).toBe(false);
  });
  it('has seen blood when the first hit was the last, and knows who is in front without having said so', () => {
    const players = (...life: number[]) => ({ battlefield: [0, 1, 2].map((s) => ({ id: 'a' + s, controller: s, def: { name: 'Ox' }, rules: { types: [], commander: false, token: false, pt: [2, 2] } })), players: life.map((l, seat) => ({ seat, life: l, status: l > 0 ? 'playing' : 'lost' })) }) as unknown as SeatView;
    const ev = (e: object) => ({ e }) as unknown as GameEvent, hit = (src: string, player: Seat, n: number) => ev({ k: 'damage', src, to: { player }, n, combat: true, commander: null });
    const b = new Booth(3);
    b.feed([ev({ k: 'step', turn: 9, step: 'combat' })], players(40, 20, 20));
    expect(b.feed([hit('a1', 0, 40), ev({ k: 'lost', seat: 0, why: 'life' })], players(0, 20, 20)).find((m) => m.kind === 'out')?.then?.has('leader')).toBe(true);
    // An undo in the turn it was learned: found out again at the next one.
    const c = new Booth(3), out = (turn: number) => c.feed([ev({ k: 'step', turn, step: 'combat' }), ev({ k: 'lost', seat: 0, why: 'life' })], players(40, 20, 20)).find((m) => m.kind === 'outAlone')?.then?.has('leader');
    c.feed([ev({ k: 'step', turn: 9, step: 'combat' })], players(40, 20, 20));
    c.takeBack(9);
    expect(out(10)).toBe(true);
    const next = b.feed([hit('a1', 2, 8), ev({ k: 'step', turn: 9, step: 'main2' })], players(0, 20, 12)).find((m) => m.kind === 'hit');
    expect(next?.then?.has('first')).toBe(false);
  });
  it('knows a winner who was nearly dead', () => {
    const s = new Story(3), win = at('win', { a: 1, life: 30, turn: 30 });
    expect(s.about(win).has('comeback')).toBe(false);
    s.happened(at('hit', { a: 0, v: 1, life: 2 }));
    expect(s.about(win).has('comeback')).toBe(true);
  });
  it('uses such a line only when it is so, and names the card', () => {
    const lines = (m: Moment): string => { const t = new Talker({ dice: dice(8), names: NAMES }); return Array.from({ length: 12 }, () => t.lines(m)[0]!.text).join('\n'); };
    expect(lines(at('hit'))).not.toMatch(/First blood|owes/);
    expect(lines(at('hit', { then: new Set(['revenge'] as const), owed: 'Oak' }))).toMatch(/Ann owes Bob for Oak/);
  });
  it('does not take the opening hands for a draw', () => {
    const view = { battlefield: [], players: [0, 1].map((seat) => ({ seat, life: 20, status: 'playing' })) } as unknown as SeatView;
    const drew = { e: { k: 'draw', seat: 0, n: 7 } } as unknown as GameEvent, turn = { e: { k: 'step', turn: 1, step: 'upkeep' } } as unknown as GameEvent;
    const b = new Booth(2);
    expect(b.feed([drew], view)).toEqual([]);
    expect(b.feed([turn, drew], view).map((m) => m.kind)).toEqual(['start', 'draw']);
  });
});

describe('what to say next', () => {
  it('takes the big moments in order, then the hottest, and lets go of what is small', () => {
    const d = new Director();
    d.add([at('hit', { heat: 5 }), at('out', { heat: 10 }), at('killed', { heat: 7 }), at('headsUp', { heat: 9 }), at('spell', { heat: 1 })], 0);
    expect([d.next(0), d.next(0), d.next(0), d.next(0)].map((m) => m?.kind)).toEqual(['out', 'headsUp', 'killed', undefined]);
  });
  it('does not tell old news, and a countered card is not announced', () => {
    const d = new Director();
    d.add([at('hit')], 0);
    expect(d.next(8_000)).toBeNull();
    d.add([at('bomb', { heat: 6, key: 'o1' })], 0);
    d.add([at('countered', { heat: 7, key: 'o1' })], 10);
    expect(d.next(20)?.kind).toBe('countered');
    expect(d.next(20)).toBeNull();
  });
});
