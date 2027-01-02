// Mana for special actions, for levels of a Class and for disturb (CR 106.6, 116.2, 702.146a, 717.2): what it
// pays for, and that mana "only to activate abilities" does not pay for a special action, which is none.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playedWhole, readCard, written, type Chooser } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const pay: Chooser = (p) => (p.body.k === 'pay' ? { k: 'pay', plan: p.body.plan } : undefined);
const shade = readCard('Test Shade', 'Creature — Spirit', '{9}', 'Morph {C}', '4/4');
const relic = readCard('Test Relic', 'Artifact', '{9}', 'Morph {C}');
const omen = readCard('Test Omen', 'Sorcery', '{9}', 'Foretell {C}\nYou gain 1 life.');
const school = readCard('Test School', 'Enchantment — Class', '{9}', '(Gain the next level as a sorcery to add its ability.)\n{C}: Level 2\nCreatures you control have vigilance.\n{9}: Level 3\nCreatures you control have trample.');
const well = readCard('Test Well', 'Enchantment', '{9}', '{C}: You gain 1 life.');
const hall = written('Attic // Cellar', 'Enchantment — Room', '{C} // {C}', 'Whenever a creature you control dies, you gain 2 life.\n\n---\n\nWhen you unlock this door, you gain 1 life.', { layout: 'split' });
const back = written('Test Shroud', 'Enchantment', '', 'You have hexproof.');
const ghost = written('Test Ghost', 'Creature — Spirit', '{9}', 'Flying\nDisturb {C}', { pt: '1/1', back });

/** Whether two {C} with these words pay for the ability whose text is like this, or for the card. */
function pays(words: string, card: CardSpec, ability: RegExp | 'cast', over: { down?: true; face?: 'back' } = {}): boolean {
  const mine = readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {C}{C}. ' + words);
  const where = ability === 'cast' ? (over.face ? 'grave' : 'hand') : /Foretell/.test(ability.source) ? 'hand' : 'field';
  const t = playedWhole({ pools: ['', ''], battlefield: [[mine, ...(where === 'field' ? [card] : [])], []], hands: [where === 'hand' ? [card] : [], []], graveyards: [where === 'grave' ? [card] : [], []], libraries: [[basic('Forest')], [basic('Forest')]] });
  const name = card.card.name;
  if (over.down) t.sc.find(name).status.faceDown = true;
  const id = where === 'field' ? t.sc.state.zones.battlefield[1]! : t.sc.id(name);
  t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
  const left = (): number => t.sc.state.players[0]?.pool.length ?? 0;
  // What cannot be paid is asked for again: once is enough to know.
  let asked = '';
  const once: Chooser = (p, at) => {
    if (p.body.k === 'pay') {
      const now = JSON.stringify([p.body, at.sc.state.players[0]?.pool]);
      if (now === asked) throw new Error('asked to pay the same again');
      asked = now;
    }
    return pay(p, at);
  };
  try {
    if (ability === 'cast') t.d.act(0, { t: 'cast', obj: id, face: over.face ?? 'front' });
    else t.d.act(0, { t: 'activate', obj: id, ability: chars(t.sc.state, t.sc.lib, id).abilities.findIndex((a) => a.ir.kind === 'activated' && ability.test(a.ir.span.text)) });
    t.settle(once);
  } catch { return false; }
  return left() < 2;
}
const only = (what: string) => 'Spend this mana only to ' + what + '.';

describe('mana for one special action', () => {
  it.each<[string, CardSpec, RegExp | 'cast', { down?: true; face?: 'back' }]>([
    ['turn permanents face up', shade, /^Turn it face up/, { down: true }],
    ['cast face-down spells or to turn creatures face up', shade, /^Turn it face up/, { down: true }],
    ['foretell a card from your hand or cast an instant or sorcery spell', omen, /^Foretell/, {}],
    ['cast an instant or sorcery spell or to gain a Class level', school, /Level 2/, {}],
    ['cast Room spells and unlock doors', hall, /^Unlock/, {}],
    ['pay a disturb cost or cast an instant or sorcery spell', ghost, 'cast', { face: 'back' }],
  ])('%s', (what, card, ability, over) => {
    if (card !== omen) expect(pays(only(what), card, ability, over)).toBe(true);
    // And for nothing else: not for a plain ability, nor another special action.
    expect(pays(only(what), well, /gain 1 life/)).toBe(false);
    // "Only to activate abilities": a Class level is one, the special actions are none (CR 116.2, 717.2).
    expect(pays(only('activate abilities'), card, ability, over)).toBe(card === school);
  });
  it('foretelling costs {2}', () => {
    expect([pays(only('foretell cards'), omen, /^Foretell/), pays(only('unlock doors'), omen, /^Foretell/)]).toStrictEqual([true, false]);
  });
  it('the back face from a graveyard is no spell of any other kind', () => {
    expect(pays(only('cast a creature spell'), ghost, 'cast', { face: 'back' })).toBe(false);
    expect(pays(only('cast an enchantment spell'), ghost, 'cast', { face: 'back' })).toBe(true);
  });
  it('a face-down spell', () => {
    const table = () => {
      const t = playedWhole({ pools: ['', ''], battlefield: [[readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {C}{C}{C}. ' + only('cast face-down spells'))], []], hands: [[shade, creature('Test Ox', '{3}', 2, 2)], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
      return t;
    };
    expect(() => table().put(0, 'Test Ox', pay)).toThrow();
    const t = table();
    t.cast(0, 'Test Shade', (p, x) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((w) => /face down/i.test(w))] } : pay(p, x)));
    expect([t.sc.find('Test Shade').zone, t.sc.find('Test Shade').status.faceDown]).toStrictEqual(['battlefield', true]);
  });
});

describe('other words for what it is for', () => {
  const free = readCard('Test Gift', 'Instant', '{C}', 'You gain 3 life.');
  it('spells from anywhere but the hand, and no spell at all', () => {
    expect([pays(only('cast a spell from anywhere other than your hand'), free, 'cast'), pays("This mana can't be spent to cast spells.", free, 'cast')]).toStrictEqual([false, false]);
    expect([pays(only('cast a spell from anywhere other than your hand'), ghost, 'cast', { face: 'back' }), pays("This mana can't be spent to cast spells.", well, /gain 1 life/)]).toStrictEqual([true, true]);
  });
  it('{U} for each card you have drawn this turn', () => {
    const t = playedWhole({ pools: ['', ''], battlefield: [[readCard('Test Rock', 'Artifact', '{1}', "{T}: Add {C} for each card you've drawn this turn.")], []], hands: [[readCard('Test Look', 'Instant', '{0}', 'Draw two cards.')], []], libraries: [[basic('Forest'), basic('Forest'), basic('Forest')], []] });
    t.cast(0, 'Test Look');
    t.activate(0, 'Test Rock', 0);
    expect(t.sc.state.players[0]?.pool.length).toBe(2);
  });
  it.each(['pay cumulative upkeep costs', 'cast a spell that shares a watermark with this land', 'pay a morph cost', 'turn lands'])('leaves "%s" to the players', (what) => {
    expect(written('Test Rock', 'Artifact', '{1}', '{T}: Add {C}. ' + only(what)).extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});
