// More of what an ability can ask of the turn so far (turnFacts.ts, CR 608.2h): what went to a hand, to exile or anywhere from
// the battlefield, damage on one permanent, lands and spells from elsewhere than a hand, counters put on creatures, and which
// creature came last turn. Each card is played where its condition holds and where it does not.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, countersOf, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string): CardSpec => written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {});
const spell = (name: string, text: string): CardSpec => written(name, 'Instant', '{0}', text);
const elk = creature('Test Elk', '{G}', 2, 4);
const ram = creature('Test Ram', '{G}', 2, 4);
const libraries = [wood('A'), wood('B')];
const atEnd = (cond: string, pt?: string): CardSpec => host('At the beginning of each end step, if ' + cond + ', you gain 1 life.', pt);
/** On to the end step of this turn and through what triggers there. */
function toEnd(t: PlayTable, choose = say(true)): void {
  const turn = t.sc.state.turn.number;
  for (let i = 0; i < 60 && t.sc.state.turn.number === turn; i++) { t.settle(choose); if (t.sc.state.turn.step === 'end' || t.sc.state.turn.priority === null) return; t.d.pass(t.sc.state.turn.priority); }
}
const table = (mine: CardSpec[], theirs: CardSpec[], hand: CardSpec[], more: Parameters<typeof playedWhole>[0] = {}): PlayTable =>
  playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries, turn: { active: 0, step: 'main2', priority: 0 }, ...more });

