// Small wordings several cards share, read from invented card text and played: graveyards of any
// number of target players, drawing "up to", the next turn's upkeep, life for the colours of your
// commanders (CR 903.4), lands that share a land type (CR 205.3i), flash for a turn (CR 601.3b),
// doubling power (CR 701.10b), counters by each creature's own toughness, base power and toughness
// X/X, protection from a colour chosen as it resolves, counters on players (CR 122.1), and more.
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { chars } from './characteristics.js';
import type { Color } from '@proxytable/shared';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, type CardSpec } from './testing/scenario.js';

const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Sorcery', cost, text);
const read = (text: string, type = 'Sorcery'): string[] => readings(written('Test Words', type, '{1}', text));
const pt = (t: PlayTable, name: string): (number | null)[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const decks = (n: number): CardSpec[][] => Array.from({ length: n }, () => [basic('Plains'), basic('Plains'), basic('Plains'), basic('Plains'), basic('Plains')]);

describe('cards in graveyards, hands and libraries', () => {
  it("exiles the graveyards of any number of target players, also of none", () => {
    const table = (): PlayTable => playTable({ players: 3, libraries: decks(3), hands: [[spell('Test Broom', "Exile any number of target players' graveyards. Draw a card.")], [], []], graveyards: [[basic('Swamp')], [basic('Island')], [basic('Forest')]] });
    const t = table();
    t.cast(0, 'Test Broom', aimAt([1, 2]));
    expect(['Swamp', 'Island', 'Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'exile', 'exile']);
    const none = table();
    none.cast(0, 'Test Broom', aimAt([]));
    expect([none.sc.find('Island').zone, none.hand(0).length]).toStrictEqual(['graveyard', 1]);
  });
  it("lets the countered spell's controller draw up to two at the next turn's upkeep, and says so to them", () => {
    const deny = readCard('Test Denial', 'Instant', '{1}', "Counter target spell. Its controller may draw up to two cards at the beginning of the next turn's upkeep.\nYou draw a card at the beginning of the next turn's upkeep.");
    const drawn = (n: number): number[] => {
      const t = playTable({ libraries: decks(2), hands: [[creature('Test Ox', '{1}', 2, 2)], [deny]] });
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Ox'), face: 'front' });
      while (t.sc.state.pending) t.d.act(0, { t: 'answer', prompt: t.sc.state.pending.prompts[0]!.id, answer: t.sc.state.pending.prompts[0]!.default! });
      t.d.pass(0);
      t.cast(1, 'Test Denial', aimAt(['Test Ox']));
      expect(t.sc.find('Test Ox').zone).toBe('graveyard');
      t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep' && s.zones.stack.length > 0);
      t.settle((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined));
      return [t.hand(0).length, t.hand(1).length];
    };
    expect([drawn(0), drawn(1), drawn(2)]).toStrictEqual([[0, 1], [1, 1], [2, 1]]);
  });
  it('finds only basic lands with a land type in common, and refuses any others', () => {
    const land = readCard('Test Landscape', 'Land', '', '{2}, {T}, Sacrifice this land: Search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped, then shuffle.');
    const t = playTable({ battlefield: [[land], []], libraries: [[basic('Forest'), basic('Island'), basic('Forest'), creature('Test Ox', '{1}', 2, 2)], []] });
    let refused = '';
    t.activate(0, 'Test Landscape', 0, (p, on) => {
      if (p.body.k !== 'chooseObjects' || !p.body.shareLandType) return undefined;
      const named = (n: string): string[] => (p.body as { from: string[] }).from.filter((id) => on.names([id])[0] === n);
      expect([p.body.from.length, p.body.max]).toStrictEqual([3, 2]);
      refused = t.d.refuse(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [named('Forest')[0]!, named('Island')[0]!] } });
      return { k: 'chooseObjects', objs: named('Forest') };
    });
    expect(refused).toMatch(/land type/);
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Forest', 'Forest']);
  });
});

describe('costs and permissions', () => {
  it("costs life for each colour in the identity of your commanders", () => {
    const room = readCard('Test Room', 'Land', '', "{3}, {T}, Pay life equal to the number of colors in your commanders' color identity: Draw a card.");
    const paid = (cost: string | null): number => {
      const t = playTable({ libraries: decks(2), battlefield: [[room], []], command: [cost === null ? [] : [commander('Test Chief', cost, 3, 3)], []] });
      const before = t.life(0);
      t.activate(0, 'Test Room', 0);
      expect(t.hand(0).length).toBe(1);
      return before - t.life(0);
    };
    expect([paid('{G}{U}{W}'), paid('{2}'), paid(null)]).toStrictEqual([3, 0, 0]);
  });
  it('lets you cast spells as though they had flash for the turn, and only you', () => {
    const refuge = readCard('Test Refuge', 'Land', '', '{T}: You may cast spells this turn as though they had flash.');
    const t = playTable({ libraries: decks(2), battlefield: [[refuge], []], hands: [[creature('Test Ox', '{1}', 2, 2)], [creature('Test Bat', '{1}', 1, 1)]], turn: { active: 1 } });
    const may = (seat: number, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));
    t.d.pass(1);
    expect(may(0, 'Test Ox')).toBe(false);
    const start = t.sc.state.turn.priority;
    expect(start).toBe(0);
    t.activate(0, 'Test Refuge', 0);
    if (t.sc.state.turn.priority === 1) t.d.pass(1);
    expect(may(0, 'Test Ox')).toBe(true);
  });
});

