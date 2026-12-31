// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. Third round: the mana value of a spell with {X}, counters a
// permanent enters with, keywords given to spells, whose creatures may not block, an Aura that comes
// back, the card ninjutsu reveals, and who "each other player" is.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { compileText } from './text/compile.js';
import { aimAt, both, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const being = (name: string, type: string, pt: string, text: string): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const ench = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const bolt = (type = 'Instant', text = 'Test Bolt deals 3 damage to target player.'): CardSpec => readCard('Test Bolt', type, '{1}', text);
const kill = readCard('Test Kill', 'Instant', '{1}', 'Destroy target creature.');
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const hands = (t: PlayTable): number[] => t.sc.state.players.map((_, s) => t.hand(s).length);
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable): string[] => t.names(t.sc.state.zones.graveyard[0]!);
const upkeepOf = (t: PlayTable, seat: number, choose?: Chooser): void => { advance(t, (s) => s.turn.step === 'upkeep' && s.turn.active === seat && s.zones.stack.length === 0 && !s.pending, choose); };

describe('the mana value of a spell with {X} on the stack counts the X announced (CR 202.3e)', () => {
  const cast = (x: number, cost: string): number => {
    const t = playTable({ libraries: lands(2), battlefield: [[ench('Test Tally', "Whenever you cast an instant or sorcery spell, you gain life equal to that spell's mana value."), ench('Test Gate', 'Whenever you cast a spell with mana value 4 or greater, you gain 10 life.')], []], hands: [[readCard('Test Ration', 'Sorcery', cost, 'You gain X life.')], []] });
    t.cast(0, 'Test Ration', both((p) => (p.body.k === 'x' ? { k: 'x', x } : undefined), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.min) } : undefined)));
    return t.life(0) - 40 - x;
  };
  it('once for each {X}', () => {
    expect(cast(3, '{X}{1}')).toBe(14);
    expect(cast(2, '{X}{1}')).toBe(3);
    expect(cast(2, '{X}{X}')).toBe(14);
  });
  it('anywhere else the X is 0', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Ration', 'Sorcery', '{X}{1}', 'You gain X life.')], []] });
    t.cast(0, 'Test Ration', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ration')).manaValue).toBe(1);
  });
});

describe('a permanent that enters with counters had them put on it (CR 122.6)', () => {
  const after = (first: string, later: boolean): number => {
    const captain = being('Test Captain', 'Human', '2/2', first + 'At the beginning of your end step, if a counter was put on this creature this turn, put a +1/+1 counter on each other creature you control.');
    const t = playTable({ libraries: lands(2), battlefield: [[ox()], []], hands: [[captain], []] });
    t.cast(0, 'Test Captain');
    if (later) upkeepOf(t, 0);
    const before = countersOf(t, 'Test Ox');
    upkeepOf(t, 1);
    return countersOf(t, 'Test Ox') - before;
  };
  it('in the turn it entered, and not in a later one', () => {
    expect(after('This creature enters with a +1/+1 counter on it.\n', false)).toBe(1);
    expect(after('This creature enters with a +1/+1 counter on it.\n', true)).toBe(0);
  });
  it('one that entered without counters had none', () => {
    expect(after('', false)).toBe(0);
  });
});

describe('"can\'t be blocked by creatures that player controls" (CR 509.1b)', () => {
  const stone = readCard('Test Gate', 'Artifact', '{1}', "{0}: Choose a player with the most life or tied for most life. Target creature can't be blocked by creatures that player controls this turn.");
  const blocked = (life: number): boolean => {
    const t = playTable({ battlefield: [[ox(), stone], [ox('Their Ox', 1, 5)]] });
    t.sc.state.players[1]!.life = life;
    t.activate(0, 'Test Gate', 0, aimAt(['Test Ox']));
    fight(t, [['Test Ox', 1]], life < 40 ? [['Their Ox', 'Test Ox']] : []);
    return t.asked.some((p) => p.body.k === 'blockers' && p.body.options.some((o) => o.canBlock.length > 0));
  };
  it('keeps that player from blocking it and nobody else', () => {
    expect(blocked(50)).toBe(false);
    expect(blocked(30)).toBe(true);
  });
});

