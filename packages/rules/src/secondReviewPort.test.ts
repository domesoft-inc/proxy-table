// The faults that the second review of the deck branch found and that were in this engine as well, each
// carried over to the code here: every case played out with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { defaultAnswer } from './engine.js';
import { protectedByStatic } from './playerRules.js';
import { protectedFrom } from './rules.js';
import { findSBAs } from './sba.js';
import { aimAt, both, countersOf, playTable, readCard, say, spellOf, written, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, type CardSpec } from './testing/scenario.js';

const rock = (name: string): CardSpec => readCard(name, 'Artifact', '{1}', '');
const filler = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const look = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const pool = (t: PlayTable, seat: number): string[] => (t.sc.state.players[seat]?.pool ?? []).map((u) => u.type);
/** Has that seat act next, whoever's turn it is. */
const now = (t: PlayTable, seat: number): void => { t.sc.state.turn.priority = seat; };

describe('a chosen card type (CR 614.12b, 702.16b)', () => {
  const envoy = written('Test Envoy', 'Creature — Angel', '{W}', 'As this creature enters, choose a card type.\nYou and creatures you control have protection from the chosen card type.', { pt: '7/7' });
  it('protects from the one chosen and from no other', () => {
    const t = playTable({ hands: [[envoy], []], battlefield: [[], [rock('Test Rock'), creature('Test Ox', '{1}', 2, 2)]] });
    t.cast(0, 'Test Envoy', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.body.options.find((o) => o.toLowerCase() === 'artifact') ?? '' } : undefined));
    const me = look(t, 'Test Envoy');
    expect(['Test Rock', 'Test Ox'].map((n) => protectedFrom(t.sc.state, me, look(t, n)))).toStrictEqual([true, false]);
    expect(['Test Rock', 'Test Ox'].map((n) => protectedByStatic([me], 0, look(t, n)))).toStrictEqual([true, false]);
  });
});

describe('damage dealt back (CR 615.5, 608.2h)', () => {
  const payback = readCard('Test Payback', 'Instant', '{W}', "Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you don't control. If damage from a creature source is prevented this way, Test Payback deals that much damage to that creature. If damage from a noncreature source is prevented this way, Test Payback deals that much damage to the source's controller.");
  it('goes nowhere when the creature it came from has left: it was a creature, so its controller is spared', () => {
    const poker = readCard('Test Poker', 'Creature — Goblin', '{R}', '{R}: Test Poker deals 2 damage to any target.', '1/3');
    const snuff = readCard('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[payback, snuff], []], battlefield: [[], [poker]] });
    t.cast(0, 'Test Payback');
    now(t, 1);
    t.d.act(1, { t: 'activate', obj: t.sc.id('Test Poker'), ability: 0 });
    while (t.sc.state.casting) {
      const p = t.sc.state.pending!.prompts[0]!;
      const next = defaultAnswer(t.sc.state, t.sc.lib, 1)!;
      t.d.act(1, p.body.k === 'targets' ? { t: 'answer', prompt: p.id, answer: { k: 'targets', chosen: [[{ player: 0 }]] } } : next);
    }
    now(t, 0);
    t.cast(0, 'Test Snuff', aimAt(['Test Poker']));
    expect(t.sc.find('Test Poker').zone).toBe('graveyard');
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 40]);
  });
});

describe('a creature type chosen (CR 205.3m)', () => {
  it('offers no subtype of another card type', () => {
    const idol = readCard('Test Idol', 'Artifact', '{0}', 'As this artifact enters, choose a creature type.\nCreatures you control of the chosen type get +1/+1.');
    const blade = readCard('Test Blade', 'Artifact Creature — Equipment Golem', '{1}', '', '1/1');
    const t = playTable({ hands: [[idol], []], battlefield: [[blade], []] });
    let offered: readonly string[] = [];
    t.cast(0, 'Test Idol', (p) => { if (p.body.k === 'chooseType') offered = p.body.options; return undefined; });
    expect(offered).toStrictEqual(['Golem']);
  });
});

describe('differently named (CR 201.2b)', () => {
  it('counts nothing for what has no name', () => {
    const map = readCard('Test Map', 'Sorcery', '{G}', 'You gain life equal to the number of differently named creatures you control.');
    const t = playTable({ hands: [[map], []], battlefield: [[creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 2, 2)], []] });
    t.sc.find('Test Elk').status.faceDown = true;
    t.cast(0, 'Test Map');
    expect(t.life(0)).toBe(41);
  });
});

