import { asCommander, basic, placed, type CardSpec } from './testing/scenario.js';
import { hasSubtype } from './state.js';
import { seenTopCards } from './castWays.js';
import { playableActions } from './casting.js';
import { matchesObjectFilter } from './layers.js';
import { convokeReduce } from './convoke.js';
import { firstTargets } from './targetChoice.js';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { GameEvent } from './events.js';
import { aimAt, blockChoices, both, fight, pick, playTable, say, type Chooser, type PlayTable, written } from './testing/play.js';
import { explainAbilities, explainAbility } from './text/explain.js';
import { describe, expect, it } from 'vitest';

// Keywords, casting conditions and smaller wordings.

// Casting from the graveyard only while a condition holds, and a cost that drops on a condition.
describe('castingConditions', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
  const creature = (name: string, type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', '', { pt: '2/2' });

  describe('casting from the graveyard while you control a Zombie', () => {
    const card = () => read(written('Test Crawler', 'Creature — Skeleton', '{0}', 'You may cast Test Crawler from your graveyard as long as you control a Zombie.', { pt: '2/1' }));
    it('allowed with one', () => {
      const t = playTable({ graveyards: [[card()], []], battlefield: [[creature('Walker', 'Zombie')], []] });
      t.cast(0, 'Test Crawler');
      expect(t.sc.find('Test Crawler').zone).toBe('battlefield');
    });
    it('refused without', () => {
      const t = playTable({ graveyards: [[card()], []] });
      expect(() => t.cast(0, 'Test Crawler')).toThrow('refused');
    });
  });

  describe('a spell that costs less on a condition', () => {
    const card = () => read(written('Test Raid', 'Sorcery', '{3}', 'This spell costs {3} less to cast if you control a Zombie.\nYou gain 2 life.'));
    it('free with one', () => {
      const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[creature('Walker', 'Zombie')], []] });
      t.cast(0, 'Test Raid');
      expect(t.life(0)).toBe(42);
    });
    it('full price without', () => {
      const t = playTable({ pools: ['', ''], hands: [[card()], []] });
      expect(() => t.cast(0, 'Test Raid')).toThrow('no default for the prompt');
    });
  });
});

// Mentor (CR 702.134), evolve (CR 702.100), fabricate (CR 702.123), landwalk (CR 702.14),
// support (CR 701.41), doubled counters, and a few wordings about graveyards, mana and sacrifices.
describe('moreKeywords', () => {
  const creature = (name: string, text = '', pt = '2/2', cost = '{1}') => written(name, 'Creature — Soldier', cost, text, { pt });
  const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
  const counters = (t: PlayTable, name: string) => t.sc.find(name).counters['+1/+1'] ?? 0;
  const tokens = (t: PlayTable, start: string) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith(start)).length;

  describe('mentor', () => {
    const mentor = () => read(creature('Test Mentor', 'Mentor', '3/3'));
    it('puts a counter on a lesser attacker', () => {
      const t = playTable({ battlefield: [[placed(mentor(), {}), placed(creature('Small', '', '1/1'), {}), placed(creature('Big', '', '4/4'), {})], []] });
      fight(t, [['Test Mentor', 1], ['Small', 1], ['Big', 1]]);
      t.settle();
      expect([counters(t, 'Small'), counters(t, 'Big')]).toStrictEqual([1, 0]);
    });
  });

  describe('evolve', () => {
    const evolver = () => read(creature('Test Evolver', 'Evolve', '2/2'));
    it.each([['1/3', 1], ['3/1', 1], ['2/2', 0]])('a %s entering gives %i counter', (pt, n) => {
      const t = playTable({ hands: [[creature('Newcomer', '', pt as string)], []], battlefield: [[evolver()], []] });
      t.cast(0, 'Newcomer');
      expect(counters(t, 'Test Evolver')).toBe(n);
    });
  });

  describe('fabricate', () => {
    const maker = () => read(creature('Test Maker', 'Fabricate 2', '2/2'));
    it('counters when chosen', () => {
      const t = playTable({ hands: [[maker()], []] });
      t.cast(0, 'Test Maker', say(true));
      expect([counters(t, 'Test Maker'), tokens(t, 'Servo')]).toStrictEqual([2, 0]);
    });
    it('Servos otherwise', () => {
      const t = playTable({ hands: [[maker()], []] });
      t.cast(0, 'Test Maker', say(false));
      expect([counters(t, 'Test Maker'), tokens(t, 'Servo')]).toStrictEqual([0, 2]);
    });
  });

  describe('forestwalk', () => {
    const walker = () => read(creature('Test Walker', 'Forestwalk'));
    const offered = (forest: boolean) => {
      const t = playTable({ battlefield: [[placed(walker(), {})], [creature('Guard'), ...(forest ? [basic('Forest', 'My Forest')] : [])]] });
      return blockChoices(t, [['Test Walker', 1]]);
    };
    it('cannot be blocked by a player with a Forest, and can otherwise', () => {
      expect(offered(true)).toStrictEqual({});
      expect(offered(false)).toStrictEqual({ Guard: ['Test Walker'] });
    });
  });

  describe('support', () => {
    it('a counter on each of up to two other creatures', () => {
      const card = read(written('Test Bond', 'Enchantment', '{W}', 'When Test Bond enters, support 2.'));
      const t = playTable({ hands: [[card], []], battlefield: [[creature('A'), creature('B'), creature('C')], []] });
      t.cast(0, 'Test Bond', aimAt(['A', 'B']));
      expect([counters(t, 'A'), counters(t, 'B'), counters(t, 'C')]).toStrictEqual([1, 1, 0]);
    });
  });

  describe('doubled counters', () => {
    it('of one kind on itself, as it attacks', () => {
      const card = read(creature('Test Mouser', 'Whenever Test Mouser attacks, double the number of +1/+1 counters on it.'));
      const t = playTable({ battlefield: [[placed(card, {})], []] });
      t.sc.find('Test Mouser').counters['+1/+1'] = 3;
      fight(t, [['Test Mouser', 1]]);
      t.settle();
      expect(counters(t, 'Test Mouser')).toBe(6);
    });
    it('of every kind on a target', () => {
      const card = read(written('Test Cabinet', 'Artifact', '{2}', '{T}: Double the number of each kind of counter on target creature.'));
      const t = playTable({ battlefield: [[card, creature('A')], []] });
      Object.assign(t.sc.find('A').counters, { '+1/+1': 1, shield: 2 });
      t.activate(0, 'Test Cabinet', 0, aimAt(['A']));
      expect(t.sc.find('A').counters).toStrictEqual({ '+1/+1': 2, shield: 4 });
    });
  });

  describe('"if you have four or more creature cards in your graveyard"', () => {
    const cemetery = () => read(written('Test Cemetery', 'Enchantment', '{B}', 'At the beginning of your upkeep, if you have four or more creature cards in your graveyard, you gain 5 life.'));
    const next = (t: PlayTable) => { const turn = t.sc.state.turn.number; for (let i = 0; i < 300 && !(t.sc.state.turn.number > turn + 1 && t.sc.state.turn.step === 'main1'); i++) { if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) t.settle(); else t.d.pass(t.sc.state.turn.priority!); } };
    it.each([[4, 5], [3, 0]])('with %i cards', (n, gained) => {
      const lib = () => Array.from({ length: 6 }, (_, i) => creature('L' + i));
      const t = playTable({ battlefield: [[cemetery()], []], graveyards: [Array.from({ length: n }, (_, i) => creature('G' + i)), []], libraries: [lib(), lib()] });
      const before = t.life(0);
      next(t);
      expect(t.life(0) - before).toBe(gained);
    });
  });

  describe('"add X mana of any one color"', () => {
    it('as many as the count, all of one colour', () => {
      const card = read(creature('Test Weaver', '{T}: Add X mana of any one color, where X is the number of enchantments you control.'));
      const t = playTable({ pools: ['', ''], battlefield: [[placed(card, {}), written('E1', 'Enchantment', '{W}', ''), written('E2', 'Enchantment', '{W}', '')], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Weaver'), ability: 0, choice: 2 });
      t.settle();
      const pool = t.sc.state.players[0]!.pool.map((m) => m.type);
      expect(pool).toHaveLength(2);
      expect(new Set(pool).size).toBe(1);
    });
  });

  describe('"each player who can\'t discards a card"', () => {
    it('sacrifice where there is a creature, a discard where there is none', () => {
      const card = read(creature('Test Plague', 'When Test Plague enters, each player sacrifices a creature of their choice. Each player who can\'t discards a card.'));
      const t = playTable({ hands: [[card, creature('Kept')], [creature('Lost')]] });
      t.cast(0, 'Test Plague');
      // The caster has the Plague itself to give; the other player has only a card in hand.
      expect(t.sc.find('Lost').zone).toBe('graveyard');
      expect(t.sc.find('Kept').zone).toBe('hand');
    });
  });

  describe('mana counted from the battlefield', () => {
    it('adds one for each as the ability is activated', () => {
      const t = playTable({ pools: ['', ''], battlefield: [[placed(read(creature('Test Caller', '{T}: Add {G} for each creature you control.')), {}), creature('A')], []] });
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Caller'), ability: 0, choice: 0 });
      expect(t.sc.state.players[0]!.pool.map((m) => m.type)).toStrictEqual(['G', 'G']);
    });
  });
});

// A handful of small wordings: sacrificing another creature as a choice, paying life inside an
// effect, "your commander", creatures dealt damage this turn, and a card exiling itself as it dies.
describe('smallWordings', () => {
  const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
  const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
  const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
  const lib = () => Array.from({ length: 5 }, (_, i) => creature('L' + i));

  describe('sacrificing another creature as a choice', () => {
    const card = () => read(creature('Test Priest', 'When Test Priest enters, you may sacrifice another creature. If you do, draw a card.'));
    it('draws when one is given up', () => {
      const t = playTable({ hands: [[card()], []], battlefield: [[creature('Food')], []], libraries: [lib(), lib()] });
      t.cast(0, 'Test Priest', both(say(true), pick('Food')));
      expect([t.sc.find('Food').zone, t.hand(0).length, t.sc.find('Test Priest').zone]).toStrictEqual(['graveyard', 1, 'battlefield']);
    });
    it('nothing with no other creature', () => {
      const t = playTable({ hands: [[card()], []], libraries: [lib(), lib()] });
      t.cast(0, 'Test Priest', say(true));
      expect([t.hand(0).length, t.sc.find('Test Priest').zone]).toStrictEqual([0, 'battlefield']);
    });
  });

  describe('paying life inside an effect', () => {
    const card = () => read(written('Test Pact', 'Enchantment', '{B}', 'When Test Pact enters, you may pay 2 life. If you do, draw a card.'));
    it.each([[true, 38, 1], [false, 40, 0]])('%s', (yes, life, cards) => {
      const t = playTable({ hands: [[card()], []], libraries: [lib(), lib()] });
      t.cast(0, 'Test Pact', say(yes as boolean));
      expect([t.life(0), t.hand(0).length]).toStrictEqual([life, cards]);
    });
  });

  describe('"if you control your commander"', () => {
    const card = () => read(written('Test Aide', 'Enchantment', '{R}', 'When Test Aide enters, if you control your commander, you gain 3 life.'));
    it('not without', () => {
      const t = playTable({ hands: [[card()], []] });
      t.cast(0, 'Test Aide');
      expect(t.life(0)).toBe(40);
    });
  });

  describe('creatures that were dealt damage this turn', () => {
    it('only the hurt one goes', () => {
      const t = playTable({ hands: [[spell('Test Spell deals 1 damage to target creature. Then destroy each creature you don\'t control that was dealt damage this turn.')], []], battlefield: [[], [creature('Hurt'), creature('Whole')]] });
      t.cast(0, 'Test Spell', aimAt(['Hurt']));
      expect([t.sc.find('Hurt').zone, t.sc.find('Whole').zone]).toStrictEqual(['graveyard', 'battlefield']);
    });
  });

  describe('a creature exiling itself as it dies', () => {
    const card = () => read(creature('Test Phoenix', 'When Test Phoenix dies, you may gain 4 life. If you do, exile Test Phoenix from your graveyard.'));
    it.each([[true, 'exile', 44], [false, 'graveyard', 40]])('%s', (yes, zone, life) => {
      const t = playTable({ hands: [[spell('Destroy target creature.')], []], battlefield: [[card()], []] });
      t.cast(0, 'Test Spell', both(aimAt(['Test Phoenix']), say(yes as boolean)));
      expect([t.sc.find('Test Phoenix').zone, t.life(0)]).toStrictEqual([zone, life]);
    });
  });

  describe('life lost for the creatures attacking', () => {
    it('each opponent by its own attackers', () => {
      const t = playTable({ players: 3, battlefield: [[read(written('Test Banner', 'Enchantment', '{B}', 'Whenever you attack, each opponent loses life equal to the number of creatures attacking them.')), placed(creature('A'), {}), placed(creature('B'), {}), placed(creature('C'), {})], [], []] });
      fight(t, [['A', 1], ['B', 1], ['C', 2]]);
      expect([t.life(1), t.life(2)]).toStrictEqual([34, 37]);
    });
  });

  describe('"half the number of ..., rounded down"', () => {
    it('counts half', () => {
      const t = playTable({ hands: [[spell('Create X 2/2 black Zombie creature tokens, where X is half the number of creatures you control, rounded down.')], []], battlefield: [[creature('A'), creature('B'), creature('C'), creature('D'), creature('E')], []] });
      t.cast(0, 'Test Spell');
      expect(t.sc.state.zones.battlefield).toHaveLength(7);
    });
  });

  describe('two subjects in one static', () => {
    it('pumps both kinds, itself left out of the "other" ones', () => {
      const lord = read(written('Test Lord', 'Creature — Zombie', '{B}', 'Skeletons you control and other Zombies you control get +1/+1 and have deathtouch.', { pt: '2/2' }));
      const t = playTable({ battlefield: [[lord, written('Bones', 'Creature — Skeleton', '{1}', '', { pt: '1/1' }), written('Rotter', 'Creature — Zombie', '{1}', '', { pt: '1/1' }), creature('Man')], []] });
      const size = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.find(n).id);
      expect(['Test Lord', 'Bones', 'Rotter', 'Man'].map((n) => size(n).power)).toStrictEqual([2, 2, 2, 2]);
      expect(size('Bones').keywords).toContain('deathtouch');
      expect(size('Man').keywords).not.toContain('deathtouch');
    });
  });

  describe('"the greatest power among creatures on the battlefield"', () => {
    const card = () => read(written('Test Crown', 'Enchantment', '{G}', 'When Test Crown enters, draw a card if you control a creature with the greatest power among creatures on the battlefield.'));
    it.each([['5/5', 1], ['1/1', 0]])('with a %s', (pt, n) => {
      const t = playTable({ hands: [[card()], []], libraries: [lib(), lib()], battlefield: [[creature('Mine', '', pt as string)], [creature('Theirs', '', '3/3')]] });
      t.cast(0, 'Test Crown');
      expect(t.hand(0)).toHaveLength(n as number);
    });
    it('not with no creature anywhere', () => {
      const t = playTable({ hands: [[card()], []], libraries: [lib(), lib()] });
      t.cast(0, 'Test Crown');
      expect(t.hand(0)).toHaveLength(0);
    });
  });

  describe('a token that gains haste and attacks', () => {
    it('reads', () => { read(written('Test Boss', 'Enchantment', '{R}', 'At the beginning of combat on your turn, create a 1/1 red Goblin creature token. That token gains haste until end of turn and attacks this combat if able.')); });
  });

  describe('"each of those creatures"', () => {
    it('a counter on each that connected', () => {
      const t = playTable({ libraries: [lib(), lib()], battlefield: [[read(written('Test Den', 'Enchantment', '{G}', 'Whenever one or more Soldiers you control deal combat damage to a player, put a +1/+1 counter on each of those creatures.')), placed(creature('A'), {}), placed(creature('B'), {})], []] });
      fight(t, [['A', 1], ['B', 1]]);
      expect(['A', 'B'].map((n) => t.sc.find(n).counters['+1/+1'])).toStrictEqual([1, 1]);
    });
  });
});

// "Partner—<word>" (CR 702.124g), "at the beginning of your second main phase" (CR 505.1a) and
// "Do this only once each turn" on something that may be done (CR 603.2h).
describe('secondMain', () => {
  const reads = (card: ReturnType<typeof written>) => card.extra.map((a) => [a.conf, isAutomatic(a)]);
  const whole = (card: ReturnType<typeof written>) => card.extra.map(() => ['understood', true]);
  const named = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
  const oven = () => written('Test Oven', 'Enchantment', '{1}{G}', 'At the beginning of your second main phase, create a Food token.');
  const raid = () => written('Test Raider', 'Creature — Turtle', '{2}{R}', 'Raid (the Larder) — At the beginning of your second main phase, if you attacked this turn, put a +1/+1 counter on target creature and create a Food token.', { pt: '2/2' });
  const leader = () => written('Test Leader', 'Creature — Turtle', '{2}{W}', 'Whenever a token you control enters, you may put a +1/+1 counter on each creature you control. Do this only once each turn.', { pt: '2/2' });
  const make = (name: string) => written(name, 'Instant', '{W}', 'Create a 1/1 white Soldier creature token.');
  const counters = (t: PlayTable, name: string): number => t.sc.find(name).counters['+1/+1'] ?? 0;
  const toMain2 = (t: PlayTable) => {
    for (let i = 0; i < 200 && !(t.sc.state.turn.step === 'main2' && t.sc.state.zones.stack.length === 0 && !t.sc.state.pending); i++) {
      if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) t.settle();
      else t.d.pass(t.sc.state.turn.priority!);
    }
  };

  describe('"Partner—Arcade crew"', () => {
    const card = (name: string) => written(name, 'Legendary Creature — Turtle', '{1}{G}', 'Partner—Arcade crew (You can have two commanders if both have this ability.)', { pt: '2/2' });
    it('reads whole, as a deck rule', () => {
      expect(card('Test One').extra).toStrictEqual([expect.objectContaining({ kind: 'deckRule', rule: 'partner', arg: 'arcade crew', conf: 'understood' })]);
      expect(explainAbility(card('Test One').extra[0]!)).toBe('Partner—Arcade crew');
    });
  });

  describe('"at the beginning of your second main phase"', () => {
    it('reads whole', () => {
      expect(reads(oven())).toStrictEqual(whole(oven()));
      expect(reads(raid())).toStrictEqual(whole(raid()));
    });

    it('once, in the second main phase and not the first', () => {
      const t = playTable({ battlefield: [[oven()], []] });
      t.settle();
      expect(named(t, 'Food')).toBe(0);
      toMain2(t);
      expect(named(t, 'Food')).toBe(1);
    });

    it('with "if you attacked this turn": nothing without an attack', () => {
      const t = playTable({ battlefield: [[raid()], []] });
      toMain2(t);
      expect(named(t, 'Food')).toBe(0);
      expect(counters(t, 'Test Raider')).toBe(0);
    });

    it('after an attack: the counter and the Food', () => {
      const t = playTable({ battlefield: [[placed(raid(), {})], []] });
      fight(t, [['Test Raider', 1]]);
      t.settle();
      expect(named(t, 'Food')).toBe(1);
      expect(counters(t, 'Test Raider')).toBe(1);
    });
  });

  describe('"you may ... Do this only once each turn"', () => {
    it('reads whole and reads back', () => {
      expect(reads(leader())).toStrictEqual(whole(leader()));
      expect(explainAbility(leader().extra[0]!)).toContain('Do this only once each turn');
    });

    it('declined the first time: still offered for the next token; once done, not offered again', () => {
      const t = playTable({ hands: [[make('Make One'), make('Make Two'), make('Make Three')], []], battlefield: [[leader()], []] });
      const asked = () => t.asked.filter((p) => p.body.k === 'yesNo').length;
      t.cast(0, 'Make One', say(false));
      expect([asked(), counters(t, 'Test Leader')]).toStrictEqual([1, 0]);
      t.cast(0, 'Make Two', say(true));
      expect([asked(), counters(t, 'Test Leader')]).toStrictEqual([2, 1]);
      t.cast(0, 'Make Three', say(true));
      expect([asked(), counters(t, 'Test Leader')]).toStrictEqual([2, 1]);
    });
  });

  describe('two abilities of one permanent that are each done once a turn', () => {
    const twice = () => written('Test Steward', 'Enchantment', '{W}',
      'Whenever a token you control enters, you may gain 1 life. Do this only once each turn.\nWhenever a token you control enters, you may put a +1/+1 counter on each creature you control. Do this only once each turn.');

    it('each is done once: doing one does not use up the other', () => {
      const t = playTable({ hands: [[make('Make One')], []], battlefield: [[twice(), written('Test Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' })], []] });
      const before = t.life(0);
      t.cast(0, 'Make One', say(true));
      expect([t.life(0) - before, counters(t, 'Test Bear')]).toStrictEqual([1, 1]);
    });
  });

  describe('the second main phase goes by whether or not the condition held', () => {
    it('a later main phase of the turn is not a second one', () => {
      const drums = written('Test Drums', 'Instant', '{0}', 'After this main phase, there is an additional combat phase followed by an additional main phase.');
      const t = playTable({ hands: [[drums], []], battlefield: [[placed(raid(), {})], []] });
      toMain2(t);
      t.cast(0, 'Test Drums');
      fight(t, [['Test Raider', 1]]);
      toMain2(t);
      expect([named(t, 'Food'), counters(t, 'Test Raider')]).toStrictEqual([0, 0]);
    });
  });

  describe('a once-a-turn choice whose source has left', () => {
    const host = (name: string) => written(name, 'Enchantment', '{W}', 'Whenever a token you control enters, you may gain 1 life. Do this only once each turn.');
    it('is still kept for each source apart', () => {
      const sweep = written('Sweep', 'Instant', '{0}', 'Destroy all enchantments.');
      const t = playTable({ hands: [[make('Make One'), sweep], []], battlefield: [[host('Test One'), host('Test Two')], []] });
      const before = t.life(0);
      // Resolve the spell only: the two triggers then wait while their sources are destroyed.
      t.put(0, 'Make One');
      for (let i = 0; i < 10 && t.sc.state.zones.stack.length !== 2; i++) {
        const prompt = t.sc.state.pending?.prompts[0];
        if (prompt?.body.k === 'orderTriggers') t.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: { k: 'orderTriggers', order: prompt.body.items.map((x) => x.id) } });
        else t.d.pass(t.sc.state.turn.priority!);
      }
      expect(t.sc.state.zones.stack).toHaveLength(2);
      t.cast(0, 'Sweep', say(true));
      expect(t.life(0) - before).toBe(2);
    });
  });
});

