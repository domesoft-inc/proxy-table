// Played: wordings a review found read wrongly, each seen to do what its words say.
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readings, written } from './testing/play.js';

describe('"is put into exile from the battlefield" (CR 603.6c, 603.10a)', () => {
  const bounce = () => written('Test Recall', 'Instant', '{U}', "Return target creature to its owner's hand.");
  const kill = () => written('Test End', 'Instant', '{B}', 'Destroy target creature.');
  const banish = () => written('Test Banish', 'Instant', '{W}', 'Exile target creature.');
  const table = (text: string) => {
    const wisp = written('Test Wisp', 'Creature — Spirit', '{1}', text, { pt: '1/1' });
    expect(readings(wisp)).toStrictEqual(['understood']);
    return playTable({ battlefield: [[wisp], []], hands: [[bounce(), kill(), banish()], []] });
  };

  it('only exile triggers "When ~ is put into exile from the battlefield"', () => {
    for (const [spell, gain] of [['Test Recall', 0], ['Test End', 0], ['Test Banish', 5]] as const) {
      const t = table('When ~ is put into exile from the battlefield, you gain 5 life.');
      const before = t.life(0);
      t.cast(0, spell, aimAt(['Test Wisp']));
      expect(t.life(0) - before, spell).toBe(gain);
    }
  });

  it('a graveyard or exile, and not a hand, triggers "dies or is put into exile from the battlefield"', () => {
    for (const [spell, gain] of [['Test Recall', 0], ['Test End', 5], ['Test Banish', 5]] as const) {
      const t = table('When ~ dies or is put into exile from the battlefield, you gain 5 life.');
      const before = t.life(0);
      t.cast(0, spell, aimAt(['Test Wisp']));
      expect(t.life(0) - before, spell).toBe(gain);
    }
  });
});

describe('a count of what "target player controls" beside another target (CR 115.1, 601.2c)', () => {
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('the player is a target of its own, asked for after the artifact', () => {
    const card = written('Test Tally', 'Sorcery', '{1}', 'Destroy target artifact. You gain life equal to the number of creatures target player controls.');
    expect(readings(card)).toStrictEqual(['understood']);
    const targets = [...JSON.stringify(card.extra).matchAll(/"t":"target","i":(\d+)/g)].map((m) => Number(m[1]));
    expect(targets).toStrictEqual([0, 1]);
    const t = playTable({ hands: [[card], []], battlefield: [[man('Mine')], [man('A'), man('B'), man('C'), written('Test Relic', 'Artifact', '{1}', '')]] });
    const before = t.life(0);
    t.cast(0, 'Test Tally', aimAt(['Test Relic'], [1]));
    expect(t.sc.find('Test Relic').zone).toBe('graveyard');
    expect(t.life(0) - before).toBe(3);
  });
  it('a pump by that count has both targets', () => {
    const card = written('Test Swell', 'Instant', '{1}', 'Target creature gets +X/+0 until end of turn, where X is the number of creatures target player controls.');
    if (readings(card)[0] !== 'understood') return;   // by hand is a fair reading too; a shared target is not
    const targets = [...JSON.stringify(card.extra).matchAll(/"t":"target","i":(\d+)/g)].map((m) => Number(m[1]));
    expect(new Set(targets).size).toBe(targets.length);
  });
});

describe('"for each opponent, destroy target creature that player controls" (CR 601.2c)', () => {
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const table = (text: string, third: ReturnType<typeof written>[] = [man('B1')]) => {
    const card = written('Test Purge', 'Sorcery', '{1}', text);
    expect(readings(card)).toStrictEqual(['understood']);
    return playTable({ players: 3, hands: [[card], [], []], battlefield: [[man('Mine')], [man('A1'), man('A2')], third] });
  };
  const where = (t: ReturnType<typeof playTable>, names: string[]) => names.map((n) => t.sc.find(n).zone);

  it('a target is needed for each opponent who has one', () => {
    const t = table('For each opponent, destroy target creature that player controls.');
    expect(() => t.cast(0, 'Test Purge', aimAt(['A1']))).toThrow();
  });
  it('one of each is destroyed', () => {
    const t = table('For each opponent, destroy target creature that player controls.');
    t.cast(0, 'Test Purge', aimAt(['A1', 'B1']));
    expect(where(t, ['Mine', 'A1', 'A2', 'B1'])).toStrictEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard']);
  });
  it('an opponent with no creature is passed over', () => {
    const t = table('For each opponent, destroy target creature that player controls.', []);
    t.cast(0, 'Test Purge', aimAt(['A2']));
    expect(where(t, ['Mine', 'A1', 'A2'])).toStrictEqual(['battlefield', 'battlefield', 'graveyard']);
  });
  it('"for any number of opponents" and "up to one target" may leave some out', () => {
    for (const text of ['For any number of opponents, destroy target creature that player controls.', 'For each opponent, destroy up to one target creature that player controls.']) {
      const t = table(text);
      t.cast(0, 'Test Purge', aimAt(['B1']));
      expect(where(t, ['Mine', 'A1', 'A2', 'B1']), text).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'graveyard']);
    }
  });
});
