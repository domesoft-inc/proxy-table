// "This way" and "instead" (coverage package P09): what an instruction really did is what the next
// one counts (CR 608.2c), and "If ..., Y instead" does Y in place of X. Every case is an invented
// card written as text, compiled, played through engine.apply, and looked at once with everything
// happening as asked and once with less: an indestructible permanent, a spell that can't be
// countered, a hand too small, a creature that survives.
import { describe, expect, it } from 'vitest';
import { chars } from '../characteristics.js';
import { defaultAnswer, waitingOn } from '../engine.js';
import type { StepIR } from '../ir.js';
import type { Step } from '../state.js';
import { aimAt, both, fight, pick, playTable, readings, written, type Chooser, type PlayTable } from '../testing/play.js';
import { asCommander, basic, placed, type CardSpec } from '../testing/scenario.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { withoutSpans } from './testing.js';

/** A card whose every ability the compiler understood, and whose reading survives explain and compile again. */
const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const c = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(readings(c), name + ': ' + text).toStrictEqual(readings(c).map(() => 'understood'));
  const isSpell = /Instant|Sorcery/.test(type);
  for (const ir of c.extra) {
    const english = explainAbility(ir);
    expect(withoutSpans(compileText(english, { isSpell })), name + ' explained: ' + english).toStrictEqual(withoutSpans([ir]));
  }
  return c;
};
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = card('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ogre = card('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
const wall = card('Test Rampart', 'Creature — Wall', '{2}{W}', 'Indestructible', '0/2');
const relic = card('Test Relic', 'Artifact', '{1}', '');
const idol = card('Test Idol', 'Artifact', '{3}', 'Indestructible');
const shrine = card('Test Shrine', 'Enchantment', '{1}{W}', '');
const bolt = card('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const muster = card('Test Muster', 'Instant', '{W}', 'Create a 1/1 white Soldier creature token.');
const forest = basic('Forest');
const mountain = basic('Mountain');
/** A library nobody runs out of. */
function fill(): CardSpec[] { return Array.from({ length: 12 }, () => forest); }
/** The active player passes, and the next player casts with priority. */
const respond = (t: PlayTable, seat: number, name: string, choose?: Chooser): void => {
  t.d.pass(t.sc.state.turn.active);
  t.cast(seat, name, choose);
};

const count = (t: PlayTable, name: string, seat?: number): number =>
  t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name && (seat === undefined || chars(t.sc.state, t.sc.lib, id).controller === seat)).length;
const abilityOf = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
const counters = (t: PlayTable, name: string, kind = '+1/+1'): number => t.sc.find(name).counters[kind] ?? 0;
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const modes = (...chosen: number[]): Chooser => (prompt) => (prompt.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);
/** Everyone takes the default until that step of a turn of that seat begins, with nothing waiting. */
const passTo = (t: PlayTable, step: Step, active: number): void => {
  for (let i = 0; i < 600; i++) {
    const state = t.sc.state;
    if (i > 0 && state.turn.step === step && state.turn.active === active && state.zones.stack.length === 0 && !state.pending && state.turn.priority !== null) return;
    const waiting = waitingOn(state)[0];
    if (!waiting || state.stage !== 'playing') throw new Error('passTo: nobody to wait for');
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('passTo: no default');
    t.d.act(waiting.seat, fallback);
  }
  throw new Error('passTo: ' + step + ' never came');
};
const steps = (text: string, isSpell = true): StepIR[] => {
  const a = compileText(text, { isSpell })[0];
  return a && 'effect' in a && a.effect ? (withoutSpans([a])[0] as unknown as { effect: { steps: StepIR[] } }).effect.steps : [];
};
const conf = (text: string, isSpell = true): string[] => compileText(text, { isSpell }).map((a) => a.conf);

describe('sacrificed this way (CR 701.21, 608.2c)', () => {
  const edict = card('Test Edict', 'Sorcery', '{2}{B}', 'Each opponent sacrifices a creature, then you create a 1/1 black Rat creature token for each creature sacrificed this way.');

  it('counts the creatures that were sacrificed, not the opponents who were told to', () => {
    const t = playTable({ players: 3, hands: [[edict], [], []], battlefield: [[], [bear], [relic]] });
    t.cast(0, 'Test Edict');
    expect([count(t, 'Rat'), zoneOf(t, 'Test Bear')]).toStrictEqual([1, 'graveyard']);
  });

  it('nobody has a creature: nothing was sacrificed, no token', () => {
    const t = playTable({ players: 3, hands: [[edict], [], []], battlefield: [[], [relic], []] });
    t.cast(0, 'Test Edict');
    expect(count(t, 'Rat')).toBe(0);
  });

  it('a token was sacrificed too, though it is nowhere afterwards (CR 111.8)', () => {
    const t = playTable({ hands: [[edict], [muster]] });
    respond(t, 1, 'Test Muster');
    expect(count(t, 'Soldier', 1)).toBe(1);
    t.cast(0, 'Test Edict');
    expect([count(t, 'Soldier'), count(t, 'Rat')]).toStrictEqual([0, 1]);
  });

  const harvest = card('Test Harvest', 'Sorcery', '{4}{B}{B}', 'Each opponent sacrifices all creatures they control, then return to the battlefield under your control up to two creatures sacrificed this way.');

  it('"return up to two creatures sacrificed this way": chosen among the cards that got to a graveyard', () => {
    const t = playTable({ players: 3, hands: [[harvest], [muster], []], battlefield: [[cub], [bear, relic], [ogre]] });
    respond(t, 1, 'Test Muster');
    t.cast(0, 'Test Harvest', (p, tt) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      // The token stopped existing, the artifact was never sacrificed, your own creature neither.
      expect(tt.names(p.body.from).sort()).toStrictEqual(['Test Bear', 'Test Ogre']);
      return pick('Test Ogre')(p, tt);
    });
    expect([t.sc.find('Test Ogre').controller, zoneOf(t, 'Test Ogre'), zoneOf(t, 'Test Bear'), zoneOf(t, 'Test Cub'), zoneOf(t, 'Test Relic')]).toStrictEqual([0, 'battlefield', 'graveyard', 'battlefield', 'battlefield']);
  });

  it('nothing was sacrificed: nothing to return, nobody is asked', () => {
    const t = playTable({ hands: [[harvest], []], battlefield: [[], [relic]] });
    t.cast(0, 'Test Harvest');
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toStrictEqual([]);
  });
});

