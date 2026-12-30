// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the fourth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { decide, newMemory } from './bot/index.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, token, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text: string): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
/** The place of the activated ability of that permanent whose text has these words. */
const abilityOf = (t: PlayTable, name: string, words: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.span.text.includes(words));
const use = (t: PlayTable, seat: number, name: string, words: string, choose?: Chooser): void => { t.activate(seat, name, abilityOf(t, name, words), choose); };
const lives = (t: PlayTable): number[] => [t.life(0), t.life(1)];

describe('"its controller" and "its power" of a token that has left (CR 111.7, 608.2h)', () => {
  const theirs = { token: token('Test Calf', 3, 3), card: ox('Test Calf', 3, 3) };
  const table = (text: string, kind: 'token' | 'card'): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Fall', text)], []], battlefield: [[], [theirs[kind]]] });
    t.cast(0, 'Test Fall', aimAt(['Test Calf']));
    expect(board(t).includes('Test Calf')).toBe(false);
    return t;
  };
  for (const kind of ['token', 'card'] as const) {
    it('destroyed: its controller draws, its owner draws (a ' + kind + ')', () => {
      expect(table('Destroy target creature. Its controller draws a card.', kind).hand(1).length).toBe(1);
      expect(table('Destroy target creature. Its owner draws a card.', kind).hand(1).length).toBe(1);
      expect(table('Destroy target creature. If that creature is destroyed this way, its controller draws a card.', kind).hand(1).length).toBe(1);
    });
    it('exiled and returned to a hand: the same player (a ' + kind + ')', () => {
      expect(lives(table('Exile target creature. Its controller gains life equal to its power.', kind))).toStrictEqual([40, 43]);
      expect(lives(table("Return target creature to its owner's hand. Its controller loses 2 life.", kind))).toStrictEqual([40, 38]);
      expect(lives(table('Destroy target creature. You gain life equal to its toughness.', kind))).toStrictEqual([43, 40]);
    });
  }
  it('sacrificed: its toughness is the one it had', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Rite', 'Sacrifice a creature. You gain life equal to its toughness.')], []], battlefield: [[theirs.token], []] });
    t.cast(0, 'Test Rite');
    expect([board(t), lives(t), t.asked.some((p) => p.body.k === 'resolveByHand')]).toStrictEqual([[], [43, 40], false]);
  });
  it('one that was not destroyed is destroyed for nobody', () => {
    const steel = being('Test Slab', 'Golem', '1/1', 'Indestructible');
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Fall', 'Destroy target creature. If that creature is destroyed this way, its controller draws a card.')], []], battlefield: [[], [steel]] });
    t.cast(0, 'Test Fall', aimAt(['Test Slab']));
    expect([board(t), t.hand(1).length]).toStrictEqual([['Test Slab'], 0]);
  });
});

describe('a cost paid with a card "exiled with" the source (CR 607.2a, 118.3)', () => {
  const den = being('Test Den', 'Spider', '2/4', "When ~ enters, exile target creature card from a graveyard.\n{1}, Put a creature card exiled with ~ into its owner's graveyard: Draw a card.");
  const table = (graves: CardSpec[], exile: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[den], []], battlefield: [Array.from({ length: 4 }, () => basic('Swamp')), []], graveyards: [[], graves], exile: [exile, []] });
    t.cast(0, 'Test Den', aimAt(['Test Prey']));
    return t;
  };
  it('only that card is offered and taken, not another creature card in exile', () => {
    const t = table([ox('Test Prey')], [ox('Test Stray')]);
    use(t, 0, 'Test Den', 'Draw a card');
    expect([exiled(t), yard(t, 1), t.hand(0).length]).toStrictEqual([['Test Stray'], ['Test Prey'], 1]);
  });
  it('with none of its own left the cost cannot be paid', () => {
    const t = table([], [ox('Test Stray')]);
    const at = abilityOf(t, 'Test Den', 'Draw a card');
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Den'), ability: at });
    const asked = t.sc.state.pending?.prompts[0];
    expect(asked?.body.k === 'pay' && asked.body.plan === null).toBe(true);
    expect(t.d.refuse(0, { t: 'answer', prompt: asked?.id ?? '', answer: { k: 'pay', plan: { taps: [], fromPool: [], life: 0, x: null } } })).not.toBe('');
    expect(exiled(t)).toStrictEqual(['Test Stray']);
  });
});

