// More well-played cards, one construct each, read from invented text and played.
import { expect, it } from 'vitest';
import type { Prompt } from './prompts.js';
import { aimAt, countersOf, countNamed, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import type { GameState } from './state.js';
import { compileText } from './text/compile.js';
import { isAutomatic } from './text/explain.js';

const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
/** Passes, answering with choose, until the game is at such a moment with an empty stack. */
const until = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 400 && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};
const auto = (text: string, isSpell: boolean): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
/** What must stay by hand: words near those that are read. */
const byHand = (isSpell: boolean, ...texts: string[]): void => { for (const text of texts) expect(auto(text, isSpell), text).toBe(false); };
/** The attacks each combat of the turn in hand offers are declared as said, in turn; act is asked at every moment somebody has priority. */
const combats = (t: PlayTable, attacks: [string, number][][], act: (seat: number, s: GameState) => boolean, choose: Chooser = () => undefined): Prompt[] => {
  const seen: Prompt[] = [];
  const turn = t.sc.state.turn.number;
  for (let i = 0; i < 500 && t.sc.state.turn.number === turn && t.sc.state.stage === 'playing'; i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) {
      t.settle((p, x) => {
        if (p.body.k !== 'attackers') return choose(p, x);
        seen.push(p);
        return { k: 'attackers', attacks: (attacks[seen.length - 1] ?? []).map(([name, seat]) => ({ id: t.sc.id(name), target: { player: seat } })) };
      });
      continue;
    }
    const seat = t.sc.state.turn.priority ?? 0;
    if (!act(seat, t.sc.state)) t.d.act(seat, { t: 'pass' });
  }
  return seen;
};
const KEPT = "Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control.";

it('your triggered abilities can\'t make you sacrifice or exile your creature tokens (CR 101.2)', () => {
  byHand(false, "Triggered abilities you control can't cause you to sacrifice or exile creature tokens.", "Triggered abilities can't cause you to sacrifice or exile creature tokens you control.");
  const keeper = thing('Keeper', KEPT, 'Enchantment');
  const maker = spell('Create a 1/1 red Goblin creature token. Sacrifice it at the beginning of the next end step.', '{R}', 'Maker');
  const away = spell('Create a 1/1 red Goblin creature token. Exile it at the beginning of the next end step.', '{R}', 'Away');
  const play = (card: ReturnType<typeof spell>, kept: boolean) => {
    const t = playedWhole({ battlefield: [kept ? [keeper, being('Ox')] : [], []], hands: [[card], []], libraries: [[being('A')], [being('B'), being('C')]] });
    t.cast(0, card.card.name);
    until(t, (s) => s.turn.active === 1);
    return countNamed(t, 'Goblin');
  };
  expect([play(maker, false), play(maker, true), play(away, false), play(away, true)]).toEqual([0, 1, 0, 1]);
  // A spell of yours still can, and so can a trigger of an opponent's; what is no token is not kept.
  const eats = thing('Eater', 'When ~ enters, sacrifice a creature.');
  const t = playedWhole({ battlefield: [[keeper, being('Ox')], []], hands: [[maker, eats, spell('Sacrifice a creature.', '{B}', 'Offer')], []] });
  t.cast(0, 'Maker'); t.cast(0, 'Eater');
  expect([countNamed(t, 'Ox'), countNamed(t, 'Goblin')]).toEqual([0, 1]);
  t.cast(0, 'Offer');
  expect(countNamed(t, 'Goblin')).toBe(0);
});

