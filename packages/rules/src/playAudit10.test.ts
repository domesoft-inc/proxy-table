// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the tenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { pick, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{0}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{0}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{0}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const counters = (t: PlayTable, name: string): number[] => t.sc.all(name).map((o) => o.counters['+1/+1'] ?? 0);

describe('permanents entering at the same moment do not see each other as already there (CR 614.12, 603.6a)', () => {
  const raise = spell('Test Dawn', 'Return all creature cards from your graveyard to the battlefield.');
  const back = (graves: CardSpec[], own: CardSpec[] = [], choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[raise], []], graveyards: [graves, []], battlefield: [own, []] });
    t.cast(0, 'Test Dawn', choose);
    return t;
  };
  const herd = (words: string): CardSpec => being('Test Herder', 'Human', '1/1', 'Test Herder enters with a +1/+1 counter on it for each ' + words + ' you control.');
  it('"enters with a counter for each other creature you control" counts those that were there, wherever it stands among them', () => {
    for (const words of ['other creature', 'creature']) {
      for (const graves of [[herd(words), ox('Ox A'), ox('Ox B')], [ox('Ox A'), herd(words), ox('Ox B')], [ox('Ox A'), ox('Ox B'), herd(words)]]) {
        expect(counters(back(graves, [ox('Old Ox')]), 'Test Herder')).toStrictEqual([1]);
        expect(counters(back(graves), 'Test Herder')).toStrictEqual([0]);
      }
    }
  });
  it('so does one that enters as a copy of such a creature', () => {
    const mimic = being('Test Mimic', 'Shapeshifter', '0/0', 'You may have Test Mimic enter as a copy of any creature on the battlefield.');
    const t = back([ox('Ox A'), mimic, ox('Ox B')], [herd('other creature')], (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Herder')(p, x) : undefined));
    expect(counters(t, 'Test Herder')).toStrictEqual([0, 1]);
  });
  it('what one says of how others enter is not said of those entering with it; of a later one it is', () => {
    const drill = being('Test Sergeant', 'Soldier', '1/1', 'Each other creature you control enters with an additional +1/+1 counter on it.');
    const t = playTable({ libraries: lands(2), hands: [[raise, ox('Late Ox')], []], graveyards: [[drill, ox('Ox A')], []] });
    t.cast(0, 'Test Dawn');
    expect(counters(t, 'Ox A')).toStrictEqual([0]);
    const later = playTable({ libraries: lands(2), hands: [[being('Late Ox', 'Ox', '2/2')], []], battlefield: [[drill], []] });
    later.cast(0, 'Late Ox');
    expect(counters(later, 'Late Ox')).toStrictEqual([1]);
    const gate = being('Test Porter', 'Human', '1/1', 'Creatures you control enter tapped.');
    expect(back([gate, ox('Ox A')]).sc.find('Ox A').status.tapped).toBe(false);
    expect(back([ox('Ox A')], [gate]).sc.find('Ox A').status.tapped).toBe(true);
  });
  it('"enters tapped unless you control two or more other lands" does not count the lands entering with it', () => {
    const heath = thing('Test Heath', 'Land', 'Test Heath enters tapped unless you control two or more other lands.\n{T}: Add {G}.');
    const replant = spell('Test Spring', 'Return all land cards from your graveyard to the battlefield.');
    const tapped = (own: CardSpec[]): boolean => {
      const t = playTable({ libraries: lands(2), hands: [[replant], []], graveyards: [[basic('Island'), basic('Swamp'), heath], []], battlefield: [own, []] });
      t.cast(0, 'Test Spring');
      return t.sc.find('Test Heath').status.tapped;
    };
    expect([tapped([]), tapped([basic('Forest'), basic('Forest')])]).toStrictEqual([true, false]);
  });
  it('tokens made by one instruction, whatever their place among them', () => {
    const many = spell('Test Echoes', "For each creature you control, create a token that's a copy of that creature.");
    const t = playTable({ libraries: lands(2), hands: [[many], []], battlefield: [[ox('Ox A'), ox('Ox B'), herd('other creature')], []] });
    t.cast(0, 'Test Echoes');
    expect(counters(t, 'Test Herder')).toStrictEqual([0, 3]);
  });
});
