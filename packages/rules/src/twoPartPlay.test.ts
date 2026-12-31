// Cards written in two parts, from card text to the table: split cards (CR 709), Adventures (CR 716),
// Omens (CR 721) and prepare spells (CR 723).
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/mind.js';
import { chars } from './characteristics.js';
import type { ActionHint } from './contracts.js';
import { legalActions } from './engine.js';
import { aimAt, both, countNamed, playTable, read, written, type PlayTable } from './testing/play.js';
import { asCommander, basic, type CardSpec } from './testing/scenario.js';
import { halvesOf } from './halves.js';
import { viewFor } from './view.js';

const deck = (n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const cub = written('Test Cub', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const twin = read(written('Test Spark // Test Flood', 'Instant // Sorcery', '{1}{R} // {3}{U}', 'Test Spark deals 2 damage to any target.\n\n---\n\nDraw two cards.', { layout: 'split' }));
const sprite = read(written('Test Sprite // Test Scare', 'Creature — Faerie // Instant — Adventure', '{2}{U} // {1}{B}',
  'Flying\n\n---\n\nTarget player loses 3 life. (Then exile this card. You may cast the creature later from exile.)', { pt: '1/3' }));
const wyrm = read(written('Test Wyrm // Test Letter', 'Creature — Dragon // Sorcery — Omen', '{4}{R} // {1}{U}',
  "Flying\n\n---\n\nDraw a card. (Then shuffle this card into its owner's library.)", { pt: '4/4' }));
const adept = read(written('Test Adept // Test Verse', 'Creature — Human Wizard // Sorcery', '{1}{W} // {2}{B}',
  "When this creature enters, it becomes prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)\n\n---\n\nTarget player loses 2 life.", { pt: '2/2', layout: 'prepare' }));
const casts = (t: PlayTable, seat = 0): ActionHint[] => legalActions(t.sc.state, t.sc.lib, seat).filter((h) => h.action.t === 'cast');
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const yard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);

describe('the two parts of a card', () => {
  it('are told apart by the type line, and nothing else is cut in two', () => {
    const of = (over: Partial<CardSpec['card']>) => halvesOf({ ...twin.card, ...over })?.kind ?? null;
    expect([of({}), halvesOf(sprite.card)?.kind, halvesOf(wyrm.card)?.kind, halvesOf(adept.card)?.kind]).toEqual(['split', 'adventure', 'omen', 'prepare']);
    // A Room, fuse and aftermath are other things (CR 709.5, 702.102, 702.127), and so is any card of one part.
    expect(of({ typeLine: 'Enchantment — Room // Enchantment — Room' })).toBeNull();
    expect(of({ text: twin.card.text + '\nFuse' })).toBeNull();
    expect(of({ text: twin.card.text + '\nAftermath (Cast this spell only from your graveyard.)' })).toBeNull();
    // One cost is that of both parts where the layout says there are two; without that nobody can tell what the second costs.
    expect(halvesOf({ ...twin.card, manaCost: '{1}{R}' })?.halves.map((h) => h.manaCost)).toEqual(['{1}{R}', '{1}{R}']);
    expect(of({ typeLine: 'Creature — Faerie // Instant — Adventure', layout: 'normal', manaCost: '{1}{R}' })).toBeNull();
    expect(halvesOf(cub.card)).toBeNull();
  });
  it('keep the line numbers of the card', () => {
    const second = halvesOf(twin.card)?.halves[1];
    expect(second?.text.split('\n')[4]).toBe('Draw two cards.');
    expect(second).toMatchObject({ name: 'Test Flood', manaCost: '{3}{U}', typeLine: 'Sorcery', mainType: 'Sorcery' });
  });
});

describe('a split card (CR 709)', () => {
  it('has the characteristics of both halves together off the stack (CR 709.4)', () => {
    const t = playTable({ hands: [[twin], []] });
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Spark // Test Flood'));
    expect([d.manaValue, d.colors, d.types]).toEqual([6, ['U', 'R'], ['instant', 'sorcery']]);
  });
  it('is cast as one half, which is all there is of it on the stack (CR 709.3b), and goes to the graveyard whole', () => {
    const t = playTable({ hands: [[twin], []], libraries: [deck(), deck()] });
    expect(casts(t).map((h) => h.label)).toEqual(['Cast Test Spark', 'Cast Test Flood']);
    const id = t.put(0, 'Test Spark // Test Flood', aimAt([1]));
    expect(chars(t.sc.state, t.sc.lib, id)).toMatchObject({ name: 'Test Spark', manaValue: 2, colors: ['R'], types: ['instant'] });
    // The picture is the whole card's; what is being cast is said beside it.
    expect(viewFor(t.sc.state, t.sc.lib, 1).stack[0]?.source).toMatchObject({ name: 'Test Spark // Test Flood', part: 'Test Spark' });
    t.settle();
    expect(t.life(1)).toBe(38);
    expect(yard(t)).toEqual(['Test Spark // Test Flood']);
  });
  it('the other half is paid for and carried out alone', () => {
    const t = playTable({ hands: [[twin], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spark // Test Flood', undefined, 'back');
    expect([t.hand(0).length, t.life(1), t.sc.state.players[0]?.pool.length]).toEqual([2, 40, 11]);
  });
  it('only the half that may be cast now, and can be paid for, is offered (CR 709.3a)', () => {
    const theirs = playTable({ turn: { active: 1, step: 'main1', priority: 0 }, hands: [[twin], []] });
    expect(casts(theirs).map((h) => h.label)).toEqual(['Cast Test Spark']);
    const blue = playTable({ hands: [[twin], []], pools: ['UUUU', ''] });
    expect(casts(blue).map((h) => h.label)).toEqual(['Cast Test Flood']);
    expect(casts(playTable({ hands: [[twin], []], pools: ['UU', ''] }))).toEqual([]);
  });
  it('cast by an effect, its caster says which half', () => {
    const gift = read(written('Test Gift', 'Sorcery', '{1}{U}', 'Exile target instant card from your graveyard. You may cast it without paying its mana cost.'));
    const t = playTable({ hands: [[gift], []], graveyards: [[twin], []], libraries: [deck(), deck()] });
    const texts: string[][] = [];
    t.cast(0, 'Test Gift', (p) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.body.k !== 'modes') return undefined;
      texts.push([...p.body.texts]);
      return { k: 'modes', modes: [1] };
    });
    expect(texts).toEqual([['Cast Test Spark without paying its mana cost', 'Cast Test Flood without paying its mana cost']]);
    expect(t.hand(0)).toHaveLength(2);
  });
});

describe('cascade and a card in two parts (CR 702.85a)', () => {
  const tumbler = read(written('Test Tumbler', 'Creature — Ogre', '{3}{R}', 'Cascade', { pt: '3/3' }));
  const run = (found: CardSpec, part: number) => {
    const t = playTable({ hands: [[tumbler], []], libraries: [[...deck(4), found], deck()] });
    const asked: string[][] = [];
    t.cast(0, 'Test Tumbler', (p) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.body.k === 'targets') return aimAt([1])(p, t);
      if (p.body.k !== 'modes') return undefined;
      asked.push([...p.body.texts]);
      return { k: 'modes', modes: [part] };
    });
    return { t, asked };
  };
  it('asks which part is cast when both cost less', () => {
    const { t, asked } = run(sprite, 1);
    expect(asked).toEqual([['Cast Test Sprite without paying its mana cost', 'Cast Test Scare without paying its mana cost']]);
    expect([t.life(1), exiled(t)]).toEqual([37, ['Test Sprite']]);
  });
  it('does not offer a part that costs as much as the spell with cascade, or more', () => {
    const big = read(written('Test Imp // Test Doom', 'Creature — Imp // Sorcery — Adventure', '{B} // {4}{B}', 'Flying\n\n---\n\nTarget player loses 9 life.', { pt: '1/1' }));
    const { t, asked } = run(big, 1);
    expect([asked, t.life(1), countNamed(t, 'Test Imp')]).toEqual([[], 40, 1]);
  });
});