describe('destroyed this way (CR 701.8, 702.12b)', () => {
  const smash = card('Test Smash', 'Sorcery', '{1}{R}', 'Destroy up to one target artifact or enchantment. If an artifact is destroyed this way, create two Treasure tokens.');
  const play = (target: string | null, there: CardSpec[]): PlayTable => {
    const t = playTable({ hands: [[smash], []], battlefield: [[], there] });
    t.cast(0, 'Test Smash', aimAt(target === null ? [] : [target]));
    return t;
  };

  it('an artifact destroyed: two Treasures', () => {
    const t = play('Test Relic', [relic]);
    expect([zoneOf(t, 'Test Relic'), count(t, 'Treasure')]).toStrictEqual(['graveyard', 2]);
  });
  it('an indestructible artifact was not destroyed: none', () => {
    const t = play('Test Idol', [idol]);
    expect([zoneOf(t, 'Test Idol'), count(t, 'Treasure')]).toStrictEqual(['battlefield', 0]);
  });
  it('an enchantment destroyed is no artifact: none', () => {
    const t = play('Test Shrine', [shrine]);
    expect([zoneOf(t, 'Test Shrine'), count(t, 'Treasure')]).toStrictEqual(['graveyard', 0]);
  });
  it('no target chosen: none', () => {
    expect(count(play(null, [relic]), 'Treasure')).toBe(0);
  });

  const wrath = card('Test Purge', 'Sorcery', '{3}{W}', 'Destroy all creatures. You gain 1 life for each creature destroyed this way.');
  it('"for each creature destroyed this way" leaves out the one that survived', () => {
    const t = playTable({ hands: [[wrath], []], battlefield: [[bear], [ogre, wall]] });
    t.cast(0, 'Test Purge');
    expect([t.life(0), zoneOf(t, 'Test Rampart')]).toStrictEqual([42, 'battlefield']);
  });
});

