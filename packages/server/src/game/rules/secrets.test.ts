// What a rules room sends while something is known to one seat only: a choice made in secret while others still choose
// (CR 101.4a), a card face down in exile (CR 406.3), a hand or a library looked at by one player (CR 400.2, 701.20e).
// Each case is a game of three and a watcher; every message the others get is looked through, or compared with that of a
// game alike but for the secret, to the last byte.
import { describe, expect, it } from 'vitest';
import type { Answer, SeatView } from '@proxytable/rules';
import type { RulesCard } from '@proxytable/shared';
import { act, sit, spectate } from '../../testkit.js';
import { lastView, rulesCards, rulesDeck, rulesRegistry } from './testkit.js';

type Choose = (view: SeatView) => Answer | undefined;

/** A game where the first player has a permanent with this text from their first turn. */
function room(text: string) {
  const room = rulesRegistry(11).reg.create('SCRT', 'rules')!;
  const people = ['Ann', 'Bob', 'Cat'].map((name) => sit(room, name));
  const watcher = spectate(room);
  people.forEach((p, s) => {
    const cards = rulesCards('S' + s).map((c): RulesCard => (s === 0 && c.name.endsWith('K000') ? { ...c, typeLine: 'Legendary Artifact Creature — Elf', manaCost: '{0}', text } : c));
    act(room, p, { t: 'rulesCards', cards, reset: true } as never);
    act(room, p, rulesDeck('S' + s));
  });
  act(room, people[0]!, { t: 'start' });
  const all = [...people, watcher];
  const view = (s: number): SeatView => lastView(all[s]!.got)!;
  const does = (s: number, action: unknown): void => {
    const mark = people[s]!.got.length;
    act(room, people[s]!, { t: 'rules', action, v: view(s).v } as never);
    expect(JSON.stringify(people[s]!.got.slice(mark))).not.toContain('"rulesRefused"');
  };
  const asked = (): number => [0, 1, 2].find((s) => view(s).myPrompt !== null) ?? -1;
  /** One step: a question answered as choose says, or a pass. */
  const step = (choose: Choose): void => {
    const s = asked();
    const q = s < 0 ? null : view(s).myPrompt;
    if (q) does(s, { t: 'answer', prompt: q.id, answer: choose(view(s)) ?? q.default });
    else does(view(0).turn.priority!, { t: 'pass' });
  };
  const until = (done: () => boolean, choose: Choose = () => undefined): void => {
    for (let k = 0; !done(); k++) { if (k > 300) throw new Error('never came to it'); step(choose); }
  };
  const mine = (what: string): unknown => view(0).myActions.find((h) => h.action.t === what)?.action;
  until(() => mine('cast') !== undefined);
  does(0, mine('cast'));
  until(() => mine('activate') !== undefined);
  const mark = all.map((p) => p.got.length);
  /** Everything a seat (3: the watcher) was sent since the ability could be activated. */
  const sent = (s: number): string => JSON.stringify(all[s]!.got.slice(mark[s]));
  return { view, does, asked, until, sent, start: () => { does(0, mine('activate')); }, undo: (s: number) => { act(room, people[s]!, { t: 'undo' }); } };
}
type Table = ReturnType<typeof room>;
const title = (g: Table, s: number): string => g.view(s).myPrompt?.title ?? '';
const answers = (g: Table, s: number, answer: unknown): void => { g.does(s, { t: 'answer', prompt: g.view(s).myPrompt!.id, answer }); };

