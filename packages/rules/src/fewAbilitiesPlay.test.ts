// Activated abilities few cards have: from exile while suspended, from the battlefield or the graveyard, paid with one of two kinds of card (CR 113.6, 602.5b, 702.62b).
import { expect, it } from 'vitest';
import { aimAt, countNamed, playedWhole, readCard } from './testing/play.js';
import { artifact, basic, creature, placed } from './testing/scenario.js';
import { activateProblem, playableActions } from './casting.js';
import { chars } from './characteristics.js';

it('"activate only if this card is suspended": from exile, with a time counter on it', () => {
  const garg = readCard('Large Gargoyle', 'Creature — Beast', '{9}{R}', 'Suspend 10—{R}\nSacrifice an artifact, creature, or land: Remove a time counter from this card. Activate only if this card is suspended.', '9/7');
  const own = garg.extra.findIndex((a) => a.kind === 'activated' && a.zone === 'exile');
  expect(own).toBeGreaterThanOrEqual(0);
  for (const where of [{ hands: [[garg], []] }, { graveyards: [[garg], []] }, { battlefield: [[garg, artifact('Cog', '{0}')], []] }]) {
    const t = playedWhole(where);
    expect(activateProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Large Gargoyle'), own)).not.toBeNull();
  }

  const away = playedWhole({ exile: [[garg], []], battlefield: [[artifact('Cog', '{0}')], []] });
  const card = away.sc.find('Large Gargoyle');
  expect(card.zone).toBe('exile');
  expect(activateProblem(away.sc.state, away.sc.lib, 0, card.id, own)).not.toBeNull();
  card.counters.time = 3;
  expect(playableActions(away.sc.state, away.sc.lib, 0).some((h) => h.obj === card.id && h.action.t === 'activate')).toBe(true);
  away.activate(0, 'Large Gargoyle', own, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [away.sc.id('Cog')] } : undefined));
  expect([away.sc.find('Large Gargoyle').counters.time, countNamed(away, 'Cog')]).toEqual([2, 0]);
});

it('"only if it is on the battlefield or in your graveyard": from either, by its owner', () => {
  const boon = readCard('Wind Boon', 'Enchantment', '{1}{W}', '{2}{W}: Return Wind Boon to its owner\'s hand. Activate only if Wind Boon is on the battlefield or in your graveyard.');
  for (const where of [{ battlefield: [[boon], []] }, { graveyards: [[boon], []] }]) {
    const t = playedWhole(where);
    expect(activateProblem(t.sc.state, t.sc.lib, 1, t.sc.id('Wind Boon'), 0)).not.toBeNull();
    t.activate(0, 'Wind Boon', 0);
    expect(t.hand(0).length).toBe(1);
  }
  const held = playedWhole({ hands: [[boon], []] });
  expect(activateProblem(held.sc.state, held.sc.lib, 0, held.sc.id('Wind Boon'), 0)).not.toBeNull();
});

it('a discard of one kind of card or of another', () => {
  const rod = readCard('Ember Rod', 'Artifact', '{0}', '{1}, {T}, Discard a Mountain card or a red card: Draw a card.');
  const with_ = (hand: Parameters<typeof playedWhole>[0]) => playedWhole({ battlefield: [[rod], []], libraries: [[basic('Island')], []], ...hand });
  const no = with_({ hands: [[creature('Ox', '{G}', 2, 2), basic('Forest')], []] });
  expect(playableActions(no.sc.state, no.sc.lib, 0).some((h) => h.action.t === 'activate')).toBe(false);
  for (const card of [basic('Mountain'), creature('Imp', '{R}', 1, 1)]) {
    const t = with_({ hands: [[card], []] });
    t.activate(0, 'Ember Rod', 0);
    expect([countNamed(t, 'Ember Rod'), t.names(t.hand(0))]).toEqual([1, ['Island']]);
  }
});

it('becomes a legendary creature of one kind; counters for each color; the opponents\' untap steps', () => {
  const sar = readCard('Dragon Speaker', 'Legendary Artifact', '{0}', '{0}: Until end of turn, Dragon Speaker becomes a legendary 4/4 red Dragon creature with flying, indestructible, and haste.');
  const t = playedWhole({ battlefield: [[sar], []] });
  t.activate(0, 'Dragon Speaker', 0);
  const d = chars(t.sc.state, t.sc.lib, t.sc.id('Dragon Speaker'));
  expect([d.types, d.supertypes, d.subtypes, d.power]).toEqual([['creature'], ['legendary'], ['Dragon'], 4]);

  const hue = readCard('Hue and Cry', 'Sorcery', '{0}', 'Choose up to two target creatures. For each of them, put a number of +1/+1 counters on it equal to the number of colors it is.');
  const two = playedWhole({ hands: [[hue], []], battlefield: [[creature('Duo', '{R}{G}', 1, 1), creature('Golem', '{2}', 1, 1)], []] });
  two.cast(0, 'Hue and Cry', aimAt(['Duo', 'Golem']));
  expect([two.sc.find('Duo').counters['+1/+1'], two.sc.find('Golem').counters['+1/+1'] ?? 0]).toEqual([2, 0]);

  const law = readCard('Slow Law', 'Enchantment', '{0}', "Your opponents can't untap more than two permanents during their untap steps.");
  const wood = (n: string) => placed(basic('Forest', n), { tapped: true });
  const lib = () => Array.from({ length: 9 }, () => basic('Island'));
  const u = playedWhole({ battlefield: [[law, wood('A'), wood('B'), wood('C')], [wood('D'), wood('E'), wood('F')]], libraries: [lib(), lib()], turn: { active: 0, step: 'end', priority: 0 } });
  const tapped = (names: string[]): number => names.filter((n) => u.sc.find(n).status.tapped).length;
  u.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 4000);
  expect(tapped(['D', 'E', 'F'])).toBe(1);
  u.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1', 4000);
  expect(tapped(['A', 'B', 'C'])).toBe(0);
});

it('"this ability costs {1} more to activate for each card in your hand", and {C} for each counter and one more', () => {
  const stone = readCard('Seeking Stone', 'Artifact', '{0}', '{3}, {T}: Draw three cards. This ability costs {1} more to activate for each card in your hand.');
  for (const [held, can] of [[1, true], [2, false]] as const) {
    const t = playedWhole({ battlefield: [[stone], []], hands: [Array.from({ length: held }, () => basic('Forest')), []], libraries: [Array.from({ length: 5 }, () => basic('Island')), []], pools: ['GGGG', ''] });
    expect(playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate')).toBe(can);
    if (!can) continue;
    t.activate(0, 'Seeking Stone', 0);
    expect([t.hand(0).length, t.sc.state.players[0]?.pool.length]).toEqual([4, 0]);
  }
  const toy = readCard('Kind Toy', 'Artifact', '{0}', '{T}, Remove X charge counters from Kind Toy: Add an amount of {C} equal to X plus one.');
  expect(JSON.stringify(toy.extra[0])).toContain('"mana":true');
  readCard('Gate Guard', 'Creature — Human', '{0}', '{1}{U}, {T}: Target creature you control other than this creature has shroud for as long as this creature remains tapped. (It can\'t be the target of spells or abilities.)', '1/1');
});
