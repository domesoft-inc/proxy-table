// Four wordings from invented card text, each played as its rulings say:
//  - "Counter target noncreature spell unless its controller pays {1}." with, on the next line,
//    "Ferocious — If you control a creature with power 4 or greater, counter that spell instead."
//    (CR 608.2c: the lines of an instant are one text, and the condition is looked at as it resolves);
//  - "At the beginning of each of your main phases, add {G}{G}." under an anchor word (CR 505.1a, 614.12b);
//  - "Whenever ~ or another Dragon you control enters, create a Treasure token." (CR 603.2);
//  - "Choose a Background" (CR 702.124k), which does nothing during play.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameState } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, playTable, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.length, name).toBeGreaterThan(0);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const tokens = (t: PlayTable, name: string): number => Object.values(t.sc.state.objects).filter((o) => o.kind === 'token' && o.zone === 'battlefield' && o.tokenDef?.values.name === name).length;

describe('"If ..., counter that spell instead" on the line after the instruction it changes', () => {
  const denial = (): CardSpec => read('Test Refusal', 'Instant', '{U}', 'Counter target noncreature spell unless its controller pays {1}.\nFerocious — If you control a creature with power 4 or greater, counter that spell instead.');
  const bolt = written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target player.');
  const brute = written('Test Brute', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });
  const giant = written('Test Giant', 'Creature — Giant', '{3}{R}', '', { pt: '4/4' });

  it('the two lines are one instruction list, said back whole', () => {
    const card = denial();
    expect(card.extra).toHaveLength(1);
    expect(explainAbility(card.extra[0]!)).toBe('Counter target noncreature spell unless its controller pays {1}. If you control a creature with power 4 or greater, counter it instead.');
  });

  it.each([[true, 0], [false, 1]])('no creature with power 4: its controller is asked to pay {1}; paid %s', (pays, countered) => {
    const t = playTable({ hands: [[bolt], [denial()]], battlefield: [[], [brute]] });
    t.put(0, 'Test Bolt', aimAt([1]));
    t.d.pass(0);
    const events = t.cast(1, 'Test Refusal', say(pays));
    expect(t.asked.filter((p) => p.body.k === 'yesNo' && p.seat === 0)).toHaveLength(1);
    expect(events.filter((e) => e.e.k === 'countered')).toHaveLength(countered);
    expect(t.life(1)).toBe(pays ? 37 : 40);
  });

  it('a creature with power 4: the spell is countered, and nobody is asked to pay', () => {
    const t = playTable({ hands: [[bolt], [denial()]], battlefield: [[], [giant]] });
    t.put(0, 'Test Bolt', aimAt([1]));
    t.d.pass(0);
    const events = t.cast(1, 'Test Refusal', say(true));
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);
    expect(events.filter((e) => e.e.k === 'countered')).toHaveLength(1);
    expect(t.life(1)).toBe(40);
  });

  it('the creature is looked for as the spell resolves, not as it is cast', () => {
    const t = playTable({ hands: [[bolt], [denial()]], battlefield: [[], [brute]] });
    t.put(0, 'Test Bolt', aimAt([1]));
    t.d.pass(0);
    t.put(1, 'Test Refusal');
    // The 3/3 grows after the spell was cast.
    t.sc.find('Test Brute').counters['+1/+1'] = 1;
    const events = t.settle(say(true));
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);
    expect(events.filter((e) => e.e.k === 'countered')).toHaveLength(1);
  });

  it('a line that does not read whole with the one above stays by hand', () => {
    const odd = written('Odd Refusal', 'Instant', '{U}', 'Draw a card.\nIf you control a creature with power 4 or greater, frobnicate instead.');
    expect(odd.extra.map((a) => isAutomatic(a))).toStrictEqual([true, false]);
  });
});

describe('"At the beginning of each of your main phases, add {G}{G}." under an anchor word', () => {
  const siege = (): CardSpec => read('Test Front', 'Enchantment', '{3}{G}',
    'As this enchantment enters, choose Khans or Dragons.\n• Khans — At the beginning of each of your main phases, add {G}{G}.\n• Dragons — Whenever a creature you control with flying enters, you may have it fight target creature you don\'t control.');
  const word = (w: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: w } : undefined);
  const pool = (t: PlayTable): string => (t.sc.state.players[0]?.pool ?? []).map((u) => u.type).join('');
  const secondMain = (after: number) => (s: GameState): boolean =>
    s.turn.active === 0 && s.turn.number > after && s.turn.step === 'main2' && s.turn.priority === 0 && !s.pending && s.zones.stack.length === 0;

  it('says the line back', () => {
    expect(explainAbility(siege().extra[1]!)).toBe('Khans — At the beginning of each of your main phases, add {G}{G}.');
  });

  it('Khans: two green mana in the precombat main phase and two again in the postcombat one', () => {
    const t = playTable({ hands: [[siege()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Front', word('Khans'));
    const turn = t.sc.state.turn.number;
    advance(t, mainOf(0, turn));
    expect(pool(t)).toBe('GG');
    // Mana empties between phases (CR 500.5): the second two are new.
    advance(t, secondMain(turn));
    expect(pool(t)).toBe('GG');
  });

  it('Dragons: no mana', () => {
    const t = playTable({ hands: [[siege()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Front', word('Dragons'));
    const turn = t.sc.state.turn.number;
    advance(t, mainOf(0, turn));
    expect(pool(t)).toBe('');
  });
});

describe('"Whenever ~ or another Dragon you control enters, create a Treasure token."', () => {
  const hunter = (): CardSpec => read('Test Hunter', 'Legendary Creature — Dragon', '{4}{R}',
    'Flying\nWhenever Test Hunter or another Dragon you control enters, create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")\nChoose a Background (You can have a Background as a second commander.)', '3/4');
  const whelp = written('Test Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' });
  const ogre = written('Test Ogre', 'Creature — Ogre', '{R}', '', { pt: '2/2' });
  const theirs = written('Their Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' });

  it('reads all three lines; "Choose a Background" is a rule of deck construction', () => {
    const card = hunter();
    expect(card.extra.map((a) => explainAbility(a))).toStrictEqual(['Flying', 'Whenever ~ or another Dragon you control enters, create a Treasure token.', 'Choose a Background']);
    expect(card.extra[2]).toMatchObject({ kind: 'deckRule', rule: 'chooseBackground' });
  });

  it('one Treasure when it enters, one for each other Dragon of yours, none for another creature or an opponent\'s Dragon', () => {
    const t = playTable({ hands: [[hunter(), whelp, ogre], [theirs]] });
    t.cast(0, 'Test Hunter');
    expect(tokens(t, 'Treasure')).toBe(1);
    t.cast(0, 'Test Ogre');
    expect(tokens(t, 'Treasure')).toBe(1);
    t.cast(0, 'Test Whelp');
    expect(tokens(t, 'Treasure')).toBe(2);
    t.d.pass(0);
    t.settle();
    expect(tokens(t, 'Treasure')).toBe(2);
  });

  it('a Dragon that enters at the same time as it is seen too', () => {
    const rally = written('Test Rally', 'Sorcery', '{W}', 'Return all creature cards from your graveyard to the battlefield.');
    // Whichever of them the move takes first: they enter at once (CR 603.6a).
    for (const buried of [[hunter(), whelp, ogre], [whelp, ogre, hunter()]]) {
      const t = playTable({ hands: [[rally], []], graveyards: [buried, []] });
      t.cast(0, 'Test Rally', both());
      expect(tokens(t, 'Treasure')).toBe(2);
    }
  });
});
