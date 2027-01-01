// "As ~ enters, <what is done>" (enterDeed.ts; CR 614.1c, 614.12) and what a permanent enters with in words few cards print.
import { describe, expect, it } from 'vitest';
import { countersOf, countNamed, fight, pick, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { charsOnBoard } from './rules.js';

const spell = (text: string, name = 'Test Word') => readCard(name, 'Instant', '{0}', text);
const beast = (text: string, pt = '1/1') => readCard('Test Beast', 'Creature — Beast', '{0}', text, pt);
const land = (name: string): CardSpec => readCard(name, 'Land', '', '');
const table = (mine: CardSpec[], theirs: CardSpec[] = [], hand: CardSpec[] = []) => playedWhole({ hands: [hand, []], battlefield: [mine, theirs] });
const look = (t: ReturnType<typeof table>, n: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(n).id);
const size = (t: ReturnType<typeof table>, n: string) => { const d = look(t, n); return [d.power, d.toughness]; };

describe('as it enters', () => {
  it('discards the hand and sacrifices the lands before anything else happens', () => {
    const t = table([land('Field'), land('Glade')], [], [readCard('Test Word', 'Enchantment', '{0}', 'As ~ enters, discard your hand.\nAs ~ enters, sacrifice all lands you control.'), creature('Ox', '{2}', 2, 2)]);
    t.cast(0, 'Test Word');
    expect([t.sc.state.zones.hand[0]!.length, countNamed(t, 'Field'), countNamed(t, 'Glade')]).toStrictEqual([0, 0, 0]);
  });
  it('a 0/0 that lives by what is given up for it', () => {
    const t = table([creature('Ox', '{2}', 2, 2), creature('Cow', '{2}', 2, 2)], [], [beast('As ~ enters, sacrifice any number of permanents. ~ enters with that many +1/+1 counters on it.', '0/0')]);
    t.cast(0, 'Test Beast', pick('Ox', 'Cow'));
    expect([size(t, 'Test Beast'), countNamed(t, 'Ox')]).toStrictEqual([[2, 2], 0]);
  });
  it('its choice of forms', () => {
    const t = table([], [], [beast('As ~ enters, it becomes your choice of a 3/3 creature, a 2/2 creature with flying, or a 1/6 creature with defender.', '0/0')]);
    t.cast(0, 'Test Beast');
    expect(size(t, 'Test Beast')).not.toStrictEqual([0, 0]);
  });
});

describe('what it enters with', () => {
  it.each(['As ~ enters, you may sacrifice any number of lands. It enters with a flying counter on it.', '~ enters with a +1/+1 counter on it if mana from a Treasure was spent to cast it.'])('is read: %s', (text) => {
    expect(beast(text).extra.map((a) => [a.kind, a.conf])).toStrictEqual([['replacement', 'understood']]);
  });
  it('each other spell cast this turn, and another red one', () => {
    const t = table([], [], [spell('You gain 1 life.'), beast('~ enters with a +1/+1 counter on it for each other spell cast this turn.'), readCard('Red Giant', 'Creature — Giant', '{0}', "~ is red.\n~ enters with two -1/-1 counters on it unless you've cast another red spell this turn.", '4/4')]);
    t.cast(0, 'Test Word'); t.cast(0, 'Test Beast'); t.cast(0, 'Red Giant');
    expect([size(t, 'Test Beast'), size(t, 'Red Giant')]).toStrictEqual([[2, 2], [2, 2]]);
  });
  it('the most creatures a player controls', () => {
    const t = table([creature('Ox', '{2}', 2, 2)], [creature('Cow', '{2}', 2, 2), creature('Yak', '{2}', 2, 2)], [readCard('Test Word', 'Artifact', '{0}', '~ enters with a number of suspect counters on it equal to the greatest number of creatures a player controls.')]);
    t.cast(0, 'Test Word');
    expect(countersOf(t, 'Test Word', 'suspect')).toBe(2);
  });
});

describe('words', () => {
  it('each other attacker counts', () => {
    const t = table([creature('Ox', '{2}', 2, 2), creature('Cow', '{2}', 2, 2), beast('Whenever ~ attacks, attacking creatures you control get +1/+0 until end of turn for each other attacking creature.', '2/2')]);
    fight(t, [['Ox', 1], ['Cow', 1], ['Test Beast', 1]]);
    expect(t.sc.state.players[1]!.life).toBe(40 - 12);
  });
  it('sacrifices all and makes that many', () => {
    const t = table([creature('Ox', '{2}', 2, 2), creature('Cow', '{2}', 2, 2)], [], [spell('Sacrifice all creatures you control, then create that many 4/4 red Hellion creature tokens.')]);
    t.cast(0, 'Test Word');
    expect([countNamed(t, 'Ox'), countNamed(t, 'Hellion')]).toStrictEqual([0, 2]);
  });
});
