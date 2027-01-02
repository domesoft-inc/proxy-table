// Families of instructions read from invented card text and played: choices at random and by the
// greatest mana value, copies for each chosen creature, tokens that fight one creature each, a phase
// after the second main phase, choices from several hands at once, modes that target different
// players, and the smaller ones that came with them.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { defaultAnswer, eventsFor, viewFor, waitingOn } from './index.js';
import type { GameEvent } from './events.js';
import type { GameState, Seat } from './state.js';
import { aimAt, both, countNamed, countersOf, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, findAll, placed, token } from './testing/scenario.js';

const conf = (text: string, type = 'Sorcery'): string[] => readings(written('Test A', type, '{2}', text, type.startsWith('Creature') ? { pt: '2/2' } : {}));
const unread = (text: string, type?: string): void => { const c = conf(text, type); expect(c.length === 0 || c.some((x) => x !== 'understood')).toBe(true); };
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{0}', text);
const being = (text: string, pt = '2/2') => readCard('Test Being', 'Creature — Bird', '{0}', text, pt);
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const on = (t: PlayTable, seat?: Seat): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => seat === undefined || chars(t.sc.state, t.sc.lib, id).controller === seat)).sort();
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library', seat: Seat): string[] => t.names(t.sc.state.zones[z][seat] ?? []);
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ogre = creature('Test Ogre', '{3}{R}', 4, 4);
const elk = creature('Test Elk', '{G}', 1, 1);
const lib = (n: number, tag: string) => Array.from({ length: n }, (_x, i) => basic('Island', tag + ' ' + i));

/** Everyone takes their default until done holds; the steps begun on the way. */
function advance(t: PlayTable, done: (s: GameState) => boolean): string[] {
  const steps: string[] = [];
  for (let i = 0; i < 400 && !done(t.sc.state); i++) {
    const seat = waitingOn(t.sc.state)[0]?.seat;
    const action = seat === undefined ? null : defaultAnswer(t.sc.state, t.sc.lib, seat);
    if (seat === undefined || !action) break;
    for (const ev of t.d.act(seat, action).events) if (ev.e.k === 'step') steps.push(ev.e.step);
  }
  return steps;
}
const play = (t: PlayTable, name: string): void => { t.d.act(0, { t: 'playLand', obj: t.sc.id(name), face: 'front' }); };

