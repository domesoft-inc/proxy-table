// Small wordings, each from general parts, played: "can't have hexproof" (CR 113.11), a modified creature
// as a cost (CR 700.9), the difference between two creatures' power, two instructions with an "if" each, and
// who may activate an ability together with when (CR 602.2, 602.5).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import type { Seat } from './state.js';
import { aimAt, playTable, read, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const being = (text: string, pt = '2/2') => readCard('Test Being', 'Creature — Elf', '{1}', text, pt);
const unread = (text: string): void => expect(readings(written('Test A', 'Creature — Elf', '{1}', text, { pt: '1/1' })).join()).not.toBe('understood');
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const use = (t: PlayTable, seat: Seat, name: string, how?: Parameters<PlayTable['settle']>[0]): void => {
  const ability = see(t, name).abilities.findIndex((a) => a.ir.kind === 'activated');
  t.d.act(seat, { t: 'activate', obj: t.sc.id(name), ability });
  t.settle(how);
};
const activatable = (t: PlayTable, seat: Seat, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'activate' && h.action.obj === t.sc.id(name));

describe("can't have a keyword (CR 113.11)", () => {
  const light = readCard('Test Light', 'Land', '', "{1}, {T}: Until end of turn, creatures your opponents control lose hexproof and shroud and can't have hexproof or shroud.");
  const ward = readCard('Test Cover', 'Instant', '{G}', 'Target creature you control gains hexproof until end of turn.');
  const plainLight = readCard('Test Dusk', 'Land', '', '{1}, {T}: Until end of turn, creatures your opponents control lose hexproof.');
  it('is not given it by a later effect either; one that only lost it is', () => {
    for (const [land, after] of [[light, false], [plainLight, true]] as const) {
      const t = playTable({ hands: [[], [ward]], battlefield: [[land], [being('Hexproof'), creature('Test Ox', '{1}', 3, 3)]] });
      use(t, 0, land.card.name);
      expect(see(t, 'Test Being').keywords).toStrictEqual([]);
      t.d.act(0, { t: 'pass' });
      t.cast(1, 'Test Cover', aimAt(['Test Being']));
      expect(see(t, 'Test Being').keywords.includes('hexproof')).toBe(after);
    }
  });
  it('is read only for the same keywords', () => {
    unread("{1}: Until end of turn, creatures your opponents control lose hexproof and can't have shroud.");
  });
});

describe('sacrificing a modified creature (CR 700.9)', () => {
  const fallen = being('{0}, Sacrifice a modified creature: Draw a card.', '1/1');
  const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+0.\nEquip {0}');
  it('takes one with a counter or an Equipment on it, and no other', () => {
    const t = playTable({ battlefield: [[fallen, blade, creature('Test Ox', '{1}', 3, 3)], []], libraries: [[basic('Forest', 'Wood')], []] });
    expect(activatable(t, 0, 'Test Being')).toBe(false);
    use(t, 0, 'Test Blade', aimAt(['Test Ox']));
    expect(activatable(t, 0, 'Test Being')).toBe(true);
    use(t, 0, 'Test Being');
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Being').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 1]);
  });
  it('counts a counter', () => {
    const grown = readCard('Test Sprout', 'Creature — Plant', '{1}', 'This creature enters with a +1/+1 counter on it.', '1/1');
    const t = playTable({ hands: [[grown], []], battlefield: [[fallen], []], libraries: [[basic('Forest', 'Wood')], []] });
    t.cast(0, 'Test Sprout');
    use(t, 0, 'Test Being');
    expect(t.sc.find('Test Sprout').zone).toBe('graveyard');
  });
});

describe('the difference in power', () => {
  const drill = readCard('Test Drill', 'Creature — Elf', '{1}', 'When this creature enters, tap target creature an opponent controls. If that creature has greater power than this creature, put a number of +1/+1 counters on this creature equal to the difference.', '1/1');
  it('is as many counters, and none for a smaller creature', () => {
    for (const [power, counters] of [[5, 4], [1, 0], [0, 0]] as const) {
      const t = playTable({ hands: [[drill], []], battlefield: [[], [creature('Test Ox', '{1}', power, 3)]] });
      t.cast(0, 'Test Drill', aimAt(['Test Ox']));
      expect([t.sc.find('Test Drill').counters['+1/+1'] ?? 0, t.sc.find('Test Ox').status.tapped]).toStrictEqual([counters, true]);
    }
  });
});

describe('two instructions, each with its own "if"', () => {
  const text = "Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker.";
  const forge = readCard('Test Forge', 'Land', '', '{T}: Choose target permanent. ' + text);
  it('does the one that fits, both, or none', () => {
    const walker = read(written('Test Walker', 'Planeswalker — Test', '{1}', '+1: You gain 1 life.', { loyalty: '3' }));
    const t = (name: string): Record<string, number> => {
      const x = playTable({ battlefield: [[forge, creature('Test Ox', '{1}', 3, 3), basic('Forest', 'Wood')], []], hands: [[walker], []] });
      x.cast(0, 'Test Walker');
      use(x, 0, 'Test Forge', aimAt([name]));
      return x.sc.find(name).counters;
    };
    expect([t('Test Ox'), t('Test Walker'), t('Wood')]).toStrictEqual([{ '+1/+1': 1 }, { loyalty: 4 }, {}]);
  });
  it('is not read with a half that is not', () => {
    unread("{T}: Choose target permanent. Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a wombling.");
  });
});

describe('who may activate, and when', () => {
  const goat = being('{0}: Draw a card. Gain control of this creature and put a -1/-1 counter on it. Only your opponents may activate this ability and only as a sorcery.', '1/4');
  it('an opponent, in their own main phase, who then controls it', () => {
    const libraries = [0, 1].map((s) => [basic('Forest', 'Wood ' + s), basic('Forest', 'Glade ' + s)]);
    const mine = playTable({ battlefield: [[], [goat]], libraries });
    expect([activatable(mine, 0, 'Test Being'), activatable(mine, 1, 'Test Being')]).toStrictEqual([true, false]);
    use(mine, 0, 'Test Being');
    expect([see(mine, 'Test Being').controller, mine.sc.find('Test Being').counters, mine.hand(0).length]).toStrictEqual([0, { '-1/-1': 1 }, 1]);
    // Now it is the other player who may, and this is not their turn.
    expect([activatable(mine, 0, 'Test Being'), activatable(mine, 1, 'Test Being')]).toStrictEqual([false, false]);
  });
});
