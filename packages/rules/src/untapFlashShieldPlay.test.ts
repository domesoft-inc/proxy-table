// "doesn't untap if it has a counter on it", flash for any player, a shield for you and what you control, and
// "it triggers an additional time": read and played with invented cards (CR 502.3, 601.3b, 603.2d, 615.1).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';

const read = (text: string, isSpell = false) => compileText(text, isSpell ? { isSpell: true } : undefined);
const auto = (text: string, isSpell = false): boolean => read(text, isSpell).every((a) => a.conf === 'understood' && isAutomatic(a));
const said = (text: string, isSpell = false): string => read(text, isSpell).map((a) => explainAbility(a)).join(' ');
const at = (t: PlayTable, name: string): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);

describe('reading', () => {
  it.each([
    "~ doesn't untap during your untap step if it has a depletion counter on it.",
    'Any player may cast Sliver spells as though they had flash.',
    'If a triggered ability of another Elemental you control triggers, it triggers an additional time.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    "~ doesn't untap during your untap step if it has a mind of its own.",
    'Any player may cast Sliver spells.',
    'If a triggered ability of another Elemental you control triggers, it sings an additional time.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
  it('says who may', () => {
    expect(said('Any player may cast Sliver spells as though they had flash.')).toBe('Any player may cast Sliver spells as though they had flash.');
    expect(said('You may cast Sliver spells as though they had flash.')).toBe('You may cast Sliver spells as though they had flash.');
  });
  it('a shield whose sentence is spoken of again is left whole', () => {
    expect(auto('Prevent all damage that would be dealt to you and creatures you control this turn.', true)).toBe(true);
    expect(auto('Prevent all damage that would be dealt to you and creatures you control this turn. If damage is prevented this way, dance.', true)).toBe(false);
  });
});

describe('play', () => {
  it('any player casts at any time', () => {
    const sliver = readCard('Test Sliver', 'Creature — Sliver', '{1}', '', '1/1');
    const quick = readCard('Test Quick', 'Enchantment', '{G}', 'Any player may cast Sliver spells as though they had flash.');
    const t = playTable({ battlefield: [[quick], []], hands: [[], [sliver]] });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Sliver');
    expect(t.sc.find('Test Sliver').zone).toBe('battlefield');
    const u = playTable({ hands: [[], [sliver]] });
    u.d.act(0, { t: 'pass' });
    expect(() => u.cast(1, 'Test Sliver')).toThrow();
  });
  it('shields both the player and the creatures', () => {
    const calf = readCard('Test Calf', 'Creature — Ox', '{1}', '', '1/1');
    const passage = readCard('Test Passage', 'Instant', '{W}', 'Prevent all damage that would be dealt to you and creatures you control this turn.');
    const rain = readCard('Test Rain', 'Sorcery', '{R}', 'Test Rain deals 3 damage to each creature and each player.');
    const t = playTable({ hands: [[passage, rain], []], battlefield: [[calf], [readCard('Test Cow', 'Creature — Ox', '{1}', '', '1/1')]] });
    t.cast(0, 'Test Passage');
    t.cast(0, 'Test Rain');
    expect([t.life(0), t.life(1), t.sc.find('Test Calf').zone, t.sc.find('Test Cow').zone]).toEqual([40, 37, 'battlefield', 'graveyard']);
  });
  it('another Elemental triggers once more, itself does not', () => {
    const twin = readCard('Test Twin', 'Creature — Elemental', '{R}', 'When this creature enters, you gain 1 life.\nIf a triggered ability of another Elemental you control triggers, it triggers an additional time.', '1/1');
    const spark = readCard('Test Spark', 'Creature — Elemental', '{R}', 'When this creature enters, you gain 10 life.', '1/1');
    const t = playTable({ hands: [[twin, spark], []] });
    t.cast(0, 'Test Twin');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Spark', at(t, 'Test Twin'));
    expect(t.life(0)).toBe(61);
  });
});
