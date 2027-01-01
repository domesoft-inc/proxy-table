// The reader's rule played through engine.apply with invented cards (docs/RULES-ENGINE.md section
// 3.1): a line with unread words does nothing by itself, its cost is paid, and its trigger fires
// only on an event that was read whole; and the events read whole fire exactly when their words say.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { aimAt, fight, playTable, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const triggersOf = (events: readonly GameEvent[]) => events.filter((e) => e.e.k === 'trigger').length;
const byHandTexts = (t: ReturnType<typeof playTable>): string[] => t.asked.flatMap((p) => (p.body.k === 'resolveByHand' ? [p.body.text] : []));
const bear = (name = 'Test Bear') => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const murder = () => written('Test Murder', 'Instant', '{1}{B}', 'Destroy target creature.');
const library = () => [basic('Forest', 'Top 1'), basic('Forest', 'Top 2'), basic('Forest', 'Top 3')];

describe('class 1: nothing of a line runs around its unread part', () => {
  const MOURNER = 'When this creature dies, draw a card if it was frobnicated. Otherwise, each opponent loses 1 life.';
  const mourner = () => written('Test Mourner', 'Creature — Spirit', '{1}{B}', MOURNER, { pt: '1/1' });

  it('"draw a card if it was frobnicated. Otherwise, each opponent loses 1 life": the life is not taken', () => {
    expect(readings(mourner())).toStrictEqual(['none']);
    const t = playTable({ players: 2, hands: [[murder()], []], battlefield: [[mourner()], []], libraries: [library(), []] });
    const events = t.cast(0, 'Test Murder', aimAt(['Test Mourner']));
    expect(t.sc.find('Test Mourner').zone).toBe('graveyard');
    // The event was read: the ability triggers, and the players are shown the whole line.
    expect(triggersOf(events)).toBe(1);
    expect(byHandTexts(t)).toStrictEqual([MOURNER]);
    expect([t.life(0), t.life(1), t.hand(0).length]).toStrictEqual([40, 40, 0]);
  });

  it('a spell with an unread sentence: the creature is not exiled and no target is asked for', () => {
    const PATH = 'Exile target creature. Its controller may frobnicate their library for a basic land card, put that card onto the battlefield tapped, then shuffle.';
    const path = written('Test Path', 'Instant', '{W}', PATH);
    const t = playTable({ players: 2, hands: [[path], []], battlefield: [[], [bear()]] });
    t.cast(0, 'Test Path');
    expect(t.asked.some((p) => p.body.k === 'targets')).toBe(false);
    expect(byHandTexts(t)).toStrictEqual([PATH]);
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    expect(t.sc.find('Test Path').zone).toBe('graveyard');
  });

  it('an activated ability with an unread part: the cost is paid, nothing is drawn', () => {
    const TEXT = '{1}, {T}: Draw a card, then frobnicate the widget.';
    const relic = written('Test Relic', 'Artifact', '{2}', TEXT);
    const t = playTable({ players: 2, battlefield: [[relic], []], libraries: [library(), []] });
    const before = JSON.stringify(t.sc.state.players[0]?.pool);
    t.activate(0, 'Test Relic', 0);
    expect(t.sc.find('Test Relic').status.tapped).toBe(true);
    expect(JSON.stringify(t.sc.state.players[0]?.pool)).not.toBe(before);
    expect(byHandTexts(t)).toStrictEqual([TEXT]);
    expect(t.hand(0).length).toBe(0);
  });
});

