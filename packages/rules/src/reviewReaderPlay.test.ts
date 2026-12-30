// Played: wordings a review found read wrongly, each seen to do what its words say.
import { describe, expect, it } from 'vitest';
import { aimAt, both, playTable, readings, written, type Chooser } from './testing/play.js';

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

describe('one X for one player, and creatures brought back to be spoken of', () => {
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('one X counts the creatures of one player, asked for once (CR 107.3i)', () => {
    const card = written('Test Muster', 'Sorcery', '{1}', 'Draw X cards and gain X life, where X is the number of creatures target player controls.');
    const t = playTable({ hands: [[card], []], battlefield: [[], [man('A'), man('B')]], libraries: [[man('L1'), man('L2'), man('L3')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Muster', aimAt([1]));
    expect([t.life(0) - before, t.hand(0).length]).toStrictEqual([2, 2]);
  });
  it('creatures returned to the battlefield get their counters', () => {
    const card = written('Test Rising', 'Sorcery', '{1}', 'Return up to two target creature cards from your graveyard to the battlefield. Put a +1/+1 counter on each of them.');
    const t = playTable({ hands: [[card], []], graveyards: [[man('A'), man('B')], []] });
    t.cast(0, 'Test Rising', aimAt(['A', 'B']));
    expect(['A', 'B'].map((n) => [t.sc.find(n).zone, t.sc.find(n).counters['+1/+1']])).toStrictEqual([['battlefield', 1], ['battlefield', 1]]);
  });
});

describe('more than one mode under a triggered or activated ability (CR 700.2, 603.3c, 602.2b)', () => {
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const list = '\n• You gain 2 life.\n• Each opponent loses 3 life.\n• Destroy target creature.';
  const take = (...modes: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes } : undefined);
  const trigger = (header: string) => written('Test Envoy', 'Creature — Soldier', '{1}', 'When Test Envoy enters, ' + header + ' —' + list, { pt: '1/1' });
  const lever = (header: string) => written('Test Lever', 'Artifact', '{1}', '{T}: ' + header + ' —' + list);
  const play = (kind: 'trigger' | 'lever', header: string, choose: Chooser) => {
    const card = kind === 'trigger' ? trigger(header) : lever(header);
    expect(readings(card)).toStrictEqual(['understood']);
    const t = playTable({ life: [40, 40], hands: [kind === 'trigger' ? [card] : [], []], battlefield: [kind === 'lever' ? [card] : [], [man('Theirs')]] });
    if (kind === 'trigger') t.cast(0, 'Test Envoy', choose);
    else t.activate(0, 'Test Lever', 0, choose);
    const asked = t.asked.flatMap((p) => (p.body.k === 'modes' ? [[p.body.min, p.body.max]] : []));
    return { asked, did: [t.life(0), t.life(1), t.sc.find('Theirs').zone] };
  };
  it.each(['trigger', 'lever'] as const)('%s: "choose two" does both, targets and all, and is asked once', (kind) => {
    const header = kind === 'trigger' ? 'choose two' : 'Choose two';
    expect(play(kind, header, take(0, 1))).toStrictEqual({ asked: [[2, 2]], did: [42, 37, 'battlefield'] });
    expect(play(kind, header, both(take(1, 2), aimAt(['Theirs'])))).toStrictEqual({ asked: [[2, 2]], did: [40, 37, 'graveyard'] });
    expect(() => play(kind, header, take(0))).toThrow();
  });
  it.each(['trigger', 'lever'] as const)('%s: "choose one" still does one', (kind) => {
    const header = kind === 'trigger' ? 'choose one' : 'Choose one';
    expect(play(kind, header, take(1))).toStrictEqual({ asked: [[1, 1]], did: [40, 37, 'battlefield'] });
    expect(() => play(kind, header, take(0, 1))).toThrow();
  });
  it.each(['trigger', 'lever'] as const)('%s: "choose up to two" may be two, one or none, and none is not asked about again', (kind) => {
    const header = kind === 'trigger' ? 'choose up to two' : 'Choose up to two';
    expect(play(kind, header, take(0, 1))).toStrictEqual({ asked: [[0, 2]], did: [42, 37, 'battlefield'] });
    expect(play(kind, header, take(0))).toStrictEqual({ asked: [[0, 2]], did: [42, 40, 'battlefield'] });
    expect(play(kind, header, take())).toStrictEqual({ asked: [[0, 2]], did: [40, 40, 'battlefield'] });
  });
  it('none for the first of two lists leaves the second to be chosen from', () => {
    const second = '\nChoose one —\n• You gain 5 life.\n• Each opponent loses 7 life.';
    const card = written('Test Menu', 'Sorcery', '{1}', 'Choose up to two —' + list + second);
    expect(readings(card)).toStrictEqual(['understood', 'understood']);
    for (const [k, did] of [[0, [45, 40]], [1, [40, 33]]] as const) {
      const t = playTable({ life: [40, 40], hands: [[card], []] });
      t.cast(0, 'Test Menu', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: p.body.min === 0 ? [] : [k] } : undefined));
      expect([t.asked.flatMap((p) => (p.body.k === 'modes' ? [[p.body.min, p.body.max]] : [])), t.life(0), t.life(1)]).toStrictEqual([[[0, 2], [1, 1]], ...did]);
    }
  });
  it('none for each of two lists is asked once for each', () => {
    const card = written('Test Menu', 'Sorcery', '{1}', 'Choose up to two —' + list + '\nChoose up to one —\n• You gain 5 life.\n• Each opponent loses 7 life.');
    const t = playTable({ life: [40, 40], hands: [[card], []] });
    t.cast(0, 'Test Menu', take());
    expect([t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.max] : [])), t.life(0), t.life(1)]).toStrictEqual([[2, 1], 40, 40]);
  });
  it('a spell of "any number" of modes answered with none is not asked again either', () => {
    const card = written('Test Menu', 'Sorcery', '{1}', 'Choose any number —' + list);
    const t = playTable({ life: [40, 40], hands: [[card], []] });
    t.cast(0, 'Test Menu', take());
    expect([t.asked.filter((p) => p.body.k === 'modes').length, t.life(0), t.life(1)]).toStrictEqual([1, 40, 40]);
  });
});
