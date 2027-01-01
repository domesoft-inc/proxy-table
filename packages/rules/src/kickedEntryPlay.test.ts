// "If ~ was kicked, it enters with ..." (CR 702.33e), two kicker costs (CR 702.33b, 702.33f), umbra
// armor (CR 702.89), For Mirrodin! (CR 702.163) and Doctor's companion (CR 702.124m), from card text to the table.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { AbilityIR } from './ir.js';
import { aimAt, both, countersOf, countNamed, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const creature = (name: string, text: string, pt = '2/2', cost = '{1}{G}'): CardSpec => readCard(name, 'Creature — Beast', cost, text, pt);
const keywords = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const kick = (...modes: number[]): Chooser => (p) => (p.title === 'choosing which kicker costs to pay' ? { k: 'modes', modes } : undefined);

describe('"If ~ was kicked, it enters with ..." (CR 702.33e, 614.1c)', () => {
  const colony = creature('Test Colony', 'Kicker {2}{G}\nIf this creature was kicked, it enters with two +1/+1 counters on it and with haste.');
  it('has the counters and the ability only when it was kicked', () => {
    const t = playTable({ hands: [[colony], []] });
    t.cast(0, 'Test Colony', say(true));
    expect(countersOf(t, 'Test Colony')).toBe(2);
    expect(keywords(t, 'Test Colony')).toContain('haste');
    const plain = playTable({ hands: [[colony], []] });
    plain.cast(0, 'Test Colony', say(false));
    expect(countersOf(plain, 'Test Colony')).toBe(0);
    expect(keywords(plain, 'Test Colony')).not.toContain('haste');
  });
  it('counts what the words count', () => {
    const t = playTable({ hands: [[creature('Test Construct', 'Kicker {3}\nIf this creature was kicked, it enters with a +1/+1 counter on it for each creature your opponents control.')], []], battlefield: [[], [creature('Test Bear', ''), creature('Test Cub', '')]] });
    t.cast(0, 'Test Construct', say(true));
    expect(countersOf(t, 'Test Construct')).toBe(2);
  });
  it('other words after "it" are left by hand', () => {
    const c = written('Test Odd', 'Creature — Beast', '{G}', 'Kicker {2}\nIf this creature was kicked, it enters with two +1/+1 counters on it and with a smile.', { pt: '1/1' });
    expect(readings(c)).toStrictEqual(['understood', 'none']);
  });
});

describe('"Kicker [A] and/or [B]" (CR 702.33b, 702.33f)', () => {
  const volver = creature('Test Volver', 'Kicker {1}{G} and/or {W}\nIf this creature was kicked with its {1}{G} kicker, it enters with two +1/+1 counters on it and with trample.\nIf this creature was kicked with its {W} kicker, it enters with a +1/+1 counter on it and with flying.');
  const mage = creature('Test Battlemage', 'Kicker {R} and/or {W}\nWhen this creature enters, if it was kicked with its {R} kicker, it deals 2 damage to any target.\nWhen this creature enters, if it was kicked with its {W} kicker, you gain 3 life.');
  it('is two kicker costs, each paid or not', () => {
    expect(volver.extra.filter((a: AbilityIR) => a.kind === 'keyword' && a.kw === 'kicker')).toHaveLength(2);
    const seen = ([[], [0], [1], [0, 1]] as number[][]).map((modes) => {
      const t = playTable({ hands: [[volver], []] });
      t.cast(0, 'Test Volver', kick(...modes));
      return [countersOf(t, 'Test Volver'), keywords(t, 'Test Volver').includes('trample'), keywords(t, 'Test Volver').includes('flying')];
    });
    expect(seen).toStrictEqual([[0, false, false], [2, true, false], [1, false, true], [3, true, true]]);
  });
  it('an ability asks for its own kicker', () => {
    const t = playTable({ hands: [[mage], []] });
    const [a, b] = [t.life(0), t.life(1)];
    t.cast(0, 'Test Battlemage', both(kick(1), aimAt([1])));
    expect([t.life(0) - a, t.life(1) - b]).toStrictEqual([3, 0]);
    const u = playTable({ hands: [[mage], []] });
    u.cast(0, 'Test Battlemage', both(kick(0, 1), aimAt([1])));
    expect([u.life(0) - a, u.life(1) - b]).toStrictEqual([3, -2]);
  });
  it('"for each time it was kicked" counts both', () => {
    const t = playTable({ hands: [[creature('Test Singer', 'Kicker {1}{R} and/or {1}{G}\nThis creature enters with two +1/+1 counters on it for each time it was kicked.')], []] });
    t.cast(0, 'Test Singer', kick(0, 1));
    expect(countersOf(t, 'Test Singer')).toBe(4);
  });
});

describe('Umbra armor (CR 702.89a)', () => {
  const umbra = (name: string, more = ''): CardSpec => readCard(name, 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.' + more + '\nUmbra armor (If enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura.)');
  const murder = readCard('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
  const wrath = readCard('Test Wrath', 'Sorcery', '{W}', "Destroy all creatures. They can't be regenerated.");
  const blast = readCard('Test Blast', 'Instant', '{R}', 'Test Blast deals 3 damage to target creature.');
  const guarded = (spell: CardSpec, name = 'Bear Umbra'): PlayTable => {
    const t = playTable({ hands: [[umbra(name), spell], []], battlefield: [[creature('Test Bear', '')], []] });
    t.cast(0, name, aimAt(['Test Bear']));
    return t;
  };
  it('the Aura is destroyed in place of the creature: by an effect, all of them at once, and by damage', () => {
    for (const spell of [murder, wrath, blast]) {
      const t = guarded(spell);
      t.cast(0, spell.card.name, aimAt(['Test Bear']));
      expect([t.sc.find('Test Bear').zone, t.sc.find('Test Bear').damage, t.sc.find('Bear Umbra').zone]).toStrictEqual(['battlefield', 0, 'graveyard']);
    }
  });
  it('one Aura saves it once, and nothing saves it from a toughness of 0', () => {
    const t = playTable({ hands: [[umbra('Test Umbra'), murder, { ...murder, card: { ...murder.card, name: 'Test Second' } }], []], battlefield: [[creature('Test Bear', '')], []] });
    t.cast(0, 'Test Umbra', aimAt(['Test Bear']));
    t.cast(0, 'Test Murder', aimAt(['Test Bear']));
    t.cast(0, 'Test Second', aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    const u = guarded(readCard('Test Shrink', 'Instant', '{B}', 'Target creature gets -5/-5 until end of turn.'));
    u.cast(0, 'Test Shrink', aimAt(['Test Bear']));
    expect([u.sc.find('Test Bear').zone, u.sc.find('Bear Umbra').zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
  it('a sacrifice is no destruction', () => {
    const t = guarded(readCard('Test Toll', 'Sorcery', '{B}', 'Sacrifice a creature.'));
    t.cast(0, 'Test Toll', pick('Test Bear'));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
  });
});

describe("For Mirrodin! (CR 702.163a) and Doctor's companion (CR 702.124m)", () => {
  it('a 2/2 Rebel comes with the Equipment attached', () => {
    const t = playTable({ hands: [[readCard('Test Halberd', 'Artifact — Equipment', '{2}', 'For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.)\nEquipped creature gets +2/+1.\nEquip {3}')], []] });
    t.cast(0, 'Test Halberd');
    expect(countNamed(t, 'Rebel')).toBe(1);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Rebel'));
    expect([d.power, d.toughness, d.colors]).toStrictEqual([4, 3, ['R']]);
  });
  it('is a rule of deck construction', () => {
    const c = readCard('Test Friend', 'Legendary Creature — Human', '{1}{U}', "Doctor's companion (You can have two commanders if the other is the Doctor.)", '1/1');
    expect(c.extra).toMatchObject([{ kind: 'deckRule', rule: 'doctorsCompanion' }]);
  });
});