describe('an Adventure (CR 716)', () => {
  it('is only its normal characteristics everywhere but on the stack as an Adventure (CR 716.4)', () => {
    const t = playTable({ hands: [[sprite], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Sprite'))).toMatchObject({ name: 'Test Sprite', manaValue: 3, colors: ['U'], types: ['creature'], power: 1 });
    expect(viewFor(t.sc.state, t.sc.lib, 0).hand[0]?.def).toMatchObject({ name: 'Test Sprite // Test Scare', face: 'front' });
  });
  it('is exiled as it resolves, and may then be cast from there, not as an Adventure (CR 716.3d)', () => {
    const t = playTable({ hands: [[sprite], []] });
    t.cast(0, 'Test Sprite', aimAt([1]), 'back');
    expect([t.life(1), exiled(t), yard(t)]).toEqual([37, ['Test Sprite'], []]);
    expect(casts(t).map((h) => h.label)).toEqual(['Cast Test Sprite']);
    expect(casts(t, 1)).toEqual([]);
    t.cast(0, 'Test Sprite');
    expect([countNamed(t, 'Test Sprite'), exiled(t)]).toEqual([1, []]);
  });
  it('countered, it goes to the graveyard and may not be cast', () => {
    const no = read(written('Test No', 'Instant', '{U}', 'Counter target spell.'));
    const t = playTable({ hands: [[sprite], [no]] });
    const spell = t.put(0, 'Test Sprite', aimAt([1]), 'back');
    t.d.pass(0);
    t.cast(1, 'Test No', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spell }]] } : undefined));
    expect([t.life(1), yard(t), exiled(t), casts(t)]).toEqual([40, ['Test Sprite'], [], []]);
  });
  it('cast as the creature, it simply enters', () => {
    const t = playTable({ hands: [[sprite], []] });
    t.cast(0, 'Test Sprite');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Sprite'))).toMatchObject({ zone: 'battlefield', types: ['creature'], keywords: ['flying'] });
  });
  it('of a commander: cast from the command zone either way (CR 903.8)', () => {
    const chief = asCommander(read(written('Test Chief // Test Raid', 'Legendary Creature — Orc // Sorcery — Adventure', '{2}{R} // {R}', 'Haste\n\n---\n\nTarget player loses 1 life.', { pt: '3/3' })));
    const t = playTable({ command: [[chief], []] });
    t.cast(0, 'Test Chief', both(aimAt([1]), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: false } : undefined)), 'back');
    expect([t.life(1), exiled(t)]).toEqual([39, ['Test Chief']]);
    expect(Object.values(t.sc.state.cards).find((c) => c.commander)?.castsFromCommand).toBe(1);
  });
});