describe('a commander countered into its owner\'s library (CR 701.6a, 903.9b)', () => {
  it('was countered, though its owner is still to say where it goes', () => {
    const drain = written('Test Drain', 'Instant', '{U}', 'Counter target spell. If a creature spell was countered this way, draw a card.');
    for (const a of drain.extra) if (a.kind === 'spell') for (const s of a.effect.steps) if (s.op === 'counter') s.to = 'library';
    const boss = asCommander(creature('Test Boss', '{1}', 3, 3));
    const t = playTable({ hands: [[], [drain]], command: [[boss], []], libraries: [filler(3), filler(3)] });
    t.put(0, 'Test Boss');
    now(t, 1);
    t.cast(1, 'Test Drain', aimAt(['Test Boss']));
    expect(t.hand(1)).toHaveLength(1);
  });
});

describe('a trigger that is stopped (CR 603.2g)', () => {
  const hush = readCard('Test Hush', 'Artifact', '{1}', "Creatures entering don't cause abilities to trigger.");
  it('has not used up "only once each turn"', () => {
    const choir = readCard('Test Choir', 'Enchantment', '{W}', 'Whenever a creature you control enters, you gain 1 life. This ability triggers only once each turn.');
    const smash = readCard('Test Smash', 'Instant', '{R}', 'Destroy target artifact.');
    const t = playTable({ hands: [[creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 2, 2), smash], []], battlefield: [[choir, hush], []] });
    t.cast(0, 'Test Ox');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Smash', aimAt(['Test Hush']));
    t.cast(0, 'Test Elk');
    expect(t.life(0)).toBe(41);
  });
  it('may be a delayed one', () => {
    const when = readCard('Test Choir', 'Enchantment', '{W}', 'Whenever a creature you control enters, you gain 1 life.').extra[0];
    if (when?.kind !== 'triggered') throw new Error('not a triggered ability');
    const vow: CardSpec = { ...creature('Test Vow', '{W}', 0, 0), extra: [spellOf('Whenever a creature you control enters this turn, you gain 1 life.', [{ op: 'delayed', when: when.when, body: when.effect, dur: 'untilEOT' }])] };
    vow.card = { ...vow.card, typeLine: 'Sorcery', mainType: 'Sorcery' };
    for (const [board, life] of [[[], 41], [[hush], 40]] as const) {
      const t = playTable({ hands: [[vow, creature('Test Ox', '{1}', 2, 2)], []], battlefield: [[...board], []] });
      t.cast(0, 'Test Vow');
      t.cast(0, 'Test Ox');
      expect(t.life(0)).toBe(life);
    }
  });
});

describe('a token about to enter (CR 614.12)', () => {
  it('enters untapped where an effect says so, though it is made tapped', () => {
    const dawn = readCard('Test Dawn', 'Enchantment', '{W}', 'Creatures you control enter untapped.');
    const call = readCard('Test Call', 'Sorcery', '{W}', 'Create a tapped 1/1 white Soldier creature token.');
    const t = playTable({ hands: [[call], []], battlefield: [[dawn], []] });
    t.cast(0, 'Test Call');
    expect(t.sc.find('Soldier').status.tapped).toBe(false);
  });
  it('takes the counters off as the card it copies would', () => {
    const thief = readCard('Test Thief', 'Creature — Vampire', '{B}', 'As this creature enters, remove all counters from all permanents. This creature enters with a +1/+1 counter on it for each counter removed this way.', '1/1');
    const twin = readCard('Test Twin', 'Sorcery', '{U}', "Create a token that's a copy of target creature.");
    const t = playTable({ hands: [[twin], []], battlefield: [[thief], [creature('Test Ox', '{1}', 2, 2)]] });
    t.sc.find('Test Ox').counters.charge = 3;
    t.cast(0, 'Test Twin', aimAt(['Test Thief']));
    const token = t.sc.all('Test Thief').find((o) => o.kind === 'token');
    expect([token?.counters['+1/+1'], countersOf(t, 'Test Ox', 'charge')]).toStrictEqual([3, 0]);
  });
});

