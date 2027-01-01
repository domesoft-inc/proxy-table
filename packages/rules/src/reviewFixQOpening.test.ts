// Review fixes: what a card chooses as it enters is settled before the next player acts with their opening hand (CR 103.6a, 614.12).
import { expect, it } from 'vitest';
import type { GameState, ObjId, Seat } from './state.js';
import { driver } from './testing/harness.js';
import { readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, commander, find } from './testing/scenario.js';
import { newTable } from './testing/table.js';

const TITLE = 'taking actions with their opening hand';
const MAY = "If this card is in your opening hand, you may begin the game with it on the battlefield.";
const banner = readCard('Test Banner', 'Enchantment', '{2}{W}', MAY + '\nAs Test Banner enters, choose a color.');
const grotto = readCard('Test Grotto', 'Land', '', "If this card is in your opening hand and you're not the starting player, you may begin the game with this card on the battlefield with a luck counter on it. If you do, exile a card from your hand.\n{T}: Add {C}.");
const filler = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const question = (s: GameState) => s.pending?.prompts[0];

function begun(first: CardSpec[], second: CardSpec[]) {
  const t = newTable([[commander('Lead A', '{1}', 1, 1), ...first, ...filler(7 - first.length)], [commander('Lead B', '{1}', 1, 1), ...second, ...filler(7 - second.length)]], 5, { startingPlayer: 0 });
  const d = driver(t);
  d.run((s) => question(s)?.title === TITLE || s.stage === 'playing');
  const use = (...objs: ObjId[]) => { const p = question(t.state)!; d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs } }); };
  const color = (seat: Seat) => { const p = question(t.state)!; expect(p).toMatchObject({ seat, body: { k: 'chooseColor' } }); d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'chooseColor', color: 'R' } }); };
  const chosen = () => JSON.stringify(find(t.state, t.lib, 'Test Banner').chosen);
  return { t, d, use, color, chosen };
}

it('the color is chosen before the next player is asked', () => {
  const { t, use, color, chosen } = begun([banner], []);
  use(find(t.state, t.lib, 'Test Banner').id);
  color(0);
  expect(chosen()).toContain('"color":"R"');
  expect(question(t.state)).toMatchObject({ seat: 1, title: TITLE });
  use();
  expect(t.state.stage).toBe('playing');
});
it('and before the first turn when it was the last player', () => {
  const { t, use, color, chosen } = begun([], [banner]);
  use();
  use(find(t.state, t.lib, 'Test Banner').id);
  expect(t.state.stage).not.toBe('playing');
  color(1);
  expect([t.state.stage, chosen().includes('"color":"R"')]).toStrictEqual(['playing', true]);
});
it('what is exiled for another of the cards is asked after it, and can be asked again', () => {
  const { t, d, use, color } = begun([], [banner, grotto]);
  use();
  use(find(t.state, t.lib, 'Test Banner').id, find(t.state, t.lib, 'Test Grotto').id);
  color(1);
  expect(question(t.state)?.body).toMatchObject({ k: 'chooseObjects', min: 1, max: 1 });
  d.act(1, { t: 'fix', op: { op: 'reaskPrompt' } });
  d.answerDefault(1);
  expect([t.state.stage, t.state.zones.exile.length, t.state.zones.hand[1]?.length]).toStrictEqual(['playing', 1, 4]);
});
