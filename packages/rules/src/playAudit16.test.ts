// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the sixteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { describe as logLine } from './log.js';
import { eventsFor, viewFor } from './view.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{0}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{0}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const doom = spell('Test Doom', 'Destroy target permanent.');
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const hand = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.hand[seat] ?? []);
const yard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const choices = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : []));
/** Answers what is asked while something is announced, and stops once it is on the stack. */
const announce = (t: PlayTable, choose: Chooser): void => {
  for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
};
/** Another seat casts this with what is there on the stack. */
const respond = (t: PlayTable, seat: number, name: string, choose: Chooser): void => {
  while (t.sc.state.turn.priority !== seat) t.d.pass(t.sc.state.turn.priority as number);
  t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  announce(t, choose);
};

describe('"each player may X": they decide, choose, and then all of it is done at once (CR 101.4)', () => {
  const bat = (name: string): CardSpec => being(name, 'Bat', '1/1', 'Whenever another creature dies, you gain 1 life.');
  const plan = spell('Test Plan', "Each opponent may sacrifice a creature. Each opponent who doesn't loses 2 life.");
  const table = (): PlayTable => playTable({ players: 3, libraries: lands(3), hands: [[plan], [], []], battlefield: [[], [bat('Bat A'), ox('Ox A')], [bat('Bat B'), ox('Ox B')]] });
  const bats: Chooser = (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0]?.startsWith('Bat')) } : undefined);
  it('creatures sacrificed by several players leave together and see each other go (CR 603.10a, 701.21a)', () => {
    const t = table();
    t.cast(0, 'Test Plan', both(say(true), bats));
    expect([board(t), lives(t)]).toStrictEqual([['Ox A', 'Ox B'], [40, 41, 41]]);
    const one = table();
    one.cast(0, 'Test Plan', both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 2 } : undefined), bats));
    expect([board(one), lives(one)]).toStrictEqual([['Bat A', 'Ox A', 'Ox B'], [40, 39, 40]]);
  });
  it('says what would be sacrificed', () => {
    const t = table();
    t.cast(0, 'Test Plan');
    expect(questions(t)).toStrictEqual(Array.from({ length: 2 }, () => 'You may: sacrifice a creature. If you do not: lose 2 life.'));
  });
  it('a card discarded before something else is done stays unseen until all have chosen theirs (CR 101.4a)', () => {
    const swap = spell('Test Swap', 'Each player may discard a card and draw a card.');
    const t = playTable({ players: 3, libraries: [[ox('L0')], [ox('L1')], [ox('L2')]], hands: [[swap, ox('H0'), basic('Island')], [ox('H1'), basic('Swamp')], [ox('H2'), basic('Forest')]] });
    const seen: string[][] = [];
    t.cast(0, 'Test Swap', both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat !== 1 } : undefined), (p) => { if (p.body.k === 'chooseObjects') seen.push([...yard(t, 0), ...yard(t, 1), ...yard(t, 2)]); return undefined; }));
    expect(seen).toStrictEqual([[], []]);
    expect([hand(t, 0), hand(t, 1), hand(t, 2)]).toStrictEqual([['Island', 'L0'], ['H1', 'Swamp'], ['Forest', 'L2']]);
  });
});

