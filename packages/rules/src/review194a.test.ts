// Findings of a review of the engine's core, each reproduced with invented cards before it was fixed:
// what an ability, a cost, a replacement effect or a hidden card did, and what the rules say of it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { apply } from './engine.js';
import { legalActions } from './index.js';
import type { ObjId, Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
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
