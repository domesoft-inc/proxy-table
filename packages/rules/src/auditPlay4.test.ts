// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. Fourth round: counters that protect, or doom, what they are on, an
// "if" about a creature that has left again, "other" after a target of another kind, "once each turn"
// after it was done, amounts of a spell that is gone, and what a creature put there attacking attacks.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { makeMoveRequest, type ObjId } from './state.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, token, type CardSpec } from './testing/scenario.js';
import { moveObject } from './zones.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const ench = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const xIs = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);
/** Both players pass once: the top of the stack resolves, and what it triggered waits. */
const resolveOne = (t: PlayTable): void => { t.d.pass(0); t.d.pass(1); };
const mana = (t: PlayTable): void => { for (const c of 'WWWUUUBBBRRRGGG') t.sc.state.players[0]!.pool.push({ type: c as 'W', snow: false, source: null, restriction: null }); };

describe('a finality counter (CR 122.1h)', () => {
  const doom = spell('Test Doom', 'Destroy target creature.');
  it('what has one is exiled instead of going to the graveyard, and does not die', () => {
    const watch = ench('Test Watch', 'Whenever a creature you control dies, you gain 1 life.');
    const t = playTable({ libraries: lands(2), battlefield: [[watch, placed(ox(), { counters: { finality: 1 } })], []], hands: [[doom], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Ox']));
    expect([exiled(t), yard(t, 0), t.life(0)]).toStrictEqual([['Test Ox'], ['Test Doom'], 40]);
  });
  it('also when it is sacrificed or dealt lethal damage; back to the hand it goes as ever', () => {
    const after = (text: string): string[][] => {
      const t = playTable({ libraries: lands(2), battlefield: [[placed(ox(), { counters: { finality: 2 } })], []], hands: [[spell('Test End', text)], []] });
      t.cast(0, 'Test End', both(aimAt(['Test Ox']), pick('Test Ox')));
      return [exiled(t), yard(t, 0), t.names(t.hand(0))];
    };
    expect(after('Sacrifice a creature.')).toStrictEqual([['Test Ox'], ['Test End'], []]);
    expect(after('Test End deals 2 damage to target creature.')).toStrictEqual([['Test Ox'], ['Test End'], []]);
    expect(after("Return target creature to its owner's hand.")).toStrictEqual([[], ['Test End'], ['Test Ox']]);
  });
  it('without one it dies', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox()], []], hands: [[doom], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Ox']));
    expect([exiled(t), yard(t, 0)]).toStrictEqual([[], ['Test Ox', 'Test Doom']]);
  });
  it('a card returned with one comes back once', () => {
    const horse = being('Test Horse', 'Horse', '3/3', "Whenever Test Horse attacks, return up to one target artifact, creature, or non-Aura enchantment card with mana value 3 or less from your graveyard to the battlefield with a finality counter on it. It's a 1/1 Spirit creature with flying in addition to its other types.");
    const t = playTable({ libraries: lands(2), battlefield: [[horse], []], graveyards: [[readCard('Test Rock', 'Artifact', '{2}', '')], []], hands: [[doom], []] });
    fight(t, [['Test Horse', 1]], [], (p, x) => aimAt(['Test Rock'])(p, x));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Rock'));
    expect([d.types, d.power, d.keywords]).toStrictEqual([['artifact', 'creature'], 1, ['flying']]);
    mana(t);
    t.cast(0, 'Test Doom', aimAt(['Test Rock']));
    expect([exiled(t), yard(t, 0)]).toStrictEqual([['Test Rock'], ['Test Doom']]);
  });
});

describe('a shield counter (CR 122.1c)', () => {
  const doom = spell('Test Doom', 'Destroy target creature.');
  const table = (counters: Record<string, number>, hand: CardSpec[], more: CardSpec[] = []): PlayTable =>
    playTable({ libraries: lands(2), battlefield: [[placed(ox(), { counters }), ...more], []], hands: [hand, []] });
  const at = aimAt(['Test Ox']);
  it('goes instead of the permanent when an effect would destroy it, one at a time', () => {
    const t = table({ shield: 2 }, [doom]);
    t.cast(0, 'Test Doom', at);
    expect([board(t), countersOf(t, 'Test Ox', 'shield')]).toStrictEqual([['Test Ox'], 1]);
  });
  it('prevents the damage and is removed; damage dealt at the same time takes one', () => {
    const t = table({ shield: 2 }, [spell('Test Bolt', 'Test Bolt deals 5 damage to target creature.')]);
    t.cast(0, 'Test Bolt', at);
    expect([board(t), countersOf(t, 'Test Ox', 'shield'), t.sc.find('Test Ox').damage]).toStrictEqual([['Test Ox'], 1, 0]);
    const u = playTable({ players: 2, libraries: lands(2), battlefield: [[ox('Test Elk', 4, 4)], [placed(ox(), { counters: { shield: 1 } })]] });
    fight(u, [['Test Elk', 1]], [['Test Ox', 'Test Elk']]);
    expect([countersOf(u, 'Test Ox', 'shield'), u.sc.find('Test Ox').damage, u.sc.find('Test Elk').damage]).toStrictEqual([0, 0, 2]);
  });
  it('is removed also where the damage can not be prevented (CR 615.12)', () => {
    const t = table({ shield: 1 }, [spell('Test Bolt', 'Test Bolt deals 1 damage to target creature.')], [ench('Test Law', "Damage can't be prevented.")]);
    t.cast(0, 'Test Bolt', at);
    expect([countersOf(t, 'Test Ox', 'shield'), t.sc.find('Test Ox').damage]).toStrictEqual([0, 1]);
  });
  it('does nothing against a sacrifice, and is not used up by what does not harm it', () => {
    const t = table({ shield: 1 }, [spell('Test End', 'Sacrifice a creature.')]);
    t.cast(0, 'Test End', pick('Test Ox'));
    expect(board(t)).toStrictEqual([]);
    const u = playTable({ libraries: lands(2), battlefield: [[placed(being('Test Rook', 'Bird', '2/2', 'Indestructible'), { counters: { shield: 1 } })], []], hands: [[doom], []] });
    u.cast(0, 'Test Doom', aimAt(['Test Rook']));
    expect(countersOf(u, 'Test Rook', 'shield')).toBe(1);
  });
});

describe('an intervening "if" about a creature that has left again (CR 603.4, 608.2h)', () => {
  const project = ench('Test Project', "Whenever a nontoken creature you control enters, if it doesn't have the same name as another creature you control or a creature card in your graveyard, draw a card.");
  /** The creature enters, the ability is on the stack, and then this happens to the creature. */
  const after = (text: string): number => {
    const t = playTable({ libraries: lands(2), battlefield: [[project], []], hands: [[ox(), spell('Test Reply', text)], []] });
    t.put(0, 'Test Ox');
    resolveOne(t);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    t.cast(0, 'Test Reply', both(aimAt(['Test Ox']), pick('Test Ox')));
    return t.names(t.hand(0)).filter((n) => n === 'Plains').length;
  };
  it('it died: the card in the graveyard has its name, and nothing is drawn', () => {
    expect(after('Destroy target creature.')).toBe(0);
  });
  it('it is in the hand or in exile: its name is asked as it last was, and nothing shares it', () => {
    expect(after("Return target creature to its owner's hand.")).toBe(1);
    expect(after('Exile target creature.')).toBe(1);
  });
  it('it came back: the first ability finds another creature of that name, the second does not', () => {
    expect(after("Return target creature to its owner's hand. Put a creature card from your hand onto the battlefield.")).toBe(1);
  });
  it('it is still there: alone of its name, or not', () => {
    const cast = (more: CardSpec[], dead: CardSpec[]): number => {
      const t = playTable({ libraries: lands(2), battlefield: [[project, ...more], []], graveyards: [dead, []], hands: [[ox()], []] });
      t.d.act(0, { t: 'cast', obj: t.hand(0)[0]!, face: 'front' });
      t.settle();
      return t.hand(0).length;
    };
    expect([cast([], []), cast([ox('Test Elk')], []), cast([ox()], []), cast([token('Test Ox', 1, 1)], []), cast([], [ox()])]).toStrictEqual([1, 1, 0, 0, 0]);
  });
});

describe('"Do this only once each turn" (CR 603.2h)', () => {
  const sage = being('Test Sage', 'Wizard', '3/3', 'Whenever one or more opponents lose life, you may cast target instant or sorcery card from your graveyard. If that spell would be put into your graveyard, exile it instead. Do this only once each turn.');
  const pings = ['One', 'Two', 'Three'].map((n) => spell('Test Ping ' + n, 'Each opponent loses 1 life.', '{R}'));
  it('declined, it triggers again; done, it does not trigger again until the next turn', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[sage], []], hands: [pings, []], graveyards: [[spell('Test Boon', 'You gain 5 life.'), spell('Test Balm', 'You gain 7 life.')], []] });
    const asks = (name: string, yes: boolean, at: string): number => {
      const from = t.asked.length;
      t.cast(0, name, both(aimAt([at]), say(yes)));
      return t.asked.slice(from).filter((p) => p.body.k === 'targets').length;
    };
    expect(asks('Test Ping One', false, 'Test Boon')).toBe(1);
    expect([asks('Test Ping Two', true, 'Test Boon'), t.life(0)]).toStrictEqual([1, 45]);
    expect([asks('Test Ping Three', true, 'Test Balm'), t.life(0), exiled(t)]).toStrictEqual([0, 45, ['Test Boon']]);
  });
  it('two that triggered before it was done: only one of them does it', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[being('Test Host', 'Cat', '2/2', 'Whenever you cast a noncreature spell, you may pay X life, where X is that spell\'s mana value. If you do, create a 1/1 colorless Hero creature token and put X +1/+1 counters on it. Do this only once each turn.')], []], hands: [[spell('Test Slow', 'You gain 1 life.', '{3}'), spell('Test Quick', 'You gain 1 life.', '{2}')], []] });
    t.put(0, 'Test Slow');
    t.cast(0, 'Test Quick', say(true));
    expect([board(t), countersOf(t, 'Hero'), t.life(0)]).toStrictEqual([['Test Host', 'Hero'], 2, 40]);
  });
});

