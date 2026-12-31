// Findings of a review of the engine's core, each reproduced with invented cards before it was fixed:
// what an ability, a cost, a replacement effect or a hidden card did, and what the rules say of it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { apply } from './engine.js';
import { legalActions } from './index.js';
import { combatRulesOn } from './rules.js';
import type { ObjId, Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const way = (re: RegExp): Chooser => (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);

describe('what dying causes (CR 603.2d, 700.4)', () => {
  const hall = thing('Hall', 'Artifact', 'If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
  const doom = spell('Doom', 'Destroy target permanent.');
  const gained = (when: string, dead: string): number => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[doom], []], battlefield: [[hall, thing('Watch', 'Enchantment', when + ', you gain 1 life.'), ox('Ox'), thing('Relic', 'Artifact', '')], []] });
    t.cast(0, 'Test Doom', aimAt([dead]));
    return t.life(0) - 40;
  };
  it('a creature put into a graveyard from the battlefield has died, however the ability says it', () => {
    expect(gained('Whenever a creature is put into your graveyard from the battlefield', 'Test Ox')).toBe(2);
    expect(gained('Whenever a creature card is put into your graveyard from anywhere', 'Test Ox')).toBe(2);
    // The spell is put there too, and neither it nor the artifact is a creature.
    expect(gained('Whenever a card is put into your graveyard from anywhere', 'Test Relic')).toBe(2);
  });
});

describe('an extra phase that waits for the second main phase (CR 500.8, 500.11)', () => {
  it('a skipped combat phase does not count the first main phase twice', () => {
    const war = spell('War', "After the second main phase this turn, there's an additional combat phase followed by an additional main phase.");
    const t = playTable({ libraries: [lands(), lands()], hands: [[war, spell('Truce', 'Target player skips their next combat phase this turn.')], []] });
    t.cast(0, 'Test War');
    t.cast(0, 'Test Truce', aimAt([0]));
    const seen = advance(t, (s) => s.turn.step === 'end').flatMap((e) => (e.e.k === 'step' ? [e.e.step] : []));
    expect(seen.filter((s) => s === 'beginCombat' || s === 'main2')).toStrictEqual(['main2', 'beginCombat', 'main2']);
  });
});

describe('echo looks back to the last upkeep there was (CR 702.30a)', () => {
  const echo = being('Echo', 'Spirit', '2/2', 'Echo {2}', '{0}');
  it('not paid at the next upkeep, it is sacrificed', () => {
    const t = playTable({ libraries: [lands(20), lands(20)], hands: [[echo], []] });
    t.cast(0, 'Test Echo');
    advance(t, (s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', say(false));
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
  });
  it('also when it was phased out as the turn began', () => {
    const t = playTable({ libraries: [lands(20), lands(20)], hands: [[echo, spell('Fade', 'Target creature phases out.')], []] });
    t.cast(0, 'Test Echo');
    t.cast(0, 'Test Fade', aimAt(['Test Echo']));
    advance(t, (s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', say(false));
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
  });
  it('and a skipped upkeep does not use it up', () => {
    const t = playTable({ libraries: [lands(20), lands(20)], hands: [[echo, spell('Haste', 'Target player skips their next upkeep step.')], []] });
    advance(t, mainOf(0, 1));
    const before = t.sc.state.turn.number;
    t.cast(0, 'Test Echo');
    t.cast(0, 'Test Haste', aimAt([0]));
    advance(t, mainOf(0, before), say(false));
    expect(t.sc.find('Test Echo').zone).toBe('battlefield');
    const n = t.sc.state.turn.number;
    advance(t, (s) => s.turn.active === 0 && s.turn.number > n && s.turn.step === 'draw', say(false));
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
  });
});

describe('a card that was face down is shown as it leaves, and is an ordinary hidden card after that (CR 708.9, 400.7)', () => {
  it('returned to a hand and cast face down again, the others are not told what it is', () => {
    const lurker = readCard('Hid Lurker', 'Creature — Beast', '{4}{G}', 'Morph {1}{G}', '5/4');
    const back = (name: string): CardSpec => spell(name, "Return target creature to its owner's hand.");
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[lurker, back('Back')], [], []] });
    const down = way(/face down/);
    t.cast(0, 'Hid Lurker', down);
    const perm = t.sc.state.zones.battlefield[0] as ObjId;
    const shown = t.cast(0, 'Test Back', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: perm }]] } : undefined));
    // Everybody is told once which card it was.
    for (const v of [1, 2, null] as (Seat | null)[]) expect(JSON.stringify(eventsFor(t.sc.state, t.sc.lib, v, shown))).toContain('Hid Lurker');
    for (const v of [1, 2, null] as (Seat | null)[]) expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, v))).not.toContain('Hid Lurker');
    t.sc.state.players[0]!.pool.push(...Array.from({ length: 3 }, (_x, i) => ({ ...t.sc.state.players[0]!.pool[0]!, id: 9000 + i })));
    const again = t.cast(0, 'Hid Lurker', down);
    for (const v of [1, 2, null] as (Seat | null)[]) {
      expect(JSON.stringify(eventsFor(t.sc.state, t.sc.lib, v, again))).not.toContain('Hid Lurker');
      expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, v))).not.toContain('Hid Lurker');
    }
  });
});

