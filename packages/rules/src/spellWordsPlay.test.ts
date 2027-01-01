// What spells say in other words (text/sameWordsSpells.ts): each wording reads as the plain one beside it.
import { describe, expect, it } from 'vitest';
import { charsOnBoard } from './rules.js';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';

/** What was read, without the words it was read from. */
const meant = (card: ReturnType<typeof readCard>): unknown => JSON.parse(JSON.stringify(card.extra, (k, v: unknown) => (k === 'span' ? undefined : v)));
const spell = (text: string) => readCard('Test Word', 'Instant', '{0}', text);
const says = (pairs: [string, string][]) => { for (const [said, plain] of pairs) expect(meant(spell(said)), said).toStrictEqual(meant(spell(plain))); };
const cub = readCard('Cub', 'Creature — Bear', '{0}', '', '2/2');
const mole = readCard('Mole', 'Creature — Mole', '{0}', '', '1/1');

describe('the same in other words', () => {
  it('one thing or another, and for whom', () => says([
    ['Choose target spell or permanent that\'s red or green. Its owner puts it on their choice of the top or bottom of their library.', 'The owner of target spell or permanent that\'s red or green puts it on their choice of the top or bottom of their library.'],
    ['Counter target spell unless its controller pays {1}. That player discards a card.', 'Counter target spell unless its controller pays {1}. Its controller discards a card.'],
    ['Destroy all blocking creatures and all blocked creatures.', 'Destroy all blocking creatures. Destroy all blocked creatures.'],
    ['Each opponent chooses a creature they control. Tap and goad the chosen creatures.', 'Each opponent chooses a creature they control. Tap those creatures. Goad those creatures.'],
    ['Destroy target black or red creature that\'s attacking or blocking.', 'Destroy target attacking or blocking creature that\'s black or red.'],
  ]));
  it('each of several kinds', () => says([
    ['Return a creature card and a land card from your graveyard to your hand.', 'Return a creature card from your graveyard to your hand. Return a land card from your graveyard to your hand.'],
    ['Return a Pirate card from your graveyard to your hand, then do the same for Vampire, Dinosaur, and Merfolk.', 'Return a Pirate card from your graveyard to your hand. Return a Vampire card from your graveyard to your hand. Return a Dinosaur card from your graveyard to your hand. Return a Merfolk card from your graveyard to your hand.'],
    ['Search your library for an instant card with mana value 3, reveal it, and put it into your hand. Then repeat this process for instant cards with mana values 2 and 1. Then shuffle.', 'Search your library for an instant card with mana value 3, an instant card with mana value 2, and an instant card with mana value 1, reveal them, put them into your hand, then shuffle.'],
  ]));
  it('amounts, and what was just spoken of', () => says([
    ['Test Word deals 1 damage to each nonblack creature and an additional 1 damage to each green creature.', 'Test Word deals 1 damage to each nonblack creature. Test Word deals 1 damage to each green creature.'],
    ['Green creatures and white creatures can\'t block this turn.', 'Creatures that are green or white can\'t block this turn.'],
    ['If target creature has toughness 5 or greater, it gets +4/-4 until end of turn.', 'Choose target creature. If that creature has toughness 5 or greater, it gets +4/-4 until end of turn.'],
    ['Test Word deals 2 damage to each opponent. Those players each discard two cards at random.', 'Test Word deals 2 damage to each opponent. Each opponent discards two cards at random.'],
  ]));
  it('a creature card and a land card come back', () => {
    const wood = readCard('Wood', 'Land — Forest', '', '');
    const t = playedWhole({ hands: [[spell('Return a creature card and a land card from your graveyard to your hand.')], []], graveyards: [[cub, wood], []] });
    t.cast(0, 'Test Word');
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Cub', 'Wood']);
  });
  it('more for those with less toughness, and nothing for the others', () => {
    const t = playedWhole({ hands: [[spell('If target creature has toughness 2 or greater, it gets -2/-2 until end of turn.')], []], battlefield: [[mole], [cub]] });
    t.cast(0, 'Test Word', aimAt(['Mole']));
    expect(t.sc.find('Mole').zone).toBe('battlefield');
  });
});

const veil = (name: string, text: string, kind = 'Artifact') => readCard(name, kind, '{0}', text, /Creature/.test(kind) ? '1/1' : undefined);
const same = (pairs: [string, string][]) => { for (const [said, plain] of pairs) expect(meant(veil('Test Word', said, 'Creature — Mole')), said).toStrictEqual(meant(veil('Test Word', plain, 'Creature — Mole'))); };

