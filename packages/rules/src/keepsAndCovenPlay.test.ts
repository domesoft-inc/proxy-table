// Read from invented card text and played: keeping one permanent of each kind (CR 101.4), exiling,
// sacrificing and coming back (CR 608.2c), "for the first time each turn" with a condition (CR
// 603.2h, 603.4), what was cast in a main phase, coven, moving any number of counters (CR 122.5),
// all creature types, one mana of any colour among permanents, and the opponents attacked this turn.
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { allChars, chars } from './characteristics.js';
import { hasSubtype } from './state.js';
import { aimAt, both, countersOf, fight, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const spell = (name: string, text: string, type = 'Sorcery', cost = '{1}'): CardSpec => readCard(name, type, cost, text);
const plain = (name: string, type: string): CardSpec => written(name, type, '{1}', '', type.includes('Creature') ? { pt: '1/1' } : {});
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const deck = (): CardSpec[] => [basic('Plains'), basic('Plains'), basic('Plains'), basic('Plains')];
/** Chooses by name whenever one of these is offered. */
const keep = (...names: string[]): Chooser => (p, on) => {
  if (p.body.k !== 'chooseObjects') return undefined;
  const id = p.body.from.find((x) => names.includes(on.names([x])[0] as string));
  return id === undefined ? undefined : { k: 'chooseObjects', objs: [id] };
};

describe('one of each kind is kept', () => {
  const field = (): CardSpec[][] => [
    [plain('Elf A', 'Creature — Elf'), plain('Elf B', 'Creature — Elf'), plain('Myr A', 'Artifact Creature — Myr'), basic('Forest')],
    [plain('Orc A', 'Creature — Orc'), plain('Orc B', 'Creature — Orc'), plain('Ring B', 'Artifact'), plain('Oath B', 'Enchantment'), basic('Swamp')],
  ];
  it('you choose for every player; lands stay, and one permanent may be two of the kinds', () => {
    const t = playTable({ hands: [[spell('Test Arrogance', 'For each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker. Then each player sacrifices all other nonland permanents they control.')], []], battlefield: field() });
    t.cast(0, 'Test Arrogance', keep('Myr A', 'Orc B'));
    expect(there(t)).toStrictEqual(['Forest', 'Myr A', 'Oath B', 'Orc B', 'Ring B', 'Swamp']);
    expect(t.asked.every((p) => p.seat === 0)).toBe(true);
  });
  it('each player chooses their own, lands among the kinds; the rest goes at once', () => {
    const t = playTable({ hands: [[spell('Test Cataclysm', 'Each player chooses from among the permanents they control an artifact, a creature, an enchantment, and a land, then sacrifices the rest.')], []], battlefield: field().map((x, i) => [...x, basic(i === 0 ? 'Plains' : 'Island')]) });
    const events = t.cast(0, 'Test Cataclysm', keep('Elf B', 'Plains', 'Orc A', 'Island'));
    expect(there(t)).toStrictEqual(['Elf B', 'Island', 'Myr A', 'Oath B', 'Orc A', 'Plains', 'Ring B']);
    expect(new Set(t.asked.map((p) => p.seat))).toStrictEqual(new Set([0, 1]));
    expect(events.filter((e) => e.e.k === 'zone' && e.e.to === 'graveyard').length).toBeGreaterThan(3);
  });
});

it('exiles creature cards, sacrifices creatures, and only the exiled cards come back, to their owners', () => {
  const t = playTable({ hands: [[spell('Test Dance', 'Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield.')], []],
    battlefield: [[plain('Elf A', 'Creature — Elf'), plain('Ring A', 'Artifact')], [plain('Orc A', 'Creature — Orc')]], graveyards: [[plain('Elf B', 'Creature — Elf'), plain('Ring B', 'Artifact')], [plain('Orc B', 'Creature — Orc'), plain('Orc C', 'Creature — Orc')]] });
  t.cast(0, 'Test Dance');
  expect(there(t)).toStrictEqual(['Elf B', 'Orc B', 'Orc C', 'Ring A']);
  expect([chars(t.sc.state, t.sc.lib, t.sc.id('Orc B')).controller, t.sc.find('Elf A').zone, t.sc.find('Ring B').zone]).toStrictEqual([1, 'graveyard', 'graveyard']);
});

describe('the first attack each turn', () => {
  const dragon = readCard('Test Dragon', 'Creature — Dragon', '{1}', "Whenever this creature attacks for the first time each turn, if it's attacking the player with the most life or tied for most life, untap all attacking creatures. After this phase, there is an additional combat phase.", '1/1');
  it('gives one more combat, not another for the attack in it', () => {
    const t = playTable({ battlefield: [[dragon], []], libraries: [deck(), deck()] });
    fight(t, [['Test Dragon', 1]]);
    // Two combats: untapped after the first attack, not after the second.
    expect([t.life(1), t.sc.find('Test Dragon').status.tapped, t.sc.state.turn.combats]).toStrictEqual([38, true, 2]);
  });
  it('an attack that did not meet the condition is still the first', () => {
    const t = playTable({ battlefield: [[dragon, basic('Plains')], []], hands: [[spell('Test Haste', 'Untap all creatures you control. After this main phase, there is an additional combat phase.')], []], libraries: [deck(), deck()] });
    t.sc.state.players[1]!.life = 20;
    fight(t, [['Test Dragon', 1]]);
    expect(t.sc.find('Test Dragon').status.tapped).toBe(true);
    t.sc.state.players[1]!.life = 60;
    t.cast(0, 'Test Haste');
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    // Untapped by the spell, it attacks again: now the player has the most life, but it is the second attack.
    const events = fight(t, [['Test Dragon', 1]]);
    expect([events.filter((e) => e.e.k === 'attack').length, t.sc.find('Test Dragon').status.tapped]).toStrictEqual([1, true]);
  });
});

it('a second target only for a spell cast in your main phase', () => {
  const dust = readCard('Test Dust', 'Instant', '{1}', 'Exile target artifact or enchantment. If you cast this spell during your main phase, you may exile up to one other target artifact or enchantment.');
  const left = (seat: number): string[] => {
    const t = playTable({ hands: seat === 0 ? [[dust], []] : [[], [dust]], battlefield: [[plain('Ring A', 'Artifact'), plain('Ring B', 'Artifact')], []], libraries: [deck(), deck()] });
    if (seat === 1) t.d.pass(0);
    t.cast(seat, 'Test Dust', both(say(true), seat === 0 ? aimAt(['Ring A'], ['Ring B']) : aimAt(['Ring A'])));
    return there(t);
  };
  expect([left(0), left(1)]).toStrictEqual([[], ['Ring B']]);
});

it('coven counts different powers, as they are now', () => {
  const augur = readCard('Test Augur', 'Enchantment', '{1}', 'You may look at the top card of your library any time.\nCoven — As long as you control three or more creatures with different powers, you may cast creature spells from the top of your library.');
  const may = (...powers: number[]): boolean => {
    const t = playTable({ battlefield: [[augur, ...powers.map((p, i) => creature('Test Elf ' + i, '{1}', p, 1))], []], libraries: [[creature('Test Top', '{1}', 1, 1), ...deck()], []] });
    return legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id('Test Top'));
  };
  expect([may(1, 1, 2), may(1, 2, 3), may(1, 2)]).toStrictEqual([false, true, false]);
});

