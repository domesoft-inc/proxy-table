// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the fourteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { eventsFor, viewFor } from './view.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{0}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{0}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const doom = spell('Test Doom', 'Destroy target permanent.');
const nope = spell('Test Nope', 'Counter target spell.');
const jet = (name = 'Test Jet'): CardSpec => spell(name, name + ' deals X damage to any target.', '{X}{R}');
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const hand = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.hand[seat] ?? []);
const yard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const orders = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'orderTriggers' ? [p.body.items.map((x) => x.text)] : []));
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const kinds = (t: PlayTable): string[] => t.asked.map((p) => p.body.k);
/** Answers what is asked while something is announced, and stops once it is on the stack. */
const announce = (t: PlayTable, choose: Chooser): void => {
  for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
};
/** Another seat casts this with what is there on the stack. */
const respond = (t: PlayTable, seat: number, name: string, choose: Chooser): void => {
  while (t.sc.state.turn.priority !== seat) t.d.pass(t.sc.state.turn.priority as number);
  t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  announce(t, choose);
};

describe('"you may have ~ become a copy ... If you do": nothing follows when ~ is gone (CR 608.2c, 608.2d)', () => {
  const mime = being('Test Mime', 'Wizard', '2/4', 'At the beginning of combat on your turn, you may have Test Mime become a copy of another target creature you control until end of turn, except its name is Test Mime. If you do, Test Mime and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able.');
  const run = (gone: boolean): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[], [doom]], battlefield: [[mime, ox('Test Beast', 4, 4)], []] });
    advance(t, (s) => s.turn.step === 'beginCombat' && s.zones.stack.length > 0 && s.turn.priority !== null);
    if (gone) { respond(t, 1, 'Test Doom', aimAt(['Test Mime'])); }
    t.settle(say(true));
    return t;
  };
  const power = (t: PlayTable, name: string): number | null | undefined => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
  it('neither the question nor the bonus', () => {
    const t = run(true);
    expect([questions(t), power(t, 'Test Beast'), yard(t)]).toStrictEqual([[], 4, ['Test Mime']]);
  });
  it('with both there, both get it', () => {
    const t = run(false);
    expect([questions(t).length, power(t, 'Test Beast'), power(t, 'Test Mime')]).toStrictEqual([1, 6, 6]);
  });
});

describe('"chooses up to two creatures they control, then sacrifices the rest" (CR 608.2d, 701.21a)', () => {
  const fiend = being('Test Fiend', 'Demon', '5/4', "Flying\nAt the beginning of each opponent's end step, that player chooses up to two creatures they control, then sacrifices the rest.");
  const run = (n: number, choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [Array.from({ length: n }, (_, i) => ox('Ox ' + i)), [fiend]] });
    advance(t, (s) => s.turn.active === 1, choose);
    return t;
  };
  const asks = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.title + ': ' + p.body.text] : []));
  it('says that it is about what stays, and a player who does not answer keeps all they may', () => {
    const t = run(4);
    expect([asks(t), board(t)]).toStrictEqual([['choosing what is kept: Choose up to 2 of these to keep.'], ['Ox 0', 'Ox 1', 'Test Fiend']]);
    expect(board(run(2))).toStrictEqual(['Ox 0', 'Ox 1', 'Test Fiend']);
  });
  it('fewer may be kept, and with no creature nobody is asked', () => {
    expect(board(run(3, pick('Ox 2')))).toStrictEqual(['Ox 2', 'Test Fiend']);
    expect(board(run(3, pick()))).toStrictEqual(['Test Fiend']);
    expect(asks(run(0))).toStrictEqual([]);
  });
  it('a choice of up to two that is about something else still proposes nothing', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Snare', 'Tap up to two creatures.')], []], battlefield: [[ox()], []] });
    t.cast(0, 'Test Snare');
    expect(t.sc.find('Test Ox').status.tapped).toBe(false);
  });
});

describe('"target opponent may have you draw three cards. If the player doesn\'t, ...": the question says what comes of each answer, and names no payment (CR 608.2d)', () => {
  const hulk = being('Test Hulk', 'Construct', '6/6', "When this creature enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards.");
  const run = (yes: boolean): PlayTable => {
    const t = playTable({ libraries: [[ox('L1'), ox('L2'), basic('Island'), ox('L4')], []], hands: [[hulk], []] });
    t.cast(0, 'Test Hulk', say(yes));
    return t;
  };
  it('to the player asked', () => {
    const t = run(true);
    expect(questions(t)).toStrictEqual(['Have this happen: Seat 1 draws three cards? If you do not: Seat 1 mills three cards, then Test Hulk deals damage equal to the total mana value of those cards to you.']);
    expect([hand(t).length, yard(t), lives(t)]).toStrictEqual([3, [], [40, 40]]);
    const no = run(false);
    expect([hand(no).length, yard(no), lives(no)]).toStrictEqual([0, ['L1', 'L2', 'Island'], [40, 38]]);
  });
  it('a cost that is {0} is still a payment (CR 118.5)', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[being('Test Idol', 'Golem', '1/1', 'At the beginning of your end step, sacrifice Test Idol unless you pay {0}.')], []] });
    advance(t, (s) => s.turn.active === 1, say(true));
    expect(questions(t)[0]).toContain('Pay {0}?');
  });
});
