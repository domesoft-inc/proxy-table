// Keywords, casting conditions and smaller wordings.
import { asCommander } from './testing/scenario.js';
import { hasSubtype } from './state.js';
import { seenTopCards } from './castWays.js';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { GameEvent } from './events.js';
import { aimAt, blockChoices, both, fight, pick, playTable, say, type Chooser, type PlayTable, written } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { describe, expect, it } from 'vitest';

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
  it('exiles a card for each name, playable only when the commander attacked', () => {
    const card = read(written('Test Vanguard', 'Creature — Dragon', '{1}', 'Whenever Test Vanguard attacks, exile a number of cards from the top of your library equal to the number of differently named tokens you control. During any turn you attacked with a commander, you may play those cards.', { pt: '4/4' }));
    const t = playTable({ pools: ['CCC', ''], hands: [[make('Soldier'), make('Elf')], []], battlefield: [[card], []], libraries: [[make('A'), make('B'), make('C')], []] });
    t.cast(0, 'Test Make Soldier');
    t.cast(0, 'Test Make Elf');
    fight(t, [['Test Vanguard', 1]]);
    expect(t.sc.state.zones.exile.length).toBe(2);
    expect(() => t.cast(0, 'Test Make A')).toThrow();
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
