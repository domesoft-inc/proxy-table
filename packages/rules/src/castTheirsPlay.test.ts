// A card of another player's graveyard cast with mana of any type, as an effect resolves or for the turn, and exiled instead
// of going back there (CR 608.2g, 609.4b, 611.2a, 614.1a); the same words after "when you do".
import { describe, expect, it } from 'vitest';
import { aimAt, both, fight, playedWhole, readings, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const bolt = written('Test Bolt', 'Instant', '{R}', 'You gain 3 life.');
const elk = creature('Test Elk', '{G}', 2, 2);
const wood = Array.from({ length: 4 }, (_x, i) => basic('Forest', 'W' + i));
const where = (t: PlayTable, name: string): [string, number] => [t.sc.find(name).zone, t.sc.find(name).controller];

describe('a card in another graveyard, for mana of any type', () => {
  it.each([
    'When ~ enters, draw a card. If a spell cast this way would be put into a graveyard, exile it instead.',
    "When ~ enters, you may cast target instant card from a graveyard without paying its mana cost, and mana of any type can be spent to cast that spell.",
  ])('not read: %s', (text) => expect(readings(written('Test Host', 'Enchantment', '{0}', text))).not.toEqual(['understood']));

  it('cast as the damage trigger resolves, and it is yours', () => {
    const thief = written('Test Thief', 'Creature \u{2014} Skeleton', '{B}', "Whenever ~ deals combat damage to a player, you may cast target nonland permanent card from that player's graveyard, and mana of any type can be spent to cast that spell.", { pt: '1/1' });
    const run = (yes: boolean): PlayTable => {
      const t = playedWhole({ pools: ['', ''], battlefield: [[thief, basic('Swamp', 'S1')], []], graveyards: [[], [elk, bolt]], libraries: [wood, wood] });
      fight(t, [['Test Thief', 1]], [], both(aimAt(['Test Elk']), say(yes)));
      t.settle(say(yes));
      return t;
    };
    expect([where(run(true), 'Test Elk'), where(run(false), 'Test Elk')]).toEqual([['battlefield', 0], ['graveyard', 1]]);
  });
  it('exiled first, cast later this turn, and exiled again', () => {
    const raider = written('Test Raider', 'Creature \u{2014} Pirate', '{B}', "When ~ enters, exile target instant or sorcery card from an opponent's graveyard. You may cast it this turn, and mana of any type can be spent to cast that spell. If that spell would be put into a graveyard, exile it instead.", { pt: '2/1' });
    const t = playedWhole({ pools: ['BU', ''], hands: [[raider], []], graveyards: [[], [bolt, elk]], libraries: [wood, wood] });
    t.cast(0, 'Test Raider', aimAt(['Test Bolt']));
    expect(t.sc.find('Test Bolt').zone).toBe('exile');
    const before = t.life(0);
    t.cast(0, 'Test Bolt');
    expect([t.life(0) - before, t.sc.find('Test Bolt').zone]).toEqual([3, 'exile']);
  });
  it('"when you do, you may cast ... with mana value X": the X paid, and exiled afterwards', () => {
    const fae = written('Test Fae', 'Creature \u{2014} Faerie', '{U}', 'When ~ enters, you may pay {X}. When you do, you may cast target instant or sorcery card with mana value X from a graveyard without paying its mana cost. If that spell would be put into a graveyard, exile it instead.', { pt: '1/1' });
    const t = playedWhole({ pools: ['UUU', ''], hands: [[fae], []], graveyards: [[written('Test Tome', 'Sorcery', '{1}{R}', 'You gain 5 life.')], [bolt]], libraries: [wood, wood] });
    const before = t.life(0);
    t.cast(0, 'Test Fae', (p) => (p.body.k === 'x' ? { k: 'x', x: 1 } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map((l) => { expect(l.map((x) => ('obj' in x ? t.names([x.obj])[0] : ''))).toEqual(['Test Bolt']); return l.slice(0, 1); }) } : undefined));
    expect([t.life(0) - before, t.sc.find('Test Bolt').zone, t.sc.find('Test Tome').zone]).toEqual([3, 'exile', 'graveyard']);
  });
});