it('copies what an opponent\'s entering creature sets off (CR 603.2, 707.10)', () => {
  const text = "Whenever a creature entering under an opponent's control causes a triggered ability of that creature to trigger, you may copy that ability. You may choose new targets for the copy.";
  const play = (from: 0 | 1, card: ReturnType<typeof being>, yes = true) => {
    const t = playedWhole({ battlefield: [[thing('Probe', text, 'Enchantment')], [thing('Bell', 'Whenever a creature you control enters, you gain 10 life.', 'Enchantment')]], hands: [from === 0 ? [card] : [], from === 1 ? [card] : []], turn: { active: from } });
    t.cast(from, card.card.name, say(yes));
    return t.sc.state.players.map((p) => p.life);
  };
  const gain = being('Lamb', '1/1', 'When ~ enters, you gain 1 life.');
  expect(play(1, gain)).toEqual([41, 51]);
  expect(play(1, gain, false)).toEqual([40, 51]);
  expect(play(0, gain)).toEqual([41, 40]);
  // Nothing of its own triggers.
  expect(play(1, being('Ox'))).toEqual([40, 50]);
});

it('those creatures attack in the extra combat, and not you (CR 508.1c-d)', () => {
  const text = "Remove all attacking creatures from combat and untap them. After this phase, there is an additional combat phase. Each of those creatures attacks that combat if able. They can't attack you or planeswalkers you control that combat.";
  byHand(true, text.replace('that combat.', 'this turn.'), text.replace('Each of those creatures', 'Each creature'));
  const t = playedWhole({ players: 3, battlefield: [[being('Ox'), being('Elk'), being('Cat')], [], []], hands: [[], [spell(text, '{0}', 'Trick', 'Instant')], []] });
  let cast = false;
  const seen = combats(t, [[['Ox', 1], ['Elk', 2]], [['Ox', 2], ['Elk', 2], ['Cat', 1]]], (seat, s) => {
    if (cast || seat !== 1 || s.turn.step !== 'declareBlockers') return false;
    cast = true; t.cast(1, 'Trick'); return true;
  });
  expect(seen.length).toBe(2);
  // Nobody was hurt in the first combat; in the second the two had to attack, and only the third player.
  expect(t.sc.state.players.map((p) => p.life)).toEqual([40, 38, 36]);
  const offered = seen[1]?.body;
  expect(offered?.k === 'attackers' ? offered.options.map((o) => [t.names([o.id])[0], o.targets.map((x) => ('player' in x ? x.player : -1))]) : null).toEqual([['Ox', [2]], ['Elk', [2]], ['Cat', [1, 2]]]);
});

it('protection from each opponent who did (CR 702.16k)', () => {
  const text = 'When ~ enters and at the beginning of your upkeep, each player may put two +1/+1 counters on a creature they control. For each opponent who does, you gain protection from that player until your next turn.';
  byHand(false, text.replace('each opponent who does', 'each player who does'), text.replace('until your next turn', 'until end of turn'));
  const bolt = (i: number) => spell('Bolt' + i + ' deals 3 damage to target player.', '{R}', 'Bolt' + i, 'Instant');
  const wave = spell('Wave deals 2 damage to each player.', '{R}', 'Wave', 'Instant');
  for (const yes of [true, false]) {
    const t = playedWhole({ players: 3, battlefield: [[being('Ox')], [being('Cow')], []], hands: [[thing('Pact', text, 'Enchantment')], [bolt(1), wave], [bolt(2)]] });
    t.cast(0, 'Pact', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 0 || yes } : undefined));
    expect([countersOf(t, 'Ox'), countersOf(t, 'Cow')]).toEqual([2, yes ? 2 : 0]);
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Bolt1', (p) => {
      if (p.body.k !== 'targets') return undefined;
      expect(p.body.legal[0]?.some((c) => 'player' in c && c.player === 0)).toBe(!yes);
      return { k: 'targets', chosen: [[{ player: 2 }]] };
    });
    const passTo = (seat: number): void => { while (t.sc.state.turn.priority !== seat) t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' }); };
    passTo(1);
    t.cast(1, 'Wave');
    expect(t.sc.state.players.map((p) => p.life)).toEqual([yes ? 40 : 38, 38, 35]);
    // The third player had no creature to put them on: no protection from that player, nor from oneself.
    passTo(2);
    t.cast(2, 'Bolt2', aimAt([0]));
    expect(t.sc.state.players[0]?.life).toBe(yes ? 37 : 35);
  }
});