describe('keywords an ability gives to spells on the stack (CR 611.3a, 702.15b)', () => {
  const life = (says: string, seat: number, spell: CardSpec): number[] => {
    const t = playTable({ libraries: lands(2), battlefield: [[ench('Test Choir', says)], []], hands: [seat === 0 ? [spell] : [], seat === 1 ? [spell] : []] });
    if (seat === 1) t.d.pass(0);
    t.cast(seat, 'Test Bolt', aimAt([1]));
    return lives(t);
  };
  it('lifelink: whoever cast the spell gains the life, only for the spells it speaks of', () => {
    expect(life('Instant and sorcery spells you control have lifelink.', 0, bolt())).toStrictEqual([43, 37]);
    expect(life('Instant and sorcery spells you control have lifelink.', 0, bolt('Sorcery'))).toStrictEqual([43, 37]);
    expect(life('Instant and sorcery spells you control have lifelink.', 1, bolt())).toStrictEqual([40, 37]);
    expect(life('Creature spells you control have lifelink.', 0, bolt())).toStrictEqual([40, 37]);
  });
  it('deathtouch (CR 702.2b) and wither (CR 702.80a)', () => {
    const hit = (keyword: string): [boolean, number] => {
      const t = playTable({ battlefield: [[ench('Test Choir', 'Instant and sorcery spells you control have ' + keyword + '.')], [ox('Big Ox', 9, 9)]], hands: [[bolt('Instant', 'Test Bolt deals 1 damage to target creature.')], []] });
      t.cast(0, 'Test Bolt', aimAt(['Big Ox']));
      return board(t).includes('Big Ox') ? [true, countersOf(t, 'Big Ox', '-1/-1')] : [false, 0];
    };
    expect(hit('deathtouch')).toStrictEqual([false, 0]);
    expect(hit('wither')).toStrictEqual([true, 1]);
    expect(hit('lifelink')).toStrictEqual([true, 0]);
  });
});

describe('an Aura whose ability triggers as the enchanted creature dies finds itself in the graveyard (CR 400.7f)', () => {
  const exile = readCard('Test Gone', 'Instant', '{1}', 'Exile target creature.');
  const table = (says: string): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox()], []], hands: [[readCard('Test Gift', 'Enchantment — Aura', '{1}', 'Enchant creature\n' + says), kill, exile], []] });
    t.cast(0, 'Test Gift', aimAt(['Test Ox']));
    return t;
  };
  const back = "When enchanted creature dies, return that card to the battlefield under its owner's control. Return this card to the battlefield attached to that creature at the beginning of the next end step.";
  it('and comes back attached to that creature', () => {
    const t = table(back);
    t.cast(0, 'Test Kill', aimAt(['Test Ox']));
    expect([board(t), yard(t)]).toStrictEqual([['Test Ox'], ['Test Kill', 'Test Gift']]);
    upkeepOf(t, 1);
    expect(t.sc.find('Test Gift').attachedTo).toStrictEqual({ obj: t.sc.id('Test Ox') });
  });
  it('but stays there when that creature is gone (CR 303.4i)', () => {
    const t = table(back);
    t.cast(0, 'Test Kill', aimAt(['Test Ox']));
    t.cast(0, 'Test Gone', aimAt(['Test Ox']));
    upkeepOf(t, 1);
    expect([board(t), yard(t)]).toStrictEqual([[], ['Test Kill', 'Test Gift', 'Test Gone']]);
  });
  it('or goes to the hand; when nothing died it does not', () => {
    const says = "When enchanted creature dies, return this card to its owner's hand.";
    const t = table(says);
    t.cast(0, 'Test Kill', aimAt(['Test Ox']));
    expect(t.names(t.hand(0))).toContain('Test Gift');
    const other = table(says);
    other.cast(0, 'Test Gone', aimAt(['Test Ox']));
    expect(yard(other)).toContain('Test Gift');
  });
});

