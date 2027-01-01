// Beam me up (CR 702.196) and a land's ability "until this card is cast from exile" (CR 611.2a).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { aimAt, both, pick, playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const canCast = (t: ReturnType<typeof playTable>, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === t.sc.id(name) && h.action.t === 'cast');

describe('beam me up (CR 702.196a)', () => {
  const beam = () => readCard('Test Rescue', 'Instant', '{4}{G}', "You gain 3 life.\nBeam me up {1}{G} (You may cast this card from your graveyard for {1}{G} if you also return a creature you control to its owner's hand. Then exile this spell.)");
  it('from the graveyard for its cost and a creature, then exiled', () => {
    const t = playTable({ pools: ['GG', ''], graveyards: [[beam()], []], battlefield: [[creature('Test Elk', '{1}', 2, 2)], [creature('Test Wolf', '{1}', 2, 2)]] });
    t.cast(0, 'Test Rescue');
    expect([t.life(0), t.sc.find('Test Rescue').zone, t.sc.find('Test Elk').zone, t.sc.find('Test Wolf').zone, t.sc.state.players[0]!.pool.length]).toEqual([43, 'exile', 'hand', 'battlefield', 0]);
  });
  it('not without a creature of its own, nor for its mana cost', () => {
    expect(canCast(playTable({ pools: ['GG', ''], graveyards: [[beam()], []], battlefield: [[], [creature('Test Wolf', '{1}', 2, 2)]] }), 'Test Rescue')).toBe(false);
    expect(canCast(playTable({ pools: ['GGGGGGG', ''], graveyards: [[beam()], []] }), 'Test Rescue')).toBe(false);
  });
  it('from the hand for its mana cost, and then it lies in the graveyard', () => {
    const t = playTable({ pools: ['GGGGG', ''], hands: [[beam()], []], battlefield: [[creature('Test Elk', '{1}', 2, 2)], []] });
    t.cast(0, 'Test Rescue');
    expect([t.life(0), t.sc.find('Test Rescue').zone, t.sc.find('Test Elk').zone]).toEqual([43, 'graveyard', 'battlefield']);
  });
});

describe('until this card is cast from exile (CR 400.7j, 611.2a)', () => {
  const scout = () => readCard('Test Scout', 'Creature — Human', '{1}{R}', '{2}, Exile this card from your hand: Target land gains "{T}: Add {U}, {B}, or {R}" until this card is cast from exile. You may cast this card for as long as it remains exiled.', '2/2');
  it('the land has the ability until then, on every turn', () => {
    const t = playTable({ pools: ['GG', ''], hands: [[scout()], []], battlefield: [[basic('Forest'), basic('Plains')], []] });
    t.activate(0, 'Test Scout', 0, both(aimAt(['Forest']), pick('Forest')));
    const abilities = (): number => playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.obj === t.sc.id('Forest')).length;
    expect([t.sc.find('Test Scout').zone, t.sc.state.effects.length, abilities()]).toEqual(['exile', 1, 4]);
    t.sc.state.players[0]!.pool = [];
    expect(canCast(t, 'Test Scout')).toBe(true);
    t.cast(0, 'Test Scout');
    expect([t.sc.find('Test Scout').zone, t.sc.state.effects.length, abilities()]).toEqual(['battlefield', 0, 0]);
  });
});

it.each(['Target land gains "{T}: Add {R}" until this card is cast.', 'Target land gains "{T}: Add {R}" until that card is cast from exile.'])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Instant', '{1}', text))).not.toEqual(['understood']);
});
