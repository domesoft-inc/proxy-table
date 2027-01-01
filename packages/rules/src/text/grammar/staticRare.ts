// Static abilities one or two cards print, of what attacked before, who is attacked, and abilities nobody may activate (CR 506.2, 508.1, 602.5, 702.14, 702.29).
import type { ConditionIR, Ref, RuleModIR, StaticIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, punct, seq, word } from './kit.js';
import { condition, whileFirst } from './condition.js';
import { filterPhrase } from './filter.js';
import type { StaticRead } from './static.js';
import { affected } from './static.js';

const rule = (r: RuleModIR): StaticIR => ({ rule: r });
const SELF = { t: 'self' as const };
const before = (what: Ref): ConditionIR => ({ c: 'turnFact', fact: { k: 'attackedLastTurn', what } });

/** "~ can't attack if it attacked during your last turn", "... doesn't untap during its controller's untap step if ..." (CR 508.1, 502.3). */
const afterAttacking: P<StaticRead> = alt<P<StaticRead>[]>(
  map(lit("~ can't attack if it attacked during your last turn"), () => ({ mods: [rule({ k: 'cantAttack', affected: SELF })], cond: before(SELF) })),
  map(lit("~ doesn't untap during your untap step if it attacked during your last turn"), () => ({ mods: [rule({ k: 'doesntUntap', affected: SELF })], cond: before(SELF) })),
  map(lit("enchanted creature doesn't untap during its controller's untap step if it attacked during its controller's last turn"), () =>
    ({ mods: [rule({ k: 'doesntUntap', affected: { t: 'enchanted' as const } })], cond: before({ t: 'enchanted' }) })),
);

/** "... can't attack or block, and its activated abilities with {T} in their costs can't be activated" (CR 602.5). */
const tappingOff: P<StaticRead> = map(seq(lazy(() => affected), lit("can't attack or block"), opt(punct(',')), word('and'), word('its', 'their'), lit("activated abilities with {T} in their costs can't be activated")), ([who]) => ({ mods: [
  rule({ k: 'cantAttack', affected: who }), rule({ k: 'cantBlock', affected: who }), rule({ k: 'cantActivate', affected: who, tapping: true }),
] }));

const noCycling: P<StaticRead> = map(lit("players can't cycle cards"), () => ({ mods: [rule({ k: 'playerCant', who: 'eachPlayer', what: 'activate', cycling: true })] }));

/** "As long as ~ is attacking, defending player can't cast spells" (CR 508.5, 601.3): said only by what attacks. */
const defenderSilent: P<StaticRead> = map(seq(opt(whileFirst), lit("defending player can't cast"), filterPhrase), ([cond, , f]) => {
  const { zone, ...filter } = f.f;
  return !f.plural || zone !== 'stack' || f.f.controller !== undefined ? null
    : { mods: [rule({ k: 'playerCant', who: 'defendingPlayer', what: 'cast', ...(Object.keys(filter).length > 0 ? { filter } : {}) })], ...(cond ? { cond } : {}) };
});

/** "~ can't attack alone unless it has a +1/+1 counter on it" (CR 506.5, 508.1c). */
const aloneUnless: P<StaticRead> = map(seq(lit("~ can't attack alone unless"), lazy(() => condition)), ([, c]) =>
  ({ mods: [rule({ k: 'cantAttackUnless', affected: SELF, cond: { c: 'controls', filter: { types: ['creature'], attacking: true } } })], cond: { c: 'not', cond: c } }));

/** "~ can't be the target of spells unless it attacked or blocked this turn" (CR 115.4). */
const hiddenUnless: P<StaticRead> = map(seq(lit("~ can't be the target of spells unless"), lazy(() => condition)), ([, c]) =>
  ({ mods: [rule({ k: 'objectCant', affected: SELF, what: 'beTargeted', by: { spells: {}, who: 'anyone' } })], cond: { c: 'not', cond: c } }));

export const rareStatics: P<StaticRead>[] = [afterAttacking, tappingOff, noCycling, defenderSilent, aloneUnless, hiddenUnless];
