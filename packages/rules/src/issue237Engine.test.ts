// What an engine review found beside the fixes of issues 219 to 233: choices checked again after a fix, costs and mana as they are once paid, and copies in order.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { ConditionIR } from './ir.js';
import { manaSources } from './mana.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playTable, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, placed, token } from './testing/scenario.js';
import { viewFor } from './view.js';

const spell = (text: string, name = 'Test Spell', cost = '{0}'): CardSpec => readCard(name, 'Sorcery', cost, text);
const rule = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const land = (name: string, text: string): CardSpec => readCard(name, 'Land', '', text);
const ox = (name = 'Test Ox', n = 2): CardSpec => creature(name, '{1}', n, n);
const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).sort().join('');
const open = (t: PlayTable) => t.sc.state.pending!.prompts[0]!;
/** Answers and passes until such a question is open, and leaves it open. */
function until(t: PlayTable, is: (p: ReturnType<typeof open>) => boolean, choose: Parameters<PlayTable['settle']>[0] = () => undefined): void {
  for (let i = 0; i < 60; i++) {
    const p = t.sc.state.pending?.prompts[0];
    if (p && is(p)) return;
    if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default! });
    else t.d.pass(t.sc.state.turn.priority!);
  }
  throw new Error('that was never asked');
}

it('a token that a rule of combat speaks of is not the same as another (CR 702.119c)', () => {
  const deep = readCard('Test Deep One', 'Creature — Eldrazi', '{9}', 'Emerge {6}{U}', '5/6');
  const ways = (aimed: boolean): number => {
    const t = playTable({ hands: [[spell('Target creature can block an additional creature this turn.'), deep], []], battlefield: [[token('Test Imp', 1, 1), token('Test Imp', 1, 1)], []] });
    if (aimed) t.cast(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.all('Test Imp')[0]!.id }]] } : undefined));
    let n = 0;
    t.cast(0, 'Test Deep One', (p) => { if (p.body.k === 'modes') n = Math.max(n, p.body.texts.filter((x) => /emerge/.test(x)).length); return undefined; });
    return n;
  };
  expect([ways(false), ways(true)]).toStrictEqual([1, 2]);
});

describe('one that can only attack alone, where all attack if one does (CR 506.5, 508.1d)', () => {
  const law = rule('Test Law', 'If a creature an opponent controls attacks, all creatures that opponent controls attack if able.');
  const lone = readCard('Test Loner', 'Creature — Beast', '{1}', 'Test Loner can only attack alone.\nTest Loner attacks each combat if able.', '3/3');
  const goad = (i: number) => placed(readCard('Test Goad ' + i, 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature attacks each combat if able.'), { attachedTo: 'Test Loner' });
  const oxen = ['A', 'B', 'C'].map((n) => ox('Ox ' + n));
  const ask = (goads: number, laws: CardSpec[] = [law]) => {
    const t = playTable({ battlefield: [[lone, ...oxen, ...Array.from({ length: goads }, (_x, i) => goad(i))], laws] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const p = open(t);
    return { suggested: p.default?.k === 'attackers' ? t.names(p.default.attacks.map((a) => a.id)).sort() : [], act: (...names: string[]) => t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: names.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } }) };
  };
  const all = ['Ox A', 'Ox B', 'Ox C'];
  it('the others may attack where they obey as many with that rule', () => {
    expect(() => ask(1).act(...all)).not.toThrow();
    expect(() => ask(1).act('Test Loner')).not.toThrow();
    expect(() => ask(1).act('Ox A', 'Ox B')).toThrow('attacks this combat if able');
    expect(() => ask(1, []).act(...all)).toThrow('Test Loner attacks this combat if able');
  });
  it('they must where they obey more, and may not where they obey fewer', () => {
    expect(ask(0).suggested).toStrictEqual(all);
    expect(() => ask(0).act('Test Loner')).toThrow('attacks this combat if able');
    expect(() => ask(0).act()).toThrow('attacks this combat if able');
    expect(ask(2).suggested).toStrictEqual(['Test Loner']);
    expect(() => ask(2).act(...all)).toThrow('Test Loner attacks this combat if able');
  });
});

it('what one that attacks alone would obey only by attacking who charges for it does not count (CR 508.1d)', () => {
  const lone = readCard('Test Loner', 'Creature — Beast', '{1}', 'Test Loner can only attack alone.\nTest Loner attacks each combat if able.\nTest Loner attacks an opponent with the most life among your opponents each combat if able.', '3/3');
  const keen = readCard('Test Keen', 'Creature — Beast', '{1}', 'Test Keen attacks each combat if able.', '2/2');
  const toll = rule('Test Toll', "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.");
  const attack = (name: string, board: CardSpec[]): (() => void) => {
    const t = playTable({ players: 3, battlefield: [[lone, keen], board, []] });
    t.sc.state.players[1]!.life = 50;
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const target = { player: board.length > 0 ? 2 : name === 'Test Loner' ? 1 : 2 };
    return () => { t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'attackers', attacks: [{ id: t.sc.id(name), target }] } }); };
  };
  for (const name of ['Test Loner', 'Test Keen']) expect(attack(name, [toll])).not.toThrow();
  expect(attack('Test Loner', [])).not.toThrow();
  expect(attack('Test Keen', [])).toThrow('Test Loner attacks this combat if able');
});

