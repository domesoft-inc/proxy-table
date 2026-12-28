// Abilities of a card in hand paid for by discarding it (CR 113.6, 702.29e, 207.2c): typecycling
// searches the library, and an ability word's "discard this card" cost works from hand.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { pick, playTable, written } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const flats = () => written('Test Flats', 'Land', '', '{T}: Add {C}.\nBasic landcycling {1} ({1}, Discard this card: Search your library for a basic land card, reveal it, put it into your hand, then shuffle.)');
const beast = () => written('Test Beast', 'Creature — Beast', '{4}{G}{G}', 'Trample\nChannel — {2}{G}, Discard this card: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.', { pt: '6/5' });
const lib = (): CardSpec[] => [written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' }), basic('Forest', 'My Forest'), written('Test Tower', 'Land', '', '{T}: Add {C}.')];
const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));

describe('basic landcycling', () => {
  it('reads whole', () => {
    for (const a of flats().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('discards the card and fetches a basic land to hand', () => {
    const t = playTable({ hands: [[flats()], []], libraries: [lib(), []] });
    const offered: string[] = [];
    const events = t.activate(0, 'Test Flats', 2, (p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from)); return pick('My Forest')(p, tt); });
    expect(t.sc.find('Test Flats').zone).toBe('graveyard');
    expect(offered).toStrictEqual(['My Forest']);
    expect(t.sc.find('My Forest').zone).toBe('hand');
    expect(shuffles(events)).toStrictEqual([0]);
  });

  it('cannot be activated from the battlefield', () => {
    const t = playTable({ battlefield: [[flats()], []], libraries: [lib(), []] });
    expect(() => t.activate(0, 'Test Flats', 2)).toThrow(/refused/);
  });
});

describe('"Channel — ..., discard this card"', () => {
  it('reads whole', () => {
    for (const a of beast().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('from hand, a basic land enters tapped', () => {
    const t = playTable({ hands: [[beast()], []], libraries: [lib(), []] });
    t.activate(0, 'Test Beast', 1, pick('My Forest'));
    expect(t.sc.find('Test Beast').zone).toBe('graveyard');
    const land = t.sc.find('My Forest');
    expect([land.zone, land.status.tapped]).toStrictEqual(['battlefield', true]);
  });

  it('a library with no basic land: the card is still spent and the library shuffled', () => {
    const t = playTable({ hands: [[beast()], []], libraries: [[written('Test Tower', 'Land', '', '{T}: Add {C}.')], []] });
    const events = t.activate(0, 'Test Beast', 1);
    expect(t.sc.find('Test Beast').zone).toBe('graveyard');
    expect(shuffles(events)).toStrictEqual([0]);
  });
});

describe('typecycling written with a dash', () => {
  it.each(['Forestcycling—{2}', 'Basic landcycling—{1}', 'Wizardcycling—{3}'])('%s reads whole', (text) => {
    for (const a of written('Test Cycler', 'Creature — Beast', '{4}{G}', text, { pt: '4/4' }).extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });
});

describe('mana from a card discarded out of the hand', () => {
  it('is left to the players: no way to activate it is offered', () => {
    const [a] = written('Test Spirit', 'Creature — Spirit', '{2}{G}', 'Discard this card: Add {G}.', { pt: '2/2' }).extra;
    expect(a!.conf).not.toBe('understood');
  });
});
