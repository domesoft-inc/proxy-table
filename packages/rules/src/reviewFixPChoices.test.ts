// What a player is offered as an instruction asks them to choose, and what an exchange or a duration allows (CR 608.2d, 611.2b, 701.12).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, option, pick, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { controllerOf } from './characteristics.js';
import { creature, placed } from './testing/scenario.js';

const ox = creature('Test Ox', '{1}', 1, 1);
const elk = creature('Test Elk', '{1}', 5, 5);

describe('"with the greatest power among creatures ... controls" of one player', () => {
  it.each(['target player', 'target opponent'])('%s', (who) => {
    const t = playedWhole({ hands: [[readCard('Test Cull', 'Sorcery', '{1}', `Exile a creature with the greatest power among creatures ${who} controls.`)], []], battlefield: [[], [ox, elk]] });
    t.cast(0, 'Test Cull', aimAt([1]));
    expect([t.asked.filter((p) => p.body.k === 'chooseObjects').length, t.sc.find('Test Ox').zone, t.sc.find('Test Elk').zone]).toStrictEqual([0, 'battlefield', 'exile']);
  });
  it('each of them one of their own: that player, and of those tied they choose', () => {
    const sweep = readCard('Test Sweep', 'Sorcery', '{1}', "Each opponent returns a nonland permanent they control with the greatest mana value among permanents they control to its owner's hand.");
    const t = playedWhole({ hands: [[sweep], []], battlefield: [[], [ox, creature('Test Yak', '{5}', 1, 1), creature('Test Emu', '{5}', 1, 1)]] });
    const offered: string[][] = [];
    t.cast(0, 'Test Sweep', (p) => { if (p.body.k === 'chooseObjects') offered.push(t.names(p.body.from)); return pick('Test Emu')(p, t); });
    expect([offered, t.sc.find('Test Emu').zone]).toStrictEqual([[['Test Yak', 'Test Emu']], 'hand']);
  });
});

describe('a counter put on or taken off, as the player chooses', () => {
  const noMore = readCard('Test Bar', 'Enchantment', '{1}', "Creatures you control can't have counters put on them.");
  const one = readCard('Test Nudge', 'Sorcery', '{1}', 'Choose a counter on target permanent or suspended card. Remove that counter from that permanent or card or put another of those counters on it.');
  const each = readCard('Test Nudge', 'Sorcery', '{1}', 'For each kind of counter on target permanent, put another counter of that kind on it or remove one from it.');
  const texts = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.texts] : []));
  const table = (card: typeof one, field: typeof one[] = []): PlayTable => playedWhole({ hands: [[card], []], battlefield: [[placed(ox, { counters: { charge: 2, lore: 2 } }), ...field], []] });
  const now = (t: PlayTable): number[] => [countersOf(t, 'Test Ox', 'charge'), countersOf(t, 'Test Ox', 'lore')];
  it('one counter: only what can be done is offered (CR 608.2d)', () => {
    const free = table(one);
    free.cast(0, 'Test Nudge', both(aimAt(['Test Ox']), option(1)));
    expect([texts(free)[0]?.length, now(free)]).toStrictEqual([4, [3, 2]]);
    const t = table(one, [noMore]);
    t.cast(0, 'Test Nudge', both(aimAt(['Test Ox']), option(1)));
    expect([texts(t), now(t)]).toStrictEqual([[['Remove a charge counter', 'Remove a lore counter']], [2, 1]]);
  });
  it('each kind: what can get none loses one', () => {
    const free = table(each);
    free.cast(0, 'Test Nudge', both(aimAt(['Test Ox']), option(1)));
    expect([texts(free)[0]?.length, now(free)]).toStrictEqual([2, [3, 1]]);
    const t = table(each, [noMore]);
    t.cast(0, 'Test Nudge', aimAt(['Test Ox']));
    expect([texts(t), now(t)]).toStrictEqual([[], [1, 1]]);
  });
});

describe('a rule for blocking that lasts while its source remains tapped', () => {
  // (No card says it in these words yet: the instruction is put in place of one the reader knows.)
  const said = readCard('Test Lure', 'Artifact', '{1}', "{T}: Target creature can't attack for as long as ~ remains tapped.");
  const lure: typeof said = { ...said, extra: JSON.parse(JSON.stringify(said.extra).replace('"op":"rule"', '"op":"combatRule"').replace('"rule":"cantAttack"', '"rule":{"k":"mustBeBlocked"}')) as typeof said.extra };
  const smash = readCard('Test Smash', 'Instant', '{0}', 'Destroy target artifact.');
  it.each([['there', 1], ['gone', 0]])('with the source %s as it resolves (CR 611.2b)', (how, rules) => {
    const t = playedWhole({ hands: [[smash], []], battlefield: [[lure, ox], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Lure'), ability: 0 });
    const aim = t.sc.state.pending?.prompts[0];
    if (aim) t.d.act(0, { t: 'answer', prompt: aim.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ox') }]] } });
    if (how === 'gone') t.cast(0, 'Test Smash'); else t.settle();
    expect(t.sc.state.combatRules ?? []).toHaveLength(rules);
  });
});

describe('control of a permanent exchanged for a spell', () => {
  const swap = readCard('Test Swap', 'Creature — Ox', '{1}', 'Whenever an opponent casts a spell, you may exchange control of ~ and that spell. If you do, you may choose new targets for the spell.', '1/1');
  const fan = (whose: string) => readCard('Test Fan', 'Enchantment', '{1}', `Opponents can't gain control of permanents you own.${whose}`);
  it.each([['nobody', null, 1], ['the owner of the spell', 1, 1], ['the owner of the permanent', 0, 0]] as const)('a rule about permanents, by %s', (_who, seat, now) => {
    const field = [[swap, ...(seat === 0 ? [fan('')] : [])], seat === 1 ? [fan('')] : []];
    const t = playedWhole({ turn: { active: 1, priority: 1 }, hands: [[], [readCard('Test Gift', 'Sorcery', '{1}', 'You gain 3 life.')]], battlefield: field });
    t.cast(1, 'Test Gift', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([controllerOf(t.sc.state, t.sc.lib, t.sc.find('Test Swap')), t.life(0)]).toStrictEqual([now, now === 1 ? 43 : 40]);
  });
});

describe('a search through the library of another player', () => {
  const raid = (what: string) => readCard('Test Raid', 'Sorcery', '{1}', `Search target opponent's library for ${what} and exile it. Then that player shuffles.`);
  const asks = (what: string, theirs: typeof ox[]): string => {
    const t = playedWhole({ hands: [[raid(what)], []], libraries: [[], theirs], battlefield: [[], []] });
    t.cast(0, 'Test Raid');
    return t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.min + ' to ' + p.body.max + ': ' + p.body.text] : [])).join();
  };
  it('a card of no stated quality must be found, and the question says so (CR 701.23d)', () => {
    expect([asks('a card', [ox]), asks('a card', [ox, elk]), asks('a creature card', [ox])]).toStrictEqual([
      '1 to 1: Choose 1 of these to exile.', '1 to 1: Choose 1 of these to exile.', '0 to 1: Choose any number of these to exile.',
    ]);
  });
});
