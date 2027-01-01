// "Return all creatures to their owners' hands except for Merfolk and Serpents", "destroy all other permanents except for
// lands and tokens" (CR 608.2c): those named are left out of the group.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const body = (name: string, kind: string, text = '') => readCard(name, 'Creature — ' + kind, '{1}', text, '2/2');
const left = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;

describe('read, and near misses left by hand', () => {
  it.each([
    ["When this creature enters, return all creatures to their owners' hands except for Merfolk, Krakens, and Serpents.", "When ~ enters, return each non-Merfolk non-Kraken non-Serpent creature to its owner's hand."],
    ['When this creature enters, destroy all other permanents except for lands and tokens.', 'When ~ enters, destroy each other permanent except for lands and tokens.'],
    ['When this creature enters, it deals 2 damage to each creature except for creatures you control with flying.', 'When ~ enters, it deals 2 damage to each creature except for creatures you control with flying.'],
    ['When this creature enters, destroy all creatures except for Bears you control.', 'When ~ enters, destroy each creature except for Bears you control.'],
    ['When this creature enters, destroy all creatures except for commanders.', 'When ~ enters, destroy each creature except for commanders.'],
    ['When this creature enters, destroy all creatures except for this creature.', 'When ~ enters, destroy each other creature.'],
    ['When this creature enters, destroy target creature except for lands.', 'by hand'],
    ['When this creature enters, destroy all lands except for three.', 'by hand'],
    ['When this creature enters, destroy all nonland permanents except for artifacts.', 'by hand'],
    ['When this creature enters, exile all permanents except for Bear cards.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it('returns all but those kinds', () => {
    const t = playTable({ hands: [[body('Test Storm', 'Giant', "When this creature enters, return all permanents to their owners' hands except for Giants, Wizards, and lands.")], []],
      battlefield: [[body('Test Mage', 'Wizard'), basic('Forest')], [body('Test Bear', 'Bear'), readCard('Test Rock', 'Artifact', '{1}', '')]] });
    t.cast(0, 'Test Storm');
    expect([left(t), byHand(t)]).toEqual([['Forest', 'Test Mage', 'Test Storm'], 0]);
  });
  it('spares lands and tokens', () => {
    const token = body('Test Pup', 'Dog');
    token.card.isToken = true;
    const t = playTable({ hands: [[body('Test Doom', 'Demon', 'When this creature enters, destroy all other permanents except for lands and tokens.')], []], battlefield: [[token, basic('Forest')], [body('Test Bear', 'Bear')]] });
    t.cast(0, 'Test Doom');
    expect([left(t), byHand(t)]).toEqual([['Forest', 'Test Doom', 'Test Pup'], 0]);
  });
  it('deals no damage to your fliers, but to those of others', () => {
    const wing = (n: string) => body(n, 'Bird', 'Flying');
    const t = playTable({ hands: [[readCard('Test Sweep', 'Instant', '{R}', 'Test Sweep deals 2 damage to each creature except for creatures you control with flying.')], []], battlefield: [[wing('Test Wing'), body('Test Bear', 'Bear')], [wing('Test Gull')]] });
    t.cast(0, 'Test Sweep');
    expect([left(t), byHand(t)]).toEqual([['Test Wing'], 0]);
  });
});
