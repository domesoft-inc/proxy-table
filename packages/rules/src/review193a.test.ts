// Findings of a second review of the engine's core, each reproduced with invented cards before it was
// fixed: what a card did, and what the rules say of it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, playTable, read, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const readRoom = (name: string, cost: string, left: string, right: string): CardSpec => read(written(name, 'Enchantment — Room', cost, left + '\n\n---\n\n' + right, { layout: 'split' }));
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const give = (seat: Seat): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
/** Activates a mana ability and answers what it asks. */
const tapFor = (t: PlayTable, seat: Seat, name: string, choice: number | null = null, choose?: Chooser): void => {
  t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice });
  t.settle(choose);
};

describe('activating a mana ability (CR 605.1a, 106.12, 602.2)', () => {
  const grove = thing('Grove', 'Artifact', '{T}: Add {G} for each Elf you control.');
  const chimes = thing('Chimes', 'Artifact', '{T}: A player of your choice adds {C}.');
  const both2 = thing('Pair', 'Artifact', '{T}: Add {W}. A player of your choice adds {C}.');
  const mine = thing('Mine', 'Enchantment', 'Whenever you activate an ability, you gain 1 life.');
  const taps = thing('Taps', 'Enchantment', 'Whenever an opponent taps an artifact for mana, you gain 1 life.');
  const lives = (board: CardSpec, choose?: Chooser): number[] => {
    const t = playTable({ libraries: [lands(), lands()], pools: ['', ''], battlefield: [[board, mine], [mine, taps]] });
    // The second copy of the watcher is the other player's: both watch the one activation.
    tapFor(t, 0, board.card.name, null, choose);
    return [t.life(0) - 40, t.life(1) - 40];
  };
  it('counts also when it adds no mana, but nothing was tapped for mana then (G10)', () => {
    expect(lives(grove)).toStrictEqual([1, 0]);
  });
  it('is done by who activated it, whoever gets the mana (G11), and tapped the artifact for mana (G12)', () => {
    expect(lives(chimes, give(0))).toStrictEqual([1, 1]);
    expect(lives(chimes, give(1))).toStrictEqual([1, 1]);
  });
  it('is one activation when only part of the mana is for a chosen player', () => {
    expect(lives(both2, give(1))).toStrictEqual([1, 1]);
  });
  it('gives the chosen player their mana in each of the ways the rest can come out (G14)', () => {
    const well = thing('Well', 'Artifact', '{T}: Add an amount of mana of a chosen color equal to your devotion to that color. A player of your choice adds {C}.');
    const made = (choice: number): string[] => {
      const t = playTable({ libraries: [lands(), lands()], pools: ['', ''], battlefield: [[well, being('Monk', 'Monk', '1/1', '', '{W}'), being('Elf', 'Elf', '1/1', '', '{G}{G}{G}')], []] });
      tapFor(t, 0, 'Test Well', choice, give(1));
      return t.sc.state.players.map((p) => p.pool.map((u) => u.type).join(''));
    };
    expect([made(0), made(1)]).toStrictEqual([['W', 'C'], ['GGG', 'C']]);
  });
});

describe('mana kept until the end of combat (CR 500.5)', () => {
  it('is ordinary mana once combat is over, whatever kept it as combat ended (G13)', () => {
    const drum = being('Drummer', 'Goblin', '2/2', 'Firebending 1');
    const keep = thing('Vessel', 'Artifact', 'You don\'t lose unspent red mana as steps and phases end.');
    const doom = spell('Doom', 'Destroy target artifact.');
    const t = playTable({ libraries: [lands(), lands()], pools: ['', 'BB'], hands: [[doom], []], battlefield: [[drum, keep], []] });
    fight(t, [['Test Drummer', 1]]);
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
    t.cast(0, 'Test Doom', aimAt(['Test Vessel']));
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
    advance(t, (s) => s.turn.step === 'end');
    expect(t.sc.state.players[0]!.pool.length).toBe(0);
  });
});

