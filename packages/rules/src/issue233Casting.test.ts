// What a spell is cast for, and what is remembered of it: findings put off from a review of the engine.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { leastKickedX } from './kicker.js';
import { extendLibrary, makeDef } from './library.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, playTable, readCard, say, written } from './testing/play.js';
import { creature, defInput } from './testing/scenario.js';

const pool = (t: PlayTable): number => t.sc.state.players[0]!.pool.length;

it('"X can\'t be 0" of one kicker cost says nothing when only another was paid (CR 702.33b)', () => {
  const card = readCard('Test Volley', 'Sorcery', '{X}{G}', 'Kicker {1} and/or {W}\nYou gain 1 life.');
  const at = (kicked: number[]): number | undefined => {
    const t = playTable({ hands: [[card], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Volley'), face: 'front' });
    const spell = t.sc.find('Test Volley', { zone: 'stack' });
    const kickers = chars(t.sc.state, t.sc.lib, spell.id).abilities.filter((a) => a.ir.kind === 'keyword' && a.ir.kw === 'kicker');
    expect(kickers).toHaveLength(2);
    const def = t.sc.lib.defs[t.sc.state.cards[spell.card!]!.def]!;
    const lib = { ...t.sc.lib, defs: { ...t.sc.lib.defs, [def.key]: { ...def, faces: def.faces.map((f) => ({ ...f, abilities: f.abilities.map((ir) => (ir.kind === 'keyword' && ir.kw === 'kicker' && ir.cost?.mana?.some((s) => s.kind === 'color') ? { ...ir, xMin: 1 } : ir)) })) } } };
    return leastKickedX(t.sc.state, lib as typeof t.sc.lib, { ...spell, stack: { ...spell.stack!, kicked } });
  };
  expect([at([]), at([0]), at([1]), at([0, 1])]).toStrictEqual([undefined, undefined, 1, 1]);
});

it('of two offers one permanent makes, only the one taken is paid and counted (CR 118.8, 601.2b)', () => {
  const offer = (life: number, color: string, mana: string): string => `As an additional cost to cast ${color} permanent spells, you may pay ${life} life. Those spells cost {${mana}} less to cast if you paid life this way. This effect reduces only the amount of ${color} mana you pay.`;
  const oak = readCard('Test Oak', 'Creature — Plant', '{2}{G}{U}', '', '3/3');
  const cast = (modes: number[], words = offer(2, 'green', 'G') + '\n' + offer(7, 'blue', 'U')): number[] => {
    const t = playTable({ hands: [[oak], []], battlefield: [[readCard('Test Font', 'Artifact', '{2}', words)], []] });
    const before = pool(t);
    t.cast(0, 'Test Oak', (p) => (p.body.k === 'modes' ? { k: 'modes', modes } : undefined));
    expect(t.sc.find('Test Oak').zone).toBe('battlefield');
    return [40 - t.life(0), before - pool(t)];
  };
  expect([cast([]), cast([0]), cast([1]), cast([0, 1])]).toStrictEqual([[0, 4], [2, 3], [7, 3], [9, 2]]);
  // The same words twice are two offers too; the second has no green mana left to take off.
  const twice = offer(2, 'green', 'G') + '\n' + offer(2, 'green', 'G');
  expect([cast([0], twice), cast([0, 1], twice)]).toStrictEqual([[2, 3], [4, 3]]);
});

it('a card from outside the game that asks for the first spell of the game is told of the one before it came (CR 400.11b)', () => {
  const t = playTable({ hands: [[readCard('Test Hymn', 'Sorcery', '{0}', 'You gain 1 life.'), readCard('Test Psalm', 'Sorcery', '{0}', 'Draw a card.')], []] });
  t.cast(0, 'Test Hymn');
  const late = readCard('Test Psalm', 'Sorcery', '{1}', "If this spell is the first spell you've cast this game, you may cast it without paying its mana cost.\nYou gain 2 life.");
  const def = makeDef(defInput(0, late));
  t.sc.lib = extendLibrary(t.sc.lib, [def]);
  t.sc.state.cards[t.sc.find('Test Psalm').card!]!.def = def.key;
  const before = pool(t);
  t.cast(0, 'Test Psalm', say(true));
  expect([t.life(0), before - pool(t)]).toStrictEqual([43, 1]);
});

it('a flipped permanent that becomes a copy of a Room has the doors it unlocked itself (CR 110.5c, 709.5)', () => {
  const hall = written('Attic // Cellar', 'Enchantment — Room', '{1}{B} // {4}{B}', 'You have no maximum hand size.\n(You may cast either half.)\n\n---\n\nCreatures you control have flying.');
  const names = (flipped: boolean): string => {
    const t = playTable({ hands: [[hall], []], battlefield: [[creature('Test Pupil', '{W}', 1, 1)], []] });
    t.cast(0, 'Attic // Cellar', both(aimAt([]), say(true)));
    const room = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).find((o) => o.unlocked !== undefined)!;
    const pupil = t.sc.find('Test Pupil');
    pupil.copyOf = { ...JSON.parse(JSON.stringify(chars(t.sc.state, t.sc.lib, room.id))) as NonNullable<typeof pupil.copyOf>, room: t.sc.state.cards[room.card!]!.def };
    pupil.unlocked = [1];
    if (flipped) pupil.status.flipped = true;
    return chars(t.sc.state, t.sc.lib, pupil.id).name;
  };
  expect([names(false), names(true)]).toStrictEqual(['Cellar', 'Cellar']);
});
