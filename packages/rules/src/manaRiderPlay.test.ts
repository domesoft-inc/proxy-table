// Mana abilities that do more than add mana (CR 605.1a, 605.3b), from invented card text: they use no
// stack, all of what they say happens at once, also while something is being paid for, and a payment
// counts what they take from the player.
import { describe, expect, it } from 'vitest';
import { parseManaCost } from '@proxytable/shared';
import type { AbilityIR } from './ir.js';
import { planPayment } from './payment.js';
import { playableActions } from './casting.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { basic, creature, expectInvariants, type CardSpec } from './testing/scenario.js';

const land = (name: string, text: string): CardSpec => written(name, 'Land', '', text);
const thing = (name: string, text: string): CardSpec => written(name, 'Artifact', '{2}', text);
const isMana = (text: string): boolean | undefined => {
  const a = thing('Test Thing', text).extra[0] as AbilityIR;
  expect(a.conf, text).toBe('understood');
  return a.kind === 'activated' ? a.mana : undefined;
};
const table = (lands: CardSpec[], hand: CardSpec[] = [], more: Parameters<typeof playTable>[0] = {}): PlayTable =>
  playTable({ pools: ['', ''], battlefield: [lands, []], hands: [hand, []], libraries: [[basic('Forest', 'Spare 1'), basic('Forest', 'Spare 2')], []], ...more });
const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((u) => u.type).join('');
const tap = (t: PlayTable, name: string, ability = 0, choice: number | null = null): void => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability, choice }); };
const sore = (name = 'Test Shore'): CardSpec => land(name, '{T}: Add {C}.\n{T}: Add {B} or {G}. This land deals 1 damage to you.');
const plan = (t: PlayTable, card: CardSpec) => planPayment(t.sc.state, t.sc.lib, 0, { mana: parseManaCost(card.card.manaCost ?? '') ?? [], parts: [] }, { x: null, forObj: null });

describe('which abilities are mana abilities (CR 605.1a)', () => {
  it.each([
    '{T}: Add {R} or {W}. This artifact deals 1 damage to you.',
    '{T}: Add {G}. You gain 1 life.',
    "{T}: Add {R} or {G}. This artifact doesn't untap during your next untap step.",
    '{T}: Add {G}. If you control a Bird, you gain 1 life.',
    '{T}: Add {G}. When you next cast a creature spell this turn, it enters with an additional +1/+1 counter on it.',
    '{1}, {T}, Sacrifice this artifact: Add one mana of any color. You gain 1 life.',
    // A trigger that draws later is another ability's doing.
    '{T}: Add {G}. When that mana is spent to cast a creature spell, draw a card.',
    '{T}: Put a charge counter on this artifact. Add X mana of any one color, where X is the number of charge counters on this artifact.',
    '{T}: Add one mana of any color. Scry 1.',
  ])('%s', (text) => { expect(isMana(text)).toBe(true); });

  it.each([
    '{T}: Exile target land card from a graveyard. Add one mana of any color.',
    '{T}: Add {B}{B}. Target opponent gains control of this artifact.',
    '{T}: You gain 1 life.',
    // Its cost or effect moves a card to or from a library.
    '{1}, {T}, Sacrifice this artifact: Add one mana of any color. Draw a card.',
    '{T}: Add {G}. Mill a card.',
    '{T}, Mill a card: Add {G}.',
    "{2}: When you next cast an instant spell this turn, add {R}.",
  ])('not: %s', (text) => { expect(isMana(text)).toBe(false); });

  it('and not a loyalty ability', () => {
    const walker = written('Test Walker', 'Legendary Planeswalker — Test', '{3}', '[+1]: Add {R}. You gain 1 life.');
    expect(walker.extra[0]).toMatchObject({ kind: 'activated', loyalty: 1, mana: false });
  });
});

