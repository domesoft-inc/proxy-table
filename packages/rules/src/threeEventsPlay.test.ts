// "Whenever another creature dies, or ..., or ...", "whenever ~ attacks, blocks, or becomes the target of a spell": each of
// the three events triggers it (CR 603.2).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const GRAVE = 'Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard, this creature deals 1 damage to each opponent.';
const FIGHT = 'Whenever this creature attacks, blocks, or becomes the target of a spell, it deals damage equal to its power to each opponent.';
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;

describe('read, and near misses left by hand', () => {
  it('one ability for each event', () => {
    expect(words(GRAVE)).toStrictEqual([
      'Whenever another creature dies, ~ deals 1 damage to each opponent.',
      'Whenever a creature card is put into a graveyard from anywhere other than the battlefield, ~ deals 1 damage to each opponent.',
      'Whenever a creature card leaves your graveyard, ~ deals 1 damage to each opponent.']);
    expect(words(FIGHT)).toHaveLength(3);
    expect(words(FIGHT)).not.toContain('by hand');
  });
  it.each([
    'Whenever this creature attacks, blocks, or sings, draw a card.',
    'Whenever another creature dies, or a creature card sings, or a creature card leaves your graveyard, draw a card.',
    'Whenever this creature attacks, blocks, or dies, draw a card. This ability triggers only once each turn.',
  ])('%s', (text) => expect(words(text)).toStrictEqual(['by hand']));
});

describe('at the table', () => {
  const beast = (name: string) => readCard(name, 'Creature — Bear', '{1}', '', '2/2');
  const card = (name: string, text: string) => readCard(name, 'Sorcery', '{1}', text);
  it('once for a death, a mill, a card that leaves; never for its own death', () => {
    const t = playTable({ hands: [[card('Test Kill', 'Destroy target creature.'), card('Test Mill', 'Target player mills two cards.'), card('Test Raise', 'Return target creature card from your graveyard to your hand.'), card('Test End', 'Destroy target creature.')], []],
      battlefield: [[readCard('Test Knight', 'Creature — Knight', '{1}', GRAVE, '5/5')], [beast('Test Bear')]], graveyards: [[beast('Test Old')], []], libraries: [[], [beast('Test Deep'), card('Test Idea', 'Draw a card.')]] });
    const lost = (): number => 40 - t.life(1);
    const full = t.life(1);
    expect(full).toBe(40);
    t.cast(0, 'Test Kill', aimAt(['Test Bear']));
    expect(lost()).toBe(1);
    t.cast(0, 'Test Mill', aimAt([1]));
    expect(lost()).toBe(2);
    t.cast(0, 'Test Raise', aimAt(['Test Old']));
    expect(lost()).toBe(3);
    t.cast(0, 'Test End', aimAt(['Test Knight']));
    expect([lost(), byHand(t)]).toEqual([3, 0]);
  });
  it('attacks, and is targeted by a spell', () => {
    const t = playTable({ hands: [[card('Test Grow', 'Target creature gets +1/+1 until end of turn.')], []], battlefield: [[readCard('Test Imp', 'Creature — Imp', '{1}', FIGHT, '1/1')], []] });
    const full = t.life(1);
    t.cast(0, 'Test Grow', aimAt(['Test Imp']));
    expect(full - t.life(1)).toBe(1);
    fight(t, [['Test Imp', 1]]);
    expect([full - t.life(1), byHand(t)]).toEqual([5, 0]);
  });
});