/** The card with its static abilities under a condition, as a level or station line gives one. */
const under = (card: CardSpec, cond: ConditionIR): CardSpec => ({ ...card, extra: card.extra.map((a) => (a.kind === 'static' ? { ...a, cond } : a)) });
const DOUBLE = 'If you tap a land for mana, it produces twice as much of that mana instead.';

describe('the payment proposed for an attack is one that pays (CR 508.1f, 508.1j)', () => {
  const tax = rule('Test Toll', "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.");
  const spring = under(rule('Test Spring', DOUBLE), { c: 'controls', who: 'you', filter: { types: ['creature'], tapped: false } } as unknown as ConditionIR);
  const attack = (beast: CardSpec, woods: number): PlayTable => {
    const t = playTable({ pools: ['', ''], battlefield: [[beast, spring, ...Array.from({ length: woods }, (_x, i) => basic('Forest', 'Wood ' + i))], [tax]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Ox'), target: { player: 1 } }] } });
    return t;
  };
  const pay = (t: PlayTable): number | undefined => { const p = open(t); t.d.act(0, { t: 'answer', prompt: p.id, answer: p.default! }); return t.sc.state.turn.combat?.attackers.length; };
  it('with the attacker tapped one land makes one mana', () => {
    const one = attack(ox(), 1);
    expect(open(one).default).toStrictEqual({ k: 'pay', plan: null, back: true });
    const two = attack(ox(), 2);
    const p = open(two);
    expect(p.default?.k === 'pay' && p.default.plan?.taps.map((x) => x.produce.join(''))).toStrictEqual(['G', 'G']);
    expect(pay(two)).toBe(1);
  });
  it('the proposal stays so as the board is looked at again, and a plan that does not pay is refused with the reason', () => {
    const t = attack(ox(), 1);
    t.d.act(0, { t: 'fix', op: { op: 'addMana', seat: 1, mana: ['C'] } });
    expect(open(t).default).toStrictEqual({ k: 'pay', plan: null, back: true });
    const plan = { taps: [{ source: t.sc.id('Wood 0'), ability: 0, produce: ['G', 'G'] }], fromPool: [0, 1], life: 0, x: null };
    expect(t.d.refuse(0, { t: 'answer', prompt: open(t).id, answer: { k: 'pay', plan } as never })).toBeTruthy();
  });
  it('one that a fix gives vigilance, or takes it from, while the payment waits is looked at as it is then', () => {
    const calm = placed(readCard('Test Calm', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature has vigilance.'), { attachedTo: 'Test Ox' });
    const t = playTable({ pools: ['', ''], battlefield: [[ox(), calm, spring, basic('Forest', 'Wood 0')], [tax]] });
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Ox'), target: { player: 1 } }] } });
    const taps = (): number | null => { const p = open(t); return p.default?.k === 'pay' ? p.default.plan?.taps.length ?? null : -1; };
    expect(taps()).toBe(1);
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Calm'), to: 'hand', pos: 'top', controller: null, tapped: false } });
    expect(taps()).toBeNull();
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Calm'), to: 'battlefield', pos: 'top', controller: 0, tapped: false } });
    t.d.act(0, { t: 'fix', op: { op: 'attach', obj: t.sc.id('Test Calm'), to: { obj: t.sc.id('Test Ox') } } as never });
    expect(taps()).toBe(1);
    expect(pay(t)).toBe(1);
  });
  it('with vigilance it makes two', () => expect(pay(attack(readCard('Test Ox', 'Creature — Ox', '{1}', 'Vigilance', '2/2'), 1))).toBe(1));
});

describe('a question about surveilling that a fix overtakes (CR 701.25, 614.1a)', () => {
  const lens = rule('Test Lens', 'You may look at an additional two cards each time you surveil.');
  const glass = rule('Test Glass', 'You may look at an additional three cards each time you surveil.');
  const toll = rule('Test Toll', 'Whenever you surveil, you lose 1 life for each card looked at while surveilling this way.');
  const begin = (...board: CardSpec[]): PlayTable => {
    const t = playTable({ hands: [[spell('Surveil 1.')], []], battlefield: [board, []], libraries: [Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Wood ' + i)), []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Spell'), face: 'front' });
    until(t, (p) => p.body.k === 'yesNo');
    return t;
  };
  const answer = (t: PlayTable, yes: boolean): void => { t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'yesNo', yes } }); };
  const gone = (t: PlayTable, name: string): void => { t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id(name), to: 'exile', pos: 'top', controller: null, tapped: false } }); };
  const seen = (t: PlayTable): number => { const p = open(t); return p.body.k === 'chooseObjects' ? p.body.from.length : -1; };
  it('the answer is no choice of cards where nothing counts them any more', () => {
    for (const [yes, n] of [[true, 3], [false, 1]] as const) {
      const t = begin(lens, toll);
      gone(t, 'Test Toll');
      answer(t, yes);
      expect(seen(t)).toBe(n);
    }
  });
  it('each answer stays with the effect it was about', () => {
    const t = begin(lens, glass, toll);
    answer(t, false);
    gone(t, 'Test Lens');
    answer(t, true);
    expect(seen(t)).toBe(4);
  });
});

