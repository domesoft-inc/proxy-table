// What takes the place of an event: cards instead of life, a library instead of a graveyard, an Aura sacrificed for its land, counters removed instead of untapping (CR 614); the first spell of the game; split second when kicked.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';

const ench = (text: string, name = 'Test Rule') => readCard(name, 'Enchantment', '{1}', text);
const LICH = 'If you would gain life, draw that many cards instead.';
const GUARD = 'Enchant land\nIf enchanted land would be destroyed, instead sacrifice ~ and that land gains indestructible until end of turn.';
const WIND = "If a permanent with a wind counter on it would untap during its controller's untap step, remove all wind counters from it instead.";
const LEECH = 'If this creature would untap during your untap step, remove a +1/+1 counter from it instead. If you do, untap it.';
const FREE = "If this spell is the first spell you've cast this game, you may cast it without paying its mana cost.\nYou gain 2 life.";
const TOP = "If ~ would be put into a graveyard, you may put it on top of its owner's library instead.";
const KEEP = 'If a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else.';
const TWO = "If a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead.";
const HURT = 'If a noncreature source you control would deal damage to a creature, battle, or opponent, it deals that much damage plus 2 instead.';
const woods = (x: string) => Array.from({ length: 12 }, (_y, i) => basic('Forest', 'Spare ' + x + i));
const ox = creature('Test Ox', '{1}', 2, 2);
const nextTurnOf = (t: PlayTable, seat: number) => { t.d.run((s) => s.turn.active !== seat && s.turn.step === 'main1', 600); t.d.run((s) => s.turn.active === seat && s.turn.step === 'main1', 600); };

