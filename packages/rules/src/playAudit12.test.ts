// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the twelfth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { eventsFor, viewFor } from './view.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { artifact, basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{0}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{0}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const doom = spell('Test Doom', 'Destroy target permanent.');
const hand = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.hand[seat] ?? []);
const yard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const choices = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : []));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
/** Answers what is asked while something is announced, and stops once it is on the stack. */
const announce = (t: PlayTable, choose: Chooser): void => {
  for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
};

describe('the next top card of a library is not seen until the spell or ability is on the stack (CR 401.5)', () => {
  const orb = thing('Test Orb', 'Artifact — Equipment', 'You may look at the top card of your library any time.\nAs long as this Equipment is attached to a creature, you may cast creature spells from the top of your library.\nEquip {2}');
  const table = (own: ReturnType<typeof placed>[] | CardSpec[]): PlayTable => playTable({ pools: ['C', ''], battlefield: [[...own], []], libraries: [[ox('First Card'), ox('Second Card'), ox('Third Card')], [basic('Plains')]] });
  /** The seats (null: a spectator) whose view, or whose events, name the card. */
  const seen = (t: PlayTable, name: string): (number | null)[] => [0, 1, null].filter((seat) => JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events)]).includes(name));
  it('by the player who may look at it any time', () => {
    const t = table([placed(orb, { attachedTo: 'Test Ox' }), ox()] as CardSpec[]);
    expect([seen(t, 'First Card'), seen(t, 'Second Card')]).toStrictEqual([[0], []]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('First Card'), face: 'front' });
    expect([t.sc.state.pending?.prompts[0]?.body.k, seen(t, 'Second Card')]).toStrictEqual(['pay', []]);
    // Taken back, nothing was learned; cast, the next one is there to look at.
    t.d.act(0, { t: 'cancel' });
    expect(seen(t, 'Second Card')).toStrictEqual([]);
    t.put(0, 'First Card');
    expect([seen(t, 'Second Card'), seen(t, 'Third Card')]).toStrictEqual([[0], []]);
  });
  it('by anybody, when the top card is played with revealed', () => {
    const t = table([thing('Test Window', 'Enchantment', 'Play with the top card of your library revealed.\nYou may play lands and cast spells from the top of your library.')]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('First Card'), face: 'front' });
    expect([t.sc.state.pending?.prompts[0]?.body.k, seen(t, 'Second Card')]).toStrictEqual(['pay', []]);
    t.d.act(0, { t: 'cancel' });
    t.put(0, 'First Card');
    expect(seen(t, 'Second Card')).toStrictEqual([0, 1, null]);
  });
  it('a spell cast from the hand changes nothing: the same card stays in sight', () => {
    const t = playTable({ pools: ['C', ''], hands: [[ox('Held Card')], []], battlefield: [[orb], []], libraries: [[ox('First Card'), ox('Second Card')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Held Card'), face: 'front' });
    expect([t.sc.state.pending?.prompts[0]?.body.k, seen(t, 'First Card')]).toStrictEqual(['pay', [0]]);
  });
});

describe('"an ability of an artifact" is one of a permanent, not of an artifact card in a hand or a graveyard (CR 109.2, 108.4)', () => {
  const slide = being('Test Slide', 'Rebel', '3/4', 'Whenever an opponent activates an ability of an artifact they control, Test Slide deals 1 damage to that player.');
  const hurt = (o: { hands?: CardSpec[]; graveyards?: CardSpec[]; battlefield?: CardSpec[] }, name: string, ability: number): number => {
    const t = playTable({ libraries: lands(2), turn: { active: 1, priority: 1, number: 4 }, hands: [[], o.hands ?? []], graveyards: [[], o.graveyards ?? []], battlefield: [[slide], o.battlefield ?? []] });
    t.activate(1, name, ability);
    return 40 - t.life(1);
  };
  it('cycling and unearth do not trigger it', () => {
    expect(hurt({ hands: [thing('Test Relic', 'Artifact', 'Cycling {0}', '{3}')] }, 'Test Relic', 1)).toBe(0);
    expect(hurt({ graveyards: [readCard('Test Golem', 'Artifact Creature — Golem', '{3}', 'Unearth {0}', '2/2')] }, 'Test Golem', 1)).toBe(0);
  });
  it('an artifact on the battlefield does, also one sacrificed to pay for it', () => {
    expect(hurt({ battlefield: [thing('Test Bell', 'Artifact', '{T}: Scry 1.')] }, 'Test Bell', 0)).toBe(1);
    expect(hurt({ battlefield: [thing('Test Gem', 'Artifact', '{T}, Sacrifice Test Gem: Scry 1.')] }, 'Test Gem', 0)).toBe(1);
  });
  it('"an ability" of nothing said counts them all', () => {
    const t = playTable({ libraries: lands(2), hands: [[thing('Test Relic', 'Artifact', 'Cycling {0}', '{3}')], []], battlefield: [[being('Test Clerk', 'Human', '1/1', 'Whenever you activate an ability, you gain 1 life.')], []] });
    t.activate(0, 'Test Relic', 1);
    expect(t.life(0)).toBe(41);
  });
});

describe('"shuffle any number of target cards from your graveyard into your library" with none chosen (CR 701.24d)', () => {
  const clock = thing('Test Clock', 'Artifact', '{0}, Exile this artifact: Shuffle any number of target cards from your graveyard into your library.');
  const use = (...aim: string[]): PlayTable => {
    const t = playTable({ libraries: [Array.from({ length: 12 }, (_x, i) => ox('Card ' + (i + 1))), []], battlefield: [[clock], []], graveyards: [[ox('Test Elk'), ox('Test Ram')], []] });
    t.activate(0, 'Test Clock', 0, aimAt(aim));
    return t;
  };
  const shuffles = (t: PlayTable): number => t.sc.state.events.filter((e) => e.e.k === 'shuffle').length;
  it('the library is shuffled all the same, once', () => {
    const t = use();
    expect([shuffles(t), yard(t)]).toStrictEqual([1, ['Test Elk', 'Test Ram']]);
    expect(t.names([...(t.sc.state.zones.library[0] ?? [])].reverse())).not.toStrictEqual(Array.from({ length: 12 }, (_x, i) => 'Card ' + (i + 1)));
  });
  it('with some chosen, those go with it', () => {
    const t = use('Test Elk');
    expect([shuffles(t), yard(t), t.sc.find('Test Elk').zone]).toStrictEqual([1, ['Test Ram'], 'library']);
  });
});

describe('"you may have the chosen creatures fight each other" (CR 701.14b, 608.2d)', () => {
  const pring = being('Test Pring', 'Citizen', '2/2', 'When Test Pring enters, choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other. Whenever a creature that fought this way dies this turn, you draw a card.');
  const enter = (answer: boolean, killed?: string): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[pring], [doom]], battlefield: [[ox('Test Ram', 1, 5)], [ox('Test Elk', 1, 5)]] });
    t.put(0, 'Test Pring');
    t.d.pass(0);
    t.d.pass(1);
    announce(t, aimAt(['Test Ram'], ['Test Elk']));
    if (killed !== undefined) {
      t.d.pass(0);
      t.put(1, 'Test Doom', aimAt([killed]));
    }
    t.settle(say(answer));
    return t;
  };
  it('the question names both', () => {
    const t = enter(true);
    expect(questions(t)[0]).toMatch(/fight each other.*\(Test Ram, Test Elk\)$/);
    expect([t.sc.find('Test Ram').damage, t.sc.find('Test Elk').damage]).toStrictEqual([1, 1]);
    t.d.pass(0);
    t.cast(1, 'Test Doom', aimAt(['Test Elk']));
    expect(hand(t)).toHaveLength(1);
  });
  it('declined, nothing is dealt and nothing is drawn later', () => {
    const t = enter(false);
    expect(t.sc.find('Test Elk').damage).toBe(0);
    t.d.pass(0);
    t.cast(1, 'Test Doom', aimAt(['Test Elk']));
    expect(hand(t)).toStrictEqual([]);
  });
  it('with one of them gone neither could fight, and nobody is asked', () => {
    for (const gone of ['Test Ram', 'Test Elk']) expect(questions(enter(true, gone))).toStrictEqual([]);
  });
  it('so also of "you may have it fight target creature"', () => {
    const brawler = being('Test Brawler', 'Giant', '3/3', "When Test Brawler enters, you may have it fight target creature you don't control.");
    const asked = (kill: boolean): [number, number] => {
      const t = playTable({ libraries: lands(2), hands: [[brawler], [doom]], battlefield: [[], [ox('Test Elk', 1, 5)]] });
      t.put(0, 'Test Brawler');
      t.d.pass(0);
      t.d.pass(1);
      if (kill) { t.d.pass(0); t.put(1, 'Test Doom', aimAt(['Test Brawler'])); }
      t.settle(say(true));
      return [questions(t).length, t.sc.find('Test Elk').damage];
    };
    expect([asked(false), asked(true)]).toStrictEqual([[1, 3], [0, 0]]);
  });
});