it('what was chosen to sacrifice and is no longer yours is chosen anew (CR 701.21a, 609.3)', () => {
  const t = playTable({
    hands: [[spell('Venture into the dungeon.'), ox('Test Waste')], []], libraries: [[basic('Forest')], []],
    battlefield: [[readCard('Cup A', 'Artifact', '{1}', ''), readCard('Cup B', 'Artifact', '{1}', ''), ox('Ox A'), ox('Ox B'), basic('Swamp')], []],
  });
  t.d.act(0, { t: 'fix', op: { op: 'dungeon', seat: 0, name: 'Tomb of Annihilation', room: 1 } });
  t.d.act(0, { t: 'cast', obj: t.sc.id('Test Spell'), face: 'front' });
  const offers = (name: string) => (p: ReturnType<typeof open>): boolean => p.body.k === 'chooseObjects' && t.names(p.body.from).includes(name);
  const go = (p: ReturnType<typeof open>) => (p.body.k === 'modes' ? { k: 'modes' as const, modes: [Math.max(0, p.body.texts.findIndex((x) => x.startsWith('Oubliette')))] } : undefined);
  until(t, offers('Cup A'), go);
  t.d.act(0, { t: 'answer', prompt: open(t).id, answer: pick('Cup A')(open(t), t)! });
  expect(offers('Ox A')(open(t))).toBe(true);
  t.d.act(0, { t: 'fix', op: { op: 'control', obj: t.sc.id('Cup A'), to: 1, until: 'permanent' } });
  t.settle(both(go, (p) => (offers('Ox B')(p) ? pick('Ox B')(p, t) : undefined)));
  expect(['Cup A', 'Cup B', 'Ox A', 'Ox B', 'Swamp'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard', 'graveyard']);
});

describe('several effects that each have it enter as a copy apply one after the other (CR 616.1f)', () => {
  const source = (name: string, kind: string, who: string, n: number): CardSpec => readCard(name, 'Creature — ' + kind, '{0}', who + ' you control enter as a copy of ' + name + '.', n + '/' + n);
  const enters = (kind: string, want: string | null, ...board: CardSpec[]): { name: string; asked: number } => {
    const t = playTable({ hands: [[readCard('Test Comer', 'Creature — ' + kind, '{0}', '', '1/1')], []], battlefield: [board, []] });
    const there = new Set(t.sc.state.zones.battlefield);
    t.cast(0, 'Test Comer', (p, x) => (want !== null && p.body.k === 'chooseObjects' ? pick(want)(p, x) : undefined));
    const id = t.sc.state.zones.battlefield.find((x) => !there.has(x))!;
    return { name: chars(t.sc.state, t.sc.lib, id).name, asked: t.asked.filter((p) => p.body.k === 'chooseObjects').length };
  };
  const broad = source('Test Broad', 'Avatar', 'Creatures', 6);
  const narrow = source('Test Narrow', 'Spirit', 'Elves', 3);
  it('one that no longer applies after the other cannot be the last', () => {
    for (const board of [[broad, narrow], [narrow, broad]]) expect(enters('Elf', null, ...board)).toStrictEqual({ name: 'Test Broad', asked: 0 });
  });
  it('one that applies only to what the first makes of it follows', () => {
    expect(enters('Elf', null, narrow, source('Test Shade', 'Shade', 'Spirits', 4))).toStrictEqual({ name: 'Test Shade', asked: 0 });
  });
  it('where either can be, it is still a choice', () => {
    for (const want of ['Test Broad', 'Test Wide']) expect(enters('Elf', want, broad, source('Test Wide', 'Giant', 'Creatures', 8))).toStrictEqual({ name: want, asked: 1 });
  });
});

it('with many of them that only the first lets apply, the order is not searched for, and the first is not offered', () => {
  const root = readCard('Test Root', 'Artifact Creature — Golem', '{0}', 'Creatures you control enter as a copy of Test Root.', '1/1');
  const models = Array.from({ length: 18 }, (_x, i) => readCard('Test Model ' + i, 'Artifact', '{0}', 'Artifacts you control enter as a copy of Test Model ' + i + '.'));
  const t = playTable({ hands: [[readCard('Test Comer', 'Creature — Elf', '{0}', '', '1/1')], []], battlefield: [[root, ...models], []] });
  t.cast(0, 'Test Comer', (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Model 7')(p, x) : undefined));
  const asked = t.asked.find((p) => p.body.k === 'chooseObjects');
  expect(asked?.body.k === 'chooseObjects' && t.names(asked.body.from)).toStrictEqual(models.map((m) => m.card.name));
  expect(t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === 'Test Model 7')).toHaveLength(2);
});

describe('hidden cards that somebody learns (CR 708.5)', () => {
  it('a face-down token, or card, that a fix puts under a permanent another player controls', () => {
    const final = (secret: CardSpec): boolean => {
      const t = playTable({ battlefield: [[secret, ox('Test Top')], []] });
      t.d.act(0, { t: 'fix', op: { op: 'control', obj: t.sc.id('Test Top'), to: 1, until: 'permanent' } });
      const hidden = t.sc.id('Test Secret');
      t.sc.state.objects[hidden]!.status.faceDown = true;
      expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Secret');
      const out = t.d.act(0, { t: 'fix', op: { op: 'merge', obj: hidden, onto: t.sc.id('Test Top'), over: false } });
      expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).toContain('Test Secret');
      return out.final;
    };
    expect([final(ox('Test Secret')), final(token('Test Secret', 1, 1))]).toStrictEqual([true, true]);
  });
  it('a face-down token under a merged permanent that changes control', () => {
    const t = playTable({ hands: [[spell('Gain control of target creature.')], []], battlefield: [[], [ox('Test Top')]], libraries: [[basic('Forest')], [basic('Forest')]] });
    const values = token('Test Secret', 1, 1);
    const u = playTable({ battlefield: [[values], []] });
    const top = t.sc.find('Test Top');
    top.nth = 1;
    top.pile = [{ kind: 'token', card: null, tokenDef: u.sc.find('Test Secret').tokenDef, copyOf: null, face: 'front', faceDown: true, nth: 0 }];
    const knows = (): boolean => JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0)).includes('Test Secret');
    expect(knows()).toBe(false);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Spell'), face: 'front' });
    let last = false;
    for (let k = 0; k < 20 && (t.sc.state.zones.stack.length > 0 || t.sc.state.pending); k++) {
      const p = t.sc.state.pending?.prompts[0];
      last = p ? t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: aimAt(['Test Top'])(p, t) ?? p.default! }).final : t.d.pass(t.sc.state.turn.priority!).final;
    }
    expect([knows(), last]).toStrictEqual([true, true]);
  });
  it('a creature cast face down, seen by another as it enters, whoever passed last', () => {
    const eye = readCard('Test Eye', 'Artifact', '{1}', "You may look at face-down creatures you don't control any time.");
    const morph = readCard('Test Morph', 'Creature — Beast', '{5}', 'Morph {1}', '5/5');
    const last = (skips: boolean, board: CardSpec[] = [eye]): boolean => {
      const t = playTable({ hands: [[morph], []], battlefield: [[], board] });
      t.sc.state.players[1]!.stops.skipWhenNothingToDo = skips;
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Morph'), face: 'front' });
      let final = false;
      for (let k = 0; k < 20 && (t.sc.state.zones.stack.length > 0 || t.sc.state.pending); k++) {
        const p = t.sc.state.pending?.prompts[0];
        const way = p?.body.k === 'modes' ? { k: 'modes' as const, modes: [Math.max(0, p.body.texts.findIndex((x) => /face down/i.test(x)))] } : p?.default;
        final = p ? t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: way! }).final : t.d.pass(t.sc.state.turn.priority!).final;
      }
      expect(t.sc.find('Test Morph').status.faceDown).toBe(true);
      return final;
    };
    expect([last(false), last(true), last(true, [])]).toStrictEqual([true, true, false]);
  });
});