describe('with priority', () => {
  it('adds the mana and deals the damage at once: nothing is on the stack and the player still has priority', () => {
    const t = table([sore()]);
    tap(t, 'Test Shore', 1, 0);
    expect([pool(t), t.life(0), t.sc.state.zones.stack.length, t.sc.state.turn.priority]).toStrictEqual(['B', t.life(1) - 1, 0, 0]);
    expect(t.sc.state.pending).toBeNull();
    expect(Object.values(t.sc.state.objects).some((o) => o.kind === 'ability')).toBe(false);
    expectInvariants(t.sc.state, t.sc.lib);
    // What comes with the mana is said on the button.
    const again = table([sore()]);
    expect(playableActions(again.sc.state, again.sc.lib, 0).map((h) => h.label)).toContain('Add {G}. This land deals 1 damage to you.');
  });

  it('leaves the land tapped through the next untap step', () => {
    const t = table([land('Test Lagoon', "{T}: Add {W} or {U}. This land doesn't untap during your next untap step.")]);
    tap(t, 'Test Lagoon', 0, 1);
    expect(pool(t)).toBe('U');
    expect(JSON.stringify(t.sc.state)).toContain('doesntUntap');
  });

  it('asks its question at once, still without the stack', () => {
    const t = table([land('Test Grove', '{T}: Add {G} or {C}. Scry 1.')]);
    tap(t, 'Test Grove', 0, 0);
    expect(pool(t)).toBe('G');
    expect(t.sc.state.pending).not.toBeNull();
    t.settle();
    expect([t.sc.state.zones.stack.length, t.sc.state.turn.priority]).toStrictEqual([0, 0]);
  });

  it('with mana in its cost: paid for as any ability is, resolved at once', () => {
    const t = table([thing('Test Egg', '{1}, {T}, Sacrifice this artifact: Add {W}{U}. You gain 1 life.'), basic('Forest')]);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Egg'), ability: 0 });
    while (t.sc.state.casting) { const p = t.sc.state.pending!.prompts[0]!; t.d.act(0, { t: 'answer', prompt: p.id, answer: p.default! }); }
    expect([pool(t), t.life(0), t.sc.state.zones.stack.length, t.sc.state.turn.priority]).toStrictEqual(['WU', 41, 0, 0]);
  });

  it('with creatures to sacrifice for it: the same (and nobody can answer it)', () => {
    const t = table([thing('Test Altar', 'Sacrifice a creature: Add {C}{C}.'), creature('Test Bear', '{1}{G}', 2, 2)]);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Altar'), ability: 0 });
    while (t.sc.state.casting) { const p = t.sc.state.pending!.prompts[0]!; t.d.act(0, { t: 'answer', prompt: p.id, answer: p.default ?? { k: 'chooseObjects', ids: [t.sc.id('Test Bear')] } as never }); }
    expect([pool(t), t.sc.state.zones.stack.length, t.sc.find('Test Bear').zone]).toStrictEqual(['CC', 0, 'graveyard']);
  });
});

describe('while a cost is being paid (CR 605.3a)', () => {
  const imp = creature('Test Imp', '{B}', 1, 1);
  it('the planner taps it, and the damage is dealt before the spell is cast', () => {
    const t = table([sore()], [imp]);
    const life = t.life(0);
    t.cast(0, 'Test Imp');
    expect([t.sc.find('Test Imp').zone, life - t.life(0)]).toStrictEqual(['battlefield', 1]);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('the player may tap it while the pay prompt is open', () => {
    const t = table([sore()], [imp]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Imp'), face: 'front' });
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('pay');
    const life = t.life(0);
    tap(t, 'Test Shore', 1, 0);
    expect([pool(t), life - t.life(0), t.sc.state.pending?.prompts[0]?.body.k]).toStrictEqual(['B', 1, 'pay']);
    t.settle();
    expect(t.sc.find('Test Imp').zone).toBe('battlefield');
  });

  it('one that asks something waits until the payment is over', () => {
    const t = table([land('Test Grove', '{T}: Add {B}. Scry 1.'), basic('Swamp')], [imp]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Imp'), face: 'front' });
    expect(t.d.refuse(0, { t: 'manaAbility', obj: t.sc.id('Test Grove'), ability: 0, choice: null })).toMatch(/activate it first/);
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('pay');
    t.settle();
    expect(t.sc.find('Test Imp').zone).toBe('battlefield');
  });

  it('a trigger it sets up sees the very spell the mana is for', () => {
    const t = table([land('Test Nest', '{T}: Add {B}. When you next cast a creature spell this turn, you gain 3 life.')], [imp]);
    const life = t.life(0);
    t.cast(0, 'Test Imp');
    expect(t.life(0) - life).toBe(3);
  });
});

describe('what a payment reaches for (CR 601.2g)', () => {
  const taps = (t: PlayTable, card: CardSpec): string[] | null => plan(t, card)?.taps.map((x) => t.names([x.source])[0] + ':' + x.produce.join('')).sort() ?? null;
  const one = (mana: string): CardSpec => written('Test Cost', 'Sorcery', mana, '');

  it('the painless mana of the same land, and the painless land', () => {
    expect(taps(table([sore()]), one('{1}'))).toStrictEqual(['Test Shore:C']);
    expect(taps(table([sore(), basic('Swamp')]), one('{B}'))).toStrictEqual(['Swamp:B']);
    expect(taps(table([sore(), basic('Swamp')]), one('{1}{B}'))).toStrictEqual(['Swamp:B', 'Test Shore:C']);
  });

  it('the least painful of two, and never the one that would kill', () => {
    const worse = land('Test Reef', '{T}: Add {B}. This land deals 3 damage to you.');
    expect(taps(table([worse, sore()]), one('{B}'))).toStrictEqual(['Test Shore:B']);
    expect(taps(table([worse]), one('{B}'))).toStrictEqual(['Test Reef:B']);
    const low = table([worse, sore()]);
    low.sc.state.players[0]!.life = 3;
    expect(taps(low, one('{B}'))).toStrictEqual(['Test Shore:B']);
    expect(taps(low, one('{B}{B}'))).toBeNull();
  });

  it('a painful land before a permanent that is sacrificed', () => {
    const chip = thing('Test Chip', '{T}, Sacrifice this artifact: Add {B}.');
    expect(taps(table([chip, sore()]), one('{B}'))).toStrictEqual(['Test Shore:B']);
  });

  it('never one that draws, looks or rolls', () => {
    expect(taps(table([land('Test Grove', '{T}: Add {B}. Scry 1.')]), one('{B}'))).toBeNull();
  });
});
