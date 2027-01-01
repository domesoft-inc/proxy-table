// Findings of a review of part 2 of the deck coverage: targets, casting, combat and triggers, each
// reproduced with invented cards before it was fixed.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import { emit, trimEvents } from './events.js';
import type { TargetReq } from './ir.js';
import type { ObjId, Target } from './state.js';
import { findSBAs } from './sba.js';
import { firstTargets } from './targetChoice.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countNamed, countersOf, fight, pick, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const way = (re: RegExp): Chooser => (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);
/** Whether the seat is offered this action with the card of that name. */
const offers = (t: PlayTable, seat: number, name: string, k: 'cast' | 'activate'): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === k && h.obj === t.sc.id(name));

describe('targets that share a type (CR 601.2c)', () => {
  it('are found among many that share none (G27)', () => {
    const ids = Array.from({ length: 60 }, (_x, i) => 'c' + i);
    const kinds = Object.fromEntries(ids.map((id, i) => [id, [i < 57 ? 'Kind' + i : 'Ox']]));
    const req = { what: 'object', min: 3, max: 3, text: 'three target creatures', share: 'creatureType', kinds } as unknown as TargetReq;
    expect(firstTargets([req], [ids.map((obj): Target => ({ obj }))])).toStrictEqual([['c57', 'c58', 'c59'].map((obj) => ({ obj }))]);
    // None at all: proved, whatever the number.
    expect(firstTargets([req], [ids.slice(0, 58).map((obj): Target => ({ obj }))])).toBeNull();
  });
  const herd = thing('Herd', 'Artifact', '{0}: Tap two target creatures that share a creature type. Tap another target creature.');
  const table = (...types: string[]): PlayTable => playTable({ battlefield: [[herd, ...types.map((type, i) => being('Beast ' + i, type, '2/2'))], []] });
  it('are offered beside "another target creature" (G28)', () => {
    expect(offers(table('Ox', 'Ox', 'Elk'), 0, 'Test Herd', 'activate')).toBe(true);
    expect(offers(table('Ox', 'Bear', 'Elk'), 0, 'Test Herd', 'activate')).toBe(false);
  });
  const two = thing('Two', 'Artifact', '{0}: Tap two target creatures that share a creature type.');
  it('are not offered where no two share one (G28)', () => {
    const t = (...types: string[]): PlayTable => playTable({ battlefield: [[two, ...types.map((type, i) => being('Beast ' + i, type, '2/2'))], []] });
    expect(offers(t('Ox', 'Elk', 'Ox'), 0, 'Test Two', 'activate')).toBe(true);
    expect(offers(t('Ox', 'Elk', 'Bear'), 0, 'Test Two', 'activate')).toBe(false);
  });
  it('may lie in two zones (G71)', () => {
    const swap = spell('Swap', 'Destroy target permanent, then return target card from your graveyard that shares a card type with it to your hand.');
    const run = (): PlayTable => playTable({ hands: [[swap], []], battlefield: [[], [ox('Ox')]], graveyards: [[ox('Elk'), thing('Relic', 'Artifact', '')], []] });
    const t = run();
    t.cast(0, 'Test Swap', aimAt(['Test Ox'], ['Test Elk']));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Elk').zone]).toStrictEqual(['graveyard', 'hand']);
    expect(() => run().cast(0, 'Test Swap', aimAt(['Test Ox'], ['Test Relic']))).toThrow('share a card type');
  });
  it('or in one, whatever a trigger was about; with no target before it "it" is what the event was about (G71)', () => {
    const trade = being('Trader', 'Rogue', '1/1', 'When this creature enters, exchange control of target permanent you control and target permanent an opponent controls that shares a card type with it.', '{0}');
    const t = playTable({ hands: [[trade], []], battlefield: [[thing('Relic', 'Artifact', '')], [ox('Ox'), thing('Idol', 'Artifact', '')]] });
    t.cast(0, 'Test Trader', aimAt(['Test Relic'], ['Test Idol']));
    expect(['Test Relic', 'Test Idol', 'Test Ox'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller)).toStrictEqual([1, 0, 1]);
    const echo = readCard('Test Echo', 'Enchantment', '{1}', 'Whenever an artifact or creature enters, destroy target permanent an opponent controls that shares a card type with it.');
    expect(JSON.stringify(echo.extra)).toContain('"sharesTypeWith":{"t":"it"}');
  });
});

