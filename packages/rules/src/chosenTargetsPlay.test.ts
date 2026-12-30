// "Choose target ..." as a sentence of its own, with "that creature", "them" and "the chosen cards"
// after it (CR 115.1, 608.2b-c); casting the chosen card while the ability resolves, and what follows
// if that was done (CR 608.2g); flashback for a card's own mana cost (CR 702.34a). Invented text, played.
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { aimAt, both, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const spell = (name: string, text: string, type = 'Sorcery', cost = '{1}'): CardSpec => readCard(name, type, cost, text);
const elf = (n = ''): CardSpec => creature('Test Elf' + n, '{1}', 1, 1);
const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const canCast = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));

describe('what was chosen is one target, however often it is spoken of', () => {
  it('the chosen cards come back if a creature was sacrificed, and only then', () => {
    const run = (withElf: boolean): PlayTable => {
      const t = playTable({ hands: [[spell('Test Bargain', 'Choose two target creature cards in your graveyard. Sacrifice a creature. If you do, return the chosen cards to the battlefield tapped.')], []], battlefield: [withElf ? [elf()] : [], []], graveyards: [[elf(' A'), elf(' B'), elf(' C')], []] });
      t.cast(0, 'Test Bargain', aimAt(['Test Elf A', 'Test Elf B']));
      return t;
    };
    const t = run(true);
    expect(zones(t, 'Test Elf', 'Test Elf A', 'Test Elf B', 'Test Elf C')).toStrictEqual(['graveyard', 'battlefield', 'battlefield', 'graveyard']);
    expect(t.sc.find('Test Elf A').status.tapped).toBe(true);
    expect(t.asked.filter((p) => p.body.k === 'targets').length).toBe(1);
    expect(zones(run(false), 'Test Elf A')).toStrictEqual(['graveyard']);
  });
  it('another instruction between them does not change which one it is', () => {
    const t = playTable({ hands: [[spell('Test Shift', 'Choose target creature. Destroy target artifact. Return the chosen creature to its owner\'s hand.')], []], battlefield: [[elf(), written('Test Ring', 'Artifact', '{1}', '')], []] });
    t.cast(0, 'Test Shift', aimAt(['Test Elf'], ['Test Ring']));
    expect(zones(t, 'Test Elf', 'Test Ring')).toStrictEqual(['hand', 'graveyard']);
  });
  it('a target that is gone is not acted on', () => {
    const t = playTable({ hands: [[spell('Test Tapper', 'Choose two target creatures. Destroy them.')], [spell('Test Rescue', 'Return target creature to its owner\'s hand.', 'Instant')]], battlefield: [[], [elf(' A'), elf(' B')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Tapper'), face: 'front' });
    const aim = aimAt(['Test Elf A', 'Test Elf B']);
    while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(0, { t: 'answer', prompt: p.id, answer: (aim(p, t) ?? p.default)! }); }
    t.d.pass(0);
    t.cast(1, 'Test Rescue', aimAt(['Test Elf A']));
    expect(zones(t, 'Test Elf A', 'Test Elf B')).toStrictEqual(['hand', 'graveyard']);
  });
});

describe('casting the chosen card as the ability resolves', () => {
  const conduit = readCard('Test Conduit', 'Artifact', '{1}', "{T}: Choose target nonland permanent card in your graveyard. If you haven't cast a spell this turn, you may cast that card. If you do, you can't cast additional spells this turn. Activate only as a sorcery.");
  const table = (): PlayTable => playTable({ battlefield: [[conduit], []], graveyards: [[elf(' Old')], []], hands: [[elf(' New'), elf(' Last')], []] });
  it('cast: no other spell this turn', () => {
    const t = table();
    t.activate(0, 'Test Conduit', 0, both(say(true), aimAt(['Test Elf Old'])));
    expect([zones(t, 'Test Elf Old'), canCast(t, 'Test Elf New')]).toStrictEqual([['battlefield'], false]);
  });
  it('not cast: nothing is forbidden', () => {
    const t = table();
    t.activate(0, 'Test Conduit', 0, both(say(false), aimAt(['Test Elf Old'])));
    expect([zones(t, 'Test Elf Old'), canCast(t, 'Test Elf New')]).toStrictEqual([['graveyard'], true]);
  });
  it('after a spell this turn it is not offered', () => {
    const t = table();
    t.cast(0, 'Test Elf New');
    t.activate(0, 'Test Conduit', 0, both(say(true), aimAt(['Test Elf Old'])));
    expect([zones(t, 'Test Elf Old'), canCast(t, 'Test Elf Last')]).toStrictEqual([['graveyard'], true]);
  });
});

describe('flashback for the card\'s own mana cost', () => {
  const bolt = readCard('Test Bolt', 'Instant', '{2}{R}', 'Test Bolt deals 3 damage to target player.');
  it('a static ability gives it to your instants and sorceries: paid in full, then exiled', () => {
    const book = readCard('Test Book', 'Enchantment', '{1}', "Each instant and sorcery card in your graveyard has flashback. The flashback cost is equal to that card's mana cost.");
    const t = playTable({ pools: ['RRR', ''], battlefield: [[book], []], graveyards: [[bolt, elf()], [readCard('Test Spark', 'Instant', '{R}', 'Draw a card.')]] });
    expect([canCast(t, 'Test Bolt'), canCast(t, 'Test Elf'), canCast(t, 'Test Spark')]).toStrictEqual([true, false, false]);
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect([t.life(1), zones(t, 'Test Bolt'), t.sc.state.players[0]?.pool.length]).toStrictEqual([37, ['exile'], 0]);
    expect(canCast(playTable({ pools: ['RR', ''], battlefield: [[book], []], graveyards: [[bolt], []] }), 'Test Bolt')).toBe(false);
  });
  it('an effect gives it to the cards there now, until end of turn', () => {
    const t = playTable({ pools: ['RRRRRRR', ''], hands: [[spell('Test Recall', 'Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.')], []], graveyards: [[bolt], []], libraries: [[basic('Plains'), basic('Plains')], [basic('Plains'), basic('Plains')]] });
    t.cast(0, 'Test Recall');
    // The spell itself went to the graveyard after it resolved: it was not among them (CR 611.2c).
    expect([canCast(t, 'Test Bolt'), canCast(t, 'Test Recall')]).toStrictEqual([true, false]);
    t.d.run((s) => s.turn.active === 1);
    expect(canCast(t, 'Test Bolt')).toBe(false);
  });
});

it('near misses stay by hand', () => {
  for (const text of ['Destroy target artifact. Return the chosen creature to its owner\'s hand.', 'Choose target creature. Choose target artifact. Destroy the chosen creature.',
    'Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its power.']) expect([text, readings(written('Test Words', 'Sorcery', '{1}', text)).includes('understood')]).toStrictEqual([text, false]);
  expect(readings(written('Test Words', 'Enchantment', '{1}', "Each instant and sorcery card in your opponents' graveyards has flashback. The flashback cost is equal to that card's mana cost."))).not.toContain('understood');
});
