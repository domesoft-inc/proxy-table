// Creatures that deal damage to each other, a price for less damage, clashes, a name nobody may use and sums of a few kinds:
// read, and one game for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Answer, Prompt } from './prompts.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countNamed, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 2, 2);
const cow = creature('Test Cow', '{2}{G}', 3, 3);
const elk = creature('Test Elk', '{4}{U}{U}', 2, 6);
const mana = Array.from({ length: 10 }, () => basic('Mountain'));
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const spell = (text: string, cost = '{R}', type = 'Sorcery') => readCard('Test Spell', type, cost, text);
const thing = (name: string, type: string, text: string) => readCard(name, type, '', text);
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

const TEXTS = [
  'Choose target creature you control and target creature an opponent controls. Each of those creatures deals damage equal to its toughness to the other.',
  'Target creature an opponent controls deals damage equal to its power to each other creature that player controls, then each of those creatures deals damage equal to its power to that creature.',
  'Choose target creature. Whenever that creature is dealt damage this turn, it deals that much damage to each other creature and each player.',
  'Test Spell deals X damage to target opponent or planeswalker and half X damage, rounded up, to you, where X is the number of Mountains you control.',
  "Test Spell deals 4 damage to any target unless that permanent's controller or that player pays {2}. If they do, Test Spell deals 2 damage to the permanent or player.",
  "Test Spell deals X damage to target player or planeswalker. That player or that planeswalker's controller may choose a creature they control and have Test Spell deal that damage to it instead.",
  "Counter target spell. Clash with an opponent. If you win, at the beginning of your next main phase, you may add an amount of {C} equal to that spell's mana value.",
  "Clash with an opponent, then return target creature to its owner's hand. If you win, you may put that creature on top of its owner's library instead.",
  "Choose a nonland card name. Target player reveals their hand. That player discards a card with that name. If they can't, you draw a card.",
  "Choose a card name. Until your next turn, spells with the chosen name can't be cast and lands with the chosen name can't be played.",
  'Counter target creature or legendary spell unless its controller pays {3}.',
  'Tap all creatures blocking target attacking creature. Prevent all combat damage that would be dealt this turn by that creature and each creature blocking it.',
  "Reveal any number of cards in your hand. You gain 2 life for each green mana symbol in those cards' mana costs.",
  'Reveal the top ten cards of your library. For each blue mana symbol in the mana costs of the revealed cards, target opponent mills a card. Then put the cards you revealed this way on the bottom of your library in any order.',
  'Target opponent sacrifices a creature of their choice for each black creature you control, then sacrifices a land of their choice for each red creature you control.',
  'Target player creates X 2/2 black Zombie creature tokens, then up to one target creature gets -1/-1 until end of turn for each Zombie that player controls.',
  'Until end of turn, creatures you control have base power and toughness X/X, where X is the number of cards you own in exile and in your graveyard that are instant cards, are sorcery cards, and/or have an Adventure.',
  'Create a 0/0 green Ooze creature token with trample. Put X +1/+1 counters on it, where X is two plus the total number of cards you own in exile and in your graveyard that are Oozes or are named Test Spell.',
  "Test Spell deals X damage to any target. If a creature dealt damage this way would die this turn, exile it instead.\nHellbent — If you have no cards in hand, this spell can't be countered and the damage can't be prevented.",
  "As an additional cost to cast this spell, tap an untapped creature you control.\nExile target tapped creature. Put a +1/+1 counter on the creature tapped to pay this spell's additional cost.",
  'Search your library and graveyard for five cards and exile the rest. Put the chosen cards on top of your library in any order. You lose half your life, rounded up.',
  'Exile all creatures. Each player creates a 0/0 green and blue Fractal creature token and puts a number of +1/+1 counters on it equal to the total power of creatures they controlled that were exiled this way.',
  "Return all creatures to their owners' hands. For each opponent who controlled a creature returned this way, you create two 1/1 blue Faerie creature tokens with flying.",
  "For each artifact or creature card in target opponent's graveyard, add {C} and you gain 1 life.",
  'Search your library for a Plains card. If target opponent controls more lands than you, you may search your library for an additional Plains card. Reveal those cards, put them into your hand, then shuffle.',
  "Counter target spell unless its controller pays {X}. If that player doesn't, they tap all lands with mana abilities they control and lose all unspent mana.",
] as const;
const [MUTUAL, AGAINST_REST, SPREADS, HALF_TO_YOU, LESS_FOR_MANA, CREATURE_INSTEAD, CLASH_MANA, HANDTOP, NAMED_FROM_HAND, BAN, EITHER, BLOCKERS_HELD, LIFE_FOR_SYMBOLS, MILLS_FOR_SYMBOLS, SACRIFICES_BY_COLOR, TOKENS_THEN_SHRINK, BASE_SIZE, COUNTERS_FOR_OWNED, , TAPPED_FOR_COST, KEEP_FIVE, TOKEN_OF_LOST_SIZE, TOKENS_PER_LOSER, MANA_AND_LIFE, ONE_MORE_BEHIND, UNPAID_TAPS] = TEXTS;

