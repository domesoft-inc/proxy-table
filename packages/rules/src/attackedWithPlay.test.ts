// Attackers of a kind counted for the turn, a payment of half of one's life, damage a creature would deal next, a delayed
// destruction that is final, an untap step that spares nothing with an activated ability (CR 508.1, 502.3, 601.2c, 603.7, 615.8, 701.19c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countNamed, countersOf, fight, playedWhole, readCard, say } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);
const fish = (name: string) => readCard(name, 'Creature — Merfolk', '{0}', '', '1/1');
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const endStep = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n || s.turn.step === 'cleanup'); };

describe('attackers of a kind this turn', () => {
  const navigator = readCard('Chart', 'Artifact', '{0}', 'As long as you attacked with three or more Merfolk this turn, Merfolk you control get +1/+0.');
  it('counts them as they were declared, the dead too', () => {
    const t = playedWhole({ battlefield: [[navigator, fish('Eel'), fish('Cod'), fish('Ray'), ox], [creature('Wall', '{0}', 0, 3)]] });
    fight(t, [['Eel', 1], ['Cod', 1], ['Ray', 1]], []);
    expect([power(t, 'Eel'), power(t, 'Ox')]).toEqual([2, 2]);
  });
  it('two and another creature are not three', () => {
    const t = playedWhole({ battlefield: [[navigator, fish('Eel'), fish('Cod'), ox], []] });
    fight(t, [['Eel', 1], ['Cod', 1], ['Ox', 1]]);
    expect(power(t, 'Eel')).toBe(1);
  });
  it('those that neither attacked nor entered', () => {
    const doctor = readCard('Healer', 'Creature — Human', '{0}', "At the beginning of your end step, put a +1/+1 counter on each creature you control that didn't attack or enter this turn. Untap those creatures.", '1/1');
    const t = playedWhole({ hands: [[fish('Cod')], []], battlefield: [[doctor, placed(ox, { tapped: true }), fish('Eel')], []] });
    t.cast(0, 'Cod');
    fight(t, [['Eel', 1]]);
    endStep(t);
    expect(['Healer', 'Ox', 'Eel', 'Cod'].map((n) => countersOf(t, n))).toEqual([1, 1, 0, 0]);
    expect([t.sc.find('Ox').status.tapped, t.sc.find('Eel').status.tapped]).toEqual([false, true]);
  });
});

it('half of their life by each opponent who can not sacrifice', () => {
  const storm = readCard('Gale', 'Sorcery', '{0}', "Each opponent sacrifices a creature of their choice. Each opponent who can't loses half their life, rounded up.");
  const t = playedWhole({ players: 3, hands: [[storm], [], []], battlefield: [[], [ox], []], life: [40, 40, 15] });
  t.cast(0, 'Gale');
  expect([t.life(1), t.life(2), countNamed(t, 'Ox')]).toEqual([40, 7, 0]);
});

it('recover for half of the life', () => {
  const killer = readCard('Knife', 'Creature — Human', '{0}', 'Recover—Pay half your life, rounded up. (When another creature is put into your graveyard from the battlefield, you may pay half your life, rounded up. If you do, return this card from your graveyard to your hand. Otherwise, exile this card.)', '3/1');
  const play = (yes: boolean): PlayTable => {
    const t = playedWhole({ hands: [[readCard('Doom', 'Instant', '{0}', 'Destroy target creature.')], []], graveyards: [[killer], []], battlefield: [[ox], []] });
    t.cast(0, 'Doom', both(aimAt(['Ox']), say(yes)));
    return t;
  };
  const paid = play(true);
  expect([paid.life(0), paid.sc.find('Knife').zone]).toEqual([20, 'hand']);
  const not = play(false);
  expect([not.life(0), not.sc.find('Knife').zone]).toEqual([40, 'exile']);
});

it('the next damage of one creature, and the life for it', () => {
  const awe = readCard('Awe', 'Instant', '{0}', 'The next time target creature would deal damage this turn, prevent that damage. You gain life equal to the damage prevented this way.');
  const t = playedWhole({ hands: [[awe], []], battlefield: [[ox, creature('Elk', '{0}', 3, 3)], []] });
  t.cast(0, 'Awe', aimAt(['Elk']));
  fight(t, [['Ox', 1], ['Elk', 1]]);
  expect([t.life(0), t.life(1)]).toEqual([43, 38]);
});

it('destroyed for good as the barge leaves', () => {
  const barge = readCard('Barge', 'Artifact', '{0}', "{3}: Target creature gains islandwalk until end of turn. When this artifact leaves the battlefield this turn, destroy that creature. A creature destroyed this way can't be regenerated.");
  const troll = readCard('Troll', 'Creature — Troll', '{0}', '{0}: Regenerate Troll.', '2/2');
  const t = playedWhole({ hands: [[readCard('Rust', 'Instant', '{0}', 'Destroy target artifact.')], []], battlefield: [[barge, troll, ox], []] });
  t.activate(0, 'Barge', 0, aimAt(['Troll']));
  t.activate(0, 'Troll', 0);
  t.cast(0, 'Rust', aimAt(['Barge']));
  expect([countNamed(t, 'Troll'), countNamed(t, 'Ox')]).toEqual([0, 1]);
});

it('a permanent that is a creature, or any at all for the right mana', () => {
  const cut = readCard('Cut', 'Instant', '{2}', "Destroy target nonland permanent if it's a creature or if {G}{W} was spent to cast this spell.");
  const rock = readCard('Rock', 'Artifact', '{0}', '');
  const play = (mana: string, at: string): number => {
    const t = playedWhole({ hands: [[cut], []], battlefield: [[], [ox, rock]], pools: [mana, ''] });
    t.cast(0, 'Cut', aimAt([at]));
    return countNamed(t, at);
  };
  expect([play('RR', 'Ox'), play('RR', 'Rock'), play('GW', 'Rock')]).toEqual([0, 1, 0]);
});