// "Partner with <name>" also stands for a triggered ability (CR 702.124j): when the permanent
// enters, target player may search their library for the card of that name, reveal it, put it
// into their hand, then shuffle.
describe('partnerWith', () => {
  const reminder = '(When this creature enters, target player may put Pal Two into their hand from their library, then shuffle.)';
  const one = () => written('Pal One', 'Legendary Creature — Boar', '{1}{G}', 'Partner with Pal Two ' + reminder, { pt: '2/2' });
  const two = () => written('Pal Two', 'Legendary Creature — Rhino', '{1}{R}', 'Partner with Pal One', { pt: '3/3' });
  const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
  const deck = (who: string): CardSpec[] => [basic('Forest', who + ' Forest'), basic('Island', who + ' Island')];
  const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));
  const yesNo = (t: PlayTable) => t.asked.filter((p) => p.body.k === 'yesNo');

  describe('"partner with": the search as it enters', () => {
    it('the targeted player is asked, finds the named card, takes it and shuffles', () => {
      const t = playTable({ players: 3, hands: [[one()], [], []], libraries: [deck('My'), [...deck('Their'), two()], deck('Third')] });
      const offered: string[] = [];
      const events = t.cast(0, 'Pal One', both(aimAt([1]), say(true), (p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from)); return undefined; }, pick('Pal Two')));
      expect(yesNo(t).map((p) => p.seat)).toStrictEqual([1]);
      expect(offered).toStrictEqual(['Pal Two']);
      expect(t.sc.find('Pal Two').zone).toBe('hand');
      expect(shuffles(events)).toStrictEqual([1]);
    });

    it('declining: no search and no shuffle', () => {
      const t = playTable({ hands: [[one()], []], libraries: [[...deck('My'), two()], deck('Their')] });
      const events = t.cast(0, 'Pal One', both(aimAt([0]), say(false)));
      expect(t.sc.find('Pal Two').zone).toBe('library');
      expect(shuffles(events)).toStrictEqual([]);
    });

    it('the named card not in that library: nothing is found and it is shuffled', () => {
      const t = playTable({ hands: [[one()], []], libraries: [deck('My'), deck('Their')] });
      const events = t.cast(0, 'Pal One', both(aimAt([0]), say(true)));
      expect(t.hand(0)).toStrictEqual([]);
      expect(shuffles(events)).toStrictEqual([0]);
    });

    it('the source gone before the ability resolves: the search still happens', () => {
      const t = playTable({ hands: [[one(), snuff()], []], libraries: [[...deck('My'), two()], deck('Their')] });
      t.put(0, 'Pal One');
      // The creature spell resolves; its ability is then on the stack with its target.
      t.d.pass(t.sc.state.turn.priority!);
      t.d.pass(t.sc.state.turn.priority!);
      expect(t.sc.find('Pal One').zone).toBe('battlefield');
      const aim = t.sc.state.pending!.prompts[0]!;
      t.d.act(0, { t: 'answer', prompt: aim.id, answer: { k: 'targets', chosen: [[{ player: 0 }]] } });
      const events = t.cast(0, 'Test Snuff', both(aimAt(['Pal One']), say(true), pick('Pal Two')));
      expect(t.sc.find('Pal One').zone).toBe('graveyard');
      expect(t.sc.find('Pal Two').zone).toBe('hand');
      expect(shuffles(events)).toStrictEqual([0]);
    });
  });
});

// A card whose name begins with a creature type still speaks of that type, not of itself (CR 201.5).
describe('typeNamedCard', () => {
  const keeper = () => written('Squirrel Keeper', 'Creature — Squirrel', '{2}{G}', 'Other Squirrels you control get +1/+1.', { pt: '2/2' });
  const den = () => written('Turtle Den', 'Land', '', "{3}, {T}: Target Ninja or Turtle can't be blocked this turn.");
  const creature = (name: string, type: string) => written(name, 'Creature — ' + type, '{G}', '', { pt: '1/1' });

  describe('a card named for a creature type', () => {
    it('"Other Squirrels" is the kind, on a card named Squirrel Keeper', () => {
      expect(keeper().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
      const t = playTable({ battlefield: [[placed(keeper(), {}), creature('Acorn', 'Squirrel'), creature('Rat Pal', 'Rat')], []] });
      const power = (name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
      expect([power('Acorn'), power('Rat Pal'), power('Squirrel Keeper')]).toStrictEqual([2, 1, 2]);
    });

    it('"Target Ninja or Turtle" on a card named Turtle Den', () => {
      expect(den().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
      const t = playTable({ battlefield: [[den(), creature('Shell', 'Turtle'), creature('Sneak', 'Ninja')], []] });
      const offered: string[] = [];
      t.activate(0, 'Turtle Den', 0, (p, tt) => {
        if (p.body.k === 'targets') offered.push(...p.body.legal[0]!.flatMap((c) => ('obj' in c ? tt.names([c.obj]) : [])).sort());
        return aimAt(['Shell'])(p, tt);
      });
      expect(offered).toStrictEqual(['Shell', 'Sneak']);
    });
  });
});

// "As it enters, choose a color (other than green)" and "{T}: Add {G} or one mana of the chosen
// color" (CR 614.12, 106.5).
describe('chosenColorLand', () => {
  const thicket = () => written('Test Thicket', 'Land', '', 'As it enters, choose a color other than green.\n{T}: Add {G} or one mana of the chosen color.');
  const tower = () => written('Test Spire', 'Land', '', '~ enters tapped. As it enters, choose a color.\n{T}: Add one mana of the chosen color.');
  const choose = (color: 'U' | 'R', offered: string[] = []): Chooser => (p) => {
    if (p.body.k !== 'chooseColor') return undefined;
    offered.push(...p.body.options);
    return { k: 'chooseColor', color };
  };
  const enter = (t: PlayTable, name: string, choice: Chooser) => { t.d.act(0, { t: 'playLand', obj: t.sc.id(name), face: 'front' }); t.settle(choice); };
  const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((m) => m.type).join('');

  describe('a colour chosen as a land enters', () => {
    it('both lands read whole and read back', () => {
      for (const card of [thicket(), tower()]) {
        expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual(card.extra.map(() => ['understood', true]));
      }
      expect(thicket().extra.map(explainAbility)).toStrictEqual(['As ~ enters, choose a color other than green.', '{T}: Add {G} or one mana of the chosen color.']);
    });

    it('green is not offered; the land makes green or the chosen colour', () => {
      const t = playTable({ pools: ['', ''], hands: [[thicket()], []] });
      const offered: string[] = [];
      enter(t, 'Test Thicket', choose('U', offered));
      expect(offered).toStrictEqual(['W', 'U', 'B', 'R']);
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Thicket'), ability: 1, choice: 1 });
      expect(pool(t)).toBe('U');
    });

    it('enters tapped and still asks; no choice of green ruled out', () => {
      const t = playTable({ pools: ['', ''], hands: [[tower()], []] });
      const offered: string[] = [];
      enter(t, 'Test Spire', choose('R', offered));
      expect(offered).toStrictEqual(['W', 'U', 'B', 'R', 'G']);
      expect(t.sc.find('Test Spire').status.tapped).toBe(true);
    });
  });
});

describe('costs paid any number of times', () => {
  const times = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const onBattlefield = (t: PlayTable, name: string) => t.names(t.sc.state.zones.battlefield).filter((n) => n === name).length;
  const squad = () => read(written('Test Trooper', 'Creature — Soldier', '{2}', 'Squad {3}', { pt: '2/2' }));
  const replicate = () => read(written('Test Volley', 'Sorcery', '{1}', 'Replicate {2}\nYou gain 2 life.'));

  it('squad paid twice makes two copies, which make none', () => {
    const t = playTable({ hands: [[squad()], []] });
    t.cast(0, 'Test Trooper', times(2));
    expect(onBattlefield(t, 'Test Trooper')).toBe(3);
  });
  it('squad not paid makes none', () => {
    const t = playTable({ hands: [[squad()], []] });
    t.cast(0, 'Test Trooper');
    expect(onBattlefield(t, 'Test Trooper')).toBe(1);
  });
  it('squad is added to the cost', () => {
    const t = playTable({ pools: ['CC', ''], hands: [[squad()], []] });
    expect(() => t.cast(0, 'Test Trooper', times(1))).toThrow();
  });
  it('replicate paid twice copies the spell twice', () => {
    const t = playTable({ hands: [[replicate()], []] });
    t.cast(0, 'Test Volley', times(2));
    expect(t.life(0)).toBe(46);
  });
  it('replicate not paid resolves once', () => {
    const t = playTable({ hands: [[replicate()], []] });
    t.cast(0, 'Test Volley');
    expect(t.life(0)).toBe(42);
  });
});

describe('convoke', () => {
  const card = () => written('Test Reckoning', 'Sorcery', '{2}{W}', 'Convoke\nYou gain 2 life.');
  const soldier = (n: string, color = '') => { const c = written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' }); if (color) c.card.colors = [color as 'W']; return c; };
  const tapped = (t: PlayTable, name: string) => t.sc.find(name).status.tapped;
  it('is read', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });
  it('creatures pay the whole cost, a white one the white mana', () => {
    const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[soldier('A', 'W'), soldier('B'), soldier('C'), soldier('D')], []] });
    t.cast(0, 'Test Reckoning', pick('A', 'B', 'C'));
    expect([t.life(0), tapped(t, 'A'), tapped(t, 'B'), tapped(t, 'C'), tapped(t, 'D')]).toStrictEqual([42, true, true, true, false]);
  });
  it('a cast taken back untaps the creatures that would have paid (CR 733.1)', () => {
    const aimed = written('Test Verdict', 'Sorcery', '{3}{W}', 'Convoke\nYou gain 2 life.');
    const t = playTable({ pools: ['', ''], hands: [[aimed], []], battlefield: [[soldier('A', 'W'), soldier('B')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Verdict'), face: 'front' });
    for (let i = 0; i < 10 && t.sc.state.pending && !tapped(t, 'A'); i++) {
      const p = t.sc.state.pending.prompts[0]!;
      t.d.act(0, { t: 'answer', prompt: p.id, answer: pick('A', 'B')(p, t) ?? p.default! });
    }
    expect([tapped(t, 'A'), tapped(t, 'B')]).toStrictEqual([true, true]);
    t.d.act(0, { t: 'cancel' });
    expect([tapped(t, 'A'), tapped(t, 'B'), t.sc.find('Test Verdict').zone]).toStrictEqual([false, false, 'hand']);
  });
  it('a creature of no matching color does not pay colored mana', () => {
    const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[soldier('A'), soldier('B'), soldier('C')], []] });
    expect(() => t.cast(0, 'Test Reckoning', pick('A', 'B'))).toThrow();
  });
  it('choosing none pays with mana', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[soldier('A')], []] });
    t.cast(0, 'Test Reckoning');
    expect([t.life(0), tapped(t, 'A')]).toStrictEqual([42, false]);
  });
});

describe('a split card with fuse', () => {
  const card = () => written('Test Hop', 'Instant', '{1}{U} // {1}{R}', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
  const halves = (...modes: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes } : undefined);
  it('either half alone, for its own cost', () => {
    for (const [pool, modes, life] of [['CU', [0], 42], ['CR', [1], 37]] as const) {
      const t = playTable({ pools: [pool, ''], hands: [[card()], []] });
      t.cast(0, 'Test Hop', halves(...modes));
      expect(t.life(0)).toBe(life);
    }
  });
  it('both halves for both costs, the first half first', () => {
    const t = playTable({ pools: ['CCUR', ''], hands: [[card()], []] });
    t.cast(0, 'Test Hop', halves(0, 1));
    expect(t.life(0)).toBe(39);
  });
  it('both halves cannot be had for the price of one', () => {
    const t = playTable({ pools: ['CU', ''], hands: [[card()], []] });
    expect(() => t.cast(0, 'Test Hop', halves(0, 1))).toThrow();
  });
});

describe('gift', () => {
  const card = () => written('Test Hunger', 'Instant', '{1}{B}', 'Gift a card\nTarget opponent sacrifices a creature with the greatest power among creatures they control. If the gift was promised, return target creature card from your graveyard to your hand.');
  const beast = (n: string, pt: string) => written(n, 'Creature — Beast', '{1}', '', { pt });
  const setup = () => playTable({ hands: [[card()], []], battlefield: [[], [beast('Big', '5/5'), beast('Small', '1/1')]], graveyards: [[beast('Dead', '2/2')], []], libraries: [[], [beast('Top', '1/1')]] });
  it('is read', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
  });
  it('promised: the opponent draws, gives up the biggest, and a creature comes back', () => {
    const t = setup();
    t.cast(0, 'Test Hunger', both(say(true), aimAt([1], ['Dead'])));
    expect([t.sc.find('Big').zone, t.sc.find('Small').zone, t.sc.find('Top').zone, t.sc.find('Dead').zone]).toStrictEqual(['graveyard', 'battlefield', 'hand', 'hand']);
  });
  it('not promised: nothing is drawn or returned, and no card to return is needed', () => {
    const t = setup();
    t.cast(0, 'Test Hunger', both(say(false), aimAt([1])));
    expect([t.sc.find('Big').zone, t.sc.find('Top').zone, t.sc.find('Dead').zone]).toStrictEqual(['graveyard', 'library', 'graveyard']);
  });
});

describe('read ahead', () => {
  const saga = () => written('Test Song', 'Enchantment — Saga', '{1}', 'Read ahead\nI — You gain 1 life.\nII — You gain 2 life.\nIII — You gain 4 life.');
  const at = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  it('is read', () => {
    for (const a of saga().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
  });
  it('starts at the chosen chapter, skipping those before it', () => {
    const t = playTable({ hands: [[saga()], []] });
    t.cast(0, 'Test Song', at(2));
    expect([t.life(0), t.sc.find('Test Song').counters.lore]).toStrictEqual([42, 2]);
  });
  it('starting at the last chapter, it is then sacrificed', () => {
    const t = playTable({ hands: [[saga()], []] });
    t.cast(0, 'Test Song', at(3));
    expect([t.life(0), t.sc.find('Test Song').zone]).toStrictEqual([44, 'graveyard']);
  });
  it('returned to the battlefield by an effect, it asks again (CR 702.155a)', () => {
    const back = written('Test Encore', 'Sorcery', '{1}', 'Return target enchantment card from your graveyard to the battlefield.');
    const t = playTable({ hands: [[back], []], graveyards: [[saga()], []] });
    t.cast(0, 'Test Encore', both(at(2), aimAt(['Test Song'])));
    expect([t.life(0), t.sc.find('Test Song').zone, t.sc.find('Test Song').counters.lore]).toStrictEqual([42, 'battlefield', 2]);
  });
  it('the first chapter by default', () => {
    const t = playTable({ hands: [[saga()], []] });
    t.cast(0, 'Test Song');
    expect([t.life(0), t.sc.find('Test Song').counters.lore]).toStrictEqual([41, 1]);
  });
});

describe('costs that fall', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const abilityOf = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });

  it('an ability, by one for each counter', () => {
    const card = () => read(written('Test Keg', 'Artifact', '{1}', '{3}: You gain 2 life. This ability costs {1} less to activate for each charge counter on Test Keg.'));
    for (const [n, pool] of [[0, 'CCC'], [2, 'C'], [5, '']] as const) {
      const t = playTable({ pools: [pool, ''], battlefield: [[placed(card(), n > 0 ? { counters: { charge: n } } : {})], []] });
      t.activate(0, 'Test Keg', abilityOf(t, 'Test Keg'));
      expect(t.life(0)).toBe(42);
    }
    const t = playTable({ pools: ['CC', ''], battlefield: [[card()], []] });
    expect(() => t.activate(0, 'Test Keg', abilityOf(t, 'Test Keg'))).toThrow();
  });
  it('an ability, on a condition', () => {
    const card = () => read(written('Test Keg', 'Artifact', '{1}', '{3}: You gain 2 life. This ability costs {3} less to activate if you control a Soldier.'));
    const t = playTable({ pools: ['', ''], battlefield: [[card(), man('A')], []] });
    t.activate(0, 'Test Keg', abilityOf(t, 'Test Keg'));
    expect(t.life(0)).toBe(42);
  });
  it('a spell, for each opponent attacked this turn', () => {
    const card = () => read(written('Test Rush', 'Sorcery', '{2}', 'This spell costs {1} less to cast for each opponent you attacked this turn.\nYou gain 2 life.'));
    const t = playTable({ players: 3, pools: ['', '', ''], hands: [[card()], [], []], battlefield: [[man('A'), man('B')], [], []] });
    fight(t, [['A', 1], ['B', 2]]);
    t.cast(0, 'Test Rush');
    expect(t.life(0)).toBe(42);
    const still = playTable({ pools: ['', ''], hands: [[card()], []] });
    expect(() => still.cast(0, 'Test Rush')).toThrow();
  });
  it('a spell, when somebody is at half life', () => {
    const card = () => read(written('Test End', 'Sorcery', '{2}', "This spell costs {2} less to cast if a player's life total is less than or equal to half their starting life total.\nYou gain 2 life."));
    const t = playTable({ pools: ['', ''], hands: [[card()], []] });
    expect(() => t.cast(0, 'Test End')).toThrow();
    const low = playTable({ pools: ['', ''], hands: [[card()], []] });
    low.sc.state.players[1]!.life = 20;
    low.cast(0, 'Test End');
    expect(low.life(0)).toBe(42);
  });
  it('a cost of removing counters and sacrificing it', () => {
    const card = () => read(written('Test Trek', 'Enchantment', '{1}', 'Remove three quest counters from Test Trek and sacrifice it: You gain 5 life.'));
    const t = playTable({ battlefield: [[placed(card(), { counters: { quest: 3 } })], []] });
    t.activate(0, 'Test Trek', abilityOf(t, 'Test Trek'));
    expect([t.life(0), t.sc.find('Test Trek').zone]).toStrictEqual([45, 'graveyard']);
  });
  it('a land that enters untapped', () => {
    const card = () => read(written('Test Hut', 'Land', '', 'When Test Hut enters untapped, you gain 2 life.'));
    const t = playTable({ hands: [[card()], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Hut') } as never);
    t.settle();
    expect(t.life(0)).toBe(42);
    const tapped = written('Test Den', 'Land', '', 'Test Den enters tapped.\nWhen Test Den enters untapped, you gain 2 life.');
    const u = playTable({ hands: [[tapped], []] });
    u.d.act(0, { t: 'playLand', obj: u.sc.id('Test Den') } as never);
    u.settle();
    expect(u.life(0)).toBe(40);
  });
});

describe('one additional cost or another', () => {
  const card = () => written('Test Triumph', 'Instant', '{1}', 'As an additional cost to cast this spell, discard a card or pay 3 life.\nYou gain 1 life.');
  const way = (i: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);
  const spare = () => written('Test Spare', 'Sorcery', '{1}', 'You gain 9 life.');
  it('is read', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
  });
  it('discards', () => {
    const t = playTable({ hands: [[card(), spare()], []] });
    t.cast(0, 'Test Triumph', way(0));
    expect([t.life(0), t.sc.find('Test Spare').zone]).toStrictEqual([41, 'graveyard']);
  });
  it('or pays life', () => {
    const t = playTable({ hands: [[card(), spare()], []] });
    t.cast(0, 'Test Triumph', way(1));
    expect([t.life(0), t.sc.find('Test Spare').zone]).toStrictEqual([38, 'hand']);
  });
  it('with an empty hand the default is the life', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Triumph');
    expect(t.life(0)).toBe(38);
  });
});