describe('a mode with an additional cost says what it costs (CR 700.2h, 601.2b)', () => {
  const breaker = spell('Test Breaker', 'Tiered\n• Slash — {0} — Destroy target tapped creature.\n• Beam — {1} — Destroy any number of target tapped creatures with different controllers.\n• Storm — {3}{W} — Destroy all tapped creatures.');
  it('the mana of it, and nothing for {0}', () => {
    const t = playTable({ libraries: lands(2), hands: [[breaker], []], battlefield: [[], [placed(ox('Test Elk'), { tapped: true }), placed(ox('Test Ram'), { tapped: true })]] });
    t.cast(0, 'Test Breaker', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [2] } : undefined));
    expect(t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.texts] : []))).toStrictEqual([[
      'Destroy target tapped creature.',
      'Destroy any number of target tapped creatures with different controllers. (additional cost: {1})',
      'Destroy all tapped creatures. (additional cost: {3}{W})',
    ]]);
    expect(yard(t, 1)).toStrictEqual(['Test Elk', 'Test Ram']);
  });
});

describe('a refused choice of modes says how many in plain words (CR 700.2)', () => {
  it('"one mode", "2 modes", "1 to 2 modes"', () => {
    const said = (words: string, modes: number[]): string => {
      const t = playTable({ libraries: lands(2), hands: [[spell('Test Charm', 'Choose ' + words + ' —\n• You gain 1 life.\n• Draw a card.\n• Scry 1.')], []] });
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Charm'), face: 'front' });
      return t.d.refuse(0, { t: 'answer', prompt: t.sc.state.pending?.prompts[0]?.id ?? '', answer: { k: 'modes', modes } });
    };
    expect([said('one', [0, 1]), said('two', [0]), said('one or both', [])]).toStrictEqual(['Choose one mode.', 'Choose 2 modes.', 'Choose 1 to 2 modes.']);
    expect(said('one or more', [])).toBe('Choose 1 to 3 modes.');
  });
});

