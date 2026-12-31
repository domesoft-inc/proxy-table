// Played: things put onto the battlefield attacking (CR 508.4). They were never declared, attack the
// player the instruction names or the one their controller chooses, and outside a combat only enter.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { compileText } from './text/compile.js';
import { aimAt, fight, pick, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const both = (...cs: Chooser[]): Chooser => (p, t) => cs.reduce<ReturnType<Chooser>>((a, c) => a ?? c(p, t), undefined);
const man = (name: string, pt: string, text = '', type = 'Human'): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
/** Three players; seat 0 has the cards, and nobody blocks. */
const table = (field: ReturnType<typeof readCard>[], more: { hand?: ReturnType<typeof readCard>[]; library?: ReturnType<typeof readCard>[] } = {}): PlayTable =>
  playTable({ players: 3, battlefield: [field, [], []], hands: [more.hand ?? [], [], []], libraries: [more.library ?? [], [], []] });

describe('what is read, and what is not', () => {
  const read = (text: string): string[] => readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }));
  it.each([
    "Whenever ~ attacks, create a 2/2 white Knight creature token with vigilance that's attacking.",
    'Whenever ~ attacks, populate. The token enters tapped and attacking.',
    'Whenever ~ attacks, create Mossy, a legendary 2/1 red Monkey creature token. Mossy enters tapped and attacking.',
    'Whenever you attack with one or more Goblins and/or Orcs, create that many 1/1 red Goblin creature tokens that are tapped and attacking.',
    'Whenever ~ attacks, you may put a creature card with lesser power from your hand onto the battlefield tapped and attacking.',
  ])('%s', (text) => { expect(read(text)).toStrictEqual(['understood']); });
  it.each([
    // One of a group declared together is not known by "it"; the last two say more than is read.
    'Whenever you attack with two or more creatures, put a +1/+1 counter on it.',
    'Whenever you attack with two or more creatures, that creature gains flying until end of turn.',
    'Whenever ~ attacks, create a 1/1 red Goblin creature token. Others enter tapped and attacking.',
    "Whenever ~ attacks, create a token that's a copy of target creature you control, except it's a 3/3 black Wraith artifact.",
  ])('left by hand: %s', (text) => { expect(read(text)).not.toContain('understood'); });
});

describe('whom it attacks', () => {
  it('"that player" is the one attacked, once for each player attacked, and nothing is asked', () => {
    const t = table([man('Test Captain', '1/1', "Whenever you attack a player, create a 3/3 red Giant creature token that's tapped and attacking that player."), man('Test Ally', '1/1')]);
    fight(t, [['Test Captain', 1], ['Test Ally', 2]]);
    expect(lives(t)).toStrictEqual([40, 36, 36]);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(0);
  });
  it('a card put there attacking "that opponent"; it was not declared, so it does not set off "whenever you attack"', () => {
    const guide = man('Test Guide', '1/1', 'Whenever ~ attacks an opponent, you may put a Dragon creature card from your hand onto the battlefield tapped and attacking that opponent.');
    const t = table([guide], { hand: [man('Test Drake', '5/5', 'Whenever ~ attacks, you gain 9 life.', 'Dragon')] });
    fight(t, [['Test Guide', 2]], [], both(yes, pick('Test Drake')));
    expect(lives(t)).toStrictEqual([40, 40, 34]);
    expect(t.sc.find('Test Drake').status.tapped).toBe(true);
  });
  it('one for each opponent, each attacking its own', () => {
    const t = table([man('Test Surfer', '1/1', "Whenever ~ attacks, for each opponent, you create a 2/2 green Boar creature token that's tapped and attacking that opponent.")]);
    fight(t, [['Test Surfer', 1]]);
    expect(lives(t)).toStrictEqual([40, 37, 38]);
  });
  it('with nobody said its controller chooses', () => {
    const t = table([man('Test Scout', '1/1', "Whenever ~ attacks, create a 2/2 white Knight creature token that's attacking.")]);
    fight(t, [['Test Scout', 1]], [], (p) => (p.body.k === 'chooseObjects' && p.title === 'choosing what it attacks' ? { k: 'chooseObjects', objs: [...p.body.from] } : undefined));
    expect(lives(t)).toStrictEqual([40, 39, 38]);
  });
});

