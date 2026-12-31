// "Exert ~" as a cost (CR 701.43a), how often and by whom an ability may be activated (CR 602.2, 602.5b), "each other
// creature that shares a color with it" (CR 105.2), "revealed this way" of the top cards, and a nonbasic land, played through the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as Read).extra.every(isAutomatic);
const said = (type: string, text: string): string => (written('Test Words', type, '{1}', text) as Read).extra.map((a) => explainAbility(a)).join(' ');
const deck = () => Array.from({ length: 6 }, () => basic('Forest'));
const goTo = (t: PlayTable, turn: number): void => { t.d.run((s) => s.turn.number >= turn && s.turn.step === 'main1'); expect(t.sc.state.turn.number).toBe(turn); };
const of = (name: string, cost: string) => readCard(name, 'Creature — Bear', cost, '', '2/2');

describe('"Exert ~" as part of a cost', () => {
  it('it stays tapped through its controller\'s next untap step only', () => {
    const t = playTable({ battlefield: [[placed(readCard('Test Drummer', 'Creature — Elf', '{G}', '{T}, Exert ~: You gain 3 life.', '1/1'), {})], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Drummer', 0);
    expect(t.life(0)).toBe(43);
    const turn = t.sc.state.turn.number;
    goTo(t, turn + 2);
    expect(t.sc.find('Test Drummer').status.tapped).toBe(true);
    goTo(t, turn + 4);
    expect(t.sc.find('Test Drummer').status.tapped).toBe(false);
  });
  it('a mana ability with it does the same, and the mana is there', () => {
    const t = playTable({ pools: [''], battlefield: [[placed(readCard('Test Spring', 'Land', '', '{T}, Exert ~: Add {C}{C}.'), {})], []], libraries: [deck(), deck()] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Spring'), ability: 0, choice: null });
    expect(t.sc.state.players[0]!.pool).toHaveLength(2);
    goTo(t, t.sc.state.turn.number + 2);
    expect(t.sc.find('Test Spring').status.tapped).toBe(true);
  });
  it('is said, and exerting something else is not read', () => {
    expect(said('Creature — Elf', '{T}, Exert ~: Draw a card.')).toMatch(/exert ~/i);
    expect(reads('Creature — Elf', '{T}, Exert another creature you control: Draw a card.')).toBe(false);
  });
});

describe('how often, and by whom', () => {
  it('no more than twice each turn', () => {
    const t = playTable({ pools: ['BBB'], battlefield: [[placed(readCard('Test Bat', 'Creature — Bat', '{B}', '{B}: ~ gets +1/+0 until end of turn. Activate no more than twice each turn.', '0/1'), {})], []] });
    t.activate(0, 'Test Bat', 0);
    t.activate(0, 'Test Bat', 0);
    expect(() => t.activate(0, 'Test Bat', 0)).toThrow();
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bat')).power).toBe(2);
  });
  it('any player, but only as a sorcery: on their own turn', () => {
    const card = readCard('Test Gossip', 'Creature — Human', '{B}', '{0}: You gain 1 life. Any player may activate this ability but only as a sorcery.', '1/1');
    const t = playTable({ battlefield: [[placed(card, {})], []], libraries: [deck(), deck()] });
    expect(() => t.activate(1, 'Test Gossip', 0)).toThrow();
    t.activate(0, 'Test Gossip', 0);
    goTo(t, t.sc.state.turn.number + 1);
    t.activate(1, 'Test Gossip', 0);
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 41]);
  });
  it('near misses stay by hand', () => {
    expect(reads('Creature — Bat', '{B}: ~ gets +1/+0 until end of turn. Activate no more than X times each turn.')).toBe(false);
    expect(reads('Creature — Bat', '{B}: ~ gets +1/+0 until end of turn. Activate no more than twice.')).toBe(false);
  });
});

describe('"each other creature that shares a color with it"', () => {
  const beam = readCard('Test Beam', 'Instant', '{1}', '~ deals 2 damage to target creature and each other creature that shares a color with it.');
  const table = (): PlayTable => playTable({ pools: ['C'], hands: [[beam], []], battlefield: [[of('Test Cub', '{G}'), of('Test Mongrel', '{G}{R}')], [of('Test Bear', '{G}'), of('Test Imp', '{B}'), of('Test Golem', '{2}')]] });
  const dead = (t: PlayTable): string[] => ['Test Cub', 'Test Mongrel', 'Test Bear', 'Test Imp', 'Test Golem'].filter((n) => t.sc.find(n).zone === 'graveyard');
  it('whoever controls them; only colors of the target count', () => {
    const t = table();
    t.cast(0, 'Test Beam', aimAt(['Test Mongrel']));
    expect(dead(t)).toStrictEqual(['Test Cub', 'Test Mongrel', 'Test Bear']);
  });
  it('a colorless target shares with none', () => {
    const t = table();
    t.cast(0, 'Test Beam', aimAt(['Test Golem']));
    expect(dead(t)).toStrictEqual(['Test Golem']);
  });
  it('"those creatures" are all of them, and it is said', () => {
    const t = playTable({ pools: ['C'], hands: [[readCard('Test Rally', 'Instant', '{1}', 'Untap target creature and each other creature that shares a color with it. Those creatures get +2/+0 until end of turn.')], []],
      battlefield: [[of('Test Cub', '{G}'), of('Test Imp', '{B}')], [of('Test Bear', '{G}')]] });
    t.cast(0, 'Test Rally', aimAt(['Test Cub']));
    expect(['Test Cub', 'Test Bear', 'Test Imp'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toStrictEqual([4, 4, 2]);
    expect(said('Instant', 'Destroy target enchantment and each other enchantment that shares a color with it.')).toMatch(/target enchantment and each other enchantment that shares a color with it/i);
    expect(reads('Instant', '~ deals 2 damage to any target and each other creature that shares a color with it.')).toBe(false);
  });
});

describe('small wordings', () => {
  it('all land cards revealed this way', () => {
    const t = playTable({ pools: ['C'], hands: [[readCard('Test Compost', 'Sorcery', '{1}', 'Reveal the top four cards of your library. Put all land cards revealed this way into your hand and the rest into your graveyard.')], []],
      libraries: [[basic('Forest'), of('Test Ox', '{G}'), basic('Island'), of('Test Ant', '{G}'), basic('Swamp')], []] });
    t.cast(0, 'Test Compost');
    expect([t.hand(0).length, t.sc.state.zones.graveyard[0]!.length, t.sc.state.zones.library[0]!.length]).toStrictEqual([2, 3, 1]);
    expect(reads('Sorcery', 'Look at the top four cards of your library. Put all land cards revealed this way into your hand and the rest into your graveyard.')).toBe(false);
  });
  it.each([['Test Mesa', 2], ['Forest', 0]])('if that land was nonbasic: %s', (land, lost) => {
    const t = playTable({ pools: ['C'], hands: [[readCard('Test Rain', 'Sorcery', '{1}', "Destroy target land. If that land was nonbasic, ~ deals 2 damage to the land's controller.")], []],
      battlefield: [[], [land === 'Forest' ? basic('Forest') : placed(readCard('Test Mesa', 'Land', '', '{T}: Add {C}.'), {})]] });
    t.cast(0, 'Test Rain', aimAt([land]));
    expect(t.life(1)).toBe(40 - lost);
  });
});
