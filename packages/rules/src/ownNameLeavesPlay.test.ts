// "When ~ dies, return ~ to its owner's hand": the card's own name in an ability that its leaving sets off is
// the card it became, in the public zone it went to (CR 400.7e), the same as "it".
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import { playTable, read, written } from './testing/play.js';

const idol = (text: string): CardSpec => read(written('Test Idol', 'Creature — Golem', '{1}', text, { pt: '2/2' }));
const doom = written('Test Doom', 'Instant', '{0}', 'Destroy target Golem.');
type Table = ReturnType<typeof playTable>;

function dies(text: string): Table {
  const t = playTable({ battlefield: [[idol(text)], []], hands: [[doom], []], libraries: [[written('Test Coin', 'Artifact', '{0}', '')], []] });
  t.cast(0, 'Test Doom');
  return t;
}
const where = (t: Table): string[] => Object.values(t.sc.state.objects).filter((o) => t.names([o.id])[0] === 'Test Idol').map((o) => o.zone);

describe.each(['Test Idol dies', 'Test Idol is put into a graveyard from the battlefield', 'this creature leaves the battlefield'])('When %s', (when) => {
  it.each([
    ["return Test Idol to its owner's hand", 'hand'],
    ["shuffle Test Idol into its owner's library", 'library'],
    ["this creature's owner shuffles it into their library", 'library'],
    ['exile Test Idol', 'exile'],
    ["put Test Idol on top of its owner's library", 'library'],
    ["return Test Idol to the battlefield under its owner's control", 'battlefield'],
  ])('%s', (does, zone) => expect(where(dies('When ' + when + ', ' + does + '.'))).toStrictEqual([zone]));
});

it('its power is still what it last was on the battlefield (CR 603.10a)', () => {
  const t = playTable({ battlefield: [[idol("When Test Idol dies, you gain life equal to Test Idol's power."), written('Test Banner', 'Enchantment', '{1}', 'Creatures you control get +3/+3.')], []], hands: [[doom], []] });
  t.cast(0, 'Test Doom');
  expect(t.life(0)).toBe(45);
});

it('is not the other creature that set the ability off', () => {
  const t = playTable({ battlefield: [[idol("Whenever Test Idol or another creature you control dies, return Test Idol to its owner's hand."), written('Ox', 'Creature — Ox', '{1}', '', { pt: '1/1' })], []],
    hands: [[written('Test Doom', 'Instant', '{0}', 'Destroy target Ox.')], []] });
  t.cast(0, 'Test Doom');
  expect(where(t)).toStrictEqual(['hand']);
  expect(t.names(t.sc.state.zones.graveyard[0] ?? [])).toContain('Ox');
});
