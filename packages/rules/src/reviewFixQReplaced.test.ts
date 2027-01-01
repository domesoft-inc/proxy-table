// Review fixes: conditions, names, mana costs and orders that were asked of the wrong thing.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { dataSpan } from './ir.js';
import { aimAt, both, countNamed, fight, playedWhole, playTable, readCard, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, enchantment, placed } from './testing/scenario.js';
import { withinNames } from './sameNames.js';
import type { GameState } from './state.js';

const deck = (tag = 'A') => Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Wood ' + tag + i));
const spell = (text: string, name = 'Test Spell') => readCard(name, 'Sorcery', '{1}', text);

describe('"if ~ would be put into a graveyard from anywhere, ... during your turn" (CR 614.1a)', () => {
  const moth = (more: string) => readCard('Test Moth', 'Creature — Moth', '{1}', 'If Test Moth would be put into a graveyard from anywhere, exile it instead' + more + '.', '1/1');
  const rot = readCard('Test Rot', 'Instant', '{1}', 'Target player discards a card.');
  const discarded = (more: string, active: 0 | 1) => {
    const t = playedWhole({ hands: [[moth(more)], [rot]], libraries: [deck(), deck('B')], turn: { active } });
    if (active === 0) t.d.pass(0);
    t.cast(1, 'Test Rot', aimAt([0]));
    return t.sc.find('Test Moth').zone;
  };
  it('applies only while the condition holds, from the hand too', () => {
    expect([discarded(' during your turn', 0), discarded(' during your turn', 1), discarded('', 0), discarded('', 1)]).toStrictEqual(['exile', 'graveyard', 'exile', 'exile']);
  });
});

describe('a card with the same name as a Room (CR 201.2a, 709.5)', () => {
  const room = written('Attic // Cellar', 'Enchantment — Room', '{1}{B} // {4}{B}', 'You have no maximum hand size.\n\n---\n\nYou have no maximum hand size.', { layout: 'room' });
  const attic = readCard('Attic', 'Enchantment', '{1}', '');
  const SEARCH = 'For each enchantment you control, you may search your library for an enchantment card with the same name as that enchantment. Put those cards onto the battlefield, then shuffle.';
  const found = (library: CardSpec[]) => {
    const t = playTable({ hands: [[room, spell(SEARCH)], []], libraries: [[...deck(), ...library], deck('B')] });
    t.d.act(0, { t: 'cast', obj: t.hand(0)[0] as string, face: 'front' });
    t.settle();
    let max = 0;
    let from: string[] = [];
    t.cast(0, 'Test Spell', both(say(true), (p, x) => { if (p.body.k === 'chooseObjects') { from = x.names(p.body.from).sort(); max = p.body.max; } return undefined; }));
    return [from, max];
  };
  it('with one door unlocked it shares that name with the whole card, and one card is found for it', () => {
    expect(found([room])).toStrictEqual([['Attic // Cellar'], 1]);
    expect(found([room, attic])).toStrictEqual([['Attic', 'Attic // Cellar'], 1]);
  });
  it('one card for each thing, whichever of its names a card shares (CR 608.2d)', () => {
    const of: Record<string, string> = { a: 'Attic // Cellar', b: 'Attic', c: 'Cellar' };
    const held = (ids: string[], limits: Record<string, number>) => withinNames(ids, limits, (id) => of[id] as string).join('');
    expect([held(['a', 'b', 'c'], { attic: 1, cellar: 1 }), held(['a', 'b'], { 'attic // cellar': 1, cellar: 1 }), held(['b', 'c'], { 'attic // cellar': 1 }), held(['b'], { constructor: 1, cellar: 2 })])
      .toStrictEqual(['ab', 'ab', 'b', '']);
  });
});

