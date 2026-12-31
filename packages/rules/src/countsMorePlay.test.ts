// More that costs, sizes, counters and alternative costs count or ask for (text/grammar/countsMore.ts), read from
// invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countersOf, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, commander, creature, instant, placed } from './testing/scenario.js';

const conf = (text: string, type = 'Enchantment', pt?: string): string[] => readings(written('Test Notion', type, '{4}', text, pt ? { pt } : {}));
const bear = (name = 'Test Bear', cost = '{G}', sub = 'Bear') => creature(name, cost, 2, 2, { subtypes: [sub] });
const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
/** Whether seat 0 can cast the card with exactly this mana. */
const castWith = (mana: string, card: ReturnType<typeof readCard>, more: Parameters<typeof playTable>[0] = {}): boolean => {
  const t = playTable({ ...more, hands: [[card], []], pools: [mana, ''] });
  return !refused(() => t.put(0, card.card.name));
};

describe('reading', () => {
  it.each([
    "Test Notion's power and toughness are each equal to the total number of cards in all players' hands.",
    "Test Notion's power and toughness are each equal to the number of permanents you control that are Spirits and/or enchantments.",
    "Test Notion's power and toughness are each equal to the number of fade counters on it.",
    'This creature enters with a +1/+1 counter on it for each +1/+1 counter among other creatures you control.',
    "Each other creature you control enters with a number of additional +1/+1 counters on it equal to Test Notion's toughness.",
    'This spell costs {1} less to cast for each opponent who was dealt damage this turn.',
    "This spell costs {2} less to cast for each card you've cycled or discarded this turn.",
    'Spells you cast with mana value 5 or greater cost {1} less to cast and can\'t be countered.',
    "Spells you cast but don't own cost {1} less to cast.",
    'Each spell costs {3} more to cast except during its controller\'s turn.',
  ])('is read: %s', (text) => expect(conf(text, 'Creature — Spirit', '*/*')).toStrictEqual(['understood']));
  it.each([
    "Test Notion's power and toughness are each equal to the total number of cards in all players' hats.",
    "Test Notion's power and toughness are each equal to the number of permanents you control that are sad and/or enchantments.",
    'Each spell costs {3} more to cast except during its owner\'s turn.',
    'Spells you cast cost {1} less to cast and can\'t be copied.',
    "Spells your opponents cast but don't own cost {1} less to cast.",
    'Spells your opponents cast from sideboards cost {2} more to cast.',
    'If three or more creatures are attacking badly, you may pay {U} rather than pay this spell\'s mana cost.',
  ])('is not read: %s', (text) => expect(conf(text, 'Creature — Spirit', '*/*')).toContain('none'));
});

describe('alternative costs by what happened (CR 118.9)', () => {
  const trap = (cond: string) => readCard('Test Snare', 'Instant', '{6}{U}', 'If ' + cond + ", you may pay {U} rather than pay this spell's mana cost.\nDraw a card.");
  it('asks what opponents had enter, all of it of one of them', () => {
    const anytime = readCard('Test Haste', 'Enchantment', '{0}', 'You may cast spells as though they had flash.');
    const card = trap('an opponent had two or more creatures enter the battlefield under their control this turn');
    const play = (n: number, seats: 2 | 3): boolean => {
      const [a, b] = [bear('A', '{0}'), bear('B', '{0}')];
      const t = playTable({ players: seats, turn: { active: 1, priority: 1 }, hands: seats === 2 ? [[card], [a, b]] : [[card], [a], [b]], battlefield: [[], [], ...(seats === 3 ? [[anytime]] : [])], pools: ['U', '', ''].slice(0, seats) });
      if (n > 0) t.cast(1, 'A');
      if (n > 1) { if (seats === 3) t.d.pass(1); t.cast(seats === 3 ? 2 : 1, 'B'); }
      while (t.sc.state.turn.priority !== 0) t.d.pass(t.sc.state.turn.priority!);
      return !refused(() => t.put(0, 'Test Snare'));
    };
    expect([play(0, 2), play(1, 2), play(2, 2), play(2, 3)]).toStrictEqual([false, false, true, false]);
  });
  it('asks for the colour of a spell an opponent cast, not of your own', () => {
    const card = trap('an opponent cast a blue spell this turn');
    const run = (seat: 0 | 1, cost: string): boolean => {
      const spell = instant('Test Spark', cost);
      const t = playTable({ hands: seat === 1 ? [[card], [spell]] : [[card, spell], []], pools: seat === 1 ? ['U', 'UR'] : ['UU', ''] });
      if (seat === 1) t.d.pass(0);
      t.cast(seat, 'Test Spark');
      return !refused(() => t.put(0, 'Test Snare'));
    };
    expect([run(1, '{U}'), run(1, '{R}'), run(0, '{U}')]).toStrictEqual([true, false, false]);
  });
  it('is not offered while nothing attacks', () => {
    expect(castWith('U', trap('a white creature is attacking'))).toBe(false);
    expect(castWith('U', trap('exactly one creature is attacking'))).toBe(false);
  });
});