describe('countered this way (CR 701.6, 101.2)', () => {
  const deny = card('Test Denial', 'Instant', '{1}{U}{U}', 'Counter target spell. If a creature spell was countered this way, draw a card.');
  const stubborn = card('Test Stubborn Ox', 'Creature — Ox', '{3}{G}', "This spell can't be countered.", '3/3');
  const play = (spell: CardSpec): PlayTable => {
    const t = playTable({ hands: [[spell], [deny]], libraries: [[], [forest]], draw: 0 });
    const id = t.put(0, spell.card.name, aimAt([1]));
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Denial'), face: 'front' });
    t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    return t;
  };

  it('a creature spell countered: a card', () => {
    const t = play(bear);
    expect([zoneOf(t, 'Test Bear'), t.hand(1).length]).toStrictEqual(['graveyard', 1]);
  });
  it("a spell that can't be countered was not: no card", () => {
    const t = play(stubborn);
    expect([zoneOf(t, 'Test Stubborn Ox'), t.hand(1).length]).toStrictEqual(['battlefield', 0]);
  });
  it('an instant countered is no creature spell: no card', () => {
    const t = play(bolt);
    expect([zoneOf(t, 'Test Bolt'), t.hand(1).length, t.life(1)]).toStrictEqual(['graveyard', 0, 40]);
  });
});

