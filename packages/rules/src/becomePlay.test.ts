// "Becomes", "loses all abilities", base power and toughness, switching them (CR 613.1d-f, 613.4,
// 205.1a-b), from invented card text to what happens at the table: each card is written as rules
// text, compiled, and played through engine.apply.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { Prompt } from './prompts.js';
import type { Derived, GameState, Step } from './state.js';
import { isSummoningSick } from './state.js';
import { aimAt, fight, playTable, written, type PlayTable, readCard } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const d = (t: PlayTable, name: string): Derived => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const pt = (t: PlayTable, name: string): [number | null, number | null] => [d(t, name).power, d(t, name).toughness];
const equip = (t: PlayTable, name: string): number => d(t, name).abilities.findIndex((a) => a.ir.kind === 'activated');
const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));

/**
 * Plays on until that step of this turn with somebody holding priority and nothing going on:
 * these creatures attack, everything else takes its default. Returns the creatures that were
 * offered as attackers.
 */
function toStep(t: PlayTable, step: Step, attacks: [string, number][] = []): string[] {
  const offered: string[] = [];
  for (let i = 0; i < 300; i++) {
    const state: GameState = t.sc.state;
    if (state.turn.step === step && state.turn.priority !== null && !state.pending && state.zones.stack.length === 0) return offered;
    const waiting = waitingOn(state)[0];
    if (!waiting) throw new Error('toStep: nobody to wait for');
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('toStep: no default');
    if (fallback.t !== 'answer') { t.d.act(waiting.seat, fallback); continue; }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    if (prompt.body.k === 'attackers') offered.push(...t.names(prompt.body.options.map((o) => o.id)));
    const answer = prompt.body.k === 'attackers' ? { k: 'attackers' as const, attacks: attacks.map(([name, seat]) => ({ id: t.sc.id(name), target: { player: seat } })) } : fallback.answer;
    t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer });
  }
  throw new Error('toStep: never reached ' + step);
}

