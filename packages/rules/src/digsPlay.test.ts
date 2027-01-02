// "Look at the top ... cards; you may reveal ... from among them ..." in its wider wordings, read and
// played (CR 701.20, 608.2c, 608.2d): cards of unlike kinds, up to two, one of each of several kinds,
// an amount of cards, and what follows when nothing was put into the hand.
import { describe, expect, it } from 'vitest';
import { countersOf, pick, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const creature = (name: string, types = 'Bear', pt = '2/2', text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + types, '{G}', text, pt);
const sorcery = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', text);
const land = basic('Forest');
const isle = basic('Island');
const cub = creature('Test Cub');
const turtle = creature('Test Turtle', 'Turtle');
const elder = readCard('Test Elder', 'Legendary Creature — Turtle', '{G}', '', '2/2');
const REST = 'Put the rest on the bottom of your library in a random order.';

const reads = (text: string): readonly string[] => readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '1/1' }));
const cast = (text: string, library: ReturnType<typeof readCard>[], choose?: Chooser): PlayTable => {
  const t = playTable({ hands: [[sorcery('Test Survey', text)], []], libraries: [library, [land, land]] });
  if (choose) t.cast(0, 'Test Survey', choose); else t.cast(0, 'Test Survey');
  return t;
};
const hand = (t: PlayTable): string[] => t.names(t.hand(0)).sort();

describe('read whole', () => {
  it.each([
    `When ~ enters, look at the top five cards of your library. You may reveal a land or legendary Turtle card from among them and put it into your hand. ${REST}`,
    `When ~ enters, look at the top five cards of your library. You may reveal a Knight, Aura, Equipment, or legendary artifact card from among them and put it into your hand. ${REST}`,
    `When ~ enters, look at the top five cards of your library. You may reveal up to two creature cards from among them and put them into your hand. ${REST}`,
    `When ~ enters, look at the top five cards of your library. You may reveal any number of artifact cards from among them and put the revealed cards into your hand. ${REST}`,
    `When ~ enters, look at the top five cards of your library. You may reveal a creature card and/or a land card from among them and put those cards into your hand. ${REST}`,
    `Whenever ~ deals combat damage to a player, reveal that many cards from the top of your library. Put any number of Turtle creature cards from among them onto the battlefield and the rest on the bottom of your library in a random order.`,
    `When ~ enters, look at the top X cards of your library, where X is the number of Forests you control. You may reveal a creature card from among them and put it into your hand. ${REST}`,
    `When ~ enters, look at the top five cards of your library. You may reveal a creature card from among them and put it into your hand. ${REST} If you didn't put a card into your hand this way, you gain 4 life.`,
  ])('%s', (text) => {
    expect(reads(text).every((c) => c === 'understood')).toBe(true);
  });

  it.each([
    // Nothing was put into a hand by what comes before.
    "When ~ enters, scry 2. If you didn't put a card into your hand this way, you gain 4 life.",
    // Whose cards: a library card is nobody's to control.
    `When ~ enters, look at the top five cards of your library. You may reveal a land or creature you control card from among them and put it into your hand. ${REST}`,
    // The rest would go where the chosen ones go.
    'When ~ enters, look at the top five cards of your library. You may reveal up to two creature cards from among them and put them into your hand. Put the rest into your hand.',
    // One of each, but nothing says that taking them is a choice.
    `When ~ enters, look at the top five cards of your library. Put a creature card and/or a land card from among them into your hand. ${REST}`,
  ])('left by hand: %s', (text) => {
    expect(reads(text)).not.toContain('understood');
  });
});

describe('played', () => {
  it('cards of unlike kinds: the adjective belongs to its own kind only', () => {
    const text = `Look at the top four cards of your library. You may reveal a land or legendary Turtle card from among them and put it into your hand. ${REST}`;
    expect(hand(cast(text, [turtle, elder, cub, land, isle], pick('Test Elder')))).toEqual(['Test Elder']);
    let offered: string[] = [];
    const t = playTable({ hands: [[sorcery('Test Survey', text)], []], libraries: [[turtle, elder, cub, land, isle], [land]] });
    t.cast(0, 'Test Survey', (p) => { if (p.body.k === 'chooseObjects') offered = t.names(p.body.from).sort(); return undefined; });
    expect(offered).toEqual(['Forest', 'Test Elder']);
  });

  it('up to two of them', () => {
    const t = cast(`Look at the top four cards of your library. You may reveal up to two creature cards from among them and put them into your hand. ${REST}`, [turtle, elder, cub, land, isle], pick('Test Turtle', 'Test Cub'));
    expect(hand(t)).toEqual(['Test Cub', 'Test Turtle']);
  });

  it('one of each kind: a second card of the same kind stays', () => {
    const text = `Look at the top four cards of your library. You may reveal a creature card and/or a land card from among them and put those cards into your hand. ${REST}`;
    expect(hand(cast(text, [turtle, cub, land, isle, isle], pick('Test Turtle', 'Forest')))).toEqual(['Forest', 'Test Turtle']);
    expect(hand(cast(text, [turtle, cub, land, isle, isle], pick('Test Turtle', 'Test Cub')))).toEqual(['Test Turtle']);
  });

  it('one of each kind: a card that fits both leaves room for the other', () => {
    const both = readCard('Test Grove', 'Land Creature — Dryad', '', '', '1/1');
    const text = `Look at the top four cards of your library. You may reveal a creature card and/or a land card from among them and put those cards into your hand. ${REST}`;
    expect(hand(cast(text, [both, cub, isle, isle, isle], pick('Test Grove', 'Test Cub')))).toEqual(['Test Cub', 'Test Grove']);
  });

  it('an amount of cards, counted as it resolves', () => {
    const text = `Look at the top X cards of your library, where X is the number of Forests you control. You may reveal a creature card from among them and put it into your hand. ${REST}`;
    for (const [forests, offered] of [[2, []], [3, ['Test Cub']]] as const) {
      let seen: string[] = [];
      const t = playTable({ hands: [[sorcery('Test Survey', text)], []], battlefield: [Array.from({ length: forests }, () => land), []], libraries: [[isle, isle, cub, isle], [land]] });
      t.cast(0, 'Test Survey', (p) => { if (p.body.k === 'chooseObjects') seen = t.names(p.body.from); return undefined; });
      expect(seen).toEqual(offered);
    }
  });

  it("\"if you didn't put a card into your hand this way\": either side of it", () => {
    const text = `Look at the top two cards of your library. You may reveal a creature card from among them and put it into your hand. ${REST} If you didn't put a card into your hand this way, you gain 4 life.`;
    expect(cast(text, [cub, isle, isle], pick('Test Cub')).life(0)).toBe(40);
    expect(cast(text, [cub, isle, isle], pick()).life(0)).toBe(44);
    expect(cast(text, [isle, isle, isle]).life(0)).toBe(44);
  });

  it('... and of a kind of card', () => {
    const scout = creature('Test Scout', 'Elf', '1/1', 'When ~ enters, reveal the top two cards of your library. Put one of them into your hand and the other into your graveyard. If you put an artifact card into your hand this way, put a +1/+1 counter on ~.');
    const rock = readCard('Test Rock', 'Artifact', '{1}', '');
    for (const [take, n] of [['Test Rock', 1], ['Island', 0]] as const) {
      const t = playTable({ hands: [[scout], []], libraries: [[rock, isle, isle], [land]] });
      t.cast(0, 'Test Scout', pick(take));
      expect(hand(t)).toEqual([take]);
      expect(countersOf(t, 'Test Scout')).toBe(n);
    }
  });
});
