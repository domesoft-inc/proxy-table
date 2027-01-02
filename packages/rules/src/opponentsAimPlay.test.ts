// Targets that an opponent chooses for somebody else's spell or ability, and damage that the next time goes elsewhere: read, and one game for each.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countNamed, fight, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 2, 2);
const cow = creature('Test Cow', '{2}{G}', 3, 3);
const elk = creature('Test Elk', '{4}{U}{U}', 2, 6);
const mana = Array.from({ length: 10 }, () => basic('Mountain'));
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{R}', text);
/** Answers the questions of this seat only. */
const by = (seat: number, c: Chooser): Chooser => (p, t) => (p.seat === seat ? c(p, t) : undefined);
const seatNamed = (seat: number): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);

const SPELLS = [
  "Tap target creature you control and target creature of an opponent's choice they control. Those creatures fight each other.",
  "Gain control of target creature of an opponent's choice they control.",
  "Destroy target nonbasic land you don't control and target nonbasic land of an opponent's choice you don't control.",
  "Test Spell deals 7 damage to target creature you don't control and 7 damage to target creature of an opponent's choice you don't control.",
  "Destroy target creature of your choice, then destroy target creature of an opponent's choice.",
  "Return target creature card of an opponent's choice from your graveyard to your hand.",
  "An opponent chooses target creature they control. Create a token that's a copy of that creature. That token gains haste until end of turn. Exile the token at the beginning of the next end step.",
  "The next time a source of your choice would deal damage to you this turn, that damage is dealt to target creature of an opponent's choice instead.",
  'The next time a source of your choice would deal damage to target creature this turn, that source deals that damage to you instead.',
] as const;
const OWN = [
  '{1}: The next time this creature would deal combat damage to an opponent this turn, it deals that damage to target creature instead.',
  '{1}: The next time target attacking creature would deal combat damage to this creature this turn, that creature deals that damage to itself instead.',
  '{1}: The next time damage would be dealt to this creature and/or you this turn, that damage is dealt to any target instead.',
  "{T}: For as long as this creature remains tapped, gain control of target creature of an opponent's choice they control.",
  "{T}: This creature deals 1 damage to any target and 1 damage to any target of an opponent's choice.",
] as const;

describe('read', () => {
  it.each(SPELLS)('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{R}', text)).every((c) => c === 'understood')).toBe(true));
  it.each(OWN)('%s', (text) => expect(readings(written('Test Dog', 'Creature — Hound', '{R}', text, { pt: '2/2' })).every((c) => c === 'understood')).toBe(true));
});

describe("a target of an opponent's choice", () => {
  it('is chosen by the opponent, among their own', () => {
    const t = playedWhole({ battlefield: [[...mana, elk], [ant, bee, cow]], hands: [[spell(SPELLS[0])], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(by(0, aimAt(['Test Elk'], [])), by(1, aimAt([], ['Test Cow']))));
    expect([t.sc.find('Test Elk').damage, t.sc.find('Test Cow').damage, t.sc.find('Test Ant').damage]).toStrictEqual([3, 2, 0]);
  });
  it('of the opponent the controller names, where there are several', () => {
    const t = playedWhole({ players: 3, battlefield: [mana, [ant], [bee, cow]], hands: [[spell(SPELLS[1])], [], []], libraries: [deck, deck, deck] });
    t.cast(0, 'Test Spell', both(seatNamed(2), by(2, aimAt(['Test Bee']))));
    expect(['Test Ant', 'Test Bee', 'Test Cow'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.find(n).id).controller)).toStrictEqual([1, 0, 2]);
  });
  it('as a triggered ability is put on the stack', () => {
    const t = playedWhole({ battlefield: [mana, []], graveyards: [[ant, cow], []], libraries: [deck, deck],
      hands: [[readCard('Test Key', 'Creature — Zombie', '{R}', "When this creature enters, return target creature card of an opponent's choice from your graveyard to your hand.", '1/1')], []] });
    t.cast(0, 'Test Key', by(1, aimAt(['Test Ant'])));
    expect([t.sc.find('Test Ant').zone, t.sc.find('Test Cow').zone]).toStrictEqual(['hand', 'graveyard']);
  });
});

describe('damage that goes elsewhere the next time', () => {
  it('of a creature, to another', () => {
    const t = playedWhole({ battlefield: [[...mana, readCard('Test Dog', 'Creature — Hound', '{R}', OWN[0], '2/2')], [elk]], hands: [[], []], libraries: [deck, deck] });
    t.activate(0, 'Test Dog', 0, aimAt(['Test Elk']));
    fight(t, [['Test Dog', 1]]);
    expect([t.life(1), t.sc.find('Test Elk').damage]).toStrictEqual([40, 2]);
  });
  it('of a source of your choice, to you', () => {
    const pin = (name: string) => readCard(name, 'Artifact', '{1}', '{0}: ~ deals 2 damage to target creature.');
    const t = playedWhole({ battlefield: [[...mana, ant, cow, pin('Test Pin'), pin('Test Nail')], []], hands: [[spell(SPELLS[8])], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant']), pick('Test Pin')));
    // Another source and another creature are not spoken of.
    t.activate(0, 'Test Pin', 0, aimAt(['Test Cow']));
    expect([t.life(0), t.sc.find('Test Cow').damage]).toStrictEqual([40, 2]);
    t.activate(0, 'Test Pin', 0, aimAt(['Test Ant']));
    expect([t.life(0), t.sc.find('Test Ant').zone, t.sc.find('Test Ant').damage]).toStrictEqual([38, 'battlefield', 0]);
    // Only the next time.
    t.activate(0, 'Test Pin', 0, aimAt(['Test Ant']));
    expect([t.life(0), countNamed(t, 'Test Ant')]).toStrictEqual([38, 0]);
    const other = playedWhole({ battlefield: [[...mana, ant, pin('Test Pin'), pin('Test Nail')], []], hands: [[spell(SPELLS[8])], []], libraries: [deck, deck] });
    other.cast(0, 'Test Spell', both(aimAt(['Test Ant']), pick('Test Pin')));
    other.activate(0, 'Test Nail', 0, aimAt(['Test Ant']));
    expect([other.life(0), countNamed(other, 'Test Ant')]).toStrictEqual([40, 0]);
  });
});
