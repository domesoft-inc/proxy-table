// The turn's log and the limits of a turn, played: invented cards written as text, compiled, and
// carried out by engine.apply. Each wording is played in both directions, and each count through
// a second turn, where it must have started again (CR 603.2h, 603.4, 608.2c, 608.2h, 700.2).
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './engine.js';
import { readTurnLog } from './state.js';
import { aimAt, fight, playTable, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const c = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(readings(c), name + ': ' + text).toStrictEqual(readings(c).map(() => 'understood'));
  if (text !== '') expect(c.extra.length, name).toBeGreaterThan(0);
  return c;
};
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = card('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ox = card('Test Ox', 'Creature — Ox', '{3}{G}', '', '5/5');
const knight = card('Test Knight', 'Creature — Human Warrior', '{1}{W}', '', '2/2');
const bolt = card('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const insight = card('Test Insight', 'Instant', '{U}', 'Draw a card.');
const filler = Array.from({ length: 12 }, (_, i) => again(cub, 'Filler ' + i));
const tokens = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
const counters = (t: PlayTable, name: string): number => t.sc.find(name).counters['+1/+1'] ?? 0;

/** Takes defaults and passes until done says so. */
const until = (t: PlayTable, done: () => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 600 && !done(); i++) {
    const waiting = waitingOn(t.sc.state)[0];
    if (!waiting) return;
    const fallback = defaultAnswer(t.sc.state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('until: no default for seat ' + waiting.seat);
    if (fallback.t !== 'answer') { t.d.act(waiting.seat, fallback); continue; }
    const prompt = t.sc.state.pending?.prompts.find((p) => p.id === fallback.prompt);
    if (!prompt) throw new Error('until: the prompt is gone');
    t.asked.push(prompt);
    t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? fallback.answer });
  }
};
/** The turn that is being played, to its end. */
const endTurn = (t: PlayTable, choose?: Chooser): void => {
  const n = t.sc.state.turn.number;
  until(t, () => t.sc.state.turn.number !== n, choose);
};
/** On to the first main phase of the next turn of a seat, with an empty stack. */
const mainOf = (t: PlayTable, seat: number): void => {
  const n = t.sc.state.turn.number;
  until(t, () => t.sc.state.turn.number !== n && t.sc.state.turn.active === seat && t.sc.state.turn.step === 'main1' && t.sc.state.zones.stack.length === 0 && !t.sc.state.pending && t.sc.state.turn.priority === seat);
};

/** Mana of every colour in a seat's pool again (a pool empties as steps end, CR 500.5). */
const refill = (t: PlayTable, seat: number): void => {
  const p = t.sc.state.players[seat];
  if (p) p.pool = [...'WWWUUUBBBRRRGGG'].map((ch) => ({ type: ch as 'W', snow: false, source: null, restriction: null }));
};
const lib = (prefix: string): CardSpec[] => filler.map((c, i) => again(c, prefix + ' ' + i));
const kinds = (t: PlayTable): string[] => t.asked.map((p) => p.body.k);

