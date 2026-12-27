// Watching from a player's side: their hand only with their permission, and only to the watcher who
// follows them; and the card they point at, never one the watcher may not see.
import { describe, expect, it } from 'vitest';
import { parseMirror, type Aim, type AnyServerMsg } from '@proxytable/shared';
import { act, drop, namedDeck, registry, sit, spectate } from './testkit.js';

type Pov = Extract<AnyServerMsg, { t: 'pov' }>;

const aimOf = (p: ReturnType<typeof spectate>, seat: number): Aim | undefined => p.of('cursors').at(-1)?.cursors.find((c) => c.seat === seat)?.aim;

function table() {
  const room = registry().reg.create('ABCD')!;
  const ann = sit(room, 'Ann');
  const bob = sit(room, 'Bob');
  act(room, ann, namedDeck('ann'));
  act(room, bob, namedDeck('bob'));
  act(room, ann, { t: 'start' });
  const watcher = spectate(room);
  const last = (): Pov | undefined => watcher.of('pov').at(-1);
  return { room, ann, bob, watcher, last };
}

describe('following a player', () => {
  it('shows no hand until that player allows it', () => {
    const { room, ann, watcher, last } = table();
    room.pov.follow(watcher, 0);
    expect(last()).toMatchObject({ seat: 0, shared: false, hand: [] });
    expect(JSON.stringify(watcher.got)).not.toContain('ann-card');
    room.pov.share(0, true);
    expect(last()!.shared).toBe(true);
    expect(last()!.hand.map((c) => c.ref!.name)).toEqual(ann.view().hand.map((c) => c.ref!.name));
    room.pov.share(0, false);
    expect(last()).toMatchObject({ shared: false, hand: [] });
  });

  it('keeps the hand up to date, and tells nobody else', () => {
    const { room, ann, bob, watcher, last } = table();
    room.pov.share(0, true);
    room.pov.follow(watcher, 0);
    const before = last()!.hand.length;
    act(room, ann, { t: 'draw', n: 1 });
    expect(last()!.hand).toHaveLength(before + 1);
    expect(bob.of('pov')).toEqual([]);
    expect(ann.of('pov')).toEqual([]);
  });

  it('follows one player at a time, and stops when asked', () => {
    const { room, ann, watcher, last } = table();
    room.pov.share(0, true);
    room.pov.follow(watcher, 1);
    expect(JSON.stringify(watcher.got)).not.toContain('ann-card');
    room.pov.follow(watcher, null);
    const count = watcher.of('pov').length;
    act(room, ann, { t: 'draw', n: 1 });
    expect(watcher.of('pov')).toHaveLength(count);
    expect(last()!.seat).toBe(1);
  });

  it('passes on where a player aims, but never names a card the watcher may not see', () => {
    const { room, ann, watcher } = table();
    room.pov.follow(watcher, 0);
    const inHand = ann.view().hand[0]!.iid;
    const hand = { seat: 0, zone: 'hand', iid: inHand, index: 0, x: 0.5, y: 0.5 } as const;
    room.pov.point(0, hand);
    expect(aimOf(watcher, 0)).toEqual({ seat: 0, zone: 'hand', index: 0, x: 0.5, y: 0.5 });
    const commander = ann.view().players[0]!.zones.command[0]!.iid;
    room.pov.point(0, { seat: 0, zone: 'command', iid: commander, x: 0.1, y: 0.2 });
    expect(aimOf(watcher, 0)!.iid).toBe(commander);
    room.pov.share(0, true);
    room.pov.point(0, hand);
    expect(aimOf(watcher, 0)!.iid).toBe(inHand);
    room.pov.point(0, { seat: 0, zone: 'battlefield', iid: 'nonsense', x: 0, y: 0 });
    expect(aimOf(watcher, 0)!.iid).toBeUndefined();
    room.pov.point(0, null);
    expect(aimOf(watcher, 0)).toBeUndefined();
  });

  it('shows that a card is being dragged, without naming one the watcher may not see', () => {
    const { room, ann, watcher } = table();
    room.pov.follow(watcher, 0);
    const inHand = ann.view().hand[0]!.iid;
    const dragging = { seat: 0, zone: 'battlefield', drag: inHand, x: 0.5, y: 0.5 } as const;
    room.pov.point(0, dragging);
    expect(aimOf(watcher, 0)!.drag).toBe('');
    room.pov.share(0, true);
    room.pov.point(0, dragging);
    expect(aimOf(watcher, 0)!.drag).toBe(inHand);
  });

  it('sends every cursor to every watcher, a shared hand named only to those who follow it', () => {
    const { room, ann, bob, watcher } = table();
    const whole = spectate(room);
    room.pov.follow(watcher, 0);
    room.pov.share(0, true);
    const inHand = ann.view().hand[0]!.iid;
    room.pov.point(0, { seat: 0, zone: 'hand', iid: inHand, index: 0, x: 0.5, y: 0.5 });
    room.pov.point(1, { seat: 0, zone: 'battlefield', x: 0.25, y: 0.75 });
    expect(aimOf(watcher, 0)!.iid).toBe(inHand);
    expect(aimOf(watcher, 1)).toEqual({ seat: 0, zone: 'battlefield', x: 0.25, y: 0.75 });
    expect(aimOf(whole, 0)).toEqual({ seat: 0, zone: 'hand', index: 0, x: 0.5, y: 0.5 });
    expect(JSON.stringify(whole.got)).not.toContain(inHand);
    expect(ann.of('cursors')).toEqual([]);
    expect(bob.of('cursors')).toEqual([]);
  });

  it('drops the cursor of a player who loses their connection', () => {
    const { room, ann, watcher } = table();
    room.pov.point(0, { seat: 0, zone: 'battlefield', x: 0, y: 0 });
    expect(aimOf(watcher, 0)).toBeDefined();
    drop(room, ann);
    expect(aimOf(watcher, 0)).toBeUndefined();
  });

  it('tells the table when a player starts and stops showing their hand, once each', () => {
    const { room, ann, bob } = table();
    const said = () => bob.view().log.filter((l) => l.includes('watchers'));
    // What every page says on sitting down: nothing to tell.
    room.pov.share(0, false);
    room.broadcast();
    expect(said()).toEqual([]);
    room.pov.share(0, true);
    room.pov.share(0, true);
    room.broadcast();
    expect(said()).toEqual(['Ann shows their hand to watchers']);
    // A reload says it again, and the table has been told already.
    const again = sit(room, 'Ann', ann.seatKey);
    room.pov.share(0, true);
    room.broadcast();
    expect(said()).toEqual(['Ann shows their hand to watchers']);
    room.pov.share(room.seatOf(again), false);
    room.broadcast();
    expect(said()).toEqual(['Ann shows their hand to watchers', 'Ann no longer shows their hand to watchers']);
  });

  it('does not let a newcomer on the seat inherit the permission', () => {
    const { room, ann, watcher, last } = table();
    room.pov.share(0, true);
    room.pov.follow(watcher, 0);
    const again = { send: () => {}, evict: () => {} };
    room.attach(0, again);
    room.broadcast();
    expect(last()).toMatchObject({ shared: false, hand: [] });
    void ann;
  });
});

