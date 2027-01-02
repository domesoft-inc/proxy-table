import { describe, expect, it } from 'vitest';
import type { AbilityIR, TriggerIR } from '../../ir.js';
import { compileText } from '../compile.js';
import { explainAbility } from '../explain.js';
import { lex } from '../lexer.js';
import { PLAIN_CTX } from './kit.js';
import { trigger } from './triggerEvents.js';

const self = { nameIsSelf: true as const };
const creature = { types: ['creature' as const] };
/** The trigger read from the front of the words, and how many tokens it took; null when none. */
const head = (text: string): { when: TriggerIR; rest: number } | null => {
  const toks = lex(text);
  const r = trigger(toks, 0, PLAIN_CTX);
  return r ? { when: r.v, rest: toks.length - r.i } : null;
};

describe('more trigger events (CR 603.2)', () => {
  it.each<[string, TriggerIR]>([
    ['Whenever you sacrifice a Treasure', { ev: 'sacrificed', whose: 'your', filter: { subtypes: ['Treasure'] } }],
    ['Whenever an opponent sacrifices a permanent', { ev: 'sacrificed', whose: 'opponent' }],
    ['Whenever you sacrifice another creature', { ev: 'sacrificed', whose: 'your', filter: { types: ['creature'], other: true } }],
    ['Whenever a player sacrifices one or more creatures', { ev: 'sacrificed', whose: 'each', oneOrMore: true, filter: creature }],
    ['Whenever an opponent discards a card', { ev: 'discards', whose: 'opponent' }],
    ['Whenever you discard a creature card', { ev: 'discards', whose: 'your', filter: creature }],
    ['Whenever you discard one or more cards', { ev: 'discards', whose: 'your', oneOrMore: true }],
    ['Whenever you put one or more counters on a creature you control', { ev: 'countersPut', whose: 'your', oneOrMore: true, filter: { types: ['creature'], controller: 'you' } }],
    ['Whenever you put one or more +1/+1 counters on ~', { ev: 'countersPut', whose: 'your', oneOrMore: true, counter: '+1/+1', filter: self }],
    ['Whenever a +1/+1 counter is put on ~', { ev: 'countersPut', counter: '+1/+1', filter: self }],
    ['Whenever one or more counters are put on a creature', { ev: 'countersPut', oneOrMore: true, filter: creature }],
    ['Whenever you remove a time counter from ~', { ev: 'counterRemoved', whose: 'your', counter: 'time', filter: self }],
    ['Whenever a counter is removed from ~', { ev: 'counterRemoved', filter: self }],
    ['Whenever a card is exiled from a graveyard', { ev: 'exiled', from: ['graveyard'] }],
    ['Whenever a creature card is exiled from your graveyard', { ev: 'exiled', filter: creature, from: ['graveyard'], fromWhose: 'your' }],
    ['Whenever a creature you control is exiled', { ev: 'exiled', filter: { types: ['creature'], controller: 'you' }, from: ['battlefield'] }],
    ['When ~ is exiled', { ev: 'exiled', filter: self, from: ['battlefield'] }],
    ['Whenever a card leaves your graveyard', { ev: 'leavesGraveyard', whose: 'your' }],
    ['Whenever one or more creature cards leave your graveyard', { ev: 'leavesGraveyard', oneOrMore: true, filter: creature, whose: 'your' }],
    ['Whenever a card is put into a graveyard from a library', { ev: 'putIntoGraveyard', filter: { token: false }, from: ['library'] }],
    ['Whenever a creature card is put into your graveyard from anywhere', { ev: 'putIntoGraveyard', filter: { types: ['creature'], token: false }, whose: 'your' }],
    ['Whenever an opponent loses life', { ev: 'losesLife', whose: 'opponent' }],
    ['Whenever you activate an ability of an artifact', { ev: 'activates', whose: 'your', filter: { types: ['artifact'] } }],
    ['Whenever an opponent activates an ability', { ev: 'activates', whose: 'opponent' }],
    ['Whenever you play a land', { ev: 'playsLand', whose: 'your' }],
    ['Whenever you play a card from exile', { ev: 'cast', whose: 'your', from: ['exile'], or: [{ ev: 'playsLand', whose: 'your', from: ['exile'] }] }],
    ['Whenever you cast a spell from exile', { ev: 'cast', whose: 'your', from: ['exile'] }],
    ['Whenever you cast an instant or sorcery from exile', { ev: 'cast', whose: 'your', filter: { types: ['instant', 'sorcery'] }, from: ['exile'] }],
    ['Whenever you cast a creature spell from your graveyard', { ev: 'cast', whose: 'your', filter: creature, from: ['graveyard'], fromWhose: 'your' }],
    ['Whenever another creature enters from exile', { ev: 'enters', filter: { types: ['creature'], other: true }, from: ['exile'] }],
    ['Whenever a creature enters the battlefield from your graveyard', { ev: 'enters', filter: creature, from: ['graveyard'], fromWhose: 'your' }],
    ['Whenever you attack with three or more creatures', { ev: 'attacks', whose: 'your', oneOrMore: true, filter: { types: ['creature'], controller: 'you' }, attackers: ['>=', 3] }],
    ['Whenever an opponent attacks you with 3 or more creatures', { ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, attackers: ['>=', 3], defender: 'you' }],
    ['Whenever an opponent attacks you', { ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, defender: 'you' }],
    ['Whenever an opponent attacks you or a planeswalker you control', { ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, defender: 'youOrYours' }],
    ['Whenever an opponent attacks you and/or one or more planeswalkers you control', { ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, defender: 'youOrYours' }],
    ['Whenever a creature attacks you and/or one or more planeswalkers you control', { ev: 'attacks', filter: creature, defender: 'youOrYours' }],
    ['Whenever an opponent attacks a player other than you', { ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, defender: 'notYou' }],
    ['Whenever ~ and at least two other creatures attack', { ev: 'attacks', filter: self, alongside: ['>=', 2] }],
    ['Whenever you block with two or more creatures', { ev: 'blocks', oneOrMore: true, filter: { types: ['creature'], controller: 'you' }, attackers: ['>=', 2] }],
    ['Whenever a permanent you control deals noncombat damage', { ev: 'dealsDamage', filter: { controller: 'you', zone: 'battlefield' }, noncombat: true }],
    ['Whenever ~ deals noncombat damage to an opponent', { ev: 'dealsDamage', filter: self, noncombat: true, whose: 'opponent' }],
  ])('%s', (text, when) => {
    expect(head(text + ', draw a card.')).toStrictEqual({ when, rest: 5 });
  });

  it.each<[string, TriggerIR]>([
    ['Whenever you cast a spell or a creature you control attacks', { ev: 'cast', whose: 'your', or: [{ ev: 'attacks', filter: { types: ['creature'], controller: 'you' } }] }],
    ['Whenever an opponent discards a card or a creature dies', { ev: 'discards', whose: 'opponent', or: [{ ev: 'dies', filter: creature }] }],
    // The second event without its subject: the first one's.
    ['Whenever you cast an artifact spell or activate an ability of an artifact', { ev: 'cast', filter: { types: ['artifact'] }, whose: 'your', or: [{ ev: 'activates', whose: 'your', filter: { types: ['artifact'] } }] }],
    ['Whenever a creature you control dies or is exiled', { ev: 'dies', filter: { types: ['creature'], controller: 'you' }, or: [{ ev: 'exiled', filter: { types: ['creature'], controller: 'you' }, from: ['battlefield'] }] }],
    ['Whenever ~ deals combat damage to a player or blocks a creature', { ev: 'dealsDamage', filter: self, whose: 'each', combat: true, or: [{ ev: 'blocks', filter: self, opposing: creature }] }],
    // "during an opponent's turn" between two events belongs to the first.
    ["Whenever you cast a spell during an opponent's turn or attack with three or more creatures", { ev: 'cast', whose: 'your', turn: 'notYours', or: [{ ev: 'attacks', whose: 'your', oneOrMore: true, filter: { types: ['creature'], controller: 'you' }, attackers: ['>=', 3] }] }],
    // The number is said of both.
    ['Whenever you attack or block with three or more creatures', { ev: 'attacks', whose: 'your', filter: { types: ['creature'], controller: 'you' }, oneOrMore: true, attackers: ['>=', 3], or: [{ ev: 'blocks', oneOrMore: true, filter: { types: ['creature'], controller: 'you' }, attackers: ['>=', 3] }] }],
  ])('a list: %s', (text, when) => {
    expect(head(text + ', draw a card.')).toStrictEqual({ when, rest: 5 });
  });

  it.each<[string, TriggerIR['ev'], number]>([
    // The words after the first event stay in the text, unread, for the players.
    ['Whenever you cast a spell or a creature you control attacks, put a +1/+1 counter on it.', 'cast', 14],
    ['Whenever you cast a spell or a creature dies during your turn, draw a card.', 'cast', 12],
    ['Whenever you cast a spell or the moon rises, draw a card.', 'cast', 9],
    ['Whenever a creature an opponent controls attacks or activates an ability, draw a card.', 'attacks', 9],
    ['Whenever a creature enters the battlefield from your hand, draw a card.', 'enters', 8],
    ['Whenever you activate an ability of a creature card in your graveyard, draw a card.', 'activates', 12],
    ['Whenever you attack with three or more creatures you control, draw a card.', 'attacks', 12],
  ])('not read past its first event: %s', (text, ev, rest) => {
    const got = head(text);
    expect(got?.when.ev).toBe(ev);
    expect(got?.when.or).toBeUndefined();
    expect(got?.rest).toBe(rest);
    // An event that was not read to its comma never triggers by itself (compile.ts, the rule in finish).
    expect(compileText(text).map((a) => a.kind)).toStrictEqual(['unread']);
  });
});

