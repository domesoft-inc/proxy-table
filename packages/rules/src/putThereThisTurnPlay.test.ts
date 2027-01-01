// Cards in a graveyard "that were put there from the battlefield this turn", "... from anywhere this turn" (CR 400.7,
// ObjectFilter diedThisTurn), what was put into a graveyard this turn as a condition and as a number, and a place said
// before the cards that go there ("return to your hand all creature cards ...").
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, countNamed, countersOf, pick, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const bear = (name: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{1}', '', '2/2');
const lamp = (name: string): ReturnType<typeof readCard> => readCard(name, 'Artifact', '{1}', '');
const doom = (name: string): ReturnType<typeof readCard> => readCard(name, 'Instant', '{B}', 'Destroy target permanent.');
const order = (text: string): ReturnType<typeof readCard> => readCard('Test Order', 'Sorcery', '{1}', text);
const spite = readCard('Test Mill', 'Sorcery', '{U}', 'You mill one card.');
const yard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, return to your hand all creature cards in your graveyard that were put there from anywhere this turn.', "When ~ enters, return each creature in your graveyard that was put there this turn to its owner's hand."],
    ["When this creature enters, choose target creature card in an opponent's graveyard that was put there from their library this turn. Exile it.", "When ~ enters, choose target creature card in an opponent's graveyard that was put there from their library this turn. Exile it."],
    ['When this creature enters, create a Treasure token for each land put into your graveyard from the battlefield this turn.', 'When ~ enters, create a Treasure token for each land you own put into a graveyard from the battlefield this turn.'],
    ['At the beginning of your end step, if an artifact or creature was put into a graveyard from the battlefield this turn, draw a card.', 'At the beginning of your end step, if 1 or more artifacts and creatures were put into a graveyard from the battlefield this turn, draw a card.'],
    // Another time, another zone, and a place nobody names.
    ['When this creature enters, return to your hand all creature cards in your graveyard that were put there this combat.', 'by hand'],
    ['When this creature enters, return to your hand all creature cards in your graveyard that were put there from exile this turn.', 'by hand'],
    ['When this creature enters, return to your sideboard all creature cards in your graveyard that were put there this turn.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  /** A creature that lay there before, one that died, one that was milled; one of the other player's that died. */
  const table = (text: string): PlayTable => {
    const t = playTable({ hands: [[doom('Test Doom'), doom('Test End'), spite, order(text)]], battlefield: [[bear('Test Dead')], [bear('Test Foe')]], libraries: [[bear('Test Milled'), bear('Test Deep')], []], graveyards: [[bear('Test Old')], [bear('Test Dust')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Dead']));
    t.cast(0, 'Test End', aimAt(['Test Foe']));
    t.cast(0, 'Test Mill');
    t.cast(0, 'Test Order');
    return t;
  };
  it('from the battlefield only what was there, of your graveyard', () => {
    const t = table('Return to the battlefield all permanent cards in your graveyard that were put there from the battlefield this turn.');
    expect(['Test Dead', 'Test Milled', 'Test Old', 'Test Foe', 'Test Dust'].map((n) => countNamed(t, n))).toStrictEqual([1, 0, 0, 0, 0]);
  });
  it('from anywhere the milled card too', () => {
    const t = table('Return to your hand all creature cards in your graveyard that were put there from anywhere this turn.');
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Test Dead', 'Test Milled']);
    expect(yard(t)).toContain('Test Old');
  });
  it('anywhere other than the battlefield', () => {
    const t = table('Return to your hand all creature cards in your graveyard that were put there from anywhere other than the battlefield this turn.');
    expect(t.names(t.hand(0))).toStrictEqual(['Test Milled']);
  });
  it("all graveyards, under your control; each player's own under their own", () => {
    const mine = table('Put onto the battlefield under your control all creature cards in all graveyards that were put there from the battlefield this turn.');
    expect([mine.sc.find('Test Dead', { zone: 'battlefield' }).controller, mine.sc.find('Test Foe', { zone: 'battlefield' }).controller, countNamed(mine, 'Test Milled')]).toStrictEqual([0, 0, 0]);
    const each = table('Each player returns to the battlefield all artifact, creature, enchantment, and land cards in their graveyard that were put there from the battlefield this turn.');
    expect([each.sc.find('Test Dead', { zone: 'battlefield' }).controller, each.sc.find('Test Foe', { zone: 'battlefield' }).controller, countNamed(each, 'Test Dust')]).toStrictEqual([0, 1, 0]);
  });
  it('a card that left the graveyard and came back is a new object there', () => {
    const t = playTable({ hands: [[doom('Test Doom'), order('Return to your hand all creature cards in your graveyard that were put there from the battlefield this turn.'), readCard('Test Lift', 'Instant', '{G}', 'Return target creature card from your graveyard to your hand.'), readCard('Test Toss', 'Instant', '{G}', 'Discard a card.')]], battlefield: [[bear('Test Dead')], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Dead']));
    t.cast(0, 'Test Lift', aimAt(['Test Dead']));
    t.cast(0, 'Test Toss', pick('Test Dead'));
    t.cast(0, 'Test Order');
    expect(yard(t)).toContain('Test Dead');
  });
  it('counts what went to your graveyard, whoever controlled it, and tokens not of "nontoken"', () => {
    const t = playTable({ hands: [[doom('Test Doom'), doom('Test End'), order('Create a Treasure token for each nontoken artifact put into your graveyard from the battlefield this turn.')]], battlefield: [[lamp('Test Lamp')], [lamp('Test Bell')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Lamp']));
    t.cast(0, 'Test End', aimAt(['Test Bell']));
    t.cast(0, 'Test Order');
    expect(countNamed(t, 'Treasure')).toBe(1);
  });
  it.each([[true, 1], [false, 0]])('"if a permanent was put into a graveyard": %s', (dies, n) => {
    const reaper = readCard('Test Reaper', 'Creature — Elemental', '{1}', 'At the beginning of your end step, put a +1/+1 counter on this creature if a permanent was put into a graveyard from the battlefield this turn.', '2/2');
    const t = playTable({ hands: [[doom('Test Doom'), spite]], battlefield: [[reaper, lamp('Test Lamp')], []], libraries: [[bear('Test Milled'), bear('Test Deep')], []] });
    t.cast(0, 'Test Mill');
    if (dies) t.cast(0, 'Test Doom', aimAt(['Test Lamp']));
    t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 1, 300);
    t.settle();
    expect(countersOf(t, 'Test Reaper')).toBe(n);
  });
});
