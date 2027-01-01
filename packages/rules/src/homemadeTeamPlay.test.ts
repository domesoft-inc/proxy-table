// Limits on blockers, "attack you if able", random damage, another player's card cast from exile,
// and cards of one's own in exile: invented cards written as text, compiled, and carried out by
// engine.apply.
import { describe, expect, it } from 'vitest';
import type { Card } from '@proxytable/shared';
import { payableWith } from './castWays.js';
import { castProblem } from './casting.js';
import { chars } from './characteristics.js';
import { waitingOn } from './engine.js';
import { compileCard, compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { fight, aimAt, both, playTable, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const understood = (c: CardSpec, text: string): CardSpec => {
  expect(readings(c), text).toStrictEqual(readings(c).map(() => 'understood'));
  if (text !== '') expect(c.extra.length, text).toBeGreaterThan(0);
  return c;
};
const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => understood(written(name, type, cost, text, pt === undefined ? {} : { pt }), text);
const among = (names: string[], c: CardSpec): CardSpec => understood({ ...c, extra: compileCard({ ...c.card, cmc: 0, printings: [] } as unknown as Card, null, { names }).faces[0]?.abilities ?? [] }, c.card.text);
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const ogre = card('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '5/5');
const filler = Array.from({ length: 10 }, (_, i) => again(bear, 'Filler ' + i));
const on = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const said = (text: string, opts: object = {}): string => compileText(text, opts).map((a) => explainAbility(a)).join(' ');
/** Goes on until this seat is asked for this, and gives the prompt. */
const until = (t: PlayTable, seat: number, k: 'attackers' | 'blockers') => {
  t.d.run((s) => s.pending?.prompts[0]?.body.k === k && s.pending.prompts[0].seat === seat, 400);
  const p = t.sc.state.pending?.prompts[0];
  if (!p) throw new Error('no ' + k + ' prompt');
  return p;
};

describe("can't be blocked by more than one creature (CR 509.1b)", () => {
  const lone = card('Test Runner', 'Creature — Elf', '{2}{G}', "Test Runner can't be blocked by more than one creature.", '4/4');
  const attackWith = (attacker: CardSpec) => {
    const t = playTable({ battlefield: [[attacker, bear], [again(bear, 'Wall One'), again(bear, 'Wall Two')]], libraries: [filler, filler] });
    const p = until(t, 0, 'attackers');
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [attacker.card.name, 'Test Bear'].map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } });
    return { t, p: until(t, 1, 'blockers') };
  };
  const block = (x: ReturnType<typeof attackWith>, name: string, blockers: string[]) =>
    x.t.sc.state && x.t.d.act.bind(x.t.d, 1, { t: 'answer', prompt: x.p.id, answer: { k: 'blockers', blocks: blockers.map((b) => ({ id: x.t.sc.id(b), attackers: [x.t.sc.id(name)] })) } });

  it('one creature may block it, two may not', () => {
    const x = attackWith(lone);
    expect(block(x, 'Test Runner', ['Wall One', 'Wall Two'])).toThrow(/more than one creature/);
    expect(block(x, 'Test Runner', ['Wall One'])).not.toThrow();
  });
  it('with menace nothing can block it', () => {
    const x = attackWith(card('Test Sneak', 'Creature — Elf', '{2}{B}', "Menace\nTest Sneak can't be blocked by more than one creature.", '4/4'));
    expect(x.p.body.k === 'blockers' && x.p.body.options.flatMap((o) => o.canBlock)).toStrictEqual([x.t.sc.id('Test Bear'), x.t.sc.id('Test Bear')]);
  });
  it('"attacking creatures you control with power 4 or greater ... this turn": only those', () => {
    const lead = card('Test Leader', 'Creature — Elf', '{2}{G}', "Whenever Test Leader attacks, attacking creatures you control with power 4 or greater can't be blocked by more than one creature this turn.", '4/4');
    const x = attackWith(lead);
    expect(block(x, 'Test Leader', ['Wall One', 'Wall Two'])).toThrow(/more than one creature/);
    expect(block(x, 'Test Bear', ['Wall One', 'Wall Two'])).not.toThrow();
  });
});