it('"another player" could be another than you or than the attacker: not read at all', () => {
  expect(head('Whenever an opponent attacks another player, draw a card.')).toBeNull();
  expect(compileText('Whenever an opponent attacks another player, draw a card.').map((a) => a.kind)).toStrictEqual(['unread']);
});

it.each([
  'Whenever you discard one or more cards, draw a card for each of them.',
  'Whenever you sacrifice one or more Foods, put a +1/+1 counter on it.',
  'Whenever one or more land cards are put into your graveyard from your library, each of them deals 1 damage to you.',
  'Whenever you attack with eight or more creatures, it gets +4/+4 until end of turn.',
])('a group event whose effect speaks of the group is not automatic: %s', (text) => {
  expect(compileText(text).every((a) => a.conf !== 'understood')).toBe(true);
});

it.each([
  'Whenever you discard one or more cards, exile them.',
  'Whenever one or more land cards are put into your graveyard from your library, put them onto the battlefield tapped.',
])('cards that moved together are all known, so what moves them on is read: %s', (text) => {
  expect(compileText(text).map((a) => a.conf)).toStrictEqual(['understood']);
});

it('a group event whose effect speaks of the player, or of the one permanent the counters went on, reads', () => {
  expect(compileText('Whenever an opponent attacks you with three or more creatures, that player loses 1 life.').map((a) => a.conf)).toStrictEqual(['understood']);
  expect(compileText('Whenever you put one or more counters on a creature you control, it gains haste until end of turn.').map((a) => a.conf)).toStrictEqual(['understood']);
});

