// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: the seventeenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const questions = (t: PlayTable): [number, string][] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [[p.seat, p.body.text] as [number, string]] : []));
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const doom = spell('Doom', 'Destroy target permanent.');

describe('a whole hand can be discarded also when it holds no card (CR 118.5, 608.2d)', () => {
  const cast = (words: string, more: { hands?: CardSpec[][]; choose?: Chooser } = {}): PlayTable => {
    const hands = more.hands ?? [[], [], []];
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[spell('Order', words), ...hands[0] ?? []], hands[1] ?? [], hands[2] ?? []] });
    t.cast(0, 'Test Order', more.choose ?? say(true));
    return t;
  };
  const wheel = 'Each player may discard their hand and draw five cards. Then ~ deals 5 damage to each opponent who discarded their hand this way.';
  it('each player is asked, and who said yes counts as having discarded it', () => {
    const t = cast(wheel, { hands: [[], [], [ox('Ox')]] });
    expect(questions(t).map(([seat]) => seat)).toStrictEqual([0, 1, 2]);
    expect([lives(t), [0, 1, 2].map((s) => t.hand(s).length)]).toStrictEqual([[40, 35, 35], [5, 5, 5]]);
  });
  it('and who said no does not', () => {
    const t = cast(wheel, { choose: (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 2 } : undefined) });
    expect([lives(t), [0, 1, 2].map((s) => t.hand(s).length)]).toStrictEqual([[40, 40, 35], [0, 0, 5]]);
  });
  it('"if you do", "when you do" and "if you don\'t" follow the answer', () => {
    expect(cast('You may discard your hand. If you do, draw three cards.').hand(0)).toHaveLength(3);
    expect(cast('You may discard your hand. If you do, draw three cards.', { choose: say(false) }).hand(0)).toHaveLength(0);
    expect(lives(cast('You may discard your hand. When you do, ~ deals 3 damage to any target.', { choose: both(say(true), aimAt([1])) }))).toStrictEqual([40, 37, 40]);
    const dont = "Each opponent may discard their hand. Each opponent who doesn't loses 5 life.";
    expect([lives(cast(dont)), lives(cast(dont, { choose: say(false) }))]).toStrictEqual([[40, 40, 40], [40, 35, 35]]);
  });
  it('told to, a player does it and "if you do" holds', () => {
    expect(cast('Discard your hand. If you do, draw three cards.').hand(0)).toHaveLength(3);
  });
  it('a card of an empty hand still cannot be discarded (CR 609.3)', () => {
    const t = cast('You may discard a card. If you do, draw three cards.');
    expect([questions(t), t.hand(0).length]).toStrictEqual([[], 0]);
    const each = cast("Each opponent may discard a card. Each opponent who doesn't loses 5 life.", { hands: [[], [ox('Ox')], []] });
    expect([questions(each).map(([seat]) => seat), lives(each)]).toStrictEqual([[1], [40, 40, 35]]);
    expect(cast('Discard a card. If you do, draw three cards.').hand(0)).toHaveLength(0);
  });
});

const kinds = (t: PlayTable): string[] => t.asked.map((p) => p.body.k);

describe('a creature that is to deal damage has gone: none is dealt, and nobody is told to do it by hand (CR 608.2b)', () => {
  const bite = (words: string, kill: string | null): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Bite', words), doom], []], battlefield: [[ox('Ox', 3, 3)], [ox('Elk', 5, 5)]] });
    t.put(0, 'Test Bite', aimAt(['Test Ox'], ['Test Elk']));
    if (kill !== null) t.cast(0, 'Test Doom', aimAt([kill]));
    else t.settle();
    return t;
  };
  const outcome = (t: PlayTable): unknown[] => [t.sc.find('Test Elk').damage, t.hand(0).length, kinds(t).includes('resolveByHand')];
  it('said of the target itself, or as "it" and "that creature" after another instruction', () => {
    for (const words of [
      "Target creature you control deals damage equal to its power to target creature you don't control. Draw a card.",
      "Target creature you control deals 3 damage to target creature you don't control. Draw a card.",
      "Target creature you control gets +0/+1 until end of turn. It deals damage equal to its power to target creature you don't control. Draw a card.",
    ]) {
      expect(outcome(bite(words, 'Test Ox')), words).toStrictEqual([0, 1, false]);
      expect(outcome(bite(words, null)), words).toStrictEqual([3, 2, false]);
    }
  });
  it('and "excess damage dealt this way" is none', () => {
    const words = "Target creature you control deals damage equal to its power to target creature you don't control. If excess damage was dealt this way, draw a card.";
    expect(outcome(bite(words, 'Test Ox'))).toStrictEqual([0, 0, false]);
  });
});

