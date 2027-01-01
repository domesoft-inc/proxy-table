// Faults found by a fourth round of playing every card the reader calls automatic: by the builders' own
// doubts and by the shapes of what was read. One play for each, with invented cards, on a table that
// throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, pick, playedWhole, readCard, say } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2'): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', pt);

it('"whenever you discard a card, you may sacrifice ~. If you do, return that card to your hand": the card discarded, not ~ (CR 608.2c)', () => {
  for (const words of ['return the discarded card from your graveyard to your hand', 'return that card to your hand']) {
    const t = playedWhole({
      libraries: libraries(), hands: [[bear('Test Cub'), readCard('Test Loss', 'Sorcery', '{B}', 'Discard a card.')], []],
      battlefield: [[readCard('Test Rampart', 'Creature — Wall', '{1}', 'Whenever you discard a card, you may sacrifice this creature. If you do, ' + words + '.', '2/5')], []],
    });
    t.cast(0, 'Test Loss', say(true));
    expect([t.names(t.hand(0)), t.names(t.sc.state.zones.graveyard[0] ?? []).sort()]).toStrictEqual([['Test Cub'], ['Test Loss', 'Test Rampart']]);
  }
});

it('"when you roll a natural 20" and "a die\'s highest natural result" are what the die shows, "when you roll a 20" the result (CR 706.2)', () => {
  const roll = (event: string): { gained: number; result: number; shown: number } => {
    const t = playedWhole({
      libraries: libraries(), hands: [[readCard('Test Dice', 'Sorcery', '{B}', 'Roll a d4 and add the number of creatures you control.\n1—8 | You gain 10 life.\n9+ | You gain 10 life.')], []],
      battlefield: [[readCard('Test Watcher', 'Enchantment', '{1}', 'Whenever you roll ' + event + ', you gain 1 life.'), bear('Test Cub')], []],
    });
    const rolls = t.cast(0, 'Test Dice').flatMap((e) => (e.e.k === 'roll' ? [e.e] : []));
    return { gained: t.life(0) - 50, result: rolls[0]?.result ?? 0, shown: rolls[0]?.natural ?? 0 };
  };
  const { result, shown } = roll('a die');
  expect(result).toBe(shown + 1);
  expect([roll('a ' + result), roll('a natural ' + result), roll('a natural ' + shown), roll("a die's highest natural result")].map((r) => r.gained)).toStrictEqual([1, 0, 1, shown === 4 ? 1 : 0]);
});

it('a creature that dies with counters of both kinds on it had them all: they do not cancel first (CR 704.8)', () => {
  const grow = readCard('Test Growth', 'Instant', '{G}', 'Put two +1/+1 counters on target creature.');
  const wither = readCard('Test Wither', 'Instant', '{B}', 'Put three -1/-1 counters on target creature.');
  for (const [words, left] of [['When this creature dies, create X 1/1 blue Squid creature tokens, where X is the number of +1/+1 counters on this creature.', ['Squid', 'Squid']], ['Undying', []]] as const) {
    const t = playedWhole({ libraries: libraries(), hands: [[grow, wither], []], battlefield: [[readCard('Test Squid', 'Creature — Squid', '{1}', words, '1/1')], []] });
    t.cast(0, 'Test Growth', aimAt(['Test Squid']));
    t.cast(0, 'Test Wither', aimAt(['Test Squid']));
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(left);
  }
});

it('"you may pay. If you do, double target creature\'s power. That creature must be blocked": said of the target, paid or not (CR 608.2c)', () => {
  for (const paid of [true, false]) {
    const t = playedWhole({
      libraries: libraries(), hands: [[], []],
      battlefield: [[bear('Test Hunter'), readCard('Test Horn', 'Artifact', '{1}', 'At the beginning of combat on your turn, you may pay {0}. If you do, double target creature\'s power until end of turn. That creature must be blocked this combat if able.')], [bear('Test Guard')]],
    });
    advance(t, (s) => s.turn.step === 'beginCombat', () => undefined);
    t.settle(both(aimAt(['Test Hunter']), say(paid)));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Hunter')).power).toBe(paid ? 4 : 2);
    expect(JSON.stringify(t.sc.state.combatRules ?? [])).toContain('mustBeBlocked');
  }
});

