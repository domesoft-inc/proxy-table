// "Activate only ..." (CR 602.5b): more of the times and facts an ability can wait for, and "only as an
// instant" of a mana ability (CR 605.3a).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { manaSources } from './mana.js';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { fight, pick, playTable, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const reads = (only: string): boolean => written('Test Words', 'Creature — Bear', '{1}', '{0}: You gain 1 life. Activate only ' + only + '.', { pt: '2/2' }).extra?.every(isAutomatic) ?? false;
const bear = (name: string, text = '') => written(name, 'Creature — Bear', '{1}', text, { pt: '2/2' });
const offered = (t: PlayTable, name: string): boolean => {
  const id = t.sc.state.zones.battlefield.concat(...t.sc.state.players.map((p) => t.sc.state.zones.graveyard[p.seat] ?? [])).find((x) => t.names([x])[0] === name);
  return playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === id && h.action.t === 'activate');
};
/** In which steps of a combat the ability of the card is offered to seat 0. */
const stepsOffered = (t: PlayTable, name: string, attacks: [string, number][], blocks: [string, string][] = []): string[] => {
  const seen = new Set<string>();
  const act = t.d.act.bind(t.d);
  t.d.act = (...a: Parameters<typeof act>) => {
    if (t.sc.state.turn.priority === 0 && offered(t, name)) seen.add(t.sc.state.turn.step);
    return act(...a);
  };
  fight(t, attacks as Parameters<typeof fight>[1], blocks);
  return [...seen];
};

describe('reads', () => {
  it.each([
    'if ~ is attacking or blocking and only once each turn', 'if ~ is blocked', 'during the end of combat step', 'before the end of combat step',
    'if it has no time counters on it and only as a sorcery', "if you've cast three or more instant and/or sorcery spells this turn", 'if three or more cards left your graveyard this turn',
    'if you own a card in exile', 'if you control seven or more differently named lands', "if ~ doesn't have defender", 'if there are more cards in your graveyard than your library',
    'if an opponent was dealt combat damage by a legendary creature this turn', 'if there are ten or more loyalty counters among planeswalkers you control',
    'if ~ or another artifact entered the battlefield under your control this turn', 'during the declare blockers step, only if at least one creature is blocking ~, and only once each turn',
    'if this card is in your graveyard',
  ])('only %s', (only) => expect(reads(only)).toBe(true));
  it.each(['if it has no idea', 'if a creature fought this turn', 'as an instant', 'as a sorcery and only during the end of combat step', 'if an opponent was dealt combat damage by legendary creatures this turn'])('not: only %s', (only) => expect(reads(only)).toBe(false));
});

describe('times in a combat', () => {
  const at = (only: string) => bear('Test Scout', '{0}: You gain 1 life. Activate only ' + only + '.');
  const table = (only: string): PlayTable => playTable({ battlefield: [[at(only)], [creature('Test Wall', '{1}', 0, 4)]] });
  const ATTACK: [string, number][] = [['Test Scout', 1]];
  const BLOCK: [string, string][] = [['Test Wall', 'Test Scout']];
  it('"is blocked": from the blocks on, and not when nobody blocks', () => {
    expect(stepsOffered(table('if ~ is blocked'), 'Test Scout', ATTACK, BLOCK)).toStrictEqual(['declareBlockers', 'combatDamage', 'endCombat']);
    expect(stepsOffered(table('if ~ is blocked'), 'Test Scout', ATTACK)).toStrictEqual([]);
  });
  it('"attacking or blocking"', () => {
    expect(stepsOffered(table('if ~ is attacking or blocking'), 'Test Scout', ATTACK)[0]).toBe('declareAttackers');
    expect(stepsOffered(table('if ~ is attacking or blocking'), 'Test Scout', [])).toStrictEqual([]);
  });
  it('the end of combat step alone, and everything before it', () => {
    expect(stepsOffered(table('during the end of combat step'), 'Test Scout', ATTACK)).toStrictEqual(['endCombat']);
    expect(stepsOffered(table('before the end of combat step'), 'Test Scout', ATTACK)).not.toContain('endCombat');
  });
  it('"at least one creature is blocking ~", in that step only', () => {
    const only = 'during the declare blockers step, only if at least one creature is blocking ~, and only once each turn';
    expect(stepsOffered(table(only), 'Test Scout', ATTACK, BLOCK)).toStrictEqual(['declareBlockers']);
    expect(stepsOffered(table(only), 'Test Scout', ATTACK)).toStrictEqual([]);
  });
  it('"dealt combat damage by a legendary creature": what dealt it counts', () => {
    const hero = (type: string) => written('Test Hero', type, '{1}', '', { pt: '3/3' });
    for (const [type, want] of [['Legendary Creature — Human', true], ['Creature — Human', false]] as const) {
      const t = playTable({ battlefield: [[at('if an opponent was dealt combat damage by a legendary creature this turn'), hero(type)], []] });
      expect(offered(t, 'Test Scout')).toBe(false);
      fight(t, [['Test Hero', 1]]);
      expect(offered(t, 'Test Scout')).toBe(want);
    }
  });
});

it('"only if this card is in your graveyard": there and not on the battlefield', () => {
  const ghost = bear('Test Ghost', '{0}: You gain 1 life. Activate only if this card is in your graveyard.');
  expect(offered(playTable({ battlefield: [[ghost]] }), 'Test Ghost')).toBe(false);
  expect(offered(playTable({ graveyards: [[ghost]] }), 'Test Ghost')).toBe(true);
});

describe('"only as an instant"', () => {
  const gem = written('Test Gem', 'Artifact', '{0}', 'Discard your hand, Sacrifice this artifact: Add three mana of any one color. Activate only as an instant.');
  const ring = written('Test Ring', 'Artifact', '{0}', '{T}: Add {C}{C}. Activate only as an instant.');
  it('no payment counts on it, but with priority it makes its mana at once', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[ring]], hands: [[creature('Test Bear', '{2}', 2, 2)]] });
    expect(manaSources(t.sc.state, t.sc.lib, 0)).toStrictEqual([]);
    expect(playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(false);
    t.activate(0, 'Test Ring', 0);
    expect(t.sc.state.players[0]?.pool.map((u) => u.type)).toStrictEqual(['C', 'C']);
  });
  it('the hand goes as part of the cost', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[gem]], hands: [[basic('Forest', 'Test Wood'), creature('Test Bear', '{2}', 2, 2)]] });
    t.activate(0, 'Test Gem', 0, pick());
    expect([t.hand(0).length, t.sc.find('Test Gem').zone, t.sc.state.players[0]?.pool.length]).toStrictEqual([0, 'graveyard', 3]);
  });
});
