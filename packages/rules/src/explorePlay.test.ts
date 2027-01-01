// Explore (CR 701.44), "it connives" (CR 701.50) and the abilities that watch for them, with invented cards.
import { describe, expect, it } from 'vitest';
import { countersOf, pick, both, playTable, readCard, readings, written, type Chooser } from './testing/play.js';
import { basic } from './testing/scenario.js';

const beast = (name: string, text = '', type = 'Creature — Beast') => readCard(name, type, '{1}', text, '2/2');
const say = (yes: boolean): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);
const read = (text: string) => readings(written('Test Reader', 'Creature — Test', '{1}', text, { pt: '1/1' }));

describe('explore (CR 701.44)', () => {
  const guide = beast('Test Guide', 'Whenever another creature you control enters, it explores.');
  const table = (top: Parameters<typeof beast>[0]) => playTable({ battlefield: [[guide], []], hands: [[beast('Test Scout')], []], libraries: [[top === 'land' ? basic('Forest', 'Top Card') : beast('Top Card'), basic('Forest', 'Under Card')], []] });
  it('a land goes to the hand, with no counter', () => {
    const t = table('land');
    t.cast(0, 'Test Scout');
    expect([t.names(t.hand(0)), countersOf(t, 'Test Scout', '+1/+1')]).toStrictEqual([['Top Card'], 0]);
  });
  it('anything else gives a counter, and goes to the graveyard or stays on top', () => {
    for (const away of [true, false]) {
      const t = table('beast');
      t.cast(0, 'Test Scout', say(away));
      expect([t.sc.find('Top Card').zone, countersOf(t, 'Test Scout', '+1/+1'), countersOf(t, 'Test Guide', '+1/+1')]).toStrictEqual([away ? 'graveyard' : 'library', 1, 0]);
    }
  });
  it('with no card in the library it still gets the counter', () => {
    const t = playTable({ battlefield: [[guide], []], hands: [[beast('Test Scout')], []] });
    t.cast(0, 'Test Scout');
    expect(countersOf(t, 'Test Scout', '+1/+1')).toBe(1);
  });
  it('is what "whenever a creature you control explores" watches for, once', () => {
    const watcher = beast('Test Watcher', 'Whenever a creature you control explores, put a +1/+1 counter on that creature and a study counter on this creature.');
    const t = playTable({ battlefield: [[watcher], []], hands: [[beast('Test Lone', 'When this creature enters, it explores.')], []] });
    t.cast(0, 'Test Lone');
    expect([countersOf(t, 'Test Lone', '+1/+1'), countersOf(t, 'Test Watcher', 'study')]).toStrictEqual([2, 1]);
  });
});

describe('"it connives" (CR 701.50)', () => {
  const boss = beast('Test Boss', 'Whenever another Rogue you control enters, you may have it connive. Do this only once each turn.');
  const watcher = beast('Test Watcher', 'Whenever a creature you control connives, you gain 1 life.');
  const rogue = (name: string) => beast(name, '', 'Creature — Rogue');
  it('the creature that entered gets the counter, once each turn, and the watcher sees it', () => {
    const t = playTable({ battlefield: [[boss, watcher], []], hands: [[rogue('First Rogue'), rogue('Second Rogue')], []], libraries: [[beast('Top Card'), beast('Next Card')], []] });
    t.cast(0, 'First Rogue', both(say(true), pick('Top Card')));
    expect([countersOf(t, 'First Rogue', '+1/+1'), t.sc.find('Top Card').zone, t.life(0)]).toStrictEqual([1, 'graveyard', 41]);
    t.cast(0, 'Second Rogue', both(say(true), pick('Next Card')));
    expect([countersOf(t, 'Second Rogue', '+1/+1'), t.life(0)]).toStrictEqual([0, 41]);
  });
  it('is read only of a creature that is surely yours', () => {
    expect(read('Whenever another creature you control enters, it connives.')).toStrictEqual(['understood']);
    expect(read('Whenever another creature enters, it connives.')).not.toStrictEqual(['understood']);
    expect(read('When this creature enters, draw a card. It connives.')).toStrictEqual(['understood']);
  });
});
