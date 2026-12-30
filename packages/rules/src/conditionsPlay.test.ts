// The condition wordings and the text shapes of text/structure.test.ts and
// text/conditionWordings.test.ts, played: invented cards written as text, compiled, and carried
// out by engine.apply (CR 603.4, 608.2c, 611.3a, 700.2).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import { aimAt, fight, playTable, say, type PlayTable, readCard, countNamed } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const knight = readCard('Test Knight', 'Creature — Human Warrior', '{1}{W}', '', '2/2');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const keywords = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
/** Seat 0's turn to its end: every prompt takes its default (or what choose says), everybody passes. */
const endTurn = (t: PlayTable, pick?: Parameters<PlayTable['settle']>[0]): void => {
  for (let i = 0; i < 100 && t.sc.state.turn.active === 0; i++) {
    if (t.sc.state.pending) t.settle(pick);
    else t.d.pass(t.sc.state.turn.priority ?? 0);
  }
};
const choose = (...modes: number[]) => (p: Prompt) => (p.body.k === 'modes' ? { k: 'modes' as const, modes } : undefined);

describe('modes without bullets are one choice (CR 700.2)', () => {
  const fork = readCard('Test Fork', 'Sorcery', '{1}{G}', 'Choose one —\nYou gain 4 life.\nEach opponent loses 3 life.');

  it.each([[0, 44, 40], [1, 40, 37]])('mode %i alone is carried out', (mode, mine, theirs) => {
    const t = playTable({ hands: [[fork], []] });
    let offered = 0;
    t.cast(0, 'Test Fork', (p) => {
      if (p.body.k !== 'modes') return undefined;
      offered = p.body.max;
      return { k: 'modes', modes: [mode] };
    });
    expect(offered).toBe(1);
    expect([t.life(0), t.life(1)]).toStrictEqual([mine, theirs]);
  });
});

describe('"If <condition>, you may choose both" (CR 700.2, 601.2b)', () => {
  const pact = readCard('Test Pact', 'Sorcery', '{W}', 'Choose one —\n• You gain 4 life.\n• Each opponent loses 3 life.\nIf you control a Plains, you may choose both.');
  const most = (t: PlayTable): number => {
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Pact'), face: 'front' });
    const body = t.sc.state.pending?.prompts[0]?.body;
    return body?.k === 'modes' ? body.max : -1;
  };

  it('one mode without the Plains, both with it', () => {
    expect(most(playTable({ hands: [[pact], []] }))).toBe(1);
    expect(most(playTable({ hands: [[pact], []], battlefield: [[basic('Plains')], []] }))).toBe(2);
    const t = playTable({ hands: [[pact], []], battlefield: [[basic('Plains')], []] });
    t.cast(0, 'Test Pact', choose(0, 1));
    expect([t.life(0), t.life(1)]).toStrictEqual([44, 37]);
  });

  it('two modes without the Plains are refused', () => {
    const t = playTable({ hands: [[pact], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Pact'), face: 'front' });
    const prompt = t.sc.state.pending?.prompts[0];
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt?.id as string, answer: { k: 'modes', modes: [0, 1] } })).toBeTypeOf('string');
  });
});