describe('an amount asked of a spell that has gone (CR 608.2h)', () => {
  const host = being('Test Host', 'Cat', '2/2', "Whenever you cast a noncreature spell, you may pay X life, where X is that spell's mana value. If you do, create a 1/1 colorless Hero creature token and put X +1/+1 counters on it. Do this only once each turn.");
  it('is that of the spell as it last was on the stack: for the life and for the counters', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[host], []], hands: [[spell('Test Slow', 'You gain 1 life.', '{3}')], [spell('Test No', 'Counter target spell.')]] });
    t.put(0, 'Test Slow');
    t.d.pass(0);
    t.cast(1, 'Test No', both(aimAt(['Test Slow']), say(true)));
    expect([board(t), countersOf(t, 'Hero'), t.life(0)]).toStrictEqual([['Test Host', 'Hero'], 3, 37]);
    expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
  });
  it('one still there, with an X in its cost', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[host], []], hands: [[spell('Test Balm', 'You gain X life.', '{X}{W}')], []] });
    t.cast(0, 'Test Balm', both(xIs(3), say(true)));
    expect([countersOf(t, 'Hero'), t.life(0)]).toStrictEqual([4, 39]);
  });
  it('X = 0: nothing is paid, and the token has no counters', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[host], []], hands: [[spell('Test Free', 'You gain 1 life.', '{0}')], []] });
    t.cast(0, 'Test Free', say(true));
    expect([board(t), countersOf(t, 'Hero'), t.life(0)]).toStrictEqual([['Test Host', 'Hero'], 0, 41]);
  });
});

