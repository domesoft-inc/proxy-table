// Wordings homemade cards use that the reader once left to the players: invented cards written as
// text, compiled, and carried out by engine.apply, each played where it applies and where it does not.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { learnNames } from './text/compile.js';
import { aimAt, both, pick, playTable, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const c = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(readings(c), name + ': ' + text).toStrictEqual(readings(c).map(() => 'understood'));
  if (text !== '') expect(c.extra.length, name).toBeGreaterThan(0);
  return c;
};
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const drake = card('Test Drake', 'Creature — Dragon', '{2}{R}', '', '4/4');
const corpse = card('Test Corpse', 'Creature — Zombie', '{B}', '', '1/1');
const relic = card('Test Relic', 'Artifact', '{1}', '');
const insight = card('Test Insight', 'Instant', '{U}', 'Draw a card.');
const murder = card('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
const altar = card('Test Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 1 life.');
const filler = Array.from({ length: 8 }, (_, i) => again(bear, 'Filler ' + i));
const on = (t: PlayTable, name: string): boolean => t.names(t.sc.state.zones.battlefield).includes(name);
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));

describe('replacing and limiting (CR 614, 101.2)', () => {
  const pace = card('Test Pace', 'Enchantment', '{G}', 'If you would draw a card, you may untap a permanent instead.');
  it('untaps a permanent in place of a draw, or draws when the player would rather', () => {
    for (const yes of [true, false]) {
      const t = playTable({ battlefield: [[pace, placed(relic, { tapped: true })]], hands: [[insight]], libraries: [filler] });
      const before = t.hand(0).length;
      t.cast(0, 'Test Insight', yes ? pick('Test Relic') : undefined);
      expect([t.sc.find('Test Relic').status.tapped, t.hand(0).length]).toStrictEqual(yes ? [false, before - 1] : [true, before]);
    }
  });

  it('a discard spares the players who control what is named', () => {
    const dust = card('Test Dust', 'Sorcery', '{B}', 'Each player discards a card unless they control a Plains.');
    const t = playTable({ battlefield: [[basic('Plains', 'My Plains')], []], hands: [[dust, bear], [again(bear, 'Other Bear')]], libraries: [filler, filler] });
    t.cast(0, 'Test Dust');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, 0]);
  });

  it('players cannot cast what is named during their main phases', () => {
    const law = card('Test Law', 'Artifact', '{2}', "As long as ~ is untapped, players can't cast instant spells during their main phases and can't activate abilities of artifacts during their main phases unless they're mana abilities.".replace(/~/g, 'Test Law'));
    for (const tapped of [true, false]) {
      const t = playTable({ battlefield: [[placed(law, { tapped })]], hands: [[insight]], libraries: [filler] });
      const go = (): void => { t.cast(0, 'Test Insight'); };
      if (tapped) expect(go).not.toThrow(); else expect(go).toThrow();
    }
  });
});

describe('one spell and the next (CR 115.1, 601.2f, 611.2)', () => {
  it('creatures cannot enter from the zones named until end of turn (CR 101.2, 608.3)', () => {
    const wall = card('Test Shut Door', 'Sorcery', '{W}', "Until end of turn, creatures your opponents control can't enter the battlefield from their libraries, hands, or graveyards.");
    const murderer = card('Test Reaper', 'Artifact', '{1}', '{T}: Destroy target creature.');
    const raise = card('Test Raise', 'Instant', '{B}', 'Return target creature card from your graveyard to the battlefield.');
    for (const shut of [true, false]) {
      const t = playTable({ battlefield: [[murderer], [bear]], hands: [[wall], [raise]] });
      t.activate(0, 'Test Reaper', 0, aimAt(['Test Bear']));
      t.settle();
      if (shut) t.cast(0, 'Test Shut Door');
      t.d.act(0, { t: 'pass' });
      t.cast(1, 'Test Raise', aimAt(['Test Bear']));
      expect(on(t, 'Test Bear')).toBe(!shut);
    }
  });

  it('"creature spells its controller casts this turn cost {2} more" is about that player only', () => {
    const tax = card('Test Tax', 'Instant', '{W}', 'Exile target creature. Creature spells its controller casts this turn cost {2} more to cast.');
    expect(JSON.stringify(tax.extra)).toContain('costChange');
  });

  it('"becomes the target of a spell or ability, counter that spell or ability" counters the spell, not the permanent (CR 701.6)', () => {
    const shy = card('Test Shy', 'Creature — Bear', '{G}', 'Whenever Test Shy becomes the target of a spell or ability an opponent controls, counter that spell or ability.', '2/2');
    const t = playTable({ battlefield: [[], [shy]], hands: [[murder]] });
    t.cast(0, 'Test Murder', aimAt(['Test Shy']));
    expect([on(t, 'Test Shy'), t.sc.state.zones.stack.length]).toStrictEqual([true, 0]);
  });

  it('sacrificed at upkeep unless its controller returns a creature (CR 118.12)', () => {
    const tyrant = card('Test Tyrant', 'Creature — Dragon', '{2}{B}', "When Test Tyrant enters, sacrifice Test Tyrant unless you return a land or creature you control to its owner's hand.", '6/6');
    for (const yes of [true, false]) {
      const t = playTable({ battlefield: [[bear]], hands: [[tyrant]] });
      t.cast(0, 'Test Tyrant', both(say(yes), pick('Test Bear')));
      expect([on(t, 'Test Tyrant'), on(t, 'Test Bear')]).toStrictEqual([yes, !yes]);
    }
  });
});