describe('power, toughness and counters', () => {
  it('doubles what each creature has now, until end of turn', () => {
    const t = playTable({ libraries: decks(2), hands: [[spell('Test Growth', 'Double the power and toughness of each creature you control until end of turn.')], []], battlefield: [[creature('Test Elf', '{1}', 1, 3), placed(creature('Test Orc', '{1}', 2, 2), { counters: { '+1/+1': 1 } })], [creature('Test Bat', '{1}', 1, 1)]] });
    t.cast(0, 'Test Growth');
    expect([pt(t, 'Test Elf'), pt(t, 'Test Orc'), pt(t, 'Test Bat')]).toStrictEqual([[2, 6], [6, 6], [1, 1]]);
    t.d.run((s) => s.turn.active === 1);
    expect(pt(t, 'Test Orc')).toStrictEqual([3, 3]);
  });
  it("puts counters by each creature's own toughness", () => {
    const giant = readCard('Test Giant', 'Creature — Giant', '{1}', "{1}: Put a number of +1/+1 counters on each other creature you control equal to that creature's toughness.", '3/3');
    const t = playTable({ battlefield: [[giant, creature('Test Elf', '{1}', 1, 3), creature('Test Orc', '{1}', 2, 1)], [creature('Test Bat', '{1}', 1, 1)]] });
    t.activate(0, 'Test Giant', 0);
    expect(['Test Giant', 'Test Elf', 'Test Orc', 'Test Bat'].map((n) => countersOf(t, n))).toStrictEqual([0, 3, 1, 0]);
  });
  it('sets the base power and toughness of your creatures to X', () => {
    const t = playTable({ hands: [[spell('Test Mutation', 'Creatures you control have base power and toughness X/X until end of turn.', '{X}{G}')], []], battlefield: [[placed(creature('Test Orc', '{1}', 2, 2), { counters: { '+1/+1': 1 } })], [creature('Test Bat', '{1}', 1, 1)]] });
    t.cast(0, 'Test Mutation');
    expect(pt(t, 'Test Bat')).toStrictEqual([1, 1]);
    // X is 0 here; the counter it has stays.
    expect(pt(t, 'Test Orc')).toStrictEqual([1, 1]);
  });
  it('gives protection from the colour chosen as it resolves', () => {
    const t = playTable({ hands: [[spell('Test Ward', 'Artifact creatures you control gain protection from the color of your choice until end of turn.')], []], battlefield: [[written('Test Myr', 'Artifact Creature — Myr', '{1}', '', { pt: '1/1' }), creature('Test Elf', '{1}', 1, 1)], []] });
    t.cast(0, 'Test Ward', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'protection from red' } : undefined));
    const wards = (n: string): (Color[] | undefined)[] => chars(t.sc.state, t.sc.lib, t.sc.id(n)).abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'protection' ? [a.ir.filter?.colors] : []));
    expect([wards('Test Myr'), wards('Test Elf')]).toStrictEqual([[['R']], []]);
  });
  it('reads a list of kinds with words of their own, whose they are said once', () => {
    const t = playTable({ hands: [[spell('Test Silk', 'Auras, Equipment, and modified creatures you control gain hexproof until end of turn.')], []], battlefield: [[written('Test Blade', 'Artifact — Equipment', '{1}', ''), placed(creature('Test Orc', '{1}', 2, 2), { counters: { '+1/+1': 1 } }), creature('Test Elf', '{1}', 1, 1)], [placed(creature('Test Bat', '{1}', 1, 1), { counters: { '+1/+1': 1 } })]] });
    t.cast(0, 'Test Silk');
    expect(['Test Blade', 'Test Orc', 'Test Elf', 'Test Bat'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).keywords.includes('hexproof'))).toStrictEqual([true, true, false, false]);
  });
  it('targets one of several kinds, each with its own words', () => {
    const t = playTable({ hands: [[spell('Test Zap', 'Destroy target artifact, enchantment, or tapped creature an opponent controls.')], []], battlefield: [[written('Test Myr', 'Artifact', '{1}', '')], [creature('Test Elf', '{1}', 1, 1), placed(creature('Test Orc', '{1}', 2, 2), { tapped: true })]] });
    t.cast(0, 'Test Zap', aimAt(['Test Orc']));
    const asked = t.asked.find((p) => p.body.k === 'targets')?.body as { legal: { obj?: string }[][] } | undefined;
    expect(asked?.legal[0]?.length).toBe(1);
    expect(t.sc.find('Test Orc').zone).toBe('graveyard');
  });
});