describe('chosen at random (the generator decides, nobody is asked)', () => {
  it('"destroy all other creatures" leaves the one chosen', () => {
    const t = playTable({ hands: [[spell('Choose a creature at random. You gain control of that creature until end of turn. Untap it. It gains haste until end of turn. Then destroy all other creatures.')], []], battlefield: [[elk], [bear, ogre]] });
    t.cast(0, 'Test Spell');
    expect([t.asked.length, t.sc.state.zones.battlefield.length]).toStrictEqual([0, 1]);
    const left = chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0] as string);
    expect([left.controller, left.keywords]).toStrictEqual([0, ['haste']]);
  });
  it('a card from a graveyard may then be played', () => {
    const t = playTable({ hands: [[spell('Exile a card from your graveyard at random. You may play the exiled card this turn.')], []], graveyards: [[elk], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test Elk');
    expect(on(t, 0)).toStrictEqual(['Test Elk']);
  });
  it("is not read of another player's graveyard, or of what is no card there", () => {
    unread("Exile a card from target opponent's graveyard at random.");
    unread('You may play the exiled card this turn.');
  });
});

describe('the greatest among those a player controls (CR 101.4)', () => {
  it('each opponent chooses one with the greatest mana value', () => {
    const t = playTable({ hands: [[spell("Each opponent chooses a creature with the greatest mana value among creatures they control. Return those creatures to their owners' hands.")], []], battlefield: [[elk], [bear, ogre]] });
    t.cast(0, 'Test Spell');
    expect([on(t, 0), on(t, 1), zone(t, 'hand', 1)]).toStrictEqual([['Test Elk'], ['Test Bear'], ['Test Ogre']]);
  });
  it('any number of target opponents each sacrifice the one with the greatest power and lose life', () => {
    const text = 'Any number of target opponents each sacrifice a creature with the greatest power among creatures that player controls and lose 3 life.';
    const board = { players: 3, hands: [[spell(text)], [], []], battlefield: [[elk], [bear, ogre], [elk]] };
    const t = playTable(board);
    t.cast(0, 'Test Spell', aimAt([1, 2]));
    expect([on(t, 0), on(t, 1), on(t, 2), t.life(0), t.life(1), t.life(2)]).toStrictEqual([['Test Elk'], ['Test Bear'], [], 40, 37, 37]);
    const one = playTable(board);
    one.cast(0, 'Test Spell', aimAt([1]));
    expect([on(one, 2), one.life(2)]).toStrictEqual([['Test Elk'], 40]);
  });
});

describe('filters', () => {
  it('power compared with a number chosen in the same effect', () => {
    const t = playTable({ hands: [[spell('Choose a number between 0 and 10. Destroy all creatures with power greater than or equal to the chosen number.')], []], battlefield: [[elk, ogre], [bear]] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
    expect(on(t)).toStrictEqual(['Test Elk']);
    unread('Destroy all creatures with power greater than or equal to the chosen number.');
  });
  it('base power is not the power counters and effects make (CR 208.4b)', () => {
    expect(conf('Whenever one or more creatures you control with base power 0 deal combat damage to a player, create a 0/0 green Fractal creature token. Put a number of +1/+1 counters on it equal to the damage dealt.', 'Creature — Bird')).toStrictEqual(['understood']);
    const t = playTable({ hands: [[spell('Destroy all creatures with base power 0.')], []], battlefield: [[placed(creature('Test Wisp', '{G}', 0, 1), { counters: { '+1/+1': 2 } }), elk], []] });
    t.cast(0, 'Test Spell');
    expect(on(t)).toStrictEqual(['Test Elk']);
  });
  it("its own power is asked by an effect and not by a static ability", () => {
    expect(conf("Whenever Test A deals combat damage to an opponent, it deals that much damage to each other opponent if Test A's power is 7 or greater.", 'Creature — Bird')).toStrictEqual(['understood']);
    unread("As long as Test A's power is 7 or greater, Test A has flying.", 'Creature — Bird');
  });
});

describe('copies and tokens', () => {
  it('a copy of each chosen creature with haste, exiled at the next end step (CR 707.9)', () => {
    const t = playTable({ hands: [[spell("Choose any number of target creatures you control. For each of them, create a token that's a copy of that creature, except it has haste. Exile those tokens at the beginning of the next end step.")], []], battlefield: [[bear, elk, ogre], []] });
    t.cast(0, 'Test Spell', aimAt(['Test Bear', 'Test Elk']));
    expect([countNamed(t, 'Test Bear'), countNamed(t, 'Test Elk'), countNamed(t, 'Test Ogre')]).toStrictEqual([2, 2, 1]);
    const hasty = t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).keywords.includes('haste'));
    expect(t.names(hasty).sort()).toStrictEqual(['Test Bear', 'Test Elk']);
  });
  it('a copy of one of your own that is chosen as it resolves; without "you control" it is not read', () => {
    const t = playTable({ hands: [[spell("Create a token that's a copy of a non-Elf creature you control.")], []], battlefield: [[bear], [ogre]] });
    t.cast(0, 'Test Spell');
    expect(on(t)).toStrictEqual(['Test Bear', 'Test Bear', 'Test Ogre']);
    unread("Create a token that's a copy of a creature.");
  });
  it("an exception with a size, types and a keyword beside the copy's own types", () => {
    const t = playTable({ hands: [[spell("Create a token that's a copy of target permanent, except it's a 4/4 Dragon creature with flying in addition to its other types.")], []], battlefield: [[], [readCard('Test Idol', 'Artifact', '{2}', 'Test Idol enters tapped.')]] });
    t.cast(0, 'Test Spell', aimAt(['Test Idol']));
    const mine = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.controller === 0);
    expect(mine).toMatchObject({ power: 4, toughness: 4, subtypes: ['Dragon'], keywords: ['flying'] });
    expect([...(mine?.types ?? [])].sort()).toStrictEqual(['artifact', 'creature']);
  });
  it('each token fights a different creature, all at once (CR 701.14)', () => {
    const t = playTable({ hands: [[spell('For each creature your opponents control, create a 4/4 green Beast creature token. Each of those tokens fights a different one of those creatures.')], []], battlefield: [[elk], [bear, ogre]] });
    t.cast(0, 'Test Spell', pick('Test Ogre'));
    expect(on(t, 1)).toStrictEqual([]);
    expect(on(t, 0)).toStrictEqual(['Beast', 'Test Elk']);
    expect(t.sc.find('Beast').damage).toBe(2);
    unread('Create two 4/4 green Beast creature tokens. Each of those tokens fights a different one of those creatures.');
  });
  it('a quotation inside a quotation is an ability of the token made later', () => {
    const t = playTable({ hands: [[spell('Create a 0/2 red Egg creature token with defender and "When this token dies, create a 2/2 red Dragon creature token with flying and \'{R}: This token gets +1/+0 until end of turn.\'"'), readCard('Test Doom', 'Instant', '{0}', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test Doom', aimAt(['Egg']));
    t.activate(0, 'Dragon', 1);
    expect([see(t, 'Dragon').keywords, see(t, 'Dragon').power]).toStrictEqual([['flying'], 3]);
  });
  it('exiles the target and the tokens of its controller with its name (CR 201.2)', () => {
    const ban = readCard('Test Ban', 'Sorcery', '{0}', 'Exile target nonland permanent an opponent controls and all tokens that player controls with the same name as that permanent.');
    const mock = token('Test Bear', 2, 2);
    const t = playTable({ hands: [[ban], []], battlefield: [[mock], [ogre, bear, bear, mock, mock]] });
    const aim = findAll(t.sc.state, t.sc.lib, 'Test Bear', { controller: 1 }).find((o) => o.kind === 'card')?.id as string;
    t.cast(0, 'Test Ban', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: aim }]] } : undefined));
    // Its controller has a card of that name too, which is no token; the token of the other player stays.
    expect([on(t, 0), on(t, 1)]).toStrictEqual([['Test Bear'], ['Test Bear', 'Test Ogre']]);
  });
});

