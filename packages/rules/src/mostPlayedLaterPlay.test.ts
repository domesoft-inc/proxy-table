// Well-played cards, one construct each, read from invented text and played once: what was still by hand, and the edges nobody had played.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { apply } from './engine.js';
import { aimAt, both, countersOf, countNamed, pick, playedWhole, read, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import type { GameState } from './state.js';
import { placed } from './testing/scenario.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
const names = (t: PlayTable, zone: 'hand' | 'library' | 'graveyard', seat: number) => t.names(t.sc.state.zones[zone][seat] ?? []);
/** Passes, answering with choose, until the game is at such a moment with an empty stack. */
const until = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 400 && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};

it('a target spell goes on top or on the bottom, as its owner likes (CR 608.2d)', () => {
  const sub = readCard('Calm', 'Creature — Elemental', '{2}{U}{U}', "Flash\nFlying\nWhen this creature enters, choose up to one target creature spell or planeswalker spell. Its owner puts it on their choice of the top or bottom of their library.\nEvoke—Exile a blue card from your hand.", '3/3');
  const blue = readCard('Fish', 'Creature — Fish', '{U}', '', '1/1');
  for (const [evoked, place, library, left] of [[0, 0, ['B', 'A', 'Ox'], ['Calm']], [1, 1, ['Ox', 'B', 'A'], []], [1, 0, ['B', 'A', 'Ox'], []]] as const) {
    const t = playedWhole({ hands: [[being('Ox')], [sub, blue]], libraries: [[being('A'), being('B')], [being('C')]] });
    t.put(0, 'Ox');
    t.d.act(0, { t: 'pass' });
    const asked: number[] = [];
    t.cast(1, 'Calm', (p, x) => {
      if (p.body.k !== 'modes') return aimAt(['Ox'])(p, x);
      if (/library/.test(p.title)) asked.push(p.seat);
      return { k: 'modes', modes: [/library/.test(p.title) ? place : evoked] };
    });
    // Its owner is asked, and it is countered by nobody: it is a card in the library.
    expect([asked, names(t, 'library', 0), t.names(t.sc.state.zones.battlefield)]).toEqual([[0], library, left]);
  }
});

it('copies what a spell targets only if that is one artifact or creature of yours (CR 115.1, 603.2)', () => {
  const lab = thing('Lab', "Whenever you cast a spell that targets only a single artifact or creature you control, create a token that's a copy of that artifact or creature, except it's not legendary.", 'Enchantment');
  const play = (text: string, aim: (string | number)[][], from: 0 | 1 = 0) => {
    const t = playedWhole({ battlefield: [[lab, being('Ox'), being('Elk'), thing('Cup', '')], [being('Cow')]], hands: [[spell(text, '{G}', 'Test Spell', 'Instant')], [spell(text, '{G}', 'Their Spell', 'Instant')]] });
    if (from === 1) t.d.act(0, { t: 'pass' });
    t.cast(from, from === 0 ? 'Test Spell' : 'Their Spell', aimAt(...aim));
    return ['Ox', 'Elk', 'Cup', 'Cow'].map((n) => countNamed(t, n));
  };
  expect(play('Target creature gets +1/+1 until end of turn.', [['Ox']])).toEqual([2, 1, 1, 1]);
  expect(play('Untap target artifact.', [['Cup']])).toEqual([1, 1, 2, 1]);
  expect(play('Target creature gets +1/+1 until end of turn.', [['Cow']])).toEqual([1, 1, 1, 1]);
  expect(play('Target creature gets +1/+1 until end of turn.', [['Ox']], 1)).toEqual([1, 1, 1, 1]);
  expect(play('Up to two target creatures each get +1/+1 until end of turn.', [['Ox', 'Elk']])).toEqual([1, 1, 1, 1]);
  expect(play('Up to two target creatures each get +1/+1 until end of turn.', [['Elk']])).toEqual([1, 2, 1, 1]);
  expect(play('Target creature gets +1/+1 until end of turn. Target player gains 1 life.', [['Ox'], [0]])).toEqual([1, 1, 1, 1]);
  // It is destroyed before the copy is made or after: the copy comes first, the trigger being above the spell.
  expect(play('Destroy target creature.', [['Ox']])).toEqual([1, 1, 1, 1]);
});

it('a thousand time counters (CR 603.8)', () => {
  const text = "Whenever you untap one or more permanents during your untap step, put that many time counters on ~.\n{2}, {T}: Double the number of time counters on ~.\nWhen there are 1,000 or more time counters on ~, sacrifice it and each opponent loses 1,000 life.";
  const play = (n: number) => { const t = playedWhole({ players: 3, battlefield: [[placed(thing('Calendar', text, 'Legendary Artifact', '{1}'), { counters: { time: n } } as never)], [], []] } as never); t.activate(0, 'Calendar', 1); return [t.sc.state.stage, countNamed(t, 'Calendar'), t.life(1), t.life(2)]; };
  expect(play(499)).toEqual(['playing', 1, 40, 40]);
  expect(play(500)).toEqual(['over', 0, -960, -960]);
});

it('a land that turns over after enough noncombat damage by red sources (CR 120.3, 602.5)', () => {
  const back = written('Forge', 'Land', '', "{T}: Add {R}.\n{2}{R}, {T}: Transform this land. Activate only if red sources you controlled dealt 4 or more noncombat damage this turn and only as a sorcery.");
  const god = written('Smith', 'Legendary Creature — God', '{2}{R}{R}', 'Trample\nWhen Smith dies, return it to the battlefield tapped and transformed under its owner\'s control.', { pt: '4/3', back });
  const play = (dmg: number[], cost = '{R}') => {
    const t = playedWhole({ battlefield: [[god], []], hands: [[spell('Destroy target creature.', '{B}', 'Kill'), ...dmg.map((n, i) => spell(`Test Bolt deals ${n} damage to target opponent.`.replace('Test Bolt', 'Bolt' + i), cost, 'Bolt' + i)), spell('Untap target land.', '{G}', 'Wake')], []] });
    t.cast(0, 'Kill', aimAt(['Smith']));
    const forge = () => t.sc.state.zones.battlefield[0] as string;
    dmg.forEach((_, i) => t.cast(0, 'Bolt' + i, aimAt([1])));
    t.cast(0, 'Wake', aimAt([t.names([forge()])[0] as string]));
    const r = apply(t.sc.state, t.sc.lib, 0, { t: 'activate', obj: forge(), ability: 1 }, t.sc.state.v);
    if (!r.ok) return r.reason;
    t.activate(0, 'Forge', 1);
    return t.names([forge()]).join() + JSON.stringify(chars(t.sc.state, t.sc.lib, forge()).types);
  };
  expect(play([4])).toEqual('Smith["creature"]'); expect(play([2, 2])).toEqual('Smith["creature"]');
  expect(play([3])).toMatch(/condition does not hold/);
  expect(play([4], '{G}')).toMatch(/condition does not hold/);
});
