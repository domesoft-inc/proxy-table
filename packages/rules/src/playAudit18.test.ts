// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the eighteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { describe as logLine } from './log.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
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
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
/** Chooses the objects of these names among those offered. */
const take = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] ?? '')).slice(0, p.body.max) } : undefined);
/** Everybody takes their defaults, but for what choose says, until that turn's step. */
const until = (t: PlayTable, step: string, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 400 && !(t.sc.state.turn.step === step && t.sc.state.zones.stack.length === 0 && !t.sc.state.pending && t.sc.state.pendingTriggers.length === 0); i++) {
    const p = t.sc.state.pending?.prompts[0];
    if (p) { t.asked.push(p); t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default as never }); } else t.d.pass(t.sc.state.turn.priority as number);
  }
};

describe('"a copy of equipped creature" with nothing equipped (CR 609.3)', () => {
  const helm = thing('Test Helm', 'Artifact — Equipment', "At the beginning of combat on your turn, create a token that's a copy of equipped creature, except the token isn't legendary. That token gains haste.\nEquip {1}");
  it('no token is made, and nothing is left to the players', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[helm, ox()], []] });
    until(t, 'beginCombat');
    expect([board(t), byHand(t)]).toStrictEqual([['Test Helm', 'Test Ox'], 0]);
  });
  it('nor when the creature is gone before the ability resolves; attached, it makes one', () => {
    for (const gone of [true, false]) {
      const t = playTable({ libraries: lands(2), hands: [[doom], []], battlefield: [[helm, ox()], []] });
      t.activate(0, 'Test Helm', chars(t.sc.state, t.sc.lib, t.sc.id('Test Helm')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Ox']));
      while (t.sc.state.zones.stack.length === 0) t.d.pass(t.sc.state.turn.priority as number);
      if (gone) t.cast(0, 'Test Doom', aimAt(['Test Ox']));
      else t.settle();
      expect([board(t), byHand(t)]).toStrictEqual([gone ? ['Test Helm'] : ['Test Helm', 'Test Ox', 'Test Ox'], 0]);
    }
  });
});

describe('"mill three cards, then you may put a land card from among the milled cards into your hand" (CR 608.2d)', () => {
  const king = being('Test King', 'Human', '2/2', 'When this creature enters, mill three cards, then you may put an artifact or land card from among the milled cards into your hand.');
  const run = (top: CardSpec[], yes = true): PlayTable => {
    const t = playTable({ libraries: [[...top, basic('Swamp')], []], hands: [[king], []] });
    t.cast(0, 'Test King', both(say(yes), take('Island')));
    return t;
  };
  it('is not asked when none of them is one: everybody sees that', () => {
    const t = run([ox('A'), ox('B'), ox('C')]);
    expect([questions(t), hand(t), yard(t).sort()]).toStrictEqual([[], [], ['A', 'B', 'C']]);
  });
  it('is asked when one is, and may be declined', () => {
    const t = run([ox('A'), basic('Island'), ox('C')]);
    expect([questions(t).length, hand(t), yard(t).sort()]).toStrictEqual([1, ['Island'], ['A', 'C']]);
    expect(hand(run([ox('A'), basic('Island'), ox('C')], false))).toStrictEqual([]);
  });
});