describe('"This ability triggers only twice each turn" (CR 603.2h)', () => {
  const mourner = card('Test Mourner', 'Enchantment', '{1}{B}', 'Whenever a creature dies, you gain 1 life. This ability triggers only twice each turn.');
  const plain = card('Test Griever', 'Enchantment', '{1}{B}', 'Whenever a creature dies, you gain 1 life.');
  const sweep = card('Test Sweep', 'Sorcery', '{2}{B}', 'Destroy all creatures.');

  it('reads the limit and nothing else of the sentence', () => {
    expect(mourner.extra[0]).toMatchObject({ kind: 'triggered', limit: { perTurn: 2 } });
    expect(plain.extra[0]).not.toHaveProperty('limit');
  });

  it('three creatures die at once: two triggers with the limit, three without', () => {
    const limited = playTable({ hands: [[sweep], []], battlefield: [[mourner, bear, cub], [knight]] });
    limited.cast(0, 'Test Sweep');
    expect(limited.life(0)).toBe(42);
    const free = playTable({ hands: [[sweep], []], battlefield: [[plain, bear, cub], [knight]] });
    free.cast(0, 'Test Sweep');
    expect(free.life(0)).toBe(43);
  });

  it('a source that dies with the others is still limited (it saw them leave, CR 603.10a)', () => {
    const ghoul = card('Test Ghoul', 'Creature — Zombie', '{2}{B}', 'Whenever a creature dies, you gain 1 life. This ability triggers only twice each turn.', '2/2');
    const t = playTable({ hands: [[sweep], []], battlefield: [[ghoul, bear, cub], [knight]] });
    t.cast(0, 'Test Sweep');
    expect(t.life(0)).toBe(42);
  });

  it('the count starts again with the next turn', () => {
    const t = playTable({ hands: [[bolt, again(bolt, 'Bolt B'), again(bolt, 'Bolt C'), again(bolt, 'Bolt D')], []], libraries: [lib('Mine'), lib('Theirs')],
      battlefield: [[mourner], [bear, cub, knight, again(bear, 'Late Bear')]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Bear']));
    t.cast(0, 'Bolt B', aimAt(['Test Cub']));
    t.cast(0, 'Bolt C', aimAt(['Test Knight']));
    expect(t.life(0)).toBe(42);
    mainOf(t, 0);
    refill(t, 0);
    t.cast(0, 'Bolt D', aimAt(['Late Bear']));
    expect(t.life(0)).toBe(43);
  });
});

describe('"For each opponent, this ability triggers only once each turn" (CR 603.2h)', () => {
  const toll = card('Test Tollkeeper', 'Enchantment', '{1}{W}', 'Whenever an opponent casts a spell, you gain 1 life. For each opponent, this ability triggers only once each turn.');

  it('once for each opponent, however many spells each casts; again next turn', () => {
    expect(toll.extra[0]).toMatchObject({ limit: { perTurn: 1, perOpponent: true } });
    const t = playTable({ players: 3, battlefield: [[toll], [], []], libraries: [lib('A'), lib('B'), lib('C')],
      hands: [[], [insight, again(insight, 'Insight B'), again(insight, 'Insight D')], [again(insight, 'Insight C')]] });
    t.d.pass(0);
    t.cast(1, 'Test Insight');
    expect(t.life(0)).toBe(41);
    until(t, () => t.sc.state.turn.priority === 1 && t.sc.state.zones.stack.length === 0);
    t.cast(1, 'Insight B');
    expect(t.life(0)).toBe(41);
    until(t, () => t.sc.state.turn.priority === 2 && t.sc.state.zones.stack.length === 0);
    t.cast(2, 'Insight C');
    expect(t.life(0)).toBe(42);
    mainOf(t, 1);
    refill(t, 1);
    t.cast(1, 'Insight D');
    expect(t.life(0)).toBe(43);
  });
});

describe('"if its mana value is less than the toughness of the equipped creature" (CR 603.4, 202.3)', () => {
  const breaker = card('Test Breaker', 'Artifact — Equipment', '{2}', 'Whenever an opponent casts a spell, if its mana value is less than the toughness of the equipped creature, counter that spell. For each opponent, this ability triggers only once each turn.');
  const blast = card('Test Blast', 'Instant', '{3}{R}{R}', 'Test Blast deals 5 damage to target player.');
  const table = (): PlayTable => playTable({ battlefield: [[bear, placed(breaker, { attachedTo: 'Test Bear' })], []], hands: [[], [bolt, again(bolt, 'Bolt B'), blast]], turn: { active: 1, priority: 1 } });

  it('a spell of lesser mana value is countered, and only the first of that opponent each turn', () => {
    const t = table();
    const first = t.cast(1, 'Test Bolt', aimAt([0]));
    expect(first.filter((e) => e.e.k === 'countered')).toHaveLength(1);
    expect(t.life(0)).toBe(40);
    refill(t, 1);
    const second = t.cast(1, 'Bolt B', aimAt([0]));
    expect(second.filter((e) => e.e.k === 'countered')).toHaveLength(0);
    expect(t.life(0)).toBe(37);
  });

  it('a spell of greater mana value does not trigger it, and does not use up the turn', () => {
    const t = table();
    refill(t, 1);
    t.sc.state.players[1]!.pool.push(...[...'RRRRR'].map((ch) => ({ type: ch as 'R', snow: false, source: null, restriction: null })));
    const big = t.cast(1, 'Test Blast', aimAt([0]));
    expect(big.filter((e) => e.e.k === 'trigger')).toHaveLength(0);
    expect(t.life(0)).toBe(35);
    refill(t, 1);
    const small = t.cast(1, 'Test Bolt', aimAt([0]));
    expect(small.filter((e) => e.e.k === 'countered')).toHaveLength(1);
  });
});

describe('"When you draw your first card each turn" (CR 603.2h, 121.1)', () => {
  const scholar = card('Test Scholar', 'Enchantment', '{1}{U}', 'When you draw your first card each turn, draw an additional card.');
  const study = card('Test Study', 'Sorcery', '{2}{U}', 'Draw two cards.');

  it('the first card of the turn brings another; the second and third do not', () => {
    expect(scholar.extra[0]).toMatchObject({ kind: 'triggered', when: { ev: 'draws', whose: 'your', nth: 1 } });
    const t = playTable({ battlefield: [[scholar], []], hands: [[insight, again(insight, 'Insight B')], []], libraries: [lib('Mine'), lib('Theirs')] });
    t.cast(0, 'Test Insight');
    // Insight left the hand; two cards came.
    expect(t.hand(0)).toHaveLength(1 + 2);
    t.cast(0, 'Insight B');
    expect(t.hand(0)).toHaveLength(2 + 1);
  });

  it('two cards drawn at once as the first draw trigger it once', () => {
    const t = playTable({ battlefield: [[scholar], []], hands: [[study], []], libraries: [lib('Mine'), lib('Theirs')] });
    const events = t.cast(0, 'Test Study');
    expect(events.filter((e) => e.e.k === 'trigger')).toHaveLength(1);
    expect(t.hand(0)).toHaveLength(3);
  });

  it("an opponent's first card is not yours, and the next turn's first card counts again", () => {
    const t = playTable({ battlefield: [[scholar], []], hands: [[insight], [again(insight, 'Their Insight')]], libraries: [lib('Mine'), lib('Theirs')] });
    t.cast(0, 'Test Insight');
    expect(t.hand(0)).toHaveLength(2);
    // Seat 1's turn: its draw step is not seat 0's draw.
    mainOf(t, 1);
    expect(t.hand(0)).toHaveLength(2);
    // Seat 0's next turn: the card of the draw step is the first of that turn.
    mainOf(t, 0);
    expect(t.hand(0)).toHaveLength(4);
    expect(readTurnLog(t.sc.state)?.cardsDrawn).toStrictEqual([2, 0]);
  });
});

describe('"loses life for the first time during each of their turns" (CR 603.2h, 119.3)', () => {
  const leech = card('Test Leech', 'Enchantment', '{1}{B}', 'Whenever an opponent loses life for the first time during each of their turns, you gain 2 life.');

  it('only in that opponent\'s own turn, and only the first time', () => {
    expect(leech.extra[0]).toMatchObject({ when: { ev: 'losesLife', whose: 'opponent', nth: 1, turn: 'theirs' } });
    const mine = playTable({ battlefield: [[leech], []], hands: [[bolt], []] });
    mine.cast(0, 'Test Bolt', aimAt([1]));
    expect(mine.life(0)).toBe(40);
    const theirs = playTable({ battlefield: [[leech], []], hands: [[bolt, again(bolt, 'Bolt B')], []], turn: { active: 1, priority: 0 } });
    theirs.cast(0, 'Test Bolt', aimAt([1]));
    expect(theirs.life(0)).toBe(42);
    until(theirs, () => theirs.sc.state.turn.priority === 0 && theirs.sc.state.zones.stack.length === 0);
    refill(theirs, 0);
    theirs.cast(0, 'Bolt B', aimAt([1]));
    expect([theirs.life(0), theirs.life(1)]).toStrictEqual([42, 34]);
  });
});

describe('"if this is the second time this ability has resolved this turn" (CR 608.2h)', () => {
  const herald = card('Test Herald', 'Enchantment', '{2}{G}', 'Whenever another creature you control enters, put a +1/+1 counter on target creature you control. If this is the second time this ability has resolved this turn, put a +1/+1 counter on each creature you control and draw a card instead.');

  it('the first and third resolutions do the small thing, the second the large one; next turn starts again', () => {
    const t = playTable({ battlefield: [[herald, ox], []], libraries: [lib('Mine'), lib('Theirs')],
      hands: [[bear, cub, knight, again(bear, 'Late Bear')], []] });
    t.cast(0, 'Test Bear', aimAt(['Test Ox']));
    expect([counters(t, 'Test Ox'), counters(t, 'Test Bear'), t.hand(0).length]).toStrictEqual([1, 0, 3]);
    refill(t, 0);
    t.cast(0, 'Test Cub', aimAt(['Test Ox']));
    // Each creature, and a card.
    expect([counters(t, 'Test Ox'), counters(t, 'Test Bear'), counters(t, 'Test Cub'), t.hand(0).length]).toStrictEqual([2, 1, 1, 3]);
    refill(t, 0);
    t.cast(0, 'Test Knight', aimAt(['Test Ox']));
    expect([counters(t, 'Test Ox'), counters(t, 'Test Bear'), t.hand(0).length]).toStrictEqual([3, 1, 2]);
    mainOf(t, 0);
    refill(t, 0);
    t.cast(0, 'Late Bear', aimAt(['Test Ox']));
    expect([counters(t, 'Test Ox'), counters(t, 'Test Bear')]).toStrictEqual([4, 1]);
  });

  it('without "this turn" the words are not read: over which time is not said', () => {
    const vague = written('Test Usher', 'Enchantment', '{2}{G}', 'Whenever another creature you control enters, put a +1/+1 counter on target creature you control. If this is the second time this ability resolves, put a +1/+1 counter on each creature you control and draw a card instead.');
    expect(readings(vague)).toStrictEqual(['none']);
  });
});

describe('"if you sacrificed two or more artifacts this turn, ... Otherwise, ..." (CR 608.2c, 701.21)', () => {
  const reveler = card('Test Reveler', 'Creature — Human', '{2}{B}', "At the beginning of your end step, if you sacrificed two or more artifacts this turn, draw a card and each opponent loses 2 life. Otherwise, tap each creature you control, they don't untap during your next untap step.", '2/2');
  const trinket = card('Test Trinket', 'Artifact', '{1}', 'Sacrifice Test Trinket: You gain 1 life.');
  const snack = card('Test Snack', 'Enchantment', '{1}', 'Sacrifice Test Snack: You gain 1 life.');
  const table = (things: CardSpec[]): PlayTable => playTable({ battlefield: [[reveler, bear, ...things], []], libraries: [lib('Mine'), lib('Theirs')] });

  it('is one ability that does one thing or the other, not an intervening "if"', () => {
    expect(reveler.extra[0]).toMatchObject({ kind: 'triggered', effect: { steps: [{ op: 'if', cond: { c: 'happened', what: 'sacrificed', of: 'artifact', n: ['>=', 2] } }] } });
    expect(reveler.extra[0]).not.toHaveProperty('ifCond');
  });

  it('two artifacts sacrificed: the card and the life', () => {
    const t = table([trinket, again(trinket, 'Trinket B')]);
    t.activate(0, 'Test Trinket', 0);
    t.activate(0, 'Trinket B', 0);
    endTurn(t);
    expect([t.hand(0).length, t.life(1), t.sc.find('Test Bear').status.tapped]).toStrictEqual([1, 38, false]);
  });

  it('one artifact and one enchantment: the creatures are tapped and stay so through the next untap step', () => {
    const t = table([trinket, snack]);
    t.activate(0, 'Test Trinket', 0);
    t.activate(0, 'Test Snack', 0);
    endTurn(t);
    expect([t.hand(0).length, t.life(1), t.sc.find('Test Bear').status.tapped, t.sc.find('Test Reveler').status.tapped]).toStrictEqual([0, 40, true, true]);
    mainOf(t, 0);
    expect(t.sc.find('Test Bear').status.tapped).toBe(true);
    // That turn nothing was sacrificed: the count of the turn before is gone.
    expect(readTurnLog(t.sc.state)?.sacrificed).toBeUndefined();
  });
});

describe('"if ~ dealt combat damage to a player this turn" (CR 510.2)', () => {
  const striker = card('Test Striker', 'Creature — Human', '{1}{R}', 'At the beginning of your end step, if Test Striker dealt combat damage to a player this turn, put a +1/+1 counter on Test Striker. Otherwise, remove all +1/+1 counters from Test Striker.', '2/2');

  it('it connected: a counter; it stayed home, or was blocked: the counters go', () => {
    const hit = playTable({ battlefield: [[placed(striker, { counters: { '+1/+1': 2 } })], []], libraries: [lib('Mine'), lib('Theirs')] });
    fight(hit, [['Test Striker', 1]]);
    endTurn(hit);
    expect(counters(hit, 'Test Striker')).toBe(3);
    const home = playTable({ battlefield: [[placed(striker, { counters: { '+1/+1': 2 } })], []], libraries: [lib('Mine'), lib('Theirs')] });
    endTurn(home);
    expect(counters(home, 'Test Striker')).toBe(0);
    const blocked = playTable({ battlefield: [[placed(striker, { counters: { '+1/+1': 2 } })], [ox]], libraries: [lib('Mine'), lib('Theirs')] });
    fight(blocked, [['Test Striker', 1]], [['Test Ox', 'Test Striker']]);
    endTurn(blocked);
    expect(counters(blocked, 'Test Striker')).toBe(0);
  });

  it('the turn after, the damage of the turn before does not count', () => {
    const t = playTable({ battlefield: [[striker], []], libraries: [lib('Mine'), lib('Theirs')] });
    fight(t, [['Test Striker', 1]]);
    endTurn(t);
    expect(counters(t, 'Test Striker')).toBe(1);
    mainOf(t, 0);
    endTurn(t);
    expect(counters(t, 'Test Striker')).toBe(0);
  });
});

describe('"if a Warrior you control dealt combat damage to a player this turn, ... that player ..." (CR 603.4, 510.2)', () => {
  const agent = card('Test Agent', 'Enchantment', '{2}{R}', 'At the beginning of your end step, if a Warrior creature you control dealt combat damage to a player this turn, goad target creature that player controls and draw a card.');
  const squire = again(knight, 'Test Squire');
  const table = (): PlayTable => playTable({ players: 3, battlefield: [[agent, knight, squire, bear], [cub], [ox]], libraries: [lib('A'), lib('B'), lib('C')] });

  it('one player was dealt it: the target is a creature of that player', () => {
    const t = table();
    fight(t, [['Test Knight', 2]]);
    const offered: string[][] = [];
    endTurn(t, (p, table) => { if (p.body.k === 'targets') offered.push(table.names(p.body.legal.flat().flatMap((x) => ('obj' in x ? [x.obj] : [])))); return undefined; });
    // One creature of that player: nothing to choose, and no creature of the other opponent or of your own was offered.
    expect(offered).toStrictEqual([]);
    expect(t.hand(0)).toHaveLength(1);
    expect(kinds(t)).not.toContain('resolveByHand');
    expect(t.sc.state.ruleEffects.map((r) => [r.rule, t.names(r.objs)])).toStrictEqual([['mustAttack', ['Test Ox']]]);
  });

  it('a creature that is no Warrior dealt it: nothing triggers', () => {
    const t = table();
    fight(t, [['Test Bear', 2]]);
    endTurn(t);
    expect(t.hand(0)).toHaveLength(0);
  });

  it('two players were dealt it: who "that player" is is the controller\'s to say, by hand', () => {
    const t = table();
    fight(t, [['Test Knight', 2], ['Test Squire', 1]], []);
    endTurn(t);
    expect(kinds(t)).toContain('resolveByHand');
    expect(t.hand(0)).toHaveLength(0);
  });
});

describe('"Activate only if equipped creature dealt combat damage this turn" (CR 602.5b)', () => {
  const guard = card('Test Mouthpiece', 'Artifact — Equipment', '{1}', '{1}, Sacrifice Test Mouthpiece: Test Mouthpiece deals 2 damage to each opponent. Activate only if equipped creature dealt combat damage this turn.');

  it('refused before the creature connects, allowed after', () => {
    const t = playTable({ battlefield: [[bear, placed(guard, { attachedTo: 'Test Bear' })], []] });
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Mouthpiece'), ability: 0 })).toBeTypeOf('string');
    fight(t, [['Test Bear', 1]]);
    refill(t, 0);
    t.activate(0, 'Test Mouthpiece', 0);
    expect(t.life(1)).toBe(40 - 2 - 2);
  });

  it('the creature died in the fight: the Equipment is attached to nothing, and the ability stays shut', () => {
    const t = playTable({ battlefield: [[bear, placed(guard, { attachedTo: 'Test Bear' })], [ox]] });
    fight(t, [['Test Bear', 1]], [['Test Ox', 'Test Bear']]);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Mouthpiece'), ability: 0 })).toBeTypeOf('string');
  });
});

describe('"if ~ was blocking or blocked this turn, destroy all creatures blocking or blocked by ~" (CR 509.1, 608.2h)', () => {
  const martyr = card('Test Martyr', 'Creature — Human', '{W}', 'When Test Martyr dies, if Test Martyr was blocking or blocked this turn, destroy all creatures blocking or blocked by Test Martyr.', '1/1');

  it('it attacked, was blocked and died: its blocker is destroyed', () => {
    const t = playTable({ battlefield: [[martyr], [ox, bear]] });
    fight(t, [['Test Martyr', 1]], [['Test Ox', 'Test Martyr']]);
    expect([t.sc.find('Test Martyr').zone, t.sc.find('Test Ox').zone, t.sc.find('Test Bear').zone]).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
    expect(kinds(t)).not.toContain('resolveByHand');
  });

  it('"it" for the card itself is the same creature', () => {
    const pyre = card('Test Pyre', 'Creature — Human', '{W}', 'When Test Pyre dies, destroy all creatures blocking or blocked by it.', '1/1');
    const t = playTable({ battlefield: [[pyre], [ox, bear]] });
    fight(t, [['Test Pyre', 1]], [['Test Ox', 'Test Pyre']]);
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Bear').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });

  it('it blocked and died: the attacker it blocked is destroyed', () => {
    const t = playTable({ battlefield: [[ox, bear], [martyr]] });
    fight(t, [['Test Ox', 1], ['Test Bear', 1]], [['Test Martyr', 'Test Ox']]);
    expect([t.sc.find('Test Martyr').zone, t.sc.find('Test Ox').zone, t.sc.find('Test Bear').zone]).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
  });

  it('it died outside combat: the ability does not trigger', () => {
    const t = playTable({ battlefield: [[martyr], [ox]], hands: [[bolt], []] });
    const events = t.cast(0, 'Test Bolt', aimAt(['Test Martyr']));
    expect(events.filter((e) => e.e.k === 'trigger')).toHaveLength(0);
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
  });
});

describe('"If it entered the battlefield this turn, ... instead" (CR 400.7, 608.2c)', () => {
  const eject = card('Test Eject', 'Instant', '{1}{U}', "Return target nonland permanent to its owner's hand. If it entered the battlefield this turn, put it on top of its owner's library instead.");

  it('a permanent that was there before goes to hand; one that entered this turn goes on top of the library', () => {
    const old = playTable({ battlefield: [[], [bear]], hands: [[eject], []] });
    old.cast(0, 'Test Eject', aimAt(['Test Bear']));
    expect(old.sc.find('Test Bear').zone).toBe('hand');
    const fresh = playTable({ hands: [[eject, bear], []], libraries: [lib('Mine'), lib('Theirs')] });
    fresh.cast(0, 'Test Bear');
    refill(fresh, 0);
    fresh.cast(0, 'Test Eject', aimAt(['Test Bear']));
    expect(fresh.sc.find('Test Bear').zone).toBe('library');
    expect(fresh.sc.state.zones.library[0]?.at(-1)).toBe(fresh.sc.id('Test Bear'));
  });

  it('a turn later it is no longer new', () => {
    const t = playTable({ hands: [[eject, bear], []], libraries: [lib('Mine'), lib('Theirs')] });
    t.cast(0, 'Test Bear');
    mainOf(t, 0);
    refill(t, 0);
    t.cast(0, 'Test Eject', aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').zone).toBe('hand');
  });
});

describe('"Choose one that hasn\'t been chosen this turn" (CR 700.2)', () => {
  const wing = card('Test Wing', 'Artifact', '{2}', "{1}: Choose one that hasn't been chosen this turn —\n• You gain 2 life.\n• Each opponent loses 1 life.");
  const mode = (m: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [m] } : undefined);

  it('each mode once a turn, then the ability cannot be activated; next turn both are open again', () => {
    expect(wing.extra[0]).toMatchObject({ kind: 'activated', effect: { steps: [{ op: 'modal', unchosenThisTurn: true }] } });
    const t = playTable({ battlefield: [[wing], []], libraries: [lib('Mine'), lib('Theirs')] });
    t.activate(0, 'Test Wing', 0, mode(1));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 39]);
    // The same mode again is refused; the prompt says why it is not there.
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Wing'), ability: 0 });
    const prompt = t.sc.state.pending?.prompts[0];
    expect(prompt?.body.k === 'modes' ? prompt.body.texts[1] : '').toContain('already chosen this turn');
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt?.id as string, answer: { k: 'modes', modes: [1] } })).toBeTypeOf('string');
    // The suggestion is the mode that is left.
    t.settle();
    expect([t.life(0), t.life(1)]).toStrictEqual([42, 39]);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Wing'), ability: 0 })).toBeTypeOf('string');
    mainOf(t, 0);
    refill(t, 0);
    t.activate(0, 'Test Wing', 0, mode(1));
    expect(t.life(1)).toBe(38);
  });

  it('without "this turn" the header is not read', () => {
    const vague = written('Test Fin', 'Artifact', '{2}', "{1}: Choose one that hasn't been chosen —\n• You gain 2 life.\n• Each opponent loses 1 life.");
    expect(readings(vague)).not.toStrictEqual(['understood']);
  });
});