describe('each card of a doubled draw keeps what was applied to the draw (CR 614.5)', () => {
  const thief = (name: string): CardSpec => being(name, 'Rogue', '3/1', 'If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.');
  const twice = thing('Twice', 'Enchantment', 'If you would draw a card, draw two cards instead.');
  const after = (mine: CardSpec[], theirs: CardSpec[]): number[] => {
    const t = playTable({ libraries: [lands(), lands()], battlefield: [theirs, mine] });
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    return [1, 0].map((s) => t.hand(s).length);
  };
  it('handed to another player and back it is not doubled again', () => {
    expect(after([twice, thief('Thief')], [thief('Other')])).toStrictEqual([2, 0]);
    expect(after([twice], [thief('Other')])).toStrictEqual([1, 1]);
  });
  it('and the next draw is doubled as usual', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Study', 'Draw two cards.')], []], battlefield: [[twice, thief('Thief')], [thief('Other')]] });
    t.cast(0, 'Test Study', (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: Math.max(0, p.body.options.findIndex((o) => /Twice/.test(o))) } : undefined));
    expect(t.hand(0).length + t.hand(1).length).toBe(4);
  });
});

describe('bestow from another zone (CR 702.103a, 601.3b)', () => {
  it('a card that may be cast from a graveyard may be cast bestowed from there', () => {
    const wisp = readCard('Test Wisp', 'Enchantment Creature — Spirit', '{1}', 'Bestow {2}\nEnchanted creature gets +1/+1.\nYou may cast ~ from your graveyard.', '1/1');
    const t = playTable({ libraries: [lands(), lands()], battlefield: [[ox('Ox')], []], graveyards: [[wisp], []] });
    t.cast(0, 'Test Wisp', both(way(/bestowed/), aimAt(['Test Ox'])));
    expect([see(t, 'Test Ox').power, see(t, 'Test Wisp').types]).toStrictEqual([3, ['enchantment']]);
  });
});

describe('a permission that a resolved effect gave (CR 601.3b, 611.2a)', () => {
  it('spells may be cast as though they had flash also when there is nothing on the battlefield', () => {
    const hush = readCard('Test Hush', 'Sorcery', '{0}', 'You gain 3 life.');
    const t = playTable({ turn: { active: 1, priority: 0 }, libraries: [lands(), lands()], hands: [[spell('Leave', 'You may cast spells this turn as though they had flash.'), hush], []] });
    t.cast(0, 'Test Leave');
    if (t.sc.state.turn.priority === 1) t.d.pass(1);
    t.cast(0, 'Test Hush');
    expect(t.life(0)).toBe(43);
  });
});

describe('a bestowed permanent that becomes a copy (CR 702.103b, 613.2a)', () => {
  it('is an Aura still, and stays attached', () => {
    const wisp = readCard('Test Wisp', 'Enchantment Creature — Spirit', '{1}', 'Bestow {2}\n{0}: ~ becomes a copy of target creature until end of turn.', '1/1');
    const t = playTable({ libraries: [lands(), lands()], hands: [[wisp], []], battlefield: [[ox('Ox'), ox('Elk', 5, 5)], []] });
    t.cast(0, 'Test Wisp', both(way(/bestowed/), aimAt(['Test Ox'])));
    const id = t.sc.id('Test Wisp');
    t.activate(0, 'Test Wisp', 1, aimAt(['Test Elk']));
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.types, d.subtypes, d.power, t.sc.state.objects[id]?.attachedTo !== null]).toStrictEqual(['Test Elk', ['enchantment'], ['Aura'], null, true]);
  });
});

describe('an additional cost is one of the way chosen (CR 601.2b, 702.37c)', () => {
  it('a card cast face down has no additional cost to pay', () => {
    const beast = readCard('Test Beast', 'Creature — Beast', '{4}', 'Morph {1}\nAs an additional cost to cast this spell, sacrifice a creature.', '5/5');
    const t = playTable({ libraries: [lands(), lands()], hands: [[beast], []] });
    t.cast(0, 'Test Beast', way(/face down/));
    expect(t.sc.find('Test Beast')).toMatchObject({ zone: 'battlefield', status: { faceDown: true } });
    const none = playTable({ libraries: [lands(), lands()], hands: [[readCard('Test Beast', 'Creature — Beast', '{4}', 'As an additional cost to cast this spell, sacrifice a creature.', '5/5')], []] });
    expect(() => none.cast(0, 'Test Beast')).toThrow(/additional cost|cannot pay/);
  });
});

describe('one permanent helps to pay once (CR 702.51a, 702.126a)', () => {
  const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{1}', '', '1/1');
  const offered = (own: CardSpec[]): boolean => {
    const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], hands: [[readCard('Test Work', 'Sorcery', '{2}', 'Convoke\nImprovise\nYou gain 1 life.')], []], battlefield: [own, []] });
    return legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');
  };
  it('an artifact creature is not counted for convoke and for improvise', () => {
    expect([offered([golem]), offered([golem, readCard('Test Golem', 'Artifact Creature — Golem', '{1}', '', '1/1')])]).toStrictEqual([false, true]);
  });
});

describe('the helpers proposed leave the rest payable (CR 601.2h, 702.126a)', () => {
  it('a mana source is not tapped for improvise when an idle artifact does', () => {
    const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], hands: [[readCard('Test Work', 'Sorcery', '{1}{U}', 'Improvise\nYou gain 1 life.')], []], battlefield: [[thing('Lamp', 'Artifact', '{T}: Add {U}.'), thing('Relic', 'Artifact', '')], []] });
    t.cast(0, 'Test Work');
    expect(t.life(0)).toBe(41);
  });
});

describe('what one part of a cost takes another cannot (CR 601.2h, 118.3)', () => {
  const offered = (text: string, own: Parameters<typeof placed>[0][] | ReturnType<typeof placed>[], library = 9): boolean => {
    const t = playTable({ libraries: [lands(library), lands()], battlefield: [[thing('Box', 'Enchantment', text), ...own], []] });
    return legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate');
  };
  it('one counter does not pay for two', () => {
    const text = 'Remove a charge counter from an artifact you control, Remove a charge counter from an artifact you control: You gain 1 life.';
    const relic = (n: number) => placed(thing('Relic', 'Artifact', ''), { counters: { charge: n } });
    expect([offered(text, [relic(1)]), offered(text, [relic(2)]), offered(text, [relic(1), placed(thing('Urn', 'Artifact', ''), { counters: { charge: 1 } })])]).toStrictEqual([false, true, true]);
  });
  it('nor one card of the library for two milled', () => {
    const text = 'Mill a card, Mill a card: You gain 1 life.';
    expect([offered(text, [], 1), offered(text, [], 2)]).toStrictEqual([false, true]);
  });
});

