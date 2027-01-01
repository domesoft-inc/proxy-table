import { noStats } from '@proxytable/shared';
import type { GameResultMsg } from '../progress/profile.js';
import { describe, expect, it } from 'vitest';
import { statsUpload } from './statsUpload.js';

const KEY = 'proxytable:stats-waiting';
const result = (gameId: string, over: Partial<GameResultMsg> = {}): GameResultMsg => ({
  t: 'gameResult', table: [], seconds: 60, gameId, stats: noStats(), advanced: { values: { toPlayers: 7 }, versus: [] }, won: true, draw: false, players: 2, place: 1, deck: null, ...over,
});
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function setup(answer: (body: { player: string; games: { id: string }[]; drop: string[] }) => string | Promise<string>) {
  const kept = new Map<string, string>();
  const sent: { player: string; games: { id: string }[]; drop: string[] }[] = [];
  const timers: (() => void)[] = [];
  const upload = statsUpload({
    storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) },
    post: async (body) => {
      sent.push(JSON.parse(body));
      return answer(JSON.parse(body));
    },
    later: (fn) => void timers.push(fn),
    now: () => 1000,
  });
  const waiting = (): string[] => (JSON.parse(kept.get(KEY) ?? '[]') as { game: { id: string } }[]).map((w) => w.game.id);
  return { upload, sent, timers, kept, waiting };
}
const saves = (body: { games: { id: string }[] }): string => JSON.stringify({ ok: true, saved: body.games.map((g) => g.id) });

describe('sending statistics to Drive', () => {
  it('sends a game and deletes it here once it is saved there', async () => {
    const { upload, sent, kept, timers } = setup(saves);
    upload.add('ann-00000000', result('g1'));
    expect(kept.has(KEY)).toBe(true);
    await settle();
    expect(sent).toEqual([expect.objectContaining({ player: 'ann-00000000', games: [expect.objectContaining({ id: 'g1', at: 1000, won: true, advanced: { values: { toPlayers: 7 }, versus: [] } })] })]);
    expect(kept.size).toBe(0);
    expect(timers).toEqual([]);
  });

  it.each([
    ['no connection', () => Promise.reject(new Error('offline'))],
    ['an error page', () => '<!DOCTYPE html><title>Error</title>'],
    ['a refusal', () => '{"ok":false,"error":"busy"}'],
    ['an answer that names other games', () => '{"ok":true,"saved":["other"]}'],
  ])('keeps the game after %s, and sends it later', async (_, fails) => {
    let working = false;
    const { upload, timers, waiting } = setup((body) => (working ? saves(body) : fails()));
    upload.add('ann-00000000', result('g1'));
    await settle();
    expect(waiting()).toEqual(['g1']);
    expect(timers).toHaveLength(1);
    working = true;
    timers[0]!();
    await settle();
    expect(waiting()).toEqual([]);
  });

  it('keeps a game that ends while another is on its way', async () => {
    const answers: ((text: string) => void)[] = [];
    const { upload, sent, waiting } = setup(() => new Promise((done) => answers.push(done)));
    upload.add('ann-00000000', result('g1'));
    await settle();
    upload.add('ann-00000000', result('g2'));
    answers[0]!('{"ok":true,"saved":["g1"]}');
    await settle();
    expect(waiting()).toEqual(['g2']);
    expect(sent.map((s) => s.games.map((g) => g.id))).toEqual([['g1'], ['g2']]);
  });

  it('has an ending that was taken back removed, here and there', async () => {
    const { upload, waiting, sent } = setup(() => Promise.reject(new Error('offline')));
    upload.add('ann-00000000', result('g1'));
    upload.add('ann-00000000', result('g2', { supersedes: 'g1', replaces: ['g0', 'g1'] }));
    await settle();
    expect(waiting()).toEqual(['g2']);
    await upload.send();
    expect(sent.at(-1)!.drop).toEqual(['g0', 'g1']);
  });

  it('keeps the last hundred games at most, and none without advanced statistics', async () => {
    const { upload, waiting } = setup(() => Promise.reject(new Error('offline')));
    const { advanced: _none, ...old } = result('old');
    upload.add('ann-00000000', old);
    expect(waiting()).toEqual([]);
    for (let i = 0; i < 105; i++) upload.add('ann-00000000', result(`g${i}`));
    await settle();
    expect(waiting()).toHaveLength(100);
    expect(waiting()[0]).toBe('g5');
  });

  it('starts afresh when what waits cannot be read', async () => {
    const { upload, kept, sent } = setup(saves);
    kept.set(KEY, '{broken');
    await upload.send();
    expect(sent).toEqual([]);
    upload.add('ann-00000000', result('g1'));
    await settle();
    expect(sent).toHaveLength(1);
  });
});
