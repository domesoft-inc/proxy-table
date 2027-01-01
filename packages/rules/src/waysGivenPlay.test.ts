// Casting from the graveyard by a card's own warp or bestow, and ways to cast that another card gives (blitz, emerge, prowl,
// foretell), from card text to the table.
import { describe, expect, it } from 'vitest';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';
import { chars } from './characteristics.js';
import { playableActions } from './casting.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: [woods, woods], ...opts });
const rule = (text: string): CardSpec => readCard('Test Ledger', 'Enchantment', '{1}', text);
const cub = (name: string, type = 'Creature — Bear'): CardSpec => readCard(name, type, '{G}', '', '2/2');
const murder = readCard('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
const pool = (t: PlayTable): number => t.sc.state.players[0]?.pool.length ?? 0;
/** Chooses the way to cast whose words these are. */
const way = (words: RegExp): Chooser => (p) => { if (p.body.k !== 'modes') return undefined; const i = p.body.texts.findIndex((x) => words.test(x)); return i < 0 ? undefined : { k: 'modes', modes: [i] }; };
const could = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === t.sc.id(name) && (h.action.t === 'cast' || h.action.t === 'playLand'));

describe('Casting from the graveyard using its own ability (CR 118.9a)', () => {
  it('bestow: as an Aura and for the bestow cost only', () => {
    const phoenix = readCard('Test Phoenix', 'Enchantment Creature — Phoenix', '{2}{R}', 'Bestow {R}\nEnchanted creature gets +2/+2.\nYou may cast ~ from your graveyard using its bestow ability.', '2/2');
    const t = table({ battlefield: [[cub('Test Bear')], []], graveyards: [[phoenix], []] });
    const before = pool(t);
    t.cast(0, 'Test Phoenix', aimAt(['Test Bear']));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear'));
    expect([before - pool(t), t.sc.find('Test Phoenix').attachedTo, d.power]).toStrictEqual([1, { obj: t.sc.id('Test Bear') }, 4]);
    // With nothing to enchant it cannot be cast at all: not for its mana cost either.
    expect(could(table({ graveyards: [[phoenix], []] }), 'Test Phoenix')).toBe(false);
  });
  it('warp: for the warp cost, and it is exiled at the end step', () => {
    const culler = readCard('Test Culler', 'Creature — Drix', '{4}{B}', 'Haste\nYou may cast ~ from your graveyard using its warp ability.\nWarp {B}', '2/2');
    const t = table({ graveyards: [[culler], []] });
    const before = pool(t);
    t.cast(0, 'Test Culler');
    expect([before - pool(t), t.sc.find('Test Culler').zone, t.sc.state.delayed.length]).toStrictEqual([1, 'battlefield', 1]);
  });
});

describe('Ways to cast that a rule gives (CR 611.3a, 118.9)', () => {
  it('blitz, for the mana cost of the spell, less what a rule takes off', () => {
    const henchman = rule('Each creature spell you cast with mana value 4 or greater has blitz. The blitz cost is equal to its mana cost.\nBlitz costs you pay cost {1} less.');
    const ogre = readCard('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
    const t = table({ hands: [[ogre, readCard('Test Pup', 'Creature — Ogre', '{R}', '', '1/1'), murder], []], battlefield: [[henchman], []] });
    const before = pool(t);
    t.cast(0, 'Test Ogre', way(/blitz/));
    expect([before - pool(t), chars(t.sc.state, t.sc.lib, t.sc.id('Test Ogre')).keywords.includes('haste')]).toStrictEqual([3, true]);
    t.cast(0, 'Test Murder', aimAt(['Test Ogre']));
    expect(t.hand(0).length).toBe(2);   // The card blitz draws as it dies, and the one too small to have it.
    const asked = t.asked.length;
    t.cast(0, 'Test Pup');
    expect(t.asked.slice(asked).some((p) => p.body.k === 'modes')).toBe(false);
  });
  it('emerge, for the mana cost less that of what is sacrificed', () => {
    const t = table({ hands: [[readCard('Test Horror', 'Creature — Eldrazi', '{5}{U}', '', '5/5')], []], battlefield: [[rule('Each creature spell you cast has emerge. The emerge cost is equal to its mana cost.'), readCard('Test Ox', 'Creature — Ox', '{2}{W}', '', '2/4')], []] });
    const before = pool(t);
    t.cast(0, 'Test Horror', way(/emerge/));
    expect([before - pool(t), t.sc.find('Test Ox').zone, countNamed(t, 'Test Horror')]).toStrictEqual([3, 'graveyard', 1]);
  });
  it('prowl, only after combat damage by a creature that shares a type (CR 702.76a)', () => {
    for (const [type, asked] of [['Creature — Dinosaur', true], ['Creature — Bear', false]] as const) {
      const t = table({ hands: [[readCard('Test Raptor', 'Creature — Dinosaur', '{4}{R}', '', '5/5')], []], battlefield: [[rule('Dinosaur spells you cast have prowl {R}.'), cub('Test Striker', type)], []] });
      fight(t, [['Test Striker', 1]]);
      t.d.run((x) => x.turn.step === 'main2' && x.turn.priority === 0, 100);
      t.sc.state.players[0]!.pool = table({}).sc.state.players[0]!.pool;
      const before = pool(t);
      t.cast(0, 'Test Raptor', way(/prowl/));
      expect(before - pool(t)).toBe(asked ? 1 : 5);
    }
  });
  it('foretell on cards in hand: the cost it had there is paid later', () => {
    const devourer = rule('Each nonland card in your hand without foretell has foretell. Its foretell cost is equal to its mana cost reduced by {2}.');
    const song = readCard('Test Song', 'Sorcery', '{3}{G}', 'You gain 5 life.');
    const t = table({ hands: [[song], []], battlefield: [[devourer], []] });
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Test Song')).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Song'), ability: at });
    t.settle();
    expect([t.sc.find('Test Song').zone, could(t, 'Test Song')]).toStrictEqual(['exile', false]);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('foretoldFor');
    // On a later turn, whatever became of the card that gave it.
    t.sc.find('Test Song').controlSinceTurn -= 1;
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Ledger'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    t.settle();
    const before = pool(t);
    t.cast(0, 'Test Song');
    expect([before - pool(t), t.life(0)]).toStrictEqual([2, 45]);
  });
});

it('an ability that is no way to cast a spell from the hand stays by hand', () => {
  expect(readings(written('Test Odd', 'Enchantment', '{1}', 'Each creature spell you cast has ninjutsu. The ninjutsu cost is equal to its mana cost.'))).not.toContain('understood');
});