describe('the total toughness of creatures that died (CR 107.1b)', () => {
  const doom = (n: number): CardSpec => spell('Doom ' + n, 'Destroy target creature.');
  const shrink = spell('Shrink', 'Target creature gets -4/-4 until end of turn.');
  const toll = spell('Toll', 'You gain life equal to the total toughness of creatures that died this turn.');
  it('counts one below zero as it was, and the total never below zero (G52)', () => {
    const t = playTable({ hands: [[doom(1), shrink, toll], []], battlefield: [[], [ox('Ox', 2, 5), ox('Elk', 2, 2)]] });
    t.cast(0, 'Test Shrink', aimAt(['Test Elk']));   // dies at toughness -2
    t.cast(0, 'Test Doom 1', aimAt(['Test Ox']));
    t.cast(0, 'Test Toll');
    expect(t.life(0)).toBe(43);
    const alone = playTable({ hands: [[shrink, toll], []], battlefield: [[], [ox('Elk', 2, 2)]] });
    alone.cast(0, 'Test Shrink', aimAt(['Test Elk']));
    alone.cast(0, 'Test Toll');
    expect(alone.life(0)).toBe(40);
  });
});

describe('a copy of a permanent spell is not created (CR 111.13, 608.3f)', () => {
  it('and "whenever you create or sacrifice a token" says nothing of it (G53)', () => {
    const bats = being('Bats', 'Bat', '1/1', 'Whenever you create or sacrifice a token, each opponent loses 1 life.');
    const watch = thing('Watch', 'Enchantment', 'Whenever a creature you control enters, you gain 1 life.');
    const t = playTable({ hands: [[ox('Ox'), spell('Twin', 'Copy target spell.'), spell('Mint', 'Create a Treasure token.')], []], battlefield: [[bats, watch], []] });
    const ref = t.put(0, 'Test Ox');
    t.cast(0, 'Test Twin', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: ref }]] } : undefined));
    expect([countNamed(t, 'Test Ox'), t.life(0), t.life(1)]).toStrictEqual([2, 42, 40]);
    t.cast(0, 'Test Mint');
    expect(t.life(1)).toBe(39);
  });
});

describe('protection a player has from a certain level on (CR 611.3a, 702.16)', () => {
  const wall = thing('Wall', 'Enchantment — Class', '(Gain the next level as a sorcery to add its ability.)\nWhenever you draw a card, you gain 1 life.\n{1}: Level 2\nYou and creatures you control have protection from creatures.');
  const table = (level: number): PlayTable => {
    const t = playTable({ players: 2, libraries: [lands(), lands()], battlefield: [[ox('Ox')], [wall]] });
    if (level > 1) t.sc.find('Test Wall').designations = ['level2'];
    t.sc.state.nextTimestamp++;
    return t;
  };
  it('stops no damage before that level, and does after (G56)', () => {
    const hurt = (level: number): number => { const t = table(level); fight(t, [['Test Ox', 1]]); return 40 - t.life(1); };
    expect([hurt(1), hurt(2)]).toStrictEqual([2, 0]);
  });
  it('keeps no Aura off the player before it (G56)', () => {
    const veil = thing('Veil', 'Enchantment — Class', '(Gain the next level as a sorcery to add its ability.)\nWhenever you draw a card, you gain 1 life.\n{1}: Level 2\nYou and creatures you control have protection from enchantments.');
    const curse = thing('Curse', 'Enchantment — Aura', 'Enchant player\nAt the beginning of enchanted player\'s upkeep, that player loses 1 life.');
    const off = (level: number): number => {
      const t = playTable({ hands: [[curse], []], battlefield: [[], [veil]] });
      t.cast(0, 'Test Curse', aimAt([1]));
      if (level > 1) t.sc.find('Test Veil').designations = ['level2'];
      t.sc.state.nextTimestamp++;
      return findSBAs(t.sc.state, t.sc.lib).moves.length;
    };
    expect([off(1), off(2)]).toStrictEqual([0, 1]);
  });
});

