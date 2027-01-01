// Cipher (CR 702.99) from card text to the table.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { CIPHER_TITLE } from './promptTitles.js';
import { fight, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const code = readCard('Test Code', 'Sorcery', '{0}', 'Draw a card.\nCipher (Then you may exile this spell card encoded on a creature you control. Whenever that creature deals combat damage to a player, its controller may cast a copy of the encoded card without paying its mana cost.)');
const spy = creature('Test Spy', '{U}', 1, 1);
const marks = (t: PlayTable, name: string) => (viewFor(t.sc.state, t.sc.lib, 1).battlefield.concat(viewFor(t.sc.state, t.sc.lib, 1).exile).find((o) => o.id === t.sc.id(name))?.rules?.marks ?? []);
const onSpy: Chooser = (p, t) => (p.title === CIPHER_TITLE ? { k: 'chooseObjects', objs: [t.sc.id('Test Spy')] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
/** Seat 0 attacks seat 1 with the spy, unblocked; what is asked is answered by onSpy. */
const attack = (t: PlayTable): void => { fight(t, [['Test Spy', 1]], [], onSpy); };

describe('cipher (CR 702.99)', () => {
  it('exiles the card encoded on a creature, whose damage gives a copy each time', () => {
    const t = playTable({ hands: [[code]], battlefield: [[spy]], libraries: [woods, woods] });
    t.cast(0, 'Test Code', onSpy);
    expect([t.sc.find('Test Code').zone, t.hand(0).length]).toStrictEqual(['exile', 1]);
    expect([marks(t, 'Test Spy'), marks(t, 'Test Code')]).toStrictEqual([['has Test Code encoded'], ['encoded on Test Spy']]);
    attack(t);
    // The copy draws a card and is no card: it is not encoded itself (CR 702.99a), and the card stays where it is.
    expect([t.hand(0).length, t.sc.find('Test Code').zone, t.sc.find('Test Spy').encoded?.length]).toStrictEqual([2, 'exile', 1]);
  });
  it('goes to the graveyard when nothing is chosen, or there is no creature', () => {
    const t = playTable({ hands: [[code]], battlefield: [[spy]], libraries: [woods, woods] });
    t.cast(0, 'Test Code');
    expect([t.sc.find('Test Code').zone, t.asked.some((p) => p.title === CIPHER_TITLE)]).toStrictEqual(['graveyard', true]);
    const none = playTable({ hands: [[code]], battlefield: [[], [spy]], libraries: [woods, woods] });
    none.cast(0, 'Test Code');
    expect([none.sc.find('Test Code').zone, none.asked.some((p) => p.title === CIPHER_TITLE)]).toStrictEqual(['graveyard', false]);
  });
  it('the players can say by hand where a card is encoded, and that it is no more', () => {
    const t = playTable({ hands: [[code]], battlefield: [[spy, creature('Test Ox', '{G}', 2, 2)]], libraries: [woods, woods] });
    t.cast(0, 'Test Code', onSpy);
    const set = (on: string | null): void => { t.d.act(1, { t: 'fix', op: { op: 'encode', obj: t.sc.id('Test Code'), on: on === null ? null : t.sc.id(on) } }); };
    set('Test Ox');
    expect([marks(t, 'Test Spy'), marks(t, 'Test Ox')]).toStrictEqual([[], ['has Test Code encoded']]);
    set(null);
    expect(marks(t, 'Test Code')).toStrictEqual([]);
    set('Test Spy');
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Code'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    attack(t);
    expect(t.hand(0)).toHaveLength(1);
  });
  it('the computer player encodes it on the creature that gets through', () => {
    const t = playTable({ hands: [[code]], battlefield: [[creature('Test Wall', '{G}', 0, 4), spy, creature('Test Bird', '{U}', 1, 1)]], libraries: [woods, woods] });
    t.cast(0, 'Test Code', (p) => {
      if (p.title !== CIPHER_TITLE) return undefined;
      const move = decide(viewFor(t.sc.state, t.sc.lib, 0), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect(marks(t, 'Test Wall')).toStrictEqual([]);
    expect(t.sc.find('Test Code').zone).toBe('exile');
  });
});
