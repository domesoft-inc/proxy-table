// The manual table's controls in a rules game: each becomes the legal action, a fix, a room message,
// or nothing with a reason.
import type { ClientMsg } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { obj, objRules, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { translateManual } from './translate.js';

const view = seatView({
  players: [rulesPlayer(0, { life: 30, commanderDamage: { '1/old rootmother': 4 } }), rulesPlayer(1)],
  hand: [obj('h1', 'Forest', { zone: 'hand' }), obj('h2', 'Dawn Recruit', { zone: 'hand', rules: objRules('Dawn Recruit') }), obj('h3', 'Mystery', { zone: 'hand' })],
  command: [obj('c0', 'Captain Ilsa Vane', { zone: 'command', card: '0/captain ilsa vane' })],
  battlefield: [obj('a1', 'Plains')],
  myActions: [
    { action: { t: 'pass' }, obj: null, label: 'Pass' },
    { action: { t: 'playLand', obj: 'h1', face: 'front' }, obj: 'h1', label: 'Play' },
  ],
});
const ctx = { commanderOf: (seat: number) => (seat === 1 ? '1/old rootmother' : null), casts: () => 1 };
const fix = (op: object) => ({ kind: 'action', action: { t: 'fix', op } });

describe('translating the manual controls', () => {
  it.each<[string, ClientMsg, unknown]>([
    ['a land dragged onto the battlefield is played', { t: 'move', iid: 'h1', from: 'hand', to: 'battlefield', index: 0 } as ClientMsg, { kind: 'action', action: { t: 'playLand', obj: 'h1', face: 'front' } }],
    ['a card with no legal play is tried anyway, so the game says why', { t: 'move', iid: 'h2', from: 'hand', to: 'battlefield', index: 0 } as ClientMsg, { kind: 'action', action: { t: 'cast', obj: 'h2', face: 'front' } }],
    ['a card the view has no reading for is moved by a fix', { t: 'move', iid: 'h3', from: 'hand', to: 'battlefield', index: 0 } as ClientMsg, fix({ op: 'move', obj: 'h3', to: 'battlefield', pos: 'top', controller: null, tapped: false })],
    ['to the bottom of the library', { t: 'move', iid: 'a1', from: 'battlefield', to: 'library', index: -1 } as ClientMsg, fix({ op: 'move', obj: 'a1', to: 'library', pos: 'bottom', controller: null, tapped: false })],
    ['tap', { t: 'tap', iid: 'a1', tapped: true } as ClientMsg, fix({ op: 'tap', obj: 'a1', tapped: true })],
    ['life', { t: 'life', delta: -3 } as ClientMsg, fix({ op: 'life', seat: 0, set: 27 })],
    ['poison', { t: 'counter', iid: null, kind: 'poison', delta: 1 } as ClientMsg, fix({ op: 'counters', on: { player: 0 }, kind: 'poison', delta: 1 })],
    ['commander damage', { t: 'counter', iid: null, kind: 'cmdr:1', delta: 2 } as ClientMsg, fix({ op: 'commanderDamage', seat: 0, card: '1/old rootmother', set: 6 })],
    ['commander tax', { t: 'counter', iid: 'c0', kind: 'tax', delta: 2 } as ClientMsg, fix({ op: 'commanderCasts', card: '0/captain ilsa vane', set: 2 })],
    ['a card counter', { t: 'counter', iid: 'a1', kind: 'charge', delta: 1 } as ClientMsg, fix({ op: 'counters', on: { obj: 'a1' }, kind: 'charge', delta: 1 })],
    ['draw', { t: 'draw', n: 2 } as ClientMsg, fix({ op: 'draw', seat: 0, n: 2 })],
    ['mill', { t: 'mill', n: 1, to: 'graveyard' } as ClientMsg, fix({ op: 'mill', seat: 0, n: 1 })],
    ['shuffle', { t: 'shuffle' } as ClientMsg, fix({ op: 'shuffle', seat: 0 })],
    ['look', { t: 'look', n: 3 } as ClientMsg, fix({ op: 'look', seat: 0, n: 3 })],
    ['reveal', { t: 'reveal', iids: ['h2'] } as ClientMsg, fix({ op: 'reveal', objs: ['h2'], to: 'all' })],
    ['phase', { t: 'phase', phase: 'Main2' } as ClientMsg, fix({ op: 'setStep', step: 'main2', active: null })],
    ['transform', { t: 'transform', iid: 'a1' } as ClientMsg, fix({ op: 'transform', obj: 'a1' })],
    ['chat goes to the room', { t: 'chat', text: 'hi' } as ClientMsg, { kind: 'room', msg: { t: 'chat', text: 'hi' } }],
    ['dice go to the room', { t: 'die', sides: 6 } as ClientMsg, { kind: 'room', msg: { t: 'die', sides: 6 } }],
  ])('%s', (_what, msg, expected) => {
    expect(translateManual(msg, view, ctx)).toEqual(expected);
  });

  it.each<[string, ClientMsg]>([
    ['pass turn', { t: 'passTurn' } as ClientMsg],
    ['mulligan', { t: 'mulligan' } as ClientMsg],
    ['face down', { t: 'faceDown', iid: 'a1', down: true } as ClientMsg],
  ])('%s is not a rules action, and says what to do instead', (_what, msg) => {
    const out = translateManual(msg, view, ctx);
    expect(out.kind).toBe('none');
    expect(out.kind === 'none' && out.why).not.toBe('');
  });

  it('sends a split pile to the room as it is', () => {
    const msg: ClientMsg = { t: 'piles', fanned: ['a1'], stacked: [] };
    expect(translateManual(msg, view, ctx)).toEqual({ kind: 'room', msg });
  });

  it('sends a card ping to the room as it is', () => {
    const msg: ClientMsg = { t: 'pingCard', iid: 'a1' };
    expect(translateManual(msg, view, ctx)).toEqual({ kind: 'room', msg });
  });

  it('lets a spectator do nothing', () => {
    expect(translateManual({ t: 'tap', iid: 'a1', tapped: true } as ClientMsg, seatView({ viewer: null }))).toEqual({ kind: 'none', why: 'Spectators can only watch.' });
  });

  it('makes a token from the card database', () => {
    const out = translateManual({ t: 'token', ref: { name: 'Spirit', set: '', num: '' } } as ClientMsg, view, {
      card: () => ({ name: 'Spirit', typeLine: 'Token Creature — Spirit', pt: '1/1', colors: ['W'] }) as never,
    });
    expect(out).toMatchObject({ kind: 'action', action: { t: 'fix', op: { op: 'token', controller: 0, n: 1, def: { def: '0/spirit', values: { name: 'Spirit', colors: ['W'], types: ['creature'] } } } } });
  });
});
