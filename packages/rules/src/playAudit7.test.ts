// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: what is asked and how it is said, "if it was an
// artifact" of a commander that went elsewhere, questions whose answer changes nothing, and costs that nobody could pay.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec, type Placement } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const rock = (name = 'Test Rock', text = ''): CardSpec => readCard(name, 'Artifact', '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const asked = (t: PlayTable, k: string): number => t.asked.filter((p) => p.body.k === k).length;
const modes = (...chosen: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);

describe('the colour of "that much mana of any one color" is asked with the amount (CR 608.2d, 106.1)', () => {
  const ray = (p: number): CardSpec => readCard('Test Ray', 'Legendary Creature — Hero', '{1}', "Flying\nWhenever Test Ray deals combat damage to a player, add that much mana of any one color. Until end of turn, you don't lose this mana as steps and phases end.", p + '/3');
  const hit = (p: number): [string | undefined, string[]] => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], battlefield: [[ray(p)], []] });
    fight(t, [['Test Ray', 1]], [], modes(4));
    expect([t.sc.state.turn.step, lives(t)]).toStrictEqual(['main2', [40, 40 - p]]);
    const q = t.asked.find((x) => x.body.k === 'modes');
    return [q?.body.k === 'modes' ? q.body.texts[4] : undefined, (t.sc.state.players[0]?.pool ?? []).map((u) => u.type)];
  };
  it('each choice shows all of the mana, and the mana is kept until the second main phase', () => {
    expect(hit(3)).toStrictEqual(['Add {G}{G}{G}', ['G', 'G', 'G']]);
    expect(hit(1)).toStrictEqual(['Add {G}', ['G']]);
  });
  it('a large amount is said as a number', () => {
    expect(hit(12)[0]).toBe('Add {G} 12 times');
  });
});