it('"up to X target cards, where X is the number of permanents target opponent controls": not read, since X hangs on another target', () => {
  expect(() => readCard('Test Harvest', 'Instant', '{G}', 'Return up to X target cards from your graveyard to your hand, where X is the number of black permanents target opponent controls.')).toThrow(/read as/);
});

it('"search for a card, reveal it ... If you control a Dragon, ... instead": it triggers with and without the Dragon (CR 603.4)', () => {
  const dragon = readCard('Test Drake', 'Creature — Dragon', '{1}', '', '1/1');
  const scout = readCard('Test Scout', 'Creature — Human', '{1}', 'When this creature enters, you may search your library for a basic land card, reveal it, then shuffle and put that card on top. If you control a Dragon, put that card onto the battlefield tapped instead.', '2/1');
  const maker = readCard('Test Maker', 'Creature — Human', '{1}', 'When this creature enters, you may search your library for a basic land card, reveal it, then shuffle. Put that card into your hand if you control a Dragon. Otherwise, put that card on top of your library.', '2/1');
  for (const [card, want] of [[scout, 'battlefield'], [maker, 'hand']] as const) {
    for (const held of [true, false]) {
      const t = playedWhole({ libraries: [[bear('Test Top'), basic('Forest', 'Test Wood')], woods()], hands: [[card], []], battlefield: [held ? [dragon] : [], []] });
      t.cast(0, card.card.name, both(say(true), pick('Test Wood')));
      expect(t.sc.find('Test Wood').zone).toBe(held ? want : 'library');
    }
  }
});

it('what returns itself from the graveyard at an upkeep or a later end step works from there (CR 113.6)', () => {
  const ghost = readCard('Test Ghost', 'Creature — Spirit', '{1}', 'At the beginning of your upkeep, if this card is the only creature card in your graveyard, you may return this card to the battlefield.', '2/2');
  const t = playedWhole({ libraries: libraries(), hands: [[], []], graveyards: [[ghost], []], turn: { active: 1, step: 'end', priority: 1 } });
  advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1', say(true));
  expect(t.sc.find('Test Ghost').zone).toBe('battlefield');
  const mould = readCard('Test Mould', 'Creature — Zombie', '{1}', 'Whenever a creature enters, if it entered from your graveyard or you cast it from your graveyard, return this card from your graveyard to the battlefield tapped at the beginning of the next end step.', '3/3');
  const raise = readCard('Test Raise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.');
  for (const lies of [true, false]) {
    const u = playedWhole({ libraries: libraries(), hands: [[raise], []], battlefield: [lies ? [] : [mould], []], graveyards: [[bear('Test Cub'), ...(lies ? [mould] : [])], []] });
    u.cast(0, 'Test Raise', aimAt(['Test Cub']));
    expect(u.sc.state.delayed.length).toBe(lies ? 1 : 0);
    advance(u, (s) => s.turn.step === 'end' && s.zones.stack.length === 0 && s.delayed.length === 0);
    expect(u.sc.find('Test Mould').zone).toBe('battlefield');
  }
});

it('"deals damage to target player equal to the number of cards in that player\'s hand": the one dealt it, with another player targeted before (CR 608.2c)', () => {
  const both2 = readCard('Test Labor', 'Sorcery', '{0}', 'Choose one or both —\n• Target player gains 2 life.\n• Test Labor deals damage to target player equal to the number of cards in that player\'s hand.');
  const t = playedWhole({ libraries: libraries(), hands: [[both2], [bear('Test A'), bear('Test B'), bear('Test C')]] });
  t.cast(0, 'Test Labor', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined), aimAt([0], [1])));
  expect([t.life(0), t.life(1)]).toStrictEqual([42, 37]);
});