describe('a choice each player makes in secret', () => {
  const cases: [string, string, string, unknown, unknown, RegExp][] = [
    ['a number', '{0}: Each player secretly chooses a number, then those numbers are revealed. Each player with the highest number loses that much life.', 'choosing in secret',
      { k: 'chooseNumber', n: 7 }, { k: 'chooseNumber', n: 3 }, /chooses 7\./],
    ['a vote', '{0}: Each player secretly votes for a player, then those votes are revealed. Each player draws a card for each vote they received.', 'voting',
      { k: 'choosePlayer', seat: 1 }, { k: 'choosePlayer', seat: 2 }, /chooses to vote for/],
  ];
  it.each(cases)('%s: nobody is sent it before all have chosen, whatever it is', (_what, text, asks, one, other, told) => {
    const play = (secret: unknown): { g: Table; before: string[] } => {
      const g = room(text);
      g.start();
      g.until(() => title(g, 0) === asks);
      expect([0, 1, 2].map((s) => title(g, s))).toEqual([asks, asks, asks]);
      answers(g, 0, secret);
      expect(g.view(1).waiting.map((w) => w.seat)).toEqual([1, 2]);
      return { g, before: [1, 2, 3].map(g.sent) };
    };
    const a = play(one);
    const b = play(other);
    expect(a.before).toEqual(b.before);
    for (const s of a.before) expect(s).not.toMatch(told);
    // The second to choose is sent nothing of the first either, and the watcher nothing of both.
    for (const { g } of [a, b]) answers(g, 1, one);
    expect([1, 2, 3].map(a.g.sent)).toEqual([1, 2, 3].map(b.g.sent));
    expect(a.g.sent(0)).not.toMatch(told);
    answers(a.g, 2, other);
    for (const s of [0, 1, 2, 3]) expect(a.g.sent(s)).toMatch(told);
  });

  it('whoever answers last has seen the others\' and cannot take theirs back', () => {
    const g = room(cases[0]![1]);
    g.start();
    g.until(() => title(g, 0) === 'choosing in secret');
    answers(g, 0, { k: 'chooseNumber', n: 7 });
    // Before the others have answered, a slip can be taken back.
    g.undo(0);
    answers(g, 0, { k: 'chooseNumber', n: 9 });
    answers(g, 1, { k: 'chooseNumber', n: 3 });
    answers(g, 2, { k: 'chooseNumber', n: 10 });
    const after = JSON.stringify(g.view(2));
    g.undo(2);
    expect(JSON.stringify(g.view(2))).toBe(after);
    expect(g.view(2).myPrompt).toBeNull();
  });

  it('a card to discard: the card is told to nobody until all discard', () => {
    const g = room('{0}: Each player discards a card.');
    g.start();
    g.until(() => title(g, 0) === 'choosing what to discard');
    const card = g.view(0).hand[0]!;
    answers(g, 0, { k: 'chooseObjects', objs: [card.id] });
    for (const s of [1, 2, 3]) expect(g.sent(s)).not.toContain(card.def!.name);
    for (const s of [1, 2, 3]) expect(g.sent(s)).not.toContain(card.id);
    g.until(() => g.asked() < 0);
    for (const s of [1, 2, 3]) expect(g.sent(s)).toContain(card.def!.name);
  });
});

describe('a card exiled face down', () => {
  it('that may be looked at is sent to that player alone', () => {
    const g = room('{0}: Exile the top card of your library face down. You may look at that card for as long as it remains exiled.');
    g.start();
    g.until(() => g.view(0).exile.length > 0);
    const name = g.view(0).exile[0]!.def!.name;
    expect(name).toMatch(/^S0/);
    g.until(() => g.view(0).turn.number > 3);
    for (const s of [1, 2, 3]) expect(g.sent(s)).not.toContain(name);
    expect(g.view(3).exile.map((o) => [o.def, o.faceDown, o.rules])).toEqual([[null, true, null]]);
  });
  it('an opponent\'s, looked at by the one who exiled it, is not sent to its owner', () => {
    const g = room('{0}: Exile the top card of target opponent\'s library face down. You may look at that card for as long as it remains exiled.');
    g.start();
    g.until(() => g.view(0).exile.length > 0);
    const name = g.view(0).exile[0]!.def!.name;
    expect(name).toMatch(/^S[12]/);
    for (const s of [1, 2, 3]) expect(g.sent(s)).not.toContain(name);
  });
});

describe('what one player looks at', () => {
  it('a hand: sent to who looks, and to nobody but them and its owner', () => {
    const g = room('{0}: Look at target opponent\'s hand.');
    const names = g.view(1).hand.map((o) => o.def!.name);
    g.start();
    g.until(() => g.view(0).stack.length === 0, (v) => (v.myPrompt?.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } as Answer : undefined));
    for (const n of names) expect(g.sent(0)).toContain(n);
    for (const n of names) for (const s of [2, 3]) expect(g.sent(s)).not.toContain(n);
  });
  it('the top of their library, in the question too', () => {
    const g = room('{0}: Look at the top three cards of your library, then put them back in any order.');
    g.start();
    g.until(() => g.view(0).myPrompt?.title.startsWith('putting') === true);
    const names = [...new Set(g.view(0).revealed.map((o) => o.def!.name))];
    expect(names).toHaveLength(3);
    const ids = g.view(0).revealed.map((o) => o.id);
    g.until(() => g.view(0).stack.length === 0);
    for (const n of [...names, ...ids]) for (const s of [1, 2, 3]) expect(g.sent(s)).not.toContain(n);
  });
  it('a card of a revealed hand is sent to all', () => {
    const g = room('{0}: Target opponent reveals their hand.');
    const name = g.view(1).hand[0]!.def!.name;
    g.start();
    g.until(() => g.view(0).stack.length === 0, (v) => (v.myPrompt?.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } as Answer : undefined));
    for (const s of [0, 2, 3]) expect(g.sent(s)).toContain(name);
  });
});
