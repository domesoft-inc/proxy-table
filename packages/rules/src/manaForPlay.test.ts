// What mana may be spent on and what it does for the spell (CR 106.6, 101.2): "only to cast kicked
// spells", "can't be spent to cast spells from your hand", "and that spell can't be countered",
// "it gains haste"; and when an ability may be activated: "only once", "or if" (CR 602.5b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { ObjId } from './state.js';
import { both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, placed } from './testing/scenario.js';

const pay: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const rock = (text: string) => placed(readCard('Test Rock', 'Artifact', '{1}', text), {});
const ox = (name = 'Test Ox') => creature(name, '{1}', 2, 2);
const gift = () => readCard('Test Gift', 'Instant', '{1}', 'You gain 3 life.');
/** Whether a card in hand can be paid for with the one mana of the rock and nothing else. */
function pays(text: string, card: CardSpec, choose: Chooser = pay): boolean {
  const t = playTable({ pools: ['', ''], battlefield: [[rock(text)], []], hands: [[card], []] });
  t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
  const name = card.card.name;
  try { t.put(0, name, choose); } catch { return false; }
  return t.sc.state.players[0]?.pool.length === 0 && t.sc.find(name).zone === 'stack';
}

describe('what the mana may be spent on', () => {
  it('one purpose or another', () => {
    const either = '{T}: Add {C}. Spend this mana only to activate an ability or cast an artifact spell.';
    expect([pays(either, readCard('Test Toy', 'Artifact', '{1}', '')), pays(either, gift())]).toStrictEqual([true, false]);
    const rockAnd = (text: string) => { const t = playTable({ pools: ['', ''], battlefield: [[rock(text), placed(readCard('Test Well', 'Enchantment', '{1}', '{1}: You gain 1 life.'), {})], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
      try { t.activate(0, 'Test Well', 0, pay); } catch { return 0; }
      return t.life(0) - 40; };
    expect([rockAnd(either), rockAnd('{T}: Add {C}. Spend this mana only to activate abilities of artifact sources.'), rockAnd("{T}: Add {C}. This mana can't be spent to cast nonartifact spells.")]).toStrictEqual([1, 0, 1]);
  });
  it('not on spells from hand, not on nonartifact spells', () => {
    expect(pays("{T}: Add {C}. This mana can't be spent to cast spells from your hand.", ox())).toBe(false);
    const toys = "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.";
    expect([pays(toys, ox()), pays(toys, readCard('Test Toy', 'Artifact', '{1}', ''))]).toStrictEqual([false, true]);
  });
  it('kicked spells', () => {
    const kick = readCard('Test Kick', 'Instant', '{0}', 'Kicker {1}\nYou gain 1 life. If this spell was kicked, you gain 4 life instead.');
    const yes: Chooser = (p, t) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : pay(p, t));
    const only = '{T}: Add {C}. Spend this mana only to cast kicked spells.';
    expect([pays(only, kick, yes), pays(only, gift())]).toStrictEqual([true, false]);
  });
  it('spells from exile, and the chosen type or a legendary creature', () => {
    expect(pays('{T}: Add {C}. Spend this mana only to cast spells from exile.', ox())).toBe(false);
    const crest = '{T}: Add {C}. Spend this mana only to cast an Elf spell or a legendary creature spell.';
    const elf = (type: string) => readCard('Test Elf', type, '{1}', '', '1/1');
    expect([pays(crest, elf('Creature — Elf')), pays(crest, elf('Legendary Creature — Orc')), pays(crest, elf('Creature — Orc'))]).toStrictEqual([true, true, false]);
  });
});

describe("a spell that can't be countered", () => {
  const no = () => readCard('Test No', 'Instant', '{1}', 'Counter target spell.');
  /** Seat 0 casts the ox with the rock's mana or its own; seat 1 tries to counter it. Whether it resolved. */
  const lands = (withRock: boolean): boolean => {
    const t = playTable({ pools: [withRock ? '' : 'C', 'CC'], battlefield: [[rock("{T}: Add {C}. Spend this mana only to cast a creature spell, and that spell can't be countered.")], []], hands: [[ox()], [no()]] });
    if (withRock) t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    const spell: ObjId = t.put(0, 'Test Ox', pay);
    t.d.pass(0);
    t.cast(1, 'Test No', both(pay, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spell }]] } : undefined)));
    return t.sc.find('Test Ox').zone === 'battlefield';
  };
  it('by the mana it was cast with', () => { expect([lands(true), lands(false)]).toStrictEqual([true, false]); });
  it('by another ability', () => {
    const t = playTable({ battlefield: [[placed(readCard('Test Ward', 'Artifact', '{1}', "{1}: Target spell can't be countered."), {})], []], hands: [[ox()], [no()]] });
    const spell = t.put(0, 'Test Ox', pay);
    const at: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spell }]] } : undefined);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Ward'), ability: 0 });
    while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(0, { t: 'answer', prompt: p.id, answer: at(p, t) ?? pay(p, t) ?? p.default! }); }
    t.d.pass(0); t.d.pass(1);
    t.d.pass(0);
    t.cast(1, 'Test No', both(pay, at));
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
  });
});

