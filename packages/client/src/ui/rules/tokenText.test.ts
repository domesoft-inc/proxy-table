// Tokens made by hand in a rules game: their text is read by the card-text compiler, which is fetched
// when the first one is made. Each test starts with it not fetched yet.
import type { Card, ClientMsg } from '@proxytable/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, seatView } from '../../testing/rulesKit.js';
import type { ClientOut, RulesIn } from '../../net/rulesTypes.js';
import type { RulesLink } from './controller.js';

const idol = { name: 'Test Idol', typeLine: 'Token Artifact', mainType: 'Artifact', manaCost: '', cmc: 0, colors: [], colorIdentity: [], text: '{T}: Add {C}.', layout: 'normal', side: 'front', isToken: true, related: [], printings: [] } as unknown as Card;
const token = { t: 'token', ref: { name: 'Test Idol', set: '', num: '' } } as ClientMsg;

beforeEach(() => void vi.resetModules());
afterEach(() => {
  vi.doUnmock('./tokenReader.js');
  vi.restoreAllMocks();
});

async function join() {
  const { RulesController } = await import('./controller.js');
  const { loadTokenReader } = await import('./tokenText.js');
  const sent: ClientOut[] = [];
  const rules = { view: seatView({ v: 3 }) };
  let take: (m: RulesIn) => void = () => {};
  const link = { rules, view: null, spectator: false, send: (m: ClientOut) => (sent.push(m), true), onRules: (cb: typeof take) => ((take = cb), () => {}) } as unknown as RulesLink;
  /** The room's next view, after an action of this player's. */
  const receive = (v: number): void => {
    rules.view = seatView({ v });
    take({ t: 'rulesView', view: rules.view, v, undo: true } as RulesIn);
  };
  return { controller: new RulesController(link, { card: () => idol }), sent, loaded: loadTokenReader, receive };
}
const abilities = (m: ClientOut | undefined): unknown[] => (m as unknown as { action: { op: { def: { values: { abilities: unknown[] } } } } }).action.op.def.values.abilities;

describe('a token made by hand', () => {
  it('is what the compiler is fetched for: joining a game and playing it does not', async () => {
    const fetched = vi.fn();
    vi.doMock('./tokenReader.js', () => (fetched(), { compileCard: () => ({ faces: [] }) }));
    const { controller, sent, receive } = await join();
    receive(4);
    controller.sendManual({ t: 'draw', n: 1 } as ClientMsg);
    controller.undo();
    await flush();
    expect(sent).toHaveLength(2);
    expect(fetched).not.toHaveBeenCalled();
    controller.sendManual(token);
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it('waits for its text to be readable; nothing else does', async () => {
    const { controller, sent, loaded } = await join();
    expect(controller.sendManual(token)).toBe(true);
    controller.sendManual({ t: 'draw', n: 1 } as ClientMsg);
    expect(sent).toMatchObject([{ action: { op: { op: 'draw' } } }]);
    await loaded();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ t: 'rules', action: { t: 'fix', op: { op: 'token' } }, v: 3 });
    expect(abilities(sent[1])).toHaveLength(1);
    // From now on at once.
    controller.sendManual(token);
    expect(sent).toHaveLength(3);
    expect(abilities(sent[2])).toHaveLength(1);
  });

  it('several asked for meanwhile are made one after another, each on the view that shows the one before', async () => {
    const { controller, sent, loaded, receive } = await join();
    for (let i = 0; i < 3; i++) expect(controller.sendManual(token)).toBe(true);
    await loaded();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    for (const v of [4, 5, 6]) {
      receive(v);
      await flush();
    }
    expect(sent.map((m) => (m.t === 'rules' && m.action.t === 'fix' ? [m.action.op.op, m.v] : null))).toEqual([['token', 3], ['token', 4], ['token', 5]]);
    expect(sent.map((m) => abilities(m).length)).toEqual([1, 1, 1]);
  });

  it('is made without its text when the compiler cannot be fetched', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.doMock('./tokenReader.js', () => {
      throw new Error('the server went away');
    });
    const { controller, sent } = await join();
    controller.sendManual(token);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(abilities(sent[0])).toEqual([]);
  });
});