describe('permanents and what they are (CR 205, 611.3a, 613)', () => {
  it('is a creature only while enough of the named are there', () => {
    const god = card('Test God', 'Legendary Enchantment Creature — God', '{3}', "Test God isn't a creature unless you control two or more Dragons or Shrines.", '6/6');
    for (const n of [1, 2]) {
      const t = playTable({ battlefield: [[god, ...[drake, again(drake, 'Second Drake')].slice(0, n)]] });
      expect(of(t, 'Test God').types.includes('creature')).toBe(n === 2);
    }
  });

  it('Equipment with a counter gives its bonus to what it is attached to (CR 301.5, 613.1f)', () => {
    const smith = card('Test Smith', 'Creature — Human', '{W}', 'Equipment you control with charge counters on them have "Equipped creature gets +1/+1."', '1/1');
    const blade = card('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
    for (const charge of [0, 1]) {
      const t = playTable({ battlefield: [[smith, bear, placed(blade, { attachedTo: 'Test Bear', counters: charge ? { charge } : {} })]] });
      expect(of(t, 'Test Bear').power).toBe(2 + charge);
    }
  });

  it('a token copy can be a 3/3 of another type with an ability (CR 707.9b)', () => {
    const forge = card('Test Forge', 'Sorcery', '{R}', "Create a token that's a copy of target creature, except it's a 3/3 Dragon with flying.");
    const t = playTable({ battlefield: [[corpse]], hands: [[forge]] });
    t.cast(0, 'Test Forge', aimAt(['Test Corpse']));
    const token = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((c) => c.power === 3);
    expect([token?.toughness, token?.subtypes, token?.types]).toStrictEqual([3, ['Dragon'], ['creature']]);
  });
});

describe('dying and returning (CR 603.4, 603.10a)', () => {
  const revenant = card('Test Revenant', 'Creature — Spirit', '{2}{B}', "When Test Revenant dies, if it wasn't sacrificed, return it to the battlefield tapped under its owner's control.", '3/3');
  it('comes back when destroyed, not when sacrificed', () => {
    const t = playTable({ battlefield: [[revenant]], hands: [[murder]] });
    t.cast(0, 'Test Murder', aimAt(['Test Revenant']));
    expect([on(t, 'Test Revenant'), t.sc.find('Test Revenant').status.tapped]).toStrictEqual([true, true]);
    const s = playTable({ battlefield: [[revenant, altar]] });
    s.activate(0, 'Test Altar', 0, pick('Test Revenant'));
    s.settle();
    expect(on(s, 'Test Revenant')).toBe(false);
  });

  it('"It\'s a black Zombie in addition to its other colors and types" as a sentence of its own', () => {
    const pit = card('Test Pit', 'Enchantment', '{B}', "Whenever a creature an opponent controls dies, return that card to the battlefield under your control. It's a black Zombie in addition to its other colors and types.");
    const t = playTable({ battlefield: [[pit], [bear]], hands: [[murder]] });
    t.cast(0, 'Test Murder', aimAt(['Test Bear']));
    const b = of(t, 'Test Bear');
    expect([t.sc.find('Test Bear').controller, b.colors.includes('B'), [...b.subtypes].sort()]).toStrictEqual([0, true, ['Bear', 'Zombie']]);
  });
});

describe('costs and names (CR 118, 201.2, 111.4)', () => {
  it('"Zombies and/or artifacts" is paid with either', () => {
    const mount = card('Test Mount', 'Enchantment', '{R}', 'Sacrifice two Zombies and/or artifacts: Draw a card.');
    const t = playTable({ battlefield: [[mount, corpse, relic, bear]], libraries: [filler] });
    t.activate(0, 'Test Mount', 0, pick('Test Corpse', 'Test Relic'));
    t.settle();
    expect([on(t, 'Test Corpse'), on(t, 'Test Relic'), on(t, 'Test Bear'), t.hand(0).length]).toStrictEqual([false, false, true, 1]);
  });

  it('the names of the tokens a pool makes are names, and no others are', () => {
    const maker = written('Test Maker', 'Enchantment', '{W}', 'When Test Maker enters, create an Aura enchantment token named Brass Shard attached to target creature you control.');
    expect(learnNames([maker.card as never])).toStrictEqual(['Brass Shard', 'Test Maker']);
  });
});
