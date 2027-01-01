// Wordings of much-played cards, read from invented text and played: what an effect did "this way" and more.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { goadedBy, ruleBoard } from './rules.js';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { inKnownWords } from './text/sameWords.js';
import { aimAt, playedWhole, readCard, type PlayTable } from './testing/play.js';

const auto = (text: string, isSpell = false): boolean => compileText(inKnownWords({ name: 'Test Thing', text } as never), { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const counters = (t: PlayTable, name: string) => t.sc.find(name).counters;
const being = (name: string, size = '2/2', text = '', type = 'Creature — Bear') => readCard(name, type, '{1}{G}', text, size);
const spell = (text: string, cost = '{1}{G}') => readCard('Test Spell', 'Sorcery', cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);

const goaded = (t: PlayTable, name: string) => goadedBy(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), chars(t.sc.state, t.sc.lib, t.sc.id(name))).size;
const attackWith = (t: PlayTable, ...names: string[]) => {
  t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
  const p = t.sc.state.pending!.prompts[0]!;
  t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: names.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } });
};

describe('what an effect did this way (CR 608.2c)', () => {
  it('doubles the counters on each creature that had one put on it, also overloaded', () => {
    const grow = spell('Put a +1/+1 counter on target creature you control, then double the number of +1/+1 counters on each creature that had a +1/+1 counter put on it this way.\nOverload {4}{G}{G}');
    const t = playedWhole({ hands: [[grow], []], battlefield: [[being('Bear A'), being('Bear B')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect([size(t, 'Bear A'), size(t, 'Bear B')]).toEqual([[4, 4], [2, 2]]);
  });
  it('four counters on each artifact that became a creature', () => {
    const rise = spell('Target noncreature artifact you control becomes a 0/0 artifact creature. Put four +1/+1 counters on each artifact that became a creature this way.');
    const t = playedWhole({ hands: [[rise], []], battlefield: [[thing('Test Rock', ''), thing('Test Ring', '')], []] });
    t.cast(0, 'Test Spell', aimAt(['Test Rock']));
    expect(size(t, 'Test Rock')).toEqual([4, 4]);
    expect(counters(t, 'Test Ring')).toEqual({});
  });
  it('goads the creature that got the counter', () => {
    const show = spell('Put a double strike counter on target creature, then goad each creature that had a double strike counter put on it this way.');
    const t = playedWhole({ hands: [[show], []], battlefield: [[], [being('Bear A'), being('Bear B')]] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect(counters(t, 'Bear A')).toEqual({ 'double strike': 1 });
    expect([goaded(t, 'Bear A'), goaded(t, 'Bear B')]).toEqual([1, 0]);
  });
  it('doubles counters of any one kind', () => {
    const t = playedWhole({ battlefield: [[thing('Test Dial', '{T}: Put a time counter on Test Dial.\n{2}: Double the number of time counters on Test Dial.')], []] });
    t.activate(0, 'Test Dial', 0); t.activate(0, 'Test Dial', 1); t.activate(0, 'Test Dial', 1);
    expect(counters(t, 'Test Dial')).toEqual({ time: 4 });
  });
});

describe('rules about attacking and players', () => {
  it('can only attack alone (CR 506.5)', () => {
    const t = playedWhole({ battlefield: [[being('Lone', '3/3', 'Lone can only attack alone.'), being('Bear A')], []] });
    expect(() => attackWith(t, 'Lone', 'Bear A')).toThrow(/only attack alone/);
    attackWith(t, 'Lone');
    expect(t.sc.state.turn.combat?.attackers).toHaveLength(1);
  });
  it("the enchanted player can't gain life, the others can", () => {
    const wound = readCard('Test Wound', 'Enchantment — Aura Curse', '{B}', "Enchant player\nEnchanted player can't gain life.");
    const t = playedWhole({ hands: [[wound, spell('Each player gains 3 life.')], []] });
    t.cast(0, 'Test Wound', aimAt([1]));
    t.cast(0, 'Test Spell');
    expect([t.life(0), t.life(1)]).toEqual([43, 40]);
  });
  it('untaps only a creature that has an ability with {T} in its cost', () => {
    expect(auto('{1}, {T}: Untap target creature that has an activated ability with {T} in its cost.')).toBe(true);
    const t = playedWhole({ battlefield: [[thing('Test Stone', '{T}: Untap target creature that has an activated ability with {T} in its cost.'), being('Bear A'), being('Elder', '1/1', '{T}: You gain 1 life.')], []] });
    t.sc.find('Elder').status.tapped = true;
    t.activate(0, 'Test Stone', 0);
    expect(t.sc.find('Elder').status.tapped).toBe(false);
  });
  it('a choice between creature types, and two sizes that are counted together', () => {
    const realm = thing('Test Realm', 'As Test Realm enters, choose Elf, Goblin, or Giant.\nCreatures you control of the chosen type get +1/+1.');
    const howl = readCard('Test Howl', 'Enchantment — Aura', '{B}', 'Enchant creature\nTest Howl and enchanted creature each get +X/+X, where X is the number of creature cards in all graveyards.');
    const t = playedWhole({ hands: [[realm, howl], []], battlefield: [[being('Gob', '1/1', '', 'Creature — Goblin')], []], graveyards: [[being('Dead')], [being('Gone')]] });
    t.cast(0, 'Test Realm', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.body.options[1]! } : undefined));
    expect(size(t, 'Gob')).toEqual([2, 2]);
    t.cast(0, 'Test Howl', aimAt(['Gob']));
    expect(size(t, 'Gob')).toEqual([4, 4]);
  });
});