describe('X that can\'t be 0 (CR 107.3a, 602.2b)', () => {
  it('is not activated by a player who can pay for no more', () => {
    const sage = readCard('Test Sage', 'Creature — Wizard', '{U}', "{X}: You gain X life. X can't be 0.", '1/1');
    const t = playTable({ battlefield: [[sage], []], pools: ['', ''] });
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Sage'), ability: 0 })).toContain("X can't be 0");
    expect([t.sc.state.casting, t.sc.state.pending, t.sc.state.zones.stack.length]).toStrictEqual([null, null, 0]);
  });
});

describe('mana abilities', () => {
  it('do not count for devotion what is sacrificed for them (CR 602.2b, 608.2h)', () => {
    const shrine = readCard('Test Shrine', 'Artifact', '{G}{G}{G}', '{T}, Sacrifice this artifact: Choose a color. Add an amount of mana of that color equal to your devotion to that color.');
    const t = playTable({ battlefield: [[shrine, creature('Test Ox', '{G}', 2, 2)], []], pools: ['', ''] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Shrine'), ability: 0, choice: null });
    expect(pool(t, 0)).toStrictEqual(['G']);
  });
  it('give to the chosen player only what is said of them (CR 605.3b)', () => {
    const spring = readCard('Test Spring', 'Artifact', '{1}', '{T}: Add {G}. A player of your choice adds {C}.');
    const t = playTable({ battlefield: [[spring], []], pools: ['', ''] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Spring'), ability: 0, choice: null });
    t.settle((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined));
    expect([pool(t, 0), pool(t, 1)]).toStrictEqual([['G'], ['C']]);
  });
});

describe('cards milled as a cost (CR 701.17, 614.1a)', () => {
  const elder = readCard('Test Elder', 'Enchantment', '{U}', 'If an opponent would mill one or more cards, they mill twice that many cards instead.');
  it.each(['{T}, Mill a card: Add {C}.', '{T}, Mill a card: You gain 1 life.'])('are as many as an effect makes them: %s', (text) => {
    const wheel = readCard('Test Wheel', 'Artifact', '{1}', text);
    const t = playTable({ battlefield: [[wheel], [elder]], libraries: [filler(5), filler(5)], pools: ['', ''] });
    t.activate(0, 'Test Wheel', 0);
    expect(t.sc.state.zones.graveyard[0]).toHaveLength(2);
  });
});

describe('buyback beside kicker (CR 702.27a, 702.33d)', () => {
  const growth = readCard('Test Growth', 'Sorcery', '{G}', 'Kicker {1}\nBuyback {1}\nYou gain 2 life. If this spell was kicked, you gain 3 life.');
  it.each([[[0], 'graveyard', 45], [[1], 'hand', 42], [[0, 1], 'hand', 45]] as const)('each does only its own: %j', (paid, zone, life) => {
    const t = playTable({ hands: [[growth], []] });
    t.cast(0, 'Test Growth', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [...paid] } : undefined));
    expect([t.sc.find('Test Growth').zone, t.life(0)]).toStrictEqual([zone, life]);
  });
});

describe('what an Aura may enchant (CR 303.4c, 704.5m)', () => {
  it('a creature that has grown past the power it names loses it', () => {
    const leash = readCard('Test Leash', 'Enchantment — Aura', '{W}', "Enchant creature with power 2 or less\nEnchanted creature can't attack.");
    const t = playTable({ hands: [[leash], []], battlefield: [[], [creature('Test Ox', '{1}', 2, 2)]] });
    t.cast(0, 'Test Leash', aimAt(['Test Ox']));
    expect(t.sc.find('Test Leash').zone).toBe('battlefield');
    t.sc.find('Test Ox').counters['+1/+1'] = 1;
    expect(findSBAs(t.sc.state, t.sc.lib).moves.map((m) => m.obj)).toStrictEqual([t.sc.id('Test Leash')]);
  });
  it('a card in a graveyard is no permanent', () => {
    const wake = written('Test Wake', 'Enchantment — Aura', '{B}', 'Enchant creature card in a graveyard');
    const t = playTable({ battlefield: [[wake], [creature('Test Ox', '{1}', 2, 2)]] });
    t.sc.find('Test Wake').attachedTo = { obj: t.sc.id('Test Ox') };
    expect(findSBAs(t.sc.state, t.sc.lib).moves.map((m) => m.obj)).toStrictEqual([t.sc.id('Test Wake')]);
  });
});

describe('an Aura that comes back (CR 400.7)', () => {
  it('is not found by the ability of the one it was before', () => {
    const veil = readCard('Test Veil', 'Enchantment — Aura', '{W}', "Enchant creature\nWhen enchanted creature dies, return this card to its owner's hand.");
    const snuff = readCard('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    const raise = readCard('Test Raise', 'Instant', '{B}', 'Return target enchantment card from your graveyard to the battlefield.');
    const purge = readCard('Test Purge', 'Instant', '{W}', 'Destroy target enchantment.');
    const t = playTable({ hands: [[veil, snuff, raise, purge], []], battlefield: [[creature('Test Elk', '{1}', 2, 2)], [creature('Test Ox', '{1}', 2, 2)]] });
    t.cast(0, 'Test Veil', aimAt(['Test Ox']));
    t.put(0, 'Test Snuff', aimAt(['Test Ox']));
    t.d.pass(0);
    t.d.pass(1);
    expect(t.sc.find('Test Veil').zone).toBe('graveyard');
    const top = (name: string, choose: Chooser): void => {
      const under = t.sc.state.zones.stack.length;
      now(t, 0);
      t.put(0, name, choose);
      for (let i = 0; i < 20 && t.sc.state.zones.stack.length > under; i++) {
        const p = t.sc.state.pending?.prompts[0];
        if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default as never });
        else t.d.pass(t.sc.state.turn.priority as number);
      }
    };
    const onElk: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Elk')] } : undefined);
    top('Test Raise', both(aimAt(['Test Veil']), onElk));
    expect(t.sc.find('Test Veil').zone).toBe('battlefield');
    top('Test Purge', aimAt(['Test Veil']));
    expect(t.sc.state.zones.stack).toHaveLength(1);
    t.settle();
    expect(t.sc.find('Test Veil').zone).toBe('graveyard');
  });
});

describe('looking at the top of an empty library', () => {
  it('puts nothing down, and proliferates for all that is short', () => {
    const survey = readCard('Test Survey', 'Sorcery', '{G}', 'Look at the top six cards of your library. Put up to two land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order. If you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference.');
    const t = playTable({ hands: [[survey], []], battlefield: [[rock('Test Rock')], []], libraries: [[], filler(2)] });
    t.sc.find('Test Rock').counters.charge = 1;
    const events = t.cast(0, 'Test Survey', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined)));
    expect([countersOf(t, 'Test Rock', 'charge'), events.filter((e) => e.e.k === 'proliferated').length]).toStrictEqual([3, 2]);
  });
});