describe('cards from a library', () => {
  const lib = [basic('Forest'), man('Test Cat', '4/4', '', 'Cat'), man('Test Dog', '6/6', '', 'Dog'), basic('Island')];
  it('from among those looked at', () => {
    const t = table([man('Test Joiner', '1/1', 'Whenever ~ attacks, look at the top three cards of your library. You may put a Cat creature card from among them onto the battlefield tapped and attacking. Put the rest on the bottom of your library in a random order.')], { library: lib });
    fight(t, [['Test Joiner', 1]], [], (p, x) => (p.title === 'choosing what it attacks' ? undefined : pick('Test Cat')(p, x)));
    expect([lives(t), t.sc.find('Test Dog').zone]).toStrictEqual([[40, 35, 40], 'library']);
  });
  it('revealed until one is found', () => {
    const t = table([man('Test Digger', '1/1', 'Whenever ~ attacks, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield tapped and attacking and the rest on the bottom of your library in a random order.')], { library: lib });
    fight(t, [['Test Digger', 1]]);
    expect([lives(t), t.sc.find('Test Cat').zone]).toStrictEqual([[40, 35, 40], 'battlefield']);
  });
});

it('as many as were declared; and outside a combat it only enters', () => {
  const t = table([man('Test Chief', '1/1', 'Whenever you attack with one or more other creatures, create that many 1/1 white Soldier creature tokens that are tapped and attacking.'), man('Test A', '1/1'), man('Test B', '1/1')]);
  fight(t, [['Test Chief', 1], ['Test A', 1], ['Test B', 1]]);
  expect(lives(t)).toStrictEqual([40, 35, 40]);
  const u = table([], { hand: [readCard('Test Call', 'Sorcery', '{R}', "Create a 1/1 red Goblin creature token that's tapped and attacking.")] });
  u.cast(0, 'Test Call');
  expect([u.sc.state.zones.battlefield.length, u.sc.state.turn.combat ?? null]).toStrictEqual([1, null]);
});

it('a copy that is a 4/4 black Zombie has that size, color and creature type and no other, and keeps the rest (CR 707.9b, 205.1a)', () => {
  const t = table([], { hand: [readCard('Test Rise', 'Sorcery', '{B}', "Create a token that's a copy of target creature you control, except it's a 4/4 black Zombie."), man('Test Elk', '1/1', 'Flying', 'Elk')] });
  t.cast(0, 'Test Elk');
  t.cast(0, 'Test Rise', aimAt(['Test Elk']));
  const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.subtypes.includes('Zombie'));
  expect([made?.power, made?.colors, made?.subtypes, made?.keywords.includes('flying')]).toStrictEqual([4, ['B'], ['Zombie'], true]);
});

it('"another creature or an artifact" leaves out the creature itself, and not an artifact that is one', () => {
  const eater = (type: string): PlayTable => playTable({ battlefield: [[readCard('Test Eater', type, '{1}', 'Sacrifice another creature or an artifact: You gain 1 life.', '1/1')], []] });
  expect(() => eater('Creature — Ogre').activate(0, 'Test Eater', 0)).toThrow();
  const t = eater('Artifact Creature — Ogre');
  t.activate(0, 'Test Eater', 0, pick('Test Eater'));
  expect([t.life(0), t.sc.find('Test Eater').zone]).toStrictEqual([41, 'graveyard']);
});

it.each([
  ["Whenever ~ attacks, create a 1/1 red Goblin creature token that's tapped and attacking that player.", 'attacking that player'],
  ['Sacrifice another creature or an artifact: You gain 1 life.', 'acrifice another creature or an artifact'],
  ['Whenever ~ attacks, you may have it deal 1 damage to target creature.', 'you may have it deal 1 damage'],
])('says so: %s', (line, part) => {
  expect(compileText(line).map((a) => explainAbility(a)).join(' ')).toContain(part);
});