describe('pairs of creatures (CR 702.95)', () => {
  const mate = being('Mate', 'Human', '2/2', 'Soulbond\nCreatures paired by ~ have indestructible.');
  const yes: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);
  const paired = (t: PlayTable, name: string): string | null => { const w = t.sc.find(name).paired?.with; return w === undefined ? null : t.names([w])[0] ?? null; };
  const rain = spell('Rain', '~ deals 2 damage to each creature.');
  it('a partner that is phased out is a partner still: no new pair is offered (G4)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[mate, ox('Ox'), spell('Fade', 'Target creature phases out.')], []], battlefield: [[ox('First')], []] });
    t.cast(0, 'Test Mate', yes);
    expect(paired(t, 'Test Mate')).toBe('Test First');
    t.cast(0, 'Test Fade', aimAt(['Test First']));
    t.cast(0, 'Test Ox', yes);
    expect(paired(t, 'Test Mate')).toBe('Test First');
    expect(paired(t, 'Test Ox')).toBe(null);
  });
  it('soulbond does not trigger without another unpaired creature of yours (G5)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[mate, ox('Ox')], []], battlefield: [[], [ox('Theirs')]] });
    const id = t.put(0, 'Test Mate');
    expect(id).toBeTruthy();
    t.d.pass(0); t.d.pass(1);
    expect([t.sc.find('Test Mate').zone, t.sc.state.zones.stack.length]).toStrictEqual(['battlefield', 0]);
    // The creature that comes later sets off the other half.
    t.cast(0, 'Test Ox', yes);
    expect(paired(t, 'Test Mate')).toBe('Test Ox');
  });
  it('a pair that has ended protects nobody from the damage already dealt (G20)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[mate, rain], [spell('Steal', 'Gain control of target creature until end of turn.')]], battlefield: [[ox('Ox')], []] });
    t.cast(0, 'Test Mate', yes);
    t.cast(0, 'Test Rain');
    expect(t.sc.find('Test Mate').zone).toBe('battlefield');
    t.d.pass(0);
    t.cast(1, 'Test Steal', aimAt(['Test Ox']));
    expect([t.sc.find('Test Mate').zone, t.sc.find('Test Ox').zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('an Aura that raises a creature enchants only a creature (CR 303.4c, 704.5m)', () => {
  it('and goes when what it raised is none (G19)', () => {
    const rouse = readCard('Test Rouse', 'Enchantment — Aura', '{1}', 'Enchant creature card in a graveyard\nWhen ~ enters, if it\'s on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with ~." Return enchanted creature card to the battlefield under your control and attach ~ to it. When ~ leaves the battlefield, that creature\'s controller sacrifices it.');
    const god = readCard('Test God', 'Legendary Enchantment Creature — God', '{3}', "Test God isn't a creature unless you control two or more Dragons.", '6/6');
    const raise = (card: CardSpec): (string | undefined)[] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[rouse], []], graveyards: [[card], []] });
      const id = t.sc.id(card.card.name);
      t.cast(0, 'Test Rouse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
      return [t.sc.find('Test Rouse').zone, t.sc.find(card.card.name).zone];
    };
    expect(raise(ox('Ox'))).toStrictEqual(['battlefield', 'battlefield']);
    expect(raise(god)).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('winning by drawing from an empty library (CR 614.1a, 704.5b)', () => {
  const scholar = being('Scholar', 'Wizard', '1/1', 'If you would draw a card while your library has no cards in it, you win the game instead.');
  it('is decided as the card would be drawn, not by what is there later (G21)', () => {
    const late = spell('Late', 'Draw a card. Return target creature card from your graveyard to the battlefield.');
    const t = playTable({ libraries: [[], lands()], hands: [[late], []], graveyards: [[scholar], []] });
    t.cast(0, 'Test Late', aimAt(['Test Scholar']));
    expect([0, 1].map((s) => t.sc.state.players[s]!.status)).toStrictEqual(['lost', 'playing']);
  });
  it('works for the draw of the draw step as well', () => {
    const t = playTable({ libraries: [lands(), []], battlefield: [[], [scholar]] });
    advance(t, (s) => s.result !== null);
    expect([0, 1].map((s) => t.sc.state.players[s]!.status)).toStrictEqual(['lost', 'playing']);
  });
});

describe('what a replacement effect does as something enters or leaves (CR 614.6, 614.12, 122.6)', () => {
  const taker = being('Taker', 'Vampire', '1/1', 'As ~ enters, remove all counters from all permanents. ~ enters with a +1/+1 counter on it for each counter removed this way.', '{0}');
  const clone = being('Clone', 'Shapeshifter', '0/0', 'You may have ~ enter as a copy of any creature on the battlefield.', '{0}');
  const loaded = placed(ox('Ox'), { counters: { '+1/+1': 2 } });

  it('no life is gained with the exiled card while nobody can gain any (G54, CR 119.7)', () => {
    const stone = thing('Stone', 'Artifact', 'If a nontoken creature an opponent controls would die, instead exile it and you gain 2 life.');
    const doom = spell('Doom', 'Destroy target creature.');
    const after = (more: CardSpec[]): unknown[] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[doom], []], battlefield: [[stone, ...more], [ox('Ox')]] });
      t.cast(0, 'Test Doom', aimAt(['Test Ox']));
      return [t.life(0), t.sc.find('Test Ox').zone];
    };
    expect(after([])).toStrictEqual([42, 'exile']);
    expect(after([thing('Lock', 'Enchantment', "Players can't gain life.")])).toStrictEqual([40, 'exile']);
  });

  it('who has a creature take the counters as it enters is who removes them (G17, CR 122.1)', () => {
    const glass = thing('Glass', 'Artifact', 'Whenever you remove a time counter from ~, you gain 1 life.');
    const gained = (seat: Seat): number => {
      const t = playTable({ turn: { active: seat, priority: seat }, libraries: [lands(), lands()], hands: [seat === 0 ? [taker] : [], seat === 1 ? [taker] : []], battlefield: [[placed(glass, { counters: { time: 2 } })], []] });
      t.cast(seat, 'Test Taker');
      expect([countersOf(t, 'Test Glass', 'time'), countersOf(t, 'Test Taker')]).toStrictEqual([0, 2]);
      return t.life(0) - 40;
    };
    expect(gained(0)).toBe(2);
    expect(gained(1)).toBe(0);
  });

  it('a copy of such a creature takes the counters too, and does not double them (G59, CR 707.5)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[clone], []], battlefield: [[loaded, taker], []] });
    const id = t.sc.id('Test Taker');
    t.cast(0, 'Test Clone', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [id] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    const copy = t.sc.state.zones.battlefield.map((x) => t.sc.state.objects[x]!).find((o) => o.copyOf);
    expect([countersOf(t, 'Test Ox'), copy?.counters['+1/+1']]).toStrictEqual([0, 2]);
  });

  it('what enters at the same moment keeps the counters it enters with (G55, CR 614.12)', () => {
    const grower = being('Grower', 'Plant', '1/1', '~ enters with two +1/+1 counters on it.');
    const mirror = spell('Mirror', "For each creature you control, create a token that's a copy of that creature.");
    const t = playTable({ libraries: [lands(), lands()], hands: [[mirror], []], battlefield: [[grower, taker], []] });
    t.cast(0, 'Test Mirror');
    const tokens = t.sc.state.zones.battlefield.map((x) => t.sc.state.objects[x]!).filter((o) => o.kind === 'token');
    expect(tokens.map((o) => o.counters['+1/+1'] ?? 0)).toStrictEqual([2, 0]);
  });
});