describe('"other target" after a target of another kind (CR 115.3)', () => {
  const ooze = being('Test Ooze', 'Ooze', '0/0', 'This creature enters with X +1/+1 counters on it.\nWhen this creature enters, destroy up to one target artifact or enchantment with mana value X or less. If X is 5 or more, you draw a card. If X is 10 or more, double the number of +1/+1 counters on any number of other target creatures.', '{X}{G}');
  const legal = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.legal.map((l) => l.map((x) => ('obj' in x ? t.names([x.obj])[0]! : 'player ' + x.player))) : []));
  const cast = (x: number): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[placed(ox(), { counters: { '+1/+1': 2 } })], [readCard('Test Rock', 'Artifact', '{5}', '')]], hands: [[ooze], []] });
    t.cast(0, 'Test Ooze', both(xIs(x), (p, tt) => (p.body.k === 'targets' ? { k: 'targets', chosen: [p.body.legal[0]!.slice(0, 1), [{ obj: tt.sc.id('Test Ox') }]] } : undefined)));
    return t;
  };
  it('is other than the permanent that says so, as nothing before it could be a creature', () => {
    const t = cast(10);
    expect(legal(t)).toStrictEqual([['(gone)'], ['Test Ox']]);
    expect([countersOf(t, 'Test Ooze'), countersOf(t, 'Test Ox'), t.hand(0).length, board(t)]).toStrictEqual([10, 4, 1, ['Test Ox', 'Test Ooze']]);
  });
  it('X is what was paid: less than 10 doubles nothing, less than 5 draws nothing', () => {
    expect([5, 3].map((x) => { const t = cast(x); return [countersOf(t, 'Test Ox'), t.hand(0).length, board(t).length]; })).toStrictEqual([[2, 1, 2], [2, 0, 3]]);
  });
  it('after a target player too; after a target creature it is other than that one, and may be the source', () => {
    const targets = (text: string, first: (t: PlayTable) => Chooser): string[] => {
      const t = playTable({ libraries: lands(2), battlefield: [[ox(), ox('Test Elk')], []], hands: [[being('Test Goose', 'Bird', '1/1', text)], []] });
      t.cast(0, 'Test Goose', (p, x) => first(t)(p, x));
      return legal(t)[1] ?? [];
    };
    expect(targets('When this creature enters, target opponent loses 1 life and another target creature gets +1/+1 until end of turn.', () => aimAt([1], ['Test Ox']))).toStrictEqual(['Test Ox', 'Test Elk']);
    expect(targets('When this creature enters, target creature gets +1/+1 until end of turn. Another target creature gets +2/+2 until end of turn.', () => aimAt(['Test Ox'], ['Test Goose']))).toStrictEqual(['Test Ox', 'Test Elk', 'Test Goose']);
  });
});