describe('ninjutsu reveals the card (CR 702.49a-b)', () => {
  /** Activates it once blockers are declared; what each seat's view says of the two cards before, while paying, on the stack and at the end. */
  const play = (meanwhile?: (t: PlayTable) => void): { seen: boolean[][]; events: string[]; t: PlayTable } => {
    const t = playTable({ players: 3, battlefield: [[ox(), basic('Mountain')], [], []], hands: [[being('Test Shade', 'Ninja', '4/4', 'Ninjutsu {R}'), ox('Secret Ox')], [], []] });
    const seen: boolean[][] = [];
    const look = (): void => { seen.push([1, 2].flatMap((seat) => ['Test Shade', 'Secret Ox'].map((name) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)).includes(name)))); };
    const act = t.d.act;
    let events: string[] = [];
    let done = false;
    t.d.act = (seat, a) => {
      if (!done && seat === 0 && a.t === 'pass' && t.sc.state.turn.step === 'declareBlockers') {
        done = true;
        look();
        const from = t.sc.state.events.length;
        act(0, { t: 'activate', obj: t.sc.id('Test Shade'), ability: 1 });
        look();
        while (t.sc.state.casting) {
          const p = t.sc.state.pending!.prompts[0]!;
          act(0, { t: 'answer', prompt: p.id, answer: p.default ?? { k: 'chooseObjects', objs: [t.sc.id('Test Ox')] } });
        }
        look();
        events = t.sc.state.events.slice(from).map((e) => e.e.k).filter((k) => k === 'reveal' || k === 'activate');
        meanwhile?.(t);
      }
      return act(seat, a);
    };
    fight(t, [['Test Ox', 1]]);
    return { seen, events, t };
  };
  it('to everyone once it is activated, not before, and no other card', () => {
    const { seen, events, t } = play();
    expect(seen).toStrictEqual([[false, false, false, false], [false, false, false, false], [true, false, true, false]]);
    expect(events).toStrictEqual(['reveal', 'activate']);
    expect(lives(t)).toStrictEqual([40, 36, 40]);
  });
  it('and one that has left the hand is not put onto the battlefield', () => {
    const { t } = play((x) => { x.d.act(0, { t: 'fix', op: { op: 'move', obj: x.sc.id('Test Shade'), to: 'graveyard', pos: 'top', controller: null, tapped: false } }); });
    expect(board(t)).toStrictEqual(['Mountain']);
    expect(lives(t)).toStrictEqual([40, 40, 40]);
  });
});