describe('"among other creatures you control" is not the source itself (CR 109.1)', () => {
  it('a mana ability finds no color in its own', () => {
    const elf = (other: string): CardSpec => readCard('Test Elf', 'Creature — Elf', '{G}', '{T}: Add one mana of any color among ' + other + 'creatures you control.', '1/1');
    const makes = (own: CardSpec[]): boolean => { const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], battlefield: [own, []] }); return legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'manaAbility' && h.obj === t.sc.id('Test Elf')); };
    expect([makes([elf('other ')]), makes([elf('')]), makes([elf('other '), creature('Test Ox', '{W}', 2, 2)])]).toStrictEqual([false, true, true]);
  });
});

describe('a creature that enlistment taps is no source of mana for the attack (CR 508.1f-j, 702.154a)', () => {
  it('a payment that taps it is refused, and so is tapping it by hand', () => {
    const scout = being('Scout', 'Soldier', '1/3', 'Enlist');
    const dryad = being('Dryad', 'Dryad', '1/1', '{T}: Add {G}.');
    const toll = thing('Toll', 'Enchantment', "Creatures can't attack you unless their controller pays {1} for each of those creatures.");
    const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], battlefield: [[scout, dryad, basic('Forest')], [toll]] });
    const said: string[] = [];
    fight(t, [['Test Scout', 1]], [], (p) => {
      if (p.body.k === 'chooseObjects') return { k: 'chooseObjects', objs: [t.sc.id('Test Dryad')] };
      if (p.body.k !== 'pay') return undefined;
      const plan = p.body.plan!;
      const bad = { ...plan, taps: [{ source: t.sc.id('Test Dryad'), ability: 0, produce: ['G' as const] }] };
      for (const action of [{ t: 'answer' as const, prompt: p.id, answer: { k: 'pay' as const, plan: bad } }, { t: 'manaAbility' as const, obj: t.sc.id('Test Dryad'), ability: 0, choice: null }]) {
        const r = apply(t.sc.state, t.sc.lib, 0, action, t.sc.state.v);
        said.push(r.ok ? 'accepted' : r.reason);
      }
      return undefined;
    });
    expect(said).toStrictEqual(Array.from({ length: 2 }, () => 'Test Dryad is being tapped for the attack: it makes no mana for its cost.'));
    expect([t.life(1), t.sc.find('Test Dryad').status.tapped]).toStrictEqual([38, true]);
  });
});

describe('mana abilities as they are paid for and resolve (CR 605.3, 608.2)', () => {
  const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).sort().join('');
  const tap = (t: PlayTable, name: string): void => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null }); };
  const table = (...own: Parameters<typeof placed>[0][]): PlayTable => playTable({ pools: ['', ''], libraries: [lands(), lands()], battlefield: [own, []] });
  it('mana that may be spent on abilities pays for a mana ability (CR 106.6)', () => {
    const go = (only: string): string => {
      const t = table(thing('Spring', 'Artifact', '{T}: Add {C}.' + only), thing('Prism', 'Artifact', '{1}, {T}: Add {U}{B}.'));
      tap(t, 'Test Spring');
      const r = apply(t.sc.state, t.sc.lib, 0, { t: 'manaAbility', obj: t.sc.id('Test Prism'), ability: 0, choice: null }, t.sc.state.v);
      return r.ok ? r.state.players[0]!.pool.map((u) => u.type).sort().join('') : 'refused';
    };
    expect([go(''), go(' Spend this mana only to activate abilities.'), go(' Spend this mana only to cast creature spells.')]).toStrictEqual(['BU', 'BU', 'refused']);
  });
  it('what is added for tapping a permanent for {C} is added with X in the cost too (CR 605.4a)', () => {
    const vault = placed(thing('Vault', 'Artifact', '{T}, Remove X charge counters from ~: Add {C}.'), { counters: { charge: 2 } });
    const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], battlefield: [[vault, thing('Bonus', 'Enchantment', 'Whenever you tap a permanent for {C}, add an additional {C}.')], []] });
    tap(t, 'Test Vault');
    t.settle();
    expect(pool(t)).toBe('CC');
  });
  it('a counter put on it as a cost counts for the mana it adds', () => {
    const go = (cost: string): string => {
      const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], battlefield: [[placed(thing('Orb', 'Artifact', cost + ': Add {C} for each charge counter on ~.'), { counters: { charge: 2 } })], []] });
      tap(t, 'Test Orb');
      return pool(t);
    };
    expect([go('{T}'), go('{T}, Put a charge counter on ~'), go('{T}, Remove a charge counter from ~')]).toStrictEqual(['CC', 'CCC', 'C']);
  });
  it('"if" after another instruction is asked once that is done (CR 608.2c)', () => {
    const t = table(thing('Orb', 'Artifact', '{T}: Put a charge counter on ~. If ~ has a charge counter on it, add {G}. Otherwise, add {C}.'));
    const how = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.obj === t.sc.id('Test Orb'));
    t.d.act(0, how!.action);
    t.settle();
    expect([pool(t), countersOf(t, 'Test Orb', 'charge')]).toStrictEqual(['G', 1]);
  });
  it('two abilities that take the same counters are planned with the counters there are (CR 118.3)', () => {
    const urn = placed(thing('Urn', 'Artifact', 'Remove a charge counter from ~: Add {R}.\nRemove a charge counter from ~: Add {G}.'), { counters: { charge: 2 } });
    const casts = (cost: string): boolean => {
      const t = playTable({ pools: ['', ''], libraries: [lands(), lands()], hands: [[spell('Work', 'You gain 1 life.', cost)], []], battlefield: [[urn], []] });
      return legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');
    };
    expect(['{R}{G}', '{R}{R}', '{R}{R}{G}', '{R}{G}{G}'].map(casts)).toStrictEqual([true, true, false, false]);
  });
  it('a way that hurts more and does not kill is found when the cheaper one would (CR 119.4)', () => {
    const land = thing('Barrens', 'Land', '{T}: Add {R}{R}. ~ deals 1 damage to you.');
    const lamp = (n: number): CardSpec => thing('Lamp' + n, 'Artifact', '{T}: Add {R}. You gain 1 life.');
    const t = playTable({ pools: ['', ''], life: [1, 40], libraries: [lands(), lands()], hands: [[spell('Work', 'You gain 1 life.', '{2}')], []], battlefield: [[land, lamp(1), lamp(2)], []] });
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(true);
    t.cast(0, 'Test Work');
    expect([t.life(0), t.sc.find('Test Barrens').status.tapped]).toStrictEqual([4, false]);
  });
});