describe('"attack you this turn if able" (CR 508.1d)', () => {
  const call = card('Test Call', 'Instant', '{R}', 'Creatures your opponents control attack you this turn if able.');
  it('every creature that can must attack the player who said so, and nobody else', () => {
    const t = playTable({ players: 3, battlefield: [[bear, again(bear, 'Second Bear')], [], []], hands: [[], [call], []], libraries: [filler, filler, filler] });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Call');
    const p = until(t, 0, 'attackers');
    if (p.body.k !== 'attackers') throw new Error('attackers');
    expect(p.body.options.map((o) => o.targets)).toStrictEqual([[{ player: 1 }], [{ player: 1 }]]);
    expect([...p.body.must].sort()).toStrictEqual([t.sc.id('Test Bear'), t.sc.id('Second Bear')].sort());
  });
  it('"until your next turn ... each combat": it holds in the turns between', () => {
    const long = card('Test Dare', 'Sorcery', '{R}', 'Until your next turn, creatures your opponents control attack you each combat if able.');
    const t = playTable({ players: 3, battlefield: [[], [bear], [again(bear, 'Second Bear')]], hands: [[long], [], []], libraries: [filler, filler, filler] });
    t.cast(0, 'Test Dare');
    for (const [seat, name] of [[1, 'Test Bear'], [2, 'Second Bear']] as const) {
      const p = until(t, seat, 'attackers');
      if (p.body.k !== 'attackers') throw new Error('attackers');
      expect([p.body.must, p.body.options.map((o) => o.targets)]).toStrictEqual([[t.sc.id(name)], [[{ player: 0 }]]]);
    }
  });
});

describe('damage to a creature chosen at random', () => {
  const brawl = card('Test Brawl', 'Instant', '{R}', 'Each creature deals damage equal to its power to another creature chosen at random.');
  it('each creature hits one other, never itself', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const t = playTable({ seed, battlefield: [[card('Test Giant', 'Creature — Giant', '{4}', '', '1/9')], [card('Test Titan', 'Creature — Giant', '{4}', '', '2/9'), card('Test Golem', 'Creature — Giant', '{4}', '', '4/9')]], hands: [[brawl], []] });
      const damage = t.cast(0, 'Test Brawl').filter((e) => e.e.k === 'damage');
      expect(damage.length).toBe(3);
      const marked = (n: string): number => t.sc.state.objects[t.sc.id(n)]?.damage ?? 0;
      expect(marked('Test Giant') + marked('Test Titan') + marked('Test Golem')).toBe(7);
      expect([marked('Test Giant') & 1, marked('Test Titan') & 2, marked('Test Golem') & 4]).toStrictEqual([0, 0, 0]);
    }
  });
  it('a creature alone hits nothing', () => {
    const t = playTable({ battlefield: [[bear], []], hands: [[brawl], []] });
    t.cast(0, 'Test Brawl');
    expect(on(t)).toStrictEqual(['Test Bear']);
  });
});

describe("a card taken from another player's hand (CR 608.2d, 609.4b)", () => {
  const steal = card('Test Heist', 'Sorcery', '{B}', 'Target opponent reveals their hand. You may exile a nonland card from it. For as long as that card remains exiled, you may cast it, and mana of any type can be spent to cast it.');
  const table = (pools: string[]): PlayTable => playTable({ pools, hands: [[steal], [ogre, basic('Forest')]], libraries: [filler, filler] });
  const takeOgre: Chooser = both(aimAt([1]), (p, t) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Ogre')] } : undefined));

  it('offers only the nonland cards, and the taker casts it with any mana', () => {
    const t = table(['BUUUU', '']);
    t.cast(0, 'Test Heist', takeOgre);
    expect(t.asked.flatMap((p) => (p.seat === 0 && p.body.k === 'chooseObjects' ? [p.body.from.length, p.body.min] : []))).toStrictEqual([1, 0]);
    expect(t.sc.find('Test Ogre').zone).toBe('exile');
    t.cast(0, 'Test Ogre');
    expect([of(t, 'Test Ogre').controller, of(t, 'Test Ogre').owner, on(t)]).toStrictEqual([0, 1, ['Test Ogre']]);
  });
  it('it still costs what it costs', () => {
    const t = table(['BUUU', '']);
    t.cast(0, 'Test Heist', takeOgre);
    expect(() => t.put(0, 'Test Ogre')).toThrow();
  });
  it('its owner cannot cast it, in their own main phase either', () => {
    const t = table(['BUUUU', '']);
    t.cast(0, 'Test Heist', takeOgre);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.pending === null && waitingOn(s)[0]?.seat === 1, 200);
    expect(castProblem(t.sc.state, t.sc.lib, 1, t.sc.id('Test Ogre'), 'front')).toMatch(/from your hand/);
    expect(() => t.d.act(1, { t: 'cast', obj: t.sc.id('Test Ogre'), face: 'front' })).toThrow(/from your hand/);
  });
  it('may be declined', () => {
    const t = table(['BUUUU', '']);
    t.cast(0, 'Test Heist', aimAt([1]));
    expect(t.hand(1).length).toBe(2);
  });
});

