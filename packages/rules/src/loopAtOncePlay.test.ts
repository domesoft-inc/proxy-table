// "For each creature, ..." acts on all of them at the same time (CR 608.2f): one event for what counts or looks at it
// (CR 603.2c, 603.10a), replaced and counted as a whole (CR 614.4, 608.2c), and dealt at once (CR 120.10, 702.15e).
import { describe, expect, it } from 'vitest';
import { countNamed, countersOf, playedWhole, readCard, say } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 2, 2);
const cow = creature('Test Cow', '{G}', 3, 3);
const no = say(false);

const TOLL = "For each creature, its controller may pay {2}. If they don't, destroy it.";

describe('one event for what triggers on it (CR 603.2c)', () => {
  const crow = readCard('Test Crow', 'Enchantment', '{1}', 'Whenever one or more creatures die, draw a card.');
  const clerk = readCard('Test Clerk', 'Enchantment', '{1}', 'Whenever one or more creatures die, put that many +1/+1 counters on target creature.');
  for (const words of ['For each creature, destroy it.', TOLL]) {
    it(words, () => {
      const card = readCard('Test Toll', 'Sorcery', '{B}', words);
      const t = playedWhole({ battlefield: [[crow, ant], [bee, cow]], hands: [[card], []], libraries: [deck, deck] });
      t.cast(0, 'Test Toll', no);
      expect([t.hand(0).length, t.sc.state.zones.graveyard.map((g) => g.length)]).toStrictEqual([1, [2, 2]]);
    });
  }
  it('with the number of them', () => {
    const t = playedWhole({ battlefield: [[clerk, ant, bee], [readCard('Test Stone', 'Artifact Creature — Golem', '{4}', 'Indestructible', '1/1')]], hands: [[readCard('Test Toll', 'Sorcery', '{B}', TOLL)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Toll', no);
    expect(countersOf(t, 'Test Stone')).toBe(2);
  });
  it('cards each player puts onto the battlefield enter at the same time', () => {
    const call = readCard('Test Call', 'Sorcery', '{B}', 'Each player may return a creature card from their graveyard to the battlefield.');
    const gate = readCard('Test Gate', 'Enchantment', '{1}', 'Whenever one or more creatures enter, draw a card.');
    const t = playedWhole({ battlefield: [[gate], []], graveyards: [[ant], [bee]], hands: [[call], []], libraries: [deck, deck] });
    t.cast(0, 'Test Call', say(true));
    expect([t.sc.find('Test Ant').zone, t.sc.find('Test Bee').zone, t.hand(0).length]).toStrictEqual(['battlefield', 'battlefield', 1]);
  });
});

describe('what leaves together sees the others leave (CR 603.10a), as all of them were before', () => {
  const ghoul = (name: string) => readCard(name, 'Creature — Zombie', '{B}', 'Whenever another creature dies, you gain 1 life.', '1/1');
  it('each of three sees the two others', () => {
    for (const words of ['For each creature, destroy it.', TOLL, "For each creature, its controller may pay {2}. If they don't, sacrifice it.", 'For each creature, its controller may sacrifice it.']) {
      const t = playedWhole({ battlefield: [[ghoul('Test Ghoul A'), ghoul('Test Ghoul B'), ghoul('Test Ghoul C')], []], hands: [[readCard('Test Toll', 'Sorcery', '{B}', words)], []], libraries: [deck, deck] });
      t.cast(0, 'Test Toll', say(words.includes('may sacrifice')));
      expect(t.life(0), words).toBe(40 + 6);
    }
  });
  it('the size each had with the others there', () => {
    const lord = readCard('Test Lord', 'Creature — Zombie', '{B}', 'Other creatures you control get +2/+2.', '1/1');
    const wake = readCard('Test Wake', 'Enchantment', '{1}', 'Whenever a creature you control dies, you gain life equal to its power.');
    const t = playedWhole({ battlefield: [[lord, wake, ant], []], hands: [[readCard('Test Toll', 'Sorcery', '{B}', TOLL)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Toll', no);
    expect(t.life(0)).toBe(40 + 1 + 3);
  });
});

describe('replaced and counted as a whole (CR 614.4, 608.2c)', () => {
  it('"exile it instead" of one of them still speaks of the others', () => {
    const veil = readCard('Test Veil', 'Creature — Spirit', '{W}', 'If another creature would die, exile it instead.', '1/1');
    const t = playedWhole({ battlefield: [[veil, ant], [bee]], hands: [[readCard('Test Toll', 'Sorcery', '{B}', TOLL)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Toll', no);
    expect([t.sc.find('Test Veil').zone, t.sc.find('Test Ant').zone, t.sc.find('Test Bee').zone]).toStrictEqual(['graveyard', 'exile', 'exile']);
  });
  it('"this way" afterwards is all of them', () => {
    for (const [words, n] of [[TOLL + ' Draw a card for each creature destroyed this way.', 3], ['For each creature, destroy it. Draw a card for each creature destroyed this way.', 3]] as const) {
      const t = playedWhole({ battlefield: [[ant, cow], [bee]], hands: [[readCard('Test Toll', 'Sorcery', '{B}', words)], []], libraries: [deck, deck] });
      t.cast(0, 'Test Toll', no);
      expect(t.hand(0).length, words).toBe(n);
    }
  });
});

describe('damage dealt at once (CR 120.3, 120.10, 702.15e)', () => {
  const choir = readCard('Test Choir', 'Enchantment', '{1}', 'Whenever you gain life, put a +1/+1 counter on target creature.');
  const big = creature('Test Big', '{G}', 9, 9);
  const saint = (words: string) => readCard('Test Saint', 'Creature — Cleric', '{W}', 'Lifelink\n{T}: ' + words, '0/9');
  it('one source: its lifelink is one gain of the total', () => {
    for (const [words, n] of [
      ['For each attacking creature, ~ deals 1 damage to it.', 0],
      ['For each creature, ~ deals 1 damage to it.', 3],
      ["For each creature, its controller may pay {1}. If they don't, ~ deals 2 damage to its controller.", 6],
      ['~ deals 1 damage to each creature and each player.', 5],
      ['~ deals damage to each player equal to the number of creatures they control.', 3],
    ] as const) {
      const t = playedWhole({ battlefield: [[choir, saint(words), big], [cow]], libraries: [deck, deck] });
      const events = t.activate(0, 'Test Saint', 1, (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('Test Big') }]] } : no(p, x)));
      const gains = events.flatMap((e) => (e.e.k === 'life' && e.e.delta > 0 ? [e.e.delta] : []));
      expect([words, gains, countersOf(t, 'Test Big')]).toStrictEqual([words, n === 0 ? [] : [n], n === 0 ? 0 : 1]);
    }
  });
  it('"whenever ~ deals damage" triggers once for all of it', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{W}', '{T}: For each creature, ~ deals 1 damage to it.\nWhenever ~ deals damage, draw that many cards.', '0/9');
    const t = playedWhole({ battlefield: [[imp, big], [cow]], libraries: [deck, deck] });
    const events = t.activate(0, 'Test Imp', 0);
    expect([t.hand(0).length, events.filter((e) => e.e.k === 'trigger').length]).toStrictEqual([3, 1]);
  });
  it('several sources: the excess of one creature is what they dealt it together', () => {
    const swarm = readCard('Test Swarm', 'Enchantment', '{1}', 'Whenever a creature an opponent controls is dealt excess damage, draw a card.');
    const call = readCard('Test Call', 'Sorcery', '{B}', 'For each creature you control, it deals 2 damage to each creature an opponent controls.');
    const t = playedWhole({ battlefield: [[swarm, ant, cow], [bee]], hands: [[call], []], libraries: [deck, deck] });
    t.cast(0, 'Test Call');
    expect([t.hand(0).length, t.sc.find('Test Bee').zone]).toStrictEqual([1, 'graveyard']);
  });
  it('a shield stops the next of it, whoever it is for, once', () => {
    const t = playedWhole({ battlefield: [[], [ant, bee, cow]], hands: [[readCard('Test Rain', 'Sorcery', '{B}', "For each creature, its controller may pay {1}. If they don't, ~ deals 1 damage to its controller.")], [readCard('Test Ward', 'Instant', '{W}', 'Prevent the next 2 damage that would be dealt to you this turn.')]], libraries: [deck, deck] });
    t.put(0, 'Test Rain');
    t.d.pass(0);
    t.cast(1, 'Test Ward', no);
    expect(t.life(1)).toBe(39);
  });
});

describe('the sentence after it', () => {
  it('is done once for each of them, after the first was done to all (CR 608.2e)', () => {
    const watch = readCard('Test Watch', 'Creature — Cat', '{W}', 'Whenever another creature enters, you gain 5 life.', '1/1');
    const card = readCard('Test Toll', 'Sorcery', '{B}', 'For each creature, destroy it. Its controller creates a 1/1 green Saproling creature token.');
    const t = playedWhole({ players: 3, battlefield: [[watch, ant], [bee], []], hands: [[card], [], []], libraries: [deck, deck, deck] });
    t.cast(0, 'Test Toll');
    const mine = (seat: number) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat).length;
    expect([mine(0), mine(1), mine(2), t.life(0)]).toStrictEqual([2, 1, 0, 40]);
  });
});

describe('tokens made for each of them', () => {
  it('see each other enter (CR 603.6a)', () => {
    const copy = readCard('Test Mirror', 'Sorcery', '{U}', "For each creature token, its controller creates a token that's a copy of it.");
    const herd = readCard('Test Herd', 'Sorcery', '{U}', 'Create two 1/1 white Soldier creature tokens with "Whenever another creature enters, you gain 1 life."');
    const t = playedWhole({ hands: [[herd, copy], []], libraries: [deck, deck] });
    t.cast(0, 'Test Herd');
    expect(t.life(0)).toBe(42);
    t.cast(0, 'Test Mirror');
    // Each of the two that were there sees two enter, and each of the two that entered sees the other.
    expect([countNamed(t, 'Soldier'), t.life(0)]).toStrictEqual([4, 42 + 4 + 2]);
  });
});