describe('an equip ability for some creatures only says which (CR 702.6e)', () => {
  const reqs = (words: string, wearer: CardSpec): string[] => {
    const arm = thing('Test Arm', 'Artifact — Equipment', 'Equipped creature gets +1/+0.\n' + words + ' {0}');
    const t = playTable({ libraries: lands(2), battlefield: [[arm, wearer, wearer, ox()], []] });
    t.activate(0, 'Test Arm', 2);
    return t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs.map((r) => r.text) : []));
  };
  it('"target legendary creature you control"', () => {
    expect(reqs('Equip legendary creature', readCard('Test Queen', 'Legendary Creature — Human', '{1}', '', '1/1')).slice(0, 1)).toStrictEqual(['target legendary creature you control']);
  });
  it('a kind of creature, and any creature', () => {
    expect(reqs('Equip Knight', being('Test Rider', 'Knight', '2/2'))).toStrictEqual(['target Knight creature you control']);
    expect(reqs('Equip', ox('Test Elk'))).toStrictEqual(['target creature you control']);
  });
});

describe('a cost of {0} is asked for as such (CR 118.5)', () => {
  it('echo {0}: declined, it is sacrificed; paid, it stays', () => {
    const echo = being('Test Echo', 'Spirit', '2/2', 'Echo {0}');
    const later = (yes: boolean): PlayTable => {
      const t = playTable({ libraries: lands(2), hands: [[echo], []] });
      t.cast(0, 'Test Echo');
      advance(t, (s) => s.turn.active === 0 && s.turn.number > 3 && s.turn.step === 'draw', say(yes));
      return t;
    };
    const no = later(false);
    expect([questions(no), yard(no)]).toStrictEqual([['Pay {0}? If you do not: sacrifice Test Echo.'], ['Test Echo']]);
    expect(later(true).sc.find('Test Echo').zone).toBe('battlefield');
  });
});

