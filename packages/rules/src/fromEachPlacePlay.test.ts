// Modes of an ability that triggers "when you do" (CR 603.12, 700.2), a card that returns itself from the
// graveyard (CR 113.6b), one of each opponent's graveyard, a search for one card of two descriptions,
// commanders cast by a targeted player (CR 903.8), and the X a permanent was cast with (CR 107.3m).
import { describe, expect, it } from 'vitest';
import { aimAt, fight, countNamed, countersOf, pick, playTable, readCard, readings, written, type Chooser } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const ox = () => creature('Test Ox', '{1}', 5, 5); const elk = () => creature('Test Elk', '{1}', 3, 4); const cat = () => creature('Test Cat', '{1}', 1, 1);
const lands = (n: number) => Array.from({ length: n }, () => placed(basic('Forest'), {}));

describe('when you do, choose two', () => {
  const chief = () => readCard('Test Chief', 'Creature — Soldier', '{2}{R}', 'Whenever you attack, you may sacrifice another creature. When you do, choose two —\n• Create two 1/1 red Soldier creature tokens with haste that are tapped and attacking.\n• You draw a card and you lose 1 life.\n• Test Chief deals damage equal to the number of creature tokens you control to target opponent.', '3/3');
  const start = () => playTable({ battlefield: [[placed(chief(), {}), placed(cat(), {})], []], libraries: [[basic('Forest')], []] });
  it('two of the three, in the order printed, with the target of the last', () => {
    const t = start(); const life = t.life(1);
    const choose: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'modes' ? { k: 'modes', modes: [0, 2] } : undefined);
    fight(t, [['Test Chief', 1]], [], choose);
    expect(countNamed(t, 'Test Cat')).toBe(0);
    expect(countNamed(t, 'Soldier')).toBe(2);
    expect(t.hand(0)).toHaveLength(0);
    expect(t.life(1)).toBe(life - 3 - 2 - 2);
  });
  it('nothing sacrificed, nothing to choose', () => {
    const t = start(); const life = t.life(1); let asked = 0;
    fight(t, [['Test Chief', 1]], [], (p) => { if (p.body.k === 'modes') asked += 1; return p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined; });
    expect([asked, t.life(1), countNamed(t, 'Test Cat')]).toStrictEqual([0, life - 3, 1]);
  });
});