describe('discarded, milled, exiled, returned this way', () => {
  it('"for each card discarded this way" counts the cards, and a player with no hand discards none', () => {
    const purge = card('Test Mind Tax', 'Sorcery', '{2}{B}', 'Each player discards a card. You gain 2 life for each card discarded this way.');
    const t = playTable({ players: 3, hands: [[purge, bear], [cub], []] });
    t.cast(0, 'Test Mind Tax');
    expect(t.life(0)).toBe(44);
  });

  it('"if a land card was discarded this way" looks at the card that was discarded', () => {
    const rack = card('Test Rack', 'Sorcery', '{B}', 'Target player discards a card. If a land card was discarded this way, you draw two cards.');
    const land = playTable({ hands: [[rack], [forest]], libraries: [[bear, cub], []], draw: 0 });
    land.cast(0, 'Test Rack', aimAt([1]));
    expect(land.hand(0).length).toBe(2);
    const other = playTable({ hands: [[rack], [ogre]], libraries: [[bear, cub], []], draw: 0 });
    other.cast(0, 'Test Rack', aimAt([1]));
    expect(other.hand(0).length).toBe(0);
    const empty = playTable({ hands: [[rack], []], libraries: [[bear, cub], []], draw: 0 });
    empty.cast(0, 'Test Rack', aimAt([1]));
    expect(empty.hand(0).length).toBe(0);
  });

  it('a cost is "this way" too: what was discarded to pay, not what the effect acts on (CR 602.2b)', () => {
    const sprinter = card('Test Sprinter', 'Creature — Goblin', '{1}{R}', '{1}{R}, Discard a card: Test Sprinter gets +2/+0 until end of turn. If you discarded a nonland card this way, draw a card at the beginning of the next end step.', '2/2');
    const run = (discarded: CardSpec): number => {
      const t = playTable({ battlefield: [[sprinter], []], hands: [[discarded], []], libraries: [[bear, cub, ogre], []], draw: 0 });
      t.activate(0, 'Test Sprinter', abilityOf(t, 'Test Sprinter'));
      expect(t.hand(0).length).toBe(0);
      passTo(t, 'upkeep', 1);
      return t.hand(0).length;
    };
    expect([run(relic), run(forest)]).toStrictEqual([1, 0]);
  });

  it('"for each creature card milled this way": a library too small mills what it has', () => {
    const grind = card('Test Grind', 'Sorcery', '{1}{U}', 'Target player mills four cards. You gain 1 life for each creature card milled this way.');
    const t = playTable({ hands: [[grind], []], libraries: [[], [bear, forest, cub, relic, ogre]], draw: 0 });
    t.cast(0, 'Test Grind', aimAt([1]));
    expect(t.life(0)).toBe(40 + [bear, forest, cub, relic, ogre].slice(0, 4).filter((c) => /Creature/.test(c.card.typeLine)).length);
    const few = playTable({ hands: [[grind], []], libraries: [[], [bear]], draw: 0 });
    few.cast(0, 'Test Grind', aimAt([1]));
    expect(few.life(0)).toBe(41);
  });

  it('"for each artifact exiled this way" counts a token that was exiled', () => {
    const sweep = card('Test Sweep', 'Sorcery', '{2}{W}', 'Exile all artifacts. You gain 1 life for each artifact exiled this way.');
    const hoard = card('Test Hoard', 'Instant', '{R}', 'Create a Treasure token.');
    const t = playTable({ hands: [[sweep], [hoard]], battlefield: [[relic], [idol, bear]] });
    respond(t, 1, 'Test Hoard');
    t.cast(0, 'Test Sweep');
    expect([t.life(0), zoneOf(t, 'Test Idol'), zoneOf(t, 'Test Bear'), count(t, 'Treasure')]).toStrictEqual([43, 'exile', 'battlefield', 0]);
  });

  it('"returned to its owner\'s hand this way": a commander put into the command zone instead was not (CR 903.9b)', () => {
    const tide = card('Test Tide', 'Sorcery', '{2}{U}', "Return all creatures to their owners' hands. You gain 1 life for each creature returned to its owner's hand this way.");
    const chief = asCommander(card('Test Chief', 'Legendary Creature — Ogre', '{2}{R}', '', '3/3'));
    const t = playTable({ hands: [[tide], []], battlefield: [[bear], [chief]] });
    t.cast(0, 'Test Tide', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([zoneOf(t, 'Test Chief'), zoneOf(t, 'Test Bear'), t.life(0)]).toStrictEqual(['command', 'hand', 41]);
  });
});

describe('counters removed and life gained this way', () => {
  it('"for each counter removed this way" counts what was there', () => {
    const font = card('Test Font', 'Artifact', '{2}', '{1}{W}, {T}: Remove all counters from Test Font. You gain 2 life for each counter removed this way.');
    const t = playTable({ battlefield: [[placed(font, { counters: { charge: 2, '+1/+1': 1 } })], []] });
    t.activate(0, 'Test Font', abilityOf(t, 'Test Font'));
    expect([t.life(0), counters(t, 'Test Font', 'charge')]).toStrictEqual([46, 0]);
    const dry = playTable({ battlefield: [[font], []] });
    dry.activate(0, 'Test Font', abilityOf(dry, 'Test Font'));
    expect(dry.life(0)).toBe(40);
  });

  it('fewer counters than asked: only those removed count', () => {
    const shave = card('Test Shave', 'Sorcery', '{1}{B}', 'Remove two +1/+1 counters from target creature. Draw a card for each counter removed this way.');
    const t = playTable({ hands: [[shave], []], battlefield: [[], [placed(bear, { counters: { '+1/+1': 1 } })]], libraries: [[cub, ogre, relic], []], draw: 0 });
    t.cast(0, 'Test Shave', aimAt(['Test Bear']));
    expect([t.hand(0).length, counters(t, 'Test Bear')]).toStrictEqual([1, 0]);
  });

  const gift = card('Test Gift', 'Sorcery', '{1}{W}', 'Any number of other target players each gain 4 life. You gain life equal to the life gained this way.');
  it('"life equal to the life gained this way": by as many players as were chosen (CR 115.1)', () => {
    const two = playTable({ players: 3, hands: [[gift], [], []] });
    two.cast(0, 'Test Gift', aimAt([1, 2]));
    expect([two.life(0), two.life(1), two.life(2)]).toStrictEqual([48, 44, 44]);
    const one = playTable({ players: 3, hands: [[gift], [], []] });
    one.cast(0, 'Test Gift', aimAt([2]));
    expect([one.life(0), one.life(1), one.life(2)]).toStrictEqual([44, 40, 44]);
    const none = playTable({ players: 3, hands: [[gift], [], []] });
    none.cast(0, 'Test Gift', aimAt([]));
    expect([none.life(0), none.life(1)]).toStrictEqual([40, 40]);
  });

  it('"life equal to the life lost this way"', () => {
    const drain = card('Test Drain', 'Sorcery', '{2}{B}', 'Each opponent loses 2 life. You gain life equal to the life lost this way.');
    const t = playTable({ players: 3, hands: [[drain], [], []] });
    t.cast(0, 'Test Drain');
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([44, 38, 38]);
  });
});

describe('tapped and untapped this way', () => {
  const coach = card('Test Coach', 'Creature — Wizard', '{1}{U}', '{T}: Tap or untap another target creature. If that creature is untapped this way, put a +1/+1 counter on it.', '1/1');
  const run = (there: Parameters<typeof placed>[1], mode: number): PlayTable => {
    const t = playTable({ battlefield: [[placed(coach, { sick: false }), placed(bear, there)], []] });
    t.activate(0, 'Test Coach', abilityOf(t, 'Test Coach'), both(aimAt(['Test Bear']), modes(mode)));
    return t;
  };
  it('untapped: a counter', () => {
    const t = run({ tapped: true }, 1);
    expect([t.sc.find('Test Bear').status.tapped, counters(t, 'Test Bear')]).toStrictEqual([false, 1]);
  });
  it('tapped instead: none', () => {
    const t = run({}, 0);
    expect([t.sc.find('Test Bear').status.tapped, counters(t, 'Test Bear')]).toStrictEqual([true, 0]);
  });
  it('told to untap what was untapped already: nothing was untapped this way', () => {
    const t = run({}, 1);
    expect([t.sc.find('Test Bear').status.tapped, counters(t, 'Test Bear')]).toStrictEqual([false, 0]);
  });
});

describe('damage dealt this way (CR 120)', () => {
  const cannon = card('Test Cannon', 'Creature — Construct', '{4}', '{T}: Test Cannon deals damage equal to its power to each opponent. If an opponent is dealt 4 or more damage this way, draw two cards.', '4/4');
  it('"if an opponent was dealt 4 or more damage this way": the damage really dealt', () => {
    const t = playTable({ battlefield: [[placed(cannon, { sick: false })], []], libraries: [[bear, cub], []], draw: 0 });
    t.activate(0, 'Test Cannon', abilityOf(t, 'Test Cannon'));
    expect([t.life(1), t.hand(0).length]).toStrictEqual([36, 2]);
    const weak = playTable({ battlefield: [[placed(cannon, { sick: false, counters: { '-1/-1': 1 } })], []], libraries: [[bear, cub], []], draw: 0 });
    weak.activate(0, 'Test Cannon', abilityOf(weak, 'Test Cannon'));
    expect([weak.life(1), weak.hand(0).length]).toStrictEqual([37, 0]);
  });

  const maul = card('Test Mauler', 'Creature — Giant', '{3}{R}', '{T}: Test Mauler deals damage equal to its power to target creature or planeswalker. If excess damage is dealt this way, create that many Treasure tokens.', '5/5');
  it('excess damage: what was dealt beyond lethal damage (CR 120.10), none when the creature survives', () => {
    const t = playTable({ battlefield: [[placed(maul, { sick: false })], [bear]] });
    t.activate(0, 'Test Mauler', abilityOf(t, 'Test Mauler'), aimAt(['Test Bear']));
    expect([count(t, 'Treasure'), zoneOf(t, 'Test Bear')]).toStrictEqual([3, 'graveyard']);
    const hurt = playTable({ battlefield: [[placed(maul, { sick: false })], [placed(ogre, { damage: 3 })]] });
    hurt.activate(0, 'Test Mauler', abilityOf(hurt, 'Test Mauler'), aimAt(['Test Ogre']));
    expect(count(hurt, 'Treasure')).toBe(4);
    const big = card('Test Colossus', 'Creature — Giant', '{6}', '', '7/7');
    const none = playTable({ battlefield: [[placed(maul, { sick: false })], [big]] });
    none.activate(0, 'Test Mauler', abilityOf(none, 'Test Mauler'), aimAt(['Test Colossus']));
    expect([count(none, 'Treasure'), zoneOf(none, 'Test Colossus')]).toStrictEqual([0, 'battlefield']);
  });
});

describe('dies or is destroyed by the damage dealt this way (CR 704.5g, 603.7)', () => {
  // Damage destroys nothing while the effect resolves: the engine looks when state-based actions
  // are next checked, and only at what was dealt damage.
  const sting = card('Test Sting', 'Instant', '{1}{R}', 'Test Sting deals 2 damage to target creature or planeswalker. If that permanent is destroyed this way, you gain 2 life and draw a card.');
  it('"if that permanent is destroyed this way": lethal damage, yes', () => {
    const t = playTable({ hands: [[sting], []], battlefield: [[], [bear]], libraries: [[cub], []], draw: 0 });
    t.cast(0, 'Test Sting', aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), t.life(0), t.hand(0).length]).toStrictEqual(['graveyard', 42, 1]);
  });
  it('it survives: no, and not when something else kills it later in the turn', () => {
    const t = playTable({ hands: [[sting, bolt], []], battlefield: [[], [ogre]], libraries: [[cub], []], draw: 0 });
    t.cast(0, 'Test Sting', aimAt(['Test Ogre']));
    expect([zoneOf(t, 'Test Ogre'), t.life(0), t.sc.state.delayed.length]).toStrictEqual(['battlefield', 40, 0]);
    t.cast(0, 'Test Bolt', aimAt(['Test Ogre']));
    expect([zoneOf(t, 'Test Ogre'), t.life(0), t.hand(0).length]).toStrictEqual(['graveyard', 40, 0]);
  });
  it('indestructible: dealt lethal damage, not destroyed', () => {
    const t = playTable({ hands: [[sting], []], battlefield: [[], [wall]], libraries: [[cub], []], draw: 0 });
    t.cast(0, 'Test Sting', aimAt(['Test Rampart']));
    expect([zoneOf(t, 'Test Rampart'), t.life(0)]).toStrictEqual(['battlefield', 40]);
  });

  const raider = card('Test Raider', 'Creature — Orc', '{2}{R}', 'Whenever Test Raider attacks, it deals 2 damage to any target. If a creature dealt damage this way dies this turn, create a Treasure token.', '3/3');
  it('"if a creature dealt damage this way dies this turn": watched until the turn ends', () => {
    const t = playTable({ battlefield: [[placed(raider, { sick: false })], [bear]], turn: { step: 'main1' } });
    fight(t, [['Test Raider', 1]], [], aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), count(t, 'Treasure')]).toStrictEqual(['graveyard', 1]);
  });
  it('it dies later the same turn: still yes; a player dealt the damage: nothing to watch', () => {
    const t = playTable({ battlefield: [[placed(raider, { sick: false }), mountain], [ogre]], hands: [[bolt], []], turn: { step: 'main1' } });
    fight(t, [['Test Raider', 1]], [], aimAt(['Test Ogre']));
    expect([zoneOf(t, 'Test Ogre'), count(t, 'Treasure')]).toStrictEqual(['battlefield', 0]);
    t.cast(0, 'Test Bolt', aimAt(['Test Ogre']));
    expect([zoneOf(t, 'Test Ogre'), count(t, 'Treasure')]).toStrictEqual(['graveyard', 1]);
    const face = playTable({ battlefield: [[placed(raider, { sick: false })], [ogre]], turn: { step: 'main1' } });
    fight(face, [['Test Raider', 1]], [], aimAt([1]));
    expect([face.life(1), face.sc.state.delayed.length]).toStrictEqual([35, 0]);
  });
  it('it dies on a later turn: no', () => {
    const t = playTable({ battlefield: [[placed(raider, { sick: false })], [ogre, mountain, mountain]], hands: [[], [bolt, again(bolt, 'Test Second Bolt')]], libraries: [fill(), fill()], turn: { step: 'main1' } });
    fight(t, [['Test Raider', 1]], [], aimAt(['Test Ogre']));
    expect(t.sc.state.delayed.length).toBe(1);
    passTo(t, 'main1', 1);
    expect(t.sc.state.delayed.length).toBe(0);
    t.cast(1, 'Test Bolt', aimAt(['Test Ogre']));
    t.cast(1, 'Test Second Bolt', aimAt(['Test Ogre']));
    expect([zoneOf(t, 'Test Ogre'), count(t, 'Treasure')]).toStrictEqual(['graveyard', 0]);
  });
});

