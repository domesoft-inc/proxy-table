// What was chosen is spared: "Each player chooses six lands they control. Destroy all other permanents." (CR 101.4, 608.2c-d).
import { expect, it } from 'vitest';
import { playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const c = (n: string) => creature(n, '{1}', 1, 1);
const board = [[c('Test Elk'), c('Test Wolf'), basic('Forest')], [c('Test Bear'), c('Test Fox'), c('Test Owl')]];
const left = (t: ReturnType<typeof playTable>) => t.names(t.sc.state.zones.battlefield).sort();
/** Everyone keeps the first of what they are offered. */
const cast = (text: string, battlefield = board) => {
  const t = playTable({ pools: ['B', ''], hands: [[readCard('Test Ruin', 'Sorcery', '{B}', text)], []], battlefield });
  t.cast(0, 'Test Ruin');
  return t;
};

it.each(['Each player chooses a creature they control. Destroy the rest.', 'Each player chooses a creature they control. Destroy all other creatures.', "Each player chooses a creature they control. Return all creatures not chosen this way to their owners' hands."])('one of each player stays: %s', (text) => {
  const t = cast(text);
  expect(left(t)).toHaveLength(3);
  expect(left(t)).toContain('Forest');
  expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat)).toEqual([0, 1]);
  expect([t.hand(0).length, t.hand(1).length]).toEqual(text.startsWith('Each player chooses a creature they control. Return') ? [1, 2] : [0, 0]);
});
it('of a player with nothing to choose, nothing is spared; of all kinds, only the chosen stay', () => {
  expect(left(cast('Each player chooses a creature they control. Destroy all other permanents.', [[basic('Forest')], [c('Test Fox'), c('Test Owl')]]))).toHaveLength(1);
});
it('at random, or chosen by you among everybody\'s', () => {
  expect(left(cast('Choose a creature at random, then destroy the rest.'))).toHaveLength(2);
  expect(left(cast('Choose a creature, then destroy all other creatures.'))).toHaveLength(2);
});
it('an ability of a permanent that is itself one of the others', () => {
  const engine = readCard('Test Engine', 'Artifact', '{1}', '{0}: Each player chooses a creature they control. Destroy all other permanents.');
  const t = playTable({ battlefield: [[engine, c('Test Elk')], [c('Test Fox'), c('Test Owl')]] });
  t.activate(0, 'Test Engine', 0);
  expect(left(t)).toHaveLength(2);
  expect(left(t)).toContain('Test Elk');
});
it('"you may exile all other": the chosen ones stay', () => {
  const day = readCard('Test Day', 'Artifact', '{1}', '{0}: Choose up to three Elves. You may exile all other creatures. If you do, you lose 3 life.');
  const elf = creature('Test Elf', '{1}', 1, 1, { subtypes: ['Elf'] });
  const t = playTable({ battlefield: [[day, elf], [c('Test Fox'), c('Test Owl')]] });
  t.activate(0, 'Test Day', 0, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect([left(t), t.life(0)]).toEqual([['Test Day', 'Test Elf'], 37]);
});
it.each(['Each player chooses a creature they control. Destroy all lands not chosen this way.', 'Each player chooses a card in their hand. Destroy the rest.'])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toEqual(['understood']);
});
it('all other tokens of a kind, after one was created: the new one stays', () => {
  const spirits = readCard('Test Summoner', 'Creature — Spirit', '{1}', '{0}: Create a 1/1 white Spirit creature token. Then exile all other Spirit tokens you control.', '2/2');
  const t = playTable({ battlefield: [[spirits], []] });
  t.activate(0, 'Test Summoner', 0);
  t.activate(0, 'Test Summoner', 0);
  expect(left(t)).toEqual(['Spirit', 'Test Summoner']);
});
it('all other cards of a kind, after one was sacrificed: that one stays in the graveyard', () => {
  const elf = (n: string) => creature(n, '{1}', 1, 1, { subtypes: ['Elf'] });
  const vow = readCard('Test Vow', 'Sorcery', '{B}', 'You may sacrifice an Elf. If you do, return all other Elf creature cards from your graveyard to the battlefield.');
  const t = playTable({ pools: ['B', ''], hands: [[vow], []], battlefield: [[elf('Test Scout')], []], graveyards: [[elf('Test Sage'), elf('Test Singer')], []] });
  t.cast(0, 'Test Vow', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect([left(t), t.names(t.sc.state.zones.graveyard[0]!).sort()]).toEqual([['Test Sage', 'Test Singer'], ['Test Scout', 'Test Vow']]);
});
it.each(['Attacking creatures you control get +1/+0 until end of turn for each other attacking creature.', 'Destroy target creature. If another creature died this turn, draw a card.'])('a spell does not count "others" of what it acts on: %s', (text) => {
  expect(readings(written('Test Odd', 'Instant', '{1}', text))).not.toEqual(['understood']);
});
