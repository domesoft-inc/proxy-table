// More of the wordings homemade cards use, where two effects meet or an effect outlasts its moment:
// invented cards written as text, compiled, and carried out by engine.apply.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { ruleBoard, blockLimit, protectedDefenders } from './rules.js';
import type { AbilityIR } from './ir.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, fight, pick, playTable, readings, say, written, type PlayTable } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';

const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const c = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(readings(c), name + ': ' + text).toStrictEqual(readings(c).map(() => 'understood'));
  return c;
};
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const relic = card('Test Relic', 'Artifact', '{1}', '');
const insight = card('Test Insight', 'Instant', '{U}', 'Draw a card.');
const filler = Array.from({ length: 12 }, (_, i) => again(bear, 'Filler ' + i));
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const on = (t: PlayTable, name: string): boolean => t.names(t.sc.state.zones.battlefield).includes(name);
const board = (t: PlayTable) => ruleBoard(t.sc.state, t.sc.lib);

describe('prevention (CR 615.1)', () => {
  it('"by creatures that are equipped" stops only what an equipped creature deals', () => {
    const ward = card('Test Ward', 'Instant', '{W}', 'Prevent all damage that would be dealt to you this turn by creatures that are equipped.');
    const blade = card('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
    const t = playTable({ battlefield: [[bear, again(bear, 'Bare Bear'), placed(blade, { attachedTo: 'Test Bear' })], []], hands: [[], [ward]] });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Ward');
    const before = t.life(1);
    fight(t, [['Test Bear', 1], ['Bare Bear', 1]]);
    expect(before - t.life(1)).toBe(2);
  });
});

describe('combat rules of resolved effects (CR 611.2)', () => {
  it('an additional block for "creatures you control" is there for one that enters later', () => {
    const wall = card('Test Rampart', 'Sorcery', '{W}', 'Creatures you control can block an additional creature this turn.');
    const t = playTable({ battlefield: [[again(bear, 'First Bear')], [again(bear, 'Their Bear')]], hands: [[wall, bear]] });
    t.cast(0, 'Test Rampart');
    t.cast(0, 'Test Bear');
    expect(['First Bear', 'Test Bear', 'Their Bear'].map((n) => blockLimit(t.sc.state, board(t), of(t, n)))).toStrictEqual([2, 2, 1]);
  });

  it('"creatures that player controls can\'t attack you" speaks of the player targeted', () => {
    const truce = card('Test Truce', 'Sorcery', '{W}', "Target player draws a card. Creatures that player controls can't attack you this turn.");
    const t = playTable({ players: 3, battlefield: [[], [bear], [again(bear, 'Other Bear')]], hands: [[truce]], libraries: [filler, filler, filler] });
    t.cast(0, 'Test Truce', aimAt([1]));
    const kept = (n: string): number[] => [...protectedDefenders(t.sc.state, board(t), of(t, n)).players];
    expect([kept('Test Bear'), kept('Other Bear')]).toStrictEqual([[0], []]);
  });

  it('"until ~ leaves the battlefield" ends with the permanent that says it', () => {
    const idol = card('Test Idol', 'Artifact', '{1}', "{T}: Creatures your opponents control can't attack you until Test Idol leaves the battlefield.");
    const smash = card('Test Smash', 'Instant', '{R}', 'Destroy target artifact.');
    const t = playTable({ battlefield: [[idol], [bear]], hands: [[smash]] });
    const kept = (): number => protectedDefenders(t.sc.state, board(t), of(t, 'Test Bear')).players.size;
    t.activate(0, 'Test Idol', 0);
    t.settle();
    const during = kept();
    t.cast(0, 'Test Smash', aimAt(['Test Idol']));
    expect([during, kept()]).toStrictEqual([1, 0]);
  });
});

describe('"for as long as you control ~" on a combat rule (CR 611.2b)', () => {
  it('ends when another player takes the source, and does not come back with it', () => {
    const idol = card('Test Idol', 'Artifact', '{1}', "{T}: Creatures your opponents control can't attack you for as long as you control Test Idol.");
    const take = card('Test Take', 'Instant', '{U}', 'Gain control of target artifact.');
    const t = playTable({ battlefield: [[idol], [bear]], hands: [[again(take, 'Take Back')], [take]] });
    const kept = (): number => protectedDefenders(t.sc.state, board(t), of(t, 'Test Bear')).players.size;
    t.activate(0, 'Test Idol', 0);
    t.settle();
    const seen = [kept()];
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Take', aimAt(['Test Idol']));
    seen.push(kept());
    t.cast(0, 'Take Back', aimAt(['Test Idol']));
    seen.push(kept());
    expect(seen).toStrictEqual([1, 0, 0]);
  });
});

describe('"can\'t have its power or toughness increased" and counters (CR 101.2, 613.4c)', () => {
  const curb = card('Test Curb', 'Sorcery', '{B}', "Target creature can't have its power or toughness increased.");
  const put = (kind: string): CardSpec => card('Test Mark', 'Sorcery', '{B}', 'Put a ' + kind + ' counter on target creature.');
  it('each half of a mixed counter is judged by itself', () => {
    for (const [kind, want] of [['+1/-1', [2, 1]], ['-1/+1', [1, 2]], ['+1/+1', [2, 2]]] as const) {
      const t = playTable({ battlefield: [[bear]], hands: [[curb, put(kind)]] });
      t.cast(0, 'Test Curb', aimAt(['Test Bear']));
      t.cast(0, 'Test Mark', aimAt(['Test Bear']));
      expect([of(t, 'Test Bear').power, of(t, 'Test Bear').toughness], kind).toStrictEqual(want);
    }
  });

  it('a counter put on after an earlier one was removed adds nothing', () => {
    const wipe = card('Test Wipe', 'Sorcery', '{B}', 'Remove a +1/+1 counter from target creature.');
    const t = playTable({ battlefield: [[placed(bear, { counters: { '+1/+1': 1 } })]], hands: [[curb, wipe, put('+1/+1')]] });
    t.cast(0, 'Test Curb', aimAt(['Test Bear']));
    expect(of(t, 'Test Bear').power).toBe(3);
    t.cast(0, 'Test Wipe', aimAt(['Test Bear']));
    t.cast(0, 'Test Mark', aimAt(['Test Bear']));
    expect([t.sc.find('Test Bear').counters['+1/+1'], of(t, 'Test Bear').power]).toStrictEqual([1, 2]);
  });
});

describe('untapping instead of drawing, with other effects on the draw (CR 616.1, 614.5)', () => {
  const pace = card('Test Pace', 'Enchantment', '{G}', 'If you would draw a card, you may untap a permanent instead.');
  const twice = card('Test Twice', 'Enchantment', '{U}', 'If you would draw a card, draw two cards instead.');
  it('declining it with two other effects to put in order still draws', () => {
    const t = playTable({ battlefield: [[pace, twice, again(twice, 'Second Twice'), placed(relic, { tapped: true })]], hands: [[insight]], libraries: [filler] });
    t.cast(0, 'Test Insight');
    expect(t.hand(0).length).toBe(4);
  });

  it('of the two cards one draw became, one can be a permanent untapped', () => {
    const t = playTable({ battlefield: [[pace, twice, placed(relic, { tapped: true })]], hands: [[insight]], libraries: [filler] });
    let asked = 0;
    t.cast(0, 'Test Insight', (p, x) => (p.body.k === 'chooseObjects' && ++asked === 2 ? pick('Test Relic')(p, x) : undefined));
    expect([t.hand(0).length, t.sc.find('Test Relic').status.tapped]).toStrictEqual([1, false]);
  });
});

describe('reading and saying again', () => {
  it('a token may carry a quoted "becomes the target ..., counter that spell or ability"', () => {
    const c = card('Test Decoy', 'Sorcery', '{W}', 'Create a 1/1 white Bird creature token with "Whenever this creature becomes the target of a spell or ability an opponent controls, counter that spell or ability."');
    expect(JSON.stringify(c.extra)).toContain('targeter');
  });

  it('taking any number of cards from the top keeps the number and the reveal', () => {
    const text = 'Look at the top three cards of your library. Reveal any number of cards from among them and put them into your hand and the rest on the bottom of your library.';
    const read = (s: string): string => JSON.stringify(compileText(s, { isSpell: true } as never).map((a: AbilityIR) => ('effect' in a ? a.effect : a)));
    const said = compileText(text, { isSpell: true } as never).map((a: AbilityIR) => explainAbility(a)).join(' ');
    expect(read(said)).toBe(read(text));
  });
});

describe('copies with exceptions (CR 707.9)', () => {
  const ox = card('Test Ox', 'Creature — Ox', '{3}{G}', '', '5/5');
  it('"becomes a copy ..., except it\'s a 1/1"', () => {
    const mimic = card('Test Mimic', 'Creature — Shapeshifter', '{U}', "{0}: Test Mimic becomes a copy of target creature until end of turn, except it's a 1/1.", '0/3');
    const t = playTable({ battlefield: [[mimic, ox]] });
    const id = t.sc.id('Test Mimic');
    t.activate(0, 'Test Mimic', 0, aimAt(['Test Ox']));
    t.settle();
    const c = chars(t.sc.state, t.sc.lib, id);
    expect([c.name, c.power, c.toughness]).toStrictEqual(['Test Ox', 1, 1]);
  });

  it('"it\'s a 3/3 Dragon" replaces a creature type, not a land type', () => {
    const grove = card('Test Grove', 'Land Creature — Forest Dryad', '', '', '1/1');
    const forge = card('Test Forge', 'Sorcery', '{R}', "Create a token that's a copy of target creature, except it's a 3/3 Dragon.");
    const t = playTable({ battlefield: [[grove]], hands: [[forge]] });
    t.cast(0, 'Test Forge', aimAt(['Test Grove']));
    const token = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((c) => c.power === 3);
    expect([...(token?.subtypes ?? [])].sort()).toStrictEqual(['Dragon', 'Forest']);
  });
});

describe('"If you do" (CR 608.2c)', () => {
  it('is not skipped when the counters wait for the order of two effects on them', () => {
    const grow = card('Test Grow', 'Sorcery', '{G}', 'Put a +1/+1 counter on target creature. If you do, draw a card.');
    const more = card('Test More', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.');
    const double = card('Test Double', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.');
    const t = playTable({ battlefield: [[bear, more, double]], hands: [[grow]], libraries: [filler] });
    t.cast(0, 'Test Grow', aimAt(['Test Bear']));
    // Judged by what happened: nobody is asked whether it did.
    expect(t.asked.map((p) => p.body.k)).not.toContain('yesNo');
    expect(t.sc.find('Test Bear').counters['+1/+1']).toBeGreaterThan(2);
    expect(t.hand(0).length).toBe(1);
  });

  it('a trigger may give an ability with an {X} of its own', () => {
    const teacher = card('Test Teacher', 'Creature — Human', '{U}', 'When Test Teacher enters, target creature gains "{X}, {T}: Destroy target artifact with mana value X or less." until end of turn.', '1/1');
    const trinket = written('Test Trinket', 'Artifact', '{2}', '');
    const t = playTable({ battlefield: [[bear], [trinket]], hands: [[teacher], []] });
    t.cast(0, 'Test Teacher', aimAt(['Test Bear']));
    const taught = of(t, 'Test Bear').abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Bear', taught, both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['Test Trinket'])));
    expect([on(t, 'Test Trinket'), t.sc.find('Test Bear').status.tapped]).toStrictEqual([false, true]);
  });

  it('"its power" after "you may tap target creature" is the tapped creature\'s', () => {
    const omen = card('Test Omen', 'Creature — Spirit', '{B}', 'When Test Omen dies, you may tap target creature. If you do, destroy all creatures with power greater than its power.', '6/1');
    const murder = card('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
    const ox = card('Test Ox', 'Creature — Ox', '{3}{G}', '', '5/5');
    const t = playTable({ battlefield: [[omen], [bear, ox]], hands: [[murder]] });
    t.cast(0, 'Test Murder', both((p, x) => (p.body.k === 'targets' ? (x.sc.state.zones.battlefield.length === 3 ? aimAt(['Test Omen'])(p, x) : aimAt(['Test Bear'])(p, x)) : undefined), say(true)));
    expect([on(t, 'Test Bear'), on(t, 'Test Ox')]).toStrictEqual([true, false]);
  });
});

describe('becoming a target, and what cannot enter', () => {
  it('a player targeted twice by one spell is told once (CR 603.2)', () => {
    const nerve = card('Test Nerve', 'Enchantment', '{W}', 'Whenever you become the target of a spell or ability, you gain 1 life.');
    const both2 = card('Test Barrage', 'Sorcery', '{R}', 'Test Barrage deals 1 damage to target player. Test Barrage deals 1 damage to any target.');
    const t = playTable({ battlefield: [[], [nerve]], hands: [[both2]], libraries: [filler, filler] });
    const before = t.life(1);
    t.cast(0, 'Test Barrage', aimAt([1], [1]));
    expect(before - t.life(1)).toBe(1);
  });

  it('a land that cannot enter from the hand is not offered, and says why (CR 614.17a)', () => {
    const lock = card('Test Lock', 'Enchantment', '{W}', "Lands your opponents control can't enter the battlefield from their hands.");
    const field = card('Test Field', 'Land', '', '');
    const t = playTable({ battlefield: [[], [lock]], hands: [[field]] });
    const no = t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Test Field'), face: 'front' });
    expect(JSON.stringify(no)).toContain("can't enter the battlefield from there now");
  });
});

describe('setting the step by hand', () => {
  it('ends a prevention effect made for the combat it leaves', () => {
    const hush = card('Test Hush', 'Instant', '{W}', 'Prevent all damage that would be dealt to target creature this combat.');
    const t = playTable({ battlefield: [[bear]], hands: [[hush]] });
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'beginCombat', active: null } });
    t.cast(0, 'Test Hush', aimAt(['Test Bear']));
    const during = t.sc.state.shields?.length ?? 0;
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'main2', active: null } });
    expect([during, t.sc.state.shields?.length ?? 0]).toStrictEqual([1, 0]);
  });
});
