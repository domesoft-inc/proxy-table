// What a trigger does with what it was about: a spell copied after a price (CR 707.10c), a card that casts
// itself from the graveyard as the ability resolves (CR 113.6, 608.2g), "that many" of damage to a player
// or a battle, "it" of a creature turned face up, and who deals the damage in a block (CR 509.3).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const witness = (text: string): ReturnType<typeof readCard> => readCard('Test Witness', 'Enchantment', '{1}', text);
const bear = (name: string, pt = '2/2', text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, pt);

describe('that spell, copied for a price', () => {
  it('the spell is copied, not what was tapped for it', () => {
    const text = 'Whenever you cast an instant or sorcery spell, you may tap two untapped creatures you control. If you do, copy that spell. You may choose new targets for the copy.';
    for (const [yes, lost] of [[true, 6], [false, 3]] as const) {
      const t = playTable({ hands: [[readCard('Test Bolt', 'Instant', '{R}', 'Target opponent loses 3 life.')], []], battlefield: [[witness(text), bear('Test Bear'), bear('Test Cub')], []] });
      t.cast(0, 'Test Bolt', both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined), say(yes)));
      expect([40 - t.life(1), t.sc.find('Test Bear').status.tapped]).toStrictEqual([lost, yes]);
    }
  });
  it.each(['discard a card. If you do, copy that spell.', 'sacrifice a creature. If you do, copy it.'])('you may %s', (price) => {
    const t = playTable({ hands: [[readCard('Test Bolt', 'Instant', '{R}', 'Target opponent loses 3 life.'), bear('Test Cub')], []], battlefield: [[witness('Whenever you cast an instant or sorcery spell, you may ' + price), bear('Test Bear')], []] });
    t.cast(0, 'Test Bolt', both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined), say(true)));
    expect(t.life(1)).toBe(34);
  });
});

describe('cast from the graveyard as the ability resolves', () => {
  const phoenix = bear('Test Phoenix', '3/3', 'Whenever another creature you control dies, you may cast this card from your graveyard.');
  const doom = readCard('Test Doom', 'Sorcery', '{B}', 'Destroy target creature.');
  it('from the graveyard only, and only when you want to', () => {
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[doom], []], battlefield: [[bear('Test Bear')], []], graveyards: [[phoenix], []] });
      t.cast(0, 'Test Doom', both(aimAt(['Test Bear']), say(yes), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: yes ? p.body.from.slice(0, 1) : [] } : undefined)));
      expect(t.sc.find('Test Phoenix').zone).toBe(yes ? 'battlefield' : 'graveyard');
    }
  });
  it('nothing while it is on the battlefield', () => {
    const t = playTable({ hands: [[doom], []], battlefield: [[bear('Test Bear'), phoenix], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect([t.sc.find('Test Phoenix').zone, t.asked.filter((p) => p.body.k === 'yesNo').length]).toStrictEqual(['battlefield', 0]);
  });
});

describe('amounts and "it"', () => {
  it('that much life for the damage dealt', () => {
    const t = playTable({ battlefield: [[bear('Test Bear', '3/3', 'Whenever Test Bear deals combat damage to a player or battle, you gain that much life.')], []] });
    fight(t, [['Test Bear', 1]]);
    expect(t.life(0)).toBe(43);
  });
  it('as many as attacked', () => {
    const t = playTable({ battlefield: [[bear('Test Bear'), bear('Test Cub'), witness('Whenever you attack with one or more Bears, you gain that much life.')], []] });
    fight(t, [['Test Bear', 1], ['Test Cub', 1]]);
    expect(t.life(0)).toBe(42);
  });
  it('blocked: ~ deals the damage to the other creature', () => {
    const t = playTable({ battlefield: [[bear('Test Bear', '0/9', 'Whenever this creature becomes blocked by a creature, it deals 2 damage to that creature.')], [bear('Test Ox', '0/5')]] });
    fight(t, [['Test Bear', 1]], [['Test Ox', 'Test Bear']]);
    expect([t.sc.find('Test Bear').damage, t.sc.find('Test Ox').damage]).toStrictEqual([0, 2]);
  });
  it('enters or is turned face up: the counter goes on it', () => {
    const t = playTable({ hands: [[bear('Test Bear')], []], battlefield: [[witness('Whenever a Bear you control enters or is turned face up, put a +1/+1 counter on it.'), basic('Forest')], []] });
    t.cast(0, 'Test Bear');
    expect(countersOf(t, 'Test Bear')).toBe(1);
  });
  it('near misses: "it" may be either creature, "that player" of a battle is nobody', () => {
    for (const text of ['Whenever a creature you control becomes blocked by a creature, it deals 2 damage to that creature.', 'Whenever this creature blocks a creature, it gets +1/+1 until end of turn.']) {
      expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' }))).not.toContain('understood');
    }
  });
});