describe('a choice among revealed cards says what the chosen one is for (CR 608.2d)', () => {
  const cry = readCard('Test Cry', 'Sorcery', '{0}', 'Reveal the top six cards of your library. You may put a permanent card from among them onto the battlefield with an indestructible counter on it. You may put a permanent card from among them into your hand. Put the rest into your graveyard.');
  it('to the battlefield, then to the hand', () => {
    const t = playTable({ libraries: [['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => ox(n)), []], hands: [[cry], []] });
    const order = ['A', 'B'];
    t.cast(0, 'Test Cry', (p, x) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? take(order.shift() ?? '')(p, x) : undefined));
    expect(choices(t).filter((c) => c.startsWith('Choose'))).toStrictEqual(['Choose up to 1 of these to put onto the battlefield.', 'Choose up to 1 of these to put into your hand.']);
    expect([board(t), hand(t), yard(t).sort()]).toStrictEqual([['A'], ['B'], ['C', 'D', 'E', 'F', 'Test Cry']]);
  });
});

describe('two instances of replicate or squad are paid separately, and each counts its own payments (CR 702.56b, 702.157b)', () => {
  const first = being('Test Borg', 'Borg', '1/1', 'Artifact spells you cast have replicate {2}{U}.');
  const second = being('Test Drone', 'Borg', '1/1', 'Artifact spells you cast have replicate {1}{R}.');
  const run = (paid: number[], givers = [first, second]): { t: PlayTable; asked: string[]; changes: string[] } => {
    const t = playTable({ libraries: lands(2), hands: [[thing('Test Cog', 'Artifact', 'When this artifact enters, you gain 1 life.', '{1}')], []], battlefield: [givers, []] });
    const asked: string[] = [];
    const changes: string[] = [];
    t.cast(0, 'Test Cog', (p) => {
      if (p.body.k === 'pay') changes.push(...(p.body.changes ?? []));
      if (p.body.k !== 'chooseNumber') return undefined;
      asked.push(p.body.text);
      return { k: 'chooseNumber', n: paid[asked.length - 1] ?? 0 };
    });
    return { t, asked, changes };
  };
  const cogs = (t: PlayTable): number => board(t).filter((n) => n === 'Test Cog').length;
  it('both are asked for, and once each makes two copies, not four', () => {
    const { t, asked, changes } = run([1, 1]);
    expect(asked).toStrictEqual(['Replicate: how many times do you pay an additional {2}{U} for Test Cog?', 'Replicate: how many times do you pay an additional {1}{R} for Test Cog?']);
    expect(changes).toStrictEqual(['replicate: {2}{U} more, 1 time', 'replicate: {1}{R} more, 1 time']);
    expect(cogs(t)).toBe(3);
  });
  it('one of them paid makes that many copies only, whichever it is', () => {
    expect([cogs(run([0, 2]).t), cogs(run([1, 0]).t), cogs(run([0, 0]).t)]).toStrictEqual([3, 2, 1]);
  });
  it('with a single instance nothing changes', () => {
    const { t, asked } = run([2], [first]);
    expect([asked.length, cogs(t)]).toStrictEqual([1, 3]);
  });
  it('squad: each instance makes tokens for its own payments', () => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Trooper', 'Soldier', '1/1', 'Squad {1}\nSquad {2}', '{1}')], []] });
    const n = [2, 1];
    t.cast(0, 'Test Trooper', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: n.shift() ?? 0 } : undefined));
    expect(board(t).length).toBe(4);
  });
});

describe('devour: what enters with it cannot be devoured (CR 614.13a)', () => {
  const maw = being('Test Maw', 'Fungus', '4/4', 'Devour 2');
  const back = spell('Test Dawn', 'Return all creature cards from your graveyard to the battlefield.');
  it('two creatures returned together: only what was there before is offered', () => {
    const t = playTable({ libraries: lands(2), hands: [[back], []], graveyards: [[maw, ox('New')], []], battlefield: [[ox('Old')], []] });
    const offered: string[][] = [];
    t.cast(0, 'Test Dawn', (p, x) => { if (p.body.k !== 'chooseObjects') return undefined; offered.push(x.names(p.body.from)); return { k: 'chooseObjects', objs: p.body.from }; });
    expect([offered, board(t), chars(t.sc.state, t.sc.lib, t.sc.id('Test Maw')).power]).toStrictEqual([[['Old']], ['New', 'Test Maw'], 6]);
  });
  it('with nothing else there it is not asked', () => {
    const t = playTable({ libraries: lands(2), hands: [[back], []], graveyards: [[maw, ox('New')], []] });
    t.cast(0, 'Test Dawn');
    expect([choices(t), board(t)]).toStrictEqual([[], ['New', 'Test Maw']]);
  });
  it('two token copies of it made together do not devour each other', () => {
    const twins = readCard('Test Twins', 'Sorcery', '{0}', "Create two tokens that are copies of target creature.");
    const t = playTable({ libraries: lands(2), hands: [[twins], []], battlefield: [[maw, ox('Old')], []] });
    const offered: string[][] = [];
    t.cast(0, 'Test Twins', (p, x) => { if (p.body.k === 'targets') return aimAt(['Test Maw'])(p, x); if (p.body.k !== 'chooseObjects') return undefined; offered.push(x.names(p.body.from).sort()); return { k: 'chooseObjects', objs: [] }; });
    expect([offered, board(t).length]).toStrictEqual([[['Old', 'Test Maw'], ['Old', 'Test Maw']], 4]);
  });
});