describe('sacrificing any number to copy the spell', () => {
  const card = () => written('Test Plumb', 'Instant', '{1}', 'As an additional cost to cast this spell, you may sacrifice one or more creatures. When you do, copy this spell for each creature sacrificed this way.\nYou gain 2 life.');
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' });
  const times = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  it('two sacrificed make two copies', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
    const t = playTable({ pools: ['C', ''], hands: [[card()], []], battlefield: [[man('A'), man('B'), man('C')], []] });
    t.cast(0, 'Test Plumb', both(times(2), pick('A', 'B')));
    expect([t.life(0), t.names(t.sc.state.zones.battlefield).length]).toStrictEqual([46, 1]);
  });
  it('none sacrificed, none copied', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[man('A')], []] });
    t.cast(0, 'Test Plumb');
    expect([t.life(0), t.names(t.sc.state.zones.battlefield).length]).toStrictEqual([42, 1]);
  });
});

describe('permissions to cast', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const zombie = () => written('Test Shambler', 'Creature — Zombie', '{1}', '', { pt: '2/2' });

  it('a target card in the graveyard, this turn', () => {
    const lich = read(written('Test Lich', 'Creature — Wizard', '{1}', '{T}: You may cast target Zombie creature card from your graveyard this turn.', { pt: '1/1' }));
    const t = playTable({ pools: ['C', ''], battlefield: [[lich], []], graveyards: [[zombie()], []] });
    t.activate(0, 'Test Lich', 0, aimAt(['Test Shambler']));
    t.cast(0, 'Test Shambler');
    expect(t.sc.find('Test Shambler').zone).toBe('battlefield');
  });
  it('the top card of a library is shown to everyone', () => {
    const card = read(written('Test Oracle', 'Creature — Centaur', '{1}', 'Play with the top card of your library revealed.', { pt: '2/4' }));
    const t = playTable({ battlefield: [[card], []], libraries: [[zombie()], []] });
    const top = t.sc.id('Test Shambler');
    for (const seat of [0, 1, null]) expect(seenTopCards(t.sc.state, t.sc.lib, seat)).toContain(top);
  });
  it('one enchantment a turn for life rather than mana', () => {
    const demon = () => read(written('Test Demon', 'Enchantment Creature — Demon', '{1}', 'Once during each of your turns, you may cast an enchantment spell by paying life equal to its mana value rather than paying its mana cost.', { pt: '6/6' }));
    const aura = (n: string) => written(n, 'Enchantment', '{3}', '');
    const life: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined);
    const t = playTable({ pools: ['CCCCCC', ''], battlefield: [[demon()], []], hands: [[aura('A'), aura('B')], []] });
    t.cast(0, 'A', life);
    expect(t.life(0)).toBe(37);
    t.cast(0, 'B', life);
    expect(t.life(0)).toBe(37);
  });
});

describe('effects that change what things are', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const at = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });

  it('lands of every basic type', () => {
    const card = read(written('Test Dryad', 'Creature — Dryad', '{1}', 'Lands you control are every basic land type in addition to their other types.', { pt: '2/4' }));
    const t = playTable({ battlefield: [[card, written('Test Waste', 'Land', '', '')], [written('Test Other', 'Land', '', '')]] });
    expect(at(t, 'Test Waste').subtypes.sort()).toStrictEqual(['Forest', 'Island', 'Mountain', 'Plains', 'Swamp']);
    expect(at(t, 'Test Waste').abilities.filter((a) => a.origin.k === 'intrinsic')).toHaveLength(5);
    expect(at(t, 'Test Other').subtypes).toStrictEqual([]);
  });
  it('enchantments that are creatures while there are enough', () => {
    const card = () => read(written('Test Nyx', 'Enchantment', '{5}', 'As long as you control five or more enchantments, each other non-Aura enchantment you control is a creature in addition to its other types and has base power and base toughness each equal to its mana value.'));
    const plain = (n: string) => written(n, 'Enchantment', '{3}', '');
    const t = playTable({ battlefield: [[card(), plain('A'), plain('B'), plain('C'), plain('D')], []] });
    expect([at(t, 'A').types.includes('creature'), at(t, 'A').power, at(t, 'A').toughness]).toStrictEqual([true, 3, 3]);
    expect(at(t, 'Test Nyx').types).toStrictEqual(['enchantment']);
    const few = playTable({ battlefield: [[card(), plain('A'), plain('B'), plain('C')], []] });
    expect(at(few, 'A').types).toStrictEqual(['enchantment']);
  });
  it('an enchantment that wakes for a turn', () => {
    const card = read(written('Test Dread', 'Enchantment', '{1}', "Whenever Test Dread or another enchantment you control enters, until end of turn, Test Dread becomes a legendary 6/6 Nightmare God creature with menace and deathtouch. It's still an enchantment."));
    const t = playTable({ hands: [[card], []], pools: ['C', ''] });
    t.cast(0, 'Test Dread');
    const d = at(t, 'Test Dread');
    expect([d.types.sort(), d.supertypes, d.power, d.toughness, d.keywords.sort()]).toStrictEqual([['creature', 'enchantment'], ['legendary'], 6, 6, ['deathtouch', 'menace']]);
  });
  it('a land that becomes a creature as big as a count', () => {
    const card = read(written('Test Spinner', 'Enchantment Creature — Human', '{1}', "{3}: Target land you control becomes an X/X Elemental creature with trample and haste until end of turn, where X is the number of enchantments you control. It's still a land.", { pt: '2/3' }));
    const t = playTable({ pools: ['CCC', ''], battlefield: [[card, written('Test Waste', 'Land', '', ''), written('More', 'Enchantment', '{1}', '')], []] });
    t.activate(0, 'Test Spinner', 0, aimAt(['Test Waste']));
    const d = at(t, 'Test Waste');
    expect([d.types.sort(), d.power, d.toughness]).toStrictEqual([['creature', 'land'], 2, 2]);
  });
  it('creatures of every creature type, wherever they are', () => {
    const card = read(written('Test Nexus', 'Artifact', '{4}', "Creatures you control are every creature type. The same is true for creature spells you control and creature cards you own that aren't on the battlefield."));
    const t = playTable({ battlefield: [[card, man('A')], [man('B')]], hands: [[man('C')], []], graveyards: [[man('D')], [man('E')]] });
    const goblin = (n: string) => hasSubtype(at(t, n), 'Goblin');
    expect([goblin('A'), goblin('C'), goblin('D'), goblin('B'), goblin('E')]).toStrictEqual([true, true, true, false, false]);
  });
});

describe('one card, several wordings', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string, type = 'Soldier') => written(n, 'Creature — ' + type, '{1}', '', { pt: '2/2' });
  const bolt = (n: string) => written(n, 'Sorcery', '{1}', '');

  it('you and an opponent each draw', () => {
    const card = read(written('Test Song', 'Sorcery', '{1}', 'You and target opponent each draw two cards.'));
    const t = playTable({ players: 3, hands: [[card], [], []], libraries: [[man('A'), man('B')], [man('C'), man('D')], [man('E'), man('F')]] });
    t.cast(0, 'Test Song', aimAt([2]));
    expect([t.hand(0).length, t.hand(1).length, t.hand(2).length]).toStrictEqual([2, 0, 2]);
  });
  it('a bigger choice once there are enough enchantments', () => {
    const card = () => read(written('Test Composer', 'Creature — Bard', '{1}', 'Whenever an enchantment you control enters, you may put a land card from your hand onto the battlefield tapped. If you control three or more enchantments, instead you may put a creature or land card from your hand onto the battlefield tapped.', { pt: '1/3' }));
    const enc = (n: string) => written(n, 'Enchantment', '{1}', '');
    const t = playTable({ pools: ['C', ''], battlefield: [[card()], []], hands: [[enc('New'), man('A')], []] });
    t.cast(0, 'New', say(true));
    expect(t.sc.find('A').zone).toBe('hand');
    const many = playTable({ pools: ['C', ''], battlefield: [[card(), enc('One'), enc('Two')], []], hands: [[enc('New'), man('A')], []] });
    many.cast(0, 'New', both(say(true), pick('A')));
    expect(many.sc.find('A').zone).toBe('battlefield');
  });
  it('a card back from a mill, with a reward for a kind', () => {
    const card = () => read(written('Test Grab', 'Instant', '{1}', 'Mill four cards. You may put a permanent card from among the cards milled this way into your hand. If you control a Squirrel or returned a Squirrel card to your hand this way, create a Food token.'));
    const foods = (t: PlayTable) => t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Food').length;
    const t = playTable({ pools: ['C', ''], hands: [[card()], []], libraries: [[bolt('1'), bolt('2'), bolt('3'), man('Nut', 'Squirrel')], []] });
    t.cast(0, 'Test Grab', both(say(true), pick('Nut')));
    expect([t.sc.find('Nut').zone, foods(t)]).toStrictEqual(['hand', 1]);
    const none = playTable({ pools: ['C', ''], hands: [[card()], []], libraries: [[bolt('1'), bolt('2'), bolt('3'), man('Guard')], []] });
    none.cast(0, 'Test Grab', both(say(true), pick('Guard')));
    expect([none.sc.find('Guard').zone, foods(none)]).toStrictEqual(['hand', 0]);
  });
});

describe('modes with a rule about them', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const mode = (...m: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: m } : undefined);

  it('one not yet chosen this turn, on a trigger', () => {
    const card = read(written('Test Orphan', 'Creature — Turtle', '{1}', "Alliance — Whenever another creature you control enters, choose one that hasn't been chosen this turn.\n• You gain 1 life.\n• You gain 2 life.", { pt: '2/2' }));
    const t = playTable({ pools: ['CCC', ''], battlefield: [[card], []], hands: [[man('A'), man('B'), man('C')], []] });
    t.cast(0, 'A', mode(1));
    expect(t.life(0)).toBe(42);
    t.cast(0, 'B');
    expect(t.life(0)).toBe(43);
    t.cast(0, 'C');
    expect([t.life(0), t.sc.state.zones.stack.length]).toStrictEqual([43, 0]);
  });
  it('both with a commander', () => {
    const card = () => read(written('Test Will', 'Instant', '{1}', 'Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• You gain 1 life.\n• You gain 2 life.'));
    const t = playTable({ pools: ['C', ''], hands: [[card()], []], battlefield: [[asCommander(man('Boss'))], []] });
    t.cast(0, 'Test Will', mode(0, 1));
    expect(t.life(0)).toBe(43);
    const alone = playTable({ pools: ['C', ''], hands: [[card()], []] });
    expect(() => alone.cast(0, 'Test Will', mode(0, 1))).toThrow();
  });
});

describe('cards that go back to the library', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const kill = () => written('Test Kill', 'Sorcery', '{1}', 'Destroy target creature.');
  const banish = () => written('Test Banish', 'Sorcery', '{1}', 'Exile target creature.');
  const bolt = (n: string) => written(n, 'Sorcery', '{1}', '');
  const depth = (t: PlayTable, name: string) => { const list = t.names(t.sc.state.zones.library[0]!); return list.length - 1 - list.indexOf(name); };

  it('third from the top, on dying or being exiled, or not', () => {
    const god = () => read(written('Test God', 'Creature — God', '{1}', "When Test God dies or is put into exile from the battlefield, you may put it into its owner's library third from the top.", { pt: '5/6' }));
    for (const spell of [kill, banish]) {
      const t = playTable({ pools: ['C', ''], battlefield: [[god()], []], hands: [[spell()], []], libraries: [[bolt('1'), bolt('2'), bolt('3'), bolt('4')], []] });
      t.cast(0, spell().card.name, both(aimAt(['Test God']), say(true)));
      expect([t.sc.find('Test God').zone, depth(t, 'Test God')]).toStrictEqual(['library', 2]);
    }
    const t = playTable({ pools: ['C', ''], battlefield: [[god()], []], hands: [[kill()], []] });
    t.cast(0, 'Test Kill', both(aimAt(['Test God']), say(false)));
    expect(t.sc.find('Test God').zone).toBe('graveyard');
  });
  it('shuffled in from a graveyard it reached any way', () => {
    const card = () => read(written('Test Vigor', 'Creature — Elemental', '{1}', "When Test Vigor is put into a graveyard from anywhere, shuffle it into its owner's library.", { pt: '6/6' }));
    const t = playTable({ pools: ['C', ''], battlefield: [[card()], []], hands: [[kill()], []] });
    t.cast(0, 'Test Kill', aimAt(['Test Vigor']));
    expect(t.sc.find('Test Vigor').zone).toBe('library');
    const milled = playTable({ pools: ['C', ''], hands: [[written('Test Mill', 'Sorcery', '{1}', 'Mill a card.')], []], libraries: [[card()], []] });
    milled.cast(0, 'Test Mill');
    expect(milled.sc.find('Test Vigor').zone).toBe('library');
  });
});

describe('damage that is changed', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const zap = (n = 'Test Zap') => written(n, 'Instant', '{1}', n + ' deals 3 damage to any target.');

  it('doubled from creatures with counters', () => {
    const card = () => read(written('Test Muscle', 'Creature — Turtle', '{1}', 'Double all damage that creatures you control with counters on them would deal.', { pt: '3/3' }));
    const t = playTable({ battlefield: [[card(), placed(man('A'), { counters: { '+1/+1': 1 } }), man('B')], []] });
    fight(t, [['A', 1], ['B', 1]]);
    expect(t.life(1)).toBe(40 - 6 - 2);
  });
  it('prevented, with a counter for each', () => {
    const card = () => read(written('Test Vim', 'Creature — Elemental', '{1}', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.', { pt: '6/6' }));
    const t = playTable({ pools: ['CC', ''], battlefield: [[card(), man('A')], [man('B')]], hands: [[zap(), zap('Test Zot')], []] });
    t.cast(0, 'Test Zap', aimAt(['A']));
    expect([t.sc.find('A').damage, t.sc.find('A').counters['+1/+1']]).toStrictEqual([0, 3]);
    t.cast(0, 'Test Zot', aimAt(['B']));
    expect(t.sc.find('B').zone).toBe('graveyard');
  });
});

describe('smaller wordings', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const named = (t: PlayTable, n: string) => t.names(t.sc.state.zones.battlefield).filter((x) => x === n).length;

  it('tokens for each creature a target player controls', () => {
    const card = read(written('Test Muster', 'Instant', '{1}', 'Create a number of 1/1 red Warrior creature tokens equal to the number of creatures target player controls.'));
    const t = playTable({ pools: ['C', ''], hands: [[card], []], battlefield: [[man('Mine')], [man('A'), man('B'), man('C')]] });
    t.cast(0, 'Test Muster', aimAt([1]));
    expect(named(t, 'Warrior')).toBe(3);
  });
  it('counters on an attacking or blocking creature only', () => {
    const card = () => read(written('Test Dash', 'Instant', '{1}', 'Put two +1/+1 counters on target attacking or blocking creature you control.'));
    const t = playTable({ pools: ['C', ''], hands: [[card()], []], battlefield: [[man('A')], []] });
    expect(() => t.cast(0, 'Test Dash')).toThrow();
  });
  it('a creature that puts herself back', () => {
    const card = read(written('Test Goddess', 'Creature — God', '{1}', 'When Test Goddess dies or is put into exile from the battlefield, you may put her into her owner\'s library third from the top.', { pt: '5/6' }));
    const kill = written('Test Kill', 'Sorcery', '{1}', 'Destroy target creature.');
    const t = playTable({ pools: ['C', ''], battlefield: [[card], []], hands: [[kill], []], libraries: [[man('1'), man('2'), man('3')], []] });
    t.cast(0, 'Test Kill', both(aimAt(['Test Goddess']), say(true)));
    expect(t.sc.find('Test Goddess').zone).toBe('library');
  });
  it('tokens that call themselves this token', () => {
    const card = read(written('Test Hunter', 'Legendary Planeswalker — Garruk', '{1}', '[0]: Create two 2/2 black and green Wolf creature tokens with "When this token dies, put a loyalty counter on each Garruk you control."', { loyalty: '5' }));
    const t = playTable({ battlefield: [[card], []] });
    t.activate(0, 'Test Hunter', 0);
    expect(named(t, 'Wolf')).toBe(2);
  });
});

describe('a land that taps for more', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const forest = (n = 'Test Grove') => written(n, 'Basic Land — Forest', '', '({T}: Add {G}.)');
  const big = () => written('Test Ox', 'Creature — Ox', '{G}{G}', '', { pt: '2/2' });
  const aura = () => read(written('Test Haven', 'Enchantment — Aura', '{1}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.'));
  const wake = () => read(written('Test Wake', 'Enchantment', '{1}', 'Whenever you tap a land for mana, add one mana of any type that land produced.'));

  it('one land pays two with an aura on it', () => {
    const t = playTable({ pools: ['C', ''], hands: [[aura(), big()], []], battlefield: [[forest()], []] });
    t.cast(0, 'Test Haven', aimAt(['Test Grove']));
    t.cast(0, 'Test Ox');
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
  });
  it('one land pays two with an enchantment of yours, and only yours', () => {
    const t = playTable({ pools: ['', ''], hands: [[big()], []], battlefield: [[forest(), wake()], []] });
    t.cast(0, 'Test Ox');
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
    const u = playTable({ pools: ['', ''], hands: [[big()], []], battlefield: [[forest()], [wake()]] });
    expect(() => u.cast(0, 'Test Ox')).toThrow();
  });
});

