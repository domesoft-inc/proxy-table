// What a turn's events are counted for (ir.ts turnEvents), players who finish voting (CR 701.38), cards of the same name (CR 201.2a),
// an enchantment that becomes an Aura on a manifested card (CR 303.4, 701.40), from card text to the table.
import { describe, expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countNamed, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const table = (mine: CardSpec[], theirs: CardSpec[] = [], more: ScenarioOptions = {}): PlayTable => {
  for (const c of [...mine, ...theirs]) expect(readings(c).filter((r) => r !== 'understood')).toEqual([]);
  return playedWhole({ battlefield: [mine, theirs], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
const toNextTurn = (t: PlayTable): void => { advance(t, (s) => s.turn.active === 1); };
const ox = (name = 'Test Ox', p = 2): CardSpec => creature(name, '{1}', p, 2);

describe('the events of a turn are counted', () => {
  it.each([[1, false], [2, true]] as const)('%i cards cycled: back from the graveyard %s', (n, back) => {
    const bird = written('Test Bird', 'Creature — Phoenix', '{1}', 'At the beginning of each end step, if you cycled two or more cards this turn, return this card from your graveyard to your hand.', { pt: '1/1' });
    const wheel = (k: number): CardSpec => written('Test Wheel ' + k, 'Sorcery', '{1}', 'Draw a card.\nCycling {1}');
    const t = table([], [], { hands: [[wheel(1), wheel(2)], []], graveyards: [[bird], []] });
    for (let k = 1; k <= n; k++) { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Wheel ' + k)); t.activate(0, 'Test Wheel ' + k, d.abilities.findIndex((a) => a.ir.kind === 'activated')); }
    toNextTurn(t);
    expect(t.names(t.hand(0)).includes('Test Bird')).toBe(back);
  });
  it.each([[true, 1], [false, 0]] as const)('a counter put on it this turn: %s', (put, drawn) => {
    const tender = written('Test Tender', 'Creature — Elf', '{1}', 'At the beginning of each end step, if you put a counter on Test Tender this turn, draw a card.', { pt: '1/1' });
    const t = table([tender, ox()], [], { hands: [[written('Test Dew', 'Sorcery', '{1}', 'Put a +1/+1 counter on target creature.')], []] });
    t.cast(0, 'Test Dew', aimAt([put ? 'Test Tender' : 'Test Ox']));
    toNextTurn(t);
    expect(t.hand(0)).toHaveLength(drawn);
  });
  it.each([[true, 1], [false, 0]] as const)('the equipped creature fought a creature: %s; it is sacrificed if the card names it', (fought, left) => {
    const axe = written('Test Axe', 'Artifact — Equipment', '{1}', 'Equipped creature gets +3/+0.\nAt the beginning of your end step, if equipped creature didn\'t deal combat damage to a creature this turn, sacrifice equipped creature.\nEquip {1}');
    const t = table([axe, creature('Test Ox', '{1}', 2, 9)], [ox('Test Elk')]);
    t.activate(0, 'Test Axe', chars(t.sc.state, t.sc.lib, t.sc.id('Test Axe')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Ox']));
    fight(t, [['Test Ox', 1]], fought ? [['Test Elk', 'Test Ox']] : []);
    toNextTurn(t);
    expect([countNamed(t, 'Test Ox'), countNamed(t, 'Test Axe')]).toEqual([left, 1]);
  });
  it('"sacrifice it" could be the creature or the Equipment: left to the players', () => {
    const axe = written('Test Axe', 'Artifact — Equipment', '{1}', 'At the beginning of your end step, if equipped creature didn\'t deal combat damage to a creature this turn, sacrifice it.\nEquip {1}');
    expect(readings(axe)[0]).not.toBe('understood');
  });
  it('damage for each Zubera that died this turn, itself too', () => {
    const zu = (n: number): CardSpec => written('Test Zu ' + n, 'Creature — Zubera Spirit', '{1}', 'When Test Zu ' + n + ' dies, it deals damage to any target equal to the number of Zubera that died this turn.', { pt: '1/1' });
    const t = table([zu(1), zu(2), ox()], [], { hands: [[written('Test End', 'Sorcery', '{1}', 'Destroy all creatures.')], []] });
    const before = t.life(1);
    t.cast(0, 'Test End', aimAt([1]));
    expect(t.life(1)).toBe(before - 4);
  });
});

describe('players finish voting (CR 701.38)', () => {
  it.each([['lion', 'lion', 1, 0], ['lion', 'stag', 0, 2]] as const)('I vote %s, they vote %s', (mine, theirs, treasures, lost) => {
    const moot = written('Test Moot', 'Sorcery', '{1}', 'Starting with you, each player votes for lion or stag. If lion gets more votes, you gain 1 life. If stag gets more votes or the vote is tied, you gain 1 life.');
    const scribe = written('Test Scribe', 'Enchantment', '{1}', 'Whenever players finish voting, each opponent who voted for a choice you voted for creates a Treasure token.');
    const grudge = written('Test Grudge', 'Enchantment', '{1}', "Whenever players finish voting, each opponent who voted for a choice you didn't vote for loses 2 life.");
    const t = table([scribe, grudge], [], { hands: [[moot], []] });
    const before = t.life(1);
    t.cast(0, 'Test Moot', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.seat === 0 ? mine : theirs } : undefined));
    expect([countNamed(t, 'Treasure'), before - t.life(1)]).toEqual([treasures, lost]);
  });
});

describe('the rest of the batch', () => {
  it('an enchantment that becomes an Aura on the card it manifests; it goes with the creature', () => {
    const veil = written('Test Veil', 'Enchantment', '{1}', 'When Test Veil enters, it becomes an Aura with enchant creature. Manifest the top card of your library and attach Test Veil to it.\nEnchanted creature gets +2/+2.');
    const t = table([], [], { hands: [[veil, written('Test End', 'Sorcery', '{1}', 'Destroy all creatures.')], []] });
    t.cast(0, 'Test Veil');
    const on = t.sc.find('Test Veil').attachedTo;
    expect(on && 'obj' in on ? chars(t.sc.state, t.sc.lib, on.obj).power : 0).toBe(4);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Veil')).subtypes).toContain('Aura');
    t.cast(0, 'Test End');
    expect(t.sc.find('Test Veil').zone).toBe('graveyard');
  });
  it('the top creature card of the defending player\'s graveyard (CR 404.3)', () => {
    const dancer = written('Test Dancer', 'Creature — Zombie', '{1}', "Whenever Test Dancer attacks and isn't blocked, you may put the top creature card of defending player's graveyard onto the battlefield under your control. If you do, Test Dancer assigns no combat damage this turn.", { pt: '2/2' });
    const t = table([dancer], [], { graveyards: [[], [ox('Test Low'), ox('Test High'), written('Test Page', 'Sorcery', '{1}', 'Draw a card.')]] });
    const before = t.life(1);
    fight(t, [['Test Dancer', 1]], [], say(true));
    expect([t.sc.find('Test High').controller, t.sc.find('Test Low').zone, t.life(1)]).toEqual([0, 'graveyard', before]);
  });
  it('whoever controls the source of the damage gains control of it', () => {
    const lizard = written('Test Lizard', 'Creature — Lizard', '{1}', "Whenever a source deals damage to Test Lizard, that source's controller gains control of Test Lizard.", { pt: '4/4' });
    const t = table([], [lizard], { hands: [[written('Test Spark', 'Instant', '{1}', 'Test Spark deals 1 damage to target creature.')], []] });
    t.cast(0, 'Test Spark', aimAt(['Test Lizard']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Lizard')).controller).toBe(0);
  });
  it('a card with the same name as another creature you control; a spell with the name of a card in your graveyard', () => {
    const finder = written('Test Finder', 'Creature — Wizard', '{1}', 'When Test Finder enters, you may search your library for a card with the same name as another creature you control, reveal it, put it into your hand, then shuffle.', { pt: '1/1' });
    const t = table([creature('Test Ox', '{1}', 2, 2)], [], { hands: [[finder], []], libraries: [[creature('Test Elk', '{1}', 2, 2), creature('Test Ox', '{1}', 2, 2)], wood('B')] });
    t.cast(0, 'Test Finder', (p, at) => say(true)(p, at) ?? pick('Test Ox')(p, at));
    expect(t.names(t.hand(0))).toEqual(['Test Ox']);
    const page = (): CardSpec => written('Test Page', 'Sorcery', '{1}', 'You gain 1 life.');
    const echo = written('Test Echo', 'Enchantment', '{1}', 'Whenever you cast an instant or sorcery spell that has the same name as a card in your graveyard, you gain 10 life.');
    for (const [yard, gained] of [[page(), 11], [ox(), 1]] as const) {
      const u = table([echo], [], { hands: [[page()], []], graveyards: [[yard], []] });
      const before = u.life(0);
      const card = u.hand(0)[0]!;
      u.d.act(0, { t: 'cast', obj: card, face: 'front' } as never);
      u.settle();
      expect(u.life(0) - before).toBe(gained);
    }
  });
});

describe('copies paid for, clashes won, what goes back to its owners', () => {
  it('"copy it. You may cast the copy": for its mana cost, and the card stays in exile (CR 707.12)', () => {
    const thief = written('Test Thief', 'Enchantment', '{1}', 'Whenever you gain life, exile target sorcery card from your graveyard and copy it. You may cast the copy.');
    const t = table([thief], [], { hands: [[written('Test Balm', 'Instant', '{1}', 'You gain 1 life.')], []], graveyards: [[written('Test Blast', 'Sorcery', '{3}{R}', 'Each opponent loses 5 life.')], []] });
    const before = t.life(1);
    const mana = (): number => t.sc.state.players[0]!.pool.length;
    const had = mana();
    t.cast(0, 'Test Balm', (p, at) => aimAt(['Test Blast'])(p, at) ?? say(true)(p, at));
    expect([before - t.life(1), t.sc.find('Test Blast').zone]).toEqual([5, 'exile']);
    expect(had - mana()).toBe(5);
  });
  it.each([[5, 1], [0, 0]] as const)('"if you won" after "whenever you clash": a card of mana value %i on top (CR 701.30)', (mv, drawn) => {
    const elder = written('Test Elder', 'Enchantment', '{1}', 'Whenever you clash, you gain 1 life. If you won, draw a card.');
    const top = mv > 0 ? creature('Test Top', '{' + mv + '}', 1, 1) : basic('Forest', 'Test Top');
    const t = table([elder], [], { hands: [[written('Test Brawl', 'Sorcery', '{1}', 'Clash with an opponent.')], []], libraries: [[top, ...wood('A')], [creature('Test Their', '{2}', 1, 1), ...wood('B')]] });
    const before = t.life(0);
    t.cast(0, 'Test Brawl');
    expect([t.life(0) - before, t.hand(0).length]).toEqual([1, drawn]);
  });
  it('each player gains control of all nontoken permanents they own', () => {
    const home = written('Test Home', 'Enchantment', '{1}', 'At the beginning of each end step, each player gains control of all nontoken permanents they own.');
    const t = table([home], [ox()], { hands: [[written('Test Steal', 'Sorcery', '{1}', 'Gain control of target creature.')], []] });
    t.cast(0, 'Test Steal', aimAt(['Test Ox']));
    const who = (): number => chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).controller;
    expect(who()).toBe(0);
    toNextTurn(t);
    expect(who()).toBe(1);
  });
  it('each other creature shrinks by the cards exiled from the graveyard', () => {
    const ghoul = written('Test Ghoul', 'Creature — Zombie', '{1}', 'When Test Ghoul enters, you may exile one or more creature cards from your graveyard. When you do, each other creature gets -X/-X until end of turn, where X is the number of cards exiled this way.', { pt: '2/2' });
    const t = table([], [creature('Test Ox', '{1}', 5, 5)], { hands: [[ghoul], []], graveyards: [[ox('Test A'), ox('Test B')], []] });
    t.cast(0, 'Test Ghoul', (p, at) => say(true)(p, at) ?? pick('Test A', 'Test B')(p, at));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power).toBe(3);
  });
});
