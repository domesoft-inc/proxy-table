// A token that enters blocking, what a creature that was not cast does instead of entering, loyalty abilities twice a turn, and what follows
// when the opponent an offer was made to turns it down (CR 118.12, 509.4, 606.3, 614.12, 702.24a).
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const ogre = creature('Test Ogre', '{R}', 3, 3);
const box = (text: string, type = 'Artifact', size = '3/3') => readCard('Test Box', type, '{1}', text, type.includes('Creature') ? size : undefined);
const KING = "Whenever this creature blocks a creature, create a 1/1 white Cat Soldier creature token with vigilance that's blocking that creature.";
const SPROUT = "Create a 1/1 green Saproling creature token that's blocking target creature attacking you.";
const MOON = "Until end of turn, if a creature would enter and it wasn't cast, exile it instead.";
const TELL = "When this enchantment enters, target opponent may have you draw a card. If they don't, they lose 4 life and you surveil 1.";
const TWICE = 'You may activate the loyalty abilities of Test Box twice each turn rather than only once.\n[+1]: You gain 2 life.';

describe('read', () => {
  it.each([
    ['Creature — Test', KING], ['Instant', SPROUT], ['Instant', MOON], ['Enchantment', TELL], ['Legendary Planeswalker — Test', TWICE],
    ['Artifact', "Sacrifice this artifact: Until end of turn, if a nontoken creature would enter and it wasn't cast, exile it instead."],
    ['Enchantment', 'Green creatures have "Cumulative upkeep {1}."'],
    ['Enchantment — Aura', 'Enchant creature\nEnchanted creature has "Cumulative upkeep {1}."'],
    ['Creature — Test', 'Tribute 2\nWhen this creature enters, if tribute wasn\'t paid, it gains haste and "When this creature dies, return it to its owner\'s hand."'],
    ['Sorcery', 'You may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once.'],
    ['Artifact', "At the beginning of each player's upkeep, that player may pay {R}{R} or 2 life. If the player does, they gain control of this artifact."],
  ])('%s: %s', (type, text) => expect(readings(written('Test Box', type, '{1}', text, { ...(type.includes('Creature') ? { pt: '3/3' } : {}), ...(type.includes('Planeswalker') ? { loyalty: '3' } : {}) })).every((c) => c === 'understood')).toBe(true));
  it("a token's own name is not the card's", () => {
    const c = written('Test Box of Ember', 'Artifact', '{1}', '{2}: Create Ember the Returned, a legendary 5/5 black Demon Spirit creature token with flying.');
    expect(readings(c)).toStrictEqual(['understood']);
    expect(JSON.stringify(c)).toContain('"name":"Ember the Returned"');
  });
});

describe('played', () => {
  it('the token blocks what its maker blocks, and both deal damage', () => {
    const t = playedWhole({ battlefield: [[creature('Test Wurm', '{G}', 6, 4)], [box(KING, 'Creature — Test')]], hands: [[], []], libraries: [[ant, ant], [ant, ant]] });
    const life = t.life(1);
    fight(t, [['Test Wurm', 1]], [['Test Box', 'Test Wurm']]);
    expect([t.life(1), t.names(t.sc.state.zones.graveyard[0] ?? [])]).toStrictEqual([life, ['Test Wurm']]);
  });
  it('an unblocked attacker becomes blocked', () => {
    const t = playedWhole({ battlefield: [[ogre], [basic('Forest')]], hands: [[], [readCard('Test Sprout', 'Instant', '{0}', SPROUT)]], libraries: [[ant, ant], [ant, ant]] });
    const life = t.life(1);
    t.sc.find('Test Ogre').controlSinceTurn = -1;
    advance(t, (s) => s.turn.step === 'declareBlockers' && s.zones.stack.length === 0, (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Test Ogre'), target: { player: 1 } }] } : undefined));
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Sprout', aimAt(['Test Ogre']));
    expect(t.sc.state.turn.combat?.attackers[0]).toMatchObject({ blocked: true });
    advance(t, (s) => s.turn.step === 'main2');
    expect(t.life(1)).toBe(life);
  });
  it('a token and a card put onto the battlefield stay away, a creature cast enters', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[readCard('Test Moon', 'Instant', '{0}', MOON), readCard('Test Call', 'Sorcery', '{0}', 'Create two 2/2 green Bear creature tokens.'), readCard('Test Rise', 'Sorcery', '{0}', 'Return target creature card from your graveyard to the battlefield.'), creature('Test Newt', '{0}', 1, 1)], []], graveyards: [[ogre], []], libraries: [[ant], [ant]] });
    t.cast(0, 'Test Moon');
    t.cast(0, 'Test Call');
    t.cast(0, 'Test Rise', aimAt(['Test Ogre']));
    t.cast(0, 'Test Newt');
    expect([t.names(t.sc.state.zones.battlefield), t.names(t.sc.state.zones.exile)]).toStrictEqual([['Test Newt'], ['Test Ogre']]);
  });
  it('twice, and not a third time', () => {
    const c = written('Test Box', 'Legendary Planeswalker — Test', '{1}', TWICE, { loyalty: '3' });
    const other = written('Test Sage', 'Legendary Planeswalker — Test', '{1}', '[+1]: You gain 2 life.', { loyalty: '3' });
    const t = playedWhole({ battlefield: [[c, other], []], hands: [[], []], libraries: [[ant], [ant]] });
    Object.assign(t.sc.find('Test Box').counters, { loyalty: 3 });
    Object.assign(t.sc.find('Test Sage').counters, { loyalty: 3 });
    const life = t.life(0);
    t.activate(0, 'Test Box', 1);
    t.activate(0, 'Test Box', 1);
    expect(t.life(0)).toBe(life + 4);
    expect(() => t.activate(0, 'Test Box', 1)).toThrow();
    t.activate(0, 'Test Sage', 0);
    expect(() => t.activate(0, 'Test Sage', 0)).toThrow();
  });
  it('the opponent who turns the offer down is the one who loses life', () => {
    const play = (yes: boolean): number[] => {
      const t = playedWhole({ battlefield: [[], []], hands: [[box(TELL, 'Enchantment')], []], libraries: [[ant, ant], [ant]] });
      const life = [t.life(0), t.life(1)] as [number, number];
      t.cast(0, 'Test Box', both(aimAt([1]), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined)));
      return [t.life(0) - life[0], t.life(1) - life[1], t.hand(0).length];
    };
    expect([play(true), play(false)]).toStrictEqual([[0, 0, 1], [0, -4, 0]]);
  });
});
