// Small faults found by the coverage audit, each on an unusual board.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, planeswalker, type CardSpec } from './testing/scenario.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const one = (name: string): CardSpec => creature(name, '{1}', 1, 1);
/** Every question asked while it is cast. */
function asked(t: PlayTable, name: string): string[] {
  const out: string[] = [];
  t.cast(0, name, (p) => { out.push(p.title); return undefined; });
  return out;
}

describe('what is done as a permanent enters is not seen by what enters with it (CR 603.6a, 614.12)', () => {
  const rise = readCard('Test Rise', 'Sorcery', '{0}', 'Return all creature cards from your graveyard to the battlefield.');
  it.each([
    ['As Test Giant enters, sacrifice a creature.', 'Whenever you sacrifice a permanent, you gain 5 life.', 0],
    ['As Test Giant enters, sacrifice a creature.', 'Whenever another creature dies, you gain 5 life.', 0],
    ['As Test Giant enters, discard a card.', 'Whenever you discard a card, you gain 5 life.', 0],
    ['As Test Giant enters, you may pay 2 life.', 'Whenever you lose life, put a +1/+1 counter on this creature.', -2],
  ])('%s %s', (as, when, life) => {
    const giant = readCard('Test Giant', 'Creature — Giant', '{1}', as, '4/4');
    const watch = readCard('Test Watch', 'Creature — Elf', '{1}', when, '1/1');
    const play = (yard: CardSpec[], board: CardSpec[]): [number, number] => {
      const t = playTable({ libraries: [woods, woods], battlefield: [[one('Test Ox'), ...board]], graveyards: [yard], hands: [[rise, basic('Swamp')]] });
      const before = t.life(0);
      // (The Ox is what is sacrificed.)
      t.cast(0, 'Test Rise', both(say(true), (p) => (p.body.k === 'chooseObjects' && p.body.from.includes(t.sc.id('Test Ox')) ? { k: 'chooseObjects', objs: [t.sc.id('Test Ox')] } : undefined)));
      return [t.life(0) - before, countersOf(t, 'Test Watch')];
    };
    // Whichever of the two the move takes first.
    expect([play([giant, watch], []), play([watch, giant], [])]).toStrictEqual([[life, 0], [life, 0]]);
    // One that was there before sees it.
    expect(play([giant], [watch])).not.toStrictEqual([life, 0]);
  });
  it('the counters one enters with are seen by the other', () => {
    const t = playTable({ libraries: [woods, woods], graveyards: [[readCard('Test Giant', 'Creature — Giant', '{1}', 'Test Giant enters with a +1/+1 counter on it.', '4/4'), readCard('Test Watch', 'Creature — Elf', '{1}', 'Whenever one or more +1/+1 counters are put on another creature you control, you gain 5 life.', '1/1')]], hands: [[rise]] });
    const before = t.life(0);
    t.cast(0, 'Test Rise');
    expect(t.life(0) - before).toBe(5);
  });
});

describe('cards put into a library that is then shuffled', () => {
  const yards = { graveyards: [[one('A'), one('B')], []], hands: [[] as CardSpec[], [one('D'), one('E')]], libraries: [woods, woods] };
  it('nobody is asked for their order', () => {
    const wheel = readCard('Test Wheel', 'Sorcery', '{0}', 'Each player shuffles their hand and graveyard into their library, then draws seven cards.');
    const t = playTable({ ...yards, hands: [[wheel, one('C'), one('F')], yards.hands[1]!] });
    expect(asked(t, 'Test Wheel')).toStrictEqual([]);
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([7, 7]);
  });
  it('but for a library that is not', () => {
    const back = readCard('Test Back', 'Sorcery', '{0}', 'Put up to three target creature cards from your graveyard on top of your library.');
    const t = playTable({ ...yards, hands: [[back]] });
    const titles: string[] = [];
    t.cast(0, 'Test Back', (p, x) => { titles.push(p.title); return aimAt(['A', 'B'])(p, x); });
    expect(titles).toContain('putting cards on top of their library');
  });
});

describe('"If that creature would die this turn, exile it instead"', () => {
  const burn = (said: string) => readCard('Test Burn', 'Instant', '{0}', 'Test Burn deals 5 damage to target creature or planeswalker. If that ' + said + ' would die this turn, exile it instead.');
  const went = (said: string, what: string): string => {
    const t = playTable({ libraries: [woods, woods], battlefield: [[], [placed(planeswalker('Test Mage', '{1}', 3), { counters: { loyalty: 3 } }), one('Test Ox')]], hands: [[burn(said)]] });
    t.cast(0, 'Test Burn', aimAt([what]));
    return t.sc.find(what).zone;
  };
  it('is not about a planeswalker, unless it says "permanent"', () => {
    expect([went('creature', 'Test Ox'), went('creature', 'Test Mage'), went('permanent', 'Test Mage')]).toStrictEqual(['exile', 'graveyard', 'exile']);
  });
});

it('all cards from all hands and graveyards are exiled at once', () => {
  const eye = readCard('Test Eye', 'Enchantment', '{1}', 'Whenever one or more cards are put into exile from anywhere, you gain 5 life.');
  const play = (text: string): [number, number] => {
    const t = playTable({ libraries: [woods, woods], battlefield: [[eye]], graveyards: [[one('A')], [one('B')]], hands: [[readCard('Test Void', 'Sorcery', '{0}', text), one('C')], [one('D')]] });
    const before = t.life(0);
    t.cast(0, 'Test Void', aimAt([1]));
    return [t.life(0) - before, t.sc.state.zones.exile.length];
  };
  expect(play('Exile all cards from all hands and graveyards.')).toStrictEqual([5, 4]);
  expect(play("Exile all cards from all opponents' hands and graveyards.")).toStrictEqual([5, 2]);
  expect(play("Exile all cards from target player's hand and graveyard.")).toStrictEqual([5, 2]);
});

describe('a target of what happens later is chosen as the spell is cast (CR 601.2c, 603.7c)', () => {
  it.each([
    'If you control a creature, destroy target creature an opponent controls at the beginning of the next end step.',
    "You may pay {2}. If you don't, destroy target creature an opponent controls at the beginning of the next end step.",
  ])('%s', (text) => {
    const doom = written('Test Doom', 'Sorcery', '{0}', text);
    expect(readings(doom)).toStrictEqual(['understood']);
    const t = playTable({ libraries: [woods, woods], battlefield: [[one('Test Elf')], [one('Test Ox'), one('Test Yak')]], hands: [[doom]] });
    const at: string[] = [];
    t.cast(0, 'Test Doom', (p, x) => { if (p.body.k === 'targets') at.push(t.sc.state.casting ? 'cast' : 'later'); return both(aimAt(['Test Yak']), say(false))(p, x); });
    expect(at).toStrictEqual(['cast']);
    t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 0 && s.zones.graveyard[1]!.length > 0, 60);
    expect([t.sc.find('Test Yak').zone, t.sc.find('Test Ox').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
});