it('moves any number of counters onto other creatures; what is given to itself stays', () => {
  const ancient = readCard('Test Ancient', 'Creature — Elemental', '{1}', 'At the beginning of your upkeep, you may move any number of +1/+1 counters from this creature onto other creatures.', '0/3');
  const t = playTable({ battlefield: [[placed(ancient, { counters: { '+1/+1': 4 } }), creature('Test Elf', '{1}', 1, 1)], [creature('Test Orc', '{1}', 1, 1)]], libraries: [deck(), deck()], turn: { active: 1 } });
  t.d.run((s) => s.turn.active === 0 && s.zones.stack.length > 0);
  t.settle(both(say(true), (p, on) => (p.body.k === 'divide' ? { k: 'divide', amounts: p.body.among.map((x) => ({ 'Test Ancient': 1, 'Test Elf': 2, 'Test Orc': 1 })[('obj' in x ? on.names([x.obj])[0] : '') as string] ?? 0) } : undefined)));
  expect([countersOf(t, 'Test Ancient'), countersOf(t, 'Test Elf'), countersOf(t, 'Test Orc')]).toStrictEqual([1, 2, 1]);
});

it('a land becomes a creature of every creature type and stays a land, until end of turn', () => {
  const vault = readCard('Test Vault', 'Land', '', "{1}: This land becomes a 2/2 creature with all creature types until end of turn. It's still a land.");
  const t = playTable({ battlefield: [[vault], []], libraries: [deck(), deck()] });
  t.activate(0, 'Test Vault', 0);
  const now = () => chars(t.sc.state, t.sc.lib, t.sc.id('Test Vault'));
  expect([now().types.slice().sort(), now().power, hasSubtype(now(), 'Goblin'), hasSubtype(now(), 'Forest')]).toStrictEqual([['creature', 'land'], 2, true, false]);
  t.d.run((s) => s.turn.active === 1);
  expect([now().types, hasSubtype(now(), 'Goblin')]).toStrictEqual([['land'], false]);
});