const growth = readCard('Test Growth', 'Instant', '{G}', 'Target creature gets +3/+3 until end of turn.');
const wings = readCard('Test Wings', 'Instant', '{U}', 'Target creature gains flying until end of turn.');
const bear = written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('a land that becomes a creature (CR 205.1b, 613.1d-e, 613.4b, 302.6)', () => {
  const diner = readCard('Test Diner', 'Land', '', "{T}: Add {R}.\n{2}{R}{W}: Test Diner becomes a 2/2 red and white Clown creature until end of turn. It's still a land.");

  it('is a 2/2 red and white Clown land creature for the turn, takes a pump, attacks, and is a land again', () => {
    const t = playTable({ hands: [[growth], []], battlefield: [[diner], []], libraries: [deck(), deck()] });
    expect(d(t, 'Test Diner')).toMatchObject({ types: ['land'], power: null, toughness: null, colors: [] });
    t.activate(0, 'Test Diner', 1);
    expect(d(t, 'Test Diner')).toMatchObject({ types: ['land', 'creature'], subtypes: ['Clown'], colors: ['W', 'R'], power: 2, toughness: 2, basePower: 2, partial: false });
    // It kept its own abilities (CR 205.1b says nothing of abilities).
    expect(d(t, 'Test Diner').abilities.filter((a) => a.ir.kind === 'activated')).toHaveLength(2);
    // CR 613.4c: the pump comes after the base power and toughness, whenever each began.
    t.cast(0, 'Test Growth', aimAt(['Test Diner']));
    expect(pt(t, 'Test Diner')).toStrictEqual([5, 5]);
    // It was here before this turn began: no summoning sickness (CR 302.6).
    fight(t, [['Test Diner', 1]]);
    expect(t.life(1)).toBe(35);
    // CR 514.2: the effect ends with the turn.
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 400);
    expect(d(t, 'Test Diner')).toMatchObject({ types: ['land'], subtypes: [], colors: [], power: null, toughness: null });
    expect(t.sc.state.effects).toStrictEqual([]);
  });

  it('a land played this turn is summoning sick as a creature (CR 302.6)', () => {
    const t = playTable({ hands: [[diner], []], battlefield: [[bear], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Diner'), face: 'front' });
    t.activate(0, 'Test Diner', 1);
    expect(d(t, 'Test Diner').types).toStrictEqual(['land', 'creature']);
    expect(isSummoningSick(t.sc.state, t.sc.find('Test Diner'))).toBe(true);
    // It is not among the creatures that may attack; the Bear, here since before the turn, is.
    expect(toStep(t, 'declareAttackers', [['Test Bear', 1]])).toStrictEqual(['Test Bear']);
  });
});

describe('an Aura that makes a land a creature (CR 613.1d, 613.4b, 506.4)', () => {
  const colossus = readCard('Test Colossus', 'Enchantment — Aura', '{2}{G}', 'Enchant land\nEnchanted land is a 4/4 Giant Archer creature. It is still a land.');
  const snuff = readCard('Test Snuff', 'Instant', '{W}', 'Destroy target enchantment.');

  it('the land is a 4/4 Giant Archer while enchanted; when the Aura goes during combat it leaves combat and deals no damage', () => {
    const t = playTable({ hands: [[colossus], [snuff]], battlefield: [[basic('Forest')], [basic('Plains')]] });
    t.cast(0, 'Test Colossus', aimAt(['Forest']));
    expect(d(t, 'Forest')).toMatchObject({ types: ['land', 'creature'], subtypes: ['Forest', 'Giant', 'Archer'], power: 4, toughness: 4 });
    // Its land type still gives it its mana ability (CR 305.6).
    expect(d(t, 'Forest').abilities.some((a) => a.origin.k === 'intrinsic')).toBe(true);
    toStep(t, 'declareAttackers', [['Forest', 1]]);
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Forest')]);
    t.d.pass(0);
    // (The mana that floated at the start is gone by now: the Plains pays.)
    t.cast(1, 'Test Snuff', aimAt(['Test Colossus']));
    expect(d(t, 'Forest')).toMatchObject({ types: ['land'], power: null });
    expect(t.sc.state.turn.combat?.attackers ?? []).toStrictEqual([]);
    t.d.run((s) => s.turn.step === 'main2', 200);
    expect(t.life(1)).toBe(40);
  });
});

describe('"loses all abilities and becomes ..." (CR 613.1d-f, 613.6, 613.7)', () => {
  const curse = readCard('Test Curse', 'Sorcery', '{1}{G}{U}', 'Target artifact or creature loses all abilities and becomes a green Elk creature with base power and toughness 3/3.');
  const captain = readCard('Test Captain', 'Creature — Soldier', '{1}{W}{W}', 'Flying\nOther Soldiers you control get +1/+1 and have vigilance.', '2/2');
  const recruit = written('Test Recruit', 'Creature — Soldier', '{W}', '', { pt: '1/1' });
  const haste = readCard('Test Spur', 'Instant', '{R}', 'Target creature gains haste until end of turn.');

  it('types, colour and base power and toughness are replaced, a counter stays, and its static ability stops working', () => {
    const t = playTable({ hands: [[curse, haste, wings], []], battlefield: [[placed(captain, { counters: { '+1/+1': 1 } }), recruit], []] });
    expect(d(t, 'Test Recruit')).toMatchObject({ power: 2, toughness: 2, keywords: ['vigilance'] });
    // Given before the Curse: it goes with the rest (CR 613.7).
    t.cast(0, 'Test Spur', aimAt(['Test Captain']));
    expect(d(t, 'Test Captain').keywords).toStrictEqual(['flying', 'haste']);
    t.cast(0, 'Test Curse', aimAt(['Test Captain']));
    expect(d(t, 'Test Captain')).toMatchObject({ types: ['creature'], subtypes: ['Elk'], colors: ['G'], keywords: [], abilities: [], basePower: 3, baseToughness: 3, power: 4, toughness: 4, partial: false });
    // CR 613.8a: the ability that gave the others +1/+1 is gone before it could apply.
    expect(d(t, 'Test Recruit')).toMatchObject({ power: 1, toughness: 1, keywords: [] });
    // Given after: it has it (CR 613.7).
    t.cast(0, 'Test Wings', aimAt(['Test Captain']));
    expect(d(t, 'Test Captain').keywords).toStrictEqual(['flying']);
    // No duration was said: it lasts (CR 611.2a).
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 400);
    expect(d(t, 'Test Captain')).toMatchObject({ subtypes: ['Elk'], power: 4, toughness: 4, keywords: [] });
  });

  it('an Equipment that becomes a creature this way is no Equipment any more and falls off (CR 205.1a, 704.5n)', () => {
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {1}');
    const t = playTable({ hands: [[curse], []], battlefield: [[blade, bear], []] });
    t.activate(0, 'Test Blade', equip(t, 'Test Blade'), aimAt(['Test Bear']));
    expect(pt(t, 'Test Bear')).toStrictEqual([4, 2]);
    t.cast(0, 'Test Curse', aimAt(['Test Blade']));
    expect(d(t, 'Test Blade')).toMatchObject({ types: ['creature'], subtypes: ['Elk'], power: 3, toughness: 3 });
    expect(t.sc.find('Test Blade').attachedTo).toBeNull();
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
  });
});

describe('two "becomes" effects (CR 613.7: the later timestamp wins in each layer)', () => {
  const sheep = readCard('Test Baa', 'Instant', '{W}', 'Target creature becomes a 0/1 Sheep until end of turn.');
  const frog = readCard('Test Ribbit', 'Instant', '{U}', 'Target creature loses all abilities and becomes a green Frog with base power and toughness 1/1 until end of turn.');

  it.each<[string, string[], Partial<Derived>]>([
    ['Sheep then Frog', ['Test Baa', 'Test Ribbit'], { subtypes: ['Frog'], power: 1, toughness: 1, colors: ['G'] }],
    // The Sheep says nothing of colours or abilities: those of the Frog stay.
    ['Frog then Sheep', ['Test Ribbit', 'Test Baa'], { subtypes: ['Sheep'], power: 0, toughness: 1, colors: ['G'], keywords: [] }],
  ])('%s', (_name, order, want) => {
    const flier = readCard('Test Hawk', 'Creature — Bird', '{1}{W}', 'Flying', '1/3');
    const t = playTable({ hands: [[sheep, frog], []], battlefield: [[flier], []] });
    for (const name of order) t.cast(0, name, aimAt(['Test Hawk']));
    expect(d(t, 'Test Hawk')).toMatchObject({ types: ['creature'], ...want });
  });
});

describe('base power and toughness, and switching (CR 613.4b-d)', () => {
  it('"Other creatures have base power and toughness 1/1": counters and pumps still count, the source is left alone', () => {
    const king = readCard('Test Leveller', 'Creature — Giant', '{3}{W}', 'Other creatures have base power and toughness 1/1.', '5/5');
    const ogre = written('Test Ogre', 'Creature — Ogre', '{3}{R}', '', { pt: '4/4' });
    const t = playTable({ hands: [[growth], []], battlefield: [[king, placed(ogre, { counters: { '+1/+1': 1 } })], [bear]] });
    expect([pt(t, 'Test Leveller'), pt(t, 'Test Ogre'), pt(t, 'Test Bear')]).toStrictEqual([[5, 5], [2, 2], [1, 1]]);
    t.cast(0, 'Test Growth', aimAt(['Test Ogre']));
    expect(pt(t, 'Test Ogre')).toStrictEqual([5, 5]);
    expect(d(t, 'Test Ogre')).toMatchObject({ basePower: 1, baseToughness: 1 });
  });

  it('"switch target creature\'s power and toughness" comes last, after a pump made later (CR 613.4d)', () => {
    const flip = readCard('Test Topsy', 'Instant', '{U}', "Switch target creature's power and toughness until end of turn.");
    const wall = written('Test Wall', 'Creature — Wall', '{1}{W}', '', { pt: '1/4' });
    const t = playTable({ hands: [[flip, growth], []], battlefield: [[wall], []] });
    t.cast(0, 'Test Topsy', aimAt(['Test Wall']));
    expect(pt(t, 'Test Wall')).toStrictEqual([4, 1]);
    // +3/+3 on a 1/4 is 4/7, then switched: 7/4.
    t.cast(0, 'Test Growth', aimAt(['Test Wall']));
    expect(pt(t, 'Test Wall')).toStrictEqual([7, 4]);
  });

  it('"it has base power 0 until your next turn" lasts through the other player\'s turn', () => {
    const sap = readCard('Test Sap', 'Sorcery', '{B}', 'Target creature has base power 0 until your next turn.');
    const t = playTable({ hands: [[sap], []], battlefield: [[], [bear]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Sap', aimAt(['Test Bear']));
    expect(pt(t, 'Test Bear')).toStrictEqual([0, 2]);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 400);
    expect(pt(t, 'Test Bear')).toStrictEqual([0, 2]);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.priority === 0, 400);
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
  });
});

describe('a static ability with a condition, given to other permanents (CR 613.1f, 613.7a)', () => {
  it('"Creatures you control have \"This creature gets +1/+1 as long as you control a Swamp.\"": each sees its own controller\'s lands', () => {
    const hive = readCard('Test Hive', 'Enchantment', '{1}{B}', 'Creatures you control have "This creature gets +1/+1 as long as you control a Swamp."');
    const cub = written('Test Cub', 'Creature — Bear', '{G}', '', { pt: '1/1' });
    const dry = playTable({ battlefield: [[hive, bear], [cub]] });
    expect([pt(dry, 'Test Bear'), d(dry, 'Test Bear').partial]).toStrictEqual([[2, 2], false]);
    const wet = playTable({ battlefield: [[hive, bear, basic('Swamp')], [cub]] });
    expect([pt(wet, 'Test Bear'), pt(wet, 'Test Cub'), d(wet, 'Test Bear').partial]).toStrictEqual([[3, 3], [1, 1], false]);
  });

  it('a creature that loses all abilities after being given one no longer has it (CR 613.7)', () => {
    const drill = readCard('Test Sergeant', 'Enchantment', '{1}{W}', 'Creatures you control have "Other creatures you control get +1/+1."');
    const cub = written('Test Cub', 'Creature — Bear', '{G}', '', { pt: '1/1' });
    const hush = readCard('Test Hush', 'Instant', '{U}', 'Target creature loses all abilities until end of turn.');
    const t = playTable({ hands: [[hush], []], battlefield: [[drill, bear, cub], []] });
    expect([pt(t, 'Test Bear'), pt(t, 'Test Cub')]).toStrictEqual([[3, 3], [2, 2]]);
    t.cast(0, 'Test Hush', aimAt(['Test Bear']));
    // The Bear no longer pumps the Cub; the Cub still pumps the Bear.
    expect([pt(t, 'Test Bear'), pt(t, 'Test Cub')]).toStrictEqual([[3, 3], [1, 1]]);
  });
});

describe('the creature a player chose (CR 608.2d)', () => {
  it('"Target opponent chooses a creature they control. Until your next turn, it has base power 0."', () => {
    const sap = readCard('Test Wither', 'Sorcery', '{1}{B}', 'Target opponent chooses a creature they control. Until your next turn, it has base power 0.');
    const ogre = written('Test Ogre', 'Creature — Ogre', '{3}{R}', '', { pt: '4/4' });
    const t = playTable({ hands: [[sap], []], battlefield: [[bear], [placed(ogre, { counters: { '+1/+1': 1 } })]] });
    t.cast(0, 'Test Wither', aimAt([1]));
    expect(pt(t, 'Test Ogre')).toStrictEqual([1, 5]);
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
  });
});

describe('losing abilities as a static ability (CR 613.1f, 613.8)', () => {
  const spur = readCard('Test Spur', 'Instant', '{R}', 'Target creature gains haste until end of turn.');

  it('"Creatures with haste lose haste" also takes haste given later: the grant applies first (CR 613.8a)', () => {
    const frost = readCard('Test Frost', 'Enchantment', '{2}{U}', 'Creatures with haste lose haste.');
    const runner = readCard('Test Runner', 'Creature — Goblin', '{R}', 'Haste\nTrample', '2/1');
    const t = playTable({ hands: [[spur], []], battlefield: [[frost, runner, bear], []] });
    expect(d(t, 'Test Runner').keywords).toStrictEqual(['trample']);
    t.cast(0, 'Test Spur', aimAt(['Test Bear']));
    expect(d(t, 'Test Bear')).toMatchObject({ keywords: [], partial: false });
  });

  it('"Equipped creature gets +10/+0 and loses all abilities": its own abilities and an earlier grant go, the bonus and a counter stay', () => {
    const ball = readCard('Test Anvil', 'Artifact — Equipment', '{2}', 'Equipped creature gets +10/+0 and loses all abilities.\nEquip {1}');
    const hawk = readCard('Test Hawk', 'Creature — Bird', '{1}{W}', 'Flying\nWhenever Test Hawk attacks, you gain 1 life.', '1/3');
    const t = playTable({ hands: [[spur], []], battlefield: [[ball, placed(hawk, { counters: { '+1/+1': 1 } })], []] });
    t.cast(0, 'Test Spur', aimAt(['Test Hawk']));
    t.activate(0, 'Test Anvil', equip(t, 'Test Anvil'), aimAt(['Test Hawk']));
    expect(d(t, 'Test Hawk')).toMatchObject({ power: 12, toughness: 4, keywords: [], abilities: [], partial: false });
    // Its attack trigger is gone with the rest.
    fight(t, [['Test Hawk', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 28]);
  });

  it('"Creatures your opponents control get -4/-0 and lose all abilities until end of turn": those there when it resolves (CR 611.2c)', () => {
    const hush = readCard('Test Silence', 'Sorcery', '{2}{U}{B}', 'Creatures your opponents control get -4/-0 and lose all abilities until end of turn.');
    const hawk = readCard('Test Hawk', 'Creature — Bird', '{1}{W}', 'Flying', '1/3');
    const late = readCard('Test Latecomer', 'Creature — Bird', '{W}', 'Flash\nFlying', '1/1');
    const t = playTable({ hands: [[hush], [late]], battlefield: [[bear], [hawk, basic('Plains')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Silence');
    expect(d(t, 'Test Hawk')).toMatchObject({ power: -3, toughness: 3, keywords: [] });
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
    // One that arrives later is not among them.
    t.d.pass(0);
    if (t.sc.state.turn.priority === 1) {
      t.cast(1, 'Test Latecomer');
      expect(d(t, 'Test Latecomer')).toMatchObject({ power: 1, keywords: ['flash', 'flying'] });
    }
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 400);
    expect(d(t, 'Test Hawk')).toMatchObject({ power: 1, keywords: ['flying'] });
  });

  it('a keyword counter on a creature that loses all abilities: the engine cannot tell which came first, and says "check this"', () => {
    const hush = readCard('Test Hush', 'Instant', '{U}', 'Target creature loses all abilities until end of turn.');
    const t = playTable({ hands: [[hush], []], battlefield: [[placed(bear, { counters: { flying: 1, '+1/+1': 1 } })], []] });
    expect(d(t, 'Test Bear')).toMatchObject({ keywords: ['flying'], power: 3, partial: false });
    t.cast(0, 'Test Hush', aimAt(['Test Bear']));
    // The +1/+1 counter is not an ability (CR 613.4c); the flying counter's keyword is taken, and flagged.
    expect(d(t, 'Test Bear')).toMatchObject({ keywords: [], power: 3, toughness: 3, partial: true });
  });

  it('"that permanent loses indestructible until end of turn" after the damage: it is destroyed (CR 704.5g)', () => {
    const smite = readCard('Test Smite', 'Sorcery', '{3}{R}', 'Test Smite deals 5 damage to target creature or planeswalker. That permanent loses indestructible until end of turn.');
    const idol = readCard('Test Idol', 'Creature — Golem', '{4}', 'Indestructible', '4/4');
    const t = playTable({ hands: [[smite], []], battlefield: [[], [idol]] });
    t.cast(0, 'Test Smite', aimAt(['Test Idol']));
    expect(t.sc.find('Test Idol').zone).toBe('graveyard');
  });
});

describe('"in addition to its other colors and types" (CR 205.1b, 105.3)', () => {
  it('creatures returned from the graveyard are black Zombies as well, from then on', () => {
    const rise = readCard('Test Rising', 'Sorcery', '{3}{B}{B}', 'Return all creature cards from your graveyard to the battlefield. They become black Zombies in addition to their other colors and types.');
    const elf = { ...written('Test Elf', 'Creature — Elf Druid', '{G}', '', { pt: '1/1' }) };
    elf.card = { ...elf.card, colors: ['G'] };
    const t = playTable({ hands: [[rise], []], graveyards: [[elf, bear], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rising');
    expect(t.sc.find('Test Elf').zone).toBe('battlefield');
    expect(d(t, 'Test Elf')).toMatchObject({ types: ['creature'], subtypes: ['Elf', 'Druid', 'Zombie'], colors: ['B', 'G'], power: 1 });
    expect(d(t, 'Test Bear').subtypes).toStrictEqual(['Bear', 'Zombie']);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 400);
    expect(d(t, 'Test Elf').subtypes).toContain('Zombie');
  });

  it('"return that card to the battlefield, but it is a black Zombie ...": the card that comes back is one (CR 400.7, 603.10a)', () => {
    const pact = readCard('Test Pact', 'Enchantment', '{2}{B}', 'Whenever a creature with a +1/+1 counter on it dies, return that card to the battlefield under your control, but it is a black Zombie in addition to its other colors and types.');
    const bolt = readCard('Test Zap', 'Instant', '{R}', 'Test Zap deals 5 damage to target creature.');
    const t = playTable({ hands: [[bolt], []], battlefield: [[pact], [placed(bear, { counters: { '+1/+1': 1 } })]] });
    t.cast(0, 'Test Zap', aimAt(['Test Bear']));
    const back = t.sc.find('Test Bear');
    expect([back.zone, back.controller, back.owner]).toStrictEqual(['battlefield', 0, 1]);
    expect(d(t, 'Test Bear')).toMatchObject({ subtypes: ['Bear', 'Zombie'], colors: ['B', 'G'], power: 2, toughness: 2 });
  });

  it('"It becomes a green Werewolf in addition to its other colors and types and it\'s goaded": both, and the count after sees it', () => {
    const moon = readCard('Test Moon', 'Enchantment', '{1}{G}', "At the beginning of your end step, put a stun counter on target creature you control. It becomes a green Werewolf in addition to its other colors and types and it's goaded. Then if you control three or more Werewolves, draw a card.");
    const wolf = (n: number): CardSpec => written('Test Howler ' + n, 'Creature — Werewolf', '{1}{G}', '', { pt: '2/2' });
    const t = playTable({ battlefield: [[moon, bear, wolf(1), wolf(2)], []], libraries: [deck(), deck()] });
    const hand = t.hand(0).length;
    t.d.run((s) => s.turn.step === 'end' && s.pending !== null, 200);
    t.settle(aimAt(['Test Bear']));
    expect(d(t, 'Test Bear')).toMatchObject({ subtypes: ['Bear', 'Werewolf'], colors: ['G'] });
    expect(t.sc.find('Test Bear').counters).toStrictEqual({ stun: 1 });
    // CR 701.15: goaded, which the engine keeps as "must attack" until your next turn.
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, e.objs])).toStrictEqual([['mustAttack', [t.sc.id('Test Bear')]]]);
    // The Bear is the third Werewolf.
    expect(t.hand(0).length).toBe(hand + 1);
  });

  it('a colour said with "in addition to its other types" is not guessed: by hand', () => {
    const odd = written('Test Oddity', 'Sorcery', '{B}', 'Target creature becomes a black Zombie in addition to its other types.');
    expect(odd.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['none', false]]);
  });
});