describe('the loyalty a planeswalker enters with is counters put on it (CR 306.5b, 122.6a, 614.1a)', () => {
  const doubler = thing('Doubler', 'Enchantment', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.');
  const halver = thing('Halver', 'Enchantment', 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down.');
  const walker = written('Test Walker', 'Planeswalker — Test', '{0}', '', { loyalty: '3' });
  const siege = written('Test Siege', 'Battle', '{0}', '', { loyalty: '3' });
  const first = (re: RegExp): Chooser => (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: Math.max(0, p.body.options.findIndex((o) => re.test(o))) } : undefined);
  const enters = (card: CardSpec, kind: string, mine: CardSpec[], theirs: CardSpec[], choose?: Chooser): number => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[card], []], battlefield: [mine, theirs] });
    t.cast(0, card.card.name, choose);
    return countersOf(t, card.card.name, kind);
  };
  it('doubled or halved like any others (G60)', () => {
    expect([enters(walker, 'loyalty', [], []), enters(walker, 'loyalty', [doubler], []), enters(walker, 'loyalty', [], [doubler]), enters(walker, 'loyalty', [], [halver])]).toStrictEqual([3, 6, 3, 1]);
    expect(enters(siege, 'defense', [doubler], [])).toBe(6);
  });
  it('in the order its controller says', () => {
    expect([enters(walker, 'loyalty', [doubler], [halver], first(/Doubler/)), enters(walker, 'loyalty', [doubler], [halver], first(/Halver/))]).toStrictEqual([3, 2]);
  });
  it('also for a token and for what enters as a copy', () => {
    const image = readCard('Test Image', 'Sorcery', '{0}', "Create a token that's a copy of target creature or planeswalker you control, except it isn't legendary.");
    const copier = being('Copier', 'Shapeshifter', '0/0', 'You may have ~ enter as a copy of any creature or planeswalker on the battlefield.', '{0}');
    const t = playTable({ libraries: [lands(), lands()], hands: [[image, copier], []], battlefield: [[doubler, placed(walker, { counters: { loyalty: 3 } })], []] });
    const id = t.sc.id('Test Walker');
    t.cast(0, 'Test Image', aimAt(['Test Walker']));
    t.cast(0, 'Test Copier', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [id] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    const loyal = t.sc.state.zones.battlefield.map((x) => t.sc.state.objects[x]!.counters.loyalty).filter((n) => n !== undefined);
    expect(loyal).toStrictEqual([3, 6, 6]);
  });
});