describe('a spell whose text another cost changes is offered for what that text can target (CR 601.2c, 702.148a, 702.96b)', () => {
  const cards = { cleave: written('Test Wash', 'Instant', '{U}', "Cleave {1}{U}\nReturn target nonland permanent [you control] to its owner's hand."), overload: spell('Burst', "Return target nonland permanent you control to its owner's hand.\nOverload {1}{U}", '{U}') };
  const table = (card: CardSpec, pool: string, mine: CardSpec[] = []): PlayTable => playTable({ hands: [[card], []], battlefield: [mine, [ox('Ox')]], pools: [pool, ''] });
  it('cleave, with nothing for the shorter text (G58)', () => {
    const t = table(cards.cleave, 'UU');
    expect(offers(t, 0, 'Test Wash', 'cast')).toBe(true);
    t.cast(0, 'Test Wash', both(way(/cleave/i), aimAt(['Test Ox'])));
    expect(t.sc.find('Test Ox').zone).toBe('hand');
    // Without the mana for it there is nothing to cast it at.
    expect(offers(table(cards.cleave, 'U'), 0, 'Test Wash', 'cast')).toBe(false);
    expect(offers(table(cards.cleave, 'U', [ox('Elk')]), 0, 'Test Wash', 'cast')).toBe(true);
  });
  it('overload, which targets nothing (G58)', () => {
    expect(offers(table(cards.overload, 'UU'), 0, 'Test Burst', 'cast')).toBe(true);
    expect(offers(table(cards.overload, 'U'), 0, 'Test Burst', 'cast')).toBe(false);
  });
});

describe('a card exiled with a counter, by a player who does not own it (CR 601.2a)', () => {
  const bones = being('Bones', 'Rogue', '1/3', "Whenever an opponent discards a card, exile it with a stash counter on it.\nDuring your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can be spent to cast those spells.");
  const rot = spell('Rot', 'Target opponent discards a card.');
  const taken = (card: CardSpec): PlayTable => {
    const t = playTable({ hands: [[rot], [card]], battlefield: [[bones], []] });
    t.cast(0, 'Test Rot', aimAt([1]));
    expect(t.sc.find(card.card.name).zone).toBe('exile');
    return t;
  };
  it('may be cast face down (G63)', () => {
    const t = taken(being('Lurker', 'Beast', '5/4', 'Morph {1}{G}', '{4}{G}'));
    const id = t.sc.id('Test Lurker');
    t.cast(0, 'Test Lurker', way(/face down/));
    expect(t.sc.state.objects[id]).toBeUndefined();
    expect(t.sc.state.zones.battlefield.map((x) => t.sc.state.objects[x]!).filter((o) => o.status.faceDown).map((o) => [o.owner, o.controller])).toStrictEqual([[1, 0]]);
  });
  it('and bestowed (G63)', () => {
    const t = taken(thing('Spirit', 'Enchantment Creature — Spirit', 'Bestow {3}\nEnchanted creature gets +1/+1.', '{1}'));
    t.cast(0, 'Test Spirit', both(way(/bestow/i), aimAt(['Test Bones'])));
    expect(t.sc.find('Test Spirit').attachedTo).toStrictEqual({ obj: t.sc.id('Test Bones') });
  });
});