describe('an Aura put onto the battlefield without being cast: its controller says what it enchants (CR 303.4f, 303.4g)', () => {
  const holy = thing('Test Halo', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature gets +2/+2.', '{1}');
  const power = (t: PlayTable, name: string): number | null | undefined => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
  const ways: [string, string][] = [
    ['taken from the top cards', 'Look at the top three cards of your library. You may put any number of permanent cards from among them onto the battlefield. Put the rest into your hand.'],
    ['searched for', 'Search your library for an enchantment card, put it onto the battlefield, then shuffle.'],
    ['revealed until', 'Reveal cards from the top of your library until you reveal an enchantment card. Put that card onto the battlefield and the rest on the bottom of your library in a random order.'],
    ['picked from what was milled', 'You mill three cards. You may put an enchantment card from among them onto the battlefield.'],
  ];
  const run = (text: string, mine: CardSpec[], choose: Chooser): PlayTable => {
    const t = playTable({ libraries: [[holy, basic('Island'), basic('Plains')], lands(1)[0] as CardSpec[]], hands: [[spell('Test Boon', text)], []], battlefield: [mine, []] });
    t.cast(0, 'Test Boon', both(say(true), choose));
    return t;
  };
  const take: Chooser = (p, t) => (p.body.k !== 'chooseObjects' ? undefined : { k: 'chooseObjects', objs: p.body.from.filter((id) => ['Test Halo', 'Test Bee'].includes(t.names([id])[0] ?? '')).slice(0, p.body.max) });
  for (const [how, text] of ways) {
    it(how + ': with two creatures the player chooses, and it stays on the one chosen', () => {
      const t = run(text, [ox('Test Ant'), ox('Test Bee')], take);
      expect(choices(t)).toContain('Choose what Test Halo is attached to.');
      expect([board(t).includes('Test Halo'), power(t, 'Test Ant'), power(t, 'Test Bee')]).toStrictEqual([true, 2, 4]);
    });
    it(how + ': with nothing to enchant it does not enter', () => {
      const t = run(text, [], take);
      expect([board(t).includes('Test Halo'), choices(t).includes('Choose what Test Halo is attached to.')]).toStrictEqual([false, false]);
      // "Until you reveal": with the rest, on the bottom (issue 189, decision 7); a search shuffles.
      if (how === 'revealed until') expect(t.names([t.sc.state.zones.library[0]?.[0] ?? ''])).toStrictEqual(['Test Halo']);
      expect(t.sc.find('Test Halo').zone).toBe(how === 'taken from the top cards' ? 'hand' : how === 'picked from what was milled' ? 'graveyard' : 'library');
    });
  }
  it('never something put there with it', () => {
    const t = playTable({ libraries: [[holy, ox('Test Bee'), basic('Plains')], []], hands: [[spell('Test Boon', ways[0]?.[1] as string)], []], battlefield: [[ox('Test Ant')], []] });
    t.cast(0, 'Test Boon', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([power(t, 'Test Ant'), power(t, 'Test Bee')]).toStrictEqual([4, 2]);
  });
});

describe('"for as long as this creature remains on the battlefield" (CR 611.2b)', () => {
  const wyrm = being('Test Wyrm', 'Dragon', '4/3', "Flying\nWhen this creature enters, choose target Human or artifact an opponent controls. For as long as this creature remains on the battlefield, gain control of that permanent, it loses all abilities, and it can't attack or block.");
  const guard = being('Test Guard', 'Human', '2/2', 'Vigilance');
  const words = (t: PlayTable): readonly string[] => chars(t.sc.state, t.sc.lib, t.sc.id('Test Guard')).keywords;
  /** Whether Test Guard is offered as an attacker in its owner's next turn. */
  const attacks = (t: PlayTable): boolean => {
    let offered = false;
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main2', (p) => {
      if (p.body.k === 'attackers' && p.seat === 1) offered = t.names(p.body.options.map((o) => o.id)).includes('Test Guard');
      return undefined;
    });
    return offered;
  };
  const enter = (what: CardSpec, name: string): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[what], [doom]], battlefield: [[], [guard]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id(name), face: 'front' });
    announce(t, () => undefined);
    while (t.sc.state.zones.stack.length > 0 && t.sc.state.objects[t.sc.state.zones.stack[0] as string]?.stack?.kind === 'spell') t.d.pass(t.sc.state.turn.priority as number);
    announce(t, aimAt(['Test Guard']));
    return t;
  };
  it('ends whole when it leaves: the permanent goes back, has its abilities, and may attack again', () => {
    const t = enter(wyrm, 'Test Wyrm');
    t.settle();
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Guard')).controller, words(t)]).toStrictEqual([0, []]);
    while (t.sc.state.turn.priority !== 1) t.d.pass(t.sc.state.turn.priority as number);
    t.cast(1, 'Test Doom', aimAt(['Test Wyrm']));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Guard')).controller, words(t)]).toStrictEqual([1, ['vigilance']]);
    expect(attacks(t)).toBe(true);
  });
  const gone = (what: CardSpec, name = 'Test Hex'): PlayTable => {
    const t = enter(what, name);
    respond(t, 1, 'Test Doom', aimAt([name]));
    t.settle();
    return t;
  };
  it('does nothing at all when it is gone before the ability resolves', () => {
    const t = gone(wyrm, 'Test Wyrm');
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Guard')).controller, words(t), attacks(t)]).toStrictEqual([1, ['vigilance'], true]);
  });
  it('nor do a smaller power, an ability gained, a rule or a new base size', () => {
    for (const text of ['gets -1/-1', 'gains flying', "can't block", 'becomes a 0/1 Frog']) {
      const t = gone(being('Test Hex', 'Wizard', '1/1', 'When this creature enters, target creature ' + text + ' for as long as this creature remains on the battlefield.'));
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Guard'));
      expect([text, d.power, d.toughness, d.subtypes, d.keywords, t.sc.state.effects, t.sc.state.ruleEffects]).toStrictEqual([text, 2, 2, ['Human'], ['vigilance'], [], []]);
    }
  });
  it('what lasts until the end of the turn is there although its source is gone (CR 113.7a)', () => {
    const t = gone(being('Test Hex', 'Wizard', '1/1', "When this creature enters, target creature gets -1/-1 until end of turn."));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Guard')).power).toBe(1);
  });
});