describe('a phase after another (CR 500.8)', () => {
  it('comes after the second main phase, and untaps what attacked as it begins', () => {
    const war = spell("After the second main phase this turn, there's an additional combat phase followed by an additional main phase. At the beginning of that combat, untap all creatures that attacked this turn.");
    const t = playTable({ hands: [[war], []], battlefield: [[bear], []], libraries: [lib(3, 'A'), lib(3, 'B')] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.turn.extraPhases).toMatchObject([{ phase: 'combat', mains: 2 }, { phase: 'main', mains: 2 }]);
    const seen = advance(t, (s) => s.turn.step === 'end');
    expect(seen.filter((s) => ['beginCombat', 'main2', 'end'].includes(s))).toStrictEqual(['beginCombat', 'main2', 'beginCombat', 'main2', 'end']);
  });
  it('untaps all creatures you control, those that came later too', () => {
    const camp = being("Whenever a land you control enters, if it's your main phase, there's an additional combat phase after this phase. At the beginning of that combat, untap all creatures you control.");
    const t = playTable({ hands: [[basic('Forest')], []], battlefield: [[camp, placed(elk, { tapped: true })], [placed(bear, { tapped: true })]] });
    play(t, 'Forest');
    advance(t, (s) => s.turn.step === 'beginCombat');
    // A trigger of that step, so it is on the stack first (CR 603.7).
    t.settle();
    expect([t.sc.state.turn.step, t.sc.find('Test Elk').status.tapped, t.sc.find('Test Bear').status.tapped]).toStrictEqual(['beginCombat', false, true]);
  });
});

describe('each player chooses from their own hand (CR 101.4a)', () => {
  const show = 'Each player may put a creature card from their hand onto the battlefield.';
  it('asks everybody in private before anything happens, and tells nobody what another chose', () => {
    const t = playTable({ hands: [[spell(show), bear], [ogre]] });
    const seen: string[] = [];
    let first = true;
    const events: GameEvent[] = t.cast(0, 'Test Spell', (p, x) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      if (!first) {
        // The other player has answered; this one is still asked, and is told nothing.
        const other: Seat = p.seat === 0 ? 1 : 0;
        seen.push(JSON.stringify([viewFor(x.sc.state, x.sc.lib, p.seat), eventsFor(x.sc.state, x.sc.lib, p.seat, x.sc.state.events ?? [])]).includes(other === 0 ? 'Test Bear' : 'Test Ogre') ? 'told' : 'hidden');
        expect(on(x)).toStrictEqual([]);
      }
      first = false;
      return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) };
    });
    expect([seen, on(t, 0), on(t, 1)]).toStrictEqual([['hidden'], ['Test Bear'], ['Test Ogre']]);
    expect(events.length).toBeGreaterThan(0);
  });
  it('asks a player with nothing that fits as well, so that nothing is given away', () => {
    const t = playTable({ hands: [[spell(show), bear], [basic('Island')]] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat).sort(), on(t)]).toStrictEqual([[0, 1], ['Test Bear']]);
  });
  it('must choose where the text says so; "another" is not read', () => {
    const t = playTable({ hands: [[spell('Each opponent exiles a card from their hand.'), bear], [ogre, elk]] });
    t.cast(0, 'Test Spell', pick('Test Elk'));
    expect([zone(t, 'hand', 0), zone(t, 'hand', 1)]).toStrictEqual([['Test Bear'], ['Test Ogre']]);
  });
  it('may put two is two or none, and one alone for whoever has only one (CR 609.3)', () => {
    const t = playTable({ players: 3, hands: [[spell('Each player may put two creature cards from their hand onto the battlefield.'), bear, elk], [ogre], [basic('Island')]] });
    const offers: unknown[] = [];
    t.cast(0, 'Test Spell', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      offers[p.seat] = [p.body.from.length, p.body.max, p.body.allOrNone ?? false];
      if (p.body.max === 2) expect(() => t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: p.body.k === 'chooseObjects' ? p.body.from.slice(0, 1) : [] } })).toThrow('none');
      return { k: 'chooseObjects', objs: p.body.from };
    });
    expect(offers).toStrictEqual([[2, 2, true], [1, 1, false], [0, 0, false]]);
    expect([on(t, 0), on(t, 1), on(t, 2)]).toStrictEqual([['Test Bear', 'Test Elk'], ['Test Ogre'], []]);
    const mine = playTable({ hands: [[spell('You may put two creature cards from your hand onto the battlefield.'), bear], []] });
    mine.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect(on(mine, 0)).toStrictEqual(['Test Bear']);
  });
  it('another is not read', () => {
    unread('Each player may put another creature card from their hand onto the battlefield.');
  });
});

