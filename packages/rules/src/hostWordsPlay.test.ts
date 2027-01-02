// What an Aura is attached to and who controls or owns it, "creature or planeswalker" spoken of again, and lands that add more mana
// (CR 115.4, 120.3, 303.4, 601.2c-d, 605.1b, 606.1, 608.2b-h).
import { describe, expect, it } from 'vitest';
import { aimAt, fight, playedWhole, readCard, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec, Placed, Placement } from './testing/scenario.js';
import { creature, placed } from './testing/scenario.js';
import { allChars } from './characteristics.js';
import { manaSources } from './mana.js';
import { explainAbility } from './text/explain.js';

const aura = (text: string, on = 'creature', name = 'Test Veil') => readCard(name, 'Enchantment \u{2014} Aura', '{0}', 'Enchant ' + on + '\n' + text);
const spell = (text: string, name = 'Test Word') => readCard(name, 'Sorcery', '{0}', text);
const land = (name: string, type = 'Land', text = ''): CardSpec => readCard(name, type, '', text);
const walker = (name: string): Placed => placed(written(name, 'Legendary Planeswalker \u{2014} Test', '{3}', '[+1]: You gain 1 life.', { loyalty: '4' }), { counters: { loyalty: 4 } });
const table = (mine: Placement[], theirs: Placement[] = [], hand: CardSpec[] = [], their: CardSpec[] = []): PlayTable =>
  playedWhole({ hands: [hand, their], battlefield: [mine, theirs], libraries: [0, 1].map(() => Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1))) });
const ox = (n = 3, name = 'Ox') => creature(name, '{1}', n, n);
const said = (c: CardSpec): string => c.extra.map((a) => explainAbility(a)).join(' ');
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const manaAbility = (t: PlayTable, name: string) => manaSources(t.sc.state, t.sc.lib, 0).filter((m) => m.source === t.sc.id(name)).flatMap((m) => m.produces);
const upkeepOf = (t: PlayTable, seat: number, choose?: Chooser): void => {
  for (let i = 0; i < 900; i++) {
    const s = t.sc.state;
    if (s.turn.active === seat && s.turn.step === 'draw') return;
    if (s.pending || s.zones.stack.length > 0) t.settle(choose); else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
  }
  throw new Error('no upkeep came');
};

describe('read', () => {
  it.each([
    ["At the beginning of the upkeep of enchanted creature's controller, that player sacrifices that creature unless they pay {2}.", 'may pay {2}'],
    ["At the beginning of the upkeep of enchanted permanent's controller, that player sacrifices it unless they pay {X}, where X is its mana value.", 'mana value'],
    ["At the beginning of the end step of enchanted creature's controller, that player sacrifices that creature.", 'sacrifice enchanted'],
    ["At the beginning of the end step of enchanted creature's controller, destroy that creature if it didn't attack this turn.", "didn't attack"],
    ["At the beginning of the end step of enchanted creature's controller, this Aura deals 2 damage to that player unless that creature attacked this turn.", "didn't attack"],
    ["At the beginning of the upkeep of enchanted creature's controller, that player may pay {4}. If the player does, untap the creature.", 'untap enchanted'],
    ["At the beginning of the upkeep of enchanted artifact's controller, this Aura deals 2 damage to that player unless they sacrifice that artifact.", 'acrifice'],
    ["When this Aura leaves the battlefield, enchanted permanent's controller sacrifices it.", 'sacrifice enchanted'],
    ["{U}: Return enchanted creature and this Aura to their owners' hands.", 'Return ~'], ['When enchanted artifact is put into a graveyard, you gain 6 life.', 'dies'],
    ['Whenever enchanted creature deals damage to a creature, destroy the other creature.', 'estroy'], ['You control enchanted artifact creature.', 'under your control'],
    ['Enchanted creature has shroud as long as its controller controls another creature.', '2 or more'], ['Enchanted creature has intimidate as long as its controller controls no other creatures.', 'less than or equal to 1'],
    ['Enchanted creature gets -2/-0. It gets -6/-0 instead as long as its controller has seven or more cards in their graveyard.', '-4/-0'],
    ["At the beginning of the end step, if enchanted creature's power is 4 or greater, destroy this Aura.", 'power 4 or greater'], ['When this Aura enters, it deals 1 damage to enchanted creature.', '1 damage'],
    ['At the beginning of your upkeep, enchanted creature deals 1 damage to its owner.', "permanent's owner"], ["Waterbend {5}: Enchanted creature's owner shuffles it into their library.", 'shuffles it'],
    ["At the beginning of your end step, this Aura deals 2 damage to enchanted artifact's controller.", "permanent's controller"], ['Remove a healing counter from this Aura: Prevent the next 1 damage that would be dealt to enchanted creature this turn.', 'revent the next 1'],
    ['{1}{W}: The next 1 damage that would be dealt to enchanted creature this turn is dealt to any target instead.', 'instead'], ['Enchanted creature can attack as though it had haste.', 'as though it had haste'],
  ])('an Aura: %s', (text, words) => { expect(said(aura(text, 'permanent'))).toContain(words); });
  it.each([
    ['~ deals 3 damage to target creature or planeswalker. If that creature or planeswalker would die this turn, exile it instead.', 'exile it instead'],
    ["~ deals 2 damage to target player or planeswalker. That player or that planeswalker's controller discards a card.", 'discards'],
    ["~ deals 2 damage to target player or planeswalker. Creatures controlled by that player or by that planeswalker's controller can't block this turn.", "can't block"],
    ["~ deals 2 damage to target player or planeswalker and 1 damage to each creature that player or that planeswalker's controller controls.", "controller controls"],
    ['Target opponent exiles a creature or planeswalker they control with the greatest mana value among creatures and planeswalkers they control.', 'greatest mana value'],
    ['~ deals X damage to target creature or planeswalker and you gain X life. X is the number of creatures you control.', 'for each creature'], ['Destroy target enchanted creature or enchantment creature.', 'enchant'],
    ['Empower Jace 2. (Put two loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[\u{2212}1]: Surveil 1" and "[\u{2212}3]: Draw a card.")', 'Jace'],
  ])('a spell: %s', (text, words) => { expect(said(spell(text))).toContain(words); });
  it.each([
    ['Whenever enchanted player draws a card, they lose 2 life and you gain 2 life.', 'loses 2 life'], ['If a source would deal damage to enchanted player, it deals double that damage to that player instead.', 'enchanted player'],
    ['Whenever a player attacks enchanted player with one or more creatures, that attacking player may discard a card. If the player does, they draw a card.', 'may discard'],
  ])('a Curse: %s', (text, words) => { expect(said(aura(text, 'player'))).toContain(words); });
});

