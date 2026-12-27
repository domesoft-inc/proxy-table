// Abilities that say they work from the command zone (CR 113.6, 903): a cost change, a change to
// what creatures are, and a trigger, each working where its ability says and nowhere else. The
// abilities are read from invented text and then told their zone as data.
import type { CostSymbol } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { seenTopCards } from './castWays.js';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { AbilityIR } from './ir.js';
import type { ZoneName } from './state.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';
import { asCommander, type CardSpec } from './testing/scenario.js';

type Zone = { zone?: ZoneName; alsoIn?: ZoneName[] };
/** A legendary Dragon commander with one ability, told where it works. */
const elder = (text: string, where: Zone): CardSpec => {
  const card = written('Test Elder', 'Legendary Creature — Dragon', '{4}', text, { pt: '5/5' });
  expect(card.extra.map((a) => a.conf), text).toStrictEqual(['understood']);
  card.extra = card.extra.map((a) => ({ ...a, ...where }) as AbilityIR);
  return asCommander(card);
};
const BOTH: Zone = { zone: 'command', alsoIn: ['battlefield'] };
const whelp = () => written('Test Whelp', 'Creature — Dragon', '{2}', '', { pt: '2/2' });
const goblin = () => written('Test Goblin', 'Creature — Goblin', '{2}', '', { pt: '1/1' });
const words = (mana: readonly CostSymbol[] | undefined): string => (mana ?? []).map((s) => (s.kind === 'generic' ? '{' + s.n + '}' : '{?}')).join('');
/** What the pay prompt asks for when this card is cast. */
const cost = (t: PlayTable, seat: number, name: string): string => {
  const from = t.asked.length;
  t.cast(seat, name);
  const p = t.asked.slice(from).find((x) => x.body.k === 'pay');
  if (!p || p.body.k !== 'pay') throw new Error('no payment was asked for ' + name);
  return words(p.body.cost.mana);
};

describe('"other Dragon spells you cast cost {1} less to cast", from the command zone (CR 113.6, 903)', () => {
  const LESS = 'Other Dragon spells you cast cost {1} less to cast.';

  it('applies while the commander is in the command zone: to your other Dragons only', () => {
    const t = playTable({ command: [[elder(LESS, BOTH)], []], hands: [[whelp(), goblin()], []] });
    expect(cost(t, 0, 'Test Whelp')).toBe('{1}');
    expect(cost(t, 0, 'Test Goblin')).toBe('{2}');
    // Not the commander itself ("other"), and not an opponent's Dragon ("you cast").
    expect(cost(t, 0, 'Test Elder')).toBe('{4}');
    const theirs = playTable({ command: [[elder(LESS, BOTH)], []], hands: [[], [whelp()]], turn: { active: 1, priority: 1 } });
    expect(cost(theirs, 1, 'Test Whelp')).toBe('{2}');
  });

  it('and on the battlefield when the ability says both', () => {
    const t = playTable({ battlefield: [[elder(LESS, BOTH)], []], hands: [[whelp()], []] });
    expect(cost(t, 0, 'Test Whelp')).toBe('{1}');
  });

  it('an ability works only where it says: the command zone alone, or (saying nothing) the battlefield alone', () => {
    const onlyCommand: Zone = { zone: 'command' };
    expect(cost(playTable({ command: [[elder(LESS, onlyCommand)], []], hands: [[whelp()], []] }), 0, 'Test Whelp')).toBe('{1}');
    expect(cost(playTable({ battlefield: [[elder(LESS, onlyCommand)], []], hands: [[whelp()], []] }), 0, 'Test Whelp')).toBe('{2}');
    expect(cost(playTable({ command: [[elder(LESS, {})], []], hands: [[whelp()], []] }), 0, 'Test Whelp')).toBe('{2}');
    expect(cost(playTable({ battlefield: [[elder(LESS, {})], []], hands: [[whelp()], []] }), 0, 'Test Whelp')).toBe('{1}');
  });
});