describe('devoured as it enters: neither sees the other (CR 603.6a, 603.10a)', () => {
  const run = (text: string, eat: boolean): PlayTable => {
    const maw = being('Test Maw', 'Fungus', '4/4', 'Devour 1' + text, '{3}');
    const t = playTable({ libraries: lands(2), hands: [[maw], []], battlefield: [[being('Test Greeter', 'Elf', '1/1', 'Whenever another creature enters, you gain 1 life.')], [being('Test Onlooker', 'Elf', '1/1', 'Whenever a creature enters, you gain 1 life.\nWhenever another creature dies, you gain 10 life.')]] });
    t.cast(0, 'Test Maw', eat ? take('Test Greeter') : undefined);
    return t;
  };
  it('a devoured creature was gone before it could see the other enter', () => {
    expect([lives(run('', true)), lives(run('', false))]).toStrictEqual([[40, 51], [41, 41]]);
  });
  it('the devourer was not there to see it die, and sees the next one', () => {
    const t = run('\nWhenever another creature dies, you gain 100 life.', true);
    expect(lives(t)).toStrictEqual([40, 51]);
    const two = playTable({ libraries: lands(2), hands: [[doom], []], battlefield: [[being('Test Maw', 'Fungus', '4/4', 'Devour 1\nWhenever another creature dies, you gain 100 life.'), ox()], []] });
    two.cast(0, 'Test Doom', aimAt(['Test Ox']));
    expect(lives(two)).toStrictEqual([140, 40]);
  });
});

describe('"each opponent may ...; for each opponent who doesn\'t ..." asked of a single opponent (CR 608.2d)', () => {
  const dream = being('Test Dream', 'Nightmare', '3/3', "At the beginning of your end step, you may sacrifice an artifact, creature, enchantment, land, or planeswalker. If you do, each opponent may sacrifice a permanent of their choice that shares a card type with it. For each opponent who doesn't, that player loses 2 life and you draw a card.");
  const run = (players: number, yes: boolean): PlayTable => {
    const t = playTable({ players, libraries: lands(players), battlefield: [[dream, ox('Mine')], ...Array.from({ length: players - 1 }, (_x, i) => [ox('Theirs ' + (i + 1))])] });
    until(t, 'end', both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 0 || yes } : undefined), take('Mine')));
    return t;
  };
  it('the question is the same as for one of several, and says what a no costs', () => {
    const said = (t: PlayTable): string | undefined => questions(t)[1];
    expect(said(run(2, false))).toBe('You may: sacrifice a permanent that shares a card type with the sacrificed permanent. If you do not: lose 2 life, and Seat 1 draws a card.');
    expect(said(run(2, false))).toBe(said(run(3, false)));
  });
  it('and both answers do what they say', () => {
    const no = run(2, false);
    const yes = run(2, true);
    expect([lives(no), hand(no).length, board(no)]).toStrictEqual([[40, 38], 1, ['Test Dream', 'Theirs 1']]);
    expect([lives(yes), hand(yes).length, board(yes)]).toStrictEqual([[40, 40], 0, ['Test Dream']]);
  });
});