describe('the order of what changes the counters a loyalty ability puts (CR 606.4, 616.1)', () => {
  const doubler = being('Doubler', 'Hydra', '3/3', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.');
  const halver = being('Halver', 'Hydra', '3/3', 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down.');
  const walker = written('Test Walker', 'Planeswalker — Test', '{1}', '[+1]: You gain 1 life.\n[+3]: You gain 3 life.', { loyalty: '4' });
  const after = (mine: CardSpec[], theirs: CardSpec[], ability = 0, oldest?: string): number => {
    const t = playTable({ battlefield: [[placed(walker, { counters: { loyalty: 4 } }), ...mine], theirs] });
    // Whichever has been there longer.
    if (oldest) t.sc.state.zones.battlefield.sort((a, b) => Number(b === t.sc.id(oldest)) - Number(a === t.sc.id(oldest)));
    t.activate(0, 'Test Walker', ability);
    return countersOf(t, 'Test Walker', 'loyalty') - 4;
  };
  it('is the one its player would take, whichever permanent is older (G64)', () => {
    expect([after([], []), after([doubler], []), after([], [halver]), after([doubler], [halver])]).toStrictEqual([1, 2, 0, 1]);
    expect([after([], [halver], 1), after([doubler], [halver], 1)]).toStrictEqual([1, 3]);
    expect(['Test Doubler', 'Test Halver'].map((name) => after([doubler], [halver], 0, name))).toStrictEqual([1, 1]);
  });
});

describe('paying more to cast a spell early (CR 601.3c)', () => {
  const call = readCard('Test Call', 'Sorcery', '{G}', 'You may cast this spell as though it had flash if you pay {2} more to cast it.\nYou gain 3 life.');
  const haste = thing('Haste', 'Enchantment', 'You may cast sorcery spells as though they had flash.');
  const spent = (mine: CardSpec[], pool = 'GGGG'): number => {
    const t = playTable({ hands: [[call], []], battlefield: [mine, []], pools: [pool, ''] });
    t.sc.state.turn.step = 'upkeep';
    expect(offers(t, 0, 'Test Call', 'cast')).toBe(true);
    t.cast(0, 'Test Call');
    expect(t.life(0)).toBe(43);
    return pool.length - t.sc.state.players[0]!.pool.length;
  };
  it('costs no more where something else already allows it (G65)', () => {
    expect([spent([]), spent([haste]), spent([haste], 'G')]).toStrictEqual([3, 1, 1]);
  });
  it('nor when an effect has it cast as that effect resolves (G65)', () => {
    const gift = spell('Gift', 'You may cast a sorcery spell from your hand without paying its mana cost.');
    const t = playTable({ hands: [[call, gift], []], pools: ['', ''] });
    t.cast(0, 'Test Gift', both(say(true), pick('Test Call')));
    expect(t.life(0)).toBe(43);
  });
});

describe('flash only for a certain target (CR 601.3)', () => {
  const ward = readCard('Test Ward', 'Enchantment — Aura', '{0}', 'You may cast this spell as though it had flash if it targets a commander.\nEnchant creature');
  it('asks nothing of a cast an effect allows as it resolves (G69)', () => {
    const gift = spell('Gift', 'You may cast an enchantment spell from your hand without paying its mana cost.');
    const t = playTable({ hands: [[ward, gift], []], battlefield: [[ox('Ox')], []] });
    t.cast(0, 'Test Gift', both(say(true), pick('Test Ward'), aimAt(['Test Ox'])));
    expect(t.sc.find('Test Ward').attachedTo).toStrictEqual({ obj: t.sc.id('Test Ox') });
  });
  it('and nothing once it has been cast (G70)', () => {
    const bend = spell('Bend', 'Change the target of target spell with a single target.');
    const t = playTable({ hands: [[ward, bend], []], battlefield: [[asCommander(ox('Chief')), ox('Ox')], []] });
    t.sc.state.turn.step = 'upkeep';
    const cast = t.put(0, 'Test Ward', (p) => {
      if (p.body.k !== 'targets') return undefined;
      expect(p.body.legal[0]).toStrictEqual([{ obj: t.sc.id('Test Chief') }]);
      return { k: 'targets', chosen: [[{ obj: t.sc.id('Test Chief') }]] };
    });
    const at = t.sc.id('Test Ox');
    t.cast(0, 'Test Bend', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: p.body.legal[0]!.some((x) => 'obj' in x && x.obj === cast) ? cast : at }]] } : undefined));
    expect(t.sc.find('Test Ward').attachedTo).toStrictEqual({ obj: at });
  });
});

describe('the most attack requirements that can be obeyed (CR 508.1d)', () => {
  const rager = (name: string, times: number): CardSpec => being(name, 'Orc', '2/2', Array.from({ length: times }, () => 'Test ' + name + ' attacks each combat if able.').join('\n'));
  const keep = (): CardSpec => written('Test Keep', 'Planeswalker — Test', '{1}', 'No more than one creature can attack Test Keep each combat.', { loyalty: '4' });
  const peace = thing('Peace', 'Enchantment', "Creatures can't attack you.");
  it('a creature told twice goes before one told once (G66)', () => {
    const t = playTable({ battlefield: [[rager('Single', 1), rager('Double', 2)], [placed(keep(), { counters: { loyalty: 4 } }), peace]] });
    advance(t, (s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const prompt = t.sc.state.pending!.prompts[0]!;
    const by = (name: string) => ({ k: 'attackers' as const, attacks: [{ id: t.sc.id(name), target: { obj: t.sc.id('Test Keep') } }] });
    expect(prompt.default).toStrictEqual(by('Test Double'));
    expect(() => t.d.act(0, { t: 'answer', prompt: prompt.id, answer: by('Test Single') })).toThrow('Test Double attacks this combat if able');
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: by('Test Double') });
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Test Double')]);
  });
});