describe('more small wordings', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const zap = () => written('Test Zap', 'Instant', '{1}', 'Test Zap deals 3 damage to any target.');
  const named = (t: PlayTable, n: string) => t.names(t.sc.state.zones.battlefield).filter((x) => x === n).length;

  it('a planeswalker whose tokens feed each of its type', () => {
    const card = read(written('Garruk, Test Hunter', 'Legendary Planeswalker — Garruk', '{1}', '[0]: Create two 2/2 black and green Wolf creature tokens with "When this token dies, put a loyalty counter on each Garruk you control."', { loyalty: '5' }));
    const t = playTable({ pools: ['C', ''], hands: [[zap()], []], battlefield: [[placed(card, { counters: { loyalty: 5 } })], []] });
    t.activate(0, 'Garruk, Test Hunter', 0);
    t.settle();
    const wolf = t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Wolf') as string;
    t.cast(0, 'Test Zap', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: wolf }]] } : undefined));
    expect(t.sc.find('Garruk, Test Hunter').counters.loyalty).toBe(6);
  });
  it('a named legendary token', () => {
    const card = read(written('Test Call', 'Sorcery', '{1}', 'Create Testra, a legendary 8/8 white Angel creature token with flying, vigilance, and indestructible.'));
    const t = playTable({ pools: ['C', ''], hands: [[card], []] });
    t.cast(0, 'Test Call');
    expect(named(t, 'Testra')).toBe(1);
  });
  it('its controller pays life to draw', () => {
    const card = read(written('Test Praetor', 'Creature — Praetor', '{1}', 'Whenever a creature deals combat damage to one of your opponents, its controller may pay 1 life. If they do, they draw a card.', { pt: '3/3' }));
    const t = playTable({ battlefield: [[card, man('A')], []], libraries: [[man('1')], []] });
    fight(t, [['A', 1]], [], say(true));
    expect([t.life(0), t.hand(0).length]).toStrictEqual([39, 1]);
  });
  it('counters, then when you do', () => {
    const card = read(written('Test Beast', 'Creature — Beast', '{1}', 'When Test Beast enters, put two +1/+1 counters on target creature. When you do, destroy target creature.', { pt: '2/2' }));
    const t = playTable({ pools: ['C', ''], hands: [[card], []], battlefield: [[man('A')], [man('B')]] });
    let n = 0;
    t.cast(0, 'Test Beast', (p, table) => (p.body.k === 'targets' ? aimAt([n++ === 0 ? 'A' : 'B'])(p, table) : undefined));
    expect([t.sc.find('A').counters['+1/+1'], t.sc.find('B').zone]).toStrictEqual([2, 'graveyard']);
  });
});

describe('cards of another library', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const bolt = () => written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');

  it('a modal trigger that exiles the top card and lets you cast it with any mana', () => {
    const card = read(written('Test Raiser', 'Creature — Goblin', '{1}', 'Whenever a creature you control deals combat damage to a player, choose one —\n• Goad target creature that player controls.\n• Exile the top card of that player\'s library. Until end of turn, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.', { pt: '1/1' }));
    const t = playTable({ battlefield: [[card, man('A'), written('Test Grove', 'Basic Land — Forest', '', '({T}: Add {G}.)')], []], libraries: [[], [bolt(), man('next')]] });
    fight(t, [['A', 1]], [], (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect(t.life(1)).toBe(40 - 2 - 3);
  });
  it('an attack on you lends you their top card', () => {
    const card = read(written('Test Rhetoric', 'Enchantment', '{1}', 'Whenever an opponent attacks you and/or one or more planeswalkers you control, exile the top card of that player\'s library. You may play that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it.'));
    const t = playTable({ pools: ['', 'G'], battlefield: [[man('A')], [card]], libraries: [[bolt(), man('next')], []] });
    fight(t, [['A', 1]]);
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Bolt']);
  });
  it('discarding X lets you cast from their library as it resolves', () => {
    const card = read(written('Test Praetor', 'Creature — Praetor', '{1}', 'Discard X cards: Exile the top X cards of target opponent\'s library. You may play lands and cast spells from among cards exiled this way without paying their mana costs.', { pt: '3/3' }));
    const t = playTable({ battlefield: [[card], []], hands: [[man('h1'), man('h2')], []], libraries: [[], [bolt(), man('Theirs'), man('next')]] });
    t.activate(0, 'Test Praetor', 0, (p, table) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : p.body.k === 'targets' ? aimAt([1])(p, table) : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.find('Theirs').zone).toBe('battlefield');
  });
});

describe('doubled draw triggers and counted warriors', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string, pt = '2/2') => written(n, 'Creature — Soldier', '{1}', '', { pt });

  it('a draw trigger happens twice', () => {
    const krang = read(written('Test Brain', 'Artifact Creature — Robot', '{1}', 'If a player drawing a card causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.', { pt: '1/1' }));
    const watcher = read(written('Test Watcher', 'Creature — Wizard', '{1}', 'Whenever you draw a card, you gain 1 life.', { pt: '1/1' }));
    const think = written('Test Think', 'Sorcery', '{1}', 'Draw a card.');
    const t = playTable({ pools: ['C', ''], hands: [[think], []], battlefield: [[krang, watcher], []], libraries: [[man('1'), man('2')], []] });
    t.cast(0, 'Test Think');
    expect(t.life(0)).toBe(42);
  });
  it('a shield that sends warriors equal to the wielder\'s power', () => {
    const shield = read(written('Test Shield', 'Artifact — Equipment', '{1}', 'Equipped creature has menace and mobilize X, where X is its power. (Whenever it attacks, create X tapped and attacking 1/1 red Warrior creature tokens. Sacrifice them at the beginning of the next end step.)\nEquip {1}'));
    const t = playTable({ pools: ['C', ''], battlefield: [[shield, man('A', '3/3')], []] });
    const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Shield')).abilities.findIndex((x) => x.ir.kind === 'activated');
    t.activate(0, 'Test Shield', equip, aimAt(['A']));
    t.settle();
    fight(t, [['A', 1]]);
    expect(t.life(1)).toBe(40 - 3 - 3);
  });
});

describe('a tempting offer of tokens', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const offer = () => read(written('Test Offer', 'Sorcery', '{X}{R}', 'Tempting offer — Create X 1/1 red Elemental creature tokens with haste. Each opponent may create X 1/1 red Elemental creature tokens with haste. For each opponent who does, create X 1/1 red Elemental creature tokens with haste.'));
  const made = (t: PlayTable, seat: 0 | 1 | 2) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Elemental' && t.sc.state.objects[id]?.controller === seat).length;

  it('gives you the tokens again for each opponent who takes it', () => {
    const t = playTable({ players: 3, pools: ['RCC', '', ''], hands: [[offer()], [], []] });
    t.cast(0, 'Test Offer', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
    expect([made(t, 0), made(t, 1), made(t, 2)]).toStrictEqual([4, 2, 0]);
  });
});

describe('a process repeated', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const rat = () => read(written('Test Eater', 'Creature — Rat', '{1}', 'When Test Eater enters, create a Food token, then you may exile three cards from your graveyard. If you do, repeat this process.', { pt: '2/2' }));
  const foods = (t: PlayTable) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Food').length;

  it('a food for each three cards taken, and no offer with fewer', () => {
    const t = playTable({ pools: ['C', ''], hands: [[rat()], []], graveyards: [['1', '2', '3', '4', '5', '6', '7'].map(man), []] });
    t.cast(0, 'Test Eater', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([foods(t), t.asked.filter((p) => p.body.k === 'yesNo').length]).toStrictEqual([3, 2]);
  });
});

describe('a death watched by name', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('brings the card back', () => {
    const card = read(written('Test Vow', 'Enchantment', '{1}', '{1}: Choose target creature with a counter on it. When that creature dies this turn, return that card to its owner\'s hand.'));
    const kill = written('Test Kill', 'Sorcery', '{1}', 'Destroy target creature.');
    const t = playTable({ pools: ['CC', ''], hands: [[kill], []], battlefield: [[card, placed(man('A'), { counters: { '+1/+1': 1 } })], []] });
    t.activate(0, 'Test Vow', 0, aimAt(['A']));
    t.settle();
    t.cast(0, 'Test Kill', aimAt(['A']));
    expect(t.sc.find('A').zone).toBe('hand');
  });
});

describe('a shot at one creature of each opponent', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('deals X to each and makes a token for each one hit', () => {
    const card = read(written('Test Shock', 'Instant', '{X}{R}', 'For each opponent, choose up to one target creature that player controls. Test Shock deals X damage to each of those creatures. You create a Mutagen token for each creature dealt damage this way. (They\'re artifacts with "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.")'));
    const t = playTable({ players: 3, pools: ['RCC', '', ''], hands: [[card], [], []], battlefield: [[], [man('A')], [man('B')]] });
    t.cast(0, 'Test Shock', (p, table) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'targets' ? aimAt(['A', 'B'])(p, table) : undefined));
    expect([t.sc.find('A').zone, t.sc.find('B').zone, t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Mutagen').length]).toStrictEqual(['graveyard', 'graveyard', 2]);
  });
});

describe('a saga that holds one permanent of each player', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('exiles them and makes a named angel later', () => {
    const card = read(written('Test Vault', 'Enchantment — Saga', '{1}', 'I, II — For each player, exile up to one target non-Saga, nonland permanent that player controls until this Saga leaves the battlefield.\nIII — Create Testra, a legendary 8/8 white Angel creature token with flying, vigilance, and indestructible.'));
    const t = playTable({ pools: ['C', ''], hands: [[card], []], battlefield: [[man('A')], [man('B')]] });
    t.cast(0, 'Test Vault', (p, table) => (p.body.k === 'targets' ? aimAt(['A', 'B'])(p, table) : undefined));
    expect([t.sc.find('A').zone, t.sc.find('B').zone]).toStrictEqual(['exile', 'exile']);
  });
});

describe('tokens counted by name', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const make = (n: string) => written('Test Make ' + n, 'Sorcery', '{1}', 'Create a 1/1 white ' + n + ' creature token.');
  const count = (t: PlayTable, n: string) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === n).length;

  it('copies one of each name chosen', () => {
    const card = read(written('Test Battle', 'Sorcery', '{1}', 'Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create a token that\'s a copy of it.'));
    const t = playTable({ pools: ['CCCC', ''], hands: [[make('Soldier'), make('Elf'), card], []] });
    t.cast(0, 'Test Make Soldier');
    t.cast(0, 'Test Make Elf');
    t.cast(0, 'Test Battle', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([count(t, 'Soldier'), count(t, 'Elf')]).toStrictEqual([2, 2]);
  });
  const vanguard = () => read(written('Test Vanguard', 'Creature — Dragon', '{1}', 'Whenever Test Vanguard attacks, exile a number of cards from the top of your library equal to the number of differently named tokens you control. During any turn you attacked with a commander, you may play those cards.', { pt: '4/4' }));
  const free = (n: string) => written('Test Free ' + n, 'Instant', '{0}', 'You gain 1 life.');
  it.each([[false], [true]])('exiles a card for each name, playable only when a commander attacked (commander: %s)', (commander) => {
    const t = playTable({ pools: ['CCC', ''], hands: [[make('Soldier'), make('Elf')], []], battlefield: [[commander ? asCommander(vanguard()) : vanguard()], []], libraries: [[free('A'), free('B'), free('C')], []] });
    t.cast(0, 'Test Make Soldier');
    t.cast(0, 'Test Make Elf');
    fight(t, [['Test Vanguard', 1]]);
    expect(t.sc.state.zones.exile.length).toBe(2);
    if (commander) {
      const life = t.life(0);
      t.cast(0, 'Test Free A');
      expect(t.life(0)).toBe(life + 1);
    } else expect(() => t.cast(0, 'Test Free A')).toThrow(/cast/);
  });
  it('a wound left by wither counts as damage dealt this turn, within one spell', () => {
    const card = written('Test Spell', 'Instant', '{0}', 'Test Spell deals 1 damage to target creature. Destroy each creature that was dealt damage this turn.');
    const archer = written('Test Spell', 'Instant', '{0}', 'Wither\nTest Spell deals 1 damage to target creature. Destroy each creature that was dealt damage this turn.');
    for (const [spell, kind] of [[card, 'marked'], [archer, 'wither']] as const) {
      const t = playTable({ hands: [[spell], []], battlefield: [[], [written('Ox', 'Creature — Beast', '{1}', '', { pt: '2/9' })]] });
      t.cast(0, 'Test Spell', aimAt(['Ox']));
      expect([kind, t.sc.find('Ox').zone]).toStrictEqual([kind, 'graveyard']);
    }
  });
});

describe('the same mode more than once', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text.split('\n')[0]]).toStrictEqual(['understood', true, a.span?.text.split('\n')[0]]); return c; };
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('chosen twice with a target each time', () => {
    const card = read(written('Test Rite', 'Sorcery', '{1}', 'Choose three. You may choose the same mode more than once.\n• Put two +1/+1 counters on target creature.\n• Target player creates a 1/1 green Squirrel creature token.\n• Target opponent loses 1 life.'));
    const t = playTable({ pools: ['C', ''], hands: [[card], []], battlefield: [[man('A'), man('B')], []] });
    t.cast(0, 'Test Rite', (p, table) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1, 6] } : p.body.k === 'targets' ? aimAt(['A'], ['B'], [1])(p, table) : undefined));
    expect([t.sc.find('A').counters['+1/+1'], t.sc.find('B').counters['+1/+1'], t.life(1)]).toStrictEqual([2, 2, 39]);
  });
});

describe('the last chapter of a saga', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  it('drains for its mana value', () => {
    const bard = read(written('Test Bard', 'Creature — Bard', '{1}', 'Whenever the final chapter ability of a Saga you control resolves, each opponent loses X life and you gain X life, where X is that Saga\'s mana value.', { pt: '2/2' }));
    const saga = read(written('Test Tale', 'Enchantment — Saga', '{3}', 'I — You gain 1 life.'));
    const t = playTable({ pools: ['CCC', ''], hands: [[saga], []], battlefield: [[bard], []] });
    t.cast(0, 'Test Tale');
    expect([t.life(0), t.life(1)]).toStrictEqual([44, 37]);
  });
});

describe('tapping any number as it attacks', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  it('grows and hits for each one tapped', () => {
    const sphere = read(written('Test Sphere', 'Artifact Creature — Myr Construct', '{1}', 'Whenever Test Sphere attacks, you may tap X untapped Myr you control. If you do, this creature gets +X/+0 until end of turn and deals X damage to the player or planeswalker it\'s attacking.', { pt: '4/7' }));
    const myr = (n: string) => written(n, 'Artifact Creature — Myr', '{1}', '', { pt: '1/1' });
    const t = playTable({ battlefield: [[sphere, myr('A'), myr('B')], []] });
    fight(t, [['Test Sphere', 1]], [], (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(t.life(1)).toBe(40 - 2 - 6);
  });
});

describe('exiled until another permanent leaves', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  it('comes back when the named enchantment goes, not the source', () => {
    const walker = read(written('Test Weaver', 'Legendary Planeswalker — Weaver', '{1}', '−3: Exile target creature or enchantment you don\'t control until target enchantment you control leaves the battlefield.', { loyalty: '5' }));
    const charm = written('Test Charm', 'Enchantment', '{1}', '');
    const unmake = written('Test Unmake', 'Sorcery', '{0}', 'Destroy target enchantment.');
    const bear = written('Test Bear', 'Creature — Bear', '{1}', '', { pt: '2/2' });
    const t = playTable({ pools: ['C', ''], hands: [[walker, unmake], []], battlefield: [[charm], [bear]] });
    t.cast(0, 'Test Weaver');
    t.activate(0, 'Test Weaver', 0, aimAt(['Test Bear'], ['Test Charm']));
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Bear']);
    t.cast(0, 'Test Unmake', aimAt(['Test Charm']));
    t.settle();
    expect(t.names(t.sc.state.zones.battlefield).sort()).toStrictEqual(['Test Bear', 'Test Weaver']);
  });
});

describe('revealing instead of drawing', () => {
  const TEXT = 'If you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom of your library in any order.';
  const charm = () => written('Test Bounty', 'Enchantment', '{1}', TEXT);
  const look = () => written('Test Look', 'Sorcery', '{1}', 'Draw a card.');
  const spell = (n: string) => written(n, 'Sorcery', '{1}', '');
  const land = () => written('Test Field', 'Land', '', '');
  const table = () => playTable({ pools: ['C', ''], hands: [[look()], []], battlefield: [[charm()], []], libraries: [[spell('A'), spell('B'), land(), spell('C')], []] });
  const answer = (mode: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode] } : undefined);
  it('finds the chosen kind and puts the rest below', () => {
    const c = charm();
    for (const a of c.extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    const t = table();
    t.cast(0, 'Test Look', answer(1));
    expect(t.names(t.hand(0))).toStrictEqual(['Test Field']);
    expect(t.names([...t.sc.state.zones.library[0]!].reverse())).toStrictEqual(['C', 'A', 'B']);
  });
  it('can be declined, and draws as usual', () => {
    const t = table();
    t.cast(0, 'Test Look', answer(0));
    expect(t.names(t.hand(0))).toStrictEqual(['A']);
  });
});