describe('counters that can come off in one way only are not asked about (CR 118.3)', () => {
  const having = (name: string, n: number): ReturnType<typeof placed> => placed(ox(name), { counters: { '+1/+1': n } });
  const divides = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'divide').length;
  it('next to another choice of the same cost', () => {
    const box = thing('Test Box', 'Artifact', 'Sacrifice an artifact, Remove two +1/+1 counters from among creatures you control: Draw a card.');
    const use = (...own: ReturnType<typeof placed>[]): PlayTable => {
      const t = playTable({ libraries: lands(2), battlefield: [[box, artifact('Test Rock', '{1}'), ...own], []] });
      t.activate(0, 'Test Box', 0, pick('Test Rock'));
      return t;
    };
    const one = use(having('Test Elk', 5));
    expect([divides(one), countersOf(one, 'Test Elk'), yard(one), hand(one).length]).toStrictEqual([0, 3, ['Test Rock'], 1]);
    const two = use(having('Test Elk', 5), having('Test Ram', 1));
    expect([divides(two), countersOf(two, 'Test Elk') + countersOf(two, 'Test Ram'), yard(two)]).toStrictEqual([1, 4, ['Test Rock']]);
  });
  it('when an effect lets a player pay with them', () => {
    const patron = being('Test Patron', 'Human', '1/1', 'When Test Patron enters, you may remove two +1/+1 counters from among creatures you control. If you do, draw a card.');
    const use = (...own: ReturnType<typeof placed>[]): PlayTable => {
      const t = playTable({ libraries: lands(2), hands: [[patron], []], battlefield: [own, []] });
      t.cast(0, 'Test Patron', say(true));
      return t;
    };
    const one = use(having('Test Elk', 5));
    expect([divides(one), countersOf(one, 'Test Elk'), hand(one).length]).toStrictEqual([0, 3, 1]);
    const two = use(having('Test Elk', 5), having('Test Ram', 1));
    expect([divides(two), countersOf(two, 'Test Elk') + countersOf(two, 'Test Ram'), hand(two).length]).toStrictEqual([1, 4, 1]);
  });
});

describe('what a cost takes is asked only when there is a choice (CR 118.3, 601.2b)', () => {
  const paid = (cost: string, o: { hands?: CardSpec[]; graveyards?: CardSpec[]; x?: number }, choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[thing('Test Rite', 'Sorcery', 'As an additional cost to cast this spell, ' + cost + '.\nYou gain 1 life.'), ...(o.hands ?? [])], []], graveyards: [o.graveyards ?? [], []] });
    t.cast(0, 'Test Rite', both((p) => (p.body.k === 'x' ? { k: 'x', x: o.x ?? 0 } : undefined), choose));
    expect(lives(t)).toStrictEqual([41, 40]);
    return t;
  };
  it('"exile X cards" with X = 0 exiles none and asks nothing more', () => {
    const t = paid('exile X cards from your graveyard', { graveyards: [ox('Test Elk'), ox('Test Ram')], x: 0 });
    expect([choices(t), exiled(t)]).toStrictEqual([[], []]);
    const one = paid('exile X cards from your graveyard', { graveyards: [ox('Test Elk'), ox('Test Ram')], x: 1 }, pick('Test Ram'));
    expect([choices(one).length, exiled(one)]).toStrictEqual([1, ['Test Ram']]);
  });
  it('as many cards in the graveyard as it takes: those', () => {
    const t = paid('exile two cards from your graveyard', { graveyards: [ox('Test Elk'), ox('Test Ram')] });
    expect([choices(t), exiled(t)]).toStrictEqual([[], ['Test Elk', 'Test Ram']]);
    const more = paid('exile two cards from your graveyard', { graveyards: [ox('Test Elk'), ox('Test Ram'), ox('Test Cow')] }, pick('Test Cow', 'Test Elk'));
    expect([choices(more).length, yard(more)]).toStrictEqual([1, ['Test Ram', 'Test Rite']]);
  });
  it('what one part takes leaves less for the next, down to no choice', () => {
    const altar = thing('Test Altar', 'Enchantment', 'Sacrifice an artifact, Sacrifice a creature: You gain 1 life.');
    const use = (...own: CardSpec[]): [number, string[]] => {
      const t = playTable({ libraries: lands(2), battlefield: [[altar, ...own], []] });
      t.activate(0, 'Test Altar', 0);
      expect(lives(t)).toStrictEqual([41, 40]);
      return [choices(t).length, yard(t)];
    };
    const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{1}', '', '1/1');
    expect(use(golem, ox('Test Elk'))).toStrictEqual([0, ['Test Golem', 'Test Elk']]);
    expect(use(golem, ox('Test Elk'), ox('Test Ram'))[0]).toBe(1);
  });
  it('the only card in hand', () => {
    const t = paid('discard a card', { hands: [ox('Test Elk')] });
    expect([choices(t), yard(t)]).toStrictEqual([[], ['Test Elk', 'Test Rite']]);
    expect(choices(paid('discard a card', { hands: [ox('Test Elk'), ox('Test Ram')] }))).toHaveLength(1);
  });
  it('the only card in hand that fits is still asked for: the others may not know that it is (CR 400.2)', () => {
    for (const cost of ['discard a creature card', 'exile a creature card from your hand']) {
      const t = paid(cost, { hands: [ox('Test Elk'), basic('Forest')] });
      expect([choices(t).length, t.asked.find((p) => p.body.k === 'chooseObjects')?.private, hand(t)]).toStrictEqual([1, true, ['Forest']]);
    }
  });
});