describe('your cards in exile', () => {
  it('"put an Elf card you own from exile onto the battlefield with a finality counter on it"', () => {
    const elf = card('Test Elf', 'Creature — Elf', '{G}', '', '1/1');
    const call = card('Test Return', 'Sorcery', '{W}', 'You may put an Elf card you own from exile onto the battlefield with a finality counter on it. It gains haste until end of turn.');
    const t = playTable({ hands: [[call, elf, bear], [again(elf, 'Their Elf')]] });
    for (const n of ['Test Elf', 'Test Bear', 'Their Elf']) t.d.act(n === 'Their Elf' ? 1 : 0, { t: 'fix', op: { op: 'move', obj: t.sc.id(n), to: 'exile', pos: 'top', controller: null, tapped: false } });
    t.cast(0, 'Test Return', say(true));
    expect(on(t)).toStrictEqual(['Test Elf']);
    expect([t.sc.find('Test Elf').counters, of(t, 'Test Elf').keywords]).toStrictEqual([{ finality: 1 }, ['haste']]);
  });

  const exile = card('Test Banish', 'Instant', '{W}', 'Exile target creature.');
  const lead = (text: string): CardSpec => ({ ...card('Test Captain', 'Legendary Creature — Elf', '{G}', text, '2/2'), commander: true });
  const banished = (text: string): PlayTable => {
    const t = playTable({ battlefield: [[lead(text)], []], hands: [[exile], []] });
    t.cast(0, 'Test Banish', aimAt(['Test Captain']));
    return t;
  };
  it("a commander that can't be put into the command zone from exile stays there (CR 903.9a)", () => {
    expect(banished('Haste').sc.find('Test Captain').zone).toBe('command');
    const t = banished("When Test Captain is exiled, you lose 10 life.\nTest Captain can't be put into the command zone from exile.");
    expect(t.sc.find('Test Captain').zone).toBe('exile');
    expect(t.asked.some((p) => p.body.k === 'commanderToCommand')).toBe(false);
    expect(t.sc.state.players[0]?.life).toBe((t.sc.state.players[1]?.life ?? 0) - 10);
  });
  it('from a graveyard it may still go', () => {
    const murder = card('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
    const t = playTable({ battlefield: [[lead("Test Captain can't be put into the command zone from exile.")], []], hands: [[murder], []] });
    t.cast(0, 'Test Murder', aimAt(['Test Captain']));
    expect(t.sc.find('Test Captain').zone).toBe('command');
  });
});

describe('names, commanders and pairs in conditions', () => {
  it('"if that creature is named ..." looks at the name of the target', () => {
    const text = '{T}: Target creature gets +2/+1 until end of turn. If that creature is named Mara, the Quiet, untap it.';
    const c = among(['Mara, the Quiet'], written('Test Coach', 'Creature — Human', '{W}', text, { pt: '1/1' }));
    const mara = card('Mara, the Quiet', 'Legendary Creature — Human', '{W}', '', '1/1');
    const t = playTable({ battlefield: [[c, placed(mara, { tapped: true }), placed(bear, { tapped: true }), again(c, 'Second Coach')], []] });
    t.activate(0, 'Test Coach', 0, aimAt(['Mara, the Quiet']));
    t.activate(0, 'Second Coach', 0, aimAt(['Test Bear']));
    expect(['Mara, the Quiet', 'Test Bear'].map((n) => t.sc.find(n).status.tapped)).toStrictEqual([false, true]);
  });
  it('"if you control a commander" is any commander, and only a commander', () => {
    const cheer = card('Test Cheer', 'Sorcery', '{W}', 'You gain 1 life, then draw a card if you control a commander.');
    const drawn = (commander: boolean): number => {
      const t = playTable({ battlefield: [[{ ...bear, commander }], []], hands: [[cheer], []], libraries: [filler, filler] });
      t.cast(0, 'Test Cheer');
      return t.hand(0).length;
    };
    expect([drawn(true), drawn(false)]).toStrictEqual([1, 0]);
  });
  it('"if you control both ... as you cast this spell, you may choose all three instead"', () => {
    const rumor = card('Test Rumor', 'Sorcery', '{W}', 'Choose two —\n• You gain 1 life.\n• You gain 2 life.\n• You gain 4 life.\nIf you control both a legendary Elf and a legendary Druid as you cast this spell, you may choose all three instead.');
    const chief = (kind: string): CardSpec => card('Test ' + kind, 'Legendary Creature — ' + kind, '{G}', '', '1/1');
    const most = (...there: CardSpec[]): number => {
      const t = playTable({ battlefield: [there, []], hands: [[rumor], []] });
      t.cast(0, 'Test Rumor');
      return t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.max] : []))[0] ?? 0;
    };
    expect([most(chief('Elf')), most(chief('Elf'), chief('Druid'))]).toStrictEqual([2, 3]);
  });
});