it('X target creatures share the damage', () => {
  const rain = readCard('Hail', 'Sorcery', '{X}{R}', 'Hail deals 5 damage divided as you choose among X target creatures and/or planeswalkers.');
  const t = playedWhole({ hands: [[rain], []], battlefield: [[], [ox, creature('Elk', '{0}', 3, 3), creature('Boar', '{0}', 1, 1)]] });
  t.cast(0, 'Hail', (p, table) => (p.body.k === 'x' ? { k: 'x', x: 2 } : aimAt(['Ox', 'Elk'])(p, table)));
  expect(t.sc.state.zones.graveyard[1]?.length).toBeGreaterThan(0);
  expect(countNamed(t, 'Boar')).toBe(1);
});

it('a size of X plus 1', () => {
  const grow = readCard('Grow', 'Instant', '{X}', 'Until end of turn, target creature becomes a green and blue Fractal with base power and toughness each equal to X plus 1.');
  const t = playedWhole({ hands: [[grow], []], battlefield: [[ox], []] });
  t.cast(0, 'Grow', (p, table) => (p.body.k === 'x' ? { k: 'x', x: 4 } : aimAt(['Ox'])(p, table)));
  const d = chars(t.sc.state, t.sc.lib, t.sc.id('Ox'));
  expect([d.power, d.toughness, [...d.colors].sort(), d.subtypes]).toEqual([5, 5, ['G', 'U'], ['Fractal']]);
});

it('lands with an activated ability stay tapped', () => {
  const web = readCard('Web', 'Artifact', '{0}', "Each land with an activated ability that isn't a mana ability doesn't untap during its controller's untap step.");
  const den = readCard('Den', 'Land', '', '{T}: Add {C}.\n{1}, {T}: You gain 1 life.');
  const t = playedWhole({ battlefield: [[placed(den, { tapped: true }), placed(basic('Forest'), { tapped: true }), web], []], libraries: [Array.from({ length: 9 }, () => basic('Island')), Array.from({ length: 9 }, () => basic('Island'))] });
  advance(t, (s) => s.turn.number >= 5 && s.turn.step !== 'untap');
  expect([t.sc.find('Den').status.tapped, t.sc.find('Forest').status.tapped]).toEqual([true, false]);
});

it('the kinds of card it has exiled', () => {
  const keeper = readCard('Keeper', 'Creature — Raccoon', '{0}', 'As long as there are four or more card types among cards exiled with this creature, it gets +4/+4 and has trample.\n{0}: Exile target card from a graveyard.', '3/3');
  const t = playedWhole({ graveyards: [[readCard('Relic', 'Artifact Creature — Golem', '{0}', '', '1/1'), basic('Forest')], [readCard('Song', 'Sorcery', '{0}', 'Draw a card.')]], battlefield: [[keeper], []] });
  for (const name of ['Relic', 'Forest']) t.activate(0, 'Keeper', 1, aimAt([name]));
  expect(power(t, 'Keeper')).toBe(3);
  t.activate(0, 'Keeper', 1, aimAt(['Song']));
  expect(power(t, 'Keeper')).toBe(7);
});

it('the card it reveals costs life', () => {
  const raider = readCard('Raider', 'Creature — Pirate', '{0}', "At the beginning of your end step, reveal the top card of your library and put that card into your hand. You lose life equal to the card's mana value.", '3/2');
  const t = playedWhole({ battlefield: [[raider], []], libraries: [[creature('Giant', '{4}', 4, 4)], []] });
  endStep(t);
  expect([t.life(0), t.names(t.hand(0))]).toEqual([36, ['Giant']]);
});

it('the mount and its rider each go with the other', () => {
  const mount = readCard('Mount', 'Creature — Horse', '{0}', '{T}: Target creature you control with toughness 2 or less gets +1/+1 and gains flying until end of turn. When this creature leaves the battlefield this turn, sacrifice that creature. When the creature leaves the battlefield this turn, sacrifice this creature.', '1/1');
  const left = (name: string): string[] => {
    const t = playedWhole({ hands: [[readCard('Doom', 'Instant', '{0}', 'Destroy target creature.')], []], battlefield: [[mount, ox, creature('Elk', '{0}', 3, 3)], []] });
    t.activate(0, 'Mount', 0, aimAt(['Ox']));
    t.cast(0, 'Doom', aimAt([name]));
    return t.names(t.sc.state.zones.battlefield);
  };
  expect([left('Mount'), left('Ox'), left('Elk')]).toEqual([['Elk'], ['Elk'], ['Mount', 'Ox']]);
});

it('the dagger kills what the creature hits, and goes with the creature', () => {
  const dagger = readCard('Dirk', 'Artifact', '{0}', '{4}, {T}: Whenever target creature deals combat damage to a non-Wall creature this turn, destroy that non-Wall creature. When the targeted creature leaves the battlefield this turn, sacrifice this artifact. Activate only before blockers are declared.');
  const play = (wall: string): string[] => {
    const t = playedWhole({ battlefield: [[dagger, creature('Elk', '{0}', 3, 3)], [readCard('Giant', 'Creature — ' + wall, '{0}', '', '0/9')]] });
    t.activate(0, 'Dirk', 0, aimAt(['Elk']));
    fight(t, [['Elk', 1]], [['Giant', 'Elk']]);
    return t.names(t.sc.state.zones.battlefield);
  };
  expect([play('Giant'), play('Wall')]).toEqual([['Dirk', 'Elk'], ['Dirk', 'Elk', 'Giant']]);
});
