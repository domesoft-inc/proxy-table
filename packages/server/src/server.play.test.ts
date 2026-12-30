// A game over real sockets: what each player is sent, and that nobody is sent another's private cards.
import { describe, expect, it } from 'vitest';
import { boot, deck, seated, startedPair, type TestClient } from './testkit.js';

describe('play over websockets', () => {
  it('plays a scripted game and never shows either player the other private cards', async () => {
    const server = await boot();
    // The room code is normalised to upper case, so both land in the same room.
    const a = await seated(server, 'abcd', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob');
    expect([a.seat, b.seat]).toEqual([0, 1]);
    expect(a.seatKey).not.toBe(b.seatKey);
    expect(a.seatKey.length).toBeGreaterThan(8);
    expect(a.msgs.slice(0, 3).map((m) => m.t)).toEqual(['seat', 'room', 'state']);
    expect(a.msgs[0]).toMatchObject({ t: 'seat', room: 'ABCD' });
    await a.until(() => a.view.players.length === 2, 'Bob to appear in the room');
    expect(a.view.players.map((p) => p.name)).toEqual(['Ann', 'Bob']);
    b.send({ t: 'settings', startingLife: 20, autoDraw: false });
    await a.until(() => a.view.settings.startingLife === 20 && a.view.settings.autoDraw === false, 'Ann to see the settings');

    a.send(deck('ALPHA'));
    b.send(deck('BRAVO'));
    await a.until(() => a.view.players.every((p) => p.hasDeck), 'both decks');
    for (const p of [a, b]) p.send({ t: 'ready', on: true });
    const players = [a, b];
    const all = (cond: (p: TestClient) => boolean, what: string) => Promise.all(players.map((p) => p.until(() => cond(p), what)));
    await all((p) => p.view.started && p.view.hand.length === 7, 'a started game');

    // Both draw, then play and tap their first hand card.
    for (const p of players) p.send({ t: 'draw', n: 1 });
    await all((p) => p.view.hand.length === 8, 'a hand of 8');
    const played = players.map((p) => p.view.hand[0]!);
    for (const p of players) p.send({ t: 'move', iid: played[p.seat]!.iid, to: 'battlefield', pos: { x: 10, y: 20 } });
    await all((p) => p.view.players.every((s) => s.zones.battlefield.length === 1), 'both battlefields');
    for (const p of players) p.send({ t: 'tap', iid: p.view.players[p.seat]!.zones.battlefield[0]!.iid, tapped: true });
    await all((p) => p.view.players.every((s) => s.zones.battlefield[0]?.tapped === true), 'both tapped');
    const face = { name: 'Night Side', set: '', num: '' };
    a.send({ t: 'transform', iid: a.view.players[0]!.zones.battlefield[0]!.iid, ref: face });
    await b.until(() => b.view.players[0]!.zones.battlefield[0]!.transformed === true, 'Bob to see the other face');
    expect(b.view.players[0]!.zones.battlefield[0]!.ref).toEqual(face);

    // The active player passes the turn, then the next one does, then declares an attack.
    const first = a.view.turn!.activeSeat;
    players[first]!.send({ t: 'passTurn' });
    await all((p) => p.view.turn?.number === 2 && p.view.turn.activeSeat === 1 - first, 'turn 2');
    players[1 - first]!.send({ t: 'passTurn' });
    await all((p) => p.view.turn?.number === 3, 'turn 3');
    players[first]!.send({ t: 'attack', seat: 1 - first });
    await all((p) => p.of('cue').some((c) => c.cue === 'attack'), 'the attack cue');
    for (const p of players) expect(p.of('cue').filter((c) => c.cue === 'attack')).toEqual([{ t: 'cue', cue: 'attack', from: first, to: 1 - first }]);

    // Bob reaches for Ann's battlefield card: refused, and only Bob hears about it.
    b.send({ t: 'move', iid: b.view.players[0]!.zones.battlefield[0]!.iid, to: 'hand' });
    await b.sync([a, b]);
    expect(b.errorsSince()).toEqual(['You can only act on your own cards.']);
    expect(a.errorsSince()).toEqual([]);
    expect(a.view.players[0]!.zones.battlefield).toHaveLength(1);

    // Every state a client received was its own view, with only its own hand.
    for (const c of players) {
      for (const m of c.of('state')) {
        expect(m.view.seat).toBe(c.seat);
        expect(m.view.hand.every((h) => h.owner === c.seat)).toBe(true);
      }
    }
    // The only names of the other deck that ever crossed the wire are the cards played face up.
    const namesIn = (c: TestClient, tag: string) => new Set(c.frames.join('\n').match(new RegExp(`${tag}-card-\\d{3}`, 'g')));
    expect(namesIn(b, 'ALPHA')).toEqual(new Set([played[0]!.ref!.name]));
    expect(namesIn(a, 'BRAVO')).toEqual(new Set([played[1]!.ref!.name]));
    expect(namesIn(a, 'ALPHA').size).toBe(8); // its own: 7 dealt, 1 drawn (autoDraw is off)
  });

  it('sends a refusal to the sender alone, and a state only to those whose view changed', async () => {
    const { a, b } = await startedPair(await boot());
    await a.sync([a, b]);
    const [aMark, bMark] = [a.msgs.length, b.msgs.length];
    b.send({ t: 'move', iid: 'no-such-card', to: 'hand' }); // refused
    b.send({ t: 'draw', n: 0 }); // refused
    a.send({ t: 'closeLook' }); // nothing was being looked at
    a.send({ t: 'hideRevealed' }); // nothing was revealed
    await b.sync([a, b]);
    await a.sync([a, b]);
    expect(b.typesSince(bMark)).toEqual(['error', 'error', 'log', 'state', 'log', 'state']);
    expect(a.typesSince(aMark)).toEqual(['log', 'state', 'log', 'state']);

    a.send({ t: 'look', n: 2 }); // logged, so both get a state
    await a.until(() => a.view.looking.length === 2, 'the looked-at cards');
    await b.until(() => b.hasLog(/Ann looks at the top 2/), 'the look in the log');
    const mark = a.msgs.length;
    a.send({ t: 'closeLook' }); // only Ann's own view changes
    await a.until(() => a.view.looking.length === 0, 'the look closed');
    expect(a.typesSince(mark)).toEqual(['state']);
  });

  it('drops a client that stops reading, mid-broadcast, and the others still get every update', async () => {
    const server = await boot({ rateLimit: { perSecond: 1e6, burst: 1e6 } });
    const a = await seated(server, 'ABCD', 'Ann');
    const b = await seated(server, 'ABCD', 'Bob'); // seat 1: in the middle of every broadcast
    const c = await seated(server, 'ABCD', 'Cy');
    await a.sync([a, b, c]);
    const socket = (b.ws as unknown as { _socket: { pause(): void; resume(): void } })._socket;
    socket.pause(); // Bob's tab stops reading; the server buffers for him until it gives up

    const text = 'x'.repeat(490);
    let sent = 0;
    while (c.view.players[1]!.connected && sent < 5000) {
      for (let i = 0; i < 50; i++) a.send({ t: 'chat', text: `${text} ${sent++}` });
      await a.sync([a, c]);
    }
    expect(c.view.players[1]!.connected).toBe(false);
    const lines = (client: TestClient) => client.of('log').filter((m) => m.text.startsWith(`Ann: ${text} `)).length;
    expect([lines(a), lines(c)]).toEqual([sent, sent]);
    socket.resume();
    expect((await b.closed()).code).toBe(1006);
  });
});
