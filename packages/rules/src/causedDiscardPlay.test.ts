// "A spell or ability an opponent controls causes you to discard ~" (CR 701.9): who caused a discard,
// the triggers that ask (CR 603.10a) and the card that enters the battlefield instead (CR 614.1a), played.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { compileText } from './text/compile.js';
import { both, pick, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';

const CAUSED = 'a spell or ability an opponent controls causes you to discard';
type Card = ReturnType<typeof written>;
const beast = written('Test Beast', 'Creature — Beast', '{9}', `If ${CAUSED} Test Beast, put it onto the battlefield with two +1/+1 counters on it instead of putting it into your graveyard.`, { pt: '2/2' });
const spite = written('Test Spite', 'Instant', '{9}', `When ${CAUSED} this card, that player loses 5 life.`);
const focus = written('Test Focus', 'Enchantment', '{9}', `Whenever ${CAUSED} a card, you gain 2 life.`);
const twist = readCard('Test Twist', 'Sorcery', '{0}', 'Each player discards a card.');
const mind = readCard('Test Mind', 'Sorcery', '{0}', 'Target opponent discards a card.');
const tax = readCard('Test Tax', 'Sorcery', '{0}', 'Each opponent loses 3 life unless they discard a card.');
const cull = written('Test Cull', 'Artifact', '{0}', 'Discard a card: You gain 1 life.');
const back = readCard('Test Back', 'Sorcery', '{9}', 'Draw a card.');

const table = (hands: Card[][], mine: Card[] = [], theirs: Card[] = []): PlayTable =>
  playTable({ hands, battlefield: [mine, theirs], libraries: [[back, back, back], [back, back, back]] });
const lives = (t: PlayTable): number[] => [t.life(0), t.life(1)];
/** By whom each discard was caused. */
const causers = (t: PlayTable): (number | undefined)[] => t.sc.state.events.flatMap(({ e }) => (e.k === 'zone' && e.cause === 'discard' ? [e.by] : []));

describe('reading', () => {
  it.each([
    `When ${CAUSED} ~, return it to your hand.`,
    `When ${CAUSED} this card, you gain 2 life, and you return this card from your graveyard to your hand at the beginning of the next end step.`,
    `Whenever ${CAUSED} a creature card, draw a card.`,
    `If ${CAUSED} ~, put it onto the battlefield instead of putting it into your graveyard.`,
  ])('%s', (line) => {
    const read = compileText(line);
    expect(read.map((a) => a.conf)).toStrictEqual(['understood']);
    expect(read.map((a) => explainAbility(a)).join(' ')).toContain(CAUSED);
  });

  it.each([
    'When a spell or ability causes you to discard ~, you gain 2 life.',
    'Whenever a spell or ability an opponent controls causes a player to discard a card, you gain 2 life.',
    `Whenever ${CAUSED} cards this turn, return those cards from your graveyard to your hand.`,
    `If ${CAUSED} ~, you may put it onto the battlefield instead of putting it into your graveyard.`,
  ])('not: %s', (line) => {
    expect(readings(written('Test Card', 'Creature — Beast', '{1}', line.replaceAll('~', 'Test Card'), { pt: '1/1' }))).not.toContain('understood');
  });

  it('what comes before ", and you" does not wait for the end step (CR 603.7a)', () => {
    const one = compileText(`When ${CAUSED} this card, you gain 2 life, and you return this card from your graveyard to your hand at the beginning of the next end step.`)[0];
    expect(one?.kind === 'triggered' ? one.effect.steps.map((s) => s.op) : null).toStrictEqual(['gainLife', 'delayed']);
  });
});

describe('the trigger', () => {
  it('is seen from the graveyard, and "that player" is whose spell it was', () => {
    const t = table([[mind], [spite]]);
    t.cast(0, 'Test Mind');
    expect([lives(t), causers(t), t.sc.find('Test Spite').zone]).toStrictEqual([[35, 40], [0], 'graveyard']);
  });

  it("not for one's own spell, a cost of one's own, or what lay in the graveyard already", () => {
    const t = table([[twist, spite], [back]], [cull]);
    t.cast(0, 'Test Twist', pick('Test Spite'));
    expect([lives(t), causers(t)]).toStrictEqual([[40, 40], [0, 0]]);
    const u = table([[spite], []], [cull]);
    u.activate(0, 'Test Cull', 0, pick('Test Spite'));
    expect([lives(u), causers(u)]).toStrictEqual([[41, 40], [undefined]]);
    const again = readCard('Test Mind Again', 'Sorcery', '{0}', 'Target opponent discards a card.');
    const v = table([[mind, again], [spite, back]]);
    v.cast(0, 'Test Mind', pick('Test Spite'));
    v.cast(0, 'Test Mind Again');
    expect(lives(v)).toStrictEqual([35, 40]);
  });

  it('a permanent sees each card discarded so', () => {
    const t = table([[mind], [back]], [], [focus]);
    t.cast(0, 'Test Mind');
    expect(lives(t)).toStrictEqual([40, 42]);
    const u = table([[twist, back], [back]], [focus], []);
    u.cast(0, 'Test Twist', pick('Test Back'));
    expect(lives(u)).toStrictEqual([40, 40]);
  });

  it('counts a card discarded to keep an effect of theirs from happening (decision pending)', () => {
    const t = table([[tax], [spite]]);
    const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    t.cast(0, 'Test Tax', both(yes, (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Spite')(p, x) : undefined)));
    expect([lives(t), causers(t)]).toStrictEqual([[35, 40], [0]]);
  });
});

describe('the card that enters instead', () => {
  it("does with its counters, under its owner's control, and it was discarded all the same", () => {
    const t = table([[mind], [beast]], [], [focus]);
    t.cast(0, 'Test Mind');
    const it_ = t.sc.find('Test Beast');
    expect([it_.zone, it_.controller, it_.counters['+1/+1'], lives(t)]).toStrictEqual(['battlefield', 1, 2, [40, 42]]);
  });

  it("goes to the graveyard for one's own spell or cost", () => {
    const t = table([[twist, beast], [back]]);
    t.cast(0, 'Test Twist', pick('Test Beast'));
    expect(t.sc.find('Test Beast').zone).toBe('graveyard');
    const u = table([[beast], []], [cull]);
    u.activate(0, 'Test Cull', 0, pick('Test Beast'));
    expect(u.sc.find('Test Beast').zone).toBe('graveyard');
  });

  it('with an effect that exiles it instead, its owner says which applies (CR 616.1)', () => {
    const exiler = readCard('Test Void', 'Enchantment', '{0}', "If a card would be put into an opponent's graveyard from anywhere, exile it instead.");
    for (const [choice, zone] of [[/battlefield/, 'battlefield'], [/exiled/, 'exile']] as const) {
      const t = table([[mind], [beast]], [exiler]);
      t.cast(0, 'Test Mind', (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: p.body.options.findIndex((o) => choice.test(o)) } : undefined));
      expect(t.asked.filter((p) => p.body.k === 'replacement').map((p) => p.seat)).toStrictEqual([1]);
      expect(t.sc.find('Test Beast').zone).toBe(zone);
    }
  });
});
