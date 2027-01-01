// Manifested and cloaked cards from elsewhere than the top of one's own library: "manifest the top card of that player's
// library" (the creature is yours, the card is theirs), a number of cards one at a time, and cards chosen from a hand
// (CR 701.40a, 701.40e, 701.58a, 708.5).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, fight, pick, playedWhole, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { canSee, eventsFor } from './view.js';

const wood = (tag: string, n = 6): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const ox = (name: string, text = ''): CardSpec => written(name, 'Creature — Ox', '{1}', text, { pt: '3/3' });
const down = (t: PlayTable): { name: string; controller: number; owner: number; pt: string }[] => t.sc.state.zones.battlefield
  .map((id) => ({ id, d: chars(t.sc.state, t.sc.lib, id), o: t.sc.state.objects[id] }))
  .flatMap(({ id, d, o }) => (o?.status.faceDown ? [{ name: t.sc.state.cards[o.card as string]?.def ? String(t.names([id])[0]) : '', controller: d.controller, owner: d.owner, pt: String(d.power) + '/' + String(d.toughness) }] : []));

describe('near misses stay by hand', () => {
  it.each([
    'When ~ enters, manifest a card from your graveyard.',
    "When ~ enters, manifest a card from target opponent's hand.",
    'When ~ enters, manifest the bottom card of your library.',
  ])('%s', (text) => expect(readings(written('Test Card', 'Enchantment', '{1}', text))).not.toEqual(['understood']));
});

describe('at the table', () => {
  it("the top card of that player's library: your creature, their card, and only you may look", () => {
    const t = playedWhole({ battlefield: [[ox('Test Host', "Whenever one or more creatures you control deal combat damage to a player, manifest the top card of that player's library.")], []], libraries: [wood('A'), [ox('Test Secret'), ...wood('B')]] });
    const events = fight(t, [['Test Host', 1]]);
    const [it1] = down(t);
    expect([down(t).length, it1?.controller, it1?.owner, it1?.pt]).toEqual([1, 0, 1, '2/2']);
    const obj = t.sc.find('Test Secret');
    expect([canSee(t.sc.state, obj, 0), canSee(t.sc.state, obj, 1), canSee(t.sc.state, obj, null)]).toEqual([true, false, false]);
    for (const seat of [1, null] as const) expect(JSON.stringify(eventsFor(t.sc.state, t.sc.lib, seat, events))).not.toContain('Test Secret');
    // Turned face up for its mana cost, by whoever controls it (CR 701.40b).
    expect(chars(t.sc.state, t.sc.lib, obj.id).name).toBe('');
  });
  it('at the beginning of each opponent\'s upkeep, of that opponent; an empty library gives nothing', () => {
    const run = (cards: CardSpec[]): { controller: number; owner: number }[] => {
      const t = playedWhole({ battlefield: [[written('Test Host', 'Enchantment', '{1}', "At the beginning of each opponent's upkeep, you manifest the top card of that player's library.")], []], libraries: [wood('A'), cards] });
      t.d.passAll((s) => s.turn.active === 1 && s.turn.step === 'draw');
      return down(t).map(({ controller, owner }) => ({ controller, owner }));
    };
    expect([run(wood('B')), run([])]).toEqual([[{ controller: 0, owner: 1 }], []]);
  });
  it('as many as it had counters, from your own library', () => {
    const host = ox('Test Host', 'When ~ dies, manifest a number of cards from the top of your library equal to the number of counters on it.');
    const kill = written('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
    const run = (counters: Record<string, number>): number => {
      const t = playedWhole({ hands: [[kill], []], battlefield: [[placed(host, { counters })], []], libraries: [wood('A'), wood('B')] });
      t.cast(0, 'Test Kill', aimAt(['Test Host']));
      expect(down(t).every((d) => d.controller === 0 && d.pt === '2/2')).toBe(true);
      return down(t).length;
    };
    expect([run({ '+1/+1': 2, oil: 1 }), run({}), run({ oil: 9 })]).toEqual([3, 0, 6]);
  });
  it('a card from your hand, the one you choose; cloaked too, with ward', () => {
    const run = (verb: string): [string[], string[], boolean] => {
      const t = playedWhole({ hands: [[written('Test Rite', 'Sorcery', '{0}', verb + ' a card from your hand.'), ox('Test Ox'), ox('Test Elk')], []] });
      const events = t.cast(0, 'Test Rite', pick('Test Elk'));
      expect(JSON.stringify(eventsFor(t.sc.state, t.sc.lib, 1, events))).not.toContain('Test Elk');
      return [t.names(t.hand(0)), [t.sc.find('Test Elk').zone], chars(t.sc.state, t.sc.lib, t.sc.id('Test Elk')).keywords.includes('ward')];
    };
    expect([run('Manifest'), run('Cloak')]).toEqual([[['Test Ox'], ['battlefield'], false], [['Test Ox'], ['battlefield'], true]]);
    const empty = playedWhole({ hands: [[written('Test Rite', 'Sorcery', '{0}', 'Manifest a card from your hand.')], []] });
    empty.cast(0, 'Test Rite');
    expect(down(empty)).toEqual([]);
  });
  it('two target players each choose two of their own; a card drawn for each', () => {
    const host = ox('Test Host', 'When you cast this spell, up to two target players each manifest two cards from their hands. For each card manifested this way, you draw a card.');
    const run = (seats: (0 | 1)[], theirs: number): [number, number, number] => {
      const t = playedWhole({ hands: [[host, ox('Test Ox'), ox('Test Elk'), ox('Test Cow')], wood('H', theirs)], libraries: [wood('A', 9), wood('B')] });
      t.cast(0, 'Test Host', both(aimAt(seats), (p, x) => (p.seat === 0 ? pick('Test Elk', 'Test Cow')(p, x) : undefined)));
      return [down(t).filter((d) => d.controller === 0).length, down(t).filter((d) => d.controller === 1).length, t.hand(0).length];
    };
    expect([run([0, 1], 3), run([1], 1), run([], 3)]).toEqual([[2, 2, 5], [0, 1, 4], [0, 0, 3]]);
  });
});