describe('counters that damage puts on a creature (CR 120.3d, 614.1a)', () => {
  it('are doubled by what doubles counters', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Jab', '~ deals 1 damage to target creature.')], []], battlefield: [[thing('Anguish', 'Enchantment', 'All damage is dealt as though its source had wither.'), thing('Double', 'Enchantment', 'If one or more -1/-1 counters would be put on a creature, twice that many -1/-1 counters are put on it instead.')], [ox('Ox', 5, 5)]] });
    t.cast(0, 'Test Jab', aimAt(['Test Ox']));
    expect(countersOf(t, 'Test Ox', '-1/-1')).toBe(2);
  });
});

describe('an Aura that finds itself in the graveyard finds the card it became, and no later one (CR 400.7f)', () => {
  it('a trigger that waited while the Aura came back and went again', () => {
    const rites = readCard('Test Rites', 'Enchantment — Aura', '{0}', 'Enchant creature\nWhen enchanted creature dies, return ~ to its owner\'s hand.');
    const raise = spell('Raise', 'Return target enchantment card from your graveyard to the battlefield.');
    const doom = spell('Doom', 'Destroy target permanent.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[doom, raise, spell('Ruin', 'Destroy target enchantment.')], []], battlefield: [[ox('Ox'), placed(rites, { attachedTo: 'Test Ox' }), ox('Elk')], []] });
    t.put(0, 'Test Doom', aimAt(['Test Ox']));
    while (t.sc.find('Test Ox').zone === 'battlefield') t.d.pass(t.sc.state.turn.priority as number);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    const held = t.sc.state.zones.stack[0] as ObjId;
    const only = (choose?: Chooser): void => { while (t.sc.state.zones.stack.length > 1 || t.sc.state.pending) { const p = t.sc.state.pending?.prompts[0]; if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose?.(p, t) ?? p.default as never }); else t.d.pass(t.sc.state.turn.priority as number); } };
    t.put(0, 'Test Raise', aimAt(['Test Rites'])); only();
    expect(t.sc.find('Test Rites').zone).toBe('battlefield');
    t.put(0, 'Test Ruin', aimAt(['Test Rites'])); only();
    expect([t.sc.find('Test Rites').zone, t.sc.state.zones.stack]).toStrictEqual(['graveyard', [held]]);
    t.settle();
    expect(t.sc.find('Test Rites').zone).toBe('graveyard');
  });
  it('and the usual case still returns it', () => {
    const rites = readCard('Test Rites', 'Enchantment — Aura', '{0}', 'Enchant creature\nWhen enchanted creature dies, return ~ to its owner\'s hand.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Doom', 'Destroy target permanent.')], []], battlefield: [[ox('Ox'), placed(rites, { attachedTo: 'Test Ox' })], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Ox']));
    expect(t.sc.find('Test Rites').zone).toBe('hand');
  });
});

describe('a kicker that is partly paid from the hand (CR 118.3, 400.2)', () => {
  /** What every other seat and a spectator are sent, action by action, while the spell is cast. */
  const heard = (text: string, held: CardSpec[], mana: string): string[] => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[being('Host', 'Bear', '2/2', text, '{0}'), ...held], [], []], pools: [mana, '', ''] });
    const out: string[] = [];
    const { act } = t.d;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      for (const v of [1, 2, null]) out.push(JSON.stringify([v, viewFor(r.state, t.sc.lib, v), eventsFor(r.state, t.sc.lib, v, r.events)]));
      return r;
    };
    t.put(0, 'Test Host');
    return out;
  };
  const wood = basic('Forest', 'Hid Card');
  const dud = readCard('Hid Card', 'Enchantment', '{9}{9}', '');
  for (const [kw, text] of [['kicker', 'Kicker—{1}, Discard a land card.'], ['squad', 'Squad—{1}, Discard a land card.']] as const) {
    for (const mana of ['', 'GG']) {
      it(kw + ' with ' + (mana === '' ? 'no' : 'enough') + ' mana: the others are not told whether a card fits', () => {
        expect(heard(text, [wood], mana)).toStrictEqual(heard(text, [dud], mana));
      });
    }
  }
});