describe('an Omen (CR 721)', () => {
  it("is shuffled into its owner's library as it resolves (CR 721.3d), and nobody learns where it lies", () => {
    const t = playTable({ hands: [[wyrm], []], libraries: [deck(5), deck()] });
    const events = t.cast(0, 'Test Wyrm', undefined, 'back');
    const library = t.sc.state.zones.library[0] ?? [];
    expect([t.hand(0).length, library.length, yard(t), exiled(t)]).toEqual([1, 5, [], []]);
    expect(t.names([...library, ...t.hand(0)])).toContain('Test Wyrm');
    expect(events.some((e) => e.e.k === 'shuffle' && e.e.seat === 0)).toBe(true);
    const seen = JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1));
    expect(library.filter((id) => seen.includes('"' + id + '"'))).toEqual([]);
  });
});

describe('a prepare spell (CR 723)', () => {
  it('cannot be cast from the hand (CR 723.3), only from its prepared permanent, which is prepared no longer (CR 723.3c)', () => {
    const t = playTable({ hands: [[adept], []] });
    expect(casts(t).map((h) => h.action)).toMatchObject([{ face: 'front' }]);
    t.cast(0, 'Test Adept');
    const id = t.sc.id('Test Adept');
    expect(t.sc.state.objects[id]?.designations).toEqual(['prepared']);
    expect(casts(t).map((h) => [h.label, h.obj])).toEqual([['Cast Test Verse', id]]);
    expect(casts(t, 1)).toEqual([]);
    const events = t.cast(0, 'Test Adept', aimAt([1]), 'back');
    expect(events.filter((e) => e.e.k === 'cast')).toHaveLength(1);
    expect([t.life(1), casts(t), t.sc.state.objects[id]?.designations, exiled(t), yard(t)]).toEqual([38, [], [], [], []]);
  });
  it('is paid for, and taking the cast back leaves the permanent prepared (CR 734.1)', () => {
    const poor = playTable({ battlefield: [[adept], []], pools: ['BB', ''] });
    poor.sc.find('Test Adept').designations = ['prepared'];
    expect(casts(poor)).toEqual([]);
    const t = playTable({ battlefield: [[adept], []], pools: ['BBB', ''] });
    const obj = t.sc.find('Test Adept');
    obj.designations = ['prepared'];
    expect(casts(t)).toHaveLength(1);
    t.d.act(0, { t: 'cast', obj: obj.id, face: 'back' });
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.state.objects[obj.id]?.designations).toEqual(['prepared']);
    t.cast(0, 'Test Adept', aimAt([1]), 'back');
    expect([t.life(1), t.sc.state.players[0]?.pool.length]).toEqual([38, 0]);
  });
  it('is a spell cast, for what watches for one', () => {
    const watcher = read(written('Test Watcher', 'Creature — Elf', '{G}', 'Whenever you cast a sorcery spell, you gain 1 life.', { pt: '1/1' }));
    const t = playTable({ battlefield: [[adept, watcher], []] });
    t.sc.find('Test Adept').designations = ['prepared'];
    t.cast(0, 'Test Adept', aimAt([1]), 'back');
    expect([t.life(0), t.life(1)]).toEqual([41, 38]);
  });
  it('a permanent without one cannot become prepared (CR 723.3a); one that has it can, and can lose it', () => {
    const bell = read(written('Test Bell', 'Artifact', '{1}', '{1}: Each creature you control becomes prepared.\n{2}: Target creature becomes unprepared.'));
    const t = playTable({ battlefield: [[bell, adept, cub], []] });
    t.activate(0, 'Test Bell', 0);
    expect(['Test Adept', 'Test Cub'].map((n) => t.sc.find(n).designations ?? [])).toEqual([['prepared'], []]);
    t.activate(0, 'Test Bell', 1, aimAt(['Test Adept']));
    expect(casts(t)).toEqual([]);
  });
  it('"enters prepared", and a token copy has the spell too (CR 723.2b)', () => {
    const scribe = read(written('Test Scribe // Test Note', 'Creature — Human // Instant', '{W} // {U}', 'This creature enters prepared.\n\n---\n\nDraw a card.', { pt: '1/1', layout: 'prepare' }));
    const mirror = read(written('Test Mirror', 'Sorcery', '{1}{U}', "Create a token that's a copy of target creature you control."));
    const t = playTable({ hands: [[scribe, mirror], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Scribe');
    expect(casts(t).map((h) => h.label)).toContain('Cast Test Note');
    t.cast(0, 'Test Mirror', aimAt(['Test Scribe']));
    expect(casts(t).map((h) => h.label)).toEqual(['Cast Test Note', 'Cast Test Note']);
  });
});

describe('the computer player and a card in two parts', () => {
  const think = (t: PlayTable, cards: CardSpec[]) => {
    const memory = newMemory();
    memory.stopsSet = true;
    memory.turn = t.sc.state.turn.number;
    return decide(viewFor(t.sc.state, t.sc.lib, 0), memory, { level: 'steady', own: (name) => cards.find((c) => c.card.name === name)?.card, dice: () => 0.99 });
  };
  it('judges each part by itself, and casts the one it can use', () => {
    const t = playTable({ hands: [[sprite], []], libraries: [deck(), deck()] });
    expect(think(t, [sprite])).toMatchObject({ t: 'cast' });
    const reader = read(written('Test Reader // Test Page', 'Creature — Human // Sorcery', '{W} // {U}', 'This creature enters prepared.\n\n---\n\nDraw two cards.', { pt: '1/1', layout: 'prepare' }));
    const prepared = playTable({ battlefield: [[reader], []], libraries: [deck(20), deck(20)] });
    prepared.sc.find('Test Reader').designations = ['prepared'];
    expect(think(prepared, [reader])).toMatchObject({ t: 'cast', face: 'back' });
  });
});

it('an adventurer card whose creature has no text of its own: all of it is the Adventure (CR 716.2)', () => {
  const plain = read(written('Test Smith // Test Smash', 'Creature — Dwarf // Instant — Adventure', '{1}{R} // {R}', 'Destroy target artifact. (Then exile this card. You may cast the creature later from exile.)', { pt: '2/1', layout: 'adventure' }));
  expect(halvesOf(plain.card)?.halves.map((h) => h.text)).toEqual(['', plain.card.text]);
  const t = playTable({ hands: [[plain], []], battlefield: [[], [written('Test Relic', 'Artifact', '{1}', '')]] });
  expect(casts(t).map((h) => h.label)).toEqual(['Cast Test Smith', 'Cast Test Smash']);
  t.cast(0, 'Test Smith', aimAt(['Test Relic']), 'back');
  expect([yard(t, 1), exiled(t)]).toEqual([['Test Relic'], ['Test Smith']]);
  t.cast(0, 'Test Smith');
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Smith'))).toMatchObject({ name: 'Test Smith', power: 2 });
  // Without the names of both there is nothing to tell the parts by.
  expect(halvesOf({ ...plain.card, name: 'Test Smith' })).toBeNull();
});