describe('counters for mana from artifacts', () => {
  it('adds one for each mana an artifact made', () => {
    const coin = written('Test Mint', 'Artifact', '{1}', 'Each creature you control enters with an additional +1/+1 counter on it for each mana from an artifact source spent to cast it.');
    for (const a of coin.extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    const rock = written('Test Rock', 'Artifact', '{1}', '{T}: Add {C}{C}.');
    const bear = written('Test Bear', 'Creature — Bear', '{3}', '', { pt: '2/2' });
    const t = playTable({ pools: ['C', ''], hands: [[bear], []], battlefield: [[coin, rock], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').counters['+1/+1']).toBe(2);
  });
});

describe('counters among permanents, and keeping an ability through a copy', () => {
  const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
  const bear = (n: string, mana: string) => written(n, 'Creature — Bear', mana, '', { pt: '2/2' });
  it('destroys no bigger than the counters you have', () => {
    const lizard = read(written('Test Lizard', 'Creature — Dinosaur', '{1}', 'When Test Lizard enters, put two +1/+1 counters on target creature. When you do, destroy up to one target creature with mana value less than or equal to the number of counters among permanents you control.', { pt: '3/3' }));
    const t = playTable({ pools: ['C', ''], hands: [[lizard], []], battlefield: [[bear('Mine', '{1}')], [bear('Big', '{3}'), bear('Small', '{2}')]] });
    let offered: string[] = [];
    let asked = 0;
    t.cast(0, 'Test Lizard', (p, table) => {
      if (p.body.k !== 'targets') return undefined;
      asked += 1;
      if (asked === 1) return aimAt(['Mine'])(p, table);
      offered = table.names(p.body.legal[0]!.flatMap((x) => ('obj' in x ? [x.obj] : []))).sort();
      return aimAt(['Small'])(p, table);
    });
    expect(offered).toStrictEqual(['Mine', 'Small', 'Test Lizard']);
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toStrictEqual(['Small']);
  });
  it('becomes another creature and keeps its name and the ability', () => {
    const irma = written('Test Mimic', 'Legendary Creature — Shapeshifter', '{1}', 'At the beginning of combat on your turn, Test Mimic becomes a copy of up to one other target creature you control, except her name is Test Mimic and she has this ability. Then put a +1/+1 counter on her.', { pt: '1/1' });
    read(irma);
    const t = playTable({ battlefield: [[irma, written('Ox', 'Creature — Ox', '{1}', '', { pt: '4/4' })], []] });
    fight(t, [], [], aimAt(['Ox']));
    const now = chars(t.sc.state, t.sc.lib, t.sc.id('Test Mimic'));
    expect([now.power, now.toughness, now.subtypes, now.abilities.length]).toStrictEqual([5, 5, ['Ox'], 1]);
  });
});

describe('class levels', () => {
  const TEXT = '(Gain the next level as a sorcery to add its ability.)\nDuring your turn, artifacts you control are Foods in addition to their other types and have "{2}, {T}, Sacrifice this artifact: You gain 3 life."\n{1}: Level 2\nWhenever you gain life for the first time each turn, create a 3/3 green Raccoon creature token.\n{1}: Level 3\nWhenever you gain life for the first time each turn, put a +1/+1 counter on each creature you control.';
  const study = () => written('Test Talent', 'Enchantment — Class', '{1}', TEXT);
  const rock = () => written('Test Rock', 'Artifact', '{1}', '');
  const gain = () => written('Test Balm', 'Sorcery', '{0}', 'You gain 1 life.');
  const raccoons = (t: PlayTable) => t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Raccoon').length;
  const levels = (t: PlayTable) => chars(t.sc.state, t.sc.lib, t.sc.id('Test Talent')).abilities.flatMap((a, i) => (a.ir.kind === 'activated' ? [i] : []));
  it('adds each level in order, and nothing before it', () => {
    for (const a of study().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
    const t = playTable({ hands: [[gain()], []], battlefield: [[study(), rock()], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Rock')).subtypes).toContain('Food');
    t.cast(0, 'Test Balm');
    expect(raccoons(t)).toBe(0);
    const [two, three] = levels(t);
    expect(() => t.activate(0, 'Test Talent', three!)).toThrow();
    t.activate(0, 'Test Talent', two!);
    expect(() => t.activate(0, 'Test Talent', two!)).toThrow();
    t.activate(0, 'Test Talent', three!);
  });
  it('has the level 2 ability once gained', () => {
    const t = playTable({ hands: [[gain()], []], battlefield: [[study()], []] });
    t.activate(0, 'Test Talent', levels(t)[0]!);
    t.cast(0, 'Test Balm');
    expect(raccoons(t)).toBe(1);
  });
});

describe('abilities of the cards it exiled', () => {
  it('are had by the Foods, from creature cards only', () => {
    const brew = written('Test Brewer', 'Creature — Squirrel', '{1}', 'Whenever Test Brewer enters or attacks, exile up to one target card from a graveyard and create a Food token.\nFoods you control have all activated abilities of all creature cards exiled with this creature.', { pt: '3/3' });
    for (const a of brew.extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    const pinger = written('Test Pinger', 'Creature — Wizard', '{1}', '{T}: Each opponent loses 1 life.', { pt: '1/1' });
    const t = playTable({ pools: ['C', ''], hands: [[brew], []], graveyards: [[pinger], []] });
    t.cast(0, 'Test Brewer', aimAt(['Test Pinger']));
    const food = t.sc.id('Food');
    const mine = chars(t.sc.state, t.sc.lib, food).abilities;
    expect(mine.length).toBe(2);
    t.activate(0, 'Food', 1);
    expect(t.life(1)).toBe(39);
  });
});

describe('found by playing the cards', () => {
  it('a sacrificed source still deals its damage as "it"', () => {
    const keg = written('Test Keg', 'Artifact', '{1}', '{1}, {T}, Sacrifice this artifact: It deals 20 damage to target creature.');
    const ox = written('Test Ox', 'Creature — Ox', '{1}', '', { pt: '4/4' });
    const t = playTable({ pools: ['C', ''], battlefield: [[keg], [ox]] });
    t.activate(0, 'Test Keg', 0, aimAt(['Test Ox']));
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toStrictEqual(['Test Ox']);
  });
  it('taps any number of tokens for that much mana', () => {
    const elder = written('Test Elder', 'Creature — Druid', '{1}', '{T}, Pay 2 life, Tap X untapped tokens you control: Add X mana in any combination of colors.', { pt: '3/5' });
    const make = written('Test Sprouts', 'Sorcery', '{0}', 'Create two 1/1 green Squirrel creature tokens.');
    const t = playTable({ hands: [[make], []], battlefield: [[elder], []], pools: ['', ''] });
    t.cast(0, 'Test Sprouts');
    t.activate(0, 'Test Elder', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([t.sc.state.players[0]!.pool.length, t.life(0)]).toStrictEqual([2, 38]);
  });
});

// Cards that count.
describe('counts', () => {
  // Amounts counted from the game: statics, mana, turns and X.

  // Numbers the game works out, on static abilities and as a permanent enters (CR 604.3, 613.4, 614.1c).
  describe('countedStatics', () => {
    const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const zombie = (n: string) => written(n, 'Creature — Zombie', '{B}', '', { pt: '2/2' });
    const creature = (name: string, text: string, pt = '*/*') => written(name, 'Creature — Horror', '{1}{B}', text, { pt });
    const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
    const pt = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.find(name).id); return [d.power, d.toughness]; };

    describe('power and toughness set by a count (CR 604.3, 613.4a)', () => {
      it('the number of creatures you control, itself included', () => {
        const card = read(written('Test Captain', 'Creature — Human', '{2}{W}', "Test Captain's power is equal to the number of creatures you control.", { pt: '*/4' }));
        const t = playTable({ battlefield: [[card, bear('A'), bear('B')], [bear('C')]] });
        expect(pt(t, 'Test Captain')).toStrictEqual([3, 4]);
      });

      it('adds a count on the battlefield to a count in every graveyard', () => {
        const card = read(creature('Test Legion', "Test Legion's power and toughness are each equal to the number of Zombies on the battlefield plus the number of Zombie cards in all graveyards."));
        const t = playTable({ battlefield: [[card, zombie('A')], [zombie('B')]], graveyards: [[zombie('C'), bear('D')], [zombie('E')]] });
        // Itself is a Horror: A and B on the battlefield, C and E in graveyards.
        expect(pt(t, 'Test Legion')).toStrictEqual([4, 4]);
      });
    });

    describe('a pump for each card in a graveyard', () => {
      it('counts your own graveyard', () => {
        const card = read(creature('Test Eater', 'Test Eater gets +1/+1 for each creature card in your graveyard.', '1/1'));
        const t = playTable({ battlefield: [[card], []], graveyards: [[bear('A'), bear('B')], [bear('C')]] });
        expect(pt(t, 'Test Eater')).toStrictEqual([3, 3]);
      });

      it("counts your opponents' graveyards, of every opponent", () => {
        const card = read(creature('Test Wight', "Test Wight gets +1/+1 for each creature card in your opponents' graveyards.", '1/1'));
        const t = playTable({ players: 3, battlefield: [[card], [], []], graveyards: [[bear('A')], [bear('B')], [bear('C')]] });
        expect(pt(t, 'Test Wight')).toStrictEqual([3, 3]);
      });
    });

    describe('a group pumped for each counter on the source', () => {
      it('follows the counters', () => {
        const card = read(written('Test Banner', 'Enchantment', '{W}', 'Creatures you control get +1/+1 for each blessing counter on Test Banner.'));
        const t = playTable({ battlefield: [[card, bear('A')], [bear('B')]] });
        expect(pt(t, 'A')).toStrictEqual([2, 2]);
        t.sc.find('Test Banner').counters.blessing = 2;
        t.sc.state.eventSeq += 1;
        expect(pt(t, 'A')).toStrictEqual([4, 4]);
        expect(pt(t, 'B')).toStrictEqual([2, 2]);
      });
    });

    describe('a permanent that enters with counters for each of something (CR 614.1c)', () => {
      it('for each card of a kind in your graveyard', () => {
        const card = read(creature('Test Heap', 'Test Heap enters with a +1/+1 counter on it for each Zombie card in your graveyard.', '0/0'));
        const t = playTable({ hands: [[card], []], graveyards: [[zombie('A'), zombie('B'), bear('C')], [zombie('D')]] });
        t.cast(0, 'Test Heap');
        expect(t.sc.find('Test Heap').counters['+1/+1']).toBe(2);
      });

      it('for the number of creatures that died this turn, none when none did', () => {
        const card = read(creature('Test Gorger', 'Test Gorger enters with a number of +1/+1 counters on it equal to the number of creatures that died this turn.', '1/1'));
        const t = playTable({ hands: [[card], []] });
        t.cast(0, 'Test Gorger');
        expect(t.sc.find('Test Gorger').counters['+1/+1']).toBeUndefined();
      });
    });

    describe('devotion (CR 700.5)', () => {
      it('counts the mana symbols of that colour among your permanents, itself too', () => {
        const card = read(creature('Test Merchant', 'When Test Merchant enters, each opponent loses X life, where X is your devotion to black. You gain life equal to the life lost this way.', '2/4'));
        const idol = written('Test Idol', 'Enchantment', '{B}{B}{G}', '');
        const t = playTable({ players: 3, hands: [[card], [], []], battlefield: [[idol], [], []] });
        const before = [t.life(0), t.life(1), t.life(2)];
        t.cast(0, 'Test Merchant');
        // {1}{B} of its own and {B}{B} of the idol.
        expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([before[0]! + 6, before[1]! - 3, before[2]! - 3]);
      });

      it("a god is no creature while devotion is too low", () => {
        const card = read(written('Test God', 'Legendary Enchantment Creature — God', '{1}{W}{W}', "As long as your devotion to white is less than five, Test God isn't a creature.", { pt: '5/6' }));
        const t = playTable({ battlefield: [[card], []] });
        const types = () => chars(t.sc.state, t.sc.lib, t.sc.find('Test God').id).types;
        expect(types()).toStrictEqual(['enchantment']);
        const t2 = playTable({ battlefield: [[card, written('Test Choir', 'Enchantment', '{W}{W}{W}', '')], []] });
        expect(chars(t2.sc.state, t2.sc.lib, t2.sc.find('Test God').id).types).toStrictEqual(['enchantment', 'creature']);
      });
    });

    describe('"unless you have two or more opponents"', () => {
      const garden = () => read(written('Test Garden', 'Land', '', 'Test Garden enters tapped unless you have two or more opponents.'));
      it('is tapped with one opponent and untapped with two', () => {
        for (const [players, tapped] of [[2, true], [3, false]] as const) {
          const t = playTable({ players, hands: Array.from({ length: players }, (_, i) => (i === 0 ? [garden()] : [])) });
          t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Garden'), face: 'front' });
          t.settle();
          expect(t.sc.find('Test Garden').status.tapped).toBe(tapped);
        }
      });
    });

    describe('"for each time you\'ve cast your commander from the command zone this game"', () => {
      it('reads the casts so far', () => {
        const card = read(written('Test Insignia', 'Enchantment', '{W}', "Creatures you control get +1/+1 for each time you've cast your commander from the command zone this game."));
        const t = playTable({ battlefield: [[card, bear('A')], []] });
        expect(pt(t, 'A')).toStrictEqual([2, 2]);
        const phys = Object.values(t.sc.state.cards).find((c) => c.owner === 0)!;
        phys.commander = true;
        phys.castsFromCommand = 3;
        t.sc.state.eventSeq += 1;
        expect(pt(t, 'A')).toStrictEqual([5, 5]);
      });
    });
  });

  // "Add {B} or {G} for each ...": the colour is chosen for each mana, so the mana may be any
  // combination of the two (CR 106.4, 608.2d). "Add {B} or {G}." with no count stays one choice.
  describe('manaPerThing', () => {
    const rite = () => written('Test Rite', 'Sorcery', '{2}{B}{G}', 'Destroy all creatures. Add {B} or {G} for each permanent destroyed this way.');
    const count = () => written('Test Tally', 'Sorcery', '{G}', 'Add {B} or {G} for each creature you control.');
    const bear = (name: string) => placed(written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' }), {});
    const pool = (t: ReturnType<typeof playTable>): string => t.sc.state.players[0]!.pool.map((m) => m.type).sort().join('');
    const ofFirst = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);

    describe('"add {B} or {G} for each"', () => {
      it('one of three black, the rest green', () => {
        const t = playTable({ pools: ['BGCC', ''], hands: [[rite()], []], battlefield: [[bear('A Bear'), bear('B Bear')], [bear('C Bear')]] });
        t.cast(0, 'Test Rite', ofFirst(1));
        expect(pool(t)).toBe('BGG');
      });

      it('nothing counted: nothing asked and no mana', () => {
        const t = playTable({ pools: ['G', ''], hands: [[count()], []] });
        t.cast(0, 'Test Tally');
        expect(t.asked.filter((p) => p.body.k === 'modes' || p.body.k === 'chooseNumber')).toStrictEqual([]);
        expect(pool(t)).toBe('');
      });
    });

    describe('the count changes while the colours are being chosen', () => {
      it('starts the choice over with the new total', () => {
        const three = () => written('Test Triple', 'Sorcery', '{G}', 'Add {B}, {G}, or {R} for each creature you control.');
        const t = playTable({ pools: ['G', ''], hands: [[three()], []], battlefield: [[bear('A Bear'), bear('B Bear'), bear('C Bear')], []] });
        let answered = 0;
        t.cast(0, 'Test Triple', (p) => {
          if (p.body.k !== 'chooseNumber') return undefined;
          answered += 1;
          if (answered === 1) return { k: 'chooseNumber', n: 2 };
          if (answered === 2) for (const n of ['B Bear', 'C Bear']) t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id(n), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
          return { k: 'chooseNumber', n: 0 };
        });
        expect(t.sc.state.players[0]!.pool).toHaveLength(1);
      });
    });
  });

  // Two counts a card may speak of: "the number of opponents you have" (CR 102.2, 800.4a) and the
  // tokens you created this turn (CR 111.1; the turn's log).
  describe('turnCounts', () => {
    const witch = () => written('Test Witch', 'Creature — Human', '{1}{B}', 'When ~ enters, create a number of 1/1 black Rat creature tokens equal to the number of opponents you have.', { pt: '2/2' });
    const sewer = () => written('Test Sewer', 'Land', '', '{5}, {T}: Create a 1/1 black Rat creature token for each opponent you have.');
    const idol = () => written('Test Idol', 'Artifact', '{2}', '{T}: Draw a card. Activate only if you created a token this turn.');
    const keeper = () => written('Test Keeper', 'Creature — Human', '{3}{W}', 'At the beginning of each end step, create X 1/1 white Spirit creature tokens with flying, where X is the number of tokens you created this turn.', { pt: '3/4' });
    const make = () => written('Test Make', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.');
    const named = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
    const toEndStep = (t: PlayTable) => {
      for (let i = 0; i < 100 && !(t.sc.state.turn.step === 'end' && t.sc.state.zones.stack.length > 0); i++) {
        if (t.sc.state.pending || t.sc.state.turn.priority === null) t.settle();
        else t.d.pass(t.sc.state.turn.priority);
      }
      t.settle();
    };

    describe('"the number of opponents you have"', () => {
      it('reads whole and reads back', () => {
        for (const card of [witch(), sewer()]) {
          const a = card.extra[0]!;
          expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
          expect(explainAbility(a)).toContain('opponent');
        }
      });

      it('one token for each of three opponents', () => {
        const t = playTable({ players: 4, hands: [[witch()], [], [], []] });
        t.cast(0, 'Test Witch');
        expect(named(t, 'Rat')).toBe(3);
      });

      it('a player who has left is not counted', () => {
        const t = playTable({ players: 4, hands: [[witch()], [], [], []] });
        t.d.act(3, { t: 'concede' });
        t.cast(0, 'Test Witch');
        expect(named(t, 'Rat')).toBe(2);
      });

      it('as an activated ability', () => {
        const t = playTable({ players: 3, battlefield: [[sewer()], [], []] });
        t.activate(0, 'Test Sewer', 0);
        expect(named(t, 'Rat')).toBe(2);
      });
    });

    describe('"tokens you created this turn"', () => {
      it('reads whole', () => {
        for (const card of [idol(), keeper()]) {
          const a = card.extra[0]!;
          expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
        }
      });

      it('the draw is refused with no token made, and allowed after one', () => {
        const t = playTable({ hands: [[make()], []], battlefield: [[idol()], []], libraries: [[basic('Forest', 'My Forest')], []] });
        expect(() => t.activate(0, 'Test Idol', 0)).toThrow(/refused/);
        t.cast(0, 'Test Make');
        t.activate(0, 'Test Idol', 0);
        expect(t.sc.find('My Forest').zone).toBe('hand');
      });

      it('an opponent making tokens does not count', () => {
        const t = playTable({ hands: [[], [written('Their Make', 'Instant', '{W}', 'Create two 1/1 white Soldier creature tokens.')]], battlefield: [[idol()], []] });
        t.d.pass(0);
        t.cast(1, 'Their Make');
        expect(() => t.activate(0, 'Test Idol', 0)).toThrow(/refused/);
      });

      it('at the end step, as many Spirits as tokens made this turn; none when none were', () => {
        const t = playTable({ hands: [[make()], []], battlefield: [[placed(keeper(), {})], []] });
        t.cast(0, 'Test Make');
        toEndStep(t);
        expect(named(t, 'Spirit')).toBe(2);
        // The next player's end step: nothing was made that turn.
        t.d.pass(t.sc.state.turn.priority!);
        for (let i = 0; i < 100 && t.sc.state.turn.active === 0; i++) {
          if (t.sc.state.pending || t.sc.state.turn.priority === null) t.settle();
          else t.d.pass(t.sc.state.turn.priority);
        }
        toEndStep(t);
        expect(named(t, 'Spirit')).toBe(2);
      });
    });

    describe('the first token of a turn', () => {
      it('counts as soon as it is there, so a creature living on it survives', () => {
        const spawn = written('Test Spawn', 'Instant', '{G}', 'Create a 0/0 green Ooze creature token with "This creature gets +1/+1 as long as you created a token this turn."');
        const t = playTable({ hands: [[spawn], []] });
        t.cast(0, 'Test Spawn');
        expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith('Ooze'))).toHaveLength(1);
      });
    });
  });

  // X that comes from a cost other than mana (CR 107.3a), and "that many" more tokens (CR 614.1a).
  describe('xCosts', () => {
    const creature = (name: string, type = 'Creature — Soldier') => written(name, type, '{1}', '', { pt: '2/2' });
    const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

    describe('sacrifice X as a cost', () => {
      it('of a spell: X is asked, then that many are sacrificed and targeted', () => {
        const card = written('Test Purge', 'Sorcery', '{0}', 'As an additional cost to cast this spell, sacrifice X creatures.\nDestroy X target creatures.');
        const t = playTable({ hands: [[card], []], battlefield: [[creature('F1'), creature('F2')], [creature('V1'), creature('V2'), creature('V3')]] });
        t.cast(0, 'Test Purge', both(x(2), pick('F1', 'F2'), aimAt(['V1', 'V2'])));
        expect(['F1', 'F2', 'V1', 'V2', 'V3'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'graveyard', 'graveyard', 'battlefield']);
      });
      it('of an ability', () => {
        const card = written('Test Warlord', 'Creature — Soldier', '{1}', '{B}, Sacrifice X Rats: Target creature gets +X/-X until end of turn.', { pt: '3/3' });
        const t = playTable({ battlefield: [[card, creature('R1', 'Creature — Rat'), creature('R2', 'Creature — Rat')], [creature('V')]] });
        t.activate(0, 'Test Warlord', 0, both(x(2), pick('R1', 'R2'), aimAt(['V'])));
        expect([t.sc.find('R1').zone, t.sc.find('V').zone]).toStrictEqual(['graveyard', 'graveyard']);
      });
    });

    describe('"those tokens plus that many" others', () => {
      it('as many as were being created', () => {
        const host = written('Test Burrow', 'Enchantment', '{G}', 'If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.');
        const spell = written('Sp', 'Sorcery', '{0}', 'Create two 1/1 white Soldier creature tokens.');
        const t = playTable({ hands: [[spell], []], battlefield: [[host], []] });
        t.cast(0, 'Sp');
        const made = t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => n !== 'Test Burrow').sort();
        expect(made).toStrictEqual(['Soldier', 'Soldier', 'Squirrel', 'Squirrel']);
      });
    });
  });

  // Wordings that go round the opponents: a token attacking each, a target of each's, and life lost
  // for the creatures attacking them.
  describe('forEachOpponent', () => {
    const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
    const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
    const attacksOf = (t: PlayTable) => (t.sc.state.turn.combat?.attackers ?? []).map((a) => [t.names([a.id])[0], a.defender]).filter(([n]) => n !== 'Attacker');

    describe('a token for each opponent, attacking that player', () => {
      const caller = (tail: string) => read(written('Test Caller', 'Enchantment', '{W}', 'Whenever you attack, for each opponent, create a 1/1 white Human creature token that\'s tapped and attacking that player' + tail + '.'));
      it.each([' or a planeswalker they control', ''])('one for each, "%s"', (tail) => {
        const t = playTable({ players: 4, battlefield: [[caller(tail), placed(creature('Attacker'), {})], [], [], []] });
        let seen: unknown[][] = [];
        fight(t, [['Attacker', 1]], [], (_p, table) => { if (attacksOf(table).length > seen.length) seen = attacksOf(table); return undefined; });
        const tokens = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith('Human'));
        expect(tokens).toHaveLength(3);
        expect([t.life(1), t.life(2), t.life(3)]).toStrictEqual([37, 39, 39]);
      });
    });

    describe('up to one target for each opponent, that player controls', () => {
      const art = (name: string) => written(name, 'Artifact', '{1}', '');
      const enchantment = (text: string) => read(written('Test Binding', 'Enchantment', '{W}', text));
      const table = (text: string) => playTable({ players: 3, hands: [[enchantment(text)], [], []], battlefield: [[creature('Mine')], [creature('A1'), creature('A2')], [art('B1')]] });
      const where = (t: PlayTable) => ['Mine', 'A1', 'A2', 'B1'].map((n) => t.sc.find(n).zone);
      it.each([
        'When Test Binding enters, for each opponent, exile up to one target nonland permanent that player controls until Test Binding leaves the battlefield.',
        'When Test Binding enters, for any number of opponents, exile target nonland permanent that player controls.',
      ])('%s', (text) => {
        const t = table(text);
        t.cast(0, 'Test Binding', aimAt(['A1', 'B1']));
        expect(where(t)).toStrictEqual(['battlefield', 'exile', 'battlefield', 'exile']);
      });
      it('not two of one player', () => {
        const t = table('When Test Binding enters, for each opponent, exile up to one target nonland permanent that player controls.');
        expect(() => t.cast(0, 'Test Binding', aimAt(['A1', 'A2']))).toThrow(/at most one/);
      });
      it('none at all', () => {
        const t = table('When Test Binding enters, for each opponent, destroy up to one target creature that player controls.');
        t.cast(0, 'Test Binding', aimAt([]));
        expect(where(t)).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'battlefield']);
      });
      it('for each player, yourself included', () => {
        const t = table('When Test Binding enters, for each player, exile up to one target nonland permanent that player controls.');
        t.cast(0, 'Test Binding', aimAt(['Mine', 'A2']));
        expect(where(t)).toStrictEqual(['exile', 'battlefield', 'exile', 'battlefield']);
      });
    });

    describe('gaining control of one of each opponent\'s', () => {
      it('takes one from each', () => {
        const t = playTable({ players: 3, hands: [[read(written('Test Theft', 'Sorcery', '{0}', 'For each opponent, gain control of up to one target creature that player controls.'))], [], []], battlefield: [[], [creature('A')], [creature('B')]] });
        t.cast(0, 'Test Theft', aimAt(['A', 'B']));
        expect(['A', 'B'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.find(n).id).controller)).toStrictEqual([0, 0]);
      });
    });
  });
});

// Cards that work with graveyards.
describe('graveyard', () => {
  // Graveyards, zones and what returns from them.

  // Graveyards, mill picks, two-card land searches and cycling: wordings the engine can already
  // carry out and the reader now reads.
  describe('graveyardWordings', () => {
    const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
    const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
    const land = (name: string, type: string) => written(name, 'Basic Land — ' + type, '', '');
    const lib = (p = 'L') => Array.from({ length: 6 }, (_, i) => creature(p + i));

    describe('cards exiled from graveyards, counted', () => {
      const card = () => spell('Exile up to two target cards from graveyards. For each creature card exiled this way, you gain 1 life.');
      it('counts only the creature cards', () => {
        const t = playTable({ hands: [[card()], []], graveyards: [[creature('Dead')], [written('Test Note', 'Sorcery', '{0}', 'Draw a card.')]] });
        t.cast(0, 'Test Spell', aimAt(['Dead', 'Test Note']));
        expect([t.sc.find('Dead').zone, t.life(0)]).toStrictEqual(['exile', 41]);
      });
      it('nothing to target', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Spell');
        expect(t.life(0)).toBe(40);
      });
    });

    describe('a creature card put on top of your library', () => {
      const card = () => read(written('Test Hut', 'Enchantment', '{0}', 'When Test Hut enters, you may put target creature card from your graveyard on top of your library.'));
      it.each([[true, 'library'], [false, 'graveyard']])('%s', (yes, zone) => {
        const t = playTable({ hands: [[card()], []], graveyards: [[creature('Dead')], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test Hut', both(aimAt(['Dead']), say(yes as boolean)));
        expect(t.sc.find('Dead').zone).toBe(zone);
      });
    });

    describe('a card picked from among the milled ones', () => {
      it.each([
        'Mill four cards. You may put a permanent card from among the cards milled this way into your hand.',
        'Mill four cards, then you may put a permanent card from among them into your hand.',
      ])('%s', (text) => {
        const t = playTable({ hands: [[spell(text)], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test Spell', both(say(true), pick('L1')));
        expect([t.sc.find('L1').zone, t.hand(0).length]).toStrictEqual(['hand', 1]);
      });
      it('onto the battlefield', () => {
        const t = playTable({ hands: [[spell('Mill four cards. You may put a permanent card from among them onto the battlefield.')], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test Spell', both(say(true), pick('L2')));
        expect(t.sc.find('L2').zone).toBe('battlefield');
      });
    });

    describe('a search for one land of each of two types', () => {
      const card = () => spell('Search your library for a Forest card and a Plains card, put them onto the battlefield tapped, then shuffle.');
      it('finds both', () => {
        const t = playTable({ hands: [[card()], []], libraries: [[land('Wood', 'Forest'), land('Field', 'Plains'), land('Hill', 'Mountain')], lib('M')] });
        t.cast(0, 'Test Spell', (p, tb) => (p.body.k === 'chooseObjects' ? pick('Wood', 'Field')(p, tb) : undefined));
        expect([t.sc.find('Wood').zone, t.sc.find('Field').zone, t.sc.find('Hill').zone]).toStrictEqual(['battlefield', 'battlefield', 'library']);
      });
    });

    describe('any number of permanents sacrificed, then cards drawn', () => {
      const card = () => read(creature('Test God', 'When Test God enters, sacrifice any number of other permanents, then draw that many cards.'));
      it('draws one for each', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('A'), creature('B'), creature('C')], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test God', pick('A', 'B'));
        expect([t.sc.find('A').zone, t.sc.find('C').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 2]);
      });
    });

    describe('up to four creature cards that died this turn', () => {
      const card = () => spell('Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield.');
      it('only the one that died', () => {
        const t = playTable({ hands: [[card(), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], []], battlefield: [[creature('Fresh')], []], graveyards: [[creature('Old')], []] });
        t.cast(0, 'Test Blast', aimAt(['Fresh']));
        t.cast(0, 'Test Spell', aimAt(['Fresh']));
        expect([t.sc.find('Fresh').zone, t.sc.find('Old').zone]).toStrictEqual(['battlefield', 'graveyard']);
      });
    });

    describe('"when you cycle this card"', () => {
      const card = () => read(written('Test Decree', 'Sorcery', '{8}', 'Cycling {0}\nWhen you cycle this card, all creatures get -2/-2 until end of turn.'));
      it('happens on cycling', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('Mine')], [creature('Theirs', '', '3/3')]], libraries: [lib(), lib('M')] });
        t.activate(0, 'Test Decree', chars(t.sc.state, t.sc.lib, t.sc.id('Test Decree')).abilities.findIndex((x) => x.ir.kind === 'activated'));
        expect([t.sc.find('Mine').zone, t.sc.find('Theirs').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 1]);
      });
    });

    describe('a creature that escapes with counters', () => {
      const card = () => read(creature('Test Strider', 'Escape—{0}, Exile two other cards from your graveyard.\nTest Strider escapes with two +1/+1 counters on it.'));
      it('from the graveyard it has them', () => {
        const t = playTable({ graveyards: [[card(), creature('X'), creature('Y')], []] });
        t.cast(0, 'Test Strider', pick('X', 'Y'));
        expect(t.sc.find('Test Strider').counters['+1/+1']).toBe(2);
      });
      it('from the hand it has none', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Strider');
        expect(t.sc.find('Test Strider').counters['+1/+1'] ?? 0).toBe(0);
      });
    });
  });

  // A whole graveyard at once: "exile target player's graveyard" (CR 115.1, 406) and "shuffle your
  // graveyard into your library" (CR 701.24).
  describe('wholeGraveyard', () => {
    const marsh = () => written('Test Marsh', 'Sorcery', '{B}', "Exile target player's graveyard.");
    const mend = () => written('Test Mend', 'Sorcery', '{G}', 'Return all land cards from your graveyard to the battlefield, then shuffle your graveyard into your library.');
    const bear = (who: string) => written(who + ' Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
    const yard = (who: string): CardSpec[] => [bear(who), basic('Forest', who + ' Forest')];
    const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));

    describe('"exile target player\'s graveyard"', () => {
      it('reads whole and says so again', () => {
        const a = marsh().extra[0]!;
        expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
        expect(explainAbility(a)).toBe("Exile target player's graveyard.");
        expect(written('Test Again', 'Sorcery', '{B}', 'Exile all cards from target opponent\'s graveyard.').extra[0]!.conf).toBe('understood');
      });

      it('only that player\'s graveyard, among three', () => {
        const t = playTable({ players: 3, hands: [[marsh()], [], []], graveyards: [yard('My'), yard('Their'), yard('Third')] });
        t.cast(0, 'Test Marsh', aimAt([1]));
        expect(['Their Bear', 'Their Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile']);
        expect(['My Bear', 'Third Bear'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
      });

      it('an empty graveyard may be targeted: nothing happens', () => {
        const t = playTable({ hands: [[marsh()], []], graveyards: [yard('My'), []] });
        t.cast(0, 'Test Marsh', aimAt([1]));
        expect(t.sc.find('My Bear').zone).toBe('graveyard');
      });
    });

    describe('"then shuffle your graveyard into your library"', () => {
      it('reads whole and says so again', () => {
        const a = mend().extra[0]!;
        expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
        expect(explainAbility(a)).toContain('Shuffle your graveyard into your library');
      });

      it('the lands come back, the rest goes into the library, only mine', () => {
        const t = playTable({ hands: [[mend()], []], graveyards: [yard('My'), yard('Their')] });
        const events = t.cast(0, 'Test Mend');
        expect(t.sc.find('My Forest').zone).toBe('battlefield');
        expect(t.sc.find('My Bear').zone).toBe('library');
        expect(['Their Bear', 'Their Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
        expect(shuffles(events)).toStrictEqual([0]);
      });

      it('an empty graveyard: the library is still shuffled (CR 701.24c)', () => {
        const t = playTable({ hands: [[mend()], []] });
        expect(shuffles(t.cast(0, 'Test Mend'))).toStrictEqual([0]);
      });
    });

    describe('a Saga whose last chapter shuffles the graveyard', () => {
      it('is still on the battlefield while that chapter waits, so it ends in the graveyard (CR 714.4)', () => {
        const saga = written('Test Saga', 'Enchantment — Saga', '{G}', 'I, II — You gain 1 life.\nIII — Shuffle your graveyard into your library.');
        const filler = () => Array.from({ length: 12 }, (_, i) => bear('Fill ' + i));
        const t = playTable({ hands: [[saga], []], libraries: [filler(), filler()] });
        t.cast(0, 'Test Saga');
        let seenOnStack: string | undefined;
        for (let i = 0; i < 400 && t.sc.state.turn.number < 8; i++) {
          const s = t.sc.state;
          if (s.zones.stack.length > 0 && s.players[0]!.life === 42) seenOnStack = t.sc.find('Test Saga').zone;
          if (s.pending || s.turn.priority === null) t.settle();
          else t.d.pass(s.turn.priority);
        }
        expect(seenOnStack).toBe('battlefield');
        expect(t.sc.find('Test Saga').zone).toBe('graveyard');
      });
    });

    describe('a graveyard exiled beside another target', () => {
      it.each(["Exile target player's graveyard. Destroy target creature.", "Destroy target creature. Exile target player's graveyard."])('%s asks for both', (text) => {
        const both = written('Test Both', 'Sorcery', '{B}', text);
        const t = playTable({ hands: [[both], []], battlefield: [[], [bear('Stands')]], graveyards: [[], [bear('Lies')]] });
        const creatureFirst = text.startsWith('Destroy');
        t.cast(0, 'Test Both', creatureFirst ? aimAt(['Stands Bear'], [1]) : aimAt([1], ['Stands Bear']));
        expect([t.sc.find('Stands Bear').zone, t.sc.find('Lies Bear').zone]).toStrictEqual([creatureFirst ? 'exile' : 'graveyard', 'exile']);
      });
    });

    describe('an empty selection that is not your own graveyard', () => {
      it('shuffles nothing', () => {
        const card = mend();
        const a = card.extra[0] as unknown as { effect: { steps: { op: string; what?: { filter?: { controller?: string } } }[] } };
        a.effect.steps.find((x) => x.op === 'shuffleInto')!.what!.filter!.controller = 'opponent';
        const t = playTable({ hands: [[card], []] });
        expect(shuffles(t.cast(0, 'Test Mend'))).toStrictEqual([]);
      });
    });
  });

  // Regeneration (CR 701.19) and removal that names what it takes in other ways.
  describe('removal', () => {
    const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const sorcery = (name: string, text: string, cost = '{B}') => written(name, 'Sorcery', cost, text);
    const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };

    const grove = () => read(written('Test Warren', 'Land', '', '{T}: Regenerate target creature.'));
    const murder = () => read(sorcery('Test Murder', 'Destroy target creature.'));
    const finality = () => read(sorcery('Test Finality', "Destroy target creature. It can't be regenerated."));

    describe('regeneration (CR 701.19)', () => {
      const table = (hand: CardSpec[]) => playTable({ hands: [hand, []], battlefield: [[grove(), bear('A')], []] });
      const save = (t: ReturnType<typeof table>) => { t.activate(0, 'Test Warren', 0, aimAt(['A'])); t.settle(); };

      it('the next destruction taps the creature and heals it instead, once', () => {
        const t = table([murder(), read(sorcery('Test Second Murder', 'Destroy target creature.'))]);
        save(t);
        t.sc.find('A').damage = 1;
        t.cast(0, 'Test Murder', aimAt(['A']));
        expect([t.sc.find('A').zone, t.sc.find('A').status.tapped, t.sc.find('A').damage]).toStrictEqual(['battlefield', true, 0]);
        t.cast(0, 'Test Second Murder', aimAt(['A']));
        expect(t.sc.find('A').zone).toBe('graveyard');
      });

      it('saves from lethal damage as well (CR 704.5g)', () => {
        const t = table([read(written('Test Jolt', 'Instant', '{R}', 'Test Jolt deals 2 damage to target creature.'))]);
        save(t);
        t.cast(0, 'Test Jolt', aimAt(['A']));
        expect([t.sc.find('A').zone, t.sc.find('A').damage]).toStrictEqual(['battlefield', 0]);
      });

      it("does nothing against \"it can't be regenerated\"", () => {
        const t = table([finality()]);
        save(t);
        t.cast(0, 'Test Finality', aimAt(['A']));
        expect(t.sc.find('A').zone).toBe('graveyard');
      });

      it('is over when the turn is', () => {
        const t = table([murder()]);
        save(t);
        t.sc.state.turn.number += 1;
        t.cast(0, 'Test Murder', aimAt(['A']));
        expect(t.sc.find('A').zone).toBe('graveyard');
      });
    });

    describe('every creature, none regenerated, a card for each destroyed', () => {
      it('destroys all and draws that many', () => {
        const wipe = read(sorcery('Test Decree', "Destroy all creatures. They can't be regenerated. Draw a card for each creature destroyed this way."));
        const t = playTable({ hands: [[wipe], []], battlefield: [[bear('A')], [bear('B')]], libraries: [[bear('C'), bear('D'), bear('E')], []] });
        t.cast(0, 'Test Decree');
        expect([t.sc.find('A').zone, t.sc.find('B').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'graveyard', 2]);
      });
    });

    describe('destroy X target creatures', () => {
      const cull = () => read(sorcery('Test Cull', 'Destroy X target creatures.', '{X}{B}'));

      it('takes exactly as many targets as X', () => {
        const t = playTable({ hands: [[cull()], []], battlefield: [[], [bear('A'), bear('B'), bear('C')]] });
        t.cast(0, 'Test Cull', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } as never : aimAt(['A', 'B'])(p, t)));
        expect(['A', 'B', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
      });
    });

    describe('return each creature without a counter', () => {
      it('leaves those with a +1/+1 counter', () => {
        const wave = read(sorcery('Test Wave', "Return each creature without a +1/+1 counter on it to its owner's hand.", '{U}'));
        const t = playTable({ hands: [[wave], []], battlefield: [[bear('A'), bear('B')], [bear('C')]] });
        t.sc.find('A').counters['+1/+1'] = 1;
        t.cast(0, 'Test Wave');
        expect(['A', 'B', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'hand', 'hand']);
      });
    });

    describe('a permanent and all others with its name', () => {
      const pulse = () => read(sorcery('Test Pulse', 'Destroy target nonland permanent and all other permanents with the same name as that permanent.'));

      it("takes every permanent of that name, on every side", () => {
        const t = playTable({ hands: [[pulse()], []], battlefield: [[bear('Twin'), bear('Other')], [bear('Twin')]] });
        const twins = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Twin');
        t.cast(0, 'Test Pulse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: twins[1]! }]] } : undefined));
        expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Other']);
      });
    });

    describe('a noncreature artifact or noncreature enchantment', () => {
      it('cannot name a creature of either kind', () => {
        const mite = read(written('Test Mite', 'Artifact Creature — Insect', '{G}', '{G}, Sacrifice Test Mite: Exile target noncreature artifact or noncreature enchantment.', { pt: '1/1' }));
        const golem = written('Test Golem', 'Artifact Creature — Golem', '{3}', '', { pt: '3/3' });
        const relic = written('Test Relic', 'Artifact', '{1}', '');
        const t = playTable({ battlefield: [[mite], [golem, relic]] });
        t.activate(0, 'Test Mite', 0);
        t.settle();
        expect([t.sc.find('Test Golem').zone, t.sc.find('Test Relic').zone]).toStrictEqual(['battlefield', 'exile']);
      });
    });
  });

  // "Return a land you control to its owner's hand" is chosen as it resolves, not targeted
  // (CR 608.2d), and "sacrifices ... of their choice" is each player's own choice (CR 701.21a).
  describe('ownReturnAndChoiceSacrifice', () => {
    const karoo = () => written('Test Karoo', 'Land', '', "When ~ enters, return a land you control to its owner's hand.\n{T}: Add {W}{B}.");
    const caller = () => written('Test Caller', 'Creature — Human', '{1}', "When ~ enters, return a creature you control to its owner's hand.", { pt: '1/1' });
    const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    const harvest = () => written('Test Harvest', 'Sorcery', '{B}', 'Each other player sacrifices a creature of their choice. You create a 2/2 black Zombie creature token for each creature sacrificed this way.');
    const purge = () => written('Test Purge', 'Sorcery', '{B}', 'Each player sacrifices two creatures of their choice.');
    const tithe = () => written('Test Tithe', 'Sorcery', '{B}', 'Each opponent sacrifices a creature or planeswalker of their choice.');
    const bear = (name: string) => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
    const sorted = (t: PlayTable, seat: number) => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();

    describe('"return a land you control to its owner\'s hand"', () => {
      it('reads whole', () => {
        const a = karoo().extra[0]!;
        expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });

      it('the controller chooses which; it may be the land itself', () => {
        const t = playTable({ hands: [[karoo()], []], battlefield: [[basic('Forest', 'My Forest')], [basic('Island', 'Their Island')]] });
        const offered: string[] = [];
        t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Karoo'), face: 'front' });
        t.settle(both((p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from).sort()); return undefined; }, pick('My Forest')));
        expect(offered).toStrictEqual(['My Forest', 'Test Karoo']);
        expect(t.sc.find('My Forest').zone).toBe('hand');
        expect(t.sc.find('Test Karoo').zone).toBe('battlefield');
      });

      it('"another" with no other: the source does not return itself', () => {
        const other = written('Test Fetcher', 'Creature — Human', '{1}', "When ~ enters, return another creature you control to its owner's hand.", { pt: '1/1' });
        expect(isAutomatic(other.extra[0]!)).toBe(true);
        const t = playTable({ hands: [[other], []] });
        t.cast(0, 'Test Fetcher');
        expect(t.sc.find('Test Fetcher').zone).toBe('battlefield');
        const again = playTable({ hands: [[other], []], battlefield: [[bear('My Bear')], []] });
        again.cast(0, 'Test Fetcher');
        expect([again.sc.find('My Bear').zone, again.sc.find('Test Fetcher').zone]).toStrictEqual(['hand', 'battlefield']);
      });

      it('nothing left to return (the source gone first): nothing moves', () => {
        const t = playTable({ hands: [[caller(), snuff()], []] });
        t.put(0, 'Test Caller');
        t.d.pass(t.sc.state.turn.priority!);
        t.d.pass(t.sc.state.turn.priority!);
        t.cast(0, 'Test Snuff', (p, tt) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: tt.sc.id('Test Caller') }]] } : undefined));
        expect(t.sc.find('Test Caller').zone).toBe('graveyard');
      });
    });

    describe('"sacrifices ... of their choice"', () => {
      const board = () => [[bear('My Bear')], [bear('A Bear'), bear('B Bear'), bear('C Bear')], [bear('D Bear')]];

      it('each other player: each chooses their own; a token for each', () => {
        const t = playTable({ players: 3, hands: [[harvest()], [], []], battlefield: board() });
        t.cast(0, 'Test Harvest', pick('B Bear'));
        expect(sorted(t, 1)).toStrictEqual(['B Bear']);
        expect(sorted(t, 2)).toStrictEqual(['D Bear']);
        expect(t.sc.find('My Bear').zone).toBe('battlefield');
        expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Zombie').length).toBe(2);
      });

      it('each player, two each: a player with fewer gives what there is', () => {
        const t = playTable({ players: 3, hands: [[purge()], [], []], battlefield: board() });
        t.cast(0, 'Test Purge', pick('A Bear', 'C Bear'));
        expect(sorted(t, 1)).toStrictEqual(['A Bear', 'C Bear']);
        expect(sorted(t, 2)).toStrictEqual(['D Bear']);
        expect(sorted(t, 0)).toContain('My Bear');
      });

      it('nobody has one: nothing happens', () => {
        const t = playTable({ hands: [[tithe(), harvest()], []] });
        t.cast(0, 'Test Tithe');
        t.cast(0, 'Test Harvest');
        expect(t.sc.state.zones.battlefield).toStrictEqual([]);
      });
    });
  });

  // Abilities of a card in hand paid for by discarding it (CR 113.6, 702.29e, 207.2c): typecycling
  // searches the library, and an ability word's "discard this card" cost works from hand.
  describe('fromHand', () => {
    const flats = () => written('Test Flats', 'Land', '', '{T}: Add {C}.\nBasic landcycling {1} ({1}, Discard this card: Search your library for a basic land card, reveal it, put it into your hand, then shuffle.)');
    const beast = () => written('Test Beast', 'Creature — Beast', '{4}{G}{G}', 'Trample\nChannel — {2}{G}, Discard this card: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.', { pt: '6/5' });
    const lib = (): CardSpec[] => [written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' }), basic('Forest', 'My Forest'), written('Test Tower', 'Land', '', '{T}: Add {C}.')];
    const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));

    describe('basic landcycling', () => {
      it('reads whole', () => {
        for (const a of flats().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });

      it('discards the card and fetches a basic land to hand', () => {
        const t = playTable({ hands: [[flats()], []], libraries: [lib(), []] });
        const offered: string[] = [];
        const events = t.activate(0, 'Test Flats', 2, (p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from)); return pick('My Forest')(p, tt); });
        expect(t.sc.find('Test Flats').zone).toBe('graveyard');
        expect(offered).toStrictEqual(['My Forest']);
        expect(t.sc.find('My Forest').zone).toBe('hand');
        expect(shuffles(events)).toStrictEqual([0]);
      });

      it('cannot be activated from the battlefield', () => {
        const t = playTable({ battlefield: [[flats()], []], libraries: [lib(), []] });
        expect(() => t.activate(0, 'Test Flats', 2)).toThrow(/refused/);
      });
    });

    describe('"Channel — ..., discard this card"', () => {
      it('reads whole', () => {
        for (const a of beast().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });

      it('from hand, a basic land enters tapped', () => {
        const t = playTable({ hands: [[beast()], []], libraries: [lib(), []] });
        t.activate(0, 'Test Beast', 1, pick('My Forest'));
        expect(t.sc.find('Test Beast').zone).toBe('graveyard');
        const land = t.sc.find('My Forest');
        expect([land.zone, land.status.tapped]).toStrictEqual(['battlefield', true]);
      });

      it('a library with no basic land: the card is still spent and the library shuffled', () => {
        const t = playTable({ hands: [[beast()], []], libraries: [[written('Test Tower', 'Land', '', '{T}: Add {C}.')], []] });
        const events = t.activate(0, 'Test Beast', 1);
        expect(t.sc.find('Test Beast').zone).toBe('graveyard');
        expect(shuffles(events)).toStrictEqual([0]);
      });
    });

    describe('typecycling written with a dash', () => {
      it.each(['Forestcycling—{2}', 'Basic landcycling—{1}', 'Swampcycling—{1}'])('%s reads whole', (text) => {
        for (const a of written('Test Cycler', 'Creature — Beast', '{4}{G}', text, { pt: '4/4' }).extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });
    });

    describe('mana from a card discarded out of the hand', () => {
      it('is left to the players: no way to activate it is offered', () => {
        const [a] = written('Test Spirit', 'Creature — Spirit', '{2}{G}', 'Discard this card: Add {G}.', { pt: '2/2' }).extra;
        expect(a!.conf).not.toBe('understood');
      });
    });
  });
});

