// A rules game through the real room code run in the page (the server's Game and rules host) and
// the real table on the fake DOM: card data before the deck, the start, mulligans, a land, mana,
// casting with the pay prompt, the stack, a refusal with "Do it anyway", undo, a stale click,
// reconnecting and watching.
import { describe, expect, it } from 'vitest';
import { createRoomClient } from '../../net/roomClient.js';
import { deckCardData } from '../../net/rulesCards.js';
import type { FakeElement } from '../../testing/fakeDom.js';
import { flush, recordSends } from '../../testing/rulesKit.js';
import { fixtureDeck, mountRulesTable, rulesWorld } from '../../testing/rulesRoomKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { RulesController } from './controller.js';

useFakeDom();

const cardEl = (root: FakeElement, id: string): FakeElement => root.find('card ' + id, (el) => el.dataset.iid === id);
const rulesSent = (sent: { t: string }[]) => sent.filter((m) => m.t === 'rules') as { t: 'rules'; action: { t: string }; v: number }[];

/** Two players at main phase of the first turn, with the active player's table drawn. */
async function firstMain() {
  const w = await rulesWorld(2);
  await w.start();
  await w.playUntil((v) => v.stage === 'playing' && v.turn.step === 'main1' && v.turn.priority === v.turn.active);
  const a = w.view(0).turn.active;
  return { w, a, me: w.seats[a]!, table: mountRulesTable(w, a) };
}

