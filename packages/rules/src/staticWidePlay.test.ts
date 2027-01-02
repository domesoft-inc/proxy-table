// Statics about everybody or a whole kind of thing (text/grammar/staticWide.ts), hexproof from a quality, and what a deck
// may hold, read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { maxHandSize } from './rules.js';
import { aimAt, fight, pick, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, instant, land, placed } from './testing/scenario.js';

const conf = (text: string, type = 'Enchantment'): string[] => readings(written('Test Decree', type, '{2}', text));
const decree = (text: string, type = 'Enchantment', pt?: string) => readCard('Test Decree', type, '{0}', text, pt);
const bear = (name = 'Test Bear', sub = 'Bear') => creature(name, '{G}', 2, 2, { subtypes: [sub] });
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const typing = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);
const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
const tapped = (t: PlayTable, name: string): number => t.sc.all(name).filter((o) => o.status.tapped).length;
/** Passes until seat 0's own next turn has reached its main phase; answers prompts by choose. */
const nextOwnTurn = (t: PlayTable, choose?: Parameters<PlayTable['settle']>[0]) => {
  const now = t.sc.state.turn.number;
  for (let i = 0; i < 200 && !(t.sc.state.turn.number >= now + 2 && t.sc.state.turn.step === 'main1'); i++) {
    t.settle(choose);
    if (t.sc.state.turn.number >= now + 2 && t.sc.state.turn.step === 'main1') return;
    if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority);
  }
};