describe('class 2: a trigger fires on its whole event only', () => {
  it('"attacks you or a planeswalker you control": not on an attack on somebody else', () => {
    const sentry = written('Test Sentry', 'Enchantment', '{1}{W}', 'Whenever a creature attacks you or a planeswalker you control, you gain 1 life.');
    expect(readings(sentry)).toStrictEqual(['understood']);
    const other = playTable({ players: 3, battlefield: [[bear()], [sentry], []] });
    expect(triggersOf(fight(other, [['Test Bear', 2]]))).toBe(0);
    expect(other.life(1)).toBe(40);
    const you = playTable({ players: 3, battlefield: [[bear()], [sentry], []] });
    expect(triggersOf(fight(you, [['Test Bear', 1]]))).toBe(1);
    expect(you.life(1)).toBe(39);
  });

  it('"deals combat damage to you": not on damage to another player', () => {
    const thorns = written('Test Thorns', 'Enchantment', '{2}{B}', 'Whenever a creature deals combat damage to you, destroy that creature.');
    expect(readings(thorns)).toStrictEqual(['understood']);
    const other = playTable({ players: 3, battlefield: [[bear()], [thorns], []] });
    fight(other, [['Test Bear', 2]]);
    expect([other.sc.find('Test Bear').zone, other.life(2)]).toStrictEqual(['battlefield', 38]);
    const you = playTable({ players: 3, battlefield: [[bear()], [thorns], []] });
    fight(you, [['Test Bear', 1]]);
    expect([you.sc.find('Test Bear').zone, you.life(1)]).toStrictEqual(['graveyard', 38]);
  });

  it('"is put into your graveyard from the battlefield": not when an opponent\'s creature dies', () => {
    const urn = () => written('Test Urn', 'Artifact', '{2}', 'Whenever a creature is put into your graveyard from the battlefield, you gain 1 life.');
    expect(readings(urn())).toStrictEqual(['understood']);
    const theirs = playTable({ players: 2, hands: [[murder()], []], battlefield: [[urn()], [bear('Their Bear')]] });
    expect(triggersOf(theirs.cast(0, 'Test Murder', aimAt(['Their Bear'])))).toBe(0);
    expect(theirs.life(0)).toBe(40);
    const yours = playTable({ players: 2, hands: [[murder()], []], battlefield: [[urn(), bear()], []] });
    expect(triggersOf(yours.cast(0, 'Test Murder', aimAt(['Test Bear'])))).toBe(1);
    expect(yours.life(0)).toBe(41);
  });

  it('"for the first time each turn": once, however often it happens in the turn', () => {
    const font = written('Test Font', 'Enchantment', '{1}{W}', 'Whenever you gain life for the first time each turn, draw a card.');
    expect(readings(font)).toStrictEqual(['understood']);
    const balm = (name: string) => written(name, 'Instant', '{W}', 'You gain 2 life.');
    const t = playTable({ players: 2, hands: [[balm('Test Balm'), balm('Other Balm')], []], battlefield: [[font], []], libraries: [library(), []] });
    expect(triggersOf(t.cast(0, 'Test Balm'))).toBe(1);
    expect(triggersOf(t.cast(0, 'Other Balm'))).toBe(0);
    expect([t.life(0), t.hand(0).length]).toStrictEqual([44, 1]);
  });

  it('counted in the middle of an effect that asks about the turn, each event keeps its own place in the count (CR 608.2h)', () => {
    const play = (trigger: string, spell: string) => {
      const font = written('Test Font', 'Enchantment', '{1}{W}', trigger);
      const balm = written('Test Balm', 'Sorcery', '{W}', spell);
      expect([...readings(font), ...readings(balm)]).toStrictEqual(['understood', 'understood']);
      const t = playTable({ players: 2, hands: [[balm], []], battlefield: [[font], []], libraries: [[...library(), ...library()], []] });
      return [triggersOf(t.cast(0, 'Test Balm')), t.life(0), t.life(1)];
    };
    const drain = 'each opponent loses 3 life.';
    // Two gains, then a question about the turn: the first gain is still the first.
    expect(play('Whenever you gain life for the first time each turn, ' + drain, 'You gain 1 life. You gain 1 life. If you gained life this turn, draw a card.')).toStrictEqual([1, 42, 37]);
    expect(play('Whenever you lose life for the first time each turn, ' + drain, 'You lose 1 life. You lose 1 life. If you lost life this turn, draw a card.')).toStrictEqual([1, 38, 37]);
    // Two draws: only the second of them is the second card.
    expect(play('Whenever you draw your second card each turn, ' + drain, "Draw a card. Draw a card. If you've drawn two or more cards this turn, you gain 5 life.")).toStrictEqual([1, 45, 37]);
  });

  it('abilities apart on one line: the one by hand is shown with its modes', () => {
    const SECOND = 'Whenever a creature dies, choose one —\n• Draw a card.\n• Frobnicate the widget.';
    const grove = written('Test Grove', 'Artifact', '{2}', '{T}: Add {G}. ' + SECOND);
    expect(readings(grove)).toStrictEqual(['understood', 'none']);
    const t = playTable({ players: 2, hands: [[murder()], []], battlefield: [[grove, bear()], []], libraries: [library(), []] });
    expect(triggersOf(t.cast(0, 'Test Murder', aimAt(['Test Bear'])))).toBe(1);
    expect(byHandTexts(t)).toStrictEqual([SECOND]);
  });

  it('"for the first time each turn": not for a card that arrived after the first time', () => {
    const font = written('Test Font', 'Enchantment', '{U}{U}', 'Whenever you gain life for the first time each turn, draw a card.');
    const balm = (name: string) => written(name, 'Instant', '{W}', 'You gain 2 life.');
    const t = playTable({ players: 2, hands: [[balm('Test Balm'), font, balm('Other Balm')], []], libraries: [library(), []] });
    t.cast(0, 'Test Balm');
    t.cast(0, 'Test Font');
    expect(t.sc.find('Test Font').zone).toBe('battlefield');
    expect(triggersOf(t.cast(0, 'Other Balm'))).toBe(0);
    expect([t.life(0), t.hand(0).length]).toStrictEqual([44, 0]);
  });

  it('an event that was not read whole never fires by itself', () => {
    const cabin = written('Test Watcher', 'Enchantment', '{1}{W}', 'Whenever a creature attacks the frobnicated player, you gain 1 life.');
    expect(cabin.extra.map((a) => a.kind)).toStrictEqual(['unread']);
    const t = playTable({ players: 2, battlefield: [[bear()], [cabin]] });
    expect(triggersOf(fight(t, [['Test Bear', 1]]))).toBe(0);
    expect(t.life(1)).toBe(38);
  });
});

