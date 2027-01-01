// Keywords of the preconstructed decks, from invented card text: evoke (CR 702.74), improvise (CR
// 702.126), delve (CR 702.66), equip with a quality (CR 702.6c), encore (CR 702.141), embalm (CR
// 702.128), eternalize (CR 702.129), gravestorm (CR 702.69), demonstrate (CR 702.144), job select
// (CR 702.182), echo (CR 702.30), and the actions monstrosity (CR 701.37), adapt (CR 701.46),
// populate (CR 701.36) and discover (CR 701.57).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import type { GameState } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { countNamed, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const way = (re: RegExp): Chooser => (p) => {
  if (p.title !== 'choosing how to cast a spell' || p.body.k !== 'modes') return undefined;
  return { k: 'modes', modes: [p.body.texts.findIndex((o) => re.test(o))] };
};
const automatic = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood');
const derived = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const asked = (t: PlayTable, title: string): Prompt[] => t.asked.filter((p) => p.title === title);
const endOf = (turn: number) => (s: GameState): boolean => s.turn.number > turn && !s.pending;

describe('evoke (CR 702.74)', () => {
  const visitor = () => readCard('Test Visitor', 'Creature — Elemental', '{4}{U}', 'Flying\nWhen this creature enters, draw two cards.\nEvoke {2}{U}', '2/2');
  it('cast for its evoke cost it still does what it does as it enters, and is sacrificed', () => {
    const t = playTable({ pools: ['UUU', ''], hands: [[visitor()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Visitor', way(/evoke/));
    expect([t.sc.find('Test Visitor').zone, t.hand(0).length]).toStrictEqual(['graveyard', 2]);
  });
  it('cast for its mana cost it stays', () => {
    const t = playTable({ hands: [[visitor()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Visitor', way(/^Pay its mana cost/));
    expect(t.sc.find('Test Visitor').zone).toBe('battlefield');
  });
  it('an evoke cost that is not mana', () => {
    const fury = readCard('Test Wrath', 'Creature — Elemental', '{3}{R}{R}', 'Evoke—Exile a red card from your hand.', '3/3');
    const red = readCard('Test Ember', 'Instant', '{R}', 'You gain 1 life.');
    const t = playTable({ pools: ['', ''], hands: [[fury, red], []] });
    t.cast(0, 'Test Wrath', way(/evoke/));
    expect([t.sc.find('Test Wrath').zone, t.sc.find('Test Ember').zone]).toStrictEqual(['graveyard', 'exile']);
  });
});

describe('improvise and delve (CR 702.126, 702.66)', () => {
  const relic = (n: number) => readCard('Test Relic ' + n, 'Artifact', '{1}', '');
  it('artifacts pay for generic mana only', () => {
    const engine = readCard('Test Engine', 'Artifact Creature — Construct', '{2}{U}', 'Improvise', '3/3');
    const t = playTable({ pools: ['U', ''], hands: [[engine], []], battlefield: [[relic(1), relic(2), relic(3)], []] });
    t.cast(0, 'Test Engine');
    expect(t.sc.find('Test Engine').zone).toBe('battlefield');
    expect([1, 2, 3].filter((n) => t.sc.find('Test Relic ' + n).status.tapped)).toHaveLength(2);
    // Without the blue mana three artifacts do not help.
    const poor = playTable({ pools: ['', ''], hands: [[readCard('Test Engine', 'Artifact Creature — Construct', '{2}{U}', 'Improvise', '3/3')], []], battlefield: [[relic(1), relic(2), relic(3)], []] });
    expect(playableActions(poor.sc.state, poor.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(false);
  });
  const dig = () => readCard('Test Dig', 'Sorcery', '{5}{U}', 'Delve\nDraw two cards.');
  const yard = (n: number) => Array.from({ length: n }, (_x, i) => basic('Island', 'Old Island ' + i));
  it('each card exiled from the graveyard pays for {1}, and no more than the generic mana can be', () => {
    const t = playTable({ pools: ['UU', ''], hands: [[dig()], []], graveyards: [yard(7), []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Dig');
    const question = asked(t, 'choosing cards to delve')[0];
    expect(question?.body.k === 'chooseObjects' ? [question.body.max, question.body.from.length] : null).toStrictEqual([5, 7]);
    // The proposal is the fewest it can be paid with: four, with two mana there.
    expect([t.sc.state.zones.exile.length, t.hand(0).length]).toStrictEqual([4, 2]);
  });
  it('taking the cast back puts the exiled cards back (CR 734.1)', () => {
    const t = playTable({ pools: ['UUUUUU', ''], hands: [[dig()], []], graveyards: [yard(3), []], libraries: [deck(), deck()] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Dig'), face: 'front' });
    const p = t.sc.state.pending?.prompts[0] as Prompt;
    if (p.body.k !== 'chooseObjects') throw new Error('not asked');
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: p.body.from.slice(0, 2) } });
    expect(t.sc.state.zones.exile).toHaveLength(2);
    t.d.act(0, { t: 'cancel' });
    expect([t.sc.state.zones.exile.length, t.sc.state.zones.graveyard[0]?.length, t.sc.find('Test Dig').zone]).toStrictEqual([0, 3, 'hand']);
  });
});

describe('equip with a quality (CR 702.6c)', () => {
  const blade = (text: string) => readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\n' + text + '\nEquip {7}');
  const knight = () => readCard('Test Knight', 'Creature — Human Knight', '{W}', '', '2/2');
  const goat = () => readCard('Test Goat', 'Legendary Creature — Goat', '{W}', '', '0/1');
  it.each([['Equip Knight {1}', 'Test Knight'], ['Equip legendary creature {1}', 'Test Goat']])('%s offers only such a creature', (text, only) => {
    const t = playTable({ battlefield: [[blade(text), knight(), goat()], []] });
    const at = derived(t, 'Test Blade').abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Blade', at, (p, table) => {
      if (p.body.k !== 'targets') return undefined;
      expect((p.body.legal[0] ?? []).flatMap((x) => ('obj' in x ? table.names([x.obj]) : []))).toStrictEqual([only]);
      return { k: 'targets', chosen: [[{ obj: table.sc.id(only) }]] };
    });
    expect(derived(t, only).power).toBe(only === 'Test Knight' ? 4 : 2);
  });
  it('a plural or a land is no such quality', () => {
    expect(automatic('Equip lands {1}')).toBe(false);
    expect(automatic('Equip land {1}')).toBe(false);
    expect(automatic('Equip commander {2}')).toBe(true);
  });
});

describe('encore, embalm and eternalize (CR 702.141, 702.128, 702.129)', () => {
  it('encore: a token for each opponent, with haste, that must attack that opponent and is sacrificed at the next end step', () => {
    const giant = readCard('Test Giant', 'Creature — Giant', '{4}{G}', 'When this creature enters, you gain 2 life.\nEncore {3}{G}', '4/4');
    const t = playTable({ players: 3, graveyards: [[giant], [], []], libraries: [deck(), deck(), deck()] });
    const at = derived(t, 'Test Giant').abilities.findIndex((a) => a.ir.kind === 'activated');
    const turn = t.sc.state.turn.number;
    t.activate(0, 'Test Giant', at);
    expect([countNamed(t, 'Test Giant'), t.life(0), t.sc.state.zones.exile.length]).toStrictEqual([2, 44, 1]);
    // Attacking with nothing is refused: they attack if able.
    expect(() => fight(t, [])).toThrow(/attacks this combat if able/);
    advance(t, endOf(turn));
    expect([t.life(1), t.life(2), countNamed(t, 'Test Giant')]).toStrictEqual([36, 36, 0]);
  });
  it('eternalize: a 4/4 black Zombie besides, with no mana cost; embalm: white, its own size', () => {
    const witness = (kw: string) => readCard('Test Witness', 'Creature — Human Shaman', '{2}{G}', kw + ' {3}{G}', '2/1');
    for (const [kw, color, size] of [['Eternalize', 'B', 4], ['Embalm', 'W', 2]] as const) {
      const t = playTable({ graveyards: [[witness(kw)], []] });
      t.activate(0, 'Test Witness', derived(t, 'Test Witness').abilities.findIndex((a) => a.ir.kind === 'activated'));
      const token = t.sc.find('Test Witness', { zone: 'battlefield' });
      const d = chars(t.sc.state, t.sc.lib, token.id);
      expect([d.colors, d.power, d.manaValue, d.subtypes]).toStrictEqual([[color], size, 0, ['Human', 'Shaman', 'Zombie']]);
    }
  });
  it('exile from the graveyard as a cost works for any ability', () => {
    const relic = readCard('Test Memory', 'Artifact', '{1}', '{2}, Exile this card from your graveyard: Draw a card.');
    const t = playTable({ graveyards: [[relic], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Memory', 0);
    expect([t.sc.find('Test Memory').zone, t.hand(0).length]).toStrictEqual(['exile', 1]);
    // On the battlefield it cannot be activated.
    const there = playTable({ battlefield: [[relic], []] });
    expect(playableActions(there.sc.state, there.sc.lib, 0).some((h) => h.action.t === 'activate')).toBe(false);
  });
});

describe('copies as a spell is cast (CR 702.69, 702.144)', () => {
  const zap = readCard('Test Doom', 'Sorcery', '{B}', 'Destroy all creatures.');
  const bear = (n: number) => readCard('Test Bear ' + n, 'Creature — Bear', '{G}', '', '2/2');
  it('gravestorm counts the permanents put into graveyards from the battlefield this turn', () => {
    const harvest = readCard('Test Harvest', 'Sorcery', '{B}', 'You gain 1 life.\nGravestorm');
    const t = playTable({ hands: [[zap, harvest], []], battlefield: [[bear(1), bear(2)], [bear(3)]] });
    t.cast(0, 'Test Doom');
    t.cast(0, 'Test Harvest');
    expect(t.life(0)).toBe(44);
  });
  it('demonstrate: a copy for the caster and one for an opponent, or neither', () => {
    const lesson = () => readCard('Test Lesson', 'Sorcery', '{B}', 'Draw a card.\nDemonstrate');
    const t = playTable({ hands: [[lesson()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Lesson', say(true));
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([2, 1]);
    const no = playTable({ hands: [[lesson()], []], libraries: [deck(), deck()] });
    no.cast(0, 'Test Lesson', say(false));
    expect([no.hand(0).length, no.hand(1).length]).toStrictEqual([1, 0]);
  });
});

describe('job select and echo (CR 702.182, 702.30)', () => {
  it('job select makes a Hero that carries the Equipment', () => {
    const wand = readCard('Test Wand', 'Artifact — Equipment', '{2}', 'Job select\nEquipped creature gets +1/+2.\nEquip {3}');
    const t = playTable({ hands: [[wand], []] });
    t.cast(0, 'Test Wand');
    const hero = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.subtypes.includes('Hero'));
    expect([hero?.power, hero?.toughness, hero?.colors]).toStrictEqual([2, 3, []]);
  });
  it('echo asks once, in the first upkeep after it came', () => {
    const guide = () => readCard('Test Guide', 'Creature — Spirit', '{1}{W}', 'Echo {W}', '2/2');
    const plains = (): CardSpec => basic('Plains', 'Test Plains');
    const paid = playTable({ hands: [[guide()], []], battlefield: [[plains()], []], libraries: [deck(20), deck(20)] });
    paid.cast(0, 'Test Guide');
    const choose: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    advance(paid, mainOf(0, paid.sc.state.turn.number), choose);
    expect(paid.sc.find('Test Guide').zone).toBe('battlefield');
    const lands = paid.sc.state.turn.number;
    const before = paid.asked.length;
    advance(paid, mainOf(0, lands), choose);
    expect(paid.asked.slice(before).some((p) => p.body.k === 'yesNo')).toBe(false);
    expect(paid.sc.find('Test Guide').zone).toBe('battlefield');
    const unpaid = playTable({ hands: [[guide()], []], libraries: [deck(20), deck(20)] });
    unpaid.cast(0, 'Test Guide');
    advance(unpaid, mainOf(0, unpaid.sc.state.turn.number));
    expect(unpaid.sc.find('Test Guide').zone).toBe('graveyard');
  });
});

describe('monstrosity, adapt, populate and discover (CR 701.37, 701.46, 701.36, 701.57)', () => {
  it('monstrosity happens once, and what asks whether it is monstrous knows', () => {
    const wyrm = readCard('Test Wyrm', 'Creature — Dragon', '{G}', '{2}{G}: Monstrosity 3.\nWhen this creature becomes monstrous, draw a card.\nAs long as this creature is monstrous, it has trample.', '2/2');
    const t = playTable({ battlefield: [[wyrm], []], libraries: [deck(), deck()] });
    expect(derived(t, 'Test Wyrm').keywords).not.toContain('trample');
    t.activate(0, 'Test Wyrm', 0);
    t.activate(0, 'Test Wyrm', 0);
    expect([countersOf(t, 'Test Wyrm'), t.hand(0).length, derived(t, 'Test Wyrm').keywords.includes('trample')]).toStrictEqual([3, 1, true]);
  });
  it('adapt asks for no +1/+1 counter', () => {
    const newt = readCard('Test Newt', 'Creature — Salamander', '{G}', '{G}: Adapt 2.', '1/1');
    const t = playTable({ battlefield: [[newt], []] });
    t.activate(0, 'Test Newt', 0);
    t.activate(0, 'Test Newt', 0);
    expect(countersOf(t, 'Test Newt')).toBe(2);
  });
  it('populate copies a creature token of your choice, and does nothing without one', () => {
    const maker = readCard('Test Maker', 'Sorcery', '{G}', 'Create a 3/3 green Beast creature token.');
    const seed = () => readCard('Test Seed', 'Sorcery', '{G}', 'Populate.');
    const t = playTable({ hands: [[maker, seed()], []], battlefield: [[readCard('Test Bear', 'Creature — Bear', '{G}', '', '2/2')], []] });
    t.cast(0, 'Test Maker');
    t.cast(0, 'Test Seed');
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).power).sort()).toStrictEqual([2, 3, 3]);
    const none = playTable({ hands: [[seed()], []], battlefield: [[readCard('Test Bear', 'Creature — Bear', '{G}', '', '2/2')], []] });
    none.cast(0, 'Test Seed');
    expect([none.sc.state.zones.battlefield.length, none.asked.map((p) => p.body.k)]).toStrictEqual([1, ['pay']]);
  });
  it('discover: the card may be cast free, else it goes to hand; the rest go to the bottom', () => {
    const quest = () => readCard('Test Quest', 'Sorcery', '{G}', 'Discover 3.');
    const big = readCard('Test Big', 'Sorcery', '{4}{G}', 'You gain 9 life.');
    const small = readCard('Test Small', 'Sorcery', '{2}{G}', 'You gain 5 life.');
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[quest()], []], libraries: [[basic('Forest', 'Top Forest'), big, small, basic('Forest', 'Low Forest')], []] });
      t.cast(0, 'Test Quest', say(yes));
      expect([t.life(0), t.sc.find('Test Small').zone, t.sc.find('Test Big').zone, t.sc.state.zones.library[0]?.length]).toStrictEqual([yes ? 45 : 40, yes ? 'graveyard' : 'hand', 'library', 3]);
    }
  });
  it('what is close to these but says more is not read', () => {
    for (const text of ['When this creature enters, populate twice.', 'When this creature enters, discover.', '{G}: Monstrosity.', 'When this creature enters, adapt.']) expect([text, automatic(text)]).toStrictEqual([text, false]);
  });
});