describe('"put a +1/+1 counter on ~. When you do, ...": not when ~ has gone (CR 603.12)', () => {
  const jaw = (words: string, goes: boolean): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Calf', 1, 1), doom], []], battlefield: [[being('Jaw', 'Shark', '2/2', 'Whenever another creature you control enters, ' + words), ox('Elk')], []] });
    t.put(0, 'Test Calf');
    while (t.sc.all('Test Calf', { zone: 'battlefield' }).length === 0) t.d.pass(t.sc.state.turn.priority as number);
    if (goes) t.cast(0, 'Test Doom', aimAt(['Test Jaw']));
    else t.settle(both(say(true), aimAt(['Test Elk'])));
    return t;
  };
  const words = 'put a +1/+1 counter on Test Jaw. When you do, tap target creature.';
  it('no counter was put, so nothing follows', () => {
    const t = jaw(words, true);
    expect([zoneOf(t, 'Test Jaw'), kinds(t), t.sc.find('Test Elk').status.tapped]).toStrictEqual(['graveyard', ['targets'], false]);
  });
  it('with ~ there it does', () => {
    const t = jaw(words, false);
    expect([countersOf(t, 'Test Jaw'), t.sc.find('Test Elk').status.tapped]).toStrictEqual([1, true]);
  });
  it('a counter on some creature you control is still put when ~ has gone', () => {
    const t = jaw('put a +1/+1 counter on a creature you control. When you do, you gain 3 life.', true);
    expect(lives(t)).toStrictEqual([43, 40]);
  });
});

describe('"you may have ~ become an artifact creature": not asked when ~ has gone (CR 608.2d)', () => {
  const car = (words: string, goes: boolean): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Calf', 1, 1), doom], []], battlefield: [[readCard('Test Car', 'Artifact — Vehicle', '{2}', 'Whenever another creature you control enters, you may have Test Car ' + words, '3/3')], []] });
    t.put(0, 'Test Calf');
    while (t.sc.all('Test Calf', { zone: 'battlefield' }).length === 0) t.d.pass(t.sc.state.turn.priority as number);
    if (goes) t.cast(0, 'Test Doom', aimAt(['Test Car']));
    else t.settle(say(true));
    return t;
  };
  const turn = 'become an artifact creature until end of turn.';
  it('there it is asked, in the words of the offer, and becomes one', () => {
    const t = car(turn, false);
    expect(questions(t)).toStrictEqual([[0, 'You may: have Test Car become an artifact creature in addition to its other types until end of turn']]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Car')).types).toContain('creature');
  });
  it('gone, nobody is asked, and "if you do" does not hold', () => {
    expect(questions(car(turn, true))).toStrictEqual([]);
    for (const words of ['gain flying until end of turn. If you do, you gain 3 life.', 'get +1/+1 until end of turn. If you do, you gain 3 life.', 'become an artifact creature until end of turn. If you do, you gain 3 life.']) {
      const [gone, there] = [car(words, true), car(words, false)];
      expect([questions(gone), lives(gone)[0], questions(there).length, lives(there)[0]], words).toStrictEqual([[], 40, 1, 43]);
    }
  });
});