describe('"If ..., Y instead" (CR 608.2c)', () => {
  it('one instruction replaced by another: "it" is the target of the first', () => {
    const recall = card('Test Recall', 'Instant', '{1}{U}', "Return target nonland permanent to its owner's hand. If it's a token, put it on top of its owner's library instead.");
    const t = playTable({ hands: [[recall], []], battlefield: [[], [bear]] });
    t.cast(0, 'Test Recall', aimAt(['Test Bear']));
    expect(zoneOf(t, 'Test Bear')).toBe('hand');
    const doom = card('Test Doom', 'Instant', '{1}{B}', "Destroy target creature. If it's a Bear, exile it instead.");
    const a = playTable({ hands: [[doom], []], battlefield: [[], [bear, ogre]] });
    a.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(zoneOf(a, 'Test Bear')).toBe('exile');
    const b = playTable({ hands: [[doom], []], battlefield: [[], [bear, ogre]] });
    b.cast(0, 'Test Doom', aimAt(['Test Ogre']));
    expect(zoneOf(b, 'Test Ogre')).toBe('graveyard');
  });

  it('"it deals 4 damage instead": the same damage to the same target, never both', () => {
    const spark = card('Test Spark', 'Instant', '{R}', 'Test Spark deals 2 damage to any target. If you control a Mountain, it deals 4 damage instead.');
    const plain = playTable({ hands: [[spark], []] });
    plain.cast(0, 'Test Spark', aimAt([1]));
    expect(plain.life(1)).toBe(38);
    const hill = playTable({ hands: [[spark], []], battlefield: [[basic('Mountain')], []] });
    hill.cast(0, 'Test Spark', aimAt([1]));
    expect(hill.life(1)).toBe(36);
  });

  it('"create two instead": the same token, twice', () => {
    const camp = card('Mustering Ground', 'Enchantment', '{2}{W}', 'At the beginning of your upkeep, create a 1/1 white Soldier creature token named Test Recruit with flying. If you control three or more creatures named Test Recruit, create two instead.');
    const t = playTable({ battlefield: [[camp], []], libraries: [fill(), fill()], turn: { active: 1, step: 'end' } });
    passTo(t, 'main1', 0);
    expect(count(t, 'Test Recruit')).toBe(1);
    for (let turn = 0; turn < 2; turn++) { passTo(t, 'main1', 1); passTo(t, 'main1', 0); }
    expect(count(t, 'Test Recruit')).toBe(3);
    passTo(t, 'main1', 1);
    passTo(t, 'main1', 0);
    expect(count(t, 'Test Recruit')).toBe(5);
  });

  it('"it gains double strike instead" takes the place of the keyword only, for as long', () => {
    const brawler = card('Test Brawler', 'Creature — Human', '{1}{R}', '{1}{R}: Test Brawler gets +3/+0 and gains first strike until end of turn. If you have 10 or less life, it gains double strike instead.', '2/2');
    const kw = (t: PlayTable): string[] => chars(t.sc.state, t.sc.lib, t.sc.id('Test Brawler')).abilities.flatMap((a) => (a.ir.kind === 'keyword' ? [a.ir.kw] : []));
    const well = playTable({ battlefield: [[brawler], []] });
    well.activate(0, 'Test Brawler', abilityOf(well, 'Test Brawler'));
    expect([kw(well), chars(well.sc.state, well.sc.lib, well.sc.id('Test Brawler')).power]).toStrictEqual([['firstStrike'], 5]);
    const low = playTable({ battlefield: [[brawler], []], life: [9, 40] });
    low.activate(0, 'Test Brawler', abilityOf(low, 'Test Brawler'));
    expect([kw(low), chars(low.sc.state, low.sc.lib, low.sc.id('Test Brawler')).power]).toStrictEqual([['doubleStrike'], 5]);
  });

  it('a sentence of two instructions said again in full is replaced in full', () => {
    const scholar = card('Test Scholar', 'Creature — Cleric', '{1}{B}', 'Whenever you gain life, draw a card and then discard a card. If you gained 4 or more life, draw a card and target player loses 2 life instead.', '1/3');
    const salve = card('Test Salve', 'Instant', '{W}', 'You gain 2 life.');
    const feast = card('Test Feast', 'Instant', '{1}{W}', 'You gain 5 life.');
    const small = playTable({ battlefield: [[scholar], []], hands: [[salve, relic], []], libraries: [[bear], []], draw: 0 });
    small.cast(0, 'Test Salve', aimAt([1]));
    // Drew one and discarded one: one card in hand, the opponent untouched.
    expect([small.hand(0).length, small.life(1), small.sc.state.zones.graveyard[0]?.length]).toStrictEqual([1, 40, 2]);
    const large = playTable({ battlefield: [[scholar], []], hands: [[feast, relic], []], libraries: [[bear], []], draw: 0 });
    large.cast(0, 'Test Feast', aimAt([1]));
    // Drew one and discarded nothing.
    expect([large.hand(0).length, large.life(1), large.sc.state.zones.graveyard[0]?.length]).toStrictEqual([2, 38, 1]);
  });

  it('what Y replaces is not plain: the sentence stays by hand, and Y is never done on top of X', () => {
    // Is the discard replaced too? The card does not say.
    const text = 'Draw a card, then discard a card. If you control a Forest, draw two cards instead.';
    expect(conf(text)).toStrictEqual(['none']);
    expect(steps(text)).toStrictEqual([{ op: 'manual', text }]);
    // "Its controller" before the creature is destroyed: not worked out.
    expect(conf('Destroy target creature. If its controller has 10 or less life, exile it instead.')).not.toStrictEqual(['understood']);
  });
});