describe('"each other player" after a player other than you (CR 608.2c)', () => {
  it('its owner draws, everyone else loses life, you too', () => {
    const goat = being('Test Goat', 'Goat', '2/2', "{1}: Draw a card. Gain control of this creature and put a -1/-1 counter on it. Only your opponents may activate this ability and only as a sorcery.\nWhen this creature dies, if it had one or more -1/-1 counters on it, its owner draws that many cards and each other player loses that much life.");
    const t = playTable({ players: 3, libraries: lands(3), battlefield: [[], [placed(goat, { counters: { '-1/-1': 1 } })], []] });
    t.activate(0, 'Test Goat', 0);
    expect([lives(t), hands(t)]).toStrictEqual([[38, 40, 38], [1, 2, 0]]);
  });
  it('everyone but the player who cast the spell', () => {
    const cast = (seat: number, says: string): number[] => {
      const t = playTable({ players: 3, libraries: lands(3), battlefield: [[], [ench('Test Scribe', says)], []], hands: [0, 1, 2].map((s) => (s === seat ? [ox('Calf')] : [])), turn: { active: seat, priority: seat } });
      t.cast(seat, 'Calf', say(true));
      return hands(t);
    };
    expect(cast(0, 'Whenever a player casts a creature spell, each other player draws a card.')).toStrictEqual([0, 1, 1]);
    expect(cast(1, 'Whenever a player casts a creature spell, each other player draws a card.')).toStrictEqual([1, 0, 1]);
    expect(cast(0, 'Whenever a player casts a creature spell, each other player may draw a card.')).toStrictEqual([0, 1, 1]);
  });
  it('everyone but the player targeted, who may be you', () => {
    const at = (seat: number): number[] => {
      const t = playTable({ players: 3, libraries: lands(3), hands: [[readCard('Test Ration', 'Sorcery', '{1}', 'Target player draws two cards. Each other player loses 2 life.')], [], []] });
      t.cast(0, 'Test Ration', aimAt([seat]));
      return lives(t);
    };
    expect([at(1), at(0)]).toStrictEqual([[38, 40, 38], [40, 38, 38]]);
  });
  it('your opponents where only you were spoken of', () => {
    const t = playTable({ players: 3, libraries: lands(3), hands: [[readCard('Test Ration', 'Sorcery', '{1}', 'You draw two cards, then each other player draws a card.')], [], []] });
    t.cast(0, 'Test Ration');
    expect(hands(t)).toStrictEqual([2, 1, 1]);
  });
  it('by hand where the words leave open who they are', () => {
    const conf = (says: string): string | undefined => compileText(says, { isSpell: false })[0]?.conf;
    expect(conf('Whenever a creature an opponent controls dies, each other player loses 1 life.')).toBe('none');
    expect(conf('At the beginning of your upkeep, each other player loses 1 life.')).toBe('understood');
  });
});

describe('a payment never takes a rider that would kill its player (CR 605.1a, 614.1a)', () => {
  const pay = (life: number, more: CardSpec[]): string => {
    const spring = readCard('Test Spring', 'Land', '', '{T}: Add {R} or {W}. This land deals 1 damage to you.');
    const t = playTable({ pools: ['', ''], libraries: lands(2), battlefield: [[spring, ...more], [ox()]], hands: [[readCard('Test Spark', 'Instant', '{R}', 'You gain 5 life.')], []] });
    t.sc.state.players[0]!.life = life;
    try { t.cast(0, 'Test Spark'); } catch { return 'not paid for'; }
    return t.sc.state.players[0]!.status + ' ' + t.life(0);
  };
  const double = ench('Test Furnace', 'If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.');
  it('with the damage as it will be dealt, doubled', () => {
    expect(pay(3, [double])).toBe('playing 6');
    expect(pay(2, [double])).toBe('not paid for');
    expect(pay(2, [])).toBe('playing 6');
    expect(pay(1, [])).toBe('not paid for');
  });
  it('an ability the rider triggers goes on the stack above the spell (CR 603.3)', () => {
    const t = playTable({ pools: ['', ''], libraries: lands(2), battlefield: [[readCard('Test Spring', 'Land', '', '{T}: Add {R} or {W}. This land deals 1 damage to you.'), ench('Test Watch', 'Whenever you lose life, draw a card.')], []], hands: [[readCard('Test Spark', 'Instant', '{R}', 'You gain 5 life.')], []] });
    const from = t.sc.state.events.length;
    t.cast(0, 'Test Spark');
    // The life gained is the spell's: the card is drawn before it (what the damage takes is said as the land is tapped).
    const order = t.sc.state.events.slice(from).flatMap((e) => (e.e.k === 'life' ? (e.e.delta > 0 ? ['gain'] : []) : ['damage', 'cast', 'trigger', 'draw'].includes(e.e.k) ? [e.e.k] : []));
    expect(order).toStrictEqual(['damage', 'cast', 'trigger', 'draw', 'gain']);
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([1, 44]);
  });
});
