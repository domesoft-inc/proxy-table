import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { basic, creature } from './testing/scenario.js';
import { aimAt, both, playTable, say, written, option } from './testing/play.js';

// Wordings of cards that are played a lot, each a small thing of its own.

const reads = (type: string, text: string): boolean => written('Test Words', type, '{1}', text).extra?.every(isAutomatic) ?? false;
const forests = (n: number) => Array.from({ length: n }, () => basic('Forest'));

describe('reading them', () => {
  it.each([
    ['Sorcery', 'Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one.'],
    ['Instant', "Destroy target creature with mana value less than or equal to the number of cards in its controller's graveyard."],
    ['Creature', '{T}: Each player may draw a card, then each player who drew a card this way gains 1 life.'],
    ['Sorcery', 'Target creature gets +X/+X or -X/-X until end of turn, where X is the number of Swamps you control.'],
    ['Creature', '{1}: This creature gets +1/-1 or -1/+1 until end of turn.'],
    ['Creature', "{R}, Sacrifice this creature: It deals 2 damage to target creature it's blocking."],
    ['Creature', "{1}: ~ deals 1 damage to target creature that's blocking it."],
    ['Land', '{T}: Add {R}. When that mana is spent to cast a red instant or sorcery spell, copy that spell and you may choose new targets for the copy.'],
    ['Creature', "{T}: ~ deals damage to each player equal to half that player's life total, rounded down."],
    ['Sorcery', "Exile all cards from target player's library, then that player shuffles their hand into their library."],
    ['Creature', '{T}: Add one mana of any color. If this mana is spent to cast a creature spell, that creature enters with an additional +1/+1 counter on it.'],
  ])('%s: %s', (type, text) => { expect(reads(type, text)).toBe(true); });

  it.each([
    ['Sorcery', "Destroy target creature with mana value less than or equal to the number of lands in its controller's graveyard."],
    ['Sorcery', 'Target creature gets +2/+2 or gains flying until end of turn.'],
    ['Land', '{T}: Add {R}. When that mana is spent, copy that spell and you may choose new targets for the copy.'],
  ])('leaves by hand %s: %s', (type, text) => { expect(reads(type, text)).toBe(false); });
});

describe('playing them', () => {
  it('cards go under the library and that many and one more are drawn', () => {
    const Wake = written('Test Wake', 'Sorcery', '{1}', 'Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one.');
    const t = playTable({ hands: [[Wake, basic('Island'), basic('Swamp'), basic('Plains')]], libraries: [forests(6)] });
    t.cast(0, 'Test Wake', (p, u) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => ['Island', 'Swamp'].includes(u.names([id])[0] ?? '')) } : undefined));
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Forest', 'Forest', 'Forest', 'Plains']);
    const library = t.names(t.sc.state.zones.library[0] ?? []);
    expect([library.length, library.slice(0, 2).sort()]).toStrictEqual([5, ['Island', 'Swamp']]);
  });

  it('only a creature no dearer than its own controller has cards in the graveyard is a target', () => {
    const Drown = written('Test Drown', 'Instant', '{1}', "Destroy target creature with mana value less than or equal to the number of cards in its controller's graveyard.");
    const big = () => creature('Test Giant', '{3}', 3, 3);
    const t = playTable({ hands: [[Drown]], graveyards: [forests(5), forests(2)], battlefield: [[], [big()]] });
    expect(() => t.cast(0, 'Test Drown', aimAt(['Test Giant']))).toThrow();
    const u = playTable({ hands: [[Drown]], graveyards: [[], forests(3)], battlefield: [[], [big()]] });
    u.cast(0, 'Test Drown', aimAt(['Test Giant']));
    expect(u.names(u.sc.state.zones.battlefield)).toStrictEqual([]);
  });

  it.each([[true, []], [false, ['Test Giant']]] as const)('one boost or the other: up %s', (up, left) => {
    const Shift = written('Test Shift', 'Instant', '{1}', 'Target creature gets +1/-3 or -3/+1 until end of turn.');
    const t = playTable({ hands: [[Shift]], battlefield: [[], [creature('Test Giant', '{3}', 3, 3)]] });
    t.cast(0, 'Test Shift', both(aimAt(['Test Giant']), option(up ? 0 : 1)));
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(left);
  });

  it('the spell that mana was spent on is copied', () => {
    const Lens = written('Test Lens', 'Artifact', '{1}', '{T}: Add {R}. When that mana is spent to cast a red instant or sorcery spell, copy that spell and you may choose new targets for the copy.');
    const Spark = written('Test Spark', 'Sorcery', '{R}', '~ deals 2 damage to target player.');
    const t = playTable({ hands: [[Spark]], battlefield: [[Lens]], pools: ['', ''], life: [20, 20] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Lens'), ability: 0, choice: null });
    t.cast(0, 'Test Spark', aimAt([1]));
    expect(t.life(1)).toBe(16);
  });

  it('each player is dealt half of their own life', () => {
    const Oni = written('Test Oni', 'Creature — Demon', '{1}', "{T}: ~ deals damage to each player equal to half that player's life total, rounded down.", { pt: '4/3' });
    const t = playTable({ battlefield: [[Oni]], life: [15, 40] });
    t.activate(0, 'Test Oni', 0);
    expect([t.life(0), t.life(1)]).toStrictEqual([8, 20]);
  });

  it('a library is exiled whole and the hand becomes the library', () => {
    const End = written('Test End', 'Sorcery', '{1}', "Exile all cards from target player's library, then that player shuffles their hand into their library.");
    const t = playTable({ hands: [[End, basic('Plains')], [basic('Island'), basic('Swamp')]], libraries: [forests(2), forests(3)] });
    t.cast(0, 'Test End', aimAt([1]));
    expect([t.hand(0).length, t.hand(1).length, t.names(t.sc.state.zones.library[1] ?? []).sort(), t.sc.state.zones.library[0]?.length, t.sc.state.zones.exile.length]).toStrictEqual([1, 0, ['Island', 'Swamp'], 2, 3]);
  });

  it('only those who drew gain life', () => {
    const Kind = written('Test Host', 'Creature — Rabbit', '{1}', '{T}: Each player may draw a card, then each player who drew a card this way gains 1 life.', { pt: '1/3' });
    const t = playTable({ battlefield: [[Kind]], libraries: [forests(2), forests(2)], life: [20, 20] });
    t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
    expect([t.hand(0).length, t.hand(1).length, t.life(0), t.life(1)]).toStrictEqual([0, 1, 20, 21]);
  });
});