describe('what changes the mana is asked of the game as it is once the cost is paid (CR 605.3b, 614.1a)', () => {
  const charged: ConditionIR = { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'charge' }, cmp: '>=', b: 1 };
  const made = (card: CardSpec, more: Parameters<typeof playTable>[0] = {}, ready: (t: PlayTable) => void = () => undefined): { says: string; gives: string; t: PlayTable } => {
    const t = playedWhole({ pools: ['', ''], battlefield: [[card], []], ...more });
    ready(t);
    const says = manaSources(t.sc.state, t.sc.lib, 0).map((s) => s.produces.map((p) => p.join('')).join('/')).join();
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id(card.card.name), ability: 0, choice: null });
    return { says, gives: pool(t), t };
  };
  it('a counter that is never put there does not count', () => {
    const grower = under(land('Test Grower', '{T}, Put a charge counter on Test Grower: Add {G}.\n' + DOUBLE), charged);
    const half = readCard('Test Half', 'Enchantment', '{1}', 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down.');
    const plain = made(grower);
    expect([plain.says, plain.gives, countersOf(plain.t, 'Test Grower', 'charge')]).toStrictEqual(['GG', 'GG', 1]);
    const halved = made(grower, { battlefield: [[grower], [half]] });
    expect([halved.says, halved.gives, countersOf(halved.t, 'Test Grower', 'charge')]).toStrictEqual(['G', 'G', 0]);
  });
  it('a counter put back where one was taken off has room (CR 122.6)', () => {
    const spring = (most: string) => under(land('Test Spring', '{T}, Remove a charge counter from Test Spring, Put a charge counter on Test Spring: Add {G}.\n' + DOUBLE + most), { ...charged, b: 2 } as ConditionIR);
    for (const most of ['', "\nTest Spring can't have more than two charge counters on it."]) {
      const now = made(spring(most), { battlefield: [[placed(spring(most), { counters: { charge: 2 } })], []] });
      expect([now.says, now.gives, countersOf(now.t, 'Test Spring', 'charge')]).toStrictEqual(['GG', 'GG', 2]);
    }
  });
  it('every result that only the cost paid for X makes possible is offered', () => {
    const well = under(land('Test Well', '{T}, Remove X charge counters from Test Well: Add X mana of any one color.\nIf a land is tapped for mana, it produces {B} instead of any other type.\nIf a land is tapped for mana, it produces {R} instead of any other type.'), { ...charged, cmp: '=', b: 0 } as ConditionIR);
    for (const [k, want] of [[0, 'RR'], [1, 'BB']] as const) {
      const t = playedWhole({ pools: ['', ''], battlefield: [[placed(well, { counters: { charge: 2 } })], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Well'), ability: 0, choice: null });
      t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'chooseNumber', n: 2 } });
      t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'modes', modes: [0] } });
      const p = open(t);
      expect(p.body.k === 'modes' && p.body.texts).toStrictEqual(['Add {R}{R}', 'Add {B}{B}']);
      t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'modes', modes: [k] } });
      expect(pool(t)).toBe(want);
    }
  });
  it('energy paid for it is gone', () => {
    const coil = under(land('Test Coil', '{T}, Pay {E}: Add {G}.\n' + DOUBLE), { c: 'compare', a: { playerCounters: 'energy', of: 'you' }, cmp: '>=', b: 1 });
    const give = (n: number) => (t: PlayTable): void => { t.sc.state.players[0]!.counters.energy = n; };
    expect([1, 2].map((n) => made(coil, {}, give(n)).gives)).toStrictEqual(['G', 'GG']);
  });
  it('so are the counters taken off for X where the amount is not X', () => {
    const vent = under(land('Test Vent', '{T}, Remove X charge counters from Test Vent: Add {G}.\n' + DOUBLE), charged);
    const gives = (x: number): string => {
      const t = playedWhole({ pools: ['', ''], battlefield: [[placed(vent, { counters: { charge: 2 } })], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Vent'), ability: 0, choice: null });
      t.d.act(0, { t: 'answer', prompt: open(t).id, answer: { k: 'chooseNumber', n: x } });
      return pool(t);
    };
    expect([gives(1), gives(2)]).toStrictEqual(['GG', 'G']);
  });
});

it('what enters face down is looked at as what the effect makes of it (CR 708.2a, 614.12)', () => {
  const guard = rule('Test Guard', "If a nonartifact creature would enter and it wasn't cast, exile it instead.");
  const ship = readCard('Test Ship', 'Creature — Ship', '{1}', "Whenever Test Ship deals combat damage to a player, put the top two cards of that player's library onto the battlefield face down under your control. They're 2/2 Cyberman artifact creatures.", '3/3');
  const t = playTable({ battlefield: [[ship, guard], []], libraries: [[], Array.from({ length: 6 }, (_x, i) => basic('Forest', 'Wood ' + i))] });
  fight(t, [['Test Ship', 1]]);
  expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.status.faceDown)).toHaveLength(2);
});
