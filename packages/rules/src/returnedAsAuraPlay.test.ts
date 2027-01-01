// A card that comes back transformed with an Aura on that face goes on what that face enchants, a player or a permanent, and one
// whose other face is no Aura needs nothing to enchant (CR 303.4f-i, 702.5d, 712.14a).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const slay = readCard('Test Slay', 'Instant', '{0}', 'Destroy target creature.');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}', 'Vigilance', '5/5');
const curse = written('Test Curse', 'Enchantment — Aura Curse', '', "Enchant player\nAt the beginning of enchanted player's upkeep, that player loses 1 life and you gain 1 life.");
const grasp = written('Test Grasp', 'Enchantment — Aura', '', 'Enchant creature an opponent controls\nEnchanted creature gets -1/-1.');
const beast = written('Test Beast', 'Creature — Beast', '', 'Trample', { pt: '3/3' });
const kill = (t: PlayTable, victim: string, then: (string | number)[]): void => {
  let asked = 0;
  t.cast(0, 'Test Slay', (p, u) => (p.body.k === 'targets' ? aimAt(asked++ === 0 ? [victim] : then)(p, u) : undefined));
};
const table = (mine: CardSpec[], hand: CardSpec[] = []): PlayTable => playedWhole({ players: 3, hands: [[slay, ...hand], [], []], battlefield: [mine, [readCard('Test Elk', 'Creature — Elk', '{1}', 'Vigilance', '5/5')], []] });
const where = (t: PlayTable, name: string) => t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.card !== null && t.sc.lib.defs[t.sc.state.cards[o.card]!.def]!.name === name).map((o) => [o.face, o.controller, o.attachedTo]);

describe('returned to the battlefield transformed, attached to ...', () => {
  it('an Aura that enchanted a creature comes back as one on the player aimed at', () => {
    const grace = written('Test Grace', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+0.\nWhen enchanted creature dies, return this card to the battlefield transformed under your control attached to target opponent.', { back: curse });
    const t = table([ox], [grace]);
    t.cast(0, 'Test Grace', aimAt(['Test Ox']));
    kill(t, 'Test Ox', [2]);
    expect(where(t, 'Test Grace')).toEqual([['back', 0, { player: 2 }]]);
  });
  it('a creature comes back as an Aura on a player', () => {
    const witch = written('Test Witch', 'Creature — Human', '{B}', 'When this creature dies, return it to the battlefield transformed under your control attached to target opponent.', { pt: '1/1', back: curse });
    const t = table([witch]);
    kill(t, 'Test Witch', [1]);
    expect(where(t, 'Test Witch')).toEqual([['back', 0, { player: 1 }]]);
  });
  it('a creature comes back as an Aura on a creature', () => {
    const thug = written('Test Thug', 'Creature — Human', '{B}', 'When this creature dies, return it to the battlefield transformed under your control attached to target creature an opponent controls.', { pt: '1/1', back: grasp });
    const t = table([thug]);
    kill(t, 'Test Thug', ['Test Elk']);
    expect(where(t, 'Test Thug')).toEqual([['back', 0, { obj: t.sc.id('Test Elk') }]]);
  });
  it('an Aura whose other face is a creature comes back with nothing to enchant and nobody asked', () => {
    const shell = written('Test Shell', 'Enchantment — Aura', '{G}', 'Enchant creature\nWhen enchanted creature dies, return this card to the battlefield transformed.', { back: beast });
    const t = table([ox], [shell]);
    t.cast(0, 'Test Shell', aimAt(['Test Ox']));
    kill(t, 'Test Ox', []);
    expect(where(t, 'Test Shell')).toEqual([['back', 0, null]]);
  });
});
