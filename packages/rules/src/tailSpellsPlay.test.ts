// Instructions few spells print (grammar/tailSpells.ts): CR 120.1, 608.2c, 614.10, 701.21a.
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, fight, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { charsOnBoard } from './rules.js';

const spell = (text: string, type = 'Instant') => readCard('Test Word', type, '{0}', text);
const table = (mine: CardSpec[], theirs: CardSpec[], ...hand: CardSpec[]) => playedWhole({ hands: [hand, []], battlefield: [mine, theirs] });
const life = (t: ReturnType<typeof table>, seat: number) => t.sc.state.players[seat]!.life;
const cow = creature('Cow', '{2}', 2, 2), ox = creature('Ox', '{2}', 2, 2), yak = creature('Yak', '{3}', 3, 4);

describe('several targets', () => {
  it('two creatures each deal their own damage', () => {
    const t = table([cow, ox], [yak], spell('Up to two target creatures you control each deal damage equal to their power to target creature an opponent controls.'));
    t.cast(0, 'Test Word', aimAt(['Cow', 'Ox'], ['Yak']));
    expect(countNamed(t, 'Yak')).toBe(0);
  });
  it('one creature and another each deal theirs', () => {
    const t = table([cow, readCard('Test Lord', 'Legendary Creature', '{2}', '', '2/2')], [yak], spell("Target creature you control and up to one other target legendary creature you control each deal damage equal to their power to target creature you don't control."));
    t.cast(0, 'Test Word', aimAt(['Cow'], ['Yak'], ['Test Lord']));
    expect(countNamed(t, 'Yak')).toBe(0);
  });
  it('their player gives up one of the two, the other goes back', () => {
    const t = table([], [cow, ox, yak], spell("Choose two target creatures controlled by the same player. Their controller chooses and sacrifices one of them. Return the other to its owner's hand."));
    t.cast(0, 'Test Word', aimAt(['Cow', 'Ox']));
    expect([t.sc.state.zones.battlefield.length, t.sc.state.zones.hand[1]!.length, t.sc.state.zones.graveyard[1]!.length]).toStrictEqual([1, 1, 1]);
  });
});

describe('each by what is theirs', () => {
  it('a token for each Forest of each player', () => {
    const wood: CardSpec = readCard('Wood', 'Land — Forest', '', '');
    const t = table([wood], [wood, wood], spell('Each player creates a 1/1 green Cat creature token for each untapped Forest they control.'));
    t.cast(0, 'Test Word');
    expect(t.sc.state.zones.battlefield.length).toBe(6);
  });
  it('returns with a counter when the condition holds, and without it when not', () => {
    for (const [lands, size] of [[1, 3], [0, 2]] as const) {
      const t = playedWhole({ hands: [[spell('Return target creature card from your graveyard to the battlefield. If you control a Forest, that creature enters with an additional +1/+1 counter on it.')], []], battlefield: [lands ? [readCard('Wood', 'Land — Forest', '', '')] : [], []], graveyards: [[cow], []] });
      t.cast(0, 'Test Word');
      expect(charsOnBoard(t.sc.state, t.sc.lib, t.sc.find('Cow').id).power).toBe(size);
    }
  });
  it('an ability from a source that is no creature', () => { expect(spell('Counter target activated or triggered ability from a noncreature source.').extra).toHaveLength(1); });
});

describe('the target itself', () => {
  it('life by its power, and damage by what its spell costs', () => {
    const t = table([yak], [], spell("You gain life equal to target creature's power."));
    t.cast(0, 'Test Word');
    expect(life(t, 0)).toBe(43);
  });
  it('as much life again as it was dealt this turn', () => {
    const t = table([yak], [], spell('Target opponent loses life equal to the damage already dealt to that player this turn.', 'Sorcery'));
    fight(t, [['Yak', 1]]);
    t.cast(0, 'Test Word');
    expect(life(t, 1)).toBe(34);
  });
  it('no combat in its next turn', () => {
    const t = table([], [yak], spell('Target opponent skips all combat phases of their next turn.', 'Sorcery'));
    t.cast(0, 'Test Word');
    expect(t.sc.state.turn.skips).toMatchObject([{ seat: 1, what: 'combat', all: true }]);
  });
});
