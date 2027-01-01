// Amounts and small wordings several cards share: cards in another player's hand, an amount of each
// player's own, two counts together, "a number of counters equal to", "each of up to two", "except for",
// "unless you sacrifice", and mana for your commander or for two kinds of spell.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countNamed, countersOf, fight, pick, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare ' + i));
const spell = (name: string, text: string): CardSpec => readCard(name, 'Sorcery', '{R}', text);
const beast = (name: string, text = '', pt = '2/2', type = 'Beast'): CardSpec => readCard(name, 'Creature — ' + type, '{G}', text, pt);
/** How many creatures of a subtype a seat's side of the table has, by what they are and not what they are called. */
const kinds = (t: PlayTable, sub: string): number => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes(sub)).length;
const size = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return d.power + '/' + d.toughness; };

describe('amounts', () => {
  it("draws as many as target opponent holds (CR 402.3)", () => {
    const t = playTable({ hands: [[spell('Echo', "Draw cards equal to the number of cards in target opponent's hand.")], deck(3)], libraries: [deck(), deck()] });
    t.cast(0, 'Echo');
    expect(t.hand(0)).toHaveLength(3);
  });
  it('each opponent by their own hand, and by their own loss this turn', () => {
    const t = playTable({ players: 3, pools: ['RRR', '', ''], hands: [[spell('Storm Wing', "~ deals damage to each opponent equal to the number of cards in that player's hand.")], deck(1), deck(4)] });
    const before = [t.life(1), t.life(2)];
    t.cast(0, 'Storm Wing');
    expect([before[0]! - t.life(1), before[1]! - t.life(2)]).toStrictEqual([1, 4]);
    const ruin = readCard('Ruin', 'Enchantment', '{B}', 'At the beginning of each end step, each opponent loses life equal to the life that player lost this turn.');
    const u = playTable({ pools: ['R', ''], battlefield: [[ruin], []], hands: [[spell('Jab', '~ deals 3 damage to each player.')], []], libraries: [deck(), deck()] });
    const life = [u.life(0), u.life(1)];
    u.cast(0, 'Jab');
    advance(u, mainOf(1, u.sc.state.turn.number));
    expect([life[0]! - u.life(0), life[1]! - u.life(1)]).toStrictEqual([3, 6]);
  });
  it('lands and land cards in the graveyard together', () => {
    const t = playTable({ battlefield: [[beast('Moss', '~ gets +1/+1 for each land you control and each land card in your graveyard.', '0/0'), basic('Forest', 'A'), basic('Forest', 'B')], [basic('Forest', 'C')]], graveyards: [[basic('Forest', 'D')], [basic('Forest', 'E')]] } as Parameters<typeof playTable>[0]);
    expect(size(t, 'Moss')).toBe('3/3');
  });
  it("tokens by the destroyed enchantment's mana value (CR 608.2h)", () => {
    const t = playTable({ hands: [[spell('Turnover', "Destroy target enchantment. Create X 1/1 green Saproling creature tokens, where X is that enchantment's mana value.")], []], battlefield: [[], [readCard('Veil', 'Enchantment', '{2}{W}', '')]] });
    t.cast(0, 'Turnover');
    expect([countNamed(t, 'Veil'), kinds(t, 'Saproling')]).toStrictEqual([0, 3]);
  });
  it('creatures attacking you, not those attacking another player (CR 506.2)', () => {
    const web = readCard('Web', 'Instant', '{R}', 'Create X 1/2 green Spider creature tokens with reach, where X is the number of creatures attacking you.');
    const t = playTable({ players: 3, hands: [[], [web], []], pools: ['', '', ''], battlefield: [[beast('A'), beast('B'), beast('C')], [basic('Mountain', 'Peak')], []] });
    t.d.run((s) => s.turn.step === 'declareAttackers' && s.pending !== null);
    const p = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [['A', 1], ['B', 1], ['C', 2]].map(([n, s]) => ({ id: t.sc.id(n as string), target: { player: s as number } })) } });
    t.d.run((s) => s.turn.priority === 1);
    t.cast(1, 'Web', (p1) => (p1.body.k === 'blockers' ? { k: 'blockers', blocks: [] } : undefined));
    expect(kinds(t, 'Spider')).toBe(2);
  });
  it('a number of counters equal to its power', () => {
    const coach = beast('Coach', "At the beginning of combat on your turn, put a number of +1/+1 counters equal to ~'s power on another target creature you control.", '3/3');
    const t = playTable({ battlefield: [[coach, beast('Pup')], []], libraries: [deck(), deck()] });
    fight(t, [], [], aimAt(['Pup']));
    expect(countersOf(t, 'Pup')).toBe(3);
  });
});