describe('haste from the mana', () => {
  it.each([['If that mana is spent on a creature spell, it gains haste.', true], ['If any of that mana is spent on a creature spell, it gains haste until end of turn.', true], ['Spend this mana only to cast creature spells.', false]])('%s', (words, fast) => {
    const t = playTable({ pools: ['', ''], battlefield: [[rock('{T}: Add {C}{C}. ' + words)], []], hands: [[creature('Test Bear', '{2}', 2, 2)], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    t.cast(0, 'Test Bear', pay);
    expect([...chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear')).keywords].includes('haste')).toBe(fast);
  });
  it('so many of one symbol, and of the chosen color', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[rock('{T}: Add six {G}.')], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    expect(t.sc.state.players[0]?.pool.map((u) => u.type).join('')).toBe('GGGGGG');
  });
});

describe('when an ability may be activated', () => {
  const well = (text: string) => placed(readCard('Test Well', 'Enchantment', '{1}', text), {});
  const again = (t: PlayTable): boolean => { try { t.activate(0, 'Test Well', 0, pay); return true; } catch { return false; } };
  it('only once, also on a later turn', () => {
    const t = playTable({ battlefield: [[well('{1}: You gain 1 life. Activate only once.')], []] });
    expect([again(t), again(t)]).toStrictEqual([true, false]);
    t.sc.state.turn.number += 2;
    t.sc.find('Test Well').usedAbilities = [];
    expect(again(t)).toBe(false);
  });
  it('one condition or the other', () => {
    const text = '{1}: You gain 1 life. Activate only if you control a basic land or if you control an Elf.';
    const elf = placed(readCard('Test Elf', 'Creature — Elf', '{G}', '', '1/1'), {});
    expect([[well(text)], [well(text), placed(basic('Forest'), {})], [well(text), elf]].map((field) => again(playTable({ battlefield: [field, []] })))).toStrictEqual([false, true, true]);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    "{T}: Add {C}. Spend this mana only to cast spells with watermarks.",
    "{T}: Add {C}. Spend this mana only to cast creature spells or to pay cumulative upkeep costs.",
    "{T}: Add {C}. This mana can't be spent to pay generic mana costs.",
    '{T}: Add {C}{C}. If any of that mana is spent on a creature spell, it enters with an additional +1/+1 counter on it.',
    '{T}: Add {C}. If that mana is spent on a creature spell, draw a card.',
    '{T}: Add {G}{G}. Activate only once.',
    "{1}: Target permanent can't be countered.",
    '{1}: Draw a card. Activate only as an instant.',
  ])('%s', (text) => {
    expect(written('Test Odd', 'Artifact', '{3}', text).extra.every(isAutomatic)).toBe(false);
  });
});
