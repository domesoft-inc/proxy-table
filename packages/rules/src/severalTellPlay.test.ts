// "Any number of target players each ...": each of them their own amount (CR 101.4, 115.1, 608.2c), and a few descriptions besides:
// the creature cards of a targeted graveyard, keywords lost whatever they say (CR 613.1f), "Add X {G} or X {W}" (CR 106.1).
import { expect, it } from 'vitest';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';

const cards = (n: number, tag: string) => Array.from({ length: n }, (_, i) => creature('Test ' + tag + ' ' + i, '{1}', 1, 1));
const cast = (text: string, over: NonNullable<Parameters<typeof playTable>[0]>, targets: Parameters<typeof aimAt>[0]) => {
  const t = playTable({ ...over, pools: ['U', ''], hands: [[readCard('Test Word', 'Sorcery', '{U}', text), ...(over.hands?.[0] ?? [])], over.hands?.[1] ?? []] });
  t.cast(0, 'Test Word', aimAt(targets));
  return t;
};

it('each targeted player mills an amount of their own', () => {
  const over = { graveyards: [cards(1, 'A'), cards(3, 'B')], libraries: [cards(8, 'C'), cards(8, 'D')] };
  const text = 'Any number of target players each mill cards equal to the number of cards in their graveyard.';
  const both = cast(text, over, [0, 1]);
  // The spell itself is still on the stack as it resolves.
  expect(both.sc.state.zones.library.slice(0, 2).map((z) => z.length)).toEqual([7, 5]);
  const one = cast(text, over, [1]);
  expect(one.sc.state.zones.library.slice(0, 2).map((z) => z.length)).toEqual([8, 5]);
  const none = cast(text, over, []);
  expect(none.sc.state.zones.library.slice(0, 2).map((z) => z.length)).toEqual([8, 8]);
});
it('their hands go, then they draw', () => {
  const t = cast('Any number of target opponents each discard their hands, then draw two cards.', { hands: [cards(2, 'A'), cards(4, 'B')], libraries: [cards(5, 'C'), cards(5, 'D')] }, [1]);
  expect([t.hand(0).length, t.hand(1).length, t.sc.state.zones.graveyard[1]!.length]).toEqual([2, 2, 4]);
});
it('the creature cards of a targeted graveyard, counted', () => {
  const t = cast("Exile all creature cards from target player's graveyard. You gain 3 life for each card exiled this way.", { graveyards: [cards(1, 'A'), [...cards(2, 'B'), readCard('Test Trick', 'Instant', '{1}', 'Draw a card.')]] }, [1]);
  expect([t.life(0), t.names(t.sc.state.zones.graveyard[1]!), t.sc.state.zones.graveyard[0]!.length]).toEqual([46, ['Test Trick'], 2]);
});
it('protection and ward are lost with the rest', () => {
  const guard = written('Test Guard', 'Creature — Bear', '{1}', 'Flying\nProtection from blue\nWard {2}', { pt: '2/2' });
  const t = playTable({ battlefield: [[readCard('Test Lens', 'Artifact', '{1}', '{0}: Permanents your opponents control lose hexproof, indestructible, protection, shroud, and ward until end of turn.')], [guard]] });
  t.activate(0, 'Test Lens', 0);
  const id = t.sc.state.zones.battlefield.find((x) => t.names([x])[0] === 'Test Guard')!;
  expect(chars(t.sc.state, t.sc.lib, id).abilities.map((a) => (a.ir.kind === 'keyword' ? a.ir.kw : a.ir.kind))).toEqual(['flying']);
});
it('all the mana is of the one kind chosen, and is said so', () => {
  const lord = readCard('Test Lord', 'Creature — Elf', '{1}', '{T}: Add X {G} or X {W}, where X is the number of other creatures you control.', '1/1');
  const a = lord.extra[0]!;
  expect(a).toMatchObject({ kind: 'activated', mana: true });
  expect(explainAbility(a)).toBe('{T}: Add X {G} or X {W}, where X is the number of other creatures you control.');
});
it('is said of all of them', () => expect(explainAbility(readCard('Test Said', 'Sorcery', '{U}', 'Any number of target opponents each discard their hands, then draw seven cards.').extra[0]!)).toBe('For each of any number of target opponents, that player discards their hand. Any number of target opponents each draw seven cards.'));
it.each(['Any number of target players each dance.', 'Permanents your opponents control lose hexproof and cycling until end of turn.', "Exile all happy cards from target player's graveyard."])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toEqual(['understood']);
});