describe('the exert question says what it costs and what it gives (CR 701.43a, 701.43d)', () => {
  const brute = being('Test Brute', 'Beast', '3/3', 'You may exert this creature as it attacks. When you do, it gets +2/+0 until end of turn.');
  const plain = being('Test Zealot', 'Human', '2/2', 'You may exert this creature as it attacks.');
  it('for each attacker by name, and nothing for one that gains nothing by itself', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[brute, plain], []] });
    fight(t, [['Test Brute', 1], ['Test Zealot', 1]], [], (p) => (p.title === 'choosing which attackers to exert' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    expect(choices(t)[0]).toBe("Exert which of these attackers? Each one doesn't untap during your next untap step. Test Brute: when you do, it gets +2/+0 until end of turn.");
    expect(lives(t)).toStrictEqual([40, 33]);
  });
  it('two of one name are said once', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[brute, brute], []] });
    const ids = t.sc.state.zones.battlefield.slice();
    advance(t, (s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const p = t.sc.state.pending?.prompts[0];
    t.d.act(0, { t: 'answer', prompt: p?.id ?? '', answer: { k: 'attackers', attacks: ids.map((id) => ({ id, target: { player: 1 } })) } });
    const q = t.sc.state.pending?.prompts[0]?.body;
    expect(q?.k === 'chooseObjects' ? q.text.match(/Test Brute:/g)?.length : null).toBe(1);
  });
});

describe('paying for a harmonize cast: the prompt says what the tapped creature took off (CR 702.180a, 601.2f)', () => {
  const song = readCard('Test Song', 'Sorcery', '{G}', 'You gain 3 life.\nHarmonize {4}{G}');
  const run = (helper: string | null, power = 2): string[] => {
    const t = playTable({ libraries: lands(2), graveyards: [[song], []], battlefield: [[ox('Test Ox', power)], []] });
    const changes: string[] = [];
    t.cast(0, 'Test Song', (p, x) => { if (p.body.k === 'pay') changes.push(...(p.body.changes ?? [])); return p.body.k === 'chooseObjects' ? take(helper ?? '')(p, x) : undefined; });
    expect(t.life(0)).toBe(43);
    return changes.filter((c) => c.includes('less'));
  };
  it('with one tapped, and nothing with none', () => {
    expect([run('Test Ox'), run(null)]).toStrictEqual([['{2} less (Test Ox tapped)'], []]);
  });
  it('no more than the generic mana there was', () => {
    expect(run('Test Ox', 7)).toStrictEqual(['{4} less (Test Ox tapped)']);
  });
});

