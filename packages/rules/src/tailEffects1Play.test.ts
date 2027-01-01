// Wordings one to four cards print: read, and one game with an invented card for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Step } from './state.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { countersOf, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const cow = creature('Test Cow', '{G}', 3, 3);
const until = (t: PlayTable, step: Step): void => { const n = t.sc.state.turn.number; advance(t, (x) => x.turn.step === step && (step === 'end' || x.turn.number > n)); t.settle(); };
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{B}', text);

describe('read', () => {
  it.each([
    'Regenerate target creature. You gain control of that creature if it regenerates this way.',
    "Each opponent discards two cards. For each opponent who didn't discard two nonland cards this way, you draw a card.",
    'Destroy X target artifacts. ~ deals damage to each player equal to the number of artifacts they controlled that were put into a graveyard this way.',
    'Destroy X target Mountains. ~ deals damage to each creature and each player equal to the number of Mountains put into a graveyard this way.',
    'Put a +1/+1 counter on target creature. For each creature card in your graveyard, put a +1/+1 counter on each creature you control.',
    "Target creature's controller sacrifices it, then that player creates a 5/5 red Dragon creature token with flying.",
    'Exile target creature and all other creatures its controller controls with the same name as that creature. That player investigates for each nontoken creature exiled this way.',
    "Reveal the top card of target opponent's library. If it's a land, you gain 1 life. Then that player shuffles.",
    'Target opponent loses 2 life, then reveals a card at random from their hand.',
    "Reveal the top three cards of your library. Target opponent may choose to put those cards into your hand. If they don't, put those cards into your graveyard and draw five cards.",
    'Draw three cards. Then if any player pays {2}, discard three cards.',
    'Unless an opponent pays {2}, gain control of target artifact.',
    'Unless target player pays {3}, that player loses 5 life and you gain 5 life.',
    'Discard X cards, then return a card from your graveyard to your hand for each card discarded this way.',
    'Tap X target creatures. ~ deals 2 damage to each of those creatures with flying.',
    "Up to three target creatures can't block this turn. Destroy any of them that are Walls.",
    'Shuffle your library, then mill four cards. Put each creature card milled this way onto the battlefield.',
    'You may tap any number of untapped Vampire creatures you control. If you do, put a +1/+1 counter on each of those Vampires.',
    "Reveal the top three cards of your library and put one of them into your hand. You gain life equal to that card's mana value. Put all other cards revealed this way into your graveyard.",
    "Put up to four target basic land cards from a player's graveyard on top of their library in any order. That player draws a card at the beginning of the next turn's upkeep.",
    'Search your library for a land card of each basic land type, put those cards onto the battlefield, then shuffle.',
    'If you control seven or more lands and/or Treefolk, draw a card.',
    'When you next cast an instant or sorcery spell this turn, copy that spell an additional time. You may choose new targets for the copy.',
    'Target creature gains flying until end of turn. Flip a coin at the beginning of the next end step. If you lose the flip, sacrifice that creature.',
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{X}', text))).toEqual(['understood']));
  it.each([
    '{1}, Remove X ki counters from ~: For each counter removed, ~ gets +2/+0 until end of turn.',
    '{1}, {T}: Target player draws a card, then discards a card. If that player discards an artifact card this way, untap ~.',
    "{3}, {T}, Sacrifice a creature: Reveal a number of cards from the top of your library equal to the sacrificed creature's power. Put one into your hand and exile the rest.",
    '{2}: ~ and each other creature with the same name as it get +3/+3 until end of turn.',
    '{2}: Whenever target creature deals damage this turn, you gain that much life.',
    "{6}, Exile ~: Create a 5/5 blue Dragon creature token. Return ~ to the battlefield under its owner's control when that token dies.",
    '{2}, {T}, Sacrifice ~: Destroy all enchantments of the color of your choice.',
    "{T}: Exchange control of two target nonlegendary creatures. You can't activate this ability during combat.",
    "{3}, {T}, Tap an untapped creature you control: ~ deals damage equal to the tapped creature's power to target attacking or blocking creature with flying.",
  ])('%s', (text) => expect(readings(written('Test Host', 'Artifact Creature — Golem', '{1}', text, { pt: '1/1' }))).toEqual(['understood']));
});

describe('one regeneration shield (CR 701.19a, 603.7c)', () => {
  it('what follows "when it regenerates this way" happens once, for that shield', () => {
    const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{3}', '{0}: Regenerate this creature. When it regenerates this way, put a +1/+1 counter on it.', '3/3');
    const [wrath, again] = ['Test Spell', 'Test Spell 2'].map((name) => readCard(name, 'Sorcery', '{B}', 'Destroy all creatures.'));
    const t = playedWhole({ battlefield: [[golem], []], hands: [[wrath!, again!], []], libraries: [deck, deck] });
    t.activate(0, 'Test Golem', 0);
    t.activate(0, 'Test Golem', 0);
    t.cast(0, 'Test Spell');
    expect(countersOf(t, 'Test Golem')).toBe(1);
    t.cast(0, 'Test Spell 2');
    expect(countersOf(t, 'Test Golem')).toBe(2);
  });
  it('which of two that differ is used is asked; of two that come to the same it is not (CR 616.1)', () => {
    const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{3}', '{0}: Regenerate this creature. When it regenerates this way, put a +1/+1 counter on it.\n{0}: Regenerate this creature.', '3/3');
    const wrath = readCard('Test Spell', 'Sorcery', '{B}', 'Destroy all creatures.');
    for (const [uses, pick, asked, counters] of [[[0, 1], 0, 1, 1], [[0, 1], 1, 1, 0], [[0, 0], 0, 0, 1], [[1, 1], 0, 0, 0]] as const) {
      const t = playedWhole({ battlefield: [[golem], []], hands: [[wrath], []], libraries: [deck, deck] });
      for (const a of uses) t.activate(0, 'Test Golem', a);
      let n = 0;
      t.cast(0, 'Test Spell', (p, x) => (p.body.k === 'replacement' ? (n++, { k: 'replacement', choice: pick }) : say(true)(p, x)));
      expect([n, t.sc.find('Test Golem').zone, countersOf(t, 'Test Golem')]).toStrictEqual([asked, 'battlefield', counters]);
    }
  });
});

describe('what each player did this way (CR 608.2h)', () => {
  it('who did not discard a creature card', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell("Each player discards a card. Then each player who didn't discard a creature card this way loses 4 life."), ant], [basic('Forest')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 36]);
  });
  it('"3 minus the number of cards they discarded this way"', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Each player may discard up to three cards. ~ deals damage to each player equal to 3 minus the number of cards they discarded this way.')], [ant, cow]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', say(true));
    expect(t.life(0)).toBe(37);
    expect(t.life(1)).toBe(37 + 2 - t.hand(1).length);
  });
  it('"for each card less than two a player draws this way"', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Each player may draw up to two cards. For each card less than two a player draws this way, that player gains 2 life.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([0, 1].map((s) => t.life(s as 0 | 1) + 2 * t.hand(s as 0 | 1).length)).toStrictEqual([44, 44]);
  });
});

