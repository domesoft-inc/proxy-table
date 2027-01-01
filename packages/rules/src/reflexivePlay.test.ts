// What a "when you do" ability says of its own target (CR 603.12), an Army amassed for it (CR 701.47), a line
// of a spell that changes the one above it (CR 608.2c), and a mode at random unless its controller may choose
// (CR 700.2, 603.3c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countNamed, fight, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const isTapped = (t: PlayTable, name: string) => t.sc.find(name).status.tapped;
const mine = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.controller, isTapped(t, name), d.keywords.includes('haste')]; };

describe('when you do, said of its target', () => {
  const thief = () => readCard('Test Thief', 'Creature — Rogue', '{2}{R}', 'When Test Thief enters, you may sacrifice another creature. When you do, gain control of target creature an opponent controls until end of turn. Untap that creature. It gains haste until end of turn.', '2/2');
  it('the creature taken is untapped and hasty', () => {
    const t = playTable({ battlefield: [[placed(creature('Test Cat', '{1}', 1, 1), {})], [placed(creature('Test Ox', '{1}', 5, 5), {})]], hands: [[thief()], []] });
    t.sc.find('Test Ox').status.tapped = true;
    t.cast(0, 'Test Thief', both(say(true), aimAt(['Test Ox'])));
    expect(countNamed(t, 'Test Cat')).toBe(0);
    expect(mine(t, 'Test Ox')).toStrictEqual([0, false, true]);
  });

  const chief = () => readCard('Test Goblin', 'Creature — Goblin', '{2}{B}{R}', "When Test Goblin enters, amass Orcs 2. When you do, until end of turn, gain control of target nonlegendary creature an opponent controls with power less than or equal to the amassed Army's power. Untap that creature. It gains haste until end of turn.", '1/1');
  const start = () => {
    const t = playTable({ battlefield: [[], [placed(creature('Test Elk', '{1}', 2, 4), {}), placed(creature('Test Ox', '{1}', 5, 5), {})]], hands: [[chief()], []] });
    t.sc.find('Test Elk').status.tapped = true;
    return t;
  };
  it('the Army\'s power as it now is limits the target, and the target is what is untapped', () => {
    const t = start();
    t.cast(0, 'Test Goblin', aimAt(['Test Elk']));
    expect(mine(t, 'Test Elk')).toStrictEqual([0, false, true]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).controller).toBe(1);
    const big = playTable({ battlefield: [[], [placed(creature('Test Ox', '{1}', 5, 5), {})]], hands: [[chief()], []] });
    big.cast(0, 'Test Goblin');
    expect(chars(big.sc.state, big.sc.lib, big.sc.id('Test Ox')).controller).toBe(1);
  });
});

describe('a line that changes the one above', () => {
  const seam = () => readCard('Test Seam', 'Sorcery', '{B}{B}', 'Return target creature card from your graveyard to your hand.\nThreshold — Return that card from your graveyard to the battlefield instead if there are seven or more cards in your graveyard.');
  const go = (others: number) => {
    const t = playTable({ battlefield: [[], []], hands: [[seam()], []], graveyards: [[creature('Test Ox', '{1}', 5, 5), ...Array.from({ length: others }, () => basic('Swamp'))], []] });
    t.cast(0, 'Test Seam', aimAt(['Test Ox']));
    return [countNamed(t, 'Test Ox'), t.names(t.hand(0)).length];
  };
  it('seven cards, the target counted and the spell not', () => {
    expect([go(5), go(6)]).toStrictEqual([[0, 1], [1, 0]]);
  });

  const dawn = () => readCard('Test Dawn', 'Sorcery', '{X}{G}', 'Reveal the top X cards of your library. Put all land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order.\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, untap those lands.');
  const lands = (spells: number) => {
    const t = playTable({ battlefield: [Array.from({ length: 4 }, () => placed(basic('Forest'), {})), []], hands: [[dawn()], []], graveyards: [Array.from({ length: spells }, (_, i) => readCard('Test Note ' + i, 'Sorcery', '{G}', 'You gain 1 life.')), []],
      libraries: [[basic('Island'), creature('Test Ox', '{1}', 5, 5), basic('Island')], []] });
    t.cast(0, 'Test Dawn', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    const now = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Island');
    return [now.length, now.filter((id) => t.sc.state.objects[id]!.status.tapped).length];
  };
  it('the lands it put there stay tapped, or are untapped with two spells in the graveyard', () => {
    expect([lands(1), lands(2)]).toStrictEqual([[2, 2], [2, 0]]);
  });
});

describe('one mode at random, or chosen', () => {
  const mary = () => readCard('Test Mary', 'Creature — Mutant', '{1}{B}', 'Whenever Test Mary attacks, choose one at random. If you discarded a card this turn, you choose one instead.\n• Mary — Create a Treasure token.\n• Test Mary — You gain 3 life.\n• Bloody Mary — Each opponent loses 2 life and you gain 2 life.', '2/2');
  const go = (discard: boolean) => {
    const t = playTable({ battlefield: [[placed(mary(), {})], []], hands: [[readCard('Test Purge', 'Instant', '{B}', 'Discard a card.'), basic('Swamp')], []] });
    if (discard) t.cast(0, 'Test Purge');
    let asked = 0; const life = t.life(0);
    fight(t, [['Test Mary', 1]], [], (p) => { if (p.body.k !== 'modes') return undefined; asked += 1; return { k: 'modes', modes: [1] }; });
    return [asked, t.life(0) - life] as const;
  };
  it('asks only after a discard', () => {
    expect(go(true)).toStrictEqual([1, 3]);
    expect(go(false)[0]).toBe(0);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    ['Creature — Bird', "When Test Odd enters, gain control of target creature with power less than or equal to the amassed Army's power."],
    ['Creature — Bird', "Whenever a creature enters, amass Orcs 1. Destroy target creature with power less than or equal to the amassed Army's power."],
  ])('%s: %s', (type, text) => {
    expect(readings(written('Test Odd', type, '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
  it('"those lands" with no lands put onto the battlefield above', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{3}{U}', 'Draw a card.\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, untap those lands.'))).toStrictEqual(['understood', 'none']);
  });
});
