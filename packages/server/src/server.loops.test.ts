// A loop shown in a rules room with several connected players: the offer reaches the one whose loop it is, and nobody else, and
// what was agreed to is played. Invented cards only. (How loops are noticed is tested in packages/rules, loops.test.ts.)
import { expect, it } from 'vitest';
import type { Action, Answer, SeatView } from '@proxytable/rules';
import type { RulesCard } from '@proxytable/shared';
import { rulesCards, rulesDeck, type RulesMsg } from './game/rules/testkit.js';
import { seeded } from './game/testkit.js';
import { boot, connect, type TestClient } from './testkit.js';

const made = (name: string, typeLine: string, manaCost: string, text: string, pt?: string): RulesCard => ({
  name, typeLine, manaCost, text, mainType: typeLine.split(' — ')[0]!.split(' ').at(-1)!, colors: [], colorIdentity: [], layout: 'normal', side: 'front', isToken: false, related: [], ...(pt ? { pt } : {}),
});
const COMBO = [
  made('Mossfoot', 'Creature — Fungus', '{4}', 'Whenever a Saproling you control dies, Mossfoot deals 1 damage to each opponent and you gain 1 life.\n{4}: Create a 1/1 green Saproling creature token.', '2/3'),
  made('Bone Altar', 'Artifact', '{3}', 'Sacrifice a creature: Add {C}{C}.'),
  made('Twice-Told Season', 'Enchantment', '{5}', 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.'),
  made('Nutfang', 'Creature — Squirrel', '{3}', 'If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.', '3/3'),
];

const called = (o: SeatView['hand'][number]): string | undefined => o.rules?.name ?? o.def?.name;

it.each([2, 4])('a token combo in a room of %i: offered to its owner, and repeated as often as all agree', async (n) => {
  const server = await boot({ rateLimit: { perSecond: 100_000, burst: 100_000 }, rng: seeded(11) });
  const cs: TestClient[] = [];
  const of = <T extends RulesMsg['t']>(c: TestClient, t: T) => (c.msgs as unknown as RulesMsg[]).filter((m): m is Extract<RulesMsg, { t: T }> => m.t === t);
  const now = (seat: number): { view: SeatView; v: number } => of(cs[seat]!, 'rulesView').at(-1)!;
  for (let i = 0; i < n; i++) {
    const c = await connect(server);
    await c.join('LOOP', 'P' + i, undefined, i === 0 ? { mode: 'rules' } : {});
    const deck = rulesDeck('S' + i);
    c.send({ t: 'rulesCards', cards: [...rulesCards('S' + i), ...(i === 0 ? COMBO : [])], reset: true });
    c.send(i === 0 ? { ...deck, cards: [...deck.cards, ...COMBO.map(({ name }) => ({ name, set: 'RUL', num: '1' }))] } : deck);
    cs.push(c);
  }
  for (const c of cs) await c.until(() => of(c, 'rulesSummary').at(-1)?.seats.every((s) => s.hasDeck) === true, 'every deck');
  for (const c of cs) c.send({ t: 'start' });
  for (const c of cs) await c.until(() => of(c, 'rulesView').length > 0, 'the first view');
  const act = async (seat: number, action: Action): Promise<void> => {
    const from = now(seat).v;
    const refused = of(cs[seat]!, 'rulesRefused').length;
    cs[seat]!.send({ t: 'rules', action, v: from });
    await cs[seat]!.until(() => now(seat).v > from || of(cs[seat]!, 'rulesRefused').length > refused, action.t);
    const no = of(cs[seat]!, 'rulesRefused')[refused];
    if (no) throw new Error(action.t + ' was refused: ' + no.reason);
    for (const c of cs) await c.until(() => of(c, 'rulesView').at(-1)!.v > from, 'the next view');
  };
  /** Whoever is asked answers, with a Saproling where a creature is sacrificed; false when nobody is. */
  const answer = async (): Promise<boolean> => {
    for (let seat = 0; seat < n; seat++) {
      const { view } = now(seat);
      const p = view.myPrompt;
      if (!p) continue;
      const food = p.body.k === 'chooseObjects' ? p.body.from.find((id) => view.battlefield.some((o) => o.id === id && called(o) === 'Saproling')) : undefined;
      await act(seat, { t: 'answer', prompt: p.id, answer: food ? { k: 'chooseObjects', objs: [food] } satisfies Answer : p.default });
      return true;
    }
    return false;
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 200; i++) if (!(await answer())) { if (now(0).view.stack.length === 0) return; await act(now(0).view.turn.priority!, { t: 'pass' }); }
  };
  while (await answer());

  // The table is set by hand, as players would: all cards in hand, then what the combo needs onto the battlefield.
  const me = now(0).view.viewer!;
  await act(0, { t: 'fix', op: { op: 'setStep', step: 'main1', active: me } });
  await act(0, { t: 'fix', op: { op: 'draw', seat: me, n: now(0).view.players[me]!.libraryCount } });
  const mine = now(0).view.hand.filter((o) => COMBO.some((c) => c.name === called(o)));
  expect(mine).toHaveLength(4);
  for (const { id } of mine) await act(0, { t: 'fix', op: { op: 'move', obj: id, to: 'battlefield', pos: 'top', controller: me, tapped: false } });
  await act(0, { t: 'fix', op: { op: 'addMana', seat: me, mana: ['C', 'C', 'C', 'C'] } });
  for (let seat = 0; seat < n; seat++) await act(0, { t: 'fix', op: { op: 'life', seat, set: 90_000 } });

  const use = async (name: string): Promise<void> => {
    const { view } = now(0);
    const id = view.battlefield.find((o) => called(o) === name)!.id;
    await act(0, view.myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
    await settle();
  };
  for (let round = 1; round <= 3; round++) {
    expect(now(0).view.loop).toBeUndefined();
    await use('Mossfoot');
    await use('Bone Altar');
    await use('Bone Altar');
  }
  expect(now(0).view.loop?.changes).toContain('Seat ' + (me + 1) + ' gains 2 life');
  for (let seat = 1; seat < n; seat++) expect(now(seat).view.loop).toBeUndefined();

  await act(0, { t: 'loop', id: now(0).view.loop!.id, times: 20_000 });
  for (let seat = 1; seat < n; seat++) {
    const p = now(seat).view.myPrompt!;
    expect(p.body).toMatchObject({ k: 'yesNo', loop: { times: 20_000 } });
    await act(seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } });
  }
  await cs[0]!.until(() => now(0).view.players[me]!.life > 100_000, 'the loop played');
  expect(now(0).view.players.map((p) => p.life)).toEqual(now(0).view.players.map((p) => (p.seat === me ? 90_000 + 40_006 : 90_000 - 40_006)));
  await server.close();
}, 60_000);