describe('the followed player\'s windows', () => {
  const panels = [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4, node: { g: 'div', c: 'menu', x: 'Draw a card' } }];

  it('reach only the watchers who follow that player, only while shared, and no player', () => {
    const { room, ann, bob, watcher } = table();
    room.pov.follow(watcher, 0);
    room.pov.mirror(0, panels);
    expect(JSON.stringify(watcher.got)).not.toContain('Draw a card');
    room.pov.share(0, true);
    room.pov.mirror(0, panels);
    expect(watcher.of('mirror').at(-1)).toEqual({ t: 'mirror', seat: 0, panels });
    expect(ann.of('mirror')).toEqual([]);
    expect(bob.of('mirror')).toEqual([]);
    room.pov.follow(watcher, 1);
    room.pov.mirror(0, []);
    expect(watcher.of('mirror').at(-1)).toEqual({ t: 'mirror', seat: 1, panels: [] });
    room.pov.follow(watcher, 0);
    room.pov.mirror(0, panels);
    room.pov.share(0, false);
    expect(watcher.of('mirror').at(-1)).toEqual({ t: 'mirror', seat: 0, panels: [] });
  });

  it('are taken only as plain tags, classes and text', () => {
    expect(parseMirror(panels)).toEqual(panels);
    for (const node of [{ g: 'script' }, { g: 'iframe' }, { g: 'div', c: 'a"b' }, { g: 'div', k: [{ g: 'img' }] }]) {
      expect(parseMirror([{ ...panels[0], node }])).toBeUndefined();
    }
    expect(parseMirror([{ ...panels[0], node: { g: 'div', onclick: 'x', href: 'y' } }])![0]!.node).toEqual({ g: 'div' });
  });
});
