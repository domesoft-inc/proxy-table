// Two counts a card may speak of: "the number of opponents you have" (CR 102.2, 800.4a) and the
// tokens you created this turn (CR 111.1; the turn's log).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const witch = () => written('Test Witch', 'Creature — Human', '{1}{B}', 'When ~ enters, create a number of 1/1 black Rat creature tokens equal to the number of opponents you have.', { pt: '2/2' });
const sewer = () => written('Test Sewer', 'Land', '', '{5}, {T}: Create a 1/1 black Rat creature token for each opponent you have.');
const idol = () => written('Test Idol', 'Artifact', '{2}', '{T}: Draw a card. Activate only if you created a token this turn.');
const keeper = () => written('Test Keeper', 'Creature — Human', '{3}{W}', 'At the beginning of each end step, create X 1/1 white Spirit creature tokens with flying, where X is the number of tokens you created this turn.', { pt: '3/4' });
const make = () => written('Test Make', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.');
const named = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
const toEndStep = (t: PlayTable) => {
  for (let i = 0; i < 100 && !(t.sc.state.turn.step === 'end' && t.sc.state.zones.stack.length > 0); i++) {
    if (t.sc.state.pending || t.sc.state.turn.priority === null) t.settle();
    else t.d.pass(t.sc.state.turn.priority);
  }
  t.settle();
};

describe('"the number of opponents you have"', () => {
  it('reads whole and reads back', () => {
    for (const card of [witch(), sewer()]) {
      const a = card.extra[0]!;
      expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      expect(explainAbility(a)).toContain('opponent');
    }
  });

  it('one token for each of three opponents', () => {
    const t = playTable({ players: 4, hands: [[witch()], [], [], []] });
    t.cast(0, 'Test Witch');
    expect(named(t, 'Rat')).toBe(3);
  });

  it('a player who has left is not counted', () => {
    const t = playTable({ players: 4, hands: [[witch()], [], [], []] });
    t.d.act(3, { t: 'concede' });
    t.cast(0, 'Test Witch');
    expect(named(t, 'Rat')).toBe(2);
  });

  it('as an activated ability', () => {
    const t = playTable({ players: 3, battlefield: [[sewer()], [], []] });
    t.activate(0, 'Test Sewer', 0);
    expect(named(t, 'Rat')).toBe(2);
  });
});

describe('"tokens you created this turn"', () => {
  it('reads whole', () => {
    for (const card of [idol(), keeper()]) {
      const a = card.extra[0]!;
      expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    }
  });

  it('the draw is refused with no token made, and allowed after one', () => {
    const t = playTable({ hands: [[make()], []], battlefield: [[idol()], []], libraries: [[basic('Forest', 'My Forest')], []] });
    expect(() => t.activate(0, 'Test Idol', 0)).toThrow(/refused/);
    t.cast(0, 'Test Make');
    t.activate(0, 'Test Idol', 0);
    expect(t.sc.find('My Forest').zone).toBe('hand');
  });

  it('an opponent making tokens does not count', () => {
    const t = playTable({ hands: [[], [written('Their Make', 'Instant', '{W}', 'Create two 1/1 white Soldier creature tokens.')]], battlefield: [[idol()], []] });
    t.d.pass(0);
    t.cast(1, 'Their Make');
    expect(() => t.activate(0, 'Test Idol', 0)).toThrow(/refused/);
  });

  it('at the end step, as many Spirits as tokens made this turn; none when none were', () => {
    const t = playTable({ hands: [[make()], []], battlefield: [[placed(keeper(), {})], []] });
    t.cast(0, 'Test Make');
    toEndStep(t);
    expect(named(t, 'Spirit')).toBe(2);
    // The next player's end step: nothing was made that turn.
    t.d.pass(t.sc.state.turn.priority!);
    for (let i = 0; i < 100 && t.sc.state.turn.active === 0; i++) {
      if (t.sc.state.pending || t.sc.state.turn.priority === null) t.settle();
      else t.d.pass(t.sc.state.turn.priority);
    }
    toEndStep(t);
    expect(named(t, 'Spirit')).toBe(2);
  });
});

describe('the first token of a turn', () => {
  it('counts as soon as it is there, so a creature living on it survives', () => {
    const spawn = written('Test Spawn', 'Instant', '{G}', 'Create a 0/0 green Ooze creature token with "This creature gets +1/+1 as long as you created a token this turn."');
    const t = playTable({ hands: [[spawn], []] });
    t.cast(0, 'Test Spawn');
    expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith('Ooze'))).toHaveLength(1);
  });
});