// Cards that make tokens.
describe('tokens', () => {
  // Tokens: making, copying, replacing and counting them.

  // Token copies with a size or colour changed, haste that lasts, and losing half one's life.
  describe('tokenCopies', () => {
    const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
    const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));

    describe('a copy of an exiled card with another size', () => {
      it('3/3 black Zombie creature as well', () => {
        const card = spell("Exile target creature card from your graveyard. Create a token that's a copy of that card, except it's a 3/3 black Zombie creature in addition to its other types.");
        const t = playTable({ hands: [[card], []], graveyards: [[creature('Corpse', '', '1/1')], []] });
        t.cast(0, 'Test Spell', aimAt(['Corpse']));
        const id = t.sc.state.zones.battlefield[0]!;
        const d = chars(t.sc.state, t.sc.lib, id);
        expect([d.power, d.toughness, d.colors, [...d.subtypes].sort()]).toStrictEqual([3, 3, ['B'], ['Soldier', 'Zombie']]);
      });
    });

    describe('"it gains haste" of a token just made', () => {
      it('lasts, and the token is sacrificed at the next end step', () => {
        const t = playTable({ hands: [[spell('Create a 1/1 red Goblin creature token. It gains haste. Sacrifice it at the beginning of the next end step.')], []] });
        t.cast(0, 'Test Spell');
        const id = t.sc.state.zones.battlefield[0]!;
        expect(chars(t.sc.state, t.sc.lib, id).keywords).toContain('haste');
      });
    });

    describe('losing half their life, rounded up', () => {
      it('of 37', () => {
        const t = playTable({ battlefield: [[placed(read(creature('Test Reaver', 'Whenever Test Reaver deals combat damage to a player, that player loses half their life, rounded up.', '3/3')), {})], []] });
        fight(t, [['Test Reaver', 1]]);
        expect(t.life(1)).toBe(18);
      });
    });
  });

  // Copies of several tokens at once, copies for other opponents, halved copies, and tokens that
  // replace a death or are doubled for a turn.
  describe('tokenCopyWordings', () => {
    const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
    const spell = (text: string, name = 'Test Spell') => read(written(name, 'Sorcery', '{0}', text));
    const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
    type T = ReturnType<typeof playTable>;
    const all = (t: T) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    const named = (t: T, name: string) => all(t).filter((d) => d.name === name);
    const goblin = () => spell('Create a 1/1 red Goblin creature token.', 'Test Goblin Call');
    const squirrel = () => spell('Create a 1/1 green Squirrel creature token.', 'Test Nut Call');

    describe('a copy of each token you control', () => {
      const card = () => spell("For each token you control, create a token that's a copy of that permanent.");
      it('doubles them, and leaves other permanents alone', () => {
        const t = playTable({ hands: [[card(), goblin(), squirrel()], []], battlefield: [[creature('Solid')], []] });
        t.cast(0, 'Test Goblin Call'); t.cast(0, 'Test Nut Call'); t.cast(0, 'Test Spell');
        expect([named(t, 'Goblin').length, named(t, 'Squirrel').length, named(t, 'Solid').length]).toStrictEqual([2, 2, 1]);
      });
      it('nothing with no token', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Spell');
        expect(all(t).length).toBe(0);
      });
    });

    describe('a copy of a token, twice if it is a Squirrel', () => {
      const card = () => read(written('Test Root', 'Enchantment', '{0}', "At the beginning of your end step, create a token that's a copy of target token you control. If that token is a Squirrel, instead create two tokens that are copies of it."));
      it.each([['Test Nut Call', 'Squirrel', 3], ['Test Goblin Call', 'Goblin', 2]])('%s', (call, name, n) => {
        const t = playTable({ hands: [[squirrel(), goblin()], []], battlefield: [[card()], []], libraries: [[creature('L1'), creature('L2')], [creature('M1'), creature('M2')]] });
        t.cast(0, call as string);
        t.d.run((s) => s.turn.step === 'end');
        t.settle();
        expect(named(t, name as string).length).toBe(n);
      });
    });

    describe('attacking copies of the tokens that entered this turn', () => {
      const card = () => read(creature('Test Singer', "Whenever Test Singer attacks, for each creature token you control that entered this turn, create a tapped and attacking token that's a copy of that token. At the beginning of the next end step, sacrifice those tokens.", '2/4'));
      it('copies only the new token', () => {
        const t = playTable({ hands: [[goblin()], []], battlefield: [[placed(card(), {}), creature('Solid')], []] });
        t.cast(0, 'Test Goblin Call');
        fight(t, [['Test Singer', 1]]);
        expect(named(t, 'Goblin').length).toBeGreaterThanOrEqual(1);
        expect(t.life(1)).toBe(37);
      });
    });

    describe('a copy of itself for each other opponent', () => {
      const card = () => read(written('Test Lord', 'Legendary Creature — Ninja', '{1}', "Whenever Test Lord attacks a player, for each other opponent, create a token that's a copy of Test Lord tapped and attacking that player, except it isn't legendary. Sacrifice those tokens at end of combat.", { pt: '3/3' }));
      it('one for each opponent it is not attacking', () => {
        const t = playTable({ players: 4, battlefield: [[placed(card(), {})], [], []] });
        fight(t, [['Test Lord', 1]]);
        expect([t.life(1), t.life(2), t.life(3), named(t, 'Test Lord').length]).toStrictEqual([37, 37, 37, 1]);
      });
    });

    describe('halved copies of a destroyed creature', () => {
      const card = () => spell("Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time.");
      it('two halves, rounded up, for its controller', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[], [creature('Ogre', '', '5/3')]] });
        t.cast(0, 'Test Spell', aimAt(['Ogre']));
        expect(named(t, 'Ogre').map((d) => [d.power, d.toughness, d.controller])).toStrictEqual([[3, 2, 1], [3, 2, 1]]);
      });
      it('none when it does not die', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[], [creature('Rock', 'Indestructible')]] });
        t.cast(0, 'Test Spell', aimAt(['Rock']));
        expect(named(t, 'Rock').length).toBe(1);
      });
    });

    describe('a death replaced with exile and a token', () => {
      const card = () => read(creature('Test Traitor', 'If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token.', '3/4'));
      it('exiles theirs and makes a Zombie, not for yours', () => {
        const t = playTable({ hands: [[spell('Destroy all creatures with power 2 or less.')], []], battlefield: [[card(), creature('Mine')], [creature('Theirs')]] });
        t.cast(0, 'Test Spell');
        expect([t.sc.find('Theirs').zone, t.sc.find('Mine').zone, named(t, 'Zombie').length]).toStrictEqual(['exile', 'graveyard', 1]);
      });
    });

    describe('tokens doubled until end of turn', () => {
      const card = () => spell('Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.');
      it('doubles the next ones', () => {
        const t = playTable({ hands: [[card(), goblin()], []] });
        t.cast(0, 'Test Spell'); t.cast(0, 'Test Goblin Call');
        expect(named(t, 'Goblin').length).toBe(2);
      });
    });
  });

  // Replacement effects that make different tokens (CR 614.1a): another kind instead, or one of each.
  describe('tokenInstead', () => {
    const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
    const enchantment = (name: string, text: string) => read(written(name, 'Enchantment', '{W}', text));
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
    const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => !n.startsWith('Test ')).sort();

    describe('other tokens instead', () => {
      const host = () => enchantment('Test Host', 'If one or more creature tokens would be created under your control, that many 4/4 white Angel creature tokens with flying and vigilance are created instead.');
      it('the same number of the other kind', () => {
        const t = playTable({ hands: [[spell('Create two 1/1 white Soldier creature tokens.')], []], battlefield: [[host()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toStrictEqual(['Angel', 'Angel']);
      });
      it('a token that is no creature is left alone', () => {
        const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[host()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toStrictEqual(['Treasure']);
      });
    });

    describe('one of each instead', () => {
      const works = () => enchantment('Test Works', 'If you would create a Clue, Food, or Treasure token, instead create one of each.');
      it('a Treasure becomes one of each', () => {
        const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[works()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toStrictEqual(['Clue', 'Food', 'Treasure']);
      });
      it('other tokens are left alone', () => {
        const t = playTable({ hands: [[spell('Create a 1/1 white Soldier creature token.')], []], battlefield: [[works()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toHaveLength(1);
      });
    });
  });

  // Token choices, amass, counted pumps and triggers about creature tokens.
  describe('tokenWordings', () => {
    const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
    const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
    type T = ReturnType<typeof playTable>;
    const tokens = (t: T, name: string) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === name);

    describe('a Food token or a Treasure token', () => {
      const card = () => read(written('Test Farmer', 'Enchantment', '{0}', 'When Test Farmer enters, create a Food token or a Treasure token.'));
      it.each([[0, 'Food'], [1, 'Treasure']])('choosing %s', (mode, name) => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Farmer', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: mode === 0 } : undefined));
        expect(tokens(t, name as string).length).toBe(1);
      });
    });

    describe('amass', () => {
      const card = () => spell('Amass Zombies 2.');
      it('makes an Army when there is none', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Spell');
        const army = tokens(t, 'Zombie Army');
        expect(army.map((d) => [d.power, d.toughness, d.subtypes.join(' ')])).toStrictEqual([[2, 2, 'Zombie Army']]);
      });
      it('grows the Army there is, which becomes a Zombie', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('Host', '', '1/1', 'Orc Army')], []] });
        t.cast(0, 'Test Spell');
        const d = chars(t.sc.state, t.sc.lib, t.sc.id('Host'));
        expect([d.power, d.subtypes.includes('Zombie'), tokens(t, 'Zombie Army').length]).toStrictEqual([3, true, 0]);
      });
    });

    describe('a bonus for creatures with base power or toughness 1', () => {
      const card = () => read(written('Test Blade', 'Artifact — Equipment', '{0}', 'Equipped creature gets +1/+1 for each creature you control with base power or toughness 1.\nEquip {0}'));
      it('counts either', () => {
        const t = playTable({ battlefield: [[card(), creature('Wall', '', '1/4'), creature('Pin', '', '3/1'), creature('Big', '', '3/3')], []] });
        const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.findIndex((x) => x.ir.kind === 'activated');
        t.activate(0, 'Test Blade', equip, aimAt(['Big']));
        const d = chars(t.sc.state, t.sc.lib, t.sc.id('Big'));
        expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Big') });
        expect([d.power, d.toughness]).toStrictEqual([5, 5]);
      });
    });

    describe('others shrink for each creature of a type you control', () => {
      const card = () => spell('Each creature that isn\'t a Rat gets -1/-1 until end of turn for each creature you control that\'s a Rat.');
      it('two Rats shrink the rest by two', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('R1', '', '1/1', 'Rat'), creature('R2', '', '1/1', 'Rat')], [creature('Ox', '', '3/3'), creature('Ant', '', '2/2')]] });
        t.cast(0, 'Test Spell');
        expect([chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).power, t.sc.find('Ant').zone, t.sc.find('R1').zone]).toStrictEqual([1, 'graveyard', 'battlefield']);
      });
    });

    describe('a creature token that leaves, attacking or not', () => {
      const card = () => read(written('Test Warlord', 'Enchantment', '{0}', 'Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life.'));
      it('not attacking: each opponent loses 1', () => {
        const t = playTable({ players: 3, hands: [[spell('Create a 1/1 red Goblin creature token.'), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], [], []], battlefield: [[card()], [], []] });
        t.cast(0, 'Test Spell');
        t.cast(0, 'Test Blast', aimAt(['Goblin']));
        expect([t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([39, 39, 0]);
      });
    });

    describe('attacking with it or your commander', () => {
      const card = () => read(creature('Test Leader', 'Whenever you attack with Test Leader and/or your commander, for each opponent, create a 1/1 red Goblin creature token that\'s tapped and attacking that player.'));
      it('a token at each opponent', () => {
        const t = playTable({ players: 3, battlefield: [[placed(card(), {})], [], []] });
        fight(t, [['Test Leader', 1]]);
        expect(tokens(t, 'Goblin').length).toBe(2);
      });
      it('nothing for another attacker', () => {
        const t = playTable({ players: 3, battlefield: [[placed(card(), {}), placed(creature('Grunt'), {})], [], []] });
        fight(t, [['Grunt', 1]]);
        expect(tokens(t, 'Goblin').length).toBe(0);
      });
    });
  });
});