describe('abilities in other words', () => {
  it('read as the plain ones', () => same([
    ['{B}: Destroy target creature this creature is blocking.', '{B}: Destroy target creature blocked by this creature.'],
    ['{T}: Target creature you control can\'t be blocked this turn. Destroy it and this creature at end of combat.', '{T}: Target creature you control can\'t be blocked this turn. Destroy it at end of combat. Destroy this creature at end of combat.'],
    ['{T}: Choose a color of a card in your graveyard. Add one mana of that color.', '{T}: Add one mana of any color among cards in your graveyard.'],
    ['{R}: Red creatures and white creatures you control gain first strike until end of turn.', '{R}: Creatures you control that are red or white gain first strike until end of turn.'],
    ['{R}: Prevent all combat damage blue creatures and black creatures would deal this turn.', '{R}: Prevent all combat damage that would be dealt by creatures that are blue or black this turn.'],
    ['{T}: Put target permanent you own on the bottom of your library.', '{T}: Put target permanent you own on the bottom of its owner\'s library.'],
    ['{T}: This creature deals 2 damage to any target and doesn\'t untap during your next untap step.', '{T}: This creature deals 2 damage to any target. It doesn\'t untap during your next untap step.'],
    ['{U}: This creature loses defender and gains "This creature can\'t be blocked."', '{U}: This creature loses defender. It gains "This creature can\'t be blocked."'],
    ['{B}: Target player who lost life this turn loses 1 life.', '{B}: Choose target player who lost life this turn. That player loses 1 life.'],
  ]));
});

describe('a target with all that is attached to it (CR 301.5)', () => {
  const on = (text: string) => {
    const t = playedWhole({ hands: [[spell(text)], []], battlefield: [[cub, mole, veil('Blade', 'Equipped creature gets +1/+1.\nEquip {0}', 'Artifact — Equipment'), veil('Spare', 'Equipped creature gets +1/+1.\nEquip {0}', 'Artifact — Equipment')], []] });
    t.sc.find('Blade').attachedTo = { obj: t.sc.id('Cub') };
    t.sc.find('Spare').attachedTo = { obj: t.sc.id('Mole') };
    t.cast(0, 'Test Word', aimAt(['Cub']));
    return ['Cub', 'Mole', 'Blade', 'Spare'].map((n) => t.sc.find(n).zone);
  };
  it('goes with it, and nothing else does', () => {
    expect(on('Destroy target creature and all Equipment attached to it.')).toStrictEqual(['graveyard', 'battlefield', 'graveyard', 'battlefield']);
    expect(on('Exile any number of target creatures and all Equipment attached to them.')).toStrictEqual(['exile', 'battlefield', 'exile', 'battlefield']);
  });
  it('as many as died', () => {
    const t = playedWhole({ hands: [[spell('Destroy all creatures. You lose 2 life for each creature that died this way.')], []], battlefield: [[mole], [cub]] });
    const before = t.life(0);
    t.cast(0, 'Test Word');
    expect(before - t.life(0)).toBe(4);
  });
});

describe('a player of whom something must be true (CR 115.1)', () => {
  const keeper = veil('Keeper', '{T}: Choose target opponent who has more life than you do as you activate this ability. Keeper deals 2 damage to that player.');
  const hit = (lives: number[]) => { const t = playedWhole({ battlefield: [[keeper], []] }); lives.forEach((life, k) => { const p = t.sc.state.players[k]; if (p) p.life = life; }); t.activate(0, 'Keeper', 0, aimAt([1])); return t.life(1); };
  it('may be chosen where it is, and not where it is not', () => {
    expect(hit([10, 20])).toBe(18);
    expect(() => hit([20, 10])).toThrow();
  });
  it('the fourth activation in a turn is one too many', () => {
    const whelp = veil('Whelp', '{0}: This creature gets +1/+0 until end of turn. If this ability has been activated four or more times this turn, sacrifice this creature at the beginning of the next end step.', 'Creature — Bear');
    const left = (times: number) => { const t = playedWhole({ battlefield: [[whelp], []] }); for (let k = 0; k < times; k++) t.activate(0, 'Whelp', 0); return t.sc.state.delayed.length; };
    expect([left(3), left(4)]).toStrictEqual([0, 1]);
  });
  it('the creature helped is gone, and so is the helper', () => {
    const guard = veil('Guard', '{T}: Target creature gets +2/+2 until end of turn. When that creature leaves the battlefield this turn, sacrifice this creature.', 'Creature — Bear');
    const t = playedWhole({ hands: [[spell('Exile target creature.')], []], battlefield: [[guard, cub], []] });
    t.activate(0, 'Guard', 0, aimAt(['Cub']));
    t.cast(0, 'Test Word', aimAt(['Cub']));
    expect(t.sc.find('Guard').zone).toBe('graveyard');
  });
  it('its own card goes into the library from the graveyard', () => {
    const worm = veil('Worm', '{0}: Put this card from your graveyard into your library third from the top.', 'Creature — Bear');
    const t = playedWhole({ graveyards: [[worm], []], libraries: [[cub, cub, cub, cub], []] });
    t.activate(0, 'Worm', 0);
    expect(t.names(t.sc.state.zones.library[0] ?? []).indexOf('Worm')).toBe(2);
  });
  it('the color is its controller\'s to choose', () => {
    const t = playedWhole({ hands: [[spell('Target creature gains protection from the color of its controller\'s choice until end of turn.')], []], battlefield: [[], [cub]] });
    let asked: number | null = null;
    t.cast(0, 'Test Word', both(aimAt(['Cub']), (p) => { if (p.body.k === 'chooseType') asked = p.seat; return undefined; }));
    expect(asked).toBe(1);
  });
});