// These two the engine here had right already.
describe('what the deck branch had to mend and this engine did not', () => {
  it('"when you do" does not follow the exile of a card that has gone (CR 603.12)', () => {
    const crow = readCard('Test Crow', 'Enchantment', '{B}', 'Whenever a creature an opponent controls dies, exile it. When you do, you gain 1 life.');
    const snuff = readCard('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    for (const [gone, life] of [[false, 41], [true, 40]] as const) {
      const t = playTable({ hands: [[snuff], []], battlefield: [[crow], [creature('Test Ox', '{1}', 2, 2)]] });
      t.put(0, 'Test Snuff', aimAt(['Test Ox']));
      t.d.pass(0);
      t.d.pass(1);
      expect(t.sc.state.zones.stack).toHaveLength(1);
      const ox = t.sc.find('Test Ox');
      expect(ox.zone).toBe('graveyard');
      if (gone) t.d.act(1, { t: 'fix', op: { op: 'move', obj: ox.id, to: 'hand', pos: 'top', controller: null, tapped: false } });
      t.settle(say(true));
      expect(t.life(0)).toBe(life);
    }
  });
  it('a copy enters with its counters doubled once (CR 614.16, 707.2)', () => {
    const mimic = readCard('Test Mimic', 'Creature — Shapeshifter', '{U}', 'You may have this creature enter as a copy of any creature on the battlefield.', '0/0');
    const snake = readCard('Test Snake', 'Creature — Snake', '{G}', 'This creature enters with two +1/+1 counters on it.', '1/1');
    const season = readCard('Test Season', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on that creature instead.');
    const t = playTable({ hands: [[mimic], []], battlefield: [[season], [snake]] });
    const copy: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);
    t.cast(0, 'Test Mimic', both(say(true), copy));
    expect(t.sc.find('Test Snake', { controller: 0 }).counters['+1/+1']).toBe(4);
  });
});