describe('modes', () => {
  const modes = '\n• Target player draws a card.\n• Target player loses 2 life.';
  it('each targets a different player (CR 601.2c, 700.2)', () => {
    const t = playTable({ players: 3, hands: [[spell('Choose one or more. Each mode must target a different player.' + modes)], [], []], libraries: [lib(2, 'A'), lib(2, 'B'), lib(2, 'C')] });
    const all: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined);
    t.cast(0, 'Test Spell', both(all, aimAt([1], [2])));
    expect([t.hand(1).length, t.life(1), t.life(2)]).toStrictEqual([1, 40, 38]);
    const same = playTable({ players: 3, hands: [[spell('Choose one or more. Each mode must target a different player.' + modes)], [], []], libraries: [lib(2, 'A'), lib(2, 'B'), lib(2, 'C')] });
    expect(() => same.cast(0, 'Test Spell', both(all, aimAt([1], [1])))).toThrow();
  });
  it('without that sentence each mode still has a target of its own, which may be the same player', () => {
    const t = playTable({ players: 3, hands: [[spell('Choose one or both —' + modes)], [], []], libraries: [lib(2, 'A'), lib(2, 'B'), lib(2, 'C')] });
    t.cast(0, 'Test Spell', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined), aimAt([1], [2])));
    expect([t.hand(1).length, t.life(1), t.life(2)]).toStrictEqual([1, 40, 38]);
  });
  it('"you may choose two": two for different players, or none (CR 603.3c)', () => {
    const bard = being("At the beginning of combat on your turn, you may choose two. Each mode must target a different player.\n• Target player creates a 2/1 white and black Inkling creature token with flying.\n• Target player draws a card and loses 1 life.\n• Target player puts a +1/+1 counter on each creature they control.");
    const board = () => playTable({ battlefield: [[bard], [ogre]], libraries: [lib(3, 'A'), lib(3, 'B')] });
    const run = (t: PlayTable, modes: number[]): void => {
      for (let i = 0; i < 20 && t.sc.state.turn.step !== 'beginCombat'; i++) t.d.act(waitingOn(t.sc.state)[0]?.seat as Seat, { t: 'pass' });
      t.settle(both((p) => (p.body.k === 'modes' ? { k: 'modes', modes } : undefined), aimAt([0], [1])));
    };
    const two = board();
    run(two, [0, 2]);
    expect([countNamed(two, 'Inkling'), countersOf(two, 'Test Ogre'), countersOf(two, 'Test Being')]).toStrictEqual([1, 1, 0]);
    const none = board();
    run(none, []);
    expect([on(none), none.asked.map((p) => p.body.k)]).toStrictEqual([['Test Being', 'Test Ogre'], ['modes']]);
    expect(() => run(board(), [1])).toThrow();
  });
  it('is not read where a mode targets no player', () => {
    unread('Choose one or more. Each mode must target a different player.\n• Target player draws a card.\n• Destroy target creature.');
  });
  it("a chapter may have them, also chosen at random (CR 715.2, 700.2)", () => {
    const saga = readCard('Test Saga', 'Enchantment — Saga', '{0}', '(As this Saga enters and after your draw step, add a lore counter. Sacrifice after II.)\nI, II — Choose one at random —\n• Up! — You gain 3 life.\n• Down! — You gain 3 life.');
    const t = playTable({ hands: [[saga], []] });
    t.cast(0, 'Test Saga');
    expect([t.life(0), t.asked.length]).toStrictEqual([43, 0]);
  });
  it('that player puts the counters on their own creatures', () => {
    const t = playTable({ hands: [[spell('Target player puts a +1/+1 counter on each creature they control.')], []], battlefield: [[elk], [bear, ogre]] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect(['Test Elk', 'Test Bear', 'Test Ogre'].map((n) => countersOf(t, n))).toStrictEqual([0, 1, 1]);
  });
});

