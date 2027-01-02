// Short wordings of instants and abilities, each read and played: "with power and toughness each equal to its mana
// value", "that dealt damage to you this turn", "if you controlled that permanent", "that share a creature type from
// your graveyard" (CR 120.3, 205.3m, 608.2h, 613.4b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playTable, readCard, written } from './testing/play.js';
import { artifact, creature } from './testing/scenario.js';

const rite = (text: string) => readCard('Test Rite', 'Instant', '{0}', text);
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness, d.types.includes('creature')]; };

describe('"an artifact creature with power and toughness each equal to its mana value" (CR 613.4b)', () => {
  const words = ' an artifact creature with power and toughness each equal to its mana value';
  it("for a turn: the artifact's own mana value, not that of the source", () => {
    const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{5}', '{0}: Target noncreature artifact becomes' + words + ' until end of turn.', '4/4');
    const t = playTable({ battlefield: [[golem, artifact('Test Relic', '{3}')], []] });
    t.activate(0, 'Test Golem', 0, aimAt(['Test Relic']));
    expect([size(t, 'Test Relic'), size(t, 'Test Golem')]).toStrictEqual([[3, 3, true], [4, 4, true]]);
    t.d.run((s) => s.turn.active === 1);
    expect(size(t, 'Test Relic')[2]).toBe(false);
  });
  it('for as long as a permanent says so: each by its own', () => {
    const march = readCard('Test March', 'Enchantment', '{3}{U}', 'Each noncreature artifact is' + words + '.');
    const t = playTable({ battlefield: [[march, artifact('Test Relic', '{3}')], [artifact('Test Idol', '{1}'), written('Test Golem', 'Artifact Creature — Golem', '{5}', '', { pt: '1/2' })]] });
    expect(['Test Relic', 'Test Idol', 'Test Golem'].map((n) => size(t, n))).toStrictEqual([[3, 3, true], [1, 1, true], [1, 2, true]]);
  });
});

describe('"that dealt damage to you this turn" (CR 120.3)', () => {
  it('only what dealt damage to that player may be the target', () => {
    const t = playTable({ hands: [[], [rite('Destroy target creature that dealt damage to you this turn.')]], battlefield: [[creature('Elk A', '{1}', 1, 1), creature('Elk B', '{1}', 1, 1)], []] });
    fight(t, [['Elk A', 1]]);
    if (t.sc.state.turn.priority === 0) t.d.pass(0);
    t.cast(1, 'Test Rite');
    expect([t.sc.find('Elk A').zone, t.sc.find('Elk B').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
});

describe('"if you controlled that permanent" (CR 608.2h)', () => {
  const BACK = "Return target nonland permanent to its owner's hand. If you controlled that permanent, draw a card.";
  const pages = [1, 2, 3].map((n) => creature('Page ' + n, '{9}', 1, 1));
  const back = (aim: string, steal = false): number => {
    const take = written('Test Theft', 'Sorcery', '{0}', 'Gain control of target creature.');
    const t = playTable({ hands: [[rite(BACK), take], []], libraries: [pages, pages], battlefield: [[creature('Own Elk', '{1}', 1, 1)], [creature('Their Elk', '{1}', 1, 1)]] });
    if (steal) t.cast(0, 'Test Theft', aimAt([aim]));
    t.cast(0, 'Test Rite', aimAt([aim]));
    expect(t.sc.find(aim).zone).toBe('hand');
    return t.names(t.hand(0)).filter((n) => n.startsWith('Page')).length;
  };
  it('as it last was: yours, theirs, and theirs under your control', () =>
    expect([back('Own Elk'), back('Their Elk'), back('Their Elk', true)]).toStrictEqual([1, 0, 1]));
});

describe('"that share a creature type from your graveyard" (CR 205.3m)', () => {
  it('two that share none are refused', () => {
    const elf = (name: string, type: string) => written(name, 'Creature — ' + type, '{1}', '', { pt: '1/1' });
    const t = playTable({ hands: [[rite('Return two target creature cards that share a creature type from your graveyard to your hand.')], []], graveyards: [[elf('Card A', 'Elf Scout'), elf('Card B', 'Goblin'), elf('Card C', 'Goblin Scout')], []] });
    expect(() => t.cast(0, 'Test Rite', aimAt(['Card A', 'Card B']))).toThrow();
    const u = playTable({ hands: [[rite('Return two target creature cards that share a creature type from your graveyard to your hand.')], []], graveyards: [[elf('Card A', 'Elf Scout'), elf('Card B', 'Goblin'), elf('Card C', 'Goblin Scout')], []] });
    u.cast(0, 'Test Rite', aimAt(['Card B', 'Card C']));
    expect(u.names(u.hand(0)).sort()).toStrictEqual(['Card B', 'Card C']);
  });
});

it.each([
  'Destroy target creature that dealt damage to an opponent this turn.',
  "Draw a card. If you controlled that permanent, draw a card.",
])('not read: %s', (text) => expect(written('Test Rite', 'Instant', '{0}', text).extra.every(isAutomatic)).toBe(false));