describe('small wordings', () => {
  it('"each of up to two Soldiers you control": chosen as it is done, no target', () => {
    const t = playTable({ hands: [[spell('Drill', 'Put a +1/+1 counter on each of up to two Soldiers you control.')], []], battlefield: [[beast('A', '', '1/1', 'Soldier'), beast('B', '', '1/1', 'Soldier'), beast('C', '', '1/1', 'Soldier')], []] });
    t.cast(0, 'Drill', pick('A', 'C'));
    expect(['A', 'B', 'C'].map((n) => countersOf(t, n))).toStrictEqual([1, 0, 1]);
  });
  it('"all permanents except for artifacts and lands"', () => {
    const t = playTable({ hands: [[spell('Reset', 'Destroy all permanents except for artifacts and lands.')], []], battlefield: [[beast('A'), basic('Forest', 'B')], [readCard('Ore', 'Artifact', '{1}', ''), readCard('Veil', 'Enchantment', '{1}', '')]] });
    t.cast(0, 'Reset');
    expect(['A', 'B', 'Ore', 'Veil'].map((n) => countNamed(t, n))).toStrictEqual([0, 1, 1, 0]);
  });
  it('"sacrifice ~ unless you sacrifice a land" (CR 118.12a)', () => {
    for (const yes of [true, false]) {
      const t = playTable({ battlefield: [[beast('Hunger', 'At the beginning of your upkeep, sacrifice ~ unless you sacrifice a land.'), basic('Forest', 'Glade'), basic('Forest', 'Grove')], []], libraries: [deck(), deck()] });
      advance(t, mainOf(0, t.sc.state.turn.number), both(say(yes), pick('Glade')));
      expect(['Hunger', 'Glade', 'Grove'].map((n) => countNamed(t, n))).toStrictEqual(yes ? [1, 0, 1] : [0, 1, 1]);
    }
  });
  it('"each opponent sacrifices ... and you return ...": the second half is yours', () => {
    const t = playTable({ hands: [[spell('Bargain', 'Each opponent sacrifices a creature of their choice and you return up to one target creature card from your graveyard to your hand.')], []], battlefield: [[beast('Mine')], [beast('Theirs')]], graveyards: [[beast('Lost')], []] } as Parameters<typeof playTable>[0]);
    t.cast(0, 'Bargain', aimAt(['Lost']));
    expect([countNamed(t, 'Mine'), countNamed(t, 'Theirs'), t.names(t.hand(0))]).toStrictEqual([1, 0, ['Lost']]);
  });
  it('"any number of target players each lose 2 life and sacrifice a creature": the same players do both, and you do neither (CR 115.1, 608.2c)', () => {
    const toll = spell('Toll', 'Any number of target opponents each lose 2 life and sacrifice a creature of their choice. You draw a card.');
    const t = playTable({ players: 4, pools: ['R', '', '', ''], hands: [[toll], [], [], []], battlefield: [[beast('Mine')], [beast('A')], [beast('B')], [beast('C')]], libraries: [deck(), deck(), deck(), deck()] });
    const life = [0, 1, 2, 3].map((s) => t.life(s));
    t.cast(0, 'Toll', aimAt([1, 3]));
    expect(t.asked.filter((p) => p.body.k === 'targets')).toHaveLength(1);
    expect(life.map((n, s) => n - t.life(s))).toStrictEqual([0, 2, 0, 2]);
    expect(['Mine', 'A', 'B', 'C'].map((n) => countNamed(t, n))).toStrictEqual([1, 0, 1, 0]);
    expect(t.hand(0)).toHaveLength(1);
    // A verb that does not fit those players is not given to you.
    expect(readings(written('Odd', 'Sorcery', '{R}', 'Any number of target players each lose 2 life and put a +1/+1 counter on target creature.'))).not.toStrictEqual(['understood']);
  });
  it('two lands returned as a cost', () => {
    const t = playTable({ pools: ['G', ''], battlefield: [[beast('Moss', "{G}, Return two lands you control to their owner's hand: Draw a card."), basic('Forest', 'A'), basic('Forest', 'B')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Moss', 0);
    expect([countNamed(t, 'A') + countNamed(t, 'B'), t.hand(0).length]).toStrictEqual([0, 3]);
  });
  it('a token named with "of"', () => {
    const t = playTable({ hands: [[spell('Den', 'Create a 0/1 red Kobold creature token named Imps of the Keep.')], []] });
    t.cast(0, 'Den');
    expect(countNamed(t, 'Imps of the Keep')).toBe(1);
  });
  it('not read: an amount nobody can say', () => {
    expect(readings(written('Odd', 'Sorcery', '{R}', "Draw cards equal to the number of cards in target opponent's library."))).not.toStrictEqual(['understood']);
    expect(readings(written('Odd', 'Sorcery', '{R}', 'Destroy all permanents except for three artifacts you control.'))).not.toStrictEqual(['understood']);
  });
});

describe('mana for some spells only (CR 106.6)', () => {
  const castable = (rock: string, cards: CardSpec[], commander?: CardSpec): string[] => cards.filter((card) => {
    const t = playTable({ pools: ['', ''], hands: [[card], []], battlefield: [[readCard('Rock', 'Artifact', '{1}', rock)], []] } as Parameters<typeof playTable>[0]);
    if (card === commander) { const o = t.sc.find(card.card.name); const c = t.sc.state.cards[o.card as string]; if (c) c.commander = true; }
    try { t.cast(0, card.card.name); } catch { return false; }
    return countNamed(t, card.card.name) === 1;
  }).map((c) => c.card.name);
  const imp = readCard('Imp', 'Creature — Imp', '{1}', '', '1/1');
  const spark = readCard('Spark', 'Creature — Elemental', '{1}', '', '1/1');
  const orb = readCard('Orb', 'Artifact Creature — Golem', '{X}{1}', '', '1/1');
  const colossus = readCard('Colossus', 'Artifact Creature — Golem', '{5}', '', '5/5');
  it('your commander', () => {
    expect(castable('{T}: Add {C}{C}. Spend this mana only to cast your commander.', [imp, spark], spark)).toStrictEqual(['Spark']);
  });
  it('either of two descriptions, one of them {X} in the cost', () => {
    expect(castable('{T}: Add {C}{C}{C}{C}{C}. Spend this mana only to cast spells with mana value 5 or greater or spells with {X} in their mana costs.', [imp, orb, colossus])).toStrictEqual(['Orb', 'Colossus']);
  });
  it('Elemental spells or abilities of Elemental sources', () => {
    expect(castable('{T}: Add {C}{C}. Spend this mana only to cast Elemental spells or activate abilities of Elemental sources.', [imp, spark])).toStrictEqual(['Spark']);
  });
});