describe('sizes and counters', () => {
  it('counts every hand, and the counters on itself', () => {
    const many = readCard('Test Host', 'Creature — Spirit', '{G}', "Test Host's power and toughness are each equal to the total number of cards in all players' hands.", '*/*');
    const t = playTable({ battlefield: [[many], []], hands: [[bear('A'), bear('B')], [bear('C')]] });
    expect(size(t, 'Test Host')).toStrictEqual([3, 3]);
    const own = readCard('Test Clock', 'Creature — Spirit', '{G}', "Test Clock's power and toughness are each equal to the number of time counters on it.", '*/*');
    const u = playTable({ battlefield: [[placed(own, { counters: { time: 4 } }), placed(bear(), { counters: { time: 2 } })], []] });
    expect(size(u, 'Test Clock')).toStrictEqual([4, 4]);
  });
  it('counts what is both kinds once', () => {
    const all = readCard('Test Host', 'Creature — Spirit', '{G}', "Test Host's power and toughness are each equal to the number of permanents you control that are Spirits and/or enchantments.", '*/*');
    const t = playTable({ battlefield: [[all, readCard('Test Haunt', 'Enchantment Creature — Spirit', '{W}', '', '1/1'), readCard('Test Rug', 'Enchantment', '{W}', ''), bear()], [readCard('Test Veil', 'Enchantment', '{W}', '')]] });
    expect(size(t, 'Test Host')).toStrictEqual([3, 3]);
  });
  it("puts on what enters as many counters as the other's toughness, not its own", () => {
    const queen = readCard('Test Queen', 'Creature — Elf', '{G}', "Each other creature you control enters with a number of additional +1/+1 counters on it equal to Test Queen's toughness.", '1/3');
    const t = playTable({ battlefield: [[queen], []], hands: [[bear()], [bear('Test Wolf')]] });
    t.cast(0, 'Test Bear');
    expect(countersOf(t, 'Test Bear')).toBe(3);
  });
  it('counts lands that entered this turn, and creatures with counters', () => {
    const future = readCard('Test Colony', 'Enchantment', '{G}', 'Each creature you control enters with an additional +1/+1 counter on it for each land that entered the battlefield under your control this turn.');
    const t = playTable({ battlefield: [[future], []], hands: [[basic('Forest', 'Test Wood'), bear('A'), bear('B')], []] });
    t.cast(0, 'A');
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Wood'), face: 'front' });
    t.cast(0, 'B');
    expect([countersOf(t, 'A'), countersOf(t, 'B')]).toStrictEqual([0, 1]);
    const herald = readCard('Test Herald', 'Creature — Elf', '{G}', 'This creature enters with a +1/+1 counter on it for each other creature you control with a +1/+1 counter on it.', '3/2');
    const u = playTable({ battlefield: [[placed(bear('A'), { counters: { '+1/+1': 2 } }), bear('B')], [placed(bear('C'), { counters: { '+1/+1': 1 } })]], hands: [[herald], []] });
    u.cast(0, 'Test Herald');
    expect(countersOf(u, 'Test Herald')).toBe(1);
  });
});