describe('a creature that has left before it connives or explores still does (CR 701.50b, 701.44c)', () => {
  const den = (act: string): CardSpec => readCard('Test Plot', 'Enchantment', '{1}', 'Whenever a creature you control ' + act + ', you gain 1 life.');
  const table = (act: string, own: string, kill: boolean, seat = 0): PlayTable => {
    const t = playTable({ libraries: [[ox('Test Top'), ox('Test Next')], lands(1)[0] ?? []], hands: [[being('Test Spy', 'Rogue', '2/2', own), spell('Test Fall', 'Destroy target creature.'), basic('Swamp')], []], battlefield: seat === 0 ? [[den(act)], []] : [[], [den(act)]] });
    t.put(0, 'Test Spy');
    t.d.pass(0);
    t.d.pass(1);
    if (kill) t.put(0, 'Test Fall', aimAt(['Test Spy']));
    t.settle();
    expect(board(t).includes('Test Spy')).toBe(!kill);
    return t;
  };
  for (const [act, own] of [['connives', 'When ~ enters, it connives.'], ['explores', 'When ~ enters, it explores.']] as const) {
    it('"whenever a creature you control ' + act + '" sees it, once, dead or alive', () => {
      expect([lives(table(act, own, false)), lives(table(act, own, true))]).toStrictEqual([[41, 40], [41, 40]]);
    });
    it('and not when an opponent controlled it (' + act + ')', () => {
      expect(lives(table(act, own, true, 1))).toStrictEqual([40, 40]);
    });
    it('its own ability is gone with it (' + act + ', CR 603.6)', () => {
      const says = own + '\nWhenever ~ ' + act + ', you gain 5 life.';
      expect([lives(table(act, says, false)), lives(table(act, says, true))]).toStrictEqual([[46, 40], [41, 40]]);
    });
  }
  it('"put a +1/+1 counter on it" finds nothing to put it on', () => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Spy', 'Rogue', '2/2', 'When ~ enters, it connives.'), spell('Test Fall', 'Destroy target creature.')], []], battlefield: [[readCard('Test Plot', 'Enchantment', '{1}', 'Whenever a creature you control connives, put a +1/+1 counter on it.')], []] });
    t.put(0, 'Test Spy');
    t.d.pass(0);
    t.d.pass(1);
    t.put(0, 'Test Fall', aimAt(['Test Spy']));
    t.settle();
    const dead = t.sc.state.objects[t.sc.id('Test Spy')];
    expect([dead?.zone, dead?.counters]).toStrictEqual(['graveyard', {}]);
  });
});