describe('"this way" with nothing plain to speak of stays by hand', () => {
  it('two instructions could be meant', () => {
    const text = 'Destroy target artifact. Destroy target enchantment. If a permanent was destroyed this way, draw a card.';
    expect(conf(text)).toStrictEqual(['none']);
    expect(steps(text)).toStrictEqual([{ op: 'manual', text }]);
  });
  it('each "this way" after its own instruction is read', () => {
    expect(conf('Destroy target artifact. If it was destroyed this way, draw a card. Destroy target enchantment. If it was destroyed this way, you gain 2 life.')).toStrictEqual(['understood']);
  });
  it('no instruction did such a thing', () => {
    expect(conf('Draw a card. If a creature was destroyed this way, draw a card.')).toStrictEqual(['none']);
    expect(conf('Target creature gets +1/+1 until end of turn. Draw a card for each card discarded this way.')).toStrictEqual(['none']);
  });
  it('"that creature" after an instruction about several', () => {
    expect(conf('Destroy all creatures. If that creature is destroyed this way, draw a card.')).toStrictEqual(['none']);
  });
  it('damage to several: which of them died by it is not followed', () => {
    expect(conf('Test Storm deals 2 damage to each creature. If a creature dies this way, draw a card.')).toStrictEqual(['none']);
  });
  it('"if you gained 4 or more life" outside an ability about gaining life', () => {
    expect(conf('Draw a card. If you gained 4 or more life, draw a card.')).toStrictEqual(['none']);
  });
});