describe('turning a creature face up for its morph cost (CR 702.37e)', () => {
  const masked = being('Masked', 'Bear', '4/4', 'Morph {1}', '{3}');
  const play = (opts: Parameters<typeof playTable>[0]): PlayTable => { const t = playTable(opts); t.sc.find('Test Masked').status.faceDown = true; return t; };
  const canTurn = (t: PlayTable): boolean => chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.status.faceDown) as ObjId).abilities.some((a) => a.ir.kind === 'activated' && a.ir.special?.k === 'turnUp');
  it('is not offered while it would have no morph once face up', () => {
    const t = play({ battlefield: [[masked], []], hands: [[spell('Blank', 'Target creature loses all abilities until end of turn.')], []] });
    expect(canTurn(t)).toBe(true);
    t.cast(0, 'Test Blank', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.battlefield[0] as ObjId }]] } : undefined));
    expect(canTurn(t)).toBe(false);
  });
  it('nor under a permanent that takes the abilities of all creatures, and is with another effect about', () => {
    const board = (text: string) => play({ battlefield: [[masked, thing('Rule', 'Enchantment', text)], []] });
    expect(canTurn(board('Creatures lose all abilities.'))).toBe(false);
    expect(canTurn(board('Creatures your opponents control lose all abilities.'))).toBe(true);
  });
});

describe('the one Ring-bearer (CR 701.54a)', () => {
  it('a phased-out creature is it no more once another is chosen', () => {
    const lure = (n: number) => readCard('Test Lure ' + n, 'Sorcery', '{0}', 'The Ring tempts you.');
    const t = playTable({ battlefield: [[ox('First'), ox('Second')], []], hands: [[lure(1), lure(2), spell('Fade', 'Target creature phases out.')], []] });
    const bearers = (): string[] => Object.values(t.sc.state.objects).filter((o) => (o.designations ?? []).includes('ringBearer')).map((o) => chars(t.sc.state, t.sc.lib, o.id).name);
    t.cast(0, 'Test Lure 1', pick('Test First'));
    expect(bearers()).toStrictEqual(['Test First']);
    t.cast(0, 'Test Fade', aimAt(['Test First']));
    t.cast(0, 'Test Lure 2', pick('Test Second'));
    expect(bearers()).toStrictEqual(['Test Second']);
  });
});

describe('"for as long as it has a vow counter on it" (CR 611.2b)', () => {
  it('ends with the counter, and does not come back with another one', () => {
    const vow = readCard('Test Vow', 'Sorcery', '{0}', "Each player puts a vow counter on a creature they control and sacrifices the rest. Each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it.");
    const t = playTable({ battlefield: [[ox('Mine')], [ox('Sworn')]], hands: [[vow, spell('Scour', 'Remove a vow counter from target creature.'), spell('Swear', 'Put a vow counter on target creature.')], []] });
    const held = (): number => combatRulesOn(t.sc.state, 'cantAttackYou', t.sc.id('Test Sworn')).length;
    t.cast(0, 'Test Vow');
    expect(held()).toBe(1);
    t.cast(0, 'Test Scour', aimAt(['Test Sworn']));
    expect(held()).toBe(0);
    t.cast(0, 'Test Swear', aimAt(['Test Sworn']));
    expect(countersOf(t, 'Test Sworn', 'vow')).toBe(1);
    expect(held()).toBe(0);
  });
});

describe('choices made as permanents enter together (CR 614.12, 614.13a)', () => {
  it('a copy that chooses a type gets nothing from a permanent that entered with it, whichever chose first', () => {
    const shifter = being('Shifter', 'Shapeshifter', '1/1', 'As this creature enters, choose a creature type.\nThis creature is the chosen type in addition to its other types.');
    const lord = being('Lord', 'Giant', '3/3', 'As this creature enters, choose a creature type.\nEach other creature you control of the chosen type enters with an additional +1/+1 counter on it.');
    const mirror = being('Mirror', 'Illusion', '0/0', 'You may have Test Mirror enter as a copy of any creature on the battlefield.');
    const rite = spell('Rite', 'Return all creature cards from your graveyard to the battlefield.');
    const elves: Chooser = (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Elf' } : undefined);
    for (const yard of [[lord, mirror], [mirror, lord]]) {
      const t = playTable({ battlefield: [[shifter], []], graveyards: [yard, []], hands: [[rite], []] });
      const old = t.sc.id('Test Shifter');
      t.cast(0, 'Test Rite', both(elves, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [old] } : undefined)));
      const copy = t.sc.state.zones.battlefield.find((id) => id !== old && chars(t.sc.state, t.sc.lib, id).name === 'Test Shifter') as ObjId;
      expect(chars(t.sc.state, t.sc.lib, copy).subtypes).toContain('Elf');
      expect(t.sc.state.objects[copy]?.counters).toStrictEqual({});
    }
  });
});

describe('life paid as a permanent enters (CR 614.12, 614.1c)', () => {
  const toll = (n: number) => "As this creature enters, you may pay " + n + " life. If you don't, it enters tapped.";
  it('each payment that is asked for is asked, and it is untapped only when all were made', () => {
    const run = (yes: boolean[]) => {
      const t = playTable({ hands: [[being('Gate', 'Wall', '0/4', toll(2) + '\n' + toll(3), '{0}')], []] });
      let i = 0;
      t.cast(0, 'Test Gate', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: yes[i++] ?? false } : undefined));
      return [t.life(0), t.sc.find('Test Gate').status.tapped];
    };
    expect(run([true, true])).toStrictEqual([35, false]);
    expect(run([true, false])).toStrictEqual([38, true]);
    expect(run([false, false])).toStrictEqual([40, true]);
  });
  it('is paid before it is there: its own ability does not see it, that of another permanent does', () => {
    const grow = 'Whenever you lose life, put a +1/+1 counter on this creature.';
    const t = playTable({ battlefield: [[being('Watcher', 'Imp', '1/1', grow)], []], hands: [[being('Payer', 'Imp', '1/1', toll(2) + '\n' + grow, '{0}')], []] });
    t.cast(0, 'Test Payer', say(true));
    expect([t.life(0), countersOf(t, 'Test Watcher'), countersOf(t, 'Test Payer')]).toStrictEqual([38, 1, 0]);
  });
});

