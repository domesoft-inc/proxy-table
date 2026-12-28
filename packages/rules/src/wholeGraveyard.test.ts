// A whole graveyard at once: "exile target player's graveyard" (CR 115.1, 406) and "shuffle your
// graveyard into your library" (CR 701.24).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, written } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const marsh = () => written('Test Marsh', 'Sorcery', '{B}', "Exile target player's graveyard.");
const mend = () => written('Test Mend', 'Sorcery', '{G}', 'Return all land cards from your graveyard to the battlefield, then shuffle your graveyard into your library.');
const bear = (who: string) => written(who + ' Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const yard = (who: string): CardSpec[] => [bear(who), basic('Forest', who + ' Forest')];
const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));

describe('"exile target player\'s graveyard"', () => {
  it('reads whole and says so again', () => {
    const a = marsh().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe("Exile target player's graveyard.");
    expect(written('Test Again', 'Sorcery', '{B}', 'Exile all cards from target opponent\'s graveyard.').extra[0]!.conf).toBe('understood');
  });

  it('only that player\'s graveyard, among three', () => {
    const t = playTable({ players: 3, hands: [[marsh()], [], []], graveyards: [yard('My'), yard('Their'), yard('Third')] });
    t.cast(0, 'Test Marsh', aimAt([1]));
    expect(['Their Bear', 'Their Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile']);
    expect(['My Bear', 'Third Bear'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
  });

  it('an empty graveyard may be targeted: nothing happens', () => {
    const t = playTable({ hands: [[marsh()], []], graveyards: [yard('My'), []] });
    t.cast(0, 'Test Marsh', aimAt([1]));
    expect(t.sc.find('My Bear').zone).toBe('graveyard');
  });
});

describe('"then shuffle your graveyard into your library"', () => {
  it('reads whole and says so again', () => {
    const a = mend().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toContain('Shuffle your graveyard into your library');
  });

  it('the lands come back, the rest goes into the library, only mine', () => {
    const t = playTable({ hands: [[mend()], []], graveyards: [yard('My'), yard('Their')] });
    const events = t.cast(0, 'Test Mend');
    expect(t.sc.find('My Forest').zone).toBe('battlefield');
    expect(t.sc.find('My Bear').zone).toBe('library');
    expect(['Their Bear', 'Their Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
    expect(shuffles(events)).toStrictEqual([0]);
  });

  it('an empty graveyard: the library is still shuffled (CR 701.24c)', () => {
    const t = playTable({ hands: [[mend()], []] });
    expect(shuffles(t.cast(0, 'Test Mend'))).toStrictEqual([0]);
  });
});

describe('a Saga whose last chapter shuffles the graveyard', () => {
  it('is still on the battlefield while that chapter waits, so it ends in the graveyard (CR 714.4)', () => {
    const saga = written('Test Saga', 'Enchantment — Saga', '{G}', 'I, II — You gain 1 life.\nIII — Shuffle your graveyard into your library.');
    const filler = () => Array.from({ length: 12 }, (_, i) => bear('Fill ' + i));
    const t = playTable({ hands: [[saga], []], libraries: [filler(), filler()] });
    t.cast(0, 'Test Saga');
    let seenOnStack: string | undefined;
    for (let i = 0; i < 400 && t.sc.state.turn.number < 8; i++) {
      const s = t.sc.state;
      if (s.zones.stack.length > 0 && s.players[0]!.life === 42) seenOnStack = t.sc.find('Test Saga').zone;
      if (s.pending || s.turn.priority === null) t.settle();
      else t.d.pass(s.turn.priority);
    }
    expect(seenOnStack).toBe('battlefield');
    expect(t.sc.find('Test Saga').zone).toBe('graveyard');
  });
});

describe('a graveyard exiled beside another target', () => {
  it.each(["Exile target player's graveyard. Destroy target creature.", "Destroy target creature. Exile target player's graveyard."])('%s asks for both', (text) => {
    const both = written('Test Both', 'Sorcery', '{B}', text);
    const t = playTable({ hands: [[both], []], battlefield: [[], [bear('Stands')]], graveyards: [[], [bear('Lies')]] });
    const creatureFirst = text.startsWith('Destroy');
    t.cast(0, 'Test Both', creatureFirst ? aimAt(['Stands Bear'], [1]) : aimAt([1], ['Stands Bear']));
    expect([t.sc.find('Stands Bear').zone, t.sc.find('Lies Bear').zone]).toStrictEqual([creatureFirst ? 'exile' : 'graveyard', 'exile']);
  });
});

describe('an empty selection that is not your own graveyard', () => {
  it('shuffles nothing', () => {
    const card = mend();
    const a = card.extra[0] as unknown as { effect: { steps: { op: string; what?: { filter?: { controller?: string } } }[] } };
    a.effect.steps.find((x) => x.op === 'shuffleInto')!.what!.filter!.controller = 'opponent';
    const t = playTable({ hands: [[card], []] });
    expect(shuffles(t.cast(0, 'Test Mend'))).toStrictEqual([]);
  });
});