describe('a suspended card may be cast when its last time counter comes off, and need not be (CR 702.62a)', () => {
  const drake = (): CardSpec => readCard('Test Drake', 'Creature — Drake', '{4}{U}', 'Flying\nSuspend 1—{U}', '3/3');
  const table = (choose?: Chooser): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[drake()], []], battlefield: [[basic('Island')], []] });
    t.activate(0, 'Test Drake', chars(t.sc.state, t.sc.lib, t.sc.id('Test Drake')).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.special?.k === 'suspend'));
    advance(t, mainOf(0, t.sc.state.turn.number), choose);
    return t;
  };
  const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.seat + ': ' + p.body.text] : []));
  it('its owner is asked; yes casts it, and it has haste', () => {
    const t = table(say(true));
    expect(questions(t)).toStrictEqual(['0: Cast Test Drake without paying its mana cost?']);
    expect([board(t).includes('Test Drake'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Drake')).keywords.includes('haste')]).toStrictEqual([true, true]);
  });
  it('no leaves it in exile for good, and nobody is asked again', () => {
    const t = table(say(false));
    expect([exiled(t), board(t)]).toStrictEqual([['Test Drake'], ['Island']]);
    advance(t, mainOf(0, t.sc.state.turn.number));
    expect([exiled(t), questions(t).length]).toStrictEqual([['Test Drake'], 1]);
  });
  it('of an owner who does not answer it is cast', () => expect(board(table()).includes('Test Drake')).toBe(true));
});

describe('"at the beginning of your next end step, sacrifice it unless you pay" (CR 603.7c, 118.12a)', () => {
  const twin = readCard('Test Mirror', 'Enchantment', '{1}', "Whenever you sacrifice a nontoken creature, create a token that's a copy of it. The token gains haste until end of turn. At the beginning of your next end step, sacrifice it unless you pay {1}.");
  const table = (names: string[], more: CardSpec[] = []): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[...names.map((_n, i) => spell('Test Rite ' + i, 'Sacrifice a nontoken creature.')), ...more], []], battlefield: [[twin, basic('Forest'), ...names.map((n) => ox(n))], []] });
    names.forEach((n, i) => t.cast(0, 'Test Rite ' + i, (p) => (p.body.k === 'chooseObjects' ? pick(n)(p, t) : undefined)));
    return t;
  };
  const end = (t: PlayTable, choose?: Chooser): string[] => {
    const from = t.asked.length;
    advance(t, (s) => s.turn.active === 1, choose);
    return t.asked.slice(from).flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : p.body.k === 'orderTriggers' ? p.body.items.map((x) => x.text) : []));
  };
  it('the question says what happens otherwise, and to which', () => {
    const t = table(['Test Calf']);
    expect(end(t, say(true))).toStrictEqual(['Pay {1}? If you do not: sacrifice it (Test Calf).']);
    expect(board(t)).toContain('Test Calf');
  });
  it('two of them can be told apart when they are ordered', () => {
    const t = table(['Test Calf', 'Test Lamb']);
    const said = end(t);
    expect(said.filter((x) => x.includes('unless') || x.includes('(Test Calf)')).length).toBeGreaterThan(0);
    expect([said.some((x) => x.includes('Test Calf')), said.some((x) => x.includes('Test Lamb')), new Set(said).size]).toStrictEqual([true, true, said.length]);
  });
  it('the computer player pays rather than give it up', () => {
    const t = table(['Test Calf']);
    const own = (): undefined => undefined;
    const said = end(t, (p, x) => {
      const move = p.body.k === 'yesNo' ? decide(viewFor(x.sc.state, x.sc.lib, 0), newMemory(), { level: 'steady', own, dice: () => 0.5 }) : null;
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect([said.length, board(t).includes('Test Calf')]).toStrictEqual([1, true]);
  });
  it('nobody is asked to pay for a token that has gone', () => {
    const t = table(['Test Calf'], [spell('Test Fall', 'Destroy target creature.')]);
    const token = t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Test Calf') ?? '';
    t.cast(0, 'Test Fall', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: token }]] } : undefined));
    expect(board(t)).not.toContain('Test Calf');
    expect(end(t, say(true))).toStrictEqual([]);
  });
});

describe('"reveal the top card of your library. If it\'s a land card, you may put it onto the battlefield tapped"', () => {
  const guide = being('Test Guide', 'Scout', '2/2', "When ~ enters, reveal the top card of your library. If it's a land card, you may put it onto the battlefield tapped. Otherwise, draw a card.");
  it('the question names that card: it is no choice among several (CR 608.2d)', () => {
    const t = playTable({ libraries: [[basic('Swamp', 'Test Bog'), basic('Plains')], lands(1)[0] ?? []], hands: [[guide], []] });
    t.cast(0, 'Test Guide', say(true));
    expect(t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []))).toStrictEqual(['You may: put Test Bog onto the battlefield under your control tapped']);
    expect(board(t)).toContain('Test Bog');
  });
});
