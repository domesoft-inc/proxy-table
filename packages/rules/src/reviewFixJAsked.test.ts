// Questions put to several players, when one of them leaves the game while another's is open (CR 101.4, 800.4a), or the
// open question is put again by a fix: every answer stays with the player who gave it, and nobody is passed over.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { countNamed, playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { Prompt } from './prompts.js';
import type { Seat } from './state.js';

const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{B}', text);
const thing = (name: string) => readCard(name, 'Artifact', '{9}', '');
const woods = (n: number) => Array.from({ length: n }, () => basic('Forest'));
/** Top first. */
const libraryOf = (t: PlayTable, seat: Seat): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());
const resolve = (t: PlayTable): void => {
  t.put(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal } : undefined));
  while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority as Seat);
};
const open = (t: PlayTable, seat: Seat): Prompt => {
  const p = t.sc.state.pending?.prompts.find((x) => x.seat === seat);
  if (!p) throw new Error('seat ' + seat + ' is asked nothing');
  return p;
};
const choose = (t: PlayTable, seat: Seat, ...names: string[]): void => {
  const p = open(t, seat);
  const from = p.body.k === 'chooseObjects' ? p.body.from : [];
  t.d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: names.map((n) => from.find((id) => t.names([id])[0] === n) as string) } });
};
const leaves = (t: PlayTable, seat: Seat): void => { t.d.act(seat, { t: 'concede' }); };
const again = (t: PlayTable): void => { t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } }); };

describe('each opponent chooses aloud, and the open question is put again', () => {
  const words = 'Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.';
  it.each([[false, 2], [true, 2]])('the answers given before it count (put again: %s)', (twice, treasures) => {
    const t = playedWhole({ players: 3, hands: [[spell(words)], [], []], libraries: [woods(5), woods(5), woods(5)], battlefield: [[], [creature('Ox', '{G}', 2, 2)], [creature('Yak', '{G}', 2, 2)]] });
    resolve(t);
    const say = (seat: Seat): void => { t.d.act(seat, { t: 'answer', prompt: open(t, seat).id, answer: { k: 'chooseType', type: 'fortune' } }); };
    say(1);
    if (twice) again(t);
    say(2);
    t.settle();
    expect(countNamed(t, 'Treasure')).toBe(treasures);
  });
});

describe('each owner puts theirs on top or on the bottom, in turn', () => {
  const words = 'For each green creature, its owner puts it on their choice of the top or bottom of their library.';
  const table = (): PlayTable => {
    const t = playedWhole({ players: 4, hands: [[spell(words)], [], [], []], libraries: [woods(1), woods(1), woods(1), woods(1)],
      battlefield: [[], [creature('Ox', '{G}', 2, 2)], [creature('Yak', '{G}', 2, 2), creature('Elk', '{G}', 2, 2)], [creature('Asp', '{G}', 2, 2)]] });
    resolve(t);
    return t;
  };
  it('one who had answered leaves: the one who is asked keeps their answer, and the last is asked too', () => {
    const t = table();
    choose(t, 1, 'Ox');
    leaves(t, 1);
    choose(t, 2, 'Elk', 'Yak');
    choose(t, 3);
    t.settle();
    expect([libraryOf(t, 2), libraryOf(t, 3)]).toEqual([['Elk', 'Yak', 'Forest'], ['Forest', 'Asp']]);
  });
  it('the one who is asked leaves: the next is asked, and is not given their answer', () => {
    const t = table();
    choose(t, 1, 'Ox');
    leaves(t, 2);
    choose(t, 3, 'Asp');
    t.settle();
    expect([libraryOf(t, 1), libraryOf(t, 3)]).toEqual([['Ox', 'Forest'], ['Asp', 'Forest']]);
  });
  it('the second question of a player is put again: what they put on top stays there', () => {
    const t = table();
    choose(t, 1);
    choose(t, 2);
    again(t);
    choose(t, 2, 'Elk', 'Yak');
    choose(t, 3);
    t.settle();
    expect([libraryOf(t, 1), libraryOf(t, 2)]).toEqual([['Forest', 'Ox'], ['Forest', 'Elk', 'Yak']]);
  });
});

describe('each says at the same time in which order theirs lie', () => {
  it.each([[false], [true]])("several owners' cards: an answer is not another player's (the first one leaves: %s)", (gone) => {
    const t = playedWhole({ players: 3, hands: [[spell("Put up to four target artifacts on the bottom of their owners' libraries.")], [], []], libraries: [woods(1), woods(1), woods(1)],
      battlefield: [[], [thing('Ash'), thing('Birch')], [thing('Cedar'), thing('Dill')]] });
    resolve(t);
    choose(t, 1, 'Birch', 'Ash');
    if (gone) leaves(t, 1);
    choose(t, 2, 'Dill', 'Cedar');
    t.settle();
    expect(libraryOf(t, 2)).toEqual(['Forest', 'Dill', 'Cedar']);
    if (!gone) expect(libraryOf(t, 1)).toEqual(['Forest', 'Birch', 'Ash']);
  });
  it('whole hands: what each player discards is what they chose, whoever leaves meanwhile', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Each player discards any number of cards, then draws that many cards.'), thing('Oak')], [thing('Ash')], [thing('Cedar'), thing('Dill')]], libraries: [woods(4), woods(4), woods(4)] });
    resolve(t);
    choose(t, 1, 'Ash');
    leaves(t, 1);
    choose(t, 0);
    choose(t, 2, 'Dill');
    t.settle();
    expect([t.names(t.hand(0)), t.names(t.hand(2)).sort()]).toEqual([['Oak'], ['Cedar', 'Forest']]);
  });
});