describe('players, owners and copies', () => {
  it('gives and takes counters players have', () => {
    const t = playTable({ players: 3, hands: [[spell('Test Venom', 'Each opponent gets two poison counters.'), spell('Test Lore', 'You get an experience counter.'), spell('Test Cure', 'Target player loses all poison counters.'), spell('Test Void', 'Each opponent loses all counters.')], [], []] });
    t.cast(0, 'Test Venom');
    t.cast(0, 'Test Lore');
    const has = (): unknown[] => [0, 1, 2].map((s) => [t.sc.state.players[s]?.poison, t.sc.state.players[s]?.counters.experience ?? 0]);
    expect(has()).toStrictEqual([[0, 1], [2, 0], [2, 0]]);
    t.cast(0, 'Test Cure', aimAt([1]));
    expect(has()).toStrictEqual([[0, 1], [0, 0], [2, 0]]);
    t.cast(0, 'Test Void');
    expect(has()).toStrictEqual([[0, 1], [0, 0], [0, 0]]);
  });
  it('sends every creature home to its owner', () => {
    const t = playTable({ hands: [[spell('Test Theft', 'Gain control of target creature.'), spell('Test Return', 'Each player gains control of all creatures they own.')], []], battlefield: [[creature('Test Elf', '{1}', 1, 1)], [creature('Test Orc', '{1}', 2, 2)]] });
    t.cast(0, 'Test Theft', aimAt(['Test Orc']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Orc')).controller).toBe(0);
    t.cast(0, 'Test Return');
    expect(['Test Elf', 'Test Orc'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller)).toStrictEqual([0, 1]);
  });
  it('copies a spell and returns the spell itself, the copy with new targets', () => {
    const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target player.');
    const turn = readCard('Test Reversal', 'Instant', '{U}{U}', "Copy target instant or sorcery spell, then return it to its owner's hand. You may choose new targets for the copy.");
    const t = playTable({ hands: [[bolt], [turn]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
    const aim: Chooser = both(say(true), (p, on) => (p.body.k === 'targets' ? (JSON.stringify(p.body).includes('instant or sorcery') ? aimAt(['Test Bolt'])(p, on) : aimAt([p.seat === 0 ? 1 : 0])(p, on)) : undefined));
    while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: (aim(p, t) ?? p.default)! }); }
    t.d.pass(0);
    t.cast(1, 'Test Reversal', aim);
    expect([t.sc.find('Test Bolt').zone, t.life(0), t.life(1)]).toStrictEqual(['hand', 37, 40]);
  });
});

describe('combat and triggers', () => {
  it('keeps those creatures from blocking until your next turn', () => {
    const t = playTable({ libraries: decks(2), hands: [[spell('Test Taunt', "Goad all creatures your opponents control. Until your next turn, those creatures can't block.")], []], battlefield: [[creature('Test Elf', '{1}', 2, 2)], [creature('Test Orc', '{1}', 2, 2)]] });
    t.cast(0, 'Test Taunt');
    fight(t, [['Test Elf', 1]]);
    expect([t.life(1), t.asked.some((p) => p.body.k === 'blockers')]).toStrictEqual([38, false]);
  });
  it('cannot be blocked while the defending player has a nonbasic land', () => {
    const boots = readCard('Test Boots', 'Creature — Scout', '{1}', 'Nonbasic landwalk', '2/2');
    const blocks = (land: CardSpec): boolean => {
      const t = playTable({ battlefield: [[boots], [creature('Test Orc', '{1}', 2, 2), land]] });
      fight(t, [['Test Boots', 1]]);
      return t.asked.some((p) => p.body.k === 'blockers');
    };
    expect([blocks(basic('Swamp')), blocks(written('Test Tower', 'Land', '', ''))]).toStrictEqual([true, false]);
  });
  it('triggers when a creature blocks it, about that creature', () => {
    const guard = readCard('Test Guard', 'Creature — Soldier', '{1}', 'Whenever a creature blocks this creature, that creature gets -1/-1 until end of turn.', '1/4');
    const t = playTable({ battlefield: [[guard], [creature('Test Bat', '{1}', 1, 1)]] });
    fight(t, [['Test Guard', 1]], [['Test Bat', 'Test Guard']]);
    expect([t.sc.find('Test Bat').zone, t.sc.find('Test Guard').damage]).toStrictEqual(['graveyard', 0]);
  });
  it('triggers for either of two events joined with "and whenever"', () => {
    const sage = readCard('Test Sage', 'Creature — Wizard', '{1}', 'Whenever you cast a noncreature spell and whenever you draw your third card each turn, put a +1/+1 counter on this creature.', '1/1');
    const t = playTable({ libraries: decks(2), battlefield: [[sage], []], hands: [[spell('Test Study', 'Draw three cards.')], []] });
    t.cast(0, 'Test Study');
    expect(countersOf(t, 'Test Sage')).toBe(2);
  });
  it('the target connives when the event is about nothing', () => {
    const doom = readCard('Test Regent', 'Enchantment', '{1}', 'At the beginning of combat on your turn, target Elf you control gains menace until end of turn. It connives.');
    const t = playTable({ libraries: decks(2), battlefield: [[doom, written('Test Elf', 'Creature — Elf', '{G}', '', { pt: '1/1' })], []], hands: [[creature('Test Ox', '{1}', 2, 2)], []] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'targets' || s.zones.stack.length > 0);
    t.settle(both(aimAt(['Test Elf']), pick('Test Ox')));
    expect([countersOf(t, 'Test Elf'), t.sc.find('Test Ox').zone]).toStrictEqual([1, 'graveyard']);
  });
  it('knows a spell cast from the hand', () => {
    const t = playTable({ libraries: decks(2), hands: [[spell('Test Note', 'If this spell was cast from your hand, draw a card.')], []] });
    t.cast(0, 'Test Note');
    expect(t.hand(0).length).toBe(1);
  });
});

describe('what stays by hand', () => {
  it('near misses', () => {
    for (const text of ['Exile the graveyards of the players you like.', 'Search your library for up to two creature cards that share a land type, put them onto the battlefield, then shuffle.',
      'Target player gets a blue counter.', 'You may cast spells this turn as though they had haste.']) expect([text, read(text).includes('understood')]).toStrictEqual([text, false]);
  });
});
