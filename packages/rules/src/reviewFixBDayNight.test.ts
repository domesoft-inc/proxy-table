// "Can't transform" holds when day becomes night too (CR 101.2, 702.145), and an instruction that only changes the day is not said to have changed nothing.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard, written } from './testing/play.js';

const howler = written('Test Howler', 'Creature — Werewolf', '', 'Nightbound', { pt: '4/4' });
const hiker = written('Test Hiker', 'Creature — Human Werewolf', '{1}{G}', 'Daybound', { pt: '2/2', back: howler });
const wall = readCard('Test Warden', 'Enchantment', '{1}', "Creatures you control can't transform.");
const dusk = readCard('Test Dusk', 'Sorcery', '{0}', 'It becomes night.');
const crown = readCard('Test Crown', 'Sorcery', '{0}', 'You become the monarch.');
const kinds = (events: { e: { k: string } }[]): string[] => events.map((e) => e.e.k);

describe('day becomes night', () => {
  it.each([[true, 'Test Hiker'], [false, 'Test Howler']])('with a rule that they cannot transform: %s', (held, name) => {
    const t = playTable({ hands: [[dusk], []], battlefield: [held ? [hiker, wall] : [hiker], []] });
    const id = t.sc.id('Test Hiker');
    t.cast(0, 'Test Dusk');
    expect([t.sc.state.dayNight, chars(t.sc.state, t.sc.lib, id).name]).toStrictEqual(['night', name]);
  });
  it('turns over as soon as nothing forbids it', () => {
    const t = playTable({ hands: [[dusk], []], battlefield: [[hiker, wall], []] });
    const id = t.sc.id('Test Hiker');
    t.cast(0, 'Test Dusk');
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Warden'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect(chars(t.sc.state, t.sc.lib, id).name).toBe('Test Howler');
  });
});

describe('the log says "changes nothing" only when nothing changed', () => {
  it('night falls, a player becomes the monarch; a second time nothing does', () => {
    const t = playTable({ hands: [[dusk, crown, { ...dusk, card: { ...dusk.card, name: 'Test Dusk Again' } }], []] });
    expect(kinds(t.cast(0, 'Test Dusk'))).not.toContain('noEffect');
    expect(kinds(t.cast(0, 'Test Crown'))).not.toContain('noEffect');
    expect(kinds(t.cast(0, 'Test Dusk Again'))).toContain('noEffect');
  });
});