describe('read and said', () => {
  it.each([
    [atEnd('no permanents left the battlefield this turn'), /if no permanents left the battlefield this turn/],
    [atEnd('a permanent was put into your hand from the battlefield this turn'), /if a permanent was put into your hand from the battlefield this turn/],
    [atEnd("you didn't play a card from exile this turn"), /if you haven't played a card from exile this turn/],
    [atEnd('a player was dealt combat damage by a Zombie this turn'), /a player was dealt combat damage by a Zombie this turn/],
    [atEnd("~ didn't enter this turn"), /if ~ didn't enter this turn/],
    [host('At the beginning of each end step, you gain 1 life for each opponent who drew two or more cards this turn.'), /for each opponent who drew 2 or more cards this turn/],
    [host('At the beginning of your end step, put a +1/+1 counter on each creature that attacked this turn.'), /on each creature that attacked this turn/],
    [host("At the beginning of each player's end step, ~ deals damage to that player equal to the number of creatures that player controls that didn't attack this turn."), /creature that player controls that didn't attack this turn/],
  ])('%#', (card, want) => { expect(readings(card)).toEqual(['understood']); expect(explainAbility(card.extra[0]!)).toMatch(want); });
  it.each([
    // "It" is what the event was about, not the source.
    'Whenever another creature dies, if 4 or more damage was dealt to it this turn, draw a card.',
    'At the beginning of each end step, if a -1/-1 counter was put on a permanent under your control this turn, draw a card.',
    'At the beginning of each end step, if you had another artifact enter under your control last turn, draw a card.',
  ])('not read: %s', (text) => expect(readings(host(text))).not.toEqual(['understood']));
});

describe('conditions at the end step', () => {
  const bounce = spell('Test Recall', "Return target creature to its owner's hand.");
  const exile = spell('Test Banish', 'Exile target creature.');
  const bolt = spell('Test Bolt', '~ deals 2 damage to target creature.');
  const grow = spell('Test Grow', 'Put a +1/+1 counter on target creature.');
  const drain = spell('Test Drain', 'Target player loses 1 life.');
  const at = (who: string | number) => aimAt([who]);
  it.each<[string, string, CardSpec, string | number, number]>([
    ['nothing left', 'no permanents left the battlefield this turn', grow, 'Test Elk', 1],
    ['one left', 'no permanents left the battlefield this turn', exile, 'Test Ram', 0],
    ['mine to my hand', 'a permanent was put into your hand from the battlefield this turn', bounce, 'Test Elk', 1],
    ['theirs to their hand', 'a permanent was returned to your hand from the battlefield this turn', bounce, 'Test Ram', 0],
    ['mine to exile', 'a permanent was put into your hand from the battlefield this turn', exile, 'Test Elk', 0],
    ['a counter on mine', 'a +1/+1 counter was put on a permanent under your control this turn', grow, 'Test Elk', 1],
    ['a counter on theirs', 'a +1/+1 counter was put on a permanent under your control this turn', grow, 'Test Ram', 0],
    ['they lost life', 'a player other than you lost life this turn', drain, 1, 1],
    ['I lost life', 'a player other than you lost life this turn', drain, 0, -1],
  ])('%s', (_name, cond, card, aim, gain) => {
    const t = table([atEnd(cond), elk], [ram], [card]);
    const life = t.life(0);
    t.cast(0, card.card.name, at(aim));
    toEnd(t);
    expect(t.life(0) - life).toBe(gain);
  });
  it('~ was dealt damage, and not when another was', () => {
    for (const [aim, gain] of [['Test Host', 1], ['Test Elk', 0]] as const) {
      const t = table([atEnd('~ was dealt damage this turn', '2/5'), elk], [], [bolt]);
      const life = t.life(0);
      t.cast(0, 'Test Bolt', at(aim)); toEnd(t);
      expect(t.life(0) - life).toBe(gain);
    }
  });
  it('~ dealt damage to another creature: not to a player, and not one that only was dealt damage', () => {
    for (const [blocks, gain] of [[[['Test Ram', 'Test Host']], 1], [[], 0]] as [[string, string][], number][]) {
      const t = playedWhole({ battlefield: [[atEnd('~ dealt damage to another creature this turn', '1/5')], [ram]], libraries });
      const life = t.life(0);
      fight(t, [['Test Host', 1]], blocks); toEnd(t);
      expect(t.life(0) - life).toBe(gain);
    }
  });
  it('~ attacked or blocked', () => {
    for (const attacks of [true, false]) {
      const t = playedWhole({ battlefield: [[atEnd('~ attacked or blocked this turn', '1/5'), elk], []], libraries });
      const life = t.life(0);
      fight(t, [[attacks ? 'Test Host' : 'Test Elk', 1]]); toEnd(t);
      expect(t.life(0) - life).toBe(attacks ? 1 : 0);
    }
  });
  it('comes back only if it dealt combat damage to a player before it died', () => {
    const rat = written('Test Rat', 'Creature \u{2014} Rat', '{1}', "When ~ dies, if it dealt combat damage to a player this turn, return it to the battlefield under its owner's control.\nWhen ~ dies, you gain 1 life. If ~ attacked or blocked this turn, you gain 1 life.", { pt: '2/2' });
    for (const [blocks, back] of [[[], true], [[['Test Ram', 'Test Rat']], false]] as [[string, string][], boolean][]) {
      const t = playedWhole({ battlefield: [[rat], [ram]], hands: [[spell('Test Doom', 'Destroy target creature.')], []], libraries });
      const life = t.life(0);
      fight(t, [['Test Rat', 1]], blocks);
      if (t.sc.find('Test Rat').zone === 'battlefield') t.cast(0, 'Test Doom', aimAt(['Test Rat']));
      expect([t.sc.find('Test Rat').zone, t.life(0) - life]).toEqual([back ? 'battlefield' : 'graveyard', 2]);
    }
  });
  it('a player was dealt combat damage by a creature of a kind', () => {
    const shambler = written('Test Shambler', 'Creature \u{2014} Zombie', '{1}', '', { pt: '1/1' });
    for (const [name, gain] of [['Test Shambler', 1], ['Test Elk', 0]] as const) {
      const t = playedWhole({ battlefield: [[atEnd('a player was dealt combat damage by a Zombie this turn'), shambler, elk], []], libraries });
      const life = t.life(0);
      fight(t, [[name, 1]]); toEnd(t);
      expect(t.life(0) - life).toBe(gain);
    }
  });
  it('a land or spell from elsewhere than the hand, a card from exile', () => {
    const open = spell('Test Opening', 'Exile the top card of your library. You may play it this turn.');
    for (const plays of [true, false]) {
      const t = table([host("At the beginning of your end step, if you've played a land or cast a spell this turn from anywhere other than your hand, you gain 1 life.\nAt the beginning of your end step, if you didn't play a card from exile this turn, you gain 10 life.")], [], [open, basic('Forest', 'H')]);
      const life = t.life(0);
      t.cast(0, 'Test Opening');
      const top = t.sc.state.zones.exile.find((id) => t.names([id])[0]?.startsWith('A')) ?? t.sc.state.zones.exile[0]!;
      t.d.act(0, { t: 'playLand', obj: plays ? top : t.sc.id('H'), face: 'front' }); t.settle();
      toEnd(t);
      expect(t.life(0) - life).toBe(plays ? 1 : 10);
    }
  });
  it('another creature came last turn: not ~ itself, and only the turn before this one', () => {
    for (const [name, gains] of [['Test Calf', [1, 0]], [null, [0, 0]]] as [string | null, number[]][]) {
      const keeper = written('Test Keeper', 'Creature \u{2014} Ox', '{0}', 'At the beginning of each upkeep, if you had another creature enter under your control last turn, you gain 1 life.', { pt: '1/1' });
      const t = table([], [], [keeper, written('Test Calf', 'Creature \u{2014} Ox', '{0}', '', { pt: '1/1' })]);
      t.cast(0, 'Test Keeper');
      if (name) t.cast(0, name);
      const got: number[] = [];
      for (let k = 0; k < 2; k++) { const life = t.life(0); const turn = t.sc.state.turn.number; for (let i = 0; i < 60 && !(t.sc.state.turn.number > turn && t.sc.state.turn.step === 'draw'); i++) { t.settle(); t.d.pass(t.sc.state.turn.priority!); } t.settle(); got.push(t.life(0) - life); }
      expect(got).toEqual(gains);
    }
  });
});

describe('amounts', () => {
  it('damage dealt to ~ before it died, all of it', () => {
    const colony = host('When ~ dies, you gain X life, where X is the amount of damage dealt to it this turn.\nWhen ~ dies, if 4 or more damage was dealt to it this turn, draw a card.', '1/4');
    const [one, two, doom] = [spell('Test Bolt', '~ deals 3 damage to target creature.'), spell('Test Spark', '~ deals 2 damage to target creature.'), spell('Test Doom', 'Destroy target creature.')];
    for (const [cards, gain, drawn] of [[[one, two], 5, 1], [[one, doom], 3, 0], [[doom], 0, 0]] as const) {
      const t = table([colony], [], [...cards]);
      const life = t.life(0);
      for (const c of cards) t.cast(0, c.card.name, aimAt(['Test Host']));
      expect([t.life(0) - life, t.hand(0).length]).toEqual([gain, drawn]);
    }
  });
  it('creatures that left the battlefield under my control, wherever they went', () => {
    const t = table([elk, creature('Test Yak', '{G}', 1, 1), creature('Test Cow', '{G}', 1, 1)], [ram], [
      spell('Test Banish', 'Exile target creature.'), spell('Test Doom', 'Destroy target creature.'), spell('Test Recall', "Return target creature to its owner's hand."), spell('Test Again', 'Exile target creature.'),
      written('Test Flank', 'Creature \u{2014} Cat', '{0}', 'When ~ enters, put a +1/+1 counter on ~ for each creature that left the battlefield under your control this turn.', { pt: '1/1' })]);
    t.cast(0, 'Test Banish', aimAt(['Test Elk'])); t.cast(0, 'Test Doom', aimAt(['Test Yak'])); t.cast(0, 'Test Recall', aimAt(['Test Cow'])); t.cast(0, 'Test Again', aimAt(['Test Ram']));
    t.cast(0, 'Test Flank');
    expect(countersOf(t, 'Test Flank')).toBe(3);
  });
  it('creatures exiled under an opponent\'s control', () => {
    const t = table([host('At the beginning of each end step, you gain X life, where X is the number of creatures that were exiled under your opponents\' control this turn.'), elk], [ram, creature('Test Yak', '{G}', 1, 1)], [
      spell('Test Banish', 'Exile target creature.'), spell('Test Doom', 'Destroy target creature.'), spell('Test Again', 'Exile target creature.')]);
    const life = t.life(0);
    t.cast(0, 'Test Banish', aimAt(['Test Elk'])); t.cast(0, 'Test Doom', aimAt(['Test Yak'])); t.cast(0, 'Test Again', aimAt(['Test Ram']));
    toEnd(t);
    expect(t.life(0) - life).toBe(1);
  });
  it('+1/+1 counters I put on my creatures, each of them', () => {
    const t = table([host("At the beginning of your end step, create a 1/1 green Insect creature token for each +1/+1 counter you've put on creatures under your control this turn."), elk], [ram], [
      spell('Test Grow', 'Put two +1/+1 counters on target creature.'), spell('Test Gift', 'Put three +1/+1 counters on target creature.')]);
    t.cast(0, 'Test Grow', aimAt(['Test Elk'])); t.cast(0, 'Test Gift', aimAt(['Test Ram'])); toEnd(t);
    expect(countNamed(t, 'Insect')).toBe(2);
  });
  it('only what attacked grows, only what did not is counted', () => {
    const t = playedWhole({ battlefield: [[host("At the beginning of your end step, put a +1/+1 counter on each creature that attacked this turn.\nAt the beginning of each player's end step, ~ deals damage to that player equal to the number of creatures that player controls that didn't attack this turn."), elk, ram, creature('Test Yak', '{G}', 1, 1)], [creature('Test Cow', '{G}', 1, 1)]], libraries });
    const life = t.life(0);
    fight(t, [['Test Elk', 1]]); toEnd(t);
    expect([countersOf(t, 'Test Elk'), countersOf(t, 'Test Ram'), t.life(0) - life]).toEqual([1, 0, -2]);
  });
  it('each opponent who drew two or more, each who had two or more lands enter', () => {
    const share = host("At the beginning of each end step, you gain 1 life for each opponent who drew two or more cards this turn.\nAt the beginning of each end step, you gain 10 life for each opponent who had two or more lands enter under their control this turn.");
    const two = spell('Test Study', 'Target player draws two cards.');
    const t = playedWhole({ players: 3, battlefield: [[share], [], []], hands: [[two, spell('Test Glance', 'Target player draws a card.')], [], []], libraries: [wood('A'), wood('B'), wood('C')], turn: { active: 0, step: 'main2', priority: 0 } });
    const life = t.life(0);
    t.cast(0, 'Test Study', aimAt([1])); t.cast(0, 'Test Glance', aimAt([2])); toEnd(t);
    expect(t.life(0) - life).toBe(1);
  });
  it('a second land of that player has one of theirs go back', () => {
    const riddle = host("Whenever a land an opponent controls enters, if that player had another land enter the battlefield under their control this turn, they return a land they control to its owner's hand.");
    const t = playedWhole({ battlefield: [[], [riddle]], hands: [[basic('Forest', 'H'), written('Test Ramp', 'Sorcery', '{0}', 'Search your library for a basic land card, put it onto the battlefield, then shuffle.')], []], libraries });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('H'), face: 'front' }); t.settle();
    expect(t.hand(0)).toHaveLength(1);
    t.cast(0, 'Test Ramp', both(pick('A3'), say(true)));
    expect([t.hand(0).length, t.sc.state.zones.battlefield.length]).toEqual([1, 2]);
  });
  it('its controller draws only when it had not been hurt', () => {
    const faithful = written('Test Faithful', 'Creature \u{2014} Elf', '{0}', "When ~ enters, destroy up to one other target creature. If that creature wasn't dealt damage this turn, its controller draws two cards.", { pt: '3/1' });
    for (const hurt of [true, false]) {
      const t = table([], [ram], [faithful, spell('Test Bolt', '~ deals 2 damage to target creature.')]);
      if (hurt) t.cast(0, 'Test Bolt', aimAt(['Test Ram']));
      t.cast(0, 'Test Faithful', aimAt(['Test Ram']));
      expect([t.sc.state.zones.graveyard[1]!.length, t.hand(1).length]).toEqual([1, hurt ? 0 : 2]);
    }
  });
});