describe('"return a creature card put into a graveyard this way to the battlefield" (CR 608.2c, 608.2h, 303.4)', () => {
  const rite = readCard('Test Rite', 'Sorcery', '{0}', 'Destroy all creatures, then return a creature card put into a graveyard this way to the battlefield under your control.');
  const wake = spell('Test Wake', 'Until end of turn, target land becomes a 3/3 Elemental creature that\'s still a land.');
  const wood = basic('Forest', 'Test Wood');
  const run = (extra: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[wake, rite], []], battlefield: [[wood, ...extra], []] });
    t.cast(0, 'Test Wake', aimAt(['Test Wood']));
    t.cast(0, 'Test Rite');
    return t;
  };
  it('is asked of the card in the graveyard: a land that was a creature is no creature card', () => {
    const t = run([ox('Test Ant'), ox('Test Bee')]);
    const p = t.asked.find((q) => q.body.k === 'chooseObjects');
    expect(p?.body.k === 'chooseObjects' ? t.names(p.body.from).length : 0).toBe(2);
    expect(yard(t)).toContain('Test Wood');
    expect(board(run([]))).toStrictEqual([]);
  });
  it('the question says what for', () => {
    expect(choices(run([ox('Test Ant'), ox('Test Bee')]))).toStrictEqual(['Choose one of these to put onto the battlefield under your control.']);
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Rite', 'Sorcery', '{0}', 'Destroy all creatures, then return a creature card put into a graveyard this way to your hand.')], []], battlefield: [[ox('Test Ant'), ox('Test Bee')], []] });
    t.cast(0, 'Test Rite');
    expect(choices(t)).toStrictEqual(["Choose one of these to put into its owner's hand."]);
  });
  it('a "creature" put there this way is one that was a creature', () => {
    const t = playTable({ libraries: lands(2), hands: [[wake, readCard('Test Toll', 'Sorcery', '{0}', 'Destroy all creatures. You gain 1 life for each creature destroyed this way.')], []], battlefield: [[wood, ox()], []] });
    t.cast(0, 'Test Wake', aimAt(['Test Wood']));
    t.cast(0, 'Test Toll');
    expect(lives(t)).toStrictEqual([42, 40]);
  });
});