describe('other abilities that name the command zone (CR 113.6)', () => {
  const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;

  it('a static ability that changes creatures works from there, and not when it does not say so', () => {
    const PUMP = 'Creatures you control get +1/+0.';
    const t = playTable({ command: [[elder(PUMP, BOTH)], []], battlefield: [[whelp()], [goblin()]] });
    expect([power(t, 'Test Whelp'), power(t, 'Test Goblin')]).toStrictEqual([3, 1]);
    const not = playTable({ command: [[elder(PUMP, {})], []], battlefield: [[whelp()], []] });
    expect(power(not, 'Test Whelp')).toBe(2);
    const field = playTable({ battlefield: [[elder(PUMP, BOTH), whelp()], []] });
    expect([power(field, 'Test Whelp'), power(field, 'Test Elder')]).toStrictEqual([3, 6]);
  });

  it('its "as long as ~ is ..." is judged of the commander where it is (CR 611.3a)', () => {
    const PUMP = 'Creatures you control get +1/+0 as long as ~ is legendary.';
    const t = playTable({ command: [[elder(PUMP, BOTH)], []], battlefield: [[whelp()], [goblin()]] });
    expect([power(t, 'Test Whelp'), power(t, 'Test Goblin')]).toStrictEqual([3, 1]);
    const field = playTable({ battlefield: [[elder(PUMP, BOTH), whelp()], []] });
    expect(power(field, 'Test Whelp')).toBe(3);
    // What is counted on the battlefield does not count the commander in the command zone.
    const COUNT = 'Creatures you control get +1/+0 as long as you control a Dragon.';
    const alone = playTable({ command: [[elder(COUNT, BOTH)], []], battlefield: [[goblin()], []] });
    expect(power(alone, 'Test Goblin')).toBe(1);
  });

  it('rules about casting and about the library work from there with nothing on the battlefield (CR 601.3b, 401.5)', () => {
    const castable = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
    const FLASH = 'You may cast spells as though they had flash.';
    const turn = { active: 1, priority: 0 };
    const t = playTable({ command: [[elder(FLASH, BOTH)], []], hands: [[whelp()], []], turn });
    expect(t.sc.state.zones.battlefield).toStrictEqual([]);
    expect(castable(t, 'Test Whelp')).toBe(true);
    expect(castable(playTable({ command: [[elder(FLASH, {})], []], hands: [[whelp()], []], turn }), 'Test Whelp')).toBe(false);
    const LOOK = 'You may look at the top card of your library any time.';
    const look = playTable({ command: [[elder(LOOK, BOTH)], []], libraries: [[whelp()], []] });
    expect(seenTopCards(look.sc.state, look.sc.lib, 0)).toStrictEqual([look.sc.id('Test Whelp')]);
    expect(seenTopCards(look.sc.state, look.sc.lib, 1)).toStrictEqual([]);
    const TOP = 'You may cast spells from the top of your library.';
    const top = playTable({ command: [[elder(TOP, BOTH)], []], libraries: [[whelp()], []] });
    // (A card of the library is offered only to who may see it, CR 401.2.)
    top.sc.find('Test Whelp').revealedTo = 'all';
    expect(castable(top, 'Test Whelp')).toBe(true);
  });

  it('a rule about players works from there ("your opponents can\'t gain life")', () => {
    const LOCK = "Your opponents can't gain life.";
    const feast = () => written('Test Feast', 'Sorcery', '{1}', 'You gain 3 life.');
    const t = playTable({ command: [[elder(LOCK, BOTH)], []], hands: [[feast()], []] });
    t.cast(0, 'Test Feast');
    expect(t.life(0)).toBe(43);
    const theirs = playTable({ command: [[elder(LOCK, BOTH)], []], hands: [[], [feast()]], turn: { active: 1, priority: 1 } });
    theirs.cast(1, 'Test Feast');
    expect(theirs.life(1)).toBe(40);
  });

  it('a triggered ability triggers from there, once, and not from the battlefield unless it says both', () => {
    const GAIN = 'Whenever you cast a Dragon spell, you gain 1 life.';
    const t = playTable({ command: [[elder(GAIN, { zone: 'command' })], []], hands: [[whelp(), goblin()], []] });
    t.cast(0, 'Test Whelp');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test Goblin');
    expect(t.life(0)).toBe(41);
    const field = playTable({ battlefield: [[elder(GAIN, { zone: 'command' })], []], hands: [[whelp()], []] });
    field.cast(0, 'Test Whelp');
    expect(field.life(0)).toBe(40);
    const both = playTable({ battlefield: [[elder(GAIN, BOTH)], []], hands: [[whelp()], []] });
    both.cast(0, 'Test Whelp');
    expect(both.life(0)).toBe(41);
    const silent = playTable({ command: [[elder(GAIN, {})], []], hands: [[whelp()], []] });
    silent.cast(0, 'Test Whelp');
    expect(silent.life(0)).toBe(40);
  });

  it('"if ~ is in the command zone or on the battlefield" is looked at again as the ability resolves (CR 603.4)', () => {
    const WARDEN = 'Whenever you cast a Dragon spell, if ~ is in the command zone or on the battlefield, you gain 1 life.';
    const warden = () => written('Test Warden', 'Legendary Creature — Dragon', '{4}', WARDEN, { pt: '5/5' });
    expect(warden().extra).toMatchObject([{ kind: 'triggered', conf: 'understood', zone: 'command', alsoIn: ['battlefield'] }]);
    const banish = () => written('Test Banish', 'Instant', '{1}', 'Exile target creature.');
    const stays = playTable({ battlefield: [[warden()], []], hands: [[whelp(), banish()], []] });
    stays.cast(0, 'Test Whelp');
    expect(stays.life(0)).toBe(41);
    // Exiled with the ability on the stack: it is in neither zone, and the ability does nothing.
    const gone = playTable({ battlefield: [[warden()], []], hands: [[whelp(), banish()], []] });
    gone.put(0, 'Test Whelp');
    gone.cast(0, 'Test Banish', aimAt(['Test Warden']));
    expect([gone.sc.find('Test Warden').zone, gone.sc.find('Test Whelp').zone, gone.life(0)]).toStrictEqual(['exile', 'battlefield', 40]);
  });

  it('a commander that triggers from there does not lend its other, battlefield-only abilities: no "additional time" for a creature (CR 603.2d, 113.6)', () => {
    const twice = (): CardSpec => {
      const card = written('Test Elder', 'Legendary Creature — Dragon', '{4}', 'Whenever you cast a Dragon spell, you gain 1 life.\nIf a triggered ability of a creature you control triggers, that ability triggers an additional time.', { pt: '5/5' });
      expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
      // Only the first ability says it works from the command zone.
      card.extra = card.extra.map((a, i) => (i === 0 ? ({ ...a, ...BOTH }) as AbilityIR : a));
      return asCommander(card);
    };
    const seer = () => written('Test Seer', 'Creature — Goblin', '{2}', 'Whenever you cast a Dragon spell, you gain 2 life.', { pt: '1/1' });
    const away = playTable({ command: [[twice()], []], battlefield: [[seer()], []], hands: [[whelp()], []] });
    away.cast(0, 'Test Whelp');
    expect(away.life(0)).toBe(43);
    // On the battlefield the same card does double the creature's trigger, and its own.
    const here = playTable({ battlefield: [[twice(), seer()], []], hands: [[whelp()], []] });
    here.cast(0, 'Test Whelp');
    expect(here.life(0)).toBe(46);
  });
});