describe('"a creature attacking you dies" (CR 603.10a, 608.2h)', () => {
  it('is asked of what it attacked as it left', () => {
    const t = playTable({ players: 3, battlefield: [[ox('Raider'), ox('Other')], [thing('Moat', 'Enchantment', 'Whenever a creature attacking you dies, you gain 1 life.'), ox('Guard', 3, 3)], [ox('Watch', 3, 3)]] });
    fight(t, [['Test Raider', 1], ['Test Other', 2]], [['Test Guard', 'Test Raider'], ['Test Watch', 'Test Other']]);
    expect([t.sc.find('Test Raider').zone, t.sc.find('Test Other').zone, t.life(1)]).toStrictEqual(['graveyard', 'graveyard', 41]);
  });
});

describe('how a spell was cast, and its copies (CR 707.10, 707.12)', () => {
  it('a copy that was cast was cast from where the card was', () => {
    const ox2 = being('Echo Ox', 'Ox', '3/3', 'Whenever Test Echo Ox attacks, exile up to one target instant or sorcery card from your graveyard and copy it. You may cast the copy without paying its mana cost.');
    const t = playTable({ battlefield: [[ox2], []], graveyards: [[readCard('Test Balm', 'Sorcery', '{1}', 'You gain 1 life. If this spell was cast from exile, you gain 4 life instead.')], []] });
    fight(t, [['Test Echo Ox', 1]], [], both(aimAt(['Test Balm']), say(true)));
    expect(t.life(0)).toBe(44);
  });
  it('a copy that was not cast was not cast in the main phase', () => {
    const t = playTable({ battlefield: [[thing('Prism', 'Enchantment', 'Whenever you cast a sorcery spell, copy it.')], []], hands: [[readCard('Test Balm', 'Sorcery', '{0}', 'You gain 1 life. If you cast this spell during your main phase, you gain 4 life instead.')], []] });
    t.cast(0, 'Test Balm');
    expect(t.life(0)).toBe(45);
  });
});

describe('a permanent that is phased out, moved to the battlefield by hand', () => {
  it('is put there as the players say, the same permanent with its counters', () => {
    const t = playTable({ battlefield: [[placed(ox('Ghost'), { counters: { '+1/+1': 2 } })], []], hands: [[spell('Fade', 'Target creature phases out.')], []] });
    const id = t.sc.id('Test Ghost');
    t.cast(0, 'Test Fade', aimAt(['Test Ghost']));
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: id, to: 'battlefield', pos: 'top', controller: 1, tapped: true } });
    const now = t.sc.state.objects[id];
    expect([now?.zone, now?.controller, now?.status.tapped, now?.counters]).toStrictEqual(['battlefield', 1, true, { '+1/+1': 2 }]);
  });
});