describe('the words of an ability a token or another permanent was given name it (CR 201.5)', () => {
  /** Every text any seat or a spectator is sent now, and the log. */
  const raw = (t: PlayTable): string[] => JSON.stringify([
    [0, 1, null].map((seat) => { const { myActions, battlefield, stack, myPrompt } = viewFor(t.sc.state, t.sc.lib, seat); return [myActions, battlefield, stack, myPrompt]; }),
    legalActions(t.sc.state, t.sc.lib, 0), t.sc.state.events.map((e) => logLine(t.sc.state, t.sc.lib, e, ['Ann', 'Ben'])),
  ]).match(/.{0,30}~.{0,20}/g) ?? [];
  it('a token: on the battlefield, in the menu, on the stack and in the log', () => {
    const hatch = readCard('Test Hatch', 'Sorcery', '{0}', 'Create a 1/1 green Snake creature token with "{T}, Sacrifice this token: Draw a card."');
    const t = playTable({ libraries: lands(2), hands: [[hatch], []] });
    t.cast(0, 'Test Hatch');
    until(t, 'upkeep'); until(t, 'main1'); until(t, 'upkeep'); until(t, 'main1');
    expect(raw(t)).toStrictEqual([]);
    expect(legalActions(t.sc.state, t.sc.lib, 0).map((h) => h.label)).toContain('{T}, Sacrifice this token: Draw a card.');
    t.d.act(0, { t: 'activate', obj: t.sc.id('Snake'), ability: 0 });
    expect(viewFor(t.sc.state, t.sc.lib, 1).stack.map((s) => s.text)).toStrictEqual(['{T}, Sacrifice Snake: Draw a card.']);
    expect(raw(t)).toStrictEqual([]);
    t.settle();
    expect(raw(t)).toStrictEqual([]);
  });
  it('a token that triggers, and what an enchantment gives a card', () => {
    const lord = thing('Test Banner', 'Enchantment', 'Creatures you control have "Whenever this creature attacks, put a +1/+1 counter on this creature."');
    const t = playTable({ libraries: lands(2), battlefield: [[ox(), lord], []] });
    expect(raw(t)).toStrictEqual([]);
    const texts = viewFor(t.sc.state, t.sc.lib, 1).battlefield.flatMap((o) => o.rules?.abilities.map((a) => a.text) ?? []);
    expect(texts).toContain('Whenever this creature attacks, put a +1/+1 counter on this creature.');
    fight(t, [['Test Ox', 1]]);
    expect(raw(t)).toStrictEqual([]);
    expect(lives(t)).toStrictEqual([40, 37]);
  });
});

describe('a search taken through each step and a cast called off tell nobody what they may not know (CR 400.2, 701.23)', () => {
  const SECRET = ['Hid Isle', 'Hid Ox', 'Hid Next', 'Hid Card'];
  /** What each other seat and a spectator are sent, but for the ids. */
  const leaks = (t: PlayTable, allowed: readonly string[] = []): string[] => [1, 2, null].flatMap((seat) => {
    const all = JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events), t.sc.state.events.map((e) => logLine(t.sc.state, t.sc.lib, e, ['Ann', 'Ben', 'Cat']))]);
    return SECRET.filter((n) => !allowed.includes(n) && all.includes(n)).map((n) => String(seat) + ' ' + n);
  });
  const works = thing('Test Works', 'Artifact', 'This artifact enters with two charge counters on it.\n{T}, Remove a counter from this artifact: Choose one —\n• Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.\n• Draw a card.');
  const table = (top: CardSpec): PlayTable => playTable({ players: 3, libraries: [[top, ox('Hid Next')], [], []], hands: [[works, ox('Hid Card')], [], []] });
  it('found, not found and declined look the same to the others until the card is there', () => {
    for (const fits of [true, false]) {
      const t = table(fits ? readCard('Hid Isle', 'Basic Land — Island', '', '') : ox('Hid Ox'));
      t.cast(0, 'Test Works');
      const seen = (): string[] => [1, 2, null].map((s) => JSON.stringify({ ...viewFor(t.sc.state, t.sc.lib, s), v: 0 }));
      const before = seen();
      const act = { t: 'activate' as const, obj: t.sc.id('Test Works'), ability: chars(t.sc.state, t.sc.lib, t.sc.id('Test Works')).abilities.findIndex((a) => a.ir.kind === 'activated') };
      t.d.act(0, act);
      expect(leaks(t)).toStrictEqual([]);
      t.d.act(0, { t: 'cancel' });
      expect(seen()).toStrictEqual(before);
      t.d.act(0, act);
      const waits: boolean[] = [];
      t.settle((p) => {
        expect(leaks(t)).toStrictEqual([]);
        if (p.body.k === 'modes') return { k: 'modes', modes: [0] };
        if (t.sc.state.zones.stack.length > 0 && p.seat === 0) waits.push(viewFor(t.sc.state, t.sc.lib, 1).waiting.some((w) => w.seat === 0));
        return undefined;
      });
      expect(waits).toStrictEqual([true]);
      expect(leaks(t, ['Hid Isle'])).toStrictEqual([]);
    }
  });
});