describe('what the resolving effect itself did counts (CR 608.2h)', () => {
  const cram = card('Test Cram', 'Sorcery', '{1}{U}', "Draw a card. If you've drawn three or more cards this turn, you gain 5 life.");
  const study = card('Test Study', 'Sorcery', '{2}{U}', 'Draw two cards.');

  it('the card it draws is the third: the life is gained; with one card before it, it is not', () => {
    const third = playTable({ hands: [[study, cram], []], libraries: [lib('Mine'), lib('Theirs')] });
    third.cast(0, 'Test Study');
    refill(third, 0);
    third.cast(0, 'Test Cram');
    expect(third.life(0)).toBe(45);
    const second = playTable({ hands: [[insight, cram], []], libraries: [lib('Mine'), lib('Theirs')] });
    second.cast(0, 'Test Insight');
    refill(second, 0);
    second.cast(0, 'Test Cram');
    expect(second.life(0)).toBe(40);
    expect(readTurnLog(second.sc.state)?.cardsDrawn).toStrictEqual([2, 0]);
  });

  it('"the number of cards you drew this turn" is an amount', () => {
    const tally = card('Test Tally', 'Sorcery', '{1}{W}', 'You gain life equal to the number of cards you drew this turn.');
    const t = playTable({ hands: [[study, tally], []], libraries: [lib('Mine'), lib('Theirs')] });
    t.cast(0, 'Test Study');
    refill(t, 0);
    t.cast(0, 'Test Tally');
    expect(t.life(0)).toBe(42);
  });
});