describe('zones exchanged, a shield divided, a token as big as what died', () => {
  it('the hand and the graveyard change places (CR 701.12f)', () => {
    const t = playedWhole({ hands: [[spell('Exchange your hand and graveyard.'), cub], []], graveyards: [[mole, mole], []] });
    t.cast(0, 'Test Word');
    expect([t.names(t.hand(0)), t.names(t.sc.state.zones.graveyard[0] ?? []).includes('Cub')]).toStrictEqual([['Mole', 'Mole'], true]);
  });
  it('each target has its own share of the shield (CR 601.2d, 615.7)', () => {
    const t = playedWhole({ hands: [[spell('Prevent the next 4 damage that would be dealt this turn to any number of targets, divided as you choose.'), readCard('Bolt', 'Instant', '{0}', 'Bolt deals 3 damage to each creature and each player.')], []], battlefield: [[cub], []] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Word', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Cub') }, { player: 0 }]] } : p.body.k === 'divide' ? { k: 'divide', amounts: [3, 1] } : undefined));
    t.cast(0, 'Bolt');
    expect([t.sc.find('Cub').damage, before[0]! - t.life(0), before[1]! - t.life(1)]).toStrictEqual([0, 2, 3]);
  });
  it('the token is as big as the creature was', () => {
    const t = playedWhole({ hands: [[spell("Destroy target creature. Create a black Spirit creature token. Its power is equal to that creature's power and its toughness is equal to that creature's toughness.")], []], battlefield: [[], [readCard('Long', 'Creature — Snake', '{0}', '', '3/5')]] });
    t.cast(0, 'Test Word', aimAt(['Long']));
    const token = charsOnBoard(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0] as string);
    expect([token.power, token.toughness]).toStrictEqual([3, 5]);
  });
  it('the graveyard of who controlled it, and no other', () => {
    const t = playedWhole({ hands: [[spell("Destroy target creature. Exile its controller's graveyard.")], []], battlefield: [[], [cub]], graveyards: [[mole], [mole]] });
    t.cast(0, 'Test Word', aimAt(['Cub']));
    expect([t.sc.state.zones.graveyard[0]?.length, t.sc.state.zones.graveyard[1]?.length]).toStrictEqual([2, 0]);
  });
  it('who started, and who did not (CR 103.1)', () => {
    const got = (who: 0 | 1) => { const t = playedWhole({ hands: [[spell("If you weren't the starting player, you gain 3 life.")], []] }); t.sc.state.turn.startingPlayer = who; const before = t.life(0); t.cast(0, 'Test Word'); return t.life(0) - before; };
    expect([got(0), got(1)]).toStrictEqual([0, 3]);
  });
  it('a card of the hand goes back, and the top of each library is seen', () => {
    const t = playedWhole({ hands: [[spell("Look at the top card of each player's library. Shuffle a card from your hand into your library."), cub], []], libraries: [[mole], [mole]] });
    t.cast(0, 'Test Word');
    expect([t.hand(0).length, t.sc.state.zones.library[0]?.length]).toStrictEqual([0, 2]);
  });
  it('the same in other words, of spells', () => says([
    ['Choose any target. Draw three cards, then discard a card. Test Word deals damage equal to the discarded card\'s mana value to that permanent or player.', 'Draw three cards, then discard a card. Test Word deals damage equal to the discarded card\'s mana value to any target.'],
    ['Destroy target creature. If it wasn\'t attacking, its controller draws a card.', 'Destroy target creature. If it isn\'t attacking, its controller draws a card.'],
    ['Discard two cards, then return a card from your graveyard to your hand for each card discarded this way.', 'Discard two cards, then return X cards from your graveyard to your hand, where X is the number of cards discarded this way.'],
  ]));
});