describe('what waterbends makes no mana for the same cost (CR 701.67a)', () => {
  const surge = readCard('Test Surge', 'Sorcery', '{U}', 'As an additional cost to cast this spell, waterbend {1}.\nYou gain 3 life.');
  const adept = being('Adept', 'Druid', '1/1', '{T}: Add {U}.');
  const tapping = (...names: string[]): Chooser => (p, t) => (p.title === 'choosing what to tap to waterbend' ? { k: 'chooseObjects', objs: names.map((n) => t.sc.id(n)) } : undefined);
  const table = (mine: CardSpec[], pool = ''): PlayTable => playTable({ hands: [[surge], []], battlefield: [mine, []], pools: [pool, ''] });
  it('one creature is not enough for both, two are (G67)', () => {
    expect(offers(table([adept]), 0, 'Test Surge', 'cast')).toBe(false);
    expect(offers(table([adept], 'U'), 0, 'Test Surge', 'cast')).toBe(true);
    const t = table([adept, ox('Ox')]);
    expect(offers(t, 0, 'Test Surge', 'cast')).toBe(true);
    t.cast(0, 'Test Surge', tapping('Test Ox'));
    expect([t.life(0), t.sc.find('Test Adept').status.tapped]).toStrictEqual([43, true]);
  });
  it('and one whose mana cannot pay it may still waterbend (G67)', () => {
    const picky = being('Picky', 'Druid', '1/1', '{T}: Add {G}. Spend this mana only to cast creature spells.');
    const t = table([picky], 'U');
    expect(offers(t, 0, 'Test Surge', 'cast')).toBe(true);
    t.cast(0, 'Test Surge', tapping('Test Picky'));
    expect(t.life(0)).toBe(43);
  });
});

describe('an Aura that finds itself in the graveyard, long after (CR 400.7, 400.7f)', () => {
  const rites = readCard('Test Rites', 'Enchantment — Aura', '{0}', "Enchant creature\nWhen enchanted creature dies, return ~ to its owner's hand.");
  const forget = (t: PlayTable): void => { for (let i = 0; i < 600; i++) emit(t.sc.state, 'public', { k: 'note', text: '' } as never); t.sc.state.triggerCursor = t.sc.state.eventSeq; trimEvents(t.sc.state); };
  const waiting = (): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Doom', 'Destroy target permanent.'), spell('Raise', 'Return target enchantment card from your graveyard to the battlefield.'), spell('Ruin', 'Destroy target enchantment.')], []], battlefield: [[ox('Ox'), placed(rites, { attachedTo: 'Test Ox' }), ox('Elk')], []] });
    t.put(0, 'Test Doom', aimAt(['Test Ox']));
    while (t.sc.find('Test Ox').zone === 'battlefield') t.d.pass(t.sc.state.turn.priority as number);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    return t;
  };
  it('is not one that came of it later (G72)', () => {
    const t = waiting();
    const only = (): void => { while (t.sc.state.zones.stack.length > 1 || t.sc.state.pending) { const p = t.sc.state.pending?.prompts[0]; if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default as never }); else t.d.pass(t.sc.state.turn.priority as number); } };
    t.put(0, 'Test Raise', aimAt(['Test Rites'])); only();
    t.put(0, 'Test Ruin', aimAt(['Test Rites'])); only();
    const later: ObjId = t.sc.id('Test Rites');
    forget(t);
    t.settle();
    expect([t.sc.find('Test Rites').zone, t.sc.id('Test Rites')]).toStrictEqual(['graveyard', later]);
  });
  it('and is still found when it stayed there', () => {
    const t = waiting();
    forget(t);
    t.settle();
    expect(t.sc.find('Test Rites').zone).toBe('hand');
  });
});