describe('spells copied and cast', () => {
  const pair = being("Whenever you cast a spell, copy that spell if it targets a permanent or player, and you may choose new targets for the copy. If you don't copy a spell this way, draw a card.");
  it('copies one that targets, and draws a card for one that does not', () => {
    const zap = readCard('Test Zap', 'Instant', '{0}', 'Test Zap deals 2 damage to target player.');
    const calm = readCard('Test Calm', 'Instant', '{0}', 'You gain 1 life.');
    const t = playTable({ hands: [[zap, calm], []], battlefield: [[pair], []], libraries: [lib(3, 'A'), []] });
    t.cast(0, 'Test Zap', aimAt([1]));
    expect([t.life(1), t.hand(0).length]).toStrictEqual([36, 1]);
    t.cast(0, 'Test Calm');
    expect([t.life(0), t.hand(0).length]).toStrictEqual([41, 1]);
  });
  it('a spell that targets a spell has no permanent or player for its target', () => {
    const stop = readCard('Test Stop', 'Instant', '{0}', 'Counter target spell.');
    const calm = readCard('Test Calm', 'Instant', '{0}', 'You gain 1 life.');
    const t = playTable({ hands: [[stop, calm], []], battlefield: [[pair], []], libraries: [lib(3, 'A'), []] });
    t.put(0, 'Test Calm');
    t.cast(0, 'Test Stop', aimAt(['Test Calm']));
    expect(t.hand(0).length).toBe(2);
  });
  it('the player whose card was exiled decides, casts it and controls it (CR 112.2)', () => {
    const text = 'Destroy target creature. If that creature is destroyed this way, its controller exiles cards from the top of their library until they exile a nonland card, then they may cast that card without paying its mana cost.';
    const board = () => playTable({ hands: [[spell(text)], []], battlefield: [[], [bear]], libraries: [[], [elk, ogre, basic('Island')]] });
    const yes = board();
    yes.cast(0, 'Test Spell', both(aimAt(['Test Bear']), say(true)));
    expect(yes.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([1]);
    expect(on(yes, 1)).toHaveLength(1);
    const no = board();
    no.cast(0, 'Test Spell', both(aimAt(['Test Bear']), say(false)));
    expect(on(no)).toStrictEqual([]);
  });
  it('discover tells the mana value of what it found, cast or not (CR 701.57a)', () => {
    const text = "Discover 10. If the discovered card's mana value is less than 10, create a number of tapped Treasure tokens equal to the difference.";
    for (const cast of [true, false]) {
      const t = playTable({ hands: [[spell(text)], []], libraries: [[ogre], []] });
      t.cast(0, 'Test Spell', say(cast));
      expect([countNamed(t, 'Treasure'), countNamed(t, 'Test Ogre'), t.hand(0).length]).toStrictEqual([6, cast ? 1 : 0, cast ? 0 : 1]);
    }
  });
});

describe('damage divided by what is counted as the spell is cast (CR 601.2d)', () => {
  it('takes the greatest power then', () => {
    const t = playTable({ hands: [[spell('Test Spell deals X damage divided as you choose among any number of target creatures, where X is the greatest power among creatures you control as you cast this spell.')], []], battlefield: [[ogre], [bear, elk]] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Bear', 'Test Elk']), (p) => (p.body.k === 'divide' ? { k: 'divide', amounts: [2, 2] } : undefined)));
    expect(t.asked.find((p) => p.body.k === 'divide')?.body).toMatchObject({ total: 4 });
    expect(on(t)).toStrictEqual(['Test Ogre']);
    unread('Test A deals X damage divided as you choose among any number of target creatures, where X is the number of creatures you control.');
  });
});

describe('what was done this way (CR 608.2c)', () => {
  const brew = 'Each player sacrifices a creature. If you sacrificed a permanent this way, you may return another permanent card from your graveyard to your hand.';
  it('"you sacrificed" is not what another player sacrificed', () => {
    const t = playTable({ hands: [[spell(brew)], []], battlefield: [[], [bear]], graveyards: [[elk], []] });
    t.cast(0, 'Test Spell', say(true));
    expect([zone(t, 'graveyard', 1), t.hand(0).length]).toStrictEqual([['Test Bear'], 0]);
  });
  it('"another" is not the one sacrificed', () => {
    const t = playTable({ hands: [[spell(brew)], []], battlefield: [[bear], []], graveyards: [[elk], []] });
    t.cast(0, 'Test Spell', say(true));
    expect([zone(t, 'hand', 0), zone(t, 'graveyard', 0).includes('Test Bear')]).toStrictEqual([['Test Elk'], true]);
    unread('Return another permanent card from your graveyard to your hand.');
  });
  it('a creature card put into a graveyard this way comes back as something more', () => {
    const t = playTable({ hands: [[spell("Destroy all creatures, then return a creature card put into a graveyard this way to the battlefield under your control. It's a black Zombie in addition to its other colors and types.")], []], battlefield: [[], [bear]] });
    t.cast(0, 'Test Spell');
    expect(on(t, 0)).toStrictEqual(['Test Bear']);
    expect(see(t, 'Test Bear').subtypes).toContain('Zombie');
  });
  it('"they\'re Zombies" is of all that were moved', () => {
    const t = playTable({ hands: [[spell("For each player, choose up to one target creature card in that player's graveyard. Put those cards onto the battlefield under your control. They're Zombies in addition to their other types.")], []], graveyards: [[elk], [bear]] });
    t.cast(0, 'Test Spell', aimAt(['Test Elk', 'Test Bear']));
    expect([on(t, 0), see(t, 'Test Elk').subtypes.includes('Zombie'), see(t, 'Test Bear').subtypes.includes('Zombie')]).toStrictEqual([['Test Bear', 'Test Elk'], true, true]);
  });
});

describe('other instructions', () => {
  it('exile of all creatures and graveyards', () => {
    const t = playTable({ hands: [[spell('Exile all creatures and graveyards.')], []], battlefield: [[elk], [bear]], graveyards: [[ogre], [ogre]] });
    t.cast(0, 'Test Spell');
    expect([on(t), zone(t, 'graveyard', 1), zone(t, 'graveyard', 0)]).toStrictEqual([[], [], ['Test Spell']]);
  });
  it('up to X land cards from a hand and a graveyard together', () => {
    const t = playTable({ hands: [[spell('Put up to two land cards from your hand and/or graveyard onto the battlefield tapped.'), basic('Forest', 'Test Wood')], []], graveyards: [[basic('Island', 'Test Lake'), elk], []] });
    t.cast(0, 'Test Spell', pick('Test Wood', 'Test Lake'));
    expect([on(t), t.sc.find('Test Lake').status.tapped]).toStrictEqual([['Test Lake', 'Test Wood'], true]);
  });
  it('the owner of a creature draws, then shuffles it away; with no target nothing happens', () => {
    const text = 'The owner of up to one target creature draws two cards, then shuffles that creature into their library.';
    const t = playTable({ hands: [[spell(text)], []], battlefield: [[], [bear]], libraries: [lib(3, 'A'), lib(3, 'B')] });
    t.cast(0, 'Test Spell', aimAt(['Test Bear']));
    expect([on(t), t.hand(1).length, zone(t, 'library', 1).length, t.hand(0).length]).toStrictEqual([[], 2, 2, 0]);
    const none = playTable({ hands: [[spell(text)], []], battlefield: [[], [bear]], libraries: [lib(3, 'A'), lib(3, 'B')] });
    none.cast(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[]] } : undefined));
    expect([on(none), none.hand(1).length, none.hand(0).length]).toStrictEqual([['Test Bear'], 0, 0]);
  });
  it('the better of two offers, and the first when it is turned down', () => {
    const herd = being('Whenever a land you control enters, you may return target nonland permanent card from your graveyard to your hand. If that land is a Plains, you may return that nonland permanent card to the battlefield instead.');
    const landing = (land: 'Plains' | 'Forest', ...yes: boolean[]) => {
      const t = playTable({ hands: [[basic(land)], []], battlefield: [[herd], []], graveyards: [[elk], []] });
      play(t, land);
      t.settle(both(aimAt(['Test Elk']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: yes.shift() ?? false } : undefined)));
      return [on(t).includes('Test Elk') ? 'battlefield' : zone(t, 'hand', 0).includes('Test Elk') ? 'hand' : 'graveyard', yes.length];
    };
    expect([landing('Forest', true), landing('Plains', true), landing('Plains', false, true), landing('Plains', false, false)]).toStrictEqual([['hand', 0], ['battlefield', 0], ['hand', 0], ['graveyard', 0]]);
  });
  it('cards discarded equal to the power of what was sacrificed', () => {
    const lab = being("{T}, Sacrifice another creature: Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power.");
    const t = playTable({ battlefield: [[lab, creature('Test Wall', '{1}', 1, 4)], []], libraries: [lib(6, 'A'), []] });
    t.activate(0, 'Test Being', 0);
    expect(t.hand(0).length).toBe(3);
  });
  it('a condition about the player whose step it is', () => {
    const text = 'At the beginning of each player\'s end step, that player draws a card. If the player is your opponent and has four or more cards in hand, this enchantment deals 2 damage to that player.';
    expect(conf(text, 'Enchantment')).toStrictEqual(['understood']);
    for (const [seat, held, life] of [[1, 3, 38], [1, 2, 40], [0, 5, 40]] as [Seat, number, number][]) {
      const hands = [[], []] as ReturnType<typeof lib>[];
      hands[seat] = lib(held, 'H');
      const t = playTable({ turn: { active: seat, step: 'main2', priority: seat }, hands, battlefield: [[readCard('Test Haunt', 'Enchantment', '{0}', text)], []], libraries: [lib(3, 'A'), lib(3, 'B')] });
      const turn = t.sc.state.turn.number;
      advance(t, (s) => s.turn.number > turn || s.turn.step === 'cleanup');
      expect(t.life(seat)).toBe(life);
    }
  });
});