/** The same instructions with other nouns, numbers and verbs. */
const COUSINS = [
  'Search your library for three cards and exile the rest. Put those cards on top of your library in any order.',
  'Destroy all creatures. Each player creates a 0/0 green Ooze creature token and puts a number of +1/+1 counters on it equal to the total toughness of creatures they controlled that were destroyed this way.',
  'Destroy all artifacts. For each player who controlled an artifact destroyed this way, you create a 1/1 blue Faerie creature token with flying.',
  "For each land card in target player's graveyard, add {G} and you gain 2 life.",
  'Search your library for a creature card. If target opponent controls more creatures than you, you may search your library for an additional creature card. Reveal those cards, put them into your hand, then shuffle.',
  "Counter target spell unless its controller pays {3}. If they don't, they tap all lands they control and lose all unspent mana.",
] as const;
const [KEEP_THREE, , PER_LOST_ARTIFACT, GREEN_AND_LIFE, MORE_CREATURES, UNPAID_THREE] = COUSINS;
describe('read', () => {
  it.each([...TEXTS, ...COUSINS])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{X}{R}', text)).every((c) => c === 'understood')).toBe(true));
});

describe('damage', () => {
  it('each to the other, by toughness', () => {
    const t = playedWhole({ battlefield: [[...mana, elk], [cow, ant]], hands: [[spell(MUTUAL)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Elk'], ['Test Cow']));
    expect([t.sc.find('Test Cow').zone, t.sc.find('Test Elk').damage]).toStrictEqual(['graveyard', 3]);
  });
  it('one against all the others of its controller', () => {
    const t = playedWhole({ battlefield: [[...mana, cow], [elk, ant, bee]], hands: [[spell(AGAINST_REST)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Elk']));
    expect([t.sc.find('Test Ant').zone, t.sc.find('Test Bee').zone, t.sc.find('Test Elk').damage, t.sc.find('Test Cow').damage]).toStrictEqual(['graveyard', 'graveyard', 3, 0]);
  });
  it('dealt on to everything else', () => {
    const t = playedWhole({ battlefield: [[...mana, elk], [cow]], hands: [[spell(SPREADS), readCard('Test Jab', 'Instant', '{R}', 'Test Jab deals 2 damage to target creature.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Elk']));
    t.cast(0, 'Test Jab', aimAt(['Test Elk']));
    expect([t.sc.find('Test Elk').damage, t.sc.find('Test Cow').damage, t.life(0), t.life(1)]).toStrictEqual([2, 2, 38, 38]);
  });
  it('half of it to you, rounded up', () => {
    const t = playedWhole({ battlefield: [[...mana, basic('Mountain')], []], hands: [[spell(HALF_TO_YOU)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect([t.life(0), t.life(1)]).toStrictEqual([34, 29]);
  });
  it.each([[true, 38], [false, 36]])('less of it for mana: paid %s', (paid, life) => {
    const t = playedWhole({ battlefield: [[...mana], [basic('Mountain'), basic('Mountain')]], hands: [[spell(LESS_FOR_MANA)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt([1]), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: paid } : undefined)));
    expect(t.life(1)).toBe(life);
  });
  it.each([[true, 40, 'graveyard'], [false, 37, 'battlefield']] as const)('to a creature that player gives: %s', (given, life, zone) => {
    const t = playedWhole({ battlefield: [[...mana], [cow]], hands: [[spell(CREATURE_INSTEAD, '{X}{R}')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(x(3), aimAt([1]), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: given ? p.body.from.slice(0, 1) : [] } : undefined)));
    expect([t.life(1), t.sc.find('Test Cow').zone]).toStrictEqual([life, zone]);
  });
  it('none in combat by a creature and those that block it', () => {
    const t = playedWhole({ battlefield: [[...mana, cow], [bee]], hands: [[spell(BLOCKERS_HELD, '{R}', 'Instant')], []], libraries: [deck, deck] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const answer = (k: 'attackers' | 'blockers', a: Answer): void => {
      const p = t.sc.state.pending?.prompts.find((q) => q.body.k === k) as Prompt;
      t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: a });
    };
    answer('attackers', { k: 'attackers', attacks: [{ id: t.sc.id('Test Cow'), target: { player: 1 } }] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'blockers');
    answer('blockers', { k: 'blockers', blocks: [{ id: t.sc.id('Test Bee'), attackers: [t.sc.id('Test Cow')] }] });
    t.d.run((s) => s.turn.step === 'declareBlockers' && s.turn.priority === 0 && s.pending === null);
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    t.d.run((s) => s.turn.step === 'main2');
    expect([t.sc.find('Test Bee').status.tapped, t.sc.find('Test Bee').zone, t.sc.find('Test Bee').damage, t.sc.find('Test Cow').damage]).toStrictEqual([true, 'battlefield', 0, 0]);
  });
});

describe('clashes (CR 701.30)', () => {
  it.each([[[elk], 'library'], [[basic('Forest')], 'hand']] as const)('on top of the library for the winner', (top, zone) => {
    const t = playedWhole({ battlefield: [[...mana], [cow]], hands: [[spell(HANDTOP)], []], libraries: [[...top, ...deck], deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Cow']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined)));
    expect(t.sc.find('Test Cow').zone).toBe(zone);
  });
});

describe('counters for spells', () => {
  const answering = (top: typeof cow, text: string) => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[cow, spell(text, '{R}', 'Instant')], []], libraries: [[top, ...deck], deck], pools: ['WWWUUUBBBRRRGGG', ''] });
    t.put(0, 'Test Cow');
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    return t;
  };
  it('a creature or legendary spell, unless they pay', () => expect(answering(elk, EITHER).sc.find('Test Cow').zone).toBe('graveyard'));
  it('colorless mana in the next main phase for the winner', () => {
    const t = answering(elk, CLASH_MANA);
    expect(t.sc.find('Test Cow').zone).toBe('graveyard');
    t.d.run((s) => s.turn.step === 'main2' && s.zones.stack.length === 1);
    t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(JSON.stringify(t.sc.state.players[0]?.pool).match(/"C"/g)?.length).toBe(3);
  });
});

describe('names, sacrifices and sums', () => {
  const named = (name: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: name } : undefined);
  it.each([['Test Cow', 0, 0], ['Test Ant', 1, 1]] as const)('a card of the name %s out of a hand, or one drawn', (name, left, drawn) => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(NAMED_FROM_HAND)], [cow]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(named(name), aimAt([1])));
    expect([t.sc.state.zones.hand[1]?.length, t.sc.state.zones.hand[0]?.length]).toStrictEqual([left, drawn]);
  });
  it('a land of the chosen name is not played, another is', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(BAN), basic('Swamp'), basic('Island')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', named('Swamp'));
    expect(() => t.d.act(0, { t: 'playLand', obj: t.sc.id('Swamp'), face: 'front' })).toThrow();
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
    expect(t.sc.find('Island').zone).toBe('battlefield');
  });
  it('creatures for the black ones, lands for the red ones', () => {
    const t = playedWhole({ battlefield: [[...mana, creature('Test Imp', '{B}', 1, 1), creature('Test Cub', '{R}', 1, 1), creature('Test Kid', '{R}', 1, 1)], [cow, ant, basic('Island'), basic('Island'), basic('Island')]], hands: [[spell(SACRIFICES_BY_COLOR)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect([countNamed(t, 'Test Cow') + countNamed(t, 'Test Ant'), countNamed(t, 'Island')]).toStrictEqual([1, 1]);
  });
  it('Zombies, and a creature smaller by them', () => {
    const t = playedWhole({ battlefield: [[...mana], [elk]], hands: [[spell(TOKENS_THEN_SHRINK, '{X}{R}')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(x(2), aimAt([0], ['Test Elk'])));
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Test Elk').id).toughness).toBe(4);
  });
  it('mana symbols of a colour: in cards revealed', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(MILLS_FOR_SYMBOLS)], []], libraries: [[elk, elk, ...deck], deck] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect([t.sc.state.zones.graveyard[1]?.length, t.sc.state.zones.library[0]?.length]).toStrictEqual([4, 14]);
  });
  it('cards in exile and in the graveyard, of a kind', () => {
    const t = playedWhole({ battlefield: [[...mana, ant], []], hands: [[spell(BASE_SIZE)], []], graveyards: [[readCard('Test Old', 'Instant', '{R}', 'You gain 1 life.'), cow], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Test Ant').id).power).toBe(1);
  });
  it('mana symbols of a colour: in cards of the hand', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(LIFE_FOR_SYMBOLS), cow, ant], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(t.life(0)).toBe(44);
  });
  it('two and those in exile and in the graveyard', () => {
    const ooze = readCard('Test Ooze', 'Creature — Ooze', '{G}', '', '1/1');
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(COUNTERS_FOR_OWNED)], []], graveyards: [[ooze, cow], []], exile: [[ooze], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).find((o) => o?.kind === 'token');
    expect(made?.counters).toStrictEqual({ '+1/+1': 4 });
  });
  it('a counter on the creature tapped for it', () => {
    const t = playedWhole({ battlefield: [[...mana, ant], [{ spec: cow, tapped: true }]], hands: [[spell(TAPPED_FOR_COST)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Cow']));
    expect([t.sc.find('Test Cow').zone, t.sc.find('Test Ant').counters]).toStrictEqual(['exile', { '+1/+1': 1 }]);
  });
});

describe('one search, one graveyard, what a spell has just done', () => {
  it.each([[false, 'graveyard', true], [true, 'battlefield', false]] as const)('a spell paid for or not: paid %s', (paid, zone, spent) => {
    const t = playedWhole({ battlefield: [[], [...mana.slice(0, 4), thing('Test Spire', 'Land', '')]], hands: [[spell(UNPAID_TAPS, '{X}{U}', 'Instant')], [readCard('Test Crab', 'Creature — Crab', '{G}', 'Flash', '1/1')]], libraries: [deck, deck], pools: ['UUU', 'GGG'] });
    t.d.pass(0);
    t.put(1, 'Test Crab');
    t.d.pass(1);
    t.cast(0, 'Test Spell', both(x(2), aimAt(['Test Crab']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: paid } : undefined)));
    expect([t.sc.find('Test Crab').zone, t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Mountain' && t.sc.state.objects[id]?.status.tapped).length === 4, t.sc.find('Test Spire').status.tapped]).toStrictEqual([zone, spent, false]);
  });
  it('five cards of the library and the graveyard, the rest exiled, half the life gone', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(KEEP_FIVE)], []], libraries: [[ant, bee, cow, elk, ...deck], deck], graveyards: [[creature('Test Imp', '{B}', 1, 1), basic('Swamp')], []], life: [41, 40] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' && p.body.min === 5 ? { k: 'chooseObjects', objs: p.body.from.filter((id) => !['Forest', 'Swamp'].includes(t.names([id])[0] as string)) } : undefined));
    expect(t.names(t.sc.state.zones.library[0] as string[]).sort()).toStrictEqual(['Test Ant', 'Test Bee', 'Test Cow', 'Test Elk', 'Test Imp']);
    expect([t.sc.state.zones.exile.length, t.names(t.sc.state.zones.graveyard[0] as string[]), t.life(0)]).toStrictEqual([13, ['Test Spell'], 20]);
  });
  it('a token for each player, as large as what they lost', () => {
    const t = playedWhole({ battlefield: [[...mana, ant], [cow, bee]], hands: [[spell(TOKEN_OF_LOST_SIZE)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).filter((o) => o?.kind === 'token');
    expect(made.map((o) => [o?.controller, o?.counters['+1/+1']]).sort()).toStrictEqual([[0, 1], [1, 5]]);
  });
  it.each([[[cow], 2], [[], 0]] as const)('tokens for an opponent who lost a creature', (theirs, n) => {
    const t = playedWhole({ battlefield: [[...mana, ant], [...theirs]], hands: [[spell(TOKENS_PER_LOSER)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token')).toHaveLength(n);
  });
  it('mana and life for the cards of a graveyard', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(MANA_AND_LIFE)], []], graveyards: [[], [cow, ant, basic('Swamp')]], libraries: [deck, deck], pools: ['R', ''] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect([t.life(0), JSON.stringify(t.sc.state.players[0]?.pool).match(/"C"/g)?.length]).toStrictEqual([42, 2]);
  });
  it.each([[12, 2], [1, 1]] as const)('one Plains, or two against more lands: %i', (lands, n) => {
    const t = playedWhole({ battlefield: [[...mana], Array.from({ length: lands }, () => basic('Island'))], hands: [[spell(ONE_MORE_BEHIND)], []], libraries: [[basic('Plains'), basic('Plains'), basic('Plains'), ...deck], deck] });
    t.cast(0, 'Test Spell', both(aimAt([1]), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)));
    expect(t.hand(0)).toHaveLength(n);
  });
  it('the library alone, three cards kept', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(KEEP_THREE)], []], libraries: [[ant, bee, cow, elk, ...deck], deck], graveyards: [[basic('Swamp')], []] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' && p.body.min === 3 ? { k: 'chooseObjects', objs: p.body.from.filter((id) => ['Test Ant', 'Test Cow', 'Test Elk'].includes(t.names([id])[0] as string)) } : undefined));
    expect([t.names(t.sc.state.zones.library[0] as string[]).sort(), t.sc.state.zones.exile.length, t.names(t.sc.state.zones.graveyard[0] as string[])]).toStrictEqual([['Test Ant', 'Test Cow', 'Test Elk'], 13, ['Swamp', 'Test Spell']]);
  });
  it('a token for each player who lost an artifact', () => {
    const t = playedWhole({ battlefield: [[...mana, thing('Test Jar', 'Artifact', '')], [thing('Test Urn', 'Artifact', ''), thing('Test Cup', 'Artifact', '')]], hands: [[spell(PER_LOST_ARTIFACT)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token')).toHaveLength(2);
  });
  it('another color and another number for the cards of your own graveyard', () => {
    const t = playedWhole({ battlefield: [[...mana], []], hands: [[spell(GREEN_AND_LIFE)], []], graveyards: [[cow, basic('Island'), basic('Swamp')], []], libraries: [deck, deck], pools: ['R', ''] });
    t.cast(0, 'Test Spell', aimAt([0]));
    expect([t.life(0), JSON.stringify(t.sc.state.players[0]?.pool).match(/"G"/g)?.length]).toStrictEqual([44, 2]);
  });
  it.each([[[cow, bee], 2], [[], 1]] as const)('one creature card, or two against more creatures', (theirs, n) => {
    const t = playedWhole({ battlefield: [[...mana, ant], [...theirs]], hands: [[spell(MORE_CREATURES)], []], libraries: [[ant, bee, cow, ...deck], deck] });
    t.cast(0, 'Test Spell', both(aimAt([1]), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)));
    expect(t.hand(0)).toHaveLength(n);
  });
  it('a printed price, and every land tapped', () => {
    const t = playedWhole({ battlefield: [[], [...mana.slice(0, 4), thing('Test Spire', 'Land', '')]], hands: [[spell(UNPAID_THREE, '{U}', 'Instant')], [readCard('Test Crab', 'Creature — Crab', '{G}', 'Flash', '1/1')]], libraries: [deck, deck], pools: ['UUU', 'GGG'] });
    t.d.pass(0);
    t.put(1, 'Test Crab');
    t.d.pass(1);
    t.cast(0, 'Test Spell', both(aimAt(['Test Crab']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined)));
    expect([t.sc.find('Test Crab').zone, t.sc.find('Test Spire').status.tapped]).toStrictEqual(['graveyard', true]);
  });
});