describe('what the words before speak of', () => {
  it('"put a stun counter on each of them": every target of the sentence before', () => {
    const hold = card('Test Hold', 'Sorcery', '{U}', 'Tap up to two target creatures and put a stun counter on each of them.');
    const t = playTable({ battlefield: [[], [bear, ogre]], hands: [[hold], []] });
    t.cast(0, 'Test Hold', aimAt(['Test Bear', 'Test Ogre']));
    expect(['Test Bear', 'Test Ogre'].map((n) => t.sc.find(n).counters)).toStrictEqual([{ stun: 1 }, { stun: 1 }]);
  });
  it('"you may put one of them onto the battlefield": one of the cards the search found', () => {
    const draft = card('Test Draft', 'Sorcery', '{W}', 'Search your library for up to two Ogre cards, reveal them, put them into your hand, then shuffle. If you control a Bear, you may put one of them onto the battlefield tapped and attacking.');
    const t = playTable({ battlefield: [[bear], []], hands: [[draft, again(ogre, 'Held Ogre')], []], libraries: [[ogre, again(ogre, 'Second Ogre'), ...filler], filler] });
    t.cast(0, 'Test Draft', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k !== 'chooseObjects' ? undefined
      : { k: 'chooseObjects', objs: p.body.max === 2 ? [x.sc.id('Test Ogre'), x.sc.id('Second Ogre')] : [x.sc.id('Second Ogre')] }));
    expect(on(t)).toStrictEqual(['Test Bear', 'Second Ogre']);
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? [p.body.from.length] : []))).toStrictEqual([2]);
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Held Ogre', 'Test Ogre']);
  });
  it('"target unblocked attacking creature": not one that is blocked', () => {
    const chase = card('Test Chase', 'Instant', '{U}', "Put target unblocked attacking creature on top of its owner's library. Its owner skips their next draw step.");
    const t = playTable({ battlefield: [[bear, ogre], [again(bear, 'Wall'), basic('Island')]], hands: [[], [chase]], libraries: [filler, filler] });
    const p = until(t, 0, 'attackers');
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: ['Test Bear', 'Test Ogre'].map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } });
    const q = until(t, 1, 'blockers');
    t.d.act(1, { t: 'answer', prompt: q.id, answer: { k: 'blockers', blocks: [{ id: t.sc.id('Wall'), attackers: [t.sc.id('Test Ogre')] }] } });
    t.d.run((s) => waitingOn(s)[0]?.seat === 1 && s.pending === null, 20);
    t.cast(1, 'Test Chase');
    // Only one creature could be its target.
    expect(t.asked.flatMap((x) => (x.body.k === 'targets' ? x.body.legal[0] ?? [] : []))).toHaveLength(1);
    expect(on(t)).not.toContain('Test Bear');
    expect(t.sc.state.zones.library[0]?.at(-1)).toBe(t.sc.id('Test Bear'));
  });
});

