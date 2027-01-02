// Cumulative upkeep with no age counter on the permanent (CR 702.24a, 614.17): there is nothing to do for it, so it may be paid
// also where nobody could have it done for them (CR 118.5).
import { describe, expect, it } from 'vitest';
import { countNamed, countersOf, playedWhole, readCard, say } from './testing/play.js';
import { creature } from './testing/scenario.js';

const deck = Array.from({ length: 9 }, () => creature('Test Elk', '{G}', 1, 1));
const sealed = readCard('Test Seal', 'Enchantment', '{1}', "Counters can't be put on artifacts, creatures, enchantments, or lands.");
const grim = readCard('Test Gloom', 'Enchantment', '{1}', "Your opponents can't gain life.");
/** Seat 0's next upkeep with the answer given: whether the beast is still there, whether it was asked, and its age. */
const upkeep = (text: string, yes: boolean, ...field: ReturnType<typeof readCard>[]): unknown[] => {
  const beast = readCard('Test Beast', 'Creature — Beast', '{1}', 'Cumulative upkeep—' + text, '4/4');
  const t = playedWhole({ battlefield: [[beast, ...field], []], libraries: [deck, deck], turn: { active: 1, step: 'main1' } });
  for (let i = 0; i < 400 && !(t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'main1'); i++) { t.settle(say(yes)); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
  const there = countNamed(t, 'Test Beast') === 1;
  return [there, t.asked.some((p) => p.body.k === 'yesNo'), there ? countersOf(t, 'Test Beast', 'age') : null];
};

describe.each(['An opponent gains 1 life.', 'Put a +1/+1 counter on a creature an opponent controls.'])('%s', (text) => {
  it('with one age counter it cannot be paid where it can be done for none', () => { expect(upkeep(text, true, grim)).toStrictEqual([false, false, null]); });
  it('with none it may be paid, and may be left', () => {
    expect(upkeep(text, true, grim, sealed)).toStrictEqual([true, true, 0]);
    expect(upkeep(text, false, grim, sealed)).toStrictEqual([false, true, null]);
  });
});