describe('everybody (CR 305.2, 402.2, 502.3)', () => {
  it('changes the hand sizes it speaks of and no others', () => {
    const size = (text: string) => { const t = playTable({ battlefield: [[decree(text)], []] }); return [0, 1].map((s) => maxHandSize(t.sc.state, t.sc.lib, s)); };
    expect(size("Each opponent's maximum hand size is reduced by seven.")).toStrictEqual([7, 0]);
    expect(size('Your maximum hand size is increased by two.')).toStrictEqual([9, 7]);
    expect(size('Players have no maximum hand size.')).toStrictEqual([null, null]);
  });
  it('lets each player play one more land', () => {
    const t = playTable({ battlefield: [[], [decree('Each player may play an additional land on each of their turns.')]], hands: [[basic('Forest', 'Test Wood'), basic('Island', 'Test Isle'), basic('Swamp', 'Test Bog')], []] });
    for (const n of ['Test Wood', 'Test Isle']) t.d.act(0, { t: 'playLand', obj: t.sc.id(n), face: 'front' });
    expect(refused(() => t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Bog'), face: 'front' }))).toBe(true);
  });
  it('untaps no more than the number, of the player\'s choice, and everything else as ever', () => {
    const wood = (n: string) => placed(basic('Forest', n), { tapped: true });
    const t = playTable({ battlefield: [[wood('Test Wood'), wood('Test Glade'), placed(bear(), { tapped: true })], [decree("Players can't untap more than one land during their untap steps.")]], libraries: [[bear('A'), bear('B'), bear('C')], [bear('D'), bear('E')]] });
    nextOwnTurn(t, pick('Test Glade'));
    expect([tapped(t, 'Test Wood'), tapped(t, 'Test Glade'), tapped(t, 'Test Bear')]).toStrictEqual([1, 0, 0]);
  });
  it('asks nobody while the limit is not reached, or its condition does not hold', () => {
    const text = "As long as Test Decree is untapped, players can't untap more than one land during their untap steps.";
    const t = playTable({ battlefield: [[placed(basic('Forest', 'Test Wood'), { tapped: true }), placed(basic('Forest', 'Test Glade'), { tapped: true })], [placed(decree(text, 'Artifact'), { tapped: true })]], libraries: [[bear('A'), bear('B')], [bear('D'), bear('E')]] });
    nextOwnTurn(t);
    // (Their own untap step came first and untapped it, so by now it holds.)
    expect(tapped(t, 'Test Wood') + tapped(t, 'Test Glade')).toBe(1);
    const free = playTable({ battlefield: [[placed(basic('Forest', 'Test Wood'), { tapped: true }), placed(basic('Forest', 'Test Glade'), { tapped: true }), placed(decree(text, 'Artifact'), { tapped: true })], []], libraries: [[bear('A'), bear('B')], [bear('D'), bear('E')]] });
    nextOwnTurn(free);
    expect(tapped(free, 'Test Wood') + tapped(free, 'Test Glade')).toBe(0);
  });
  it('limits the spells of a kind each player casts', () => {
    const t = playTable({ battlefield: [[decree("Each player can't cast more than one noncreature spell each turn.")], []], hands: [[instant('Test Spark', '{R}'), instant('Test Flash', '{R}'), bear()], []] });
    t.cast(0, 'Test Spark');
    expect(refused(() => t.cast(0, 'Test Flash'))).toBe(true);
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
  });
});

describe('lands and types (CR 205.1b, 305.7, 613.1d)', () => {
  it('makes Mountains of nonbasic lands and leaves the basic ones', () => {
    const t = playTable({ battlefield: [[decree('Nonbasic lands are Mountains.')], [land('Test Harbor', ['U', 'W'], { subtypes: ['Island', 'Plains'] }), basic('Forest', 'Test Wood')]] });
    const h = see(t, 'Test Harbor');
    expect([h.subtypes, h.abilities.length, see(t, 'Test Wood').subtypes]).toStrictEqual([['Mountain'], 1, ['Forest']]);
  });
  it('has no "enters tapped" of a land that comes in under it (CR 614.12, 305.7)', () => {
    const slow = readCard('Test Slowland', 'Land', '', 'Test Slowland enters tapped.\n{T}: Add {U}.');
    const t = playTable({ battlefield: [[decree('Nonbasic lands are Mountains.')], []], hands: [[slow], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Slowland'), face: 'front' });
    expect(tapped(t, 'Test Slowland')).toBe(0);
  });
  it('gives the chosen type on the battlefield and everywhere else, to its controller\'s cards only', () => {
    const text = "As Test Decree enters, choose a creature type.\nCreatures you control are the chosen type in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.";
    const t = playTable({ hands: [[decree(text), bear('Test Cub')], [bear('Their Cub')]], battlefield: [[bear()], [bear('Their Bear')]], graveyards: [[bear('Test Old')], []] });
    t.cast(0, 'Test Decree', typing('Elf'));
    const elf = (n: string) => see(t, n).subtypes;
    expect(elf('Test Bear')).toHaveLength(2);
    expect([elf('Test Cub').length, elf('Test Old').length, elf('Their Cub'), elf('Their Bear')]).toStrictEqual([2, 2, ['Bear'], ['Bear']]);
  });
  it('replaces the creature types when nothing says "in addition"', () => {
    const text = "As Test Decree enters, choose a creature type.\nCreatures you control are the chosen type. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.";
    const t = playTable({ hands: [[decree(text), bear('Test Cub')], []], battlefield: [[bear('Test Bear', 'Ogre')], []] });
    t.cast(0, 'Test Decree');
    expect([see(t, 'Test Bear').subtypes.length, see(t, 'Test Cub').subtypes.length]).toStrictEqual([1, 1]);
    expect(see(t, 'Test Bear').subtypes).toStrictEqual(see(t, 'Test Cub').subtypes);
  });
  it('makes artifacts of permanent spells and cards, not of lands and instants', () => {
    const text = "Nonland permanents you control are artifacts in addition to their other types. The same is true for permanent spells you control and nonland permanent cards you own that aren't on the battlefield.";
    const t = playTable({ battlefield: [[decree(text), basic('Forest', 'Test Wood')], []], hands: [[bear(), instant('Test Spark', '{R}'), basic('Island', 'Test Isle')], []] });
    expect(['Test Bear', 'Test Spark', 'Test Isle', 'Test Wood'].map((n) => see(t, n).types.includes('artifact'))).toStrictEqual([true, false, false, false]);
  });
});

describe('attacks and abilities (CR 302.6, 508.1c, 602.5)', () => {
  it('lets a creature that just came use its {T} abilities, but not attack', () => {
    const elf = readCard('Test Elf', 'Creature — Elf', '{G}', '{T}: You gain 1 life.', '1/1');
    const t = playTable({ battlefield: [[decree('You may activate abilities of creatures you control as though those creatures had haste.'), placed(elf, { sick: true })], []] });
    t.activate(0, 'Test Elf', 0);
    expect(t.life(0)).toBe(41);
    const plain = playTable({ battlefield: [[placed(elf, { sick: true })], []] });
    expect(refused(() => plain.activate(0, 'Test Elf', 0))).toBe(true);
    const ready = playTable({ battlefield: [[decree('You may activate abilities of creatures you control as though those creatures had haste.'), placed(elf, { sick: true })], []] });
    refused(() => fight(ready, [['Test Elf', 1]]));
    expect(ready.life(1)).toBe(40);
  });
  it('lets no more than so many attack its controller', () => {
    const table = () => playTable({ players: 3, battlefield: [[bear('A'), bear('B')], [decree('No more than one creature can attack you each combat.')], []] });
    expect(refused(() => fight(table(), [['A', 1], ['B', 1]]))).toBe(true);
    const t = table();
    fight(t, [['A', 1], ['B', 2]]);
    expect([t.life(1), t.life(2)]).toStrictEqual([38, 38]);
  });
  it('shuts off the sources with the chosen name, but for mana', () => {
    const text = "As Test Decree enters, choose a card name.\nActivated abilities of sources with the chosen name can't be activated unless they're mana abilities.";
    const elf = readCard('Test Elf', 'Creature — Elf', '{G}', '{0}: You gain 1 life.\n{T}: Add {G}.', '1/1');
    const t = playTable({ hands: [[decree(text)], []], battlefield: [[elf, readCard('Test Cat', 'Creature — Cat', '{G}', '{0}: You gain 1 life.', '1/1')], []] });
    t.cast(0, 'Test Decree', typing('Test Elf'));
    expect(refused(() => t.activate(0, 'Test Elf', 0))).toBe(true);
    t.activate(0, 'Test Cat', 0);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Elf'), ability: 1, choice: null });
    expect(t.life(0)).toBe(41);
  });
});

describe('hexproof from a quality (CR 702.11d)', () => {
  const bolt = (name: string, cost: string) => readCard(name, 'Instant', cost, 'Destroy target creature.');
  const table = (words: string) => playTable({ battlefield: [[readCard('Test Knight', 'Creature — Knight', '{W}', words, '2/2')], []], hands: [[bolt('My Doom', '{B}')], [bolt('Black Doom', '{B}'), bolt('Red Doom', '{R}')]] });
  const hits = (t: PlayTable, seat: 0 | 1, name: string): boolean => {
    if (seat === 1) t.d.pass(0);
    return !refused(() => t.cast(seat, name, aimAt(['Test Knight']))) && t.sc.find('Test Knight').zone === 'graveyard';
  };
  it('stops that much only, and nothing of its own controller', () => {
    expect([hits(table('Hexproof from black'), 1, 'Black Doom'), hits(table('Hexproof from black'), 1, 'Red Doom'), hits(table('Hexproof from black'), 0, 'My Doom')]).toStrictEqual([false, true, true]);
    expect(hits(table('Hexproof from monocolored'), 1, 'Red Doom')).toBe(false);
    expect(hits(table('Hexproof from artifacts, creatures, and enchantments'), 1, 'Red Doom')).toBe(true);
    expect(hits(table('Protection from everything'), 1, 'Red Doom')).toBe(false);
  });
});

describe('the same is true for (CR 611.3a)', () => {
  it('says the sentence again of each keyword', () => {
    const text = 'Whenever Test Digger attacks, exile target card from a graveyard.\nTest Digger has flying as long as a card exiled with it has flying. The same is true for haste, reach, and vigilance.';
    const t = playTable({ battlefield: [[readCard('Test Digger', 'Creature — Zombie', '{B}', text, '2/2')], []], graveyards: [[creature('Test Bird', '{U}', 1, 1, { keywords: ['reach', 'vigilance'] })], []] });
    fight(t, [['Test Digger', 1]], [], aimAt(['Test Bird']));
    expect([...see(t, 'Test Digger').keywords].sort()).toStrictEqual(['reach', 'vigilance']);
  });
});

describe('what is read and what is not', () => {
  it('reads the rules of the deck, and nothing it does not know', () => {
    expect([conf('A deck can have any number of cards named Test Decree.'), conf('A deck can have up to nine cards named Test Decree.')]).toStrictEqual([['understood'], ['understood']]);
    for (const no of ["Players can't untap more than one land you control during their untap steps.", 'Nonbasic lands you control are Mountains and Forests.', 'A deck can have any number of cards named Test Courier.',
      "Creatures you control are the chosen type in addition to their other types.", "Creatures you control are artifacts in addition to their other types. The same is true for permanent spells you control and nonland permanent cards you own that aren't on the battlefield.",
      "Your maximum hand size is reduced by the number of Elves you control.", "Activated abilities of sources with the chosen name can't be activated unless they're mana abilities."]) expect([no, conf(no)]).not.toStrictEqual([no, ['understood']]);
  });
});