describe('what takes the place of an event', () => {
  it.each([LICH, WIND, KEEP, HURT, TWO])('%s', (text) => expect(readings(written('Test Rule', 'Enchantment', '{1}', text)).every((r) => r === 'understood')).toBe(true));

  it('life that would be gained is cards, and nobody gains any', () => {
    const t = playedWhole({ battlefield: [[ench(LICH)], []], hands: [[readCard('Test Balm', 'Sorcery', '{1}', 'You gain 3 life. You lose 1 life.')], []], libraries: [woods('A'), []] });
    const before = t.life(0);
    t.cast(0, 'Test Balm');
    expect([t.life(0) - before, t.hand(0).length]).toEqual([-1, 3]);
  });
  it('the Aura goes, the land stays and is indestructible for the turn', () => {
    const t = playedWhole({ battlefield: [[basic('Forest', 'Test Wood'), placed(readCard('Test Bark', 'Enchantment — Aura', '{1}', GUARD), { attachedTo: 'Test Wood' } as never)], []], hands: [[], [readCard('Test Quake', 'Instant', '{1}', 'Destroy target land.'), readCard('Test Shock', 'Instant', '{1}', 'Destroy target land.')]], turn: { active: 1 }, libraries: [woods('A'), woods('B')] });
    t.cast(1, 'Test Quake', aimAt(['Test Wood']));
    expect([t.sc.find('Test Wood').zone, t.sc.find('Test Bark').zone]).toEqual(['battlefield', 'graveyard']);
    t.cast(1, 'Test Shock', aimAt(['Test Wood']));
    expect(t.sc.find('Test Wood').zone).toBe('battlefield');
    nextTurnOf(t, 1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Wood')).keywords.includes('indestructible')).toBe(false);
  });
  it('counters are removed in place of untapping', () => {
    const leech = readCard('Test Leech', 'Creature — Leech', '{1}', LEECH, '1/1');
    const t = playedWhole({ battlefield: [[ench(WIND), placed(ox, { tapped: true, counters: { wind: 2 } }), placed(leech, { tapped: true, counters: { '+1/+1': 1 } })], []], libraries: [woods('A'), woods('B')] });
    nextTurnOf(t, 0);
    expect([countersOf(t, 'Test Ox', 'wind'), t.sc.find('Test Ox').status.tapped, countersOf(t, 'Test Leech'), t.sc.find('Test Leech').status.tapped]).toEqual([0, true, 0, false]);
    t.sc.find('Test Leech').status.tapped = true;
    nextTurnOf(t, 0);
    expect([t.sc.find('Test Ox').status.tapped, t.sc.find('Test Leech').status.tapped]).toEqual([false, true]);
  });
  it('the first spell of the game is free, the second is not', () => {
    const gift = (n: string) => readCard(n, 'Instant', '{4}', FREE);
    const t = playedWhole({ pools: ['', ''], hands: [[gift('Test Gift'), gift('Test Late Gift')], []] });
    t.cast(0, 'Test Gift', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.life(0)).toBe(42);
    expect(() => t.cast(0, 'Test Late Gift')).toThrow();
  });
  it('on top of the library, where its controller wants that', () => {
    for (const yes of [true, false]) {
      const t = playedWhole({ battlefield: [[readCard('Test Moth', 'Creature — Moth', '{1}', TOP, '1/1')], []], hands: [[], [readCard('Test Doom', 'Instant', '{1}', 'Destroy target creature.')]], turn: { active: 1 } });
      t.cast(1, 'Test Doom', both(aimAt(['Test Moth']), (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: yes ? 0 : 1 } : undefined)));
      expect(t.sc.find('Test Moth').zone).toBe(yes ? 'library' : 'graveyard');
    }
  });
  it('a card discarded for an opponent is kept on top, one discarded for oneself is not', () => {
    for (const seat of [0, 1] as const) {
      const t = playedWhole({ battlefield: [[ench(KEEP)], []], hands: [seat === 0 ? [ox, readCard('Test Rot', 'Sorcery', '{1}', 'Target player discards a card.')] : [ox], seat === 1 ? [readCard('Test Rot', 'Instant', '{1}', 'Target player discards a card.')] : []], turn: { active: seat } });
      t.cast(seat, 'Test Rot', both(aimAt([0]), (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: 0 } : undefined)));
      expect(t.sc.find('Test Ox').zone).toBe(seat === 1 ? 'library' : 'graveyard');
    }
  });
  it('their creatures and creature cards are exiled, yours and other cards are not', () => {
    const t = playedWhole({ battlefield: [[ench(TWO), creature('Test Own', '{1}', 1, 1)], [ox]], libraries: [[], [creature('Test Milled', '{1}', 1, 1), basic('Forest', 'Test Wood')]], hands: [[readCard('Test End', 'Sorcery', '{1}', 'Destroy all creatures. Each opponent mills two cards.')], []] });
    t.cast(0, 'Test End');
    expect(['Test Ox', 'Test Milled', 'Test Own', 'Test Wood'].map((n) => t.sc.find(n).zone)).toEqual(['exile', 'exile', 'graveyard', 'graveyard']);
  });
  it('more damage to a creature or an opponent, none more to oneself', () => {
    const t = playedWhole({ battlefield: [[ench(HURT)], [creature('Test Wall', '{1}', 0, 9)]], hands: [[readCard('Test Spark', 'Instant', '{1}', '~ deals 1 damage to each creature and each player.')], []] });
    t.cast(0, 'Test Spark');
    expect([t.sc.find('Test Wall').damage, t.life(0), t.life(1)]).toEqual([3, 39, 37]);
  });
  it('split second only when it was kicked', () => {
    for (const yes of [true, false]) {
      const t = playedWhole({ hands: [[readCard('Test Ruin', 'Sorcery', '{1}', 'Kicker {R}\nIf this spell was kicked, it has split second.\nYou gain 1 life.')], [readCard('Test Reply', 'Instant', '{1}', 'You gain 1 life.')]] });
      t.put(0, 'Test Ruin', both(say(yes), (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: yes ? 1 : 0 } : undefined)));
      t.d.act(0, { t: 'pass' } as never);
      if (yes) expect(() => t.put(1, 'Test Reply')).toThrow(/split second/); else expect(() => t.put(1, 'Test Reply')).not.toThrow();
    }
  });
});
