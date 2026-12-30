import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../../effects.js';
import type { AbilityIR } from '../../ir.js';
import { compileText } from '../compile.js';
import { explainAbility } from '../explain.js';

const bare = (a: AbilityIR): unknown => { const { conf: _c, span: _s, why: _w, ...rest } = a as AbilityIR & { why?: string; span?: unknown }; return rest; };
const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0] as AbilityIR;
};
const B = { kind: 'color', c: 'B' } as const;
const G = { kind: 'color', c: 'G' } as const;

describe('cast permissions and costs as cards write them (grammar/casts.ts)', () => {
  it.each<[string, boolean, unknown]>([
    ['Spectacle {B}', false, { kind: 'keyword', kw: 'spectacle', cost: { mana: [B], parts: [] } }],
    ['Escape—{1}{G}, Exile two other cards from your graveyard.', false,
      { kind: 'keyword', kw: 'escape', cost: { mana: [{ kind: 'generic', n: 1 }, G], parts: [{ k: 'exile', what: { t: 'choose', filter: { controller: 'you', other: true, zone: 'graveyard' } }, n: 2 }] } }],
    ['You may cast creature and enchantment spells as though they had flash.', false, { kind: 'static', mods: [{ rule: { k: 'flashFor', spells: { types: ['creature', 'enchantment'] }, who: 'you' } }] }],
    // A slip in the number ("it" of several spells) reads the same.
    ['You may cast Wizard spells as though it had flash.', false, { kind: 'static', mods: [{ rule: { k: 'flashFor', spells: { subtypes: ['Wizard'] }, who: 'you' } }] }],
    ['You may cast spells as though they had flash.', false, { kind: 'static', mods: [{ rule: { k: 'flashFor', spells: {}, who: 'you' } }] }],
    ['You may look at the top card of your library any time.', false, { kind: 'static', mods: [{ rule: { k: 'lookAtTop', who: 'you' } }] }],
    ['You may play lands and cast spells from the top of your library.', false, { kind: 'static', mods: [{ rule: { k: 'castFrom', zone: 'library', cards: {}, who: 'you', play: true } }] }],
    ['You may cast creature spells from the top of your library.', false, { kind: 'static', mods: [{ rule: { k: 'castFrom', zone: 'library', cards: { types: ['creature'] }, who: 'you' } }] }],
    ['As an additional cost to cast this spell, you may sacrifice a creature.', true,
      { kind: 'static', mods: [{ rule: { k: 'additionalCost', cost: { parts: [{ k: 'sacrifice', what: { t: 'choose', filter: { types: ['creature'] } }, n: 1 }] }, optional: true } }] }],
    ['You may cast ~ from your hand for {B} if you control a Swamp.', false,
      { kind: 'static', mods: [{ rule: { k: 'altCost', cost: { mana: [B], parts: [] }, cond: { c: 'controls', filter: { subtypes: ['Swamp'] } }, from: 'hand' } }] }],
    ['Exile the top card of your library. Until end of turn, you may play that card without paying its mana cost.', true,
      { kind: 'spell', effect: { steps: [{ op: 'impulse', who: 'you', n: 1, dur: 'untilEOT', free: true }] } }],
    ['Exile the top two cards of your library. You may play them this turn, and spells you cast this way cost {1} less to cast.', true,
      { kind: 'spell', effect: { steps: [{ op: 'impulse', who: 'you', n: 2, dur: 'untilEOT', less: [{ kind: 'generic', n: 1 }] }] } }],
    ['When ~ enters, sacrifice it unless it escaped.', false,
      { kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false, effect: { steps: [{ op: 'if', cond: { c: 'not', cond: { c: 'escaped' } }, then: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } }] } }],
  ])('%s', (text, isSpell, ir) => {
    const a = one(text, isSpell);
    expect(bare(a)).toStrictEqual(ir);
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it.each([
    'Exile the top two cards of your library. This turn, you may play those cards without paying their mana costs.',
    'Exile the top two cards of your library. You may play those cards this turn without paying their mana costs.',
    'Exile the top two cards of your library. You may play those cards without paying their mana costs this turn.',
  ])('reads the same leave in each order it is said: %s', (text) => {
    expect(bare(one(text, true))).toStrictEqual({ kind: 'spell', effect: { steps: [{ op: 'impulse', who: 'you', n: 2, dur: 'untilEOT', free: true }] } });
  });

  it.each<[string, object]>([
    ['You may play it this turn.', { dur: 'untilEOT', play: true }],
    ['You may cast it this turn without paying its mana cost.', { dur: 'untilEOT', free: true }],
    ['Until your next turn, you may play it.', { dur: 'untilYourNextTurn', play: true }],
    ['Until end of turn, you may cast it.', { dur: 'untilEOT' }],
    ['For as long as that card remains exiled, you may cast it, and mana of any type can be spent to cast it.', { dur: 'permanent', anyMana: true }],
    ['You may cast it for as long as it remains exiled.', { dur: 'permanent' }],
  ])('says how long, and on what terms, a card may be cast: %s', (text, terms) => {
    const a = one('Exile target card from your graveyard. ' + text, true);
    expect(a.kind === 'spell' && a.effect.steps[1]).toStrictEqual({ op: 'mayCast', what: { t: 'it' }, ...terms });
  });

  it('"you may cast that card this turn" is a permission, "without paying its mana cost" with no time a cast now', () => {
    const later = one('Exile target card from your graveyard. You may cast it this turn.', true);
    expect(later.kind === 'spell' && later.effect.steps.map((s) => s.op)).toStrictEqual(['exile', 'mayCast']);
    const now = one('Exile target instant card from your graveyard. You may cast it without paying its mana cost.', true);
    expect(now.kind === 'spell' && now.effect.steps[1]).toStrictEqual({ op: 'castNow', what: { t: 'it' }, free: true, optional: true });
    const chosen = one('Choose target artifact card in your graveyard. You may cast that card this turn.', true);
    expect(chosen.kind === 'spell' && chosen.effect.steps).toMatchObject([{ op: 'mayCast', what: { t: 'target', i: 0 }, dur: 'untilEOT' }]);
    expect([later, now, chosen].map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true], ['understood', true], ['understood', true]]);
  });

  it('"Whenever you cast a spell from exile this way" is the trigger of the permission before it', () => {
    const got = compileText('{2}, {T}: Exile the top card of your library. You may play it this turn. Whenever you cast a spell from exile this way, you gain 1 life.');
    expect(got.map((a) => a.kind)).toStrictEqual(['activated', 'triggered']);
    const trigger = got[1] as AbilityIR;
    expect(trigger.kind === 'triggered' && trigger.when).toStrictEqual({ ev: 'cast', whose: 'your', from: ['exile'], thisWay: true });
    expect(explainAbility(trigger)).toBe('Whenever you cast a spell from exile this way, you gain 1 life.');
    expect(got.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true], ['understood', true]]);
  });

  it.each<[string, boolean]>([
    // A card of another player's graveyard is not a permission the engine keeps.
    ["Choose target artifact card in an opponent's graveyard. You may cast that card this turn.", true],
    // A condition nobody reads: the other cost is not offered.
    ['You may cast ~ from your hand for {B} if the moon is full.', false],
    // One of several, with conditions on the card: not read.
    ['Exile the top two cards of your library. Until end of turn, you may play one of them without paying its mana cost if it has mana value 2 or less, and put the other into your graveyard.', true],
    ['As an additional cost to cast this spell, you may dance a jig.', true],
    ['You may play cards exiled with ~.', false],
    ['Escape—{1}{G}, Juggle three geese.', false],
    // Not ability words: the rules give these labels a meaning, so the line does not always apply.
    ['Solved — You may look at the top card of your library any time.', false],
    ['Max speed — You may cast ~ from your graveyard.', false],
  ])('left by hand: %s', (text, isSpell) => {
    const got = compileText(text, { isSpell });
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((a) => a.conf === 'understood' && isAutomatic(a))).toBe(false);
  });
});