describe('additional costs paid once and costs paid any number of times (CR 601.2b, 702.27a, 702.33c)', () => {
  const answers = (buy: boolean, times: number): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: buy } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: times } : undefined);
  it('buyback and multikicker are told apart (G6)', () => {
    const echo = readCard('Test Song', 'Sorcery', '{1}', 'Buyback {3}\nMultikicker {2}\nYou gain 1 life. If this spell was kicked, draw a card.');
    const play = (buy: boolean, times: number): unknown[] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[echo], []] });
      const had = t.sc.state.players[0]!.pool.length;
      t.cast(0, 'Test Song', answers(buy, times));
      return [had - t.sc.state.players[0]!.pool.length, t.sc.find('Test Song').zone, t.names(t.hand(0)).filter((n) => n === 'Plains').length];
    };
    expect([play(false, 0), play(true, 0), play(false, 1), play(true, 1)]).toStrictEqual([[1, 'graveyard', 0], [4, 'hand', 0], [3, 'graveyard', 1], [6, 'hand', 1]]);
  });
  it('sacrificing to pay less leaves the spell its other cost of that kind (G7)', () => {
    const horde = readCard('Test Horde', 'Creature — Rat', '{4}', 'Squad {2}\nAs an additional cost to cast this spell, you may sacrifice any number of nonland permanents. This spell costs {1} less to cast for each permanent sacrificed this way.', '1/1');
    const t = playTable({ libraries: [lands(), lands()], hands: [[horde], []], battlefield: [[ox('Ox'), ox('Cow')], []] });
    const had = t.sc.state.players[0]!.pool.length;
    const asked: string[] = [];
    t.cast(0, 'Test Horde', (p) => {
      if (p.body.k !== 'chooseNumber') return undefined;
      asked.push(p.body.text);
      return { k: 'chooseNumber', n: /^Squad/.test(p.body.text) ? 1 : 2 };
    });
    expect(asked.length).toBe(2);
    // Four, and two for the squad, less two for the creatures given up; one token for the one time.
    expect([had - t.sc.state.players[0]!.pool.length, t.sc.state.zones.battlefield.length]).toStrictEqual([4, 2]);
  });
});

describe('Rooms that are copied, or copies (CR 709.5, 707.2, 707.9b)', () => {
  const hall = readRoom('Attic // Cellar', '{1} // {2}', 'You have no maximum hand size.', 'When you unlock this door, you gain 3 life.');
  const door = (t: PlayTable, id: string): void => {
    t.d.act(0, { t: 'activate', obj: id, ability: chars(t.sc.state, t.sc.lib, id).abilities.findIndex((a) => a.ir.kind === 'activated') });
    t.settle();
  };
  it('a copy that keeps its own name keeps it as doors are unlocked (G8)', () => {
    const veil = readCard('Test Veil', 'Enchantment', '{0}', 'You may have ~ enter as a copy of any enchantment on the battlefield, except its name is ~.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[hall, veil], []] });
    t.cast(0, 'Attic // Cellar');
    const room = t.sc.state.zones.battlefield[0]!;
    t.cast(0, 'Test Veil', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [room] } : undefined));
    const copy = t.sc.state.zones.battlefield[1]!;
    const name = (): string => chars(t.sc.state, t.sc.lib, copy).name;
    expect(name()).toBe('Test Veil');
    door(t, copy);
    expect([name(), t.sc.state.objects[copy]!.unlocked]).toStrictEqual(['Test Veil', [0]]);
  });
  it('the copy of a Room spell becomes a Room with the door that was cast unlocked (G9)', () => {
    const twin = spell('Twin', 'Copy target spell you control.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[hall, twin], []] });
    const id = t.put(0, 'Attic // Cellar');
    t.cast(0, 'Test Twin', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    const token = t.sc.state.zones.battlefield.find((x) => t.sc.state.objects[x]!.kind === 'token')!;
    const see2 = (): string => chars(t.sc.state, t.sc.lib, token).name;
    expect([see2(), t.life(0)]).toStrictEqual(['Attic', 40]);
    door(t, token);
    expect([see2(), t.life(0)]).toStrictEqual(['Attic // Cellar', 43]);
  });
  it('the door that was cast is unlocked as the Room enters, so what it asks then is asked (G22, CR 709.5e, 614.12)', () => {
    const tinted = readRoom('Studio // Cellar', '{1} // {2}', 'As ~ enters, choose a color.\nCreatures you control of the chosen color get +1/+1.', 'You have no maximum hand size.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[tinted], []] });
    t.cast(0, 'Studio // Cellar');
    expect(t.asked.some((p) => /color/.test(JSON.stringify(p.body)))).toBe(true);
  });
});

describe('two replacement effects on where a spell goes as it resolves (CR 616.1, 702.27a, 702.88a)', () => {
  it('its controller says whether rebound or buyback applies (G23)', () => {
    const chant = readCard('Test Chant', 'Sorcery', '{1}', 'Buyback {2}\nYou gain 1 life.\nRebound');
    const zone = (buy: boolean, want: RegExp): string => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[chant], []] });
      t.cast(0, 'Test Chant', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: buy } : p.body.k === 'replacement' ? { k: 'replacement', choice: p.body.options.findIndex((o) => want.test(o)) } : undefined));
      return t.sc.find('Test Chant').zone;
    };
    expect([zone(true, /buyback/i), zone(true, /rebound/i), zone(false, /x/)]).toStrictEqual(['hand', 'exile', 'exile']);
  });
});