describe('"you may cast a spell from your hand without paying its mana cost" with none that can be cast (CR 400.2, 701.20e)', () => {
  const lore = (words: string): CardSpec => readCard('Test Lore', 'Sorcery', '{5}{G}', words);
  const cheap = 'You may cast a spell with mana value 2 or less from your hand without paying its mana cost.';
  const giant = readCard('Test Giant', 'Creature — Giant', '{5}', '', '5/5');
  /** What seat 1, seat 2 and a spectator have been sent, step by step, until the question is open and after a no. */
  const run = (words: string, hand: CardSpec[]) => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[lore(words), ...hand], [], []] });
    const heard: string[][] = [[], [], []];
    const { act } = t.d;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      [1, 2, null].forEach((v, i) => heard[i]?.push(JSON.stringify([viewFor(r.state, t.sc.lib, v), eventsFor(r.state, t.sc.lib, v, r.events)])));
      return r;
    };
    t.put(0, 'Test Lore');
    while (!t.sc.state.pending && t.sc.state.zones.stack.length > 0) t.d.pass(t.sc.state.turn.priority as number);
    const prompt = t.sc.state.pending?.prompts[0];
    t.settle();
    return { t, prompt, heard };
  };
  it('the player is told, and every other seat and a spectator see the same as when one can be', () => {
    const none = run(cheap, [giant]);
    const one = run(cheap, [ox('Ox')]);
    expect(none.prompt).toMatchObject({ seat: 0, private: true, body: { k: 'chooseObjects', from: [], max: 0, text: 'No card in your hand can be cast this way.' } });
    expect(one.prompt).toMatchObject({ seat: 0, private: true, body: { k: 'chooseObjects', max: 1 } });
    expect(none.heard).toStrictEqual(one.heard);
    expect(none.heard.join()).not.toContain('Test Giant');
    expect(one.heard.join()).not.toContain('Test Ox');
    expect([none.t.names(none.t.hand(0)), none.t.sc.state.zones.stack]).toStrictEqual([['Test Giant'], []]);
  });
  it('an empty hand hides nothing, and neither does a graveyard: nothing is asked', () => {
    expect(run(cheap, []).prompt).toBeUndefined();
    expect(run('You may cast an instant or sorcery spell from your graveyard without paying its mana cost.', [giant]).prompt).toBeUndefined();
  });
});

describe('"you may attach that Equipment to target creature": which Equipment (CR 608.2d)', () => {
  const sword = (name: string): CardSpec => readCard(name, 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {2}');
  const hammer = (words: string): CardSpec => readCard('Test Hammer', 'Artifact — Equipment', '{4}', words + '\nEquip {4}');
  it('is said, of two that entered together, so that one can be attached and the other not', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Forge', 'Return all artifact cards from your graveyard to the battlefield.')], []], graveyards: [[sword('Test Blade'), sword('Test Shield')], []], battlefield: [[hammer('Whenever Test Hammer or another Equipment you control enters, you may attach that Equipment to target creature you control.'), ox('Ox')], []] });
    t.cast(0, 'Test Forge', both(aimAt(['Test Ox']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.body.text.includes('Test Blade') } : undefined)));
    expect(questions(t).map(([, text]) => text).sort()).toStrictEqual(['Blade', 'Shield'].map((n) => 'You may: attach it to target creature you control (Test ' + n + ' to Test Ox)'));
    expect([t.sc.find('Test Blade').attachedTo, t.sc.find('Test Shield').attachedTo]).toStrictEqual([{ obj: t.sc.id('Test Ox') }, null]);
  });
  it('and which creature, when that is the one that entered', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Elk')], []], battlefield: [[hammer('Whenever a creature you control enters, you may attach target Equipment you control to it.'), sword('Test Blade')], []] });
    t.cast(0, 'Test Elk', both(aimAt(['Test Blade']), say(false)));
    expect(questions(t)).toStrictEqual([[0, 'You may: attach target equipment you control to it (Test Blade to Test Elk)']]);
  });
});