it('"Otherwise, ~ deals 2 damage to that player": the player a spell targeted, when they do not pay', () => {
  const shot = card('Test Shot', 'Sorcery', '{R}', 'Test Shot deals 2 damage to target player. Then that player may pay {2}. If the player does, they may copy this spell and may choose a new target for that copy. Otherwise, Test Shot deals 2 damage to that player.');
  // They pay or not, and never copy it.
  const lost = (pay: boolean): (number | boolean)[] => {
    let asked = 0;
    const t = playTable({ hands: [[shot], []], libraries: [filler, filler] });
    const before = t.life(1);
    t.cast(0, 'Test Shot', both((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: pay && asked++ === 0 } : undefined), aimAt([1])));
    return [before - t.life(1), t.asked.some((p) => p.body.k === 'resolveByHand')];
  };
  expect([lost(false), lost(true)]).toStrictEqual([[4, false], [2, false]]);
});

it('a name in quotation marks before "As long as" is a name, and a quotation is still no rule', () => {
  expect(compileText('"No Going Back" — As long as you control a Forest, ~ gets +3/+1.').map((a) => a.conf)).toStrictEqual(['understood']);
  expect(compileText('"As long as you stand, I stand." — The Old Guard').map((a) => a.conf)).not.toContain('understood');
});

it('mana of any type changes the type and never the amount (CR 609.4b)', () => {
  const way = { cost: 'normal', label: '', anyMana: true } as const;
  expect(payableWith(way, [{ kind: 'phyrexian', options: [2] }])).toStrictEqual([{ kind: 'phyrexian', options: [2] }]);
  expect(payableWith(way, [{ kind: 'phyrexian', options: [2, 'W'] }])).toStrictEqual([{ kind: 'phyrexian', options: [2, 'W', 'U', 'B', 'R', 'G', 'C'] }]);
  expect(payableWith(way, [{ kind: 'color', c: 'R' }, { kind: 'hybrid', options: [2, 'W'] }, { kind: 'generic', n: 1 }])).toStrictEqual([{ kind: 'generic', n: 3, typed: 2 }]);
});

it('mana of any type pays the kicker too (CR 601.2f, 609.4b)', () => {
  const heist = card('Test Heist', 'Sorcery', '{B}', 'Target opponent reveals their hand. You may exile a nonland card from it. For as long as that card remains exiled, you may cast it, and mana of any type can be spent to cast it.');
  const kicked = card('Test Kicked', 'Creature — Ogre', '{1}', 'Kicker {R}', '2/2');
  const t = playTable({ pools: ['BUU', ''], hands: [[heist], [kicked]], libraries: [filler, filler] });
  t.cast(0, 'Test Heist', both(aimAt([1]), (p, x) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [x.sc.id('Test Kicked')] } : undefined)));
  t.cast(0, 'Test Kicked', say(true));
  expect([on(t), t.sc.state.players[0]?.pool.length]).toStrictEqual([['Test Kicked'], 0]);
});

it('"you may exile a nonland card with mana value X or less from it" knows X', () => {
  const probe = card('Test Probe', 'Sorcery', '{X}{B}', 'Target opponent reveals their hand. You may exile a nonland card with mana value X or less from it.');
  const t = playTable({ hands: [[probe], [bear, ogre, again(bear, 'Lost Bear')]], libraries: [filler, filler] });
  let offered: string[] = [];
  t.cast(0, 'Test Probe', both(aimAt([1]), (p, x) => {
    if (p.body.k === 'x') return { k: 'x', x: 2 };
    if (p.seat !== 0 || p.body.k !== 'chooseObjects') return undefined;
    offered = x.names(p.body.from);
    return { k: 'chooseObjects', objs: [x.sc.id('Test Bear')] };
  }));
  expect([offered.sort(), t.sc.find('Test Bear').zone]).toStrictEqual([['Lost Bear', 'Test Bear'], 'exile']);
});