describe('targets that share a type, when one has left (CR 608.2b, 608.2h)', () => {
  it('the other is judged by what the one that left was (G24)', () => {
    const pass2 = spell('Tunnel', "Two target creatures you control that share a creature type gain flying until end of turn.");
    const t = playTable({ libraries: [lands(), lands()], hands: [[pass2, spell('Doom', 'Destroy target creature.')], []], battlefield: [[being('Elf', 'Elf Scout', '1/1'), being('Monk', 'Elf Monk', '1/1'), ox('Ox')], []] });
    t.put(0, 'Test Tunnel', aimAt(['Test Elf', 'Test Monk']));
    t.cast(0, 'Test Doom', aimAt(['Test Monk']));
    expect([see(t, 'Test Elf').keywords.includes('flying'), t.sc.find('Test Tunnel').zone]).toStrictEqual([true, 'graveyard']);
  });
});

describe('damage an Aura sends on to the creature (CR 614.9, 616.1)', () => {
  it('is not sent on when its player has it prevented first (G18)', () => {
    const pact = thing('Pact', 'Enchantment — Aura', 'Enchant creature you control\nAll damage that would be dealt to you is dealt to enchanted creature instead.');
    const fog = thing('Calm', 'Enchantment', 'Prevent all damage that would be dealt to you.');
    const after = (more: CardSpec[]): unknown[] => {
      const t = playTable({ turn: { active: 1, priority: 1 }, libraries: [lands(), lands()], battlefield: [[ox('Host', 1, 4), placed(pact, { attachedTo: 'Test Host' }), ...more], [ox('Foe', 3, 3)]] });
      fight(t, [['Test Foe', 0]]);
      return [t.life(0) - 40, t.sc.find('Test Host').damage];
    };
    expect(after([])).toStrictEqual([0, 3]);
    expect(after([fog])).toStrictEqual([0, 0]);
  });
});

describe('starting over with a commander (CR 903.9b)', () => {
  const again = thing('Again', 'Artifact', 'If you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your library, then draw seven cards and your life total becomes 20.');
  const zap = spell('Zap', 'Target player loses 5 life.');
  const chief = asCommander(being('Chief', 'Ogre', '3/3'));
  const over = (auto: boolean, move: boolean): unknown[] => {
    const t = playTable({ libraries: [lands(), lands(12)], hands: [[zap], []], battlefield: [[], [again, chief, ox('Ox')]] });
    t.sc.state.players[1]!.life = 3;
    t.sc.state.players[1]!.stops.autoCommanderToCommand = auto;
    t.cast(0, 'Test Zap', both(aimAt([1]), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined)));
    const at = t.sc.find('Test Chief').zone;
    return [t.asked.some((p) => p.body.k === 'commanderToCommand'), at === 'command' ? at : 'deck', t.life(1), t.hand(1).length, t.sc.state.zones.library[1]!.length, t.sc.state.players[1]!.status];
  };
  it('its owner chooses whether it goes to the command zone, before the shuffle and the draw (G15)', () => {
    expect(over(true, true)).toStrictEqual([false, 'command', 20, 7, 7, 'playing']);
    expect(over(false, true)).toStrictEqual([true, 'command', 20, 7, 7, 'playing']);
    expect(over(false, false)).toStrictEqual([true, 'deck', 20, 7, 8, 'playing']);
  });
});