describe('"When the creature an opponent controls dies this turn, if you control your commander, ..." (CR 603.4, 603.7c)', () => {
  const lord = asCommander(readCard('Test Lord', 'Legendary Creature — Human', '{1}', 'Flash', '3/3'));
  /** The duel kills the Ant; the commander stands there from the start, or is cast when the duel is done and may answer what waits on the stack. */
  const duel = (there: boolean): { t: PlayTable; waiting: number } => {
    const strike = spell('Duel', 'Put a +1/+1 counter on target creature you control. Then it fights target creature an opponent controls. When the creature an opponent controls dies this turn, if you control your commander, you become the monarch.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[strike], []], battlefield: [there ? [ox('Ox', 5, 5), lord] : [ox('Ox', 5, 5)], [ox('Ant', 1, 1)]], ...(there ? {} : { command: [[lord], []] }) });
    t.put(0, 'Test Duel', aimAt(['Test Ox'], ['Test Ant']));
    while (zoneOf(t, 'Test Ant') === 'battlefield') t.d.pass(t.sc.state.turn.priority as number);
    const waiting = t.sc.state.zones.stack.length;
    if (!there) t.cast(0, 'Test Lord');
    t.settle();
    return { t, waiting };
  };
  it('with the commander there it triggers and makes the monarch', () => {
    const { t, waiting } = duel(true);
    expect([waiting, t.sc.state.monarch]).toStrictEqual([1, 0]);
  });
  it('without, it does not trigger, so a commander that comes afterwards changes nothing', () => {
    const { t, waiting } = duel(false);
    expect([zoneOf(t, 'Test Lord'), waiting, t.sc.state.monarch ?? null]).toStrictEqual(['battlefield', 0, null]);
  });
});

describe('"put X +1/+1 counters on target creature, where X is that creature\'s power": the target, not ~ (CR 608.2c)', () => {
  /** Test Seed enters as an enchantment, or as a 4/4 creature, and speaks of a 2/6. */
  const seed = (words: string, type = 'Enchantment', more: CardSpec[] = []): { size: [number | null, number | null]; damage: number } => {
    const text = 'When Test Seed enters, ' + words;
    const t = playTable({ libraries: [lands(), lands()], hands: [[type === 'Enchantment' ? thing('Seed', type, text) : being('Seed', 'Plant', '4/4', text)], []], battlefield: [[ox('Ox', 2, 6), ...more], []] });
    t.cast(0, 'Test Seed', both(say(true), aimAt(['Test Ox'])));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox'));
    return { size: [d.power, d.toughness], damage: t.sc.find('Test Ox').damage };
  };
  it('whether ~ has a power or not', () => {
    for (const type of ['Enchantment', 'Creature']) {
      expect(seed("put X +1/+1 counters on target creature, where X is that creature's power.", type)).toStrictEqual({ size: [4, 8], damage: 0 });
      expect(seed("target creature gets +X/+0 until end of turn, where X is that creature's power.", type)).toStrictEqual({ size: [4, 6], damage: 0 });
      expect(seed("Test Seed deals X damage to target creature, where X is that creature's power.", type)).toStrictEqual({ size: [2, 6], damage: 2 });
    }
  });
  it('and twice as many with an effect that doubles them, of the power it had', () => {
    const twice = thing('Twice', 'Enchantment', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on that creature instead.');
    expect(seed("put X +1/+1 counters on target creature, where X is that creature's power.", 'Enchantment', [twice]).size).toStrictEqual([6, 10]);
  });
  it('a spell that says "its power" of its target works it out too', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Rage', 'Target creature gets +X/+0 until end of turn, where X is its power.')], []], battlefield: [[ox('Ox', 2, 6)], []] });
    t.cast(0, 'Test Rage', aimAt(['Test Ox']));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power, kinds(t)]).toStrictEqual([4, ['targets']]);
  });
  it('after an event about another creature the words mean that one', () => {
    const shrine = thing('Shrine', 'Enchantment', "Whenever another creature you control enters, put X +1/+1 counters on target creature, where X is that creature's power.");
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Elk', 5, 5)], []], battlefield: [[shrine, ox('Ox', 2, 6)], []] });
    t.cast(0, 'Test Elk', aimAt(['Test Ox']));
    expect(countersOf(t, 'Test Ox')).toBe(5);
  });
});