describe('play', () => {
  it('a planeswalker and the creatures of its controller, at one moment', () => {
    const t = table([ox()], [ox(3, 'Cow'), walker('Test Sage')], [spell("~ deals 3 damage to target player or planeswalker and each creature that player or that planeswalker's controller controls.")]);
    t.cast(0, 'Test Word', aimAt(['Test Sage']));
    expect(there(t)).toEqual(['Ox', 'Test Sage']);
    expect(t.sc.find('Test Sage').counters.loyalty).toBe(1);
  });
  it('a target of the player targeted before, or of the controller of the planeswalker targeted', () => {
    const made = (): PlayTable => table([ox()], [ox(3, 'Cow'), walker('Test Sage')], [spell("~ deals 1 damage to target player or planeswalker and 3 damage to target creature that player or that planeswalker's controller controls.")]);
    expect(() => made().cast(0, 'Test Word', aimAt([1], ['Ox']))).toThrow('chosen before');
    const t = made();
    t.cast(0, 'Test Word', aimAt(['Test Sage'], ['Cow']));
    expect(there(t)).toEqual(['Ox', 'Test Sage']);
    const u = table([ox()], [ox(3, 'Cow')], [spell('Target player loses 2 life. Destroy target creature that player controls.')]);
    u.cast(0, 'Test Word', aimAt([1], ['Cow']));
    expect([there(u), u.life(1)]).toEqual([['Ox'], 38]);
  });
  it('mana of the chosen color, for each Elf, and two in any combination', () => {
    const t = table([land('Forest', 'Basic Land \u{2014} Forest'), creature('Elk', '{1}', 1, 1)], [creature('Test Elf', '{G}', 1, 1, { subtypes: ['Elf'] })], [
      aura('As this Aura enters, choose a color.\nWhenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.', 'Forest'),
      aura('Whenever enchanted land is tapped for mana, its controller adds an additional {G} for each Elf on the battlefield.', 'land', 'Test Guide'),
      aura('Whenever enchanted land is tapped for mana, its controller adds an additional two mana in any combination of colors.', 'land', 'Test Dawn')]);
    t.cast(0, 'Test Veil', aimAt(['Forest']));
    const one = manaAbility(t, 'Forest');
    expect(one.every((o) => o.length === 2 && o[0] === 'G')).toBe(true);
    t.cast(0, 'Test Guide', aimAt(['Forest']));
    expect(manaAbility(t, 'Forest').every((o) => o.length === 3)).toBe(true);
    t.cast(0, 'Test Dawn', aimAt(['Forest']));
    expect(manaAbility(t, 'Forest')).toHaveLength(15);
    expect(manaAbility(t, 'Forest').every((o) => o.length === 5)).toBe(true);
  });
  it('attacks the turn it came, as though it had haste', () => {
    const t = table([], [], [readCard('Test Colt', 'Creature', '{0}', '', '2/2'), aura('Enchanted creature can attack as though it had haste.')]);
    t.cast(0, 'Test Colt');
    t.cast(0, 'Test Veil', aimAt(['Test Colt']));
    fight(t, [['Test Colt', 1]]);
    expect(t.life(1)).toBe(38);
  });
  it('double damage to enchanted player, and what its attacker may make', () => {
    const t = table([ox()], [], [aura('If a source would deal damage to enchanted player, it deals double that damage to that player instead.', 'player'),
      aura('Whenever a player attacks enchanted player with one or more creatures, that attacking player may create a tapped 2/2 black Zombie creature token.', 'player', 'Test Curse')]);
    t.cast(0, 'Test Veil', aimAt([1]));
    t.cast(0, 'Test Curse', aimAt([1]));
    fight(t, [['Ox', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.life(1)).toBe(34);
    expect(there(t)).toContain('Zombie');
  });
  it('a loyalty ability of enchanted planeswalker', () => {
    const t = table([walker('Test Sage')], [], [aura('Whenever you activate a loyalty ability of enchanted planeswalker, copy that ability. You may choose new targets for the copy.', 'planeswalker')]);
    t.cast(0, 'Test Veil', aimAt(['Test Sage']));
    t.activate(0, 'Test Sage', 0);
    expect(t.life(0)).toBe(42);
  });
  it('exiles one with the greatest mana value', () => {
    const t = table([], [creature('Cow', '{1}', 3, 3), creature('Elk', '{4}', 1, 1)], [spell('Target opponent exiles a creature or planeswalker they control with the greatest mana value among creatures and planeswalkers they control.')]);
    t.cast(0, 'Test Word', aimAt([1]));
    expect(there(t)).toEqual(['Cow']);
  });
  it('its controller gives up what is enchanted, or pays', () => {
    const t = table([], [ox(3, 'Cow')], [aura("At the beginning of the upkeep of enchanted creature's controller, that player sacrifices that creature unless they pay {2}.")]);
    t.cast(0, 'Test Veil', aimAt(['Cow']));
    upkeepOf(t, 1, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect(there(t)).toEqual([]);
  });
  it('the other creatures of its controller', () => {
    const t = table([], [ox(3, 'Cow'), ox(2, 'Elk')], [aura('Enchanted creature has shroud as long as its controller controls another creature.'), spell('Destroy target creature.')]);
    t.cast(0, 'Test Veil', aimAt(['Cow']));
    const shroud = (): boolean => allChars(t.sc.state, t.sc.lib, 'battlefield').find((d) => d.name === 'Cow')?.keywords.includes('shroud') === true;
    expect(shroud()).toBe(true);
    t.cast(0, 'Test Word', aimAt(['Elk']));
    expect(shroud()).toBe(false);
  });
  it('damage to its controller and to its owner', () => {
    const t = table([], [ox(3, 'Cow')], [aura("At the beginning of your upkeep, enchanted creature deals 1 damage to its owner.\nAt the beginning of your upkeep, this Aura deals 2 damage to enchanted creature's controller.")]);
    t.cast(0, 'Test Veil', aimAt(['Cow']));
    upkeepOf(t, 1); upkeepOf(t, 0);
    expect(t.life(1)).toBe(37);
  });
  it('the Aura itself comes back from the graveyard, not what it was on', () => {
    const t = table([land('Test Peak', 'Basic Land \u{2014} Mountain')], [], [spell('Destroy target land.'),
      aura('{2}: Enchanted Mountain becomes a 6/1 red Spirit creature until end of turn. It\'s still a land.\nWhen enchanted Mountain is put into a graveyard, you may return this card from your graveyard to your hand.', 'Mountain')]);
    t.cast(0, 'Test Veil', aimAt(['Test Peak']));
    t.cast(0, 'Test Word', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt(['Test Peak'])(p, x)));
    expect(t.names(t.hand(0))).toEqual(['Test Veil']);
  });
  it('is shielded from enchanted creatures only', () => {
    const t = table([ox(2, 'Ox')], [readCard('Test Wall', 'Creature', '{1}', 'Prevent all combat damage that would be dealt to this creature by enchanted creatures.', '0/1')], [aura('Enchanted creature gets +1/+1.')]);
    t.cast(0, 'Test Veil', aimAt(['Ox']));
    fight(t, [['Ox', 1]], [['Test Wall', 'Ox']]);
    expect(there(t)).toContain('Test Wall');
    const u = table([ox(2, 'Ox')], [readCard('Test Wall', 'Creature', '{1}', 'Prevent all combat damage that would be dealt to this creature by enchanted creatures.', '0/1')]);
    fight(u, [['Ox', 1]], [['Test Wall', 'Ox']]);
    expect(there(u)).not.toContain('Test Wall');
  });
});