describe('a rules room from the lobby to the first turns', () => {
  it('passes to the end of the turn against the real room: the setting is taken, and the room does the passing', async () => {
    const { w, a, me } = await firstMain();
    const before = rulesSent(me.sent).length;
    expect(me.rules.passUntil('endOfTurn')).toBe(true);
    await flush();
    await flush();
    expect(rulesSent(me.sent).slice(before).map((m) => m.action.t)).toEqual(['setStops']);
    expect(me.rules.refusal).toBeNull();
    expect(w.view(a).turn.priority).not.toBe(a);
  });

  it('takes "pass to end of turn" also when another seat acted first: the press is not lost', async () => {
    const { w, a, me } = await firstMain();
    const other = w.seats[1 - a]!;
    const turn = w.view(a).turn.number;
    // Both choose on the same table; the other seat's change of its own settings arrives first.
    const theirs = w.view(1 - a).players[1 - a]!.stops!;
    expect(other.rules.setStops({ ...theirs, whenAttacked: !theirs.whenAttacked })).toBe(true);
    expect(me.rules.passUntil('endOfTurn')).toBe(true);
    await flush();
    expect(me.rules.refusal).toBeNull();
    expect(w.view(a).turn).toMatchObject({ number: turn, step: 'end', priority: 1 - a });
  });

  it('passes a whole round of four until the player\'s next turn, with a word on every halt', async () => {
    const w = await rulesWorld(4);
    await w.start();
    await w.playUntil((v) => v.stage === 'playing' && v.turn.step === 'main1' && v.turn.priority === v.turn.active);
    const a = w.view(0).turn.active;
    const from = w.view(a).turn.number;
    const me = w.seats[a]!;
    me.rules.passUntil('myTurn');
    await flush();
    let halts = 0;
    await w.playUntil((v) => {
      if (v.turn.active === a && v.turn.number > from) return true;
      if (w.waited() === a) {
        halts += 1;
        expect(me.rules.passStopped).toMatch(/^Stopped: /);
        expect(w.view(a).players[a]!.stops!.passUntil).toEqual({ k: 'myTurn', turn: from });
      }
      return false;
    });
    expect(w.view(a).turn.number).toBe(from + 4);
    expect(w.view(a).players[a]!.stops!.passUntil).toBeNull();
    expect(me.rules.passStopped).toBe('Stopped: your turn has begun');
    // Nobody but the player's own questions (a discard) held it up: the others only pass here.
    expect(halts).toBeLessThanOrEqual(1);
  });

  it('sends the card data before the deck, and each player gets their own report', async () => {
    const w = await rulesWorld(2);
    const kinds = w.seats[0]!.sent.map((m) => m.t);
    expect(kinds.indexOf('rulesCards')).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf('rulesCards')).toBeLessThan(kinds.indexOf('deck'));
    expect(w.seats[0]!.sent.find((m) => m.t === 'rulesCards')).toMatchObject({ reset: true });
    const summary = w.seats[1]!.client.rules.summary!;
    expect(summary.seats.map((s) => [s.name, s.hasDeck])).toEqual([
      ['Ann', true],
      ['Bob', true],
    ]);
    const names = w.seats[0]!.client.rules.report!.cards.map((c) => c.name);
    expect(names).toContain('Captain Ilsa Vane');
    expect(w.seats[1]!.client.rules.report!.cards.map((c) => c.name)).toContain('Old Rootmother');
  });

  it('keeps both hands with the OK button, then shows the turn bar and the playable lands', async () => {
    const w = await rulesWorld(2);
    await w.start();
    const t0 = mountRulesTable(w, 0);
    expect(t0.root.textContent).toContain('Keep this hand of 7 cards?');
    t0.root.button('Keep').click();
    await flush();
    expect(rulesSent(w.seats[0]!.sent).at(-1)!.action).toMatchObject({ t: 'answer', answer: { k: 'mulligan', keep: true } });
    await w.playUntil((v) => v.stage === 'playing' && v.turn.step === 'main1' && v.turn.priority === v.turn.active);
    t0.draw();
    const v = w.view(0);
    const text = t0.root.textContent;
    expect(text).toContain(v.turn.active === 0 ? 'Your turn' : "Bob's turn");
    if (v.turn.active === 0) {
      const lands = v.myActions.filter((h) => h.action.t === 'playLand').map((h) => h.obj!);
      for (const id of lands) expect(cardEl(t0.root, id).className).toContain('r-playable');
    }
    t0.close();
  });

  it('plays a land by clicking it, taps it for mana, and is refused a second land with "Do it anyway"', async () => {
    const { w, a, me, table } = await firstMain();
    const land = w.view(a).myActions.find((h) => h.action.t === 'playLand')!;
    cardEl(table.root, land.obj!).click();
    await flush();
    expect(rulesSent(me.sent).at(-1)).toEqual({ t: 'rules', action: land.action, v: expect.any(Number) });
    const onField = w.view(a).battlefield.find((o) => o.controller === a)!;
    expect(onField.def?.name).toMatch(/Plains|Island|Forest|Swamp/);

    // The land's mana ability is its one action: a click taps it.
    cardEl(table.root, onField.id).click();
    await flush();
    expect(rulesSent(me.sent).at(-1)!.action).toMatchObject({ t: 'manaAbility', obj: onField.id });
    expect(w.view(a).players[a]!.pool.length).toBe(1);

    // A second land is refused; the refusal offers the fix that does it anyway.
    const second = w.view(a).hand.find((o) => /Plains|Island|Forest|Swamp/.test(o.def?.name ?? ''));
    expect(second).toBeDefined();
    if (!second) return;
    me.rules.act({ t: 'playLand', obj: second.id, face: 'front' });
    await flush();
    table.draw();
    // The refusal is a pill above the hand.
    const pill = table.root.find('refusal', (el) => el.className.includes('r-refusal'));
    expect(pill.hidden).toBe(false);
    expect(pill.textContent).toContain('You have already played a land this turn.');
    pill.button('Do it anyway').click();
    await flush();
    expect(rulesSent(me.sent).at(-1)!.action).toEqual({ t: 'fix', op: { op: 'move', obj: second.id, to: 'battlefield', pos: 'top', controller: a, tapped: false } });
    expect(w.view(a).battlefield.filter((o) => o.controller === a)).toHaveLength(2);
    // The fix was this player's last action and nothing final followed: Undo is offered and works.
    expect(me.rules.undoable).toBe(true);
    table.draw();
    table.root.button('Undo').click();
    await flush();
    expect(me.sent.at(-1)).toEqual({ t: 'undo' });
    expect(w.view(a).battlefield.filter((o) => o.controller === a)).toHaveLength(1);
    table.close();
  });

  it('casts a creature through the pay prompt and shows it on the stack until it resolves', async () => {
    const { w, a, me, table } = await firstMain();
    // Two lands by fixes, so a two-mana creature can be cast on the first turn.
    const lands = w.view(a).hand.filter((o) => /Plains|Island|Forest|Swamp/.test(o.def?.name ?? ''));
    for (const l of lands.slice(0, 2)) {
      me.rules.fix({ op: 'move', obj: l.id, to: 'battlefield', pos: 'top', controller: a, tapped: false });
      await flush();
    }
    for (const name of ['Amber Idol', 'Island', 'Plains']) {
      const extra = w.view(a).hand.find((o) => o.def?.name === name);
      if (extra && w.view(a).battlefield.filter((o) => o.controller === a).length < 3) {
        me.rules.fix({ op: 'move', obj: extra.id, to: 'battlefield', pos: 'top', controller: a, tapped: false });
        await flush();
      }
    }
    const cast = w.view(a).myActions.find((h) => h.action.t === 'cast');
    expect(cast).toBeDefined();
    table.draw();
    cardEl(table.root, cast!.obj!).click();
    await flush();
    table.draw();
    const prompt = w.view(a).myPrompt;
    expect(prompt?.body.k).toBe('pay');
    if (prompt?.body.k === 'pay') {
      // The pay window: what is owed, and the lands the plan would tap marked Auto on the table.
      const pay = table.root.find('pay window', (el) => el.className.includes('r-pay') && el.dataset.owed !== undefined);
      expect(pay.textContent).toContain('Cost');
      const autos = table.root.elements().filter((el) => el.classList.contains('card') && el.classList.contains('r-auto'));
      expect(autos.length).toBeGreaterThan(0);
      expect(autos.length).toBe(prompt.body.plan?.taps.length);
      table.root.button('Pay').click();
      await flush();
      expect(rulesSent(me.sent).at(-1)!.action).toMatchObject({ t: 'answer', prompt: prompt.id, answer: { k: 'pay' } });
    }
    table.draw();
    expect(w.view(a).stack).toHaveLength(1);
    const stack = table.root.find('stack', (el) => el.className.includes('r-stack') && el.tagName === 'section');
    expect(stack.hidden).toBe(false);
    expect(stack.textContent).toContain('Stack');
    expect(table.root.find('stack item', (el) => el.className.includes('r-stack-item')).textContent).toContain(w.view(a).stack[0]!.source!.name);
    // Both pass: it resolves.
    await w.playUntil((v) => v.stack.length === 0, 10);
    table.close();
  });

  it('replaces the view after a stale click and says so', async () => {
    const { w, a, me, table } = await firstMain();
    const v = w.view(a).v;
    // Something changes the game between the view and the click (here a fix by this player).
    me.rules.fix({ op: 'life', seat: a, set: 39 });
    await flush();
    me.client.send({ t: 'rules', action: { t: 'pass' }, v });
    await flush();
    expect(me.rules.refusal?.stale).toBe(true);
    table.draw();
    expect(table.root.find('refusal', (el) => el.className.includes('r-refusal')).textContent).toContain('The table changed before that arrived');
    expect(me.client.rules.view!.players[a]!.life).toBe(39);
    table.close();
  });

  it('comes back after a lost connection with the same seat and the game as it is', async () => {
    const { w, a } = await firstMain();
    const before = w.view(a);
    const key = 'local-' + (a + 1);
    w.seats[a]!.conn.drop();
    await flush();
    expect(w.seats[1 - a]!.client.view!.players[a]!.connected).toBe(false);
    const conn = w.room.connect(['Ann', 'Bob'][a]!, { seatKey: key });
    const sent = recordSends(conn);
    const client = createRoomClient(conn, fixtureDeck(a), undefined, { cardData: (d) => deckCardData(d, w.index).cards });
    const rules = new RulesController(client, {});
    await flush();
    await flush();
    expect(client.rules.view?.viewer).toBe(a);
    expect(client.rules.view?.hand.map((o) => o.id)).toEqual(before.hand.map((o) => o.id));
    expect(sent.filter((m) => m.t === 'deck' || m.t === 'rulesCards')).toEqual([]);
    expect(rules.seat).toBe(a);
  });

  it('lets a spectator watch without a hand or actions', async () => {
    const { w } = await firstMain();
    const conn = w.room.connect('', { spectate: true });
    const client = createRoomClient(conn, null);
    await flush();
    await flush();
    expect(client.spectator).toBe(true);
    expect(client.rules.view?.viewer).toBeNull();
    expect(client.rules.view?.myActions).toEqual([]);
  });
});
