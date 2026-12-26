// "The owner of target permanent shuffles it into their library, then reveals the top card of
// their library. If it's a permanent card, they put it onto the battlefield." (CR 701.24, 701.20,
// 110.4, 111.7, 608.2b): the owner, not the controller, shuffles and reveals; a permanent card
// enters under that owner's control; any other card stays on top; a token's owner still shuffles.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, placed, token, type CardSpec } from './testing/scenario.js';

const warp = () => written('Test Warp', 'Instant', '{2}{R}', "The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.");
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const relics = (who: string): CardSpec[] => [1, 2, 3, 4].map((i) => written(who + ' Relic ' + i, 'Artifact', '{9}', ''));
const spells = (who: string): CardSpec[] => [1, 2, 3, 4].map((i) => written(who + ' Lesson ' + i, 'Sorcery', '{9}', 'Draw a card.'));
const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));
const of = (t: PlayTable, seat: number, zone: string): string[] => t.names(Object.values(t.sc.state.objects).filter((o) => o.zone === zone && (zone === 'battlefield' ? o.controller : o.owner) === seat).map((o) => o.id)).sort();

describe('"the owner of target permanent shuffles it into their library, then reveals the top card ... if it is a permanent card, they put it onto the battlefield"', () => {
  it('reads whole', () => {
    const a = warp().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe("The owner of target permanent shuffles it into their library. Its owner reveals the top card of their library. If it's a permanent card, return it to the battlefield under its owner's control.");
  });

  it("the permanent is shuffled into its owner's library and the permanent card revealed from the top enters under that owner's control", () => {
    const t = playTable({ hands: [[warp()], []], battlefield: [[], [bear()]], libraries: [spells('My'), relics('Their')] });
    const events = t.cast(0, 'Test Warp', aimAt(['Test Bear']));
    expect(shuffles(events)).toStrictEqual([1]);
    // Five permanent cards were in that library: one of them, perhaps the Bear itself, is now on the battlefield.
    const there = of(t, 1, 'battlefield');
    expect(there).toHaveLength(1);
    expect(of(t, 1, 'library')).toHaveLength(4);
    expect([...there, ...of(t, 1, 'library')].sort()).toStrictEqual(['Test Bear', 'Their Relic 1', 'Their Relic 2', 'Their Relic 3', 'Their Relic 4']);
    expect(events.some((e) => e.e.k === 'reveal' && e.vis === 'public')).toBe(true);
    expect(of(t, 0, 'battlefield')).toStrictEqual([]);
  });

  it('a token: its owner still shuffles and reveals; a card that is no permanent card stays on top of the library', () => {
    const t = playTable({ hands: [[warp()], []], battlefield: [[], [token('Test Spirit', 1, 1)]], libraries: [relics('My'), spells('Their')] });
    const events = t.cast(0, 'Test Warp', aimAt(['Test Spirit']));
    expect(shuffles(events)).toStrictEqual([1]);
    expect(of(t, 1, 'battlefield')).toStrictEqual([]);
    expect(of(t, 1, 'library')).toHaveLength(4);
    expect(of(t, 1, 'graveyard')).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
  });

  it("a permanent controlled by another player than its owner: the owner's library, and the card found is the owner's", () => {
    // Seat 1 controls a Bear that seat 0 owns.
    const t = playTable({ hands: [[warp()], []], battlefield: [[placed(bear(), { controller: 1 })], []], libraries: [relics('My'), spells('Their')] });
    const events = t.cast(0, 'Test Warp', aimAt(['Test Bear']));
    expect(shuffles(events)).toStrictEqual([0]);
    expect(of(t, 0, 'battlefield')).toHaveLength(1);
    expect(of(t, 1, 'battlefield')).toStrictEqual([]);
    expect(of(t, 1, 'library')).toHaveLength(4);
  });

  it('the target gone before it resolves: nobody shuffles and nothing is revealed', () => {
    const t = playTable({ hands: [[warp(), snuff()], []], battlefield: [[], [bear()]], libraries: [spells('My'), relics('Their')] });
    t.put(0, 'Test Warp', aimAt(['Test Bear']));
    const events = t.cast(0, 'Test Snuff', aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(shuffles(events)).toStrictEqual([]);
    expect(of(t, 1, 'battlefield')).toStrictEqual([]);
  });

  describe('a commander whose owner is asked where it goes (CR 903.9b)', () => {
    const chief = () => asCommander(written('Test Chief', 'Legendary Creature — Bear', '{1}{G}', '', { pt: '2/2' }));
    const toCommand = (move: boolean): Chooser => (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined);
    const table = () => playTable({ hands: [[warp()], []], battlefield: [[], [chief()]], libraries: [spells('My'), spells('Their')] });

    it('kept out of the command zone: it is in the library before that library is shuffled, and the rest goes on after', () => {
      const t = table();
      const events = t.cast(0, 'Test Warp', both(aimAt(['Test Chief']), toCommand(false)));
      const kinds = events.map((e) => (e.e.k === 'zone' && e.e.to === 'library' ? 'toLibrary' : e.e.k));
      expect(kinds.filter((k) => k === 'toLibrary' || k === 'shuffle' || k === 'reveal')).toStrictEqual(['toLibrary', 'shuffle', 'reveal']);
      expect(shuffles(events)).toStrictEqual([1]);
      // Five cards were shuffled, the commander among them; whichever is on top was revealed.
      expect([...of(t, 1, 'battlefield'), ...of(t, 1, 'library')].sort()).toStrictEqual(['Test Chief', 'Their Lesson 1', 'Their Lesson 2', 'Their Lesson 3', 'Their Lesson 4']);
    });

    it('put into the command zone instead: the library is still shuffled, once (CR 701.24c)', () => {
      const t = table();
      const events = t.cast(0, 'Test Warp', both(aimAt(['Test Chief']), toCommand(true)));
      expect(t.sc.find('Test Chief').zone).toBe('command');
      expect(shuffles(events)).toStrictEqual([1]);
      expect(of(t, 1, 'library')).toHaveLength(4);
    });
  });
});

describe('"tap target creature, then the owner of target artifact shuffles it into their library": two targets (CR 115.1, 601.2c)', () => {
  it('a creature and an artifact are chosen: the one is tapped, the other shuffled into its owner\'s library', () => {
    const rod = written('Test Rod', 'Artifact', '{2}', '{T}: Tap target creature, then the owner of target artifact shuffles it into their library.');
    expect(rod.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ battlefield: [[rod], [bear(), written('Their Trinket', 'Artifact', '{1}', '')]], libraries: [spells('My'), spells('Their')] });
    const events = t.activate(0, 'Test Rod', 0, aimAt(['Test Bear'], ['Their Trinket']));
    const asked = t.asked.find((p) => p.body.k === 'targets');
    expect(asked?.body.k === 'targets' ? asked.body.reqs.length : 0).toBe(2);
    expect(t.sc.find('Test Bear')).toMatchObject({ zone: 'battlefield', status: { tapped: true } });
    expect(t.sc.find('Their Trinket').zone).toBe('library');
    expect(shuffles(events)).toStrictEqual([1]);
  });
});