describe("the exiled card's owner creates a token as big as its mana value (CR 607.2a, 607.3)", () => {
  const text = "When ~ enters, exile up to one target nonland, nontoken permanent you don't control with mana value 4 or less.\nWhen ~ leaves the battlefield, the exiled card's owner creates an X/X blue Bird creature token, where X is the mana value of the exiled card.";
  const spirit = being('Test Usher', 'Spirit', '2/2', text);
  const gone = spell('Test Dismissal', 'Destroy target creature.');
  /** A table where the Usher has entered and exiled these. */
  const table = (aimed: string[], mine: CardSpec[] = [], theirs: CardSpec[] = [ox('Test Ox'), readCard('Test Rock', 'Artifact', '{3}', '')]): PlayTable => {
    const t = playTable({ players: 3, libraries: lands(3), battlefield: [mine, theirs, []], hands: [[spirit, gone], [], []] });
    t.cast(0, 'Test Usher', aimAt(aimed));
    return t;
  };
  const birds = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === 'Bird').map((d) => d.controller + ':' + d.power + '/' + d.toughness + ' ' + d.colors.join(''));
  const toHand = (t: PlayTable, id: ObjId): void => { moveObject(t.sc.state, t.sc.lib, makeMoveRequest(id, 'hand', 'effect')); };
  it('the owner of the exiled card creates it, and the card stays exiled', () => {
    const t = table(['Test Rock']);
    expect([exiled(t), birds(t)]).toStrictEqual([['Test Rock'], []]);
    t.cast(0, 'Test Dismissal', aimAt(['Test Usher']));
    expect([exiled(t), birds(t), lives(t)]).toStrictEqual([['Test Rock'], ['1:3/3 U'], [40, 40, 40]]);
  });
  it('nobody creates one when nothing was exiled, or when the card has left exile', () => {
    const none = table([]);
    none.cast(0, 'Test Dismissal', aimAt(['Test Usher']));
    expect([exiled(none), birds(none), yard(none, 0)]).toStrictEqual([[], [], ['Test Usher', 'Test Dismissal']]);
    const t = table(['Test Rock']);
    toHand(t, t.sc.state.zones.exile[0]!);
    t.cast(0, 'Test Dismissal', aimAt(['Test Usher']));
    expect([exiled(t), birds(t)]).toStrictEqual([[], []]);
  });
  const double = ench('Test Echo', 'If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
  const each = (names: string[]): Chooser => { let k = 0; return (p, t) => (p.body.k === 'targets' && k < names.length ? aimAt([names[k++]!])(p, t) : undefined); };
  it('two cards of one owner make one token sized by the sum', () => {
    const t = playTable({ players: 3, libraries: lands(3), battlefield: [[double], [ox('Test Ox'), readCard('Test Rock', 'Artifact', '{3}', '')], []], hands: [[spirit, gone], [], []] });
    t.cast(0, 'Test Usher', each(['Test Rock', 'Test Ox']));
    expect(exiled(t).sort()).toStrictEqual(['Test Ox', 'Test Rock']);
    t.cast(0, 'Test Dismissal', aimAt(['Test Usher']));
    expect(birds(t)).toStrictEqual(['1:4/4 U']);
  });
  it('cards of two owners: each of them creates one, and each is as big as all the cards together', () => {
    const t = playTable({ players: 3, libraries: lands(3), battlefield: [[double], [readCard('Test Rock', 'Artifact', '{3}', '')], [ox('Test Ox')]], hands: [[spirit, gone], [], []] });
    t.cast(0, 'Test Usher', each(['Test Rock', 'Test Ox']));
    t.cast(0, 'Test Dismissal', aimAt(['Test Usher']));
    expect(birds(t).sort()).toStrictEqual(['1:4/4 U', '2:4/4 U']);
  });
  it('the first ability still exiles when the Usher has left meanwhile, and nobody creates a token', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[], [ox('Test Ox')]], hands: [[spirit, gone], []] });
    t.put(0, 'Test Usher');
    resolveOne(t);
    const p = t.sc.state.pending!.prompts[0]!;
    t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: aimAt(['Test Ox'])(p, t)! });
    t.put(0, 'Test Dismissal', aimAt(['Test Usher']));
    resolveOne(t);
    expect([exiled(t), board(t)]).toStrictEqual([[], ['Test Ox']]);
    t.settle();
    expect([exiled(t), birds(t), yard(t, 0)]).toStrictEqual([['Test Ox'], [], ['Test Usher', 'Test Dismissal']]);
  });
});

