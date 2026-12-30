// Token copies that enter tapped and attacking (CR 508.4, 707.2), with a count said first (CR 701.9), and "X if ... are
// in your graveyard. Otherwise, Y".
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));

describe('a tapped and attacking copy', () => {
  const trickster = readCard('Test Trickster', 'Legendary Creature — God Villain', '{2}{U}', "Whenever ~ attacks, create a tapped and attacking token that's a copy of another target Villain you control, except it isn't legendary and it's an Illusion in addition to its other types. Sacrifice that token at the beginning of the next end step.", '2/2');
  const brute = readCard('Test Brute', 'Legendary Creature — Human Villain', '{2}{R}', '', '4/4');
  it('deals its damage, is no legend, and goes at the end step', () => {
    const t = playTable({ battlefield: [[trickster, brute], []], libraries: [deck, deck] });
    fight(t, [['Test Trickster', 1]], [], aimAt(['Test Brute']));
    const copy = Object.values(t.sc.state.objects).find((o) => o.zone === 'battlefield' && o.kind === 'token');
    const d = chars(t.sc.state, t.sc.lib, copy?.id ?? '');
    expect([t.sc.state.players[1]?.life, d.supertypes, d.subtypes.includes('Illusion'), copy?.status.tapped]).toStrictEqual([34, [], true, true]);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(countNamed(t, 'Test Brute')).toBe(1);
  });
});

describe('"for each card you\'ve discarded this turn, create a token that\'s a copy of ~"', () => {
  const laser = readCard('Test Laser', 'Legendary Creature — Elemental', '{2}{R}', "Whenever ~ attacks, for each card you've discarded this turn, create a token that's a copy of ~, except the token isn't legendary. The tokens enter tapped and attacking. Exile the tokens at the beginning of the next end step.", '2/2');
  const loss = readCard('Test Loss', 'Sorcery', '{B}', 'Each player discards two cards.');
  const play = (discard: boolean) => {
    const t = playTable({ battlefield: [[laser], []], hands: [[loss, basic('Island'), basic('Swamp')], [basic('Plains')]], libraries: [deck, deck] });
    if (discard) t.cast(0, 'Test Loss');
    fight(t, [['Test Laser', 1]]);
    const there = countNamed(t, 'Test Laser');
    const life = t.sc.state.players[1]?.life;
    advance(t, mainOf(1, t.sc.state.turn.number));
    return [there, life, countNamed(t, 'Test Laser')];
  };
  it('as many as you discarded, all exiled later', () => {
    expect([play(true), play(false)]).toStrictEqual([[3, 34, 1], [1, 38, 1]]);
  });
});

describe('"if seven or more land cards are in your graveyard. Otherwise, ..."', () => {
  const swarm = readCard('Test Swarm', 'Creature — Insect', '{2}{B}', "Whenever you sacrifice a land, create a tapped token that's a copy of ~ if seven or more land cards are in your graveyard. Otherwise, create a tapped 1/1 black Bat creature token with flying.", '3/3');
  const quarry = readCard('Test Quarry', 'Land', '', '{T}, Sacrifice ~: You gain 1 life.');
  const play = (lands: number, others: number) => {
    const t = playTable({ battlefield: [[swarm, quarry], []], graveyards: [[...Array.from({ length: lands }, () => basic('Forest')), ...Array.from({ length: others }, () => creature('Test Ant', '{G}', 1, 1))], []], libraries: [deck, deck] });
    t.activate(0, 'Test Quarry', 0);
    return [countNamed(t, 'Test Swarm'), countNamed(t, 'Bat')];
  };
  it('land cards only are counted, the one just sacrificed too', () => {
    expect([play(6, 0), play(5, 3)]).toStrictEqual([[2, 0], [1, 1]]);
  });
  it("another player's graveyard is not meant and not read", () => {
    expect(readings(written('Test Odd', 'Creature — Cat', '{W}', "Whenever ~ attacks, draw a card if seven or more land cards are in an opponent's graveyard.", { pt: '1/1' }))).not.toContain('understood');
  });
});
