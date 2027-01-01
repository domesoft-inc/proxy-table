// More well-played cards, one construct each, read from invented text and played.
import { expect, it } from 'vitest';
import { allChars, chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import { aimAt, countersOf, countNamed, option, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import type { GameState } from './state.js';
import { compileText } from './text/compile.js';
import { isAutomatic } from './effects.js';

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

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const board = (t: PlayTable, seat: number): string[] => allChars(t.sc.state, t.sc.lib, 'battlefield').filter((d) => d.controller === seat).map((d) => d.name).sort();
const grave = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);

it('the next ones to enter are copies of the chosen creature (CR 614.12, 707.2)', () => {
  const text = 'Choose target nonlegendary creature. The next time one or more creatures or planeswalkers enter this turn, they enter as copies of the chosen creature.';
  byHand(true, text.replace('this turn', 'until your next turn'), text.replace('Choose target nonlegendary creature', 'Choose target player'));
  const mirror = spell(text, '{U}', 'Glass', 'Instant');
  const ape = being('Ape', '3/3', 'When ~ enters, you gain 1 life.');
  const twins = spell('Create two 1/1 red Goblin creature tokens.', '{R}', 'Twins');
  const play = (...casts: string[]) => {
    const t = playedWhole({ battlefield: [[ape, thing('Cup', '')], []], hands: [[mirror, twins, being('Ox'), being('Elk'), thing('Bowl', ''), spell('Destroy target creature.', '{B}', 'Kill')], []] });
    for (const name of casts) t.cast(0, name, name === 'Glass' || name === 'Kill' ? aimAt(['Ape']) : undefined);
    return [board(t, 0), t.life(0)];
  };
  expect(play('Glass', 'Ox', 'Elk')).toEqual([['Ape', 'Ape', 'Cup', 'Elk'], 41]);
  // All that one instruction makes, and an artifact is not one of them.
  expect(play('Glass', 'Bowl', 'Twins', 'Ox')).toEqual([['Ape', 'Ape', 'Ape', 'Bowl', 'Cup', 'Ox'], 42]);
  // The chosen creature has left: as it last was (CR 608.2h).
  expect(play('Glass', 'Kill', 'Ox')).toEqual([['Ape', 'Cup'], 41]);
  // Only this turn.
  const t = playedWhole({ battlefield: [[ape], []], hands: [[mirror], [being('Cow')]], libraries: [[being('A')], [being('B')]] });
  t.cast(0, 'Glass', aimAt(['Ape']));
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  expect(t.sc.state.mirrors).toBe(undefined);
});

it('everything goes round the table, left or right (CR 101.4)', () => {
  const text = 'Choose left or right. Each player gains control of all nonland permanents other than ~ controlled by the next player in the chosen direction.';
  byHand(false, text.replace('the next player', 'a player'), text.replace('Each player gains', 'You gain'));
  const round = (way: number) => {
    const t = playedWhole({ players: 3, battlefield: [[being('Ox'), thing('Wheel', '{0}: ' + text), readCard('Field', 'Land', '', '')], [being('Cow')], [being('Cat'), being('Dog')]] });
    t.activate(0, 'Wheel', 0, option(way));
    return [0, 1, 2].map((seat) => board(t, seat));
  };
  expect(round(0)).toEqual([['Cow', 'Field', 'Wheel'], ['Cat', 'Dog'], ['Ox']]);
  expect(round(1)).toEqual([['Cat', 'Dog', 'Field', 'Wheel'], ['Ox'], ['Cow']]);
});

it('up to two spells of so much mana value together (CR 608.2g, 202.3)', () => {
  const text = 'You may cast up to two instant and/or sorcery spells with total mana value 6 or less from your graveyard and/or hand without paying their mana costs. If those spells would be put into your graveyard, exile them instead. Exile ~.';
  const gain = (name: string, cost: string, n: number) => spell(`You gain ${n} life.`, cost, name);
  const play = (...order: string[]) => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell(text, '{R}', 'Test Spell', 'Instant'), gain('Four', '{4}', 4), gain('Three', '{3}', 3), being('Ox')], []], graveyards: [[gain('Two', '{2}', 2), gain('Seven', '{7}', 7)], []] });
    const offers: string[][] = [];
    t.cast(0, 'Test Spell', (p, x) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      offers.push(t.names(p.body.from).sort());
      const want = order[offers.length - 1];
      return { k: 'chooseObjects', objs: want === undefined ? [] : [x.sc.id(want)] };
    });
    return [offers, t.life(0), grave(t, 0).sort(), t.names(t.sc.state.zones.exile).sort()];
  };
  expect(play('Four', 'Two')).toEqual([[['Four', 'Three', 'Two'], ['Two']], 46, ['Seven'], ['Four', 'Test Spell', 'Two']]);
  expect(play('Two', 'Three')).toEqual([[['Four', 'Three', 'Two'], ['Four', 'Three']], 45, ['Seven'], ['Test Spell', 'Three', 'Two']]);
  expect(play()).toEqual([[['Four', 'Three', 'Two']], 40, ['Seven', 'Two'], ['Test Spell']]);
});