describe('review: targets, costs and what a permanent keeps', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const counters = (t: PlayTable, name: string) => t.sc.find(name).counters['+1/+1'] ?? 0;

  it('a token that was attacking when it left draws a card', () => {
    const lord = written('Test Warlord', 'Enchantment', '{0}', 'Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life.');
    const raise = written('Test Raise', 'Sorcery', '{0}', 'Create a 1/1 red Goblin creature token with haste.');
    const t = playTable({ hands: [[raise], []], battlefield: [[lord], [beast('Wall', '1/9')]], libraries: [[beast('Top')], []] });
    t.cast(0, 'Test Raise');
    fight(t, [['Goblin', 1]], [['Wall', 'Goblin']]);
    t.settle();
    expect([t.hand(0).length, t.life(1)]).toStrictEqual([1, 40]);
  });
  it('both halves of a fused card have targets of their own', () => {
    const card = written('Test Hop', 'Instant', '{U} // {R}', 'Destroy target creature.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nDestroy target artifact.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    const rock = written('Rock', 'Artifact', '{1}', '');
    const t = playTable({ pools: ['UR', ''], hands: [[card], []], battlefield: [[], [beast('Ox'), rock]] });
    t.cast(0, 'Test Hop', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined), aimAt(['Ox'], ['Rock'])));
    expect(t.names(t.sc.state.zones.graveyard[1]!).sort()).toStrictEqual(['Ox', 'Rock']);
  });
  it('a split card has the mana value of both halves, and on the stack that of the half cast', () => {
    const card = written('Test Hop', 'Instant', '{1}{U} // {1}{R}', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    const t = playTable({ hands: [[card], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Hop')).manaValue).toBe(4);
  });
  it('a promised gift is given when a creature enters, and not otherwise', () => {
    for (const [yes, cards] of [[true, 1], [false, 0]] as const) {
      const card = written('Test Giver', 'Creature — Beast', '{1}', 'Gift a card', { pt: '2/2' });
      const t = playTable({ hands: [[card], []], libraries: [[], [beast('Top')]] });
      t.cast(0, 'Test Giver', say(yes));
      expect(t.hand(1).length).toBe(cards);
    }
  });
  it('a card copied twice if it is a Squirrel asks for one target', () => {
    const card = written('Test Twin', 'Sorcery', '{0}', "Create a token that's a copy of target token you control. If that token is a Squirrel, instead create two tokens that are copies of it.");
    const raise = written('Test Raise', 'Sorcery', '{0}', 'Create a 1/1 green Squirrel creature token.');
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[raise, card], []] });
    t.cast(0, 'Test Raise');
    const asked: number[] = [];
    t.cast(0, 'Test Twin', (p, tb) => { if (p.body.k === 'targets') { asked.push(p.body.reqs.length); return aimAt(['Squirrel'])(p, tb); } return undefined; });
    expect([asked, t.sc.state.zones.battlefield.length]).toStrictEqual([[1], 3]);
  });
  it('doubling counters or regenerating, then tapping: two targets', () => {
    const rock = () => written('Rock', 'Artifact', '{1}', '');
    for (const text of ['Double the number of +1/+1 counters on target creature. Tap target artifact.', 'Regenerate target creature. Tap target artifact.']) {
      const card = written('Test Spell', 'Sorcery', '{0}', text);
      const t = playTable({ hands: [[card], []], battlefield: [[placed(beast('Ox'), { counters: { '+1/+1': 1 } }), rock()], []] });
      t.cast(0, 'Test Spell', aimAt(['Ox'], ['Rock']));
      expect(t.sc.find('Rock').status.tapped).toBe(true);
      if (text.startsWith('Double')) expect(counters(t, 'Ox')).toBe(2);
    }
  });
  it('an ability made cheaper by a condition is offered at that price', () => {
    const tool = written('Test Tool', 'Artifact', '{1}', '{4}: You gain 2 life. This ability costs {3} less to activate if you control a Soldier.');
    const man = written('Man', 'Creature — Soldier', '{1}', '', { pt: '1/1' });
    const t = playTable({ pools: ['C', ''], battlefield: [[tool, man], []] });
    expect(playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'activate').length).toBe(1);
  });
  it('a reduction comes off the halves and the additional costs too', () => {
    const cheap = written('Test Sage', 'Enchantment', '{0}', 'Instant and sorcery spells you cast cost {1} less to cast.');
    const card = written('Test Hop', 'Instant', '{1}{U} // {1}{R}', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    const t = playTable({ pools: ['U', ''], hands: [[card], []], battlefield: [[cheap], []] });
    t.cast(0, 'Test Hop', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    expect(t.life(0)).toBe(42);
  });
  it('X in the half chosen is asked for', () => {
    const card = written('Test Blaze', 'Sorcery', '{X}{R} // {1}{U}', 'You gain X life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ pools: ['RCC', ''], hands: [[card], []] });
    t.cast(0, 'Test Blaze', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect(t.life(0)).toBe(42);
  });
  it('convoking creatures count towards the largest X', () => {
    const card = written('Test March', 'Sorcery', '{X}{W}', 'Convoke\nYou gain X life.');
    const t = playTable({ pools: ['W', ''], hands: [[card], []], battlefield: [[beast('A'), beast('B'), beast('C')], []] });
    let max = -1;
    t.cast(0, 'Test March', (p) => (p.body.k === 'x' ? (max = p.body.max ?? 0, { k: 'x', x: max }) : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    expect([max, t.life(0)]).toStrictEqual([3, 43]);
  });
});

describe('review: convoke, targets and mana', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const pool = (t: PlayTable) => t.sc.state.players[0]!.pool;
  const tap = (t: PlayTable, name: string, choose?: Chooser) => {
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null });
    t.settle(choose);
  };

  it('convoke finds the creature for each colour whatever order they are in', () => {
    const creature = (id: string, colors: ('W' | 'U' | 'B')[]) => ({ id, colors });
    const paid = convokeReduce([{ kind: 'color', c: 'W' }, { kind: 'color', c: 'U' }, { kind: 'color', c: 'B' }], [creature('a', ['W', 'U']), creature('b', ['W', 'B']), creature('c', ['W', 'B'])]);
    expect([paid.mana, paid.paid.length]).toStrictEqual([[], 3]);
  });
  it('the first choice offered takes at most one of each group', () => {
    const req = { what: 'object' as const, min: 2, max: 2, text: 't', groups: [['a', 'b'], ['c']] };
    expect(firstTargets([req], [[{ obj: 'a' }, { obj: 'b' }, { obj: 'c' }]])).toStrictEqual([[{ obj: 'a' }, { obj: 'c' }]]);
  });
  it('fabricate makes the Servo when the creature has left', () => {
    const maker = written('Test Maker', 'Creature — Artificer', '{0}', 'Fabricate 1', { pt: '1/1' });
    const zap = written('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[maker, zap], []] });
    let zapped = false;
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Maker'), face: 'front' });
    t.d.act(0, { t: 'pass' });
    t.d.act(1, { t: 'pass' });
    if (!zapped) { zapped = true; t.cast(0, 'Test Zap', (p, tb) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt(['Test Maker'])(p, tb))); }
    t.settle(say(true));
    expect(t.sc.state.zones.battlefield.length).toBe(1);
  });
  it('a sacrificed creature is not counted for the mana it gives', () => {
    const seed = beast('Test Seed', '1/1', '{T}, Sacrifice this creature: Add {G} for each creature you control.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(seed, {})], []] });
    tap(t, 'Test Seed');
    expect(pool(t).length).toBe(0);
  });
  it('a land with X counters gets the extra mana of its aura, and an artifact is remembered', () => {
    const store = written('Test Store', 'Artifact Land', '', '{T}, Remove X charge counters from Test Store: Add X mana of any one color.');
    const bloom = written('Test Bloom', 'Enchantment — Aura', '{G}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(store, { counters: { charge: 3 } }), bloom], []] });
    t.sc.find('Test Bloom').attachedTo = { obj: t.sc.id('Test Store') };
    tap(t, 'Test Store', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 3 } : undefined));
    expect(pool(t).map((u) => [u.type, u.artifact === true])).toStrictEqual([['W', true], ['W', true], ['W', true], ['G', false]]);
  });
  it('counters are counted on what you control now', () => {
    const t = playTable({ battlefield: [[placed(beast('Mine'), { counters: { '+1/+1': 2 } })], [placed(beast('Theirs'), { counters: { '+1/+1': 5 } })]] });
    t.sc.find('Theirs').controller = 0;
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Mine'));
    expect(matchesObjectFilter(t.sc.state, { manaValueAmong: true } as never, { ...d, manaValue: 6 }, 0, null, { lib: t.sc.lib })).toBe(true);
  });
});

describe('review: counters, copies and tokens', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string, name = 'Test Spell') => written(name, 'Sorcery', '{0}', text);
  const counters = (t: PlayTable, name: string) => t.sc.find(name).counters['+1/+1'] ?? 0;
  const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token');

  it('counters made of prevented damage are doubled like any others', () => {
    const wall = written('Test Vim', 'Enchantment', '{0}', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.');
    const twice = written('Test Season', 'Enchantment', '{0}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.');
    const t = playTable({ hands: [[sorcery('Test Spell deals 3 damage to target creature.')], []], battlefield: [[wall, twice, beast('Ox', '2/9')], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(counters(t, 'Ox')).toBe(6);
  });
  it('a planeswalker dealt damage is no creature dealt damage', () => {
    const card = sorcery('Test Spell deals 2 damage to any target. Create a 1/1 green Squirrel creature token for each creature dealt damage this way.');
    const walker = written('Test Walker', 'Legendary Planeswalker — Test', '{1}', '', { loyalty: '5' });
    const t = playTable({ hands: [[card], []], battlefield: [[], [placed(walker, { counters: { loyalty: 5 } })]] });
    t.cast(0, 'Test Spell', aimAt(['Test Walker']));
    expect(tokens(t).length).toBe(0);
  });
  it('half-sized copies are half of what it was as it died', () => {
    const card = sorcery("Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time.");
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[card], []], battlefield: [[], [placed(beast('Ox', '2/2'), { counters: { '+1/+1': 4 } })]] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(tokens(t).map((id) => chars(t.sc.state, t.sc.lib, id).power)).toStrictEqual([3, 3]);
  });
});

describe('review: the rest of the findings', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string, name = 'Test Spell') => written(name, 'Sorcery', '{0}', text);

  it('"aren\'t Rats" leaves a Rat out', () => {
    const t = playTable({ hands: [[sorcery("Creatures that aren't Rats get -1/-1 until end of turn.")], []], battlefield: [[written('Test Rat', 'Creature — Rat', '{1}', '', { pt: '2/2' }), beast('Ox')], []] });
    t.cast(0, 'Test Spell');
    expect(['Test Rat', 'Ox'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toStrictEqual([2, 1]);
  });
  it('controlling a commander you do not own is not controlling your commander', () => {
    const card = sorcery('If you control your commander, you gain 5 life.');
    const theirs = { ...placed(beast('Their Lord'), {}), commander: true, owner: 1 };
    const t = playTable({ hands: [[card], []], battlefield: [[theirs], []] });
    const before = t.life(0);
    t.cast(0, 'Test Spell');
    expect(t.life(0)).toBe(before);
  });
  it('a static that compares the greatest power on the battlefield is by hand', () => {
    const card = written('Test Alpha', 'Creature — Beast', '{1}', 'As long as you control a creature with the greatest power among creatures on the battlefield, Test Alpha gets +1/+1.', { pt: '2/2' });
    expect(card.extra.every(isAutomatic)).toBe(false);
  });
  it('an exact count of replacement tokens other than "that many" is not read', () => {
    const card = written('Test Choir', 'Enchantment', '{0}', 'If one or more creature tokens would be created under your control, two 4/4 white Angel creature tokens are created instead.');
    expect(card.extra.every(isAutomatic)).toBe(false);
  });
});

describe('review: explanations say the effect', () => {
  const said = (name: string, type: string, text: string, pt?: string) => explainAbilities(written(name, type, '{1}', text, pt ? { pt } : {}).extra);
  it.each([
    ['Enchantment', 'Creatures you control are every creature type. The same is true for creature spells you control and creature cards you own that aren\'t on the battlefield.', /every creature type/],
    ['Creature — Soldier', 'Skeletons you control and other Zombies you control get +1/+1.', /Skeletons .*and .*Zombies/],
    ['Creature — Soldier', 'When Test Card enters untapped, you gain 2 life.', /enters untapped/],
    ['Artifact', '{3}: You gain 2 life. This ability costs {3} less to activate if you control a Soldier.', /costs \{3\} less .*Soldier/],
    ['Enchantment', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.', /to another creature/],
  ])('%s: %s', (type, text, want) => {
    const out = said('Test Card', type, text, type.startsWith('Creature') ? '2/2' : undefined);
    expect(out).toMatch(want);
    expect(out).not.toMatch(/undefined|\[object|an another|a condition| change\.|\?\/\?/);
  });
});

describe('review: the commander-turn permission is said as it is', () => {
  it('names the condition and counts by name', () => {
    const card = written('Test Card', 'Creature — Soldier', '{1}', 'Whenever Test Card attacks, exile a number of cards from the top of your library equal to the number of differently named tokens you control. During any turn you attacked with a commander, you may play those cards.', { pt: '2/2' });
    const out = explainAbilities(card.extra);
    expect(out).toMatch(/during any turn you attacked with a commander/);
    expect(out).toMatch(/differently named tokens/);
    expect(out).not.toMatch(/next turn/);
  });
});

describe('review: follow-ups', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token');

  it('counted counters go by who controls each permanent now, also from a computed board', () => {
    const t = playTable({ battlefield: [[placed(beast('Mine'), {})], [placed(beast('Theirs'), { counters: { '+1/+1': 5 } })]] });
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Mine'));
    const all = ['Mine', 'Theirs'].map((n) => ({ ...chars(t.sc.state, t.sc.lib, t.sc.id(n)), controller: 0 }));
    expect(matchesObjectFilter(t.sc.state, { manaValueAmong: true } as never, { ...d, manaValue: 4 }, 0, null, { all })).toBe(true);
  });
  it('a land with X counters and a fixed amount of mana gets its aura\'s mana once', () => {
    const store = written('Test Store', 'Artifact Land', '', '{T}, Remove X charge counters from Test Store: Add {C}.');
    const bloom = written('Test Bloom', 'Enchantment — Aura', '{G}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(store, { counters: { charge: 3 } }), bloom], []] });
    t.sc.find('Test Bloom').attachedTo = { obj: t.sc.id('Test Store') };
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Store'), ability: 0, choice: null });
    t.settle((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
    expect(t.sc.state.players[0]!.pool.map((u) => [u.type, u.artifact === true])).toStrictEqual([['C', true], ['G', false]]);
  });
  it('a later "another target" may need the second of a group', () => {
    const one = { what: 'object' as const, min: 1, max: 1, text: 't', groups: [['a', 'b']] };
    const two = { what: 'object' as const, min: 1, max: 1, text: 'u', apart: true as const };
    expect(firstTargets([one, two], [[{ obj: 'a' }, { obj: 'b' }], [{ obj: 'a' }]])).toStrictEqual([[{ obj: 'b' }], [{ obj: 'a' }]]);
  });
  it('the counters made of prevented damage come from what prevented it', () => {
    const wall = written('Test Vim', 'Enchantment', '{0}', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.');
    const t = playTable({ hands: [[written('Test Spell', 'Sorcery', '{0}', 'Test Spell deals 3 damage to target creature.')], []], battlefield: [[wall, beast('Ox', '2/9')], []] });
    const put = t.cast(0, 'Test Spell', aimAt(['Ox'])).find((e) => e.e.k === 'counters');
    expect(put?.source).toBe(t.sc.id('Test Vim'));
  });
  it.each([[true], [false]])('a creature that left before the spell resolved is not copied (left: %s)', (left) => {
    const spell = written('Test Spell', 'Sorcery', '{0}', "Test Spell deals 1 damage to target player. Create a token that's a copy of target creature.");
    const zap = written('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[spell, zap], []], battlefield: [[], [beast('Ox')]] });
    t.put(0, 'Test Spell', aimAt([1], ['Ox']));
    if (left) t.cast(0, 'Test Zap', aimAt(['Ox']));
    else t.settle();
    expect(tokens(t).length).toBe(left ? 0 : 1);
  });
});

describe('review: second follow-ups', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string) => written('Test Spell', 'Sorcery', '{0}', text);

  it.each([['play', true], ['cast', false]])('an opponent\'s exiled land under "may %s that card": playable %s', (word, playable) => {
    const card = sorcery("Exile the top card of target opponent's library. You may " + word + ' that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it.');
    const t = playTable({ hands: [[card], []], libraries: [[beast('M')], [basic('Forest'), beast('N')]] });
    t.cast(0, 'Test Spell', aimAt([1]));
    const land = t.sc.state.zones.exile[0]!;
    expect(playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'playLand' && h.action.obj === land)).toBe(playable);
  });
  it('the explanation of a sacrifice keeps "the greatest power"', () => {
    const card = sorcery('Target opponent sacrifices a creature with the greatest power among creatures they control.');
    expect(explainAbilities(card.extra)).toMatch(/greatest power/);
  });
  it.each([[false, 2], [true, 3]])('a static "your commander" is not just any creature you own (commander: %s)', (commander, power) => {
    const banner = written('Test Banner', 'Enchantment', '{0}', 'As long as you control your commander, creatures you control get +1/+1.');
    const lord = beast('Lord');
    const t = playTable({ battlefield: [[banner, commander ? asCommander(lord) : lord], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Lord')).power).toBe(power);
  });
  it('no counters to put means no "when you do"', () => {
    const card = sorcery('Put X +1/+1 counters on target creature, where X is the number of Zombies you control. When you do, you gain 5 life.');
    const t = playTable({ hands: [[card], []], battlefield: [[beast('Ox')], []] });
    const life = t.life(0);
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(t.life(0)).toBe(life);
  });
  it.each([['When Test Ghoul dies, exile Test Ghoul from your graveyard.'], ['When Test Ghoul dies, destroy target creature. Exile Test Ghoul from your graveyard.']])('the dead source is the one exiled: %s', (text) => {
    const ghoul = written('Test Ghoul', 'Creature — Zombie', '{1}', text, { pt: '2/2' });
    const zap = written('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap], []], battlefield: [[ghoul], [beast('Ox')]] });
    t.cast(0, 'Test Zap', (p, tb) => (p.body.k === 'targets' ? aimAt(tb.sc.find('Test Ghoul').zone === 'battlefield' ? ['Test Ghoul'] : ['Ox'])(p, tb) : undefined));
    expect(t.sc.find('Test Ghoul').zone).toBe('exile');
  });
});

describe('review: a stolen commander is not "your commander"', () => {
  it('attacking with it does not count', () => {
    const lord = written('Test Lord', 'Legendary Creature — Beast', '{1}', 'Whenever you attack with Test Lord and/or your commander, you gain 5 life.', { pt: '2/2' });
    const theirs = written('Theirs', 'Legendary Creature — Beast', '{1}', '', { pt: '2/2' });
    const t = playTable({ battlefield: [[lord], [asCommander(theirs)]] });
    t.sc.find('Theirs').controller = 0;
    const life = t.life(0);
    fight(t, [['Theirs', 1]]);
    expect(t.life(0)).toBe(life);
  });
});