describe('what is devoured goes before the devourer is there (CR 702.82a, 614.12)', () => {
  const run = (text: string) => {
    const t = playTable({ battlefield: [[ox('Snack')], []], hands: [[being('Maw', 'Fungus', '1/1', 'Devour 2\n' + text, '{0}')], []] });
    t.cast(0, 'Test Maw', (p) => (p.title === 'choosing creatures to devour' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    return [t.sc.find('Test Snack').zone, countersOf(t, 'Test Maw')];
  };
  it('its own replacement effect and its own rule are not about them', () => {
    expect(run('If a creature would die, exile it instead.')).toStrictEqual(['graveyard', 2]);
    expect(run("Creatures you control can't be sacrificed.")).toStrictEqual(['graveyard', 2]);
  });
});

describe('evoke (CR 702.74a)', () => {
  it('its controller sacrifices it, also when that is another player by then', () => {
    const t = playTable({ battlefield: [[], []], hands: [[being('Visitor', 'Elemental', '2/2', 'Flying\nEvoke {U}', '{4}{U}')], [spell('Sway', 'Gain control of target creature.')]] });
    t.put(0, 'Test Visitor', way(/evoke/i));
    for (let i = 0; i < 10 && t.sc.find('Test Visitor').zone !== 'battlefield'; i++) t.d.pass(t.sc.state.turn.priority as Seat);
    t.d.pass(0);
    t.cast(1, 'Test Sway', aimAt(['Test Visitor']));
    for (let i = 0; i < 10 && t.sc.state.zones.stack.length > 0; i++) t.d.pass(t.sc.state.turn.priority as Seat);
    expect(t.sc.find('Test Visitor').zone).toBe('graveyard');
  });
});

describe('"lose flying and can\'t have flying" (CR 113.11, 613.8)', () => {
  it('what depends on flying is not given, whichever effect came first; and flying given later does not come', () => {
    const lark = being('Lark', 'Bird', '1/1', 'Flying');
    const run = (more: string) => {
      const t = playTable({ battlefield: [[lark, thing('Post', 'Enchantment', 'Creatures with flying have vigilance.')], []], hands: [[spell('Net', 'All creatures lose flying' + more + ' until end of turn.'), spell('Wing', 'Target creature gains flying until end of turn.')], []] });
      t.cast(0, 'Test Net');
      const first = [...see(t, 'Test Lark').keywords];
      t.cast(0, 'Test Wing', aimAt(['Test Lark']));
      return [first, [...see(t, 'Test Lark').keywords]];
    };
    expect(run('')[0]).toStrictEqual([]);
    expect(run(" and can't have flying")).toStrictEqual([[], []]);
  });
});

describe('mana that says how the spell enters (CR 106.6, 107.3)', () => {
  const rock = (text: string) => readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {G}. ' + text);
  it('a number of counters that is counted', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[rock('If you spend this mana to cast a creature spell, it enters with a number of additional +1/+1 counters on it equal to the number of creatures you control.'), ox('One'), ox('Two')], []], hands: [[being('Cub', 'Bear', '1/1', '', '{G}')], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    t.cast(0, 'Test Cub');
    expect(countersOf(t, 'Test Cub')).toBe(2);
  });
  it('what is said of spells that share a creature type with the commander is said of no other', () => {
    const run = (type: string) => {
      const t = playTable({ pools: ['', ''], battlefield: [[rock('If you spend this mana to cast a creature spell that shares a creature type with your commander, it gains haste until end of turn.')], []], command: [[asCommander(being('Chief', 'Bear', '2/2'))], []], hands: [[being('Cub', type, '1/1', '', '{G}')], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
      t.cast(0, 'Test Cub');
      return see(t, 'Test Cub').keywords;
    };
    expect(run('Bear')).toContain('haste');
    expect(run('Human')).not.toContain('haste');
  });
});

describe('counters a permanent spell is given to enter with (CR 122.6, 614.12)', () => {
  const twice = thing('Season', 'Enchantment', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on that creature instead.');
  it('extra loyalty comes on top of the printed loyalty (CR 306.5b)', () => {
    const t = playTable({ battlefield: [[thing('Font', 'Enchantment', 'Whenever you cast a planeswalker spell, that permanent enters with an additional loyalty counter on it.')], []], hands: [[written('Test Sage', 'Legendary Planeswalker — Sage', '{0}', '+1: You gain 1 life.', { loyalty: '3' })], []] });
    t.cast(0, 'Test Sage');
    expect(countersOf(t, 'Test Sage', 'loyalty')).toBe(4);
  });
  it('are doubled like any others, once', () => {
    const font = thing('Font', 'Enchantment', 'Whenever you cast a creature spell, that creature enters with two additional +1/+1 counters on it.');
    const run = (more: CardSpec[]) => { const t = playTable({ battlefield: [[font, ...more], []], hands: [[being('Cub', 'Bear', '1/1', '', '{0}')], []] }); t.cast(0, 'Test Cub'); return countersOf(t, 'Test Cub'); };
    expect([run([]), run([twice])]).toStrictEqual([2, 4]);
  });
});

describe('a bestowed spell enters as an Aura (CR 702.103b, 614.12)', () => {
  it('and what is said of creatures that enter is not said of it', () => {
    const veil = readCard('Test Veil', 'Enchantment Creature — Spirit', '{1}', 'Bestow {2}\nEnchanted creature gets +1/+1.', '1/1');
    const slow = thing('Mud', 'Enchantment', 'Creatures enter the battlefield tapped.');
    const t = playTable({ battlefield: [[slow, ox('Host')], []], hands: [[veil, readCard('Test Veil Two', 'Enchantment Creature — Spirit', '{1}', 'Bestow {2}', '1/1')], []] });
    t.cast(0, 'Test Veil', both(way(/bestow/i), aimAt(['Test Host'])));
    expect([see(t, 'Test Veil').types, t.sc.find('Test Veil').status.tapped]).toStrictEqual([['enchantment'], false]);
    t.cast(0, 'Test Veil Two', way(/^(?!.*bestow)/i));
    expect(t.sc.find('Test Veil Two').status.tapped).toBe(true);
  });
  it('nor of the token a copy of it becomes', () => {
    const t = playTable({ battlefield: [[thing('Mud', 'Enchantment', 'Creatures enter the battlefield tapped.'), thing('Prism', 'Enchantment', 'Whenever you cast an Aura spell, copy it.'), ox('Host')], []], hands: [[readCard('Test Veil', 'Enchantment Creature — Spirit', '{1}', 'Bestow {2}', '1/1')], []] });
    t.cast(0, 'Test Veil', both(way(/bestow/i), aimAt(['Test Host'])));
    const all = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).filter((o) => o !== undefined && chars(t.sc.state, t.sc.lib, o.id).name === 'Test Veil');
    expect(all.map((o) => [chars(t.sc.state, t.sc.lib, o!.id).types, o!.status.tapped])).toStrictEqual([[['enchantment'], false], [['enchantment'], false]]);
  });
});

describe('how a permanent enters, by what it is there (CR 614.12)', () => {
  it('a rule about itself that it does not have there does not stop its counters', () => {
    const shy = being('Shy', 'Elk', '1/1', "Test Shy can't have counters put on it.\nTest Shy enters with two +1/+1 counters on it.", '{0}');
    const run = (more: CardSpec[]) => { const t = playTable({ battlefield: [more, []], hands: [[shy], []] }); t.cast(0, 'Test Shy'); return countersOf(t, 'Test Shy'); };
    expect([run([]), run([thing('Rule', 'Enchantment', 'Creatures lose all abilities.')])]).toStrictEqual([0, 2]);
  });
  it('sunburst gives charge counters to what is no creature there (CR 702.44a)', () => {
    const idol = readCard('Test Idol', 'Enchantment Creature — God', '{W}', "Sunburst\nAs long as your devotion to white is less than five, Test Idol isn't a creature.", '5/5');
    const t = playTable({ hands: [[idol], []] });
    t.cast(0, 'Test Idol');
    expect(t.sc.find('Test Idol').counters).toStrictEqual({ charge: 1 });
  });
  it('"enters untapped" also after the choice that makes another effect tap it', () => {
    const t = playTable({ battlefield: [[thing('Road', 'Enchantment', 'Lands you control enter untapped.')], [thing('Snare', 'Enchantment', 'Elves your opponents control enter tapped.')]], hands: [[readCard('Test Grove', 'Land Creature — Shapeshifter', '', 'As this creature enters, choose a creature type.\nThis creature is the chosen type in addition to its other types.', '1/1')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Grove'), face: 'front' });
    const p = t.sc.state.pending?.prompts[0];
    t.d.act(0, { t: 'answer', prompt: p?.id ?? '', answer: { k: 'chooseType', type: 'Elf' } });
    expect([see(t, 'Test Grove').subtypes, t.sc.find('Test Grove').status.tapped]).toStrictEqual([['Shapeshifter', 'Elf'], false]);
  });
  it('and for what enters as a copy', () => {
    const run = (what: CardSpec) => {
      const t = playTable({ battlefield: [[ox('Model'), thing('Road', 'Enchantment', 'Creatures you control enter untapped.')], []], graveyards: [[what], []], hands: [[spell('Raise', 'Return target creature card from your graveyard to the battlefield tapped.')], []] });
      const card = t.sc.id(what.card.name);
      const old = [...t.sc.state.zones.battlefield];
      const model = t.sc.id('Test Model');
      t.cast(0, 'Test Raise', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: card }]] } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [model] } : undefined));
      return t.sc.state.objects[t.sc.state.zones.battlefield.find((id) => !old.includes(id)) as ObjId]?.status.tapped;
    };
    expect([run(ox('Plain')), run(being('Mirror', 'Illusion', '0/0', 'You may have Test Mirror enter as a copy of any creature on the battlefield.'))]).toStrictEqual([false, false]);
  });
});

describe('a permanent that gives spells a keyword (CR 611.3a, 613)', () => {
  it('gives it no more once it has lost its abilities', () => {
    const bolt = (n: number) => readCard('Test Bolt ' + n, 'Instant', '{0}', 'Test Bolt ' + n + ' deals 3 damage to any target.');
    const t = playTable({ battlefield: [[being('Priest', 'Cleric', '1/1', 'Instant and sorcery spells you control have lifelink.')], []], hands: [[bolt(1), bolt(2), spell('Blank', 'Target creature loses all abilities until end of turn.')], []] });
    t.cast(0, 'Test Bolt 1', aimAt([1]));
    expect(t.life(0)).toBe(43);
    t.cast(0, 'Test Blank', aimAt(['Test Priest']));
    t.cast(0, 'Test Bolt 2', aimAt([1]));
    expect([t.life(0), t.life(1)]).toStrictEqual([43, 34]);
  });
});

describe('numbers a static ability counts', () => {
  it('the X of a commander on the stack is part of its mana value (CR 202.3e)', () => {
    const t = playTable({ battlefield: [[being('Herald', 'Elf', '0/1', 'This creature gets +X/+X, where X is the greatest mana value among your commanders.')], []], command: [[asCommander(being('Hydra', 'Hydra', '1/1', '', '{X}{G}'))], []], pools: ['GGGGG', ''] });
    expect(see(t, 'Test Herald').power).toBe(1);
    t.put(0, 'Test Hydra', (p) => (p.body.k === 'x' ? { k: 'x', x: 4 } : undefined));
    expect(see(t, 'Test Hydra').manaValue).toBe(5);
    expect(see(t, 'Test Herald').power).toBe(5);
  });
  it('differently named cards in a graveyard count once for each name', () => {
    const t = playTable({ battlefield: [[being('Keeper', 'Elf', '1/1', 'This creature gets +X/+X, where X is the number of differently named creature cards in your graveyard.')], []], graveyards: [[ox('Ant'), ox('Ant')], []] });
    expect(see(t, 'Test Keeper').power).toBe(2);
  });
  it('a token that entered is no nontoken creature', () => {
    const run = (first: CardSpec): number => {
      const t = playTable({ battlefield: [[being('Probe', 'Elf', '1/1', 'As long as a nontoken creature entered under your control this turn, Test Probe gets +1/+1.')], []], hands: [[first], []] });
      t.cast(0, first.card.name);
      return see(t, 'Test Probe').power as number;
    };
    expect(run(being('Cub', 'Bear', '1/1', '', '{0}'))).toBe(2);
    expect(run(spell('Seed', 'Create a 1/1 green Saproling creature token.'))).toBe(1);
  });
});

describe('what happened earlier this turn', () => {
  it('a source that dealt damage twice is asked about as it was each time', () => {
    const gun = being('Gun', 'Goblin', '1/1', '{0}: This creature deals 1 damage to target player.');
    const t = playTable({ battlefield: [[gun], []], hands: [[spell('Paint', 'Target creature becomes blue until end of turn.'), readCard('Test Toll', 'Instant', '{0}', 'You gain X life, where X is the number of your opponents who were dealt damage by a blue creature this turn.')], []] });
    t.activate(0, 'Test Gun', 0, aimAt([1]));
    t.cast(0, 'Test Paint', aimAt(['Test Gun']));
    t.activate(0, 'Test Gun', 0, aimAt([1]));
    t.cast(0, 'Test Toll');
    expect([t.life(0), t.life(1)]).toStrictEqual([41, 38]);
  });
  it('"artifact or creature cards ... for the first time each turn": any of the types is one of them (CR 603.2)', () => {
    const t = playTable({ battlefield: [[thing('Well', 'Enchantment', 'Whenever one or more artifact or creature cards are put into your graveyard from anywhere for the first time each turn, you gain 1 life.')], []], libraries: [[thing('Cog', 'Artifact', ''), ox('Ant'), ...lands()], lands()], hands: [[spell('Drip One', 'Mill a card.'), spell('Drip Two', 'Mill a card.')], []] });
    t.cast(0, 'Test Drip One');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Drip Two');
    expect(t.life(0)).toBe(41);
  });
  it('a stun counter taken off as an extra combat untaps is seen to be removed (CR 122.1d)', () => {
    const t = playTable({ battlefield: [[placed(ox('Dazed'), { counters: { stun: 1 }, tapped: true }), thing('Bell', 'Enchantment', 'Whenever a counter is removed from a creature you control, you gain 7 life.')], []], hands: [[readCard('Test Charge', 'Sorcery', '{0}', "After this main phase, there's an additional combat phase. At the beginning of that combat, untap all creatures you control.")], []] });
    t.cast(0, 'Test Charge');
    t.d.run((s) => s.turn.step === 'main2');
    expect([t.sc.find('Test Dazed').counters, t.life(0)]).toStrictEqual([{}, 47]);
  });
});
