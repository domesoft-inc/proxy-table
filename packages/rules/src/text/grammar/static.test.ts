import { describe, expect, it } from 'vitest';
import type { ReplacementIR } from '../../ir.js';
import { parseWith } from '../testing.js';
import { entersReplacement, staticAbility } from './static.js';

const flying = { kind: 'keyword' as const, kw: 'flying' as const, conf: 'understood' as const };

describe('static abilities (CR 604, 613)', () => {
  it.each<[string, unknown]>([
    ['Other Soldiers you control get +1/+1', { mods: [{ layer: '7c', affected: { filter: { subtypes: ['Soldier'], controller: 'you', other: true } }, modify: { k: 'addPT', power: 1, toughness: 1 } }] }],
    ['Equipped creature gets +2/+0 and has flying', { mods: [
      { layer: '7c', affected: { t: 'equipped' }, modify: { k: 'addPT', power: 2, toughness: 0 } },
      { layer: '6', affected: { t: 'equipped' }, modify: { k: 'addAbilities', abilities: [flying] } },
    ] }],
    ['Enchanted creature gets -3/-0', { mods: [{ layer: '7c', affected: { t: 'enchanted' }, modify: { k: 'addPT', power: -3, toughness: 0 } }] }],
    ["Enchanted creature can't attack or block", { mods: [{ rule: { k: 'cantAttack', affected: { t: 'enchanted' } } }, { rule: { k: 'cantBlock', affected: { t: 'enchanted' } } }] }],
    ['Creatures you control have haste', { mods: [{ layer: '6', affected: { filter: { types: ['creature'], controller: 'you' } }, modify: { k: 'addAbilities', abilities: [{ kind: 'keyword', kw: 'haste', conf: 'understood' }] } }] }],
    ["~ can't block", { mods: [{ rule: { k: 'cantBlock', affected: { t: 'self' } } }] }],
    ["~ can't be blocked", { mods: [{ rule: { k: 'cantBeBlocked', affected: { t: 'self' } } }] }],
    ["~ can't be blocked by creatures with power 2 or less", { mods: [{ rule: { k: 'cantBeBlockedBy', affected: { t: 'self' }, by: { types: ['creature'], power: ['<=', 2] } } }] }],
    ['~ attacks each combat if able', { mods: [{ rule: { k: 'mustAttack', affected: { t: 'self' } } }] }],
    ["~ doesn't untap during your untap step", { mods: [{ rule: { k: 'doesntUntap', affected: { t: 'self' } } }] }],
    ["~ has flying as long as it's your turn", { mods: [{ layer: '6', affected: { t: 'self' }, modify: { k: 'addAbilities', abilities: [flying] } }], cond: { c: 'yourTurn' } }],
    ['During your turn, ~ has flying', { mods: [{ layer: '6', affected: { t: 'self' }, modify: { k: 'addAbilities', abilities: [flying] } }], cond: { c: 'yourTurn' } }],
    ['During your turn, you have hexproof', { mods: [{ rule: { k: 'playerCant', who: 'you', what: 'beTargeted', by: 'opponents' } }], cond: { c: 'yourTurn' } }],
    ['During your turn, you have hexproof as long as you control a Dragon', null],
    ['During your turn, ~ has flying as long as you control a Dragon', null],
    ["During an opponent's turn, ~ has flying", null],
    ['As long as you control a Dragon, ~ gets +2/+2', { mods: [{ layer: '7c', affected: { t: 'self' }, modify: { k: 'addPT', power: 2, toughness: 2 } }], cond: { c: 'controls', filter: { subtypes: ['Dragon'] } } }],
    ['Creature spells you cast cost {1} less to cast', { mods: [{ rule: { k: 'costChange', spells: { types: ['creature'] }, who: 'you', delta: [{ kind: 'generic', n: 1 }], reduce: true } }] }],
    ['You may play an additional land on each of your turns', { mods: [{ rule: { k: 'extraLandDrops', who: 'you', n: 1 } }] }],
    ['You have no maximum hand size', { mods: [{ rule: { k: 'maxHandSize', who: 'you', n: null } }] }],
    ['~ is very brave', null],
  ])('%s', (text, expected) => expect(parseWith(staticAbility, text)).toStrictEqual(expected));
});

describe('enters replacements (CR 614.1c, 614.12)', () => {
  it.each<[string, ReplacementIR[] | null]>([
    ['~ enters tapped', [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } }]],
    ['~ enters with two +1/+1 counters on it', [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind: '+1/+1', n: 2 } }]],
    ['~ enters with three additional +1/+1 counters on it', [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind: '+1/+1', n: 3 } }]],
    ['~ enters tapped with a charge counter on it', [
      { event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } },
      { event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind: 'charge', n: 1 } },
    ]],
    ['Creatures your opponents control enter tapped', [{ event: 'enter', match: { what: { types: ['creature'], controller: 'opponent' } }, apply: { k: 'entersTapped' } }]],
    ['~ enters loudly', null],
  ])('%s', (text, expected) => expect(parseWith(entersReplacement, text)).toStrictEqual(expected));
});
