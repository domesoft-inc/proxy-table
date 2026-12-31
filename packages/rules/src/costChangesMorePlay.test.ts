// Cost changes beyond costChangesPlay.test.ts: abilities that cost less, with and without "not less than one
// mana", the first spell of a kind each turn, spells by two colours, by what they target and by what happened
// this turn (text/grammar/playerRules.ts, casts.ts; costs.ts abilitiesLess): read and played with invented cards.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { countersOf, playTable, readCard, type PlayTable } from './testing/play.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const FLOOR = " This effect can't reduce the mana in that cost to less than one mana.";
const pool = (t: PlayTable): number => t.sc.state.players[0]!.pool.reduce((n, m) => n + (m as { n?: number }).n! || n + 1, 0);
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const libraries = [[cub, cub, cub, cub], [cub, cub, cub, cub]];

describe('reading', () => {
  it.each([
    'Activated abilities of creatures you control cost {2} less to activate.' + FLOOR,
    'Activated abilities of Foods you control cost {1} less to activate.',
    'Activated abilities of creature cards in your graveyard cost {1} less to activate.',
    "Abilities you activate that aren't mana abilities cost {2} less to activate." + FLOOR,
    "Activated abilities of creatures you control cost {X} less to activate, where X is ~'s power." + FLOOR,
    'Black spells and green spells you cast cost {1} less to cast.',
    "Each spell you cast that's red or green costs {1} less to cast.",
    'Colorless spells you cast with mana value 7 or greater cost {1} less to cast.',
    'The first Dragon spell you cast each turn costs {2} less to cast.',
    'Spells you cast cost {1} less to cast as long as you control an artifact.',
    'If an opponent controls seven or more lands, ~ costs {6} less to cast.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    "~ costs {2} less to cast if you've cast another spell this turn.",
    '~ costs {1} less to cast for each creature that attacked this turn.',
    '~ costs {2} less to cast if it targets a blue spell.',
    '~ costs {2} more to cast if it targets a Dragon.',
    'During your turn, ~ costs {2}{U} less to cast.',
  ])('is read on a spell: %s', (text) => expect(auto(text, true)).toBe(true));
  it.each([
    'Activated abilities of creatures you control cost {U} less to activate.',
    'Activated abilities of creatures you control cost {X} less to activate.',
    'Loyalty abilities of planeswalkers you control cost {1} less to activate.',
    // "If" of other spells could be asked of each spell or of the moment.
    'Spells you cast cost {1} less to cast if you control an artifact.',
    'The first Dragon spell you cast during each of your turns costs {2} less to cast.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
});

describe('abilities that cost less', () => {
  const smith = readCard('Test Smith', 'Creature — Dwarf', '{R}', '{2}, {T}: Put a +1/+1 counter on ~.', '1/1');
  const rock = readCard('Test Rock', 'Artifact', '{1}', '{2}: You gain 1 life.');
  const table = (rule: string, cards: ReturnType<typeof readCard>[], p: string): PlayTable =>
    playTable({ battlefield: [[readCard('Test Guild', 'Enchantment', '{U}', rule), ...cards], []], pools: [p, ''], libraries });
  it('never less than one mana when it says so', () => {
    const t = table('Activated abilities of creatures you control cost {2} less to activate.' + FLOOR, [smith], 'RR');
    t.activate(0, 'Test Smith', 0);
    expect(countersOf(t, 'Test Smith')).toBe(1);
    expect(pool(t)).toBe(1);
    expect(() => table('Activated abilities of creatures you control cost {2} less to activate.' + FLOOR, [smith], '').activate(0, 'Test Smith', 0)).toThrow();
  });
  it('nothing at all when it does not', () => {
    const t = table('Activated abilities of creatures you control cost {2} less to activate.', [smith], 'R');
    t.activate(0, 'Test Smith', 0);
    expect(countersOf(t, 'Test Smith')).toBe(1);
    expect(pool(t)).toBe(1);
  });
  it('a mana ability too', () => {
    const field = readCard('Test Field', 'Land', '', '{1}, {T}: Add {G}{G}.');
    const t = table('Activated abilities of lands you control cost {1} less to activate.', [field], 'R');
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Field'), ability: 0, choice: null });
    expect(pool(t)).toBe(3);
  });
  it('only of what is named', () => {
    expect(() => table('Activated abilities of creatures you control cost {2} less to activate.', [rock], 'R').activate(0, 'Test Rock', 0)).toThrow();
    const t = table("Abilities you activate that aren't mana abilities cost {2} less to activate." + FLOOR, [rock], 'R');
    t.activate(0, 'Test Rock', 0);
    expect(t.life(0)).toBe(41);
  });
});

describe('spells that cost less', () => {
  const wyrm = (name: string) => readCard(name, 'Creature — Dragon', '{3}{R}', '', '4/4');
  it('the first Dragon spell only', () => {
    const nest = readCard('Test Nest', 'Enchantment', '{R}', 'The first Dragon spell you cast each turn costs {2} less to cast.');
    const t = playTable({ hands: [[ox, wyrm('Test Wyrm'), wyrm('Test Drake')], []], battlefield: [[nest], []], pools: ['GG' + 'RR' + 'RRR', ''], libraries });
    // Another kind of spell before it does not count.
    t.cast(0, 'Test Ox');
    t.cast(0, 'Test Wyrm');
    expect(pool(t)).toBe(3);
    expect(() => t.cast(0, 'Test Drake')).toThrow();
  });
  it("after another spell this turn, and not for itself", () => {
    const flurry = readCard('Test Flurry', 'Sorcery', '{2}{U}', "Test Flurry costs {2} less to cast if you've cast another spell this turn.\nYou gain 3 life.");
    expect(() => playTable({ hands: [[flurry], []], pools: ['U', ''], libraries }).cast(0, 'Test Flurry')).toThrow();
    const t = playTable({ hands: [[ox, flurry], []], pools: ['GGU', ''], libraries });
    t.cast(0, 'Test Ox');
    t.cast(0, 'Test Flurry');
    expect(t.life(0)).toBe(43);
  });
  it('by the spell it targets', () => {
    const no = readCard('Test No', 'Instant', '{2}{U}', 'Test No costs {2} less to cast if it targets a blue spell.\nCounter target spell.');
    const table = (cost: string, p: string): PlayTable => {
      const t = playTable({ hands: [[readCard('Test Bolt', 'Sorcery', cost, 'You gain 3 life.')], [no]], pools: [p, 'U'], libraries });
      t.put(0, 'Test Bolt');
      t.d.pass(0);
      return t;
    };
    const blue = table('{U}', 'U');
    blue.cast(1, 'Test No');
    expect(blue.life(0)).toBe(40);
    expect(() => table('{R}', 'R').cast(1, 'Test No')).toThrow();
  });
});