it('one mana of a colour among your legendary permanents, and none without a colour', () => {
  const plaza = readCard('Test Plaza', 'Land', '', '{T}: Add one mana of any color among legendary permanents you control.');
  const made = (cost: string | null): string => {
    const t = playTable({ pools: ['', ''], battlefield: [[plaza, creature('Test Elf', '{G}', 1, 1), ...(cost === null ? [] : [written('Test King', 'Legendary Creature — Orc', cost, '', { pt: '1/1' })])], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Plaza'), ability: 0, choice: null });
    t.settle();
    return (t.sc.state.players[0]?.pool ?? []).map((u) => u.type).join('');
  };
  expect([made('{R}'), made(null)]).toStrictEqual(['R', '']);
});

it('counts the opponents you attacked this turn, before an amount and after X', () => {
  const horn = readCard('Test Horn', 'Enchantment', '{1}', 'Whenever you attack, for each opponent you attacked this turn, create a tapped and attacking 2/1 red Warrior creature token with haste.');
  const map = readCard('Test Map', 'Enchantment', '{1}', 'Whenever you attack, exile the top X cards of your library, where X is the number of opponents you attacked this turn. Until the end of your next turn, you may play those cards.');
  const t = playTable({ players: 3, battlefield: [[horn, map, creature('Test Orc', '{1}', 1, 1), creature('Test Elf', '{1}', 1, 1)], [], []], libraries: [deck(), deck(), deck()] });
  fight(t, [['Test Orc', 1], ['Test Elf', 2]]);
  expect(allChars(t.sc.state, t.sc.lib, 'battlefield').filter((d) => d.name === 'Warrior').length).toBe(2);
  expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Plains', 'Plains']);
});

it('gives hexproof to the source and to the others alike', () => {
  const ship = readCard('Test Ship', 'Artifact', '{1}', 'During your turn, ~ and creatures you control have hexproof.');
  const t = playTable({ battlefield: [[ship, creature('Test Elf', '{1}', 1, 1), plain('Ring A', 'Artifact')], [creature('Test Orc', '{1}', 1, 1)]], libraries: [deck(), deck()] });
  const has = (): string[] => allChars(t.sc.state, t.sc.lib, 'battlefield').filter((d) => d.keywords.includes('hexproof')).map((d) => d.name).sort();
  expect(has()).toStrictEqual(['Test Elf', 'Test Ship']);
  t.d.run((s) => s.turn.active === 1);
  expect(has()).toStrictEqual([]);
});

it('gains half X life, rounded down', () => {
  const t = playTable({ hands: [[spell('Test Half', 'You gain half X life, rounded down.', 'Sorcery', '{X}{G}')], []] });
  t.cast(0, 'Test Half', (p) => (p.body.k === 'x' ? { k: 'x', x: 5 } : undefined));
  expect(t.life(0)).toBe(42);
});

it('near misses stay by hand', () => {
  const read = (text: string, type = 'Sorcery'): boolean => readings(written('Test Words', type, '{1}', text)).includes('understood');
  for (const text of ['For each player, you choose from among the permanents that player controls an artifact and a Goblin. Then each player sacrifices all other nonland permanents they control.',
    'Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they discarded this way onto the battlefield.',
    'You gain half X life.', 'If you cast this spell during their main phase, draw a card.']) expect([text, read(text)]).toStrictEqual([text, false]);
  for (const text of ['{T}: Add one mana of any color among legendary permanents your opponents control.', 'Whenever a creature you control attacks for the first time each turn, if you control a Goblin, draw a card.',
    '{1}: Move any number of +1/+1 counters from target creature onto other creatures.']) expect([text, read(text, 'Artifact')]).toStrictEqual([text, false]);
});