describe('what spells cost (CR 601.2f)', () => {
  const law = (text: string, pt?: string) => readCard('Test Law', pt ? 'Creature — Elf' : 'Enchantment', '{0}', text, pt);
  const rock = readCard('Test Rock', 'Instant', '{3}', 'Draw a card.');
  it('costs more except in its controller\'s own turn', () => {
    const grid = law("Each spell costs {3} more to cast except during its controller's turn.");
    expect(castWith('CCC', rock, { battlefield: [[], [grid]] })).toBe(true);
    const theirs = (mana: string): boolean => { const t = playTable({ battlefield: [[grid], []], hands: [[], [rock]], pools: ['', mana] }); t.d.pass(0); return !refused(() => t.put(1, 'Test Rock')); };
    expect([theirs('CCC'), theirs('CCCCCC')]).toStrictEqual([false, true]);
  });
  it('costs less by the power of the one that says so', () => {
    expect(castWith('C', rock, { battlefield: [[law("Instant and sorcery spells you cast cost {X} less to cast, where X is Test Law's power.", '2/2')], []] })).toBe(true);
    expect(castWith('C', rock, { battlefield: [[law("Instant and sorcery spells you cast cost {X} less to cast, where X is Test Law's power.", '1/2')], []] })).toBe(false);
  });
  it('keeps from being countered only what it makes cheaper', () => {
    const storm = law("Spells you cast with mana value 5 or greater cost {1} less to cast and can't be countered.");
    const no = readCard('Test Denial', 'Instant', '{0}', 'Counter target spell.');
    const run = (cost: string): string => {
      const t = playTable({ battlefield: [[storm], []], hands: [[bear('Test Bear', cost)], [no]], pools: ['GGGG', ''] });
      t.put(0, 'Test Bear');
      t.d.pass(0);
      t.cast(1, 'Test Denial', aimAt(['Test Bear']));
      return t.sc.find('Test Bear').zone;
    };
    expect([run('{4}{G}'), run('{3}{G}')]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('takes both reductions, each by its own condition', () => {
    const ink = readCard('Test Ink', 'Instant', '{3}', 'This spell costs {1} less to cast if you control an artifact and {1} less to cast if you control an enchantment.\nDraw a card.');
    const art = readCard('Test Cog', 'Artifact', '{0}', '');
    expect([castWith('CC', ink, { battlefield: [[art], []] }), castWith('C', ink, { battlefield: [[art], []] }), castWith('C', ink, { battlefield: [[art, law('')], []] })]).toStrictEqual([true, false, true]);
  });
  it('asks more of spells from a graveyard, of opponents only', () => {
    const toll = law('Spells your opponents cast from graveyards or from exile cost {2} more to cast.');
    const again = readCard('Test Echo', 'Instant', '{1}', 'Draw a card.\nFlashback {1}');
    const run = (mana: string, whose: 0 | 1): boolean => {
      const t = playTable({ battlefield: whose === 0 ? [[toll], []] : [[], [toll]], graveyards: [[again], []], pools: [mana, ''] });
      return !refused(() => t.put(0, 'Test Echo'));
    };
    expect([run('C', 0), run('C', 1), run('CCC', 1)]).toStrictEqual([true, false, true]);
    expect(castWith('C', again, { battlefield: [[], [toll]] })).toBe(true);
  });
  it('costs less only when cast by flashback', () => {
    const vision = readCard('Test Vision', 'Sorcery', '{3}', 'Draw a card.\nFlashback {5}. This spell costs {X} less to cast this way, where X is the greatest mana value of a commander you own on the battlefield or in the command zone.');
    expect(vision.extra.every((a) => a.conf === 'understood')).toBe(true);
    const t = (zone: 'hand' | 'graveyard', mana: string): boolean => {
      const u = playTable({ command: [[commander('Test Chief', '{2}{G}', 2, 2)], []], ...(zone === 'hand' ? { hands: [[vision], []] } : { graveyards: [[vision], []] }), pools: [mana, ''] });
      return !refused(() => u.put(0, 'Test Vision'));
    };
    expect([t('graveyard', 'CC'), t('graveyard', 'C'), t('hand', 'CC'), t('hand', 'CCC')]).toStrictEqual([true, false, false, true]);
  });
});

describe('"at the beginning of the end step" after a keyword line', () => {
  it('is a line of its own, and the creature goes', () => {
    const ball = readCard('Test Flare', 'Creature — Elemental', '{R}', 'Trample, haste\nAt the beginning of the end step, sacrifice this creature.', '6/1');
    expect(ball.extra.map((a) => a.conf)).not.toContain('none');
    const t = playTable({ hands: [[ball], []] });
    t.cast(0, 'Test Flare');
    fight(t, [['Test Flare', 1]]);
    expect(t.sc.state.players[1]!.life).toBe(34);
    for (let i = 0; i < 40 && t.sc.state.turn.active === 0; i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    expect(t.sc.find('Test Flare').zone).toBe('graveyard');
  });
  it('shuffles it into its owner\'s library', () => {
    expect(conf("Flying, haste\nAt the beginning of the end step, this creature's owner shuffles it into their library.", 'Creature — Dragon', '5/2')).not.toContain('none');
    expect(conf("At the beginning of the end step, this creature's owner shuffles it into a library.", 'Creature — Dragon', '5/2')).not.toStrictEqual(['understood']);
  });
});