describe('"if you\'ve cast two or more spells this turn or dealt 5 or more damage to opponents this turn" (CR 603.4, 120.3)', () => {
  const clock = card('Test Clockwork', 'Enchantment', '{2}{R}', "At the beginning of your end step, if you've cast two or more spells this turn or dealt 5 or more damage to opponents this turn, create a Treasure token.");
  const table = (hand: CardSpec[], field: CardSpec[] = []): PlayTable => playTable({ battlefield: [[clock, ...field], []], hands: [hand, []], libraries: [lib('Mine'), lib('Theirs')] });

  it('two spells are enough, whatever damage they deal', () => {
    const t = table([insight, again(insight, 'Insight B')]);
    t.cast(0, 'Test Insight');
    refill(t, 0);
    t.cast(0, 'Insight B');
    endTurn(t);
    expect(tokens(t, 'Treasure')).toBe(1);
  });

  it('5 damage to an opponent from a creature is enough, with no spell cast', () => {
    const t = table([], [ox]);
    fight(t, [['Test Ox', 1]]);
    endTurn(t);
    expect(tokens(t, 'Treasure')).toBe(1);
  });

  it('one spell and 3 damage are not; nor is 5 damage to yourself', () => {
    const t = table([bolt]);
    t.cast(0, 'Test Bolt', aimAt([1]));
    endTurn(t);
    expect(tokens(t, 'Treasure')).toBe(0);
    const scald = card('Test Scald', 'Sorcery', '{R}', 'Test Scald deals 5 damage to target player.');
    const own = table([scald]);
    own.cast(0, 'Test Scald', aimAt([0]));
    expect(own.life(0)).toBe(35);
    endTurn(own);
    expect(tokens(own, 'Treasure')).toBe(0);
  });

  it('a spell that has left the stack is still the dealer of its damage', () => {
    const blast = card('Test Blast', 'Sorcery', '{3}{R}{R}', 'Test Blast deals 5 damage to target opponent.');
    const t = table([blast]);
    t.sc.state.players[0]!.pool.push(...[...'RRRRR'].map((ch) => ({ type: ch as 'R', snow: false, source: null, restriction: null })));
    t.cast(0, 'Test Blast', aimAt([1]));
    expect(readTurnLog(t.sc.state)?.damageToPlayers).toStrictEqual([[0, 5], [0, 0]]);
    endTurn(t);
    expect(tokens(t, 'Treasure')).toBe(1);
  });
});

describe('"if an opponent was dealt 3 or more damage this turn" (CR 120.3)', () => {
  const vulture = card('Test Vulture', 'Enchantment', '{1}{B}', 'At the beginning of your end step, if an opponent was dealt 3 or more damage this turn, draw a card.');

  it('3 damage to one opponent: a card; 2 to each of two: none', () => {
    const three = playTable({ players: 3, battlefield: [[vulture], [], []], hands: [[bolt], [], []], libraries: [lib('A'), lib('B'), lib('C')] });
    three.cast(0, 'Test Bolt', aimAt([2]));
    endTurn(three);
    expect(three.hand(0)).toHaveLength(1);
    const spread = playTable({ players: 3, battlefield: [[vulture, bear, again(bear, 'Bear B')], [], []], libraries: [lib('A'), lib('B'), lib('C')] });
    fight(spread, [['Test Bear', 1], ['Bear B', 2]]);
    endTurn(spread);
    expect(spread.hand(0)).toHaveLength(0);
  });
});