it('the creature tapped to pay (CR 608.2h)', () => {
  const ram = readCard('Test Ram', 'Creature — Sheep', '{3}', 'Tap an untapped creature you control other than ~: ~ gets +X/+0 until end of turn, where X is the power of the creature tapped this way.', '1/4');
  const t = playedWhole({ battlefield: [[ram, cow], []], libraries: [deck, deck] });
  t.activate(0, 'Test Ram', 0);
  expect(chars(t.sc.state, t.sc.lib, t.sc.find('Test Ram').id).power).toBe(4);
});

it('"if you do" and a flip asked at the next end step (CR 603.7)', () => {
  const t = playedWhole({ battlefield: [[], [cow]], hands: [[spell('Untap target creature and gain control of it. At the beginning of the next end step, sacrifice it. If you do, you gain life equal to its toughness.')], []], libraries: [deck, deck] });
  t.cast(0, 'Test Spell');
  expect(t.life(0)).toBe(40);
  until(t, 'end');
  expect([t.life(0), t.sc.find('Test Cow').zone]).toStrictEqual([43, 'graveyard']);
});

it('a card shuffled away, and the same for an empty hand', () => {
  const words = "Shuffle a card from your hand into your library. If you do, draw two cards at the beginning of the next turn's upkeep.";
  for (const more of [[ant], []]) {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell(words), ...more], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    until(t, 'main1');
    expect(t.hand(0).length).toBe(more.length * 2);
  }
});

it('as many cards back as were discarded', () => {
  const t = playedWhole({ battlefield: [[], []], hands: [[readCard('Test Spell', 'Sorcery', '{X}{B}', 'Discard X cards, then return a card from your graveyard to your hand for each card discarded this way.'), ant], []], graveyards: [[cow, cow], []], libraries: [deck, deck] });
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'x' ? { k: 'x', x: 1 } : undefined));
  expect([t.hand(0).length, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([1, 3]);
});