describe('"Pay 1 life: Add {C}" may be used as often as the payment needs (CR 118.3, 119.4, 605.3a)', () => {
  const lord = (rest = ''): CardSpec => being('Test Lord', 'Demon', '6/6', 'Pay 1 life: Add {C}.' + rest);
  const dear = readCard('Test Dear', 'Sorcery', '{3}', 'You gain 10 life.');
  const table = (life: number, own: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[dear], []], battlefield: [own, []] });
    // Without the mana every table begins with.
    Object.assign(t.sc.state.players[0] as object, { life, pool: [] });
    return t;
  };
  const offered = (t: PlayTable): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id('Test Dear'));
  it('three times for {3}, and the question says so', () => {
    const t = table(40, [lord()]);
    expect(offered(t)).toBe(true);
    let takes: string[] | undefined;
    t.cast(0, 'Test Dear', (p) => { if (p.body.k === 'pay') takes = p.body.takes; return undefined; });
    expect([takes, lives(t)]).toStrictEqual([['Test Lord: pay 1 life', 'Test Lord: pay 1 life', 'Test Lord: pay 1 life'], [47, 40]]);
  });
  it('lands first, and never the last life', () => {
    const t = table(40, [lord(), basic('Forest'), basic('Forest')]);
    t.cast(0, 'Test Dear');
    expect(lives(t)).toStrictEqual([49, 40]);
    expect([offered(table(4, [lord()])), offered(table(3, [lord()]))]).toStrictEqual([true, false]);
  });
  it('only once where the ability says so', () => {
    expect(offered(table(40, [lord(' Activate only once each turn.')]))).toBe(false);
  });
});

describe('a "you may" says the number it is about once that is known (CR 608.2d, 608.2h)', () => {
  it('a card with mana value no greater than the damage dealt', () => {
    const brood = being('Test Brood', 'Dragon', '3/5', 'Flying\nWhenever one or more Dragons you control deal combat damage to a player, you may put a permanent card with mana value less than or equal to that damage from your hand onto the battlefield.');
    const t = playTable({ libraries: lands(2), hands: [[creature('Test Five', '{5}', 5, 5)], []], battlefield: [[brood, being('Test Whelp', 'Dragon', '2/2', 'Flying')], []] });
    fight(t, [['Test Brood', 1], ['Test Whelp', 1]], [], say(true));
    expect(questions(t)).toStrictEqual(['You may: put a permanent card with mana value less than or equal to 5 from your hand onto the battlefield']);
    expect(board(t)).toContain('Test Five');
  });
  it('as many cards as there were votes', () => {
    const vote = readCard('Test Vote', 'Sorcery', '{0}', "Council's dilemma — Starting with you, each player votes for wild or free. Reveal cards from the top of your library until you reveal a creature card for each wild vote. Put those creature cards onto the battlefield, then shuffle the rest into your library. You may put a permanent card from your hand onto the battlefield for each free vote.");
    const t = playTable({ players: 3, libraries: lands(3), hands: [[vote, ox('Test Ant'), ox('Test Bee')], [], []] });
    t.cast(0, 'Test Vote', both((p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'free' } : undefined), say(true)));
    expect(questions(t)).toStrictEqual(['You may: put up to 3 permanent cards from your hand onto the battlefield']);
  });
});

describe('taking some of the top cards: the question says what becomes of the others (CR 608.2d)', () => {
  const asked = (text: string, library: CardSpec[] = [ox('L1'), basic('Island', 'L2'), ox('L3')]): string[] => {
    const t = playTable({ libraries: [library, []], hands: [[readCard('Test Peek', 'Sorcery', '{0}', text)], []] });
    t.cast(0, 'Test Peek');
    return choices(t);
  };
  it('they go to the hand, the graveyard or the bottom of the library', () => {
    expect(asked('Look at the top three cards of your library. You may put any number of permanent cards from among them onto the battlefield. Put the rest into your hand.')).toStrictEqual(['Choose up to 3 to put onto the battlefield. The rest go into your hand.']);
    expect(asked('Reveal the top three cards of your library. You may put a land card from among them onto the battlefield tapped. Put the rest into your graveyard.')).toStrictEqual(['Choose up to 1 to put onto the battlefield tapped. The rest go into your graveyard.']);
    expect(asked('Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.')).toStrictEqual(['Choose 1 to put into your hand. The rest go on the bottom of your library in a random order.']);
  });
  it('nothing is said of others when there are none', () => {
    expect(asked('Look at the top three cards of your library. Put one of them into your hand and the rest into your graveyard.', [ox('L1')])).toStrictEqual(['Choose 1 to put into your hand.']);
  });
});