describe('"If you can\'t" and "If they don\'t" (CR 608.2c, 118.12)', () => {
  const toll = readCard('Test Collector', 'Creature — Ogre', '{2}{B}', "When Test Collector enters, sacrifice an artifact. If you can't, you lose 3 life.", '3/3');

  it('the instruction changed the game: the rest is skipped', () => {
    const t = playTable({ hands: [[toll], []], battlefield: [[relic], []] });
    t.cast(0, 'Test Collector');
    expect(t.sc.find('Test Relic').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
    expect(t.asked.map((p) => p.body.k)).not.toContain('resolveByHand');
  });

  it('the instruction changed nothing: the rest is carried out', () => {
    const t = playTable({ hands: [[toll], []] });
    t.cast(0, 'Test Collector');
    expect(t.life(0)).toBe(37);
    expect(t.asked.map((p) => p.body.k)).not.toContain('resolveByHand');
  });

  it.each([[true, 40, 0], [false, 43, 1]])('"counter target spell unless its controller pays {2}. If they don\'t, you gain 3 life": paid %s', (pays, life, countered) => {
    const tax = readCard('Test Levy', 'Instant', '{1}{U}', "Counter target spell unless its controller pays {2}. If they don't, you gain 3 life.");
    const t = playTable({ hands: [[bolt], [tax]] });
    t.put(0, 'Test Bolt', aimAt([1]));
    t.d.pass(0);
    const events = t.cast(1, 'Test Levy', say(pays));
    expect(events.filter((e) => e.e.k === 'countered')).toHaveLength(countered);
    // Seat 1 took the bolt only when it was paid for.
    expect(t.life(1)).toBe(life - (pays ? 3 : 0));
  });
});

describe('"If that target is a creature" (CR 608.2c)', () => {
  const lash = readCard('Test Lash', 'Instant', '{R}', 'Test Lash deals 1 damage to any target. If that target is a creature, you create a Treasure token.');

  it.each<[string, (string | number)[], number]>([['a creature', ['Test Bear'], 1], ['a player', [1], 0]])('aimed at %s', (_what, at, treasures) => {
    const t = playTable({ hands: [[lash], []], battlefield: [[], [bear]] });
    t.cast(0, 'Test Lash', aimAt(at));
    expect(countNamed(t, 'Treasure')).toBe(treasures);
  });
});

describe('"the third spell you\'ve cast this turn" (CR 603.2)', () => {
  it('counts the spell that caused the trigger, not the moment it resolves', () => {
    const tutor = readCard('Test Lecturer', 'Creature — Wizard', '{1}{U}', "Whenever you cast an instant spell, you gain 1 life. If it's the third spell you've cast this turn, draw a card.", '1/3');
    const balm = readCard('Test Balm', 'Instant', '{W}', 'You gain 2 life.');
    const t = playTable({ pools: ['WWWWWW', ''], hands: [[balm, again(balm, 'Second Balm'), again(balm, 'Third Balm'), again(balm, 'Fourth Balm')], []], battlefield: [[tutor], []], libraries: [[bear, cub], []] });
    t.cast(0, 'Test Balm');
    t.cast(0, 'Second Balm');
    expect(t.names(t.hand(0))).not.toContain('Test Bear');
    t.cast(0, 'Third Balm');
    expect(t.names(t.hand(0))).toContain('Test Bear');
    t.cast(0, 'Fourth Balm');
    expect(t.names(t.hand(0))).not.toContain('Test Cub');
    expect(t.life(0)).toBe(40 + 4 * 3);
  });
});

describe('conditions about other players (CR 603.4, 611.3a)', () => {
  it('"as long as you control more lands than each opponent"', () => {
    const banner = readCard('Test Banner', 'Enchantment', '{R}', 'As long as you control more lands than each opponent, creatures you control get +1/+0 and have haste.');
    const ahead = playTable({ players: 3, battlefield: [[banner, bear, basic('Forest'), basic('Island')], [basic('Swamp')], []] });
    expect([power(ahead, 'Test Bear'), keywords(ahead, 'Test Bear')]).toStrictEqual([3, ['haste']]);
    // Level with one opponent is not more than each.
    const level = playTable({ players: 3, battlefield: [[banner, bear, basic('Forest'), basic('Island')], [basic('Swamp')], [basic('Plains'), basic('Mountain')]] });
    expect([power(level, 'Test Bear'), keywords(level, 'Test Bear')]).toStrictEqual([2, []]);
  });

  it('"if an opponent has 10 or less life": any one of them', () => {
    const hound = readCard('Test Hound', 'Creature — Dog', '{1}{R}', 'Whenever Test Hound attacks, if an opponent has 10 or less life, Test Hound gets +2/+0 until end of turn.', '2/2');
    const healthy = playTable({ players: 3, battlefield: [[hound], [], []] });
    fight(healthy, [['Test Hound', 1]]);
    expect(healthy.life(1)).toBe(38);
    const hurt = playTable({ players: 3, life: [40, 40, 9], battlefield: [[hound], [], []] });
    fight(hurt, [['Test Hound', 1]]);
    expect(hurt.life(1)).toBe(36);
  });

  it('"if defending player controls more creatures than you": the player this creature attacks (CR 506.2)', () => {
    const scrapper = readCard('Test Scrapper', 'Creature — Goblin', '{R}', 'Whenever Test Scrapper attacks, if defending player controls more creatures than you, put a +1/+1 counter on Test Scrapper.', '1/1');
    const t = playTable({ players: 3, battlefield: [[scrapper], [], [bear, cub]] });
    fight(t, [['Test Scrapper', 1]]);
    expect(t.sc.find('Test Scrapper').counters['+1/+1'] ?? 0).toBe(0);
    const u = playTable({ players: 3, battlefield: [[scrapper], [], [bear, cub]] });
    fight(u, [['Test Scrapper', 2]]);
    expect(u.sc.find('Test Scrapper').counters['+1/+1'] ?? 0).toBe(1);
  });
});

describe('conditions about what the source is attached to (CR 301.5, 303.4)', () => {
  const crest = readCard('Test Crest', 'Enchantment — Aura', '{W}', 'Enchant creature\nIf enchanted creature is a Warrior, it has lifelink.');

  it('"If enchanted creature is a Warrior, it has lifelink"', () => {
    const t = playTable({ battlefield: [[knight, bear, placed(crest, { attachedTo: 'Test Knight' }), placed(again(crest, 'Other Crest'), { attachedTo: 'Test Bear' })], []] });
    expect(keywords(t, 'Test Knight')).toStrictEqual(['lifelink']);
    expect(keywords(t, 'Test Bear')).toStrictEqual([]);
  });

  it('"if ~ is equipped to a creature" is false while the Equipment lies unattached', () => {
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'At the beginning of your end step, if Test Blade is equipped to a creature, you gain 2 life.\nEquip {1}');
    const loose = playTable({ battlefield: [[blade, bear], []] });
    endTurn(loose);
    expect(loose.life(0)).toBe(40);
    const worn = playTable({ battlefield: [[bear, placed(blade, { attachedTo: 'Test Bear' })], []] });
    endTurn(worn);
    expect(worn.life(0)).toBe(42);
  });

  it('"can\'t block unless you control three or more artifacts"', () => {
    const sentry = readCard('Test Sentry', 'Artifact Creature — Golem', '{2}', "Test Sentry can't attack unless you control three or more artifacts.", '3/3');
    const few = playTable({ battlefield: [[sentry, relic], []] });
    fight(few, [['Test Sentry', 1]]);
    expect(few.life(1)).toBe(40);
    const many = playTable({ battlefield: [[sentry, relic, again(relic, 'Other Relic')], []] });
    fight(many, [['Test Sentry', 1]]);
    expect(many.life(1)).toBe(37);
  });
});

describe('a line that goes on from the one above (CR 608.2c)', () => {
  it('"Destroy that creature if you attacked this turn" is about the creature the line above aimed at', () => {
    const post = readCard('Test Outpost', 'Enchantment', '{2}{R}', 'At the beginning of your end step, Test Outpost deals 1 damage to target creature.\nAmbush — Destroy that creature if you attacked this turn.');
    const ogre = readCard('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
    const quiet = playTable({ battlefield: [[post], [ogre]] });
    endTurn(quiet, aimAt(['Test Ogre']));
    expect(quiet.sc.find('Test Ogre').zone).toBe('battlefield');
    const loud = playTable({ battlefield: [[post, bear], [ogre]] });
    fight(loud, [['Test Bear', 1]]);
    endTurn(loud, aimAt(['Test Ogre']));
    expect(loud.sc.find('Test Ogre').zone).toBe('graveyard');
  });
});
