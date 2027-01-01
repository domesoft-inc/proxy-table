// The booth: it tells what matters and not the rest, tells only what everyone can see, keeps it clean
// when asked, and never holds anything up. Invented cards only.
import { describe, expect, it } from 'vitest';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import { decide, newMemory } from '../bot/index.js';
import { basic, commander, creature, sorcery, type CardSpec } from '../testing/scenario.js';
import { newTable } from '../testing/table.js';
import { eventsFor, viewFor } from '../view.js';
import { Booth, Director, spoken, Talker, type Kind, type Moment } from './index.js';
import { CALLS, ROASTS } from './lines.js';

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
  it('calls a legend by its own name', () => {
    expect(spoken('Mara, Queen of Dust', true)).toBe('Mara');
    expect(spoken('Mara of the Deep', true)).toBe('Mara');
    expect(spoken('Oak // Ash', false)).toBe('Oak');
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