describe('what nobody else may know stays unsaid at every step (CR 400.2, 401.5, 701.20e, 101.4a)', () => {
  /** Every hidden card (named "Hid ...") each seat, or the spectator (null), is told of, and at which step, from the start of play on. */
  const watched = (t: PlayTable): Map<string, string[]> => {
    const told = new Map<string, string[]>();
    const names = t.sc.state.players.map((_, i) => 'P' + i);
    const act = t.d.act;
    const scan = (r: ReturnType<typeof act>, step: string): void => {
      for (const seat of [0, 1, 2, null]) {
        const text = JSON.stringify([viewFor(r.state, t.sc.lib, seat), eventsFor(r.state, t.sc.lib, seat, r.events)]) + (seat === null ? r.events.map((e) => logLine(r.state, t.sc.lib, e, names) ?? '').join() : '');
        for (const m of text.matchAll(/Hid \w+/g)) {
          const at = String(seat);
          const list = told.get(m[0]) ?? [];
          if (!list.some((x) => x.startsWith(at + ' '))) told.set(m[0], [...list, at + ' ' + step]);
        }
      }
    };
    t.d.act = (seat, a) => { const r = act(seat, a); scan(r, a.t === 'answer' ? a.answer.k : a.t); return r; };
    return told;
  };
  const who = (told: Map<string, string[]>, name: string): string[] => (told.get(name) ?? []).map((x) => x.split(' ')[0] as string).sort();
  it('cards looked at: only what is put onto the battlefield is seen, and the next card by nobody', () => {
    const wide = spell('Test Dawn', 'Look at the top three cards of your library. You may put any number of permanent cards from among them onto the battlefield. Put the rest into your hand.');
    const t = playTable({ players: 3, libraries: [[ox('Hid One'), ox('Hid Two'), spell('Hid Three', 'You gain 1 life.'), ox('Hid Next')], ...lands(2)], hands: [[wide], [], []] });
    const told = watched(t);
    t.cast(0, 'Test Dawn', pick('Hid One'));
    expect(board(t)).toStrictEqual(['Hid One']);
    expect(hand(t).sort()).toStrictEqual(['Hid Three', 'Hid Two']);
    expect(['Hid One', 'Hid Two', 'Hid Three', 'Hid Next'].map((n) => who(told, n))).toStrictEqual([['0', '1', '2', 'null'], ['0'], ['0'], []]);
  });
  it('each player may discard and draw: no discard is told of before the last has chosen, and no card drawn but to who drew it', () => {
    const swap = spell('Test Swap', 'Each player may discard a card and draw a card.');
    const pair = (a: string): CardSpec[] => [ox('Hid ' + a + '1'), ox('Hid ' + a + '2')];
    const t = playTable({ players: 3, libraries: [[ox('Hid LA')], [ox('Hid LB')], [ox('Hid LC')]], hands: [[swap, ...pair('A')], pair('B'), pair('C')] });
    const told = watched(t);
    const early: string[][] = [];
    const others = (): string[] => [['A', '0'], ['B', '1'], ['C', '2']].flatMap(([a, own]) => ['1', '2'].flatMap((n) => who(told, 'Hid ' + a + n).filter((s) => s !== own).map((s) => a + n + ' to ' + s)));
    t.cast(0, 'Test Swap', both(say(true), (p) => { if (p.body.k === 'chooseObjects') early.push(others()); return undefined; }));
    expect(early).toStrictEqual([[], [], []]);
    expect([yard(t, 0)[0], yard(t, 1), yard(t, 2)]).toStrictEqual(['Hid A1', ['Hid B1'], ['Hid C1']]);
    expect(['Hid A1', 'Hid A2', 'Hid LA', 'Hid LB', 'Hid LC'].map((n) => who(told, n))).toStrictEqual([['0', '1', '2', 'null'], ['0'], ['0'], ['1'], ['2']]);
  });
});