describe('the reading in words reads back the same', () => {
  const strip = (a: AbilityIR): unknown => JSON.parse(JSON.stringify(a, (k, v: unknown) => (k === 'span' ? undefined : v)));
  it.each([
    'Whenever you sacrifice a Treasure, draw a card.',
    'Whenever an opponent sacrifices one or more creatures, draw a card.',
    'Whenever an opponent discards a card, draw a card.',
    'Whenever you discard a creature card, draw a card.',
    'Whenever you put one or more counters on a creature you control, draw a card.',
    'Whenever a +1/+1 counter is put on ~, draw a card.',
    'Whenever you remove a time counter from ~, draw a card.',
    'Whenever a card is exiled from a graveyard, draw a card.',
    'Whenever a creature you control is exiled, draw a card.',
    'Whenever a card leaves your graveyard, draw a card.',
    'Whenever a card is put into a graveyard from a library, draw a card.',
    'Whenever a creature card is put into your graveyard from anywhere, draw a card.',
    'Whenever an opponent loses life, draw a card.',
    'Whenever you activate an ability of an artifact, draw a card.',
    'Whenever you play a land, draw a card.',
    'Whenever you play a card from exile, draw a card.',
    'Whenever you cast an instant or sorcery spell from exile, draw a card.',
    'Whenever another creature enters from exile, draw a card.',
    'Whenever you attack with three or more creatures, draw a card.',
    'Whenever an opponent attacks you with three or more creatures, draw a card.',
    'Whenever an opponent attacks a player other than you, draw a card.',
    'Whenever ~ and at least two other creatures attack, draw a card.',
    'Whenever a permanent you control deals noncombat damage, draw a card.',
    'Whenever an opponent discards a card or a creature dies, draw a card.',
    "Whenever you cast a spell during an opponent's turn or attack with three or more creatures, draw a card.",
    'Whenever you attack or block with three or more creatures, draw a card.',
    'Whenever ~ deals combat damage to a player or blocks a creature, draw a card.',
    '{1}: Create a Food token. When you sacrifice a Food token this turn, draw a card.',
  ])('%s', (text) => {
    const first = compileText(text);
    expect(first.map((a) => a.conf)).toStrictEqual(['understood']);
    const again = compileText(first.map(explainAbility).join('\n'));
    expect(again.map(strip)).toStrictEqual(first.map(strip));
  });
});
