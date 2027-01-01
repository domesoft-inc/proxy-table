// Life that an instruction takes or gives for each of several objects or players is one event for each player, all of
// them at the same time (CR 119.3, 119.9, 608.2f); what was done "this way" before the loop is known to all its turns.
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard, say } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 2, 2);
const cow = creature('Test Cow', '{G}', 3, 3);
const cog = (name: string, cost: string) => readCard(name, 'Artifact', cost, '');
const SEED = 'Destroy all artifacts. For each artifact destroyed this way, its controller gains life equal to its mana value.';

describe('life for each of several objects', () => {
  it('is one gain of the total for each player', () => {
    const choir = readCard('Test Choir', 'Enchantment', '{1}', 'Whenever you gain life, draw a card.');
    const t = playedWhole({ battlefield: [[choir, cog('Test Cog', '{2}'), cog('Test Gear', '{3}')], [cog('Test Bolt', '{1}')]], hands: [[readCard('Test Seed', 'Sorcery', '{G}', SEED)], []], libraries: [deck, deck] });
    const events = t.cast(0, 'Test Seed');
    expect([t.life(0), t.life(1), t.hand(0).length, events.filter((e) => e.e.k === 'life').length]).toStrictEqual([45, 41, 1, 2]);
  });
  it('is raised once by what adds to a gain (CR 119.10)', () => {
    const well = readCard('Test Well', 'Enchantment', '{1}', 'If you would gain life, you gain that much life plus 1 instead.');
    const t = playedWhole({ battlefield: [[well, cog('Test Cog', '{2}'), cog('Test Gear', '{3}')], []], hands: [[readCard('Test Seed', 'Sorcery', '{G}', SEED)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Seed');
    expect(t.life(0)).toBe(46);
  });
  it('is one loss for each player, and one gain of what goes with it', () => {
    const leech = readCard('Test Leech', 'Enchantment', '{1}', 'Whenever an opponent loses life, draw a card.\nWhenever you gain life, draw a card.');
    const tax = readCard('Test Tax', 'Sorcery', '{B}', 'For each creature an opponent controls, its controller loses 2 life and you gain 2 life.');
    const t = playedWhole({ players: 3, battlefield: [[leech], [ant, bee], [cow]], hands: [[tax], [], []], libraries: [deck, deck, deck] });
    t.cast(0, 'Test Tax');
    expect([t.life(0), t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([46, 36, 38, 3]);
  });
});

describe('what was done this way before the loop', () => {
  it('is what each of them is dealt damage for, at once (CR 702.15e)', () => {
    const choir = readCard('Test Choir', 'Enchantment', '{1}', 'Whenever you gain life, draw a card.');
    const saint = readCard('Test Saint', 'Creature — Cleric', '{W}', 'Lifelink\n{T}: Destroy all artifacts. ~ deals damage to each player equal to the number of artifacts they controlled that were put into a graveyard this way.', '0/9');
    const t = playedWhole({ battlefield: [[choir, saint, cog('Test Cog', '{2}')], [cog('Test Bolt', '{1}'), cog('Test Gear', '{3}')]], libraries: [deck, deck] });
    t.activate(0, 'Test Saint', 1);
    expect([t.life(0), t.life(1), t.hand(0).length]).toStrictEqual([40 - 1 + 3, 38, 1]);
  });
});

describe('cards that several players reveal until they find one', () => {
  it('enter at the same time: each sees the others (CR 603.6a)', () => {
    const scout = (name: string) => readCard(name, 'Creature — Scout', '{W}', 'Whenever another creature enters, you gain 1 life.', '1/1');
    const swap = readCard('Test Swap', 'Sorcery', '{R}', 'Exile any number of target creatures controlled by different players. For each creature exiled this way, its controller reveals cards from the top of their library until they reveal a creature card, puts that card onto the battlefield, then puts the rest on the bottom of their library in a random order.');
    const t = playedWhole({ battlefield: [[ant], [bee]], hands: [[swap], []], libraries: [[...deck, scout('Test Scout A')], [...deck, scout('Test Scout B')]] });
    t.cast(0, 'Test Swap', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('Test Ant') }, { obj: x.sc.id('Test Bee') }]] } : say(true)(p, x)));
    expect([t.sc.find('Test Scout A').zone, t.sc.find('Test Scout B').zone, t.life(0), t.life(1)]).toStrictEqual(['battlefield', 'battlefield', 41, 41]);
  });
});