describe('what a creature put there attacking attacks is chosen by its controller (CR 508.4)', () => {
  const horn = ench('Test Horn', 'Whenever you attack, create two 1/1 red Soldier creature tokens that are tapped and attacking.');
  const gate = ench('Test Gate', 'Whenever you attack, you may put a creature card from your hand onto the battlefield tapped and attacking.');
  const walker = readCard('Test Walker', 'Legendary Planeswalker — Test', '{3}', '+1: You gain 1 life.');
  const table = (mine: CardSpec, theirs: CardSpec[][] = [[], []]): PlayTable => playTable({
    players: theirs.length + 1, libraries: lands(theirs.length + 1), hands: [[ox('Test Elk', 3, 3)], ...theirs.map(() => [])],
    battlefield: [[mine, ox()], ...theirs.map((list) => list.map((c) => (c === walker ? placed(c, { counters: { loyalty: 6 } }) : c)))],
  });
  const asks = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && p.body.text.includes('attacking') ? [p.body.text] : []));
  /** Takes this many of those asked about at each question about what they attack, in order. */
  const take = (...counts: number[]): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' && p.body.text.includes('attacking') ? { k: 'chooseObjects', objs: p.body.from.slice(0, counts.shift() ?? 0) } : undefined);
  it('each of two tokens attacks another player', () => {
    const t = table(horn, [[], [], []]);
    fight(t, [['Test Ox', 1]], [], take(1, 1));
    expect([lives(t), asks(t).length]).toStrictEqual([[40, 38, 39, 39], 2]);
  });
  it('those nobody chose something for attack what the first attacker attacks', () => {
    const t = table(horn);
    fight(t, [['Test Ox', 2]], [], take(0));
    expect([lives(t), asks(t).length]).toStrictEqual([[40, 40, 36], 1]);
  });
  it('a creature put there from a hand may attack a planeswalker', () => {
    const t = table(gate, [[walker]]);
    fight(t, [['Test Ox', 1]], [], take(1));
    expect([lives(t), t.sc.find('Test Walker').counters.loyalty]).toStrictEqual([[40, 38], 3]);
  });
  it('nothing is asked with one thing to attack, or when the card says what is attacked', () => {
    const one = table(horn, [[]]);
    fight(one, [['Test Ox', 1]]);
    expect([lives(one), asks(one)]).toStrictEqual([[40, 36], []]);
    const said = table(being('Test Captain', 'Soldier', '2/2', 'Whenever Test Captain attacks, create two 1/1 white Soldier creature tokens that are tapped and attacking defending player.'));
    fight(said, [['Test Captain', 2]]);
    expect([lives(said), asks(said)]).toStrictEqual([[40, 40, 36], []]);
  });
});

describe('the question whether to pay (CR 118.12)', () => {
  it('says each payment once', () => {
    const question = (cost: string): string[] => {
      const t = playTable({ libraries: lands(2), battlefield: [[ench('Test Altar', 'Whenever a creature you control enters, you may ' + cost + '. If you do, draw a card.')], []], hands: [[ox(), basic('Plains')], []] });
      t.cast(0, 'Test Ox');
      return t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
    };
    expect([question('pay 3 life'), question('pay {2}')]).toStrictEqual([['Pay 3 life? If you do: draw a card.'], ['Pay {2}? If you do: draw a card.']]);
  });
});