it('the first instant, sorcery or other Otter spell of the turn (CR 603.4)', () => {
  const text = "Whenever you cast a spell, if it's the first instant spell, the first sorcery spell, or the first Otter spell other than ~ you've cast this turn, you may have target opponent draw a card. If you do, copy that spell. You may choose new targets for the copy.";
  const gain = (name: string, type: string) => spell('You gain 1 life.', '{0}', name, type);
  const otter = (name: string, rules = '') => being(name, '1/1', rules, 'Creature — Otter', '{0}');
  const t = playedWhole({ battlefield: [[], []], hands: [[otter('Storm', text), otter('Pip'), otter('Pup'), gain('I1', 'Instant'), gain('I2', 'Instant'), gain('S1', 'Sorcery'), being('Ox', '2/2', '', 'Creature — Bear', '{0}')], []], libraries: [[], ['a', 'b', 'c', 'd', 'e'].map((n) => being(n))] });
  const after = (name: string, yes = true) => { t.cast(0, name, (p, x) => say(yes)(p, x) ?? aimAt([1])(p, x)); return [t.hand(1).length, t.life(0)]; };
  after('Storm');
  expect(after('I1')).toEqual([1, 42]);
  expect(after('I2')).toEqual([1, 43]);
  expect(after('S1', false)).toEqual([1, 44]);
  expect(after('Ox')).toEqual([1, 44]);
  // The Otter that says so was cast this turn as well, and is not counted.
  after('Pip'); after('Pup');
  expect([t.hand(1).length, countNamed(t, 'Pip'), countNamed(t, 'Pup')]).toEqual([2, 2, 1]);
});

it('an artifact that turns into a named Equipment (CR 612.8, 613.1f)', () => {
  const text = "{T}: Add {C}.\nWhenever a legendary creature you control enters, you may have ~ become a legendary Equipment artifact named Bright Flame, Kings' Legacy. If you do, it gains equip {3} and \"Equipped creature gets +3/+3\" and loses all other abilities.";
  const t = playedWhole({ battlefield: [[thing('Ember', text)], []], hands: [[being('Queen', '2/2', '', 'Legendary Creature — Human', '{0}'), being('King', '2/2', '', 'Legendary Creature — Human', '{0}')], []] });
  const id = t.sc.id('Ember');
  t.cast(0, 'Queen', say(true));
  const d = chars(t.sc.state, t.sc.lib, id);
  expect([d.name, d.supertypes, d.types, d.subtypes, d.abilities.length]).toEqual(["Bright Flame, Kings' Legacy", ['legendary'], ['artifact'], ['Equipment'], 3]);
  t.cast(0, 'King', say(true));
  expect(t.asked.filter((p) => p.body.k === 'yesNo').length).toBe(1);
  t.d.act(0, { t: 'activate', obj: id, ability: d.abilities.findIndex((a) => a.ir.kind === 'activated') });
  t.settle(aimAt(['King']));
  expect([of(t, 'King').power, of(t, 'Queen').power]).toEqual([5, 2]);
});

it('opponents with the highest roll are not attacked (CR 706.2, 508.1c)', () => {
  const text = "At the beginning of combat on your turn, each player rolls a d20. If one or more opponents had the highest result, ~ can't attack those players or planeswalkers they control this combat.";
  byHand(false, text.replace('the highest', 'the lowest'));
  const seen = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) {
    const t = playedWhole({ seed, players: 3, battlefield: [[being('Wyrm', '4/4', text), being('Ox')], [], []], libraries: [[being('A')], [being('B')], [being('C')]] });
    const offered: Record<string, number[]> = {};
    for (const p of combats(t, [[]], () => false)) if (p.body.k === 'attackers') for (const o of p.body.options) offered[t.names([o.id])[0] as string] = o.targets.flatMap((x) => ('player' in x ? [x.player] : []));
    const rolls = t.sc.state.events.flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
    expect(rolls.length).toBe(3);
    const top = Math.max(...rolls);
    const free = [1, 2].filter((seat) => rolls[seat] !== top);
    expect([offered.Wyrm ?? [], offered.Ox]).toEqual([free, [1, 2]]);
    seen.add(free.join());
  }
  expect(seen.size).toBeGreaterThan(1);
});

it('chosen permanents are Treasures for as long as it stays (CR 611.2b, 613.1f)', () => {
  const text = 'When ~ enters, for each player, choose up to one other target artifact or creature that player controls. For as long as ~ remains on the battlefield, the chosen permanents become Treasure artifacts with "{T}, Sacrifice this artifact: Add one mana of any color" and lose all other abilities.';
  const t = playedWhole({ battlefield: [[being('Ox', '2/2', 'Trample'), being('Elk')], [being('Cow', '2/2', 'Flying')]], hands: [[being('Thief', '2/3', text, 'Creature — Human Pirate', '{0}'), spell('Destroy target creature.', '{B}', 'Kill')], []] });
  t.cast(0, 'Thief', aimAt(['Ox', 'Cow']));
  for (const name of ['Ox', 'Cow']) { const d = of(t, name); expect([d.types, d.subtypes, d.abilities.length, d.abilities[0]?.ir.kind]).toEqual([['artifact'], ['Treasure'], 1, 'activated']); }
  expect(of(t, 'Elk').types).toEqual(['creature']);
  t.cast(0, 'Kill', aimAt(['Thief']));
  expect([of(t, 'Cow').types, of(t, 'Cow').keywords]).toEqual([['creature'], ['flying']]);
});