it('a revealed card moved by hand while the choice waits does not strand the choice', () => {
  const probe = card('Test Probe', 'Sorcery', '{B}', 'Target opponent reveals their hand. You may exile a nonland card from it.');
  const t = playTable({ hands: [[probe], [bear, ogre]], libraries: [filler, filler] });
  t.put(0, 'Test Probe', aimAt([1]));
  t.d.run((s) => s.pending?.prompts[0]?.body.k === 'chooseObjects' && s.pending.prompts[0].seat === 0, 40);
  t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Ogre'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
  t.settle((p, x) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [x.sc.id('Test Bear')] } : undefined));
  expect(t.sc.find('Test Bear').zone).toBe('exile');
});

it('"creatures your opponents control attack you this turn if able. Untap them." untaps those creatures', () => {
  const taunt = card('Test Taunt', 'Sorcery', '{R}', 'Creatures your opponents control attack you this turn if able. Untap them.');
  const t = playTable({ battlefield: [[placed(ogre, { tapped: true })], [placed(bear, { tapped: true })]], hands: [[taunt], []] });
  t.cast(0, 'Test Taunt');
  expect(['Test Bear', 'Test Ogre'].map((n) => t.sc.find(n).status.tapped)).toStrictEqual([false, true]);
});

it('two effects asking to attack one player outweigh one asking for another (CR 508.1d)', () => {
  const dare = card('Test Dare', 'Instant', '{R}', 'Creatures your opponents control attack you this turn if able.');
  const t = playTable({ players: 3, battlefield: [[bear], [], []], hands: [[], [dare, again(dare, 'Second Dare')], [again(dare, 'Third Dare')]], libraries: [filler, filler, filler] });
  t.d.act(0, { t: 'pass' });
  t.put(1, 'Test Dare');
  t.put(1, 'Second Dare');
  t.d.act(1, { t: 'pass' });
  t.put(2, 'Third Dare');
  const p = until(t, 0, 'attackers');
  expect(p.body.k === 'attackers' && p.body.options.map((o) => o.targets)).toStrictEqual([[{ player: 1 }]]);
});

describe('when equipped creature dies, for Equipment that stays behind (CR 603.10a)', () => {
  const ball = card('Test Ball', 'Artifact — Equipment', '{1}', 'Equipped creature gets +3/+0.\nWhen equipped creature dies or is exiled, choose a creature that dealt damage to it this turn. Attach Test Ball to that creature.\nEquip {1}');
  const wall = card('Test Wall', 'Creature — Wall', '{3}', '', '1/9');
  it('it triggers, and goes to the creature that dealt the damage', () => {
    const killer = card('Test Killer', 'Creature — Ogre', '{3}', '', '3/9');
    const t = playTable({ battlefield: [[placed(ball, { attachedTo: 'Test Bear' }), bear], [killer]], libraries: [filler, filler] });
    fight(t, [['Test Bear', 1]], [['Test Killer', 'Test Bear']]);
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Ball').attachedTo).toStrictEqual({ obj: t.sc.id('Test Killer') });
  });
  it('another creature dying is nothing to it', () => {
    const killer = card('Test Killer', 'Creature — Ogre', '{3}', '', '3/9');
    const t = playTable({ battlefield: [[placed(ball, { attachedTo: 'Test Wall' }), bear, wall], [killer]], libraries: [filler, filler] });
    fight(t, [['Test Bear', 1]], [['Test Killer', 'Test Bear']]);
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Ball').attachedTo).toStrictEqual({ obj: t.sc.id('Test Wall') });
  });
});

describe('said back in English', () => {
  it.each([
    "~ can't be blocked by more than one creature.",
    'Whenever ~ attacks, target creature an opponent controls attacks you this turn if able.',
    'Each creature deals damage equal to its power to another creature chosen at random.',
    "~ can't be put into the command zone from exile.",
    'Target opponent reveals their hand. You may exile a nonland card from it. You may cast it for as long as it remains exiled, and mana of any type can be spent to cast it.',
    "Destroy target unblocked attacking creature.",
  ])('%s', (text) => {
    expect(said(text, { isSpell: !/^(~|Whenever)/.test(text) })).toBe(text);
  });
});
