// A commander whose color its owner chooses before the game begins (CR 607.2p, 903.4b): asked before the
// first hands, kept with the card for the whole game, its color in every zone and part of the identity.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { identityInGame } from './commander.js';
import { makeMoveRequest } from './state.js';
import type { GameState } from './state.js';
import { driver } from './testing/harness.js';
import { read, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, commander, find } from './testing/scenario.js';
import { newTable } from './testing/table.js';
import { moveObject } from './zones.js';

const TEXT = 'If Test Piper is your commander, choose a color before the game begins. Test Piper is the chosen color.';
const filler = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const piper = (): CardSpec => ({ ...read(written('Test Piper', 'Legendary Creature — Shapeshifter', '{5}', TEXT, { pt: '3/3' })), commander: true });

describe('"If ~ is your commander, choose a color before the game begins. ~ is the chosen color."', () => {
  it('is read whole or not at all', () => {
    expect(readings(piper())).toEqual(['understood']);
    for (const t of ['If Test Piper is your commander, choose a color before the game begins.', 'Test Piper is the chosen color.']) {
      expect(readings(written('Test Piper', 'Legendary Creature — Shapeshifter', '{5}', t, { pt: '3/3' }))).not.toContain('understood');
    }
  });
  it('is asked before the hands are drawn, and the color stays as the commander dies and is cast again', () => {
    const t = newTable([[piper(), ...filler(9)], [commander('Lead B', '{1}', 1, 1), ...filler(9)]], 5, { startingPlayer: 0 });
    const d = driver(t);
    const p = t.state.pending!.prompts[0]!;
    expect(p).toMatchObject({ seat: 0, private: false, body: { k: 'chooseColor' } });
    expect(t.state.zones.hand[0]).toEqual([]);
    d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseColor', color: 'R' } });
    expect(t.state.zones.hand.map((h) => h.length)).toEqual([7, 7]);
    const now = () => find(t.state, t.lib, 'Test Piper');
    const colors = () => chars(t.state, t.lib, now().id).colors;
    expect([now().zone, colors(), identityInGame(t.state, t.lib, 0)]).toEqual(['command', ['R'], ['R']]);
    d.run((s: GameState) => s.stage === 'playing');
    for (const zone of ['battlefield', 'graveyard', 'command', 'battlefield', 'exile'] as const) {
      moveObject(t.state, t.lib, makeMoveRequest(now().id, zone, 'fix'));
      expect([now().zone, colors()]).toEqual([zone, ['R']]);
    }
  });
  it('in the deck and not the commander it has no color, and nobody is asked', () => {
    const t = newTable([[commander('Lead A', '{1}', 1, 1), { ...piper(), commander: false }, ...filler(9)], [commander('Lead B', '{1}', 1, 1), ...filler(9)]], 5, { startingPlayer: 0 });
    expect(t.state.pending!.prompts[0]!.body.k).toBe('mulligan');
    expect(chars(t.state, t.lib, find(t.state, t.lib, 'Test Piper').id).colors).toEqual([]);
  });
});
