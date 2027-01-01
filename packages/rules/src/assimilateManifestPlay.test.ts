// Assimilate (CR 701.72) and manifest (CR 701.40), read from invented card text and played: what is
// assimilated changes sides, grows and is a Borg artifact creature and no other creature type; a
// card in a graveyard comes in so; "assimilated with ~" is only what that permanent assimilated. A
// manifested card is a face-down 2/2 without ward that its own controller may turn up, and nobody
// else learns which card it is.
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { aimAt, countersOf, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const spell = (name: string, text: string): CardSpec => readCard(name, 'Sorcery', '{1}', text);
const read = (text: string): string[] => readings(written('Test Words', 'Sorcery', '{1}', text));
const now = (t: PlayTable, name: string): { by: number; types: string[]; subtypes: string[]; pt: (number | null)[] } => {
  const d = chars(t.sc.state, t.sc.lib, t.sc.id(name));
  return { by: d.controller, types: [...d.types].sort(), subtypes: d.subtypes, pt: [d.power, d.toughness] };
};

describe('assimilate', () => {
  const cube = readCard('Test Cube', 'Artifact', '{4}', '{T}: Assimilate target nonartifact creature an opponent controls.\n{1}: Exile the Borg assimilated with Test Cube, then return it to the battlefield under its owner\'s control.');
  it('takes a creature for good, and remembers it as assimilated with that permanent alone', () => {
    const t = playTable({ battlefield: [[cube], [written('Test Elf', 'Creature — Elf Druid', '{G}', '', { pt: '1/1' }), written('Test Orc', 'Creature — Orc', '{R}', '', { pt: '2/2' })]] });
    t.activate(0, 'Test Cube', 0, aimAt(['Test Elf']));
    expect(now(t, 'Test Elf')).toStrictEqual({ by: 0, types: ['artifact', 'creature'], subtypes: ['Borg'], pt: [2, 2] });
    t.activate(0, 'Test Cube', 1);
    expect(now(t, 'Test Elf')).toStrictEqual({ by: 1, types: ['creature'], subtypes: ['Elf', 'Druid'], pt: [1, 1] });
    expect(now(t, 'Test Orc').by).toBe(1);
  });
  it('puts one creature card of each opponent in, under your control', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Harvest', "For each opponent, assimilate up to one target creature card from that player's graveyard.")], [], []],
      graveyards: [[creature('Test Own', '{1}', 1, 1)], [creature('Test Elf', '{1}', 1, 1), creature('Test Orc', '{1}', 2, 2)], [creature('Test Bat', '{1}', 1, 2)]],
    });
    t.cast(0, 'Test Harvest', aimAt(['Test Orc', 'Test Bat']));
    expect([now(t, 'Test Orc'), now(t, 'Test Bat')].map((x) => [x.by, x.types.join(' '), x.subtypes.join(' '), ...x.pt])).toStrictEqual([[0, 'artifact creature', 'Borg', 3, 3], [0, 'artifact creature', 'Borg', 2, 3]]);
    expect([t.sc.find('Test Elf').zone, t.sc.find('Test Own').zone, countersOf(t, 'Test Orc')]).toStrictEqual(['graveyard', 'graveyard', 1]);
  });
  it('is not read of a card in a hand or a library', () => {
    expect(read('Assimilate a creature card in your hand.')).not.toContain('understood');
  });
});

describe('manifest', () => {
  const shift = spell('Test Shift', 'Exile target creature. Its controller manifests the top card of their library.');
  const table = (): PlayTable => playTable({ players: 3, hands: [[shift], [], []], battlefield: [[], [creature('Test Ox', '{1}', 2, 4)], []], libraries: [[basic('Plains')], [creature('Test Secret', '{2}{G}', 5, 5)], []], pools: ['UU', 'GGG', ''] });
  it('is done by the player whose creature it was, and they alone may turn it up for its mana cost', () => {
    const t = table();
    t.cast(0, 'Test Shift', aimAt(['Test Ox']));
    const id = t.sc.id('Test Secret');
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.controller, d.faceDown, d.name, d.power, d.toughness, d.keywords]).toStrictEqual([1, true, '', 2, 2, []]);
    t.d.pass(0);
    const up = legalActions(t.sc.state, t.sc.lib, 1).find((h) => h.action.t === 'activate' && h.obj === id);
    expect(up).toBeDefined();
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === id)).toBe(false);
    t.d.act(1, up?.action as never);
    t.settle();
    expect([chars(t.sc.state, t.sc.lib, id).name, chars(t.sc.state, t.sc.lib, id).power]).toStrictEqual(['Test Secret', 5]);
  });
  it('tells nobody else which card it is', () => {
    const t = table();
    const events = t.cast(0, 'Test Shift', aimAt(['Test Ox']));
    for (const s of [0, 2, null]) expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, s as Seat | null))).not.toContain('Test Secret');
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).toContain('Test Secret');
    expect(JSON.stringify(events.filter((x) => x.vis === 'public').map((x) => x.e.k === 'note' ? x.e.text : ''))).not.toContain('Test Secret');
  });
  it('is done once by each player when it says so, and is not read of cards elsewhere', () => {
    const t = playTable({ hands: [[spell('Test Fog', 'Each player manifests the top card of their library.')], []], libraries: [[basic('Plains')], [basic('Island')]] });
    t.cast(0, 'Test Fog');
    expect(['Plains', 'Island'].map((n) => [t.sc.find(n).zone, t.sc.find(n).controller, t.sc.find(n).status.faceDown])).toStrictEqual([['battlefield', 0, true], ['battlefield', 1, true]]);
    expect(read('Manifest two cards from your graveyard.')).not.toContain('understood');
  });
});