describe('class 3: a linked sentence is no ability of its own', () => {
  it('"When you discard a nonland card this way" does not fire on another discard', () => {
    const TEXT = '{T}: Draw a card, then discard a card. When you discard a nonland card this way, put two charge counters on up to one target artifact.';
    const scribe = written('Test Scribe', 'Artifact', '{2}', TEXT);
    expect(scribe.extra.map((a) => [a.kind, a.conf])).toStrictEqual([['activated', 'understood']]);
    const rack = written('Test Rack', 'Sorcery', '{B}', 'Target player discards a card.');
    const t = playTable({ players: 2, hands: [[rack, bear('Spare Bear')], []], battlefield: [[scribe], []] });
    expect(triggersOf(t.cast(0, 'Test Rack', aimAt([0])))).toBe(0);
    expect(t.sc.find('Spare Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Scribe').counters.charge ?? 0).toBe(0);
  });

  it('a pump with a rider: the cost is paid and the line is shown whole', () => {
    const TEXT = '{R}: This creature gets +1/+0 until end of turn. When its toughness becomes 3 this way, it deals 3 damage to any target.';
    const whelp = written('Test Whelp', 'Creature — Lizard', '{1}{R}', TEXT, { pt: '2/2' });
    const t = playTable({ players: 2, battlefield: [[whelp], []] });
    t.activate(0, 'Test Whelp', 0);
    expect(byHandTexts(t)).toStrictEqual([TEXT]);
    expect(t.life(1)).toBe(40);
  });
});