describe('a keyword whose cost is the mana cost of the spell', () => {
  const gift = readCard('Test Gift', 'Enchantment', '{1}', 'Each instant and sorcery spell you cast has replicate. The replicate cost is equal to its mana cost.');
  const echo = readCard('Test Echo', 'Creature — Ox', '{2}', 'Whenever Test Echo attacks, exile up to one target instant or sorcery card from your graveyard and copy it. You may cast the copy without paying its mana cost.', '3/3');
  const gain = readCard('Test Psalm', 'Sorcery', '{0}', 'You gain 4 life.');
  const once: Chooser = (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined);
  it('a copy of a {0} card has it as the card does (CR 707.2, 118.5)', () => {
    const t = playedWhole({ battlefield: [[gift, echo], []], graveyards: [[gain], []], libraries: [deck(), deck('B')] });
    fight(t, [['Test Echo', 1]], [], both(aimAt(['Test Psalm']), say(true), once));
    const u = playedWhole({ battlefield: [[gift], []], hands: [[gain], []] });
    u.cast(0, 'Test Psalm', once);
    expect([t.life(0), u.life(0)]).toStrictEqual([48, 48]);
  });
});

describe('the untap step under a limit (CR 502.3)', () => {
  it('what can not become untapped is not among those to choose from', () => {
    const yoke = readCard('Test Yoke', 'Artifact', '{1}', "Players can't untap more than one creature during their untap steps.");
    const chain = readCard('Test Chain', 'Enchantment — Aura', '{1}', "Enchant creature\nEnchanted creature loses all abilities and can't become untapped.");
    const ox = (name: string, mv: string) => placed(creature(name, mv, 2, 2), { tapped: true });
    const t = playedWhole({ battlefield: [[yoke, ox('Test Ox', '{5}'), placed(chain, { attachedTo: 'Test Ox' }), ox('Test Elk', '{1}')], []], libraries: [deck(), deck('B')], turn: { active: 1, step: 'end', priority: 1 } });
    const asked: string[][] = [];
    t.d.run((s: GameState) => { const b = s.pending?.prompts[0]?.body; if (b?.k === 'chooseObjects') asked.push(t.names(b.from)); return s.turn.active === 0 && s.turn.step === 'main1'; }, 4000);
    expect([t.sc.find('Test Ox').status.tapped, t.sc.find('Test Elk').status.tapped, asked]).toStrictEqual([true, false, []]);
  });
});

describe('more tokens are not plainly better where their own entering hurts (ruling 9b, CR 616.1)', () => {
  const plus = enchantment('Test Plus', '{1}', { abilities: [{ kind: 'replacement', conf: 'understood', span: dataSpan('one more token'), rep: { event: 'token', match: { player: 'you' }, apply: { k: 'change', by: 1 } } }] });
  const twice = readCard('Test Twice', 'Enchantment', '{1}', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
  const made = (text: string) => {
    const t: PlayTable = playedWhole({ battlefield: [[plus, twice, readCard('Test Imp', 'Creature — Imp', '{1}', text, '1/1')], []], hands: [[spell("Create a token that's a copy of target creature.")], []] });
    t.cast(0, 'Test Spell', aimAt(['Test Imp']));
    return [t.asked.filter((p) => p.body.k === 'replacement').length, countNamed(t, 'Test Imp')];
  };
  it.each([
    ['When Test Imp enters, you lose 1 life.', 1],
    ['Whenever Test Imp or another creature enters, you lose 1 life.', 1],
    ['When Test Imp enters, you gain 1 life.', 0],
    ['When Test Imp dies, you lose 1 life.', 0],
  ] as const)('%s', (text, asks) => { expect(made(text)[0]).toBe(asks); });
  it('nobody is asked where nothing hurts, and the most are made', () => { expect(made('Flying')).toStrictEqual([0, 5]); });
});

describe('a party counts what the creatures are by then (CR 613.4, 700.8)', () => {
  const cleric = (name: string) => creature(name, '{1}', 1, 1, { subtypes: ['Cleric'] });
  const size = (text: string, more: CardSpec[]) => {
    const t = playTable({ battlefield: [[readCard('Test Lead', 'Creature — Ape Cleric', '{1}', text, text.startsWith("Test Lead's") ? '*/4' : '1/4'), cleric('Test Monk'), ...more], [cleric('Their Monk')]] });
    return chars(t.sc.state, t.sc.lib, t.sc.id('Test Lead')).power;
  };
  const all = readCard('Test All', 'Enchantment', '{1}', 'Creatures you control are every creature type.');
  it.each([["Test Lead's power is equal to the number of creatures in your party.", 0], ['Test Lead gets +1/+0 for each creature in your party.', 1]] as const)('%s', (text, base) => {
    expect([size(text, []), size(text, [all])]).toStrictEqual([base + 1, base + 2]);
  });
});
