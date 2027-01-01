import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { describe as describeEvent } from './log.js';
import { playTable, read, written, type Chooser, type PlayTable } from './testing/play.js';
import { eventsFor, viewFor } from './view.js';

const thing = (name: string) => written(name, 'Artifact', '{2}', '');
const [ash, birch, cedar] = [thing('Ash'), thing('Birch'), thing('Cedar')];
const library = (t: PlayTable, seat = 0): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());

/** Answers each question of an order with these names, in turn. */
const inOrder = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' && /in the order/.test(p.body.text)
  ? { k: 'chooseObjects', objs: names.flatMap((n) => (p.body.k === 'chooseObjects' ? p.body.from.filter((id) => t.names([id])[0] === n) : [])) }
  : p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal } : undefined);

describe('several cards put into a library at once (CR 401.4)', () => {
  const up = 'Put up to three target artifact cards from your graveyard on top of your library.';
  const under = 'Put up to three target artifact cards from your graveyard on the bottom of your library.';
  it.each([
    [up, ['Cedar', 'Ash', 'Birch'], ['Cedar', 'Ash', 'Birch', 'Old']],
    [up, ['Birch', 'Cedar', 'Ash'], ['Birch', 'Cedar', 'Ash', 'Old']],
    [under, ['Cedar', 'Ash', 'Birch'], ['Old', 'Cedar', 'Ash', 'Birch']],
    ['Reveal the top three cards of your library, then put them back in any order.', ['Cedar', 'Ash', 'Birch'], ['Cedar', 'Ash', 'Birch', 'Old']],
    ['Reveal the top three cards of your library. Put any number of artifact cards from among them into your hand and the rest on the bottom of your library.', ['Cedar', 'Ash', 'Birch'], ['Old', 'Cedar', 'Ash', 'Birch']],
  ])('%s %j', (text, order, now) => {
    const rite = read(written('Test Rite', 'Sorcery', '{B}', text));
    const fromTop = text.startsWith('Reveal');
    const play = (names: string[]): { t: PlayTable; events: GameEvent[] } => {
      const t = playTable({ hands: [[rite], []], graveyards: [fromTop ? [] : [ash, birch, cedar], []], libraries: [[...(fromTop ? [ash, birch, cedar] : []), thing('Old')], []] });
      return { t, events: t.cast(0, 'Test Rite', inOrder(...names)) };
    };
    const { t, events } = play(order);
    expect(library(t)).toStrictEqual(now);
    const asked = t.asked.filter((p) => p.body.k === 'chooseObjects' && /in the order/.test(p.body.text));
    expect(asked.map((p) => [p.seat, p.private])).toStrictEqual([[0, true]]);
    // Another order: nothing that seat 1 or a spectator is sent is any different.
    const other = play([...order].reverse());
    expect(library(other.t)).not.toStrictEqual(now);
    for (const seat of [1, null]) {
      const sent = (x: { t: PlayTable; events: GameEvent[] }): unknown => [viewFor(x.t.sc.state, x.t.sc.lib, seat), eventsFor(x.t.sc.state, x.t.sc.lib, seat, x.events), x.events.map((e) => describeEvent(x.t.sc.state, x.t.sc.lib, e, ['Ann', 'Bob']))];
      expect(sent(other)).toStrictEqual(sent({ t, events }));
    }
  });

  it('asks each owner about their own cards only, and nobody about one card or a random order', () => {
    const rite = read(written('Test Rite', 'Sorcery', '{B}', "Put up to three target artifacts on the bottom of their owners' libraries."));
    const t = playTable({ hands: [[rite], []], battlefield: [[thing('Mine')], [ash, birch]], libraries: [[], [thing('Old')]] });
    t.cast(0, 'Test Rite', inOrder('Birch', 'Ash'));
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.private])).toStrictEqual([[1, true]]);
    expect([library(t, 0), library(t, 1)]).toStrictEqual([['Mine'], ['Old', 'Birch', 'Ash']]);
  });
});