describe('if this card is in your graveyard', () => {
  const ghost = () => readCard('Test Ghost', 'Creature — Robot', '{2}', 'Whenever another creature you control enters, if this card is in your graveyard, you may return it to the battlefield tapped.', '2/2');
  const go = (yes: boolean, where: 'graveyards' | 'hands') => {
    const t = playTable({ battlefield: [[], []], hands: [[cat(), ...(where === 'hands' ? [ghost()] : [])], []], graveyards: [where === 'graveyards' ? [ghost()] : [], []] });
    t.cast(0, 'Test Cat', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
    return countNamed(t, 'Test Ghost');
  };
  it('returns from there only, and only if wanted', () => {
    expect([go(true, 'graveyards'), go(false, 'graveyards'), go(true, 'hands')]).toStrictEqual([1, 0, 0]);
  });
});

describe('for each opponent, you may put up to one target card', () => {
  const lord = () => readCard('Test Lord', 'Creature — Avatar', '{5}{B}', "When this creature enters, for each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield under your control.", '5/4');
  const go = (keep: string[], ...at: string[]) => {
    const t = playTable({ players: 3, battlefield: [[], [], []], hands: [[lord()], [], []], graveyards: [[cat()], [ox(), elk()], [creature('Test Yak', '{1}', 2, 2)]] });
    t.cast(0, 'Test Lord', (p, tt) => {
      if (p.body.k === 'targets') return aimAt(at)(p, tt);
      if (p.body.k !== 'chooseObjects') return undefined;
      return { k: 'chooseObjects', objs: p.body.from.filter((id) => keep.includes(tt.names([id])[0]!)) };
    });
    return ['Test Cat', 'Test Elk', 'Test Ox', 'Test Yak'].filter((n) => countNamed(t, n) > 0);
  };
  it('one of each, and as it resolves any of those chosen', () => {
    expect(go(['Test Ox', 'Test Yak'], 'Test Ox', 'Test Yak')).toStrictEqual(['Test Ox', 'Test Yak']);
    expect(go(['Test Yak'], 'Test Ox', 'Test Yak')).toStrictEqual(['Test Yak']);
    expect(go([], 'Test Ox')).toStrictEqual([]);
  });
  it('not two of one player, and not of your own graveyard', () => {
    expect(() => go(['Test Ox'], 'Test Ox', 'Test Elk')).toThrow();
    expect(() => go(['Test Cat'], 'Test Cat')).toThrow();
  });
});

describe('a basic land card or a card named ...', () => {
  const pilot = () => readCard('Test Pilot', 'Creature — Pilot', '{1}{U}', 'When Test Pilot enters, search your library for a basic land card or a card named Brass Warden, reveal it, put it into your hand, then shuffle.', '1/1');
  const go = (name: string) => {
    const t = playTable({ battlefield: [[], []], hands: [[pilot()], []], libraries: [[creature('Brass Warden', '{1}', 1, 1), basic('Forest'), ox()], []] });
    t.cast(0, 'Test Pilot', pick(name));
    return t.names(t.hand(0));
  };
  it('finds either and nothing else', () => {
    expect([go('Brass Warden'), go('Forest')]).toStrictEqual([['Brass Warden'], ['Forest']]);
    expect(() => go('Test Ox')).toThrow();
  });
});

describe('for each time they have cast a commander', () => {
  it('counts those of the player who draws', () => {
    const insight = readCard('Test Insight', 'Instant', '{X}{U}', "Target player draws X cards plus an additional card for each time they've cast a commander from the command zone this game.");
    const t = playTable({ battlefield: [lands(5), []], hands: [[insight], []], libraries: [[], Array.from({ length: 9 }, () => basic('Forest'))] });
    const theirs = t.sc.state.cards[t.sc.state.objects[t.sc.state.zones.library[1]![0]!]!.card!]!;
    theirs.commander = true; theirs.castsFromCommand = 2;
    t.cast(0, 'Test Insight', (p, tt) => (p.body.k === 'x' ? { k: 'x', x: 1 } : aimAt([1])(p, tt)));
    expect(t.hand(1)).toHaveLength(3);
  });
});

describe('the X a permanent was cast with', () => {
  const ooze = () => readCard('Test Ooze', 'Creature — Ooze', '{X}{G}', 'This creature enters with X +1/+1 counters on it.\nWhen this creature enters, destroy up to one target artifact or enchantment with mana value X or less. If X is 3 or more, you draw a card. If X is 4 or more, double the number of +1/+1 counters on any number of other target creatures.', '0/0');
  const relic = (name: string, cost: string) => placed(readCard(name, 'Artifact', cost, ''), {});
  const go = (x: number) => {
    const t = playTable({ battlefield: [lands(6), [relic('Test Cheap', '{2}'), relic('Test Dear', '{5}')]], hands: [[ooze()], []], libraries: [[basic('Forest')], []] });
    let offered: string[] = [];
    t.cast(0, 'Test Ooze', (p) => {
      if (p.body.k === 'x') return { k: 'x', x };
      if (p.body.k === 'targets') offered = [...new Set([...offered, ...(JSON.stringify(p.body.legal[0]).match(/"obj":"[^"]+"/g) ?? []).map((m) => t.names([m.slice(7, -1)])[0]!)])];
      return undefined;
    });
    return { counters: countersOf(t, 'Test Ooze'), offered: offered.sort(), drew: t.hand(0).length };
  };
  it('limits the target and is what the conditions ask', () => {
    expect(go(3)).toMatchObject({ counters: 3, offered: ['Test Cheap'], drew: 1 });
    expect(go(1)).toMatchObject({ counters: 1, offered: [], drew: 0 });
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'Whenever Test Odd attacks, destroy target artifact with mana value X or less.',
    'When Test Odd enters, if X is 5 or more, draw a card.',
    'Whenever Test Odd attacks, if X is 5 or more, draw a card.',
    'When Test Odd enters, for each opponent, you may destroy up to one target creature that player controls and draw a card.',
    'When Test Odd enters, search your library for a basic land card or a tapped card, reveal it, put it into your hand, then shuffle.',
    'Whenever an opponent attacks you, put a stun counter on that creature.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
