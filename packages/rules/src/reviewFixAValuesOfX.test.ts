// Where only some values of X are possible, each of them also keeps to the least and the most X may be (CR 107.3a, 601.2b, 602.2b).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
const asked = (t: PlayTable) => t.asked.filter((p) => p.body.k === 'x').map((p) => p.body);

describe('"Discard a card with mana value X: ... X can\'t be 0."', () => {
  const altar = readCard('Test Altar', 'Artifact', '{1}', "Discard a card with mana value X: Draw a card. X can't be 0.");
  const table = (hand: CardSpec[]) => playedWhole({ battlefield: [[altar], []], hands: [hand, []], libraries: [wood, wood] });
  it('0 is not among the values offered', () => {
    const t = table([basic('Forest', 'Test Wood'), creature('Test Bear', '{1}{G}', 2, 2)]);
    t.activate(0, 'Test Altar', 0);
    expect(asked(t)).toMatchObject([{ k: 'x', min: 2, max: 2, only: [2] }]);
    expect([t.sc.find('Test Bear').zone, t.sc.find('Test Wood').zone]).toStrictEqual(['graveyard', 'hand']);
  });
  it('with nothing but 0 to give, it is not activated', () => {
    const t = table([basic('Forest', 'Test Wood')]);
    try { t.activate(0, 'Test Altar', 0); } catch { /* refused outright is as good */ }
    expect([asked(t).length, t.sc.find('Test Wood').zone, t.sc.state.zones.stack.length, t.sc.state.casting]).toStrictEqual([0, 'hand', 0, null]);
  });
});

it('a spell whose X can\'t be 0, where only some mana values may be cast', () => {
  const odd = readCard('Test Warden', 'Enchantment', '{W}', "Each opponent can't cast spells with odd mana values.");
  const burst = readCard('Test Burst', 'Sorcery', '{X}', "You gain X life. X can't be 0.");
  const t = playedWhole({ battlefield: [[], [odd]], hands: [[burst], []], pools: ['GGGGG', ''], libraries: [wood, wood] });
  t.cast(0, 'Test Burst');
  expect(asked(t)).toMatchObject([{ k: 'x', min: 2, max: 4, only: [2, 4] }]);
  expect(t.life(0)).toBe(42);
});
