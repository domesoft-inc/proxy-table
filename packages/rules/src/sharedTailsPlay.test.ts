// Endings and amounts that several cards share, read from invented card text and played: discarding
// any number (CR 107.1c, 608.2c), halves (CR 107.1a), what a permanent was before it left (CR
// 608.2h), a reflexive "when you ... this way" (CR 603.12), "when you next cast" (CR 603.7b), costs
// by target and by zone (CR 601.2c, 601.2f), a counter that brings the number to ten (CR 122.1), coin
// flips won (CR 705.2), loyalty abilities nobody may activate (CR 606.1), and cards taken from
// among those revealed or looked at (CR 701.20).
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { chars } from './characteristics.js';
import { aimAt, both, countNamed, countersOf, fight, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, text = '', pt = '2/2', type = 'Creature — Soldier', cost = '{1}'): CardSpec => written(name, type, cost, text, { pt });
const spell = (name: string, text: string, cost = '{1}', type = 'Sorcery'): CardSpec => readCard(name, type, cost, text);
const gem = (name: string, cost = '{1}'): CardSpec => readCard(name, 'Artifact', cost, '');
const ofX = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));

describe('discarding and drawing', () => {
  const rummage = spell('Test Rummage', 'Discard any number of cards, then draw that many cards plus one.');
  it('any number, also none, and draws one more than were discarded', () => {
    for (const [names, drawn] of [[['Gem A', 'Gem B'], 3], [[], 1]] as const) {
      const t = playTable({ hands: [[rummage, gem('Gem A'), gem('Gem B'), gem('Gem C')], []], libraries: [lands(6), []] });
      t.cast(0, 'Test Rummage', names.length ? pick(...names) : undefined);
      expect(t.hand(0)).toHaveLength(3 - names.length + drawn);
      expect(zoneOf(t, 'Gem C')).toBe('hand');
    }
  });
  it('the whole hand, and as many back', () => {
    const t = playTable({ hands: [[spell('Test Reforge', 'Discard your hand, then draw that many cards.'), gem('Gem A'), gem('Gem B')], []], libraries: [lands(6), []] });
    t.cast(0, 'Test Reforge');
    expect([t.hand(0).length, zoneOf(t, 'Gem A')]).toStrictEqual([2, 'graveyard']);
  });
  it('"when you discard a nonland card this way" is an ability of its own, and nothing for a land', () => {
    const desk = readCard('Test Desk', 'Artifact', '{2}', '{T}: Draw a card, then discard a card. When you discard a nonland card this way, put two charge counters on up to one target artifact.');
    for (const [gone, counters] of [['Gem A', 2], ['Plains', 0]] as const) {
      const t = playTable({ battlefield: [[desk], []], hands: [[gem('Gem A')], []], libraries: [[basic('Plains'), basic('Island')], []] });
      t.activate(0, 'Test Desk', 0, both(pick(gone), aimAt(['Test Desk'])));
      expect([zoneOf(t, gone), countersOf(t, 'Test Desk', 'charge')]).toStrictEqual(['graveyard', counters]);
    }
  });
});

describe('halves of X', () => {
  it('rounded up for tokens, down each time for life and cards', () => {
    const t = playTable({ hands: [[spell('Test Picnic', 'Create half X Food tokens, rounded up.', '{X}'), being('Test Kraken', 'When you cast this spell, you gain half X life and draw half X cards. Round down each time.', '0/4', 'Creature — Kraken', '{X}{G}')], []], libraries: [lands(6), []] });
    t.cast(0, 'Test Picnic', ofX(3));
    expect(countNamed(t, 'Food')).toBe(2);
    const life = t.life(0);
    t.cast(0, 'Test Kraken', ofX(5));
    expect([t.life(0) - life, t.hand(0).length]).toStrictEqual([2, 2]);
  });
  it('X in "when it enters" is the X its spell was cast with, and 0 when it was not cast (CR 107.3m)', () => {
    const ooze = being('Test Ooze', 'When Test Ooze enters, you gain X life.', '1/1', 'Creature — Ooze', '{X}{G}');
    const t = playTable({ hands: [[ooze, spell('Test Recall', 'Return target creature card from your graveyard to the battlefield.'), spell('Test Smite', 'Destroy target creature.')], []] });
    const life = t.life(0);
    t.cast(0, 'Test Ooze', ofX(4));
    expect(t.life(0) - life).toBe(4);
    t.cast(0, 'Test Smite', aimAt(['Test Ooze']));
    t.cast(0, 'Test Recall', aimAt(['Test Ooze']));
    expect([zoneOf(t, 'Test Ooze'), t.life(0) - life]).toStrictEqual(['battlefield', 4]);
  });
  it('is not read where nobody says how to round', () => {
    expect(readings(written('Test Vague', 'Sorcery', '{X}', 'You gain half X life.'))).toStrictEqual(['none']);
  });
});

describe('what it was, and what comes next', () => {
  it('"if it was an artifact" is judged as it left the battlefield', () => {
    const agent = being('Test Agent', "When Test Agent enters, return up to one other target artifact or creature you control to its owner's hand. If it was an artifact, put a +1/+1 counter on Test Agent.");
    for (const [name, n] of [['Gem A', 1], ['Test Aide', 0]] as const) {
      const t = playTable({ battlefield: [[gem('Gem A'), being('Test Aide')], []], hands: [[agent], []] });
      t.cast(0, 'Test Agent', aimAt([name]));
      expect([zoneOf(t, name), countersOf(t, 'Test Agent')]).toStrictEqual(['hand', n]);
    }
  });
  it('"when you next cast" copies one spell, and only one', () => {
    const t = playTable({ hands: [[spell('Test Echo', 'When you next cast an instant or sorcery spell this turn, copy that spell. You may choose new targets for the copy.', '{1}', 'Instant'), spell('Test Sip', 'You gain 2 life.'), spell('Test Gulp', 'You gain 5 life.')], []] });
    t.cast(0, 'Test Echo');
    const life = t.life(0);
    t.cast(0, 'Test Sip');
    expect(t.life(0) - life).toBe(4);
    t.cast(0, 'Test Gulp');
    expect(t.life(0) - life).toBe(9);
    expect(t.sc.state.delayed).toHaveLength(0);
  });
  it('the tenth counter, once, however it is reached', () => {
    const saint = being('Test Saint', 'When the tenth +1/+1 counter is put on Test Saint, you gain 5 life.');
    const grow = (n: string, k: number) => spell(n, 'Put ' + ['', 'a', 'two', 'three'][k] + ' +1/+1 counter' + (k > 1 ? 's' : '') + ' on target creature.');
    const t = playTable({ battlefield: [[placed(saint, { counters: { '+1/+1': 6 } })], []], hands: [[grow('Grow A', 2), grow('Grow B', 3), grow('Grow C', 1)], []] });
    const life = t.life(0);
    t.cast(0, 'Grow A', aimAt(['Test Saint']));
    expect(t.life(0) - life).toBe(0);
    t.cast(0, 'Grow B', aimAt(['Test Saint']));
    expect(t.life(0) - life).toBe(5);
    t.cast(0, 'Grow C', aimAt(['Test Saint']));
    expect(t.life(0) - life).toBe(5);
  });
  it('a coin flip won triggers, one lost does not', () => {
    const gambler = being('Test Gambler', 'Whenever you win a coin flip, create two tapped Treasure tokens.');
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const t = playTable({ seed, battlefield: [[gambler], []], hands: [[spell('Test Toss', 'Flip a coin.')], []] });
      const won = t.cast(0, 'Test Toss').some((e) => e.e.k === 'coin' && e.e.won);
      seen.add(String(won));
      expect(countNamed(t, 'Treasure')).toBe(won ? 2 : 0);
    }
    expect(seen.size).toBe(2);
  });
});

describe('costs by what is targeted and where from (CR 601.2f)', () => {
  const duelist = readCard('Test Duelist', 'Enchantment', '{1}', 'Spells you cast that target a creature cost {2} less to cast.');
  const bolt = spell('Test Jolt', 'Test Jolt deals 1 damage to any target.', '{3}', 'Instant');
  it('less with a creature among the targets, and it may then be cast with that little mana', () => {
    const t = playTable({ battlefield: [[duelist], [being('Test Foe')]], hands: [[bolt], []], pools: ['R', ''] });
    t.cast(0, 'Test Jolt', aimAt(['Test Foe']));
    expect([t.sc.find('Test Foe').damage, zoneOf(t, 'Test Jolt'), t.sc.state.players[0]!.pool.length]).toStrictEqual([1, 'graveyard', 0]);
  });
  it('not less when a player is targeted', () => {
    const t = playTable({ battlefield: [[duelist], [being('Test Foe')]], hands: [[bolt], []], pools: ['RRRR', ''] });
    t.cast(0, 'Test Jolt', aimAt([1]));
    expect(t.sc.state.players[0]!.pool).toHaveLength(1);
  });
  it('X may be as large as the reduction for a target allows', () => {
    const t = playTable({ battlefield: [[duelist], [being('Test Foe', '', '1/9')]], hands: [[spell('Test Blaze', 'Test Blaze deals X damage to any target.', '{X}')], []], pools: ['RR', ''] });
    t.cast(0, 'Test Blaze', both(ofX(4), aimAt(['Test Foe'])));
    expect(t.sc.find('Test Foe').damage).toBe(4);
  });
  it("the spell's own words: a creature that was dealt damage this turn", () => {
    const finish = readCard('Test Finish', 'Instant', '{4}', 'This spell costs {3} less to cast if it targets a creature that was dealt damage this turn.\nDestroy target creature.');
    const t = playTable({ battlefield: [[], [being('Test Foe', '', '3/3'), being('Test Friend')]], hands: [[finish, spell('Test Ping', 'Test Ping deals 1 damage to target creature.', '{0}')], []], pools: ['R', ''] });
    const offered = (): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id('Test Finish'));
    expect(offered()).toBe(false);
    t.cast(0, 'Test Ping', aimAt(['Test Foe']));
    expect(offered()).toBe(true);
    t.cast(0, 'Test Finish', aimAt(['Test Foe']));
    expect(zoneOf(t, 'Test Foe')).toBe('graveyard');
  });
  it('from the graveyard only', () => {
    const t = playTable({ battlefield: [[readCard('Test Crypt', 'Enchantment', '{1}', 'Spells you cast from your graveyard cost {2} less to cast.\nYou may cast artifact spells from your graveyard.')], []], hands: [[gem('Gem A', '{3}')], []], graveyards: [[gem('Gem B', '{3}')], []], pools: ['RRRR', ''] });
    t.cast(0, 'Gem B');
    expect(t.sc.state.players[0]!.pool).toHaveLength(3);
    t.cast(0, 'Gem A');
    expect(t.sc.state.players[0]!.pool).toHaveLength(0);
  });
});

describe('cards from among them', () => {
  const four = [basic('Plains'), being('Test Aide'), basic('Island'), spell('Test Sip', 'You gain 2 life.')];
  it('all land cards enter tapped, the rest go to the bottom', () => {
    const t = playTable({ hands: [[spell('Test Wake', 'Reveal the top X cards of your library. Put all land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order.', '{X}')], []], libraries: [[...four, gem('Gem Z')], []] });
    t.cast(0, 'Test Wake', ofX(4));
    expect(['Plains', 'Island'].map((n) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(n)); return [d.zone, d.tapped]; })).toStrictEqual([['battlefield', true], ['battlefield', true]]);
    expect(t.names([...t.sc.state.zones.library[0]!].reverse())[0]).toBe('Gem Z');
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(0);
  });
  it('any number of permanent cards enter, the rest go to the hand', () => {
    const t = playTable({ hands: [[spell('Test Tide', 'Look at the top four cards of your library. Put any number of permanent cards from among them onto the battlefield and the rest into your hand.')], []], libraries: [four, []] });
    t.cast(0, 'Test Tide', pick('Test Aide', 'Island'));
    expect(['Plains', 'Test Aide', 'Island', 'Test Sip'].map((n) => zoneOf(t, n))).toStrictEqual(['hand', 'battlefield', 'battlefield', 'hand']);
  });
  it('a land card must be taken when one is revealed', () => {
    const t = playTable({ hands: [[spell('Test Dig', 'Reveal the top four cards of your library. Put a land card from among them onto the battlefield and the rest into your graveyard.')], []], libraries: [four, []] });
    t.cast(0, 'Test Dig');
    const ask = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(ask?.body.k === 'chooseObjects' && [ask.body.min, ask.body.max]).toStrictEqual([1, 1]);
    expect(t.sc.state.zones.battlefield).toHaveLength(1);
  });
  it('up to X basic lands, the X said in the same breath', () => {
    const t = playTable({ battlefield: [[placed(being('Test Aide'), { tapped: true }), placed(being('Test Second'), { tapped: true }), being('Test Third')], []], hands: [[spell('Test Harvest', 'Search your library for up to X basic land cards, where X is the number of tapped creatures you control, put those cards onto the battlefield tapped, then shuffle.')], []], libraries: [[basic('Plains'), basic('Island'), basic('Swamp')], []] });
    t.cast(0, 'Test Harvest', pick('Plains', 'Swamp'));
    expect(['Plains', 'Island', 'Swamp'].map((n) => zoneOf(t, n))).toStrictEqual(['battlefield', 'library', 'battlefield']);
  });
  it('up to three lands from the hand, and a land from any graveyard', () => {
    const t = playTable({ hands: [[spell('Test Settle', 'You may put up to three land cards from your hand onto the battlefield tapped.'), spell('Test Reclaim', 'You may put a land card from a graveyard onto the battlefield tapped under your control.'), basic('Plains'), basic('Island')], []], graveyards: [[], [basic('Swamp')]] });
    t.cast(0, 'Test Settle', both(say(true), pick('Plains', 'Island')));
    expect([zoneOf(t, 'Plains'), zoneOf(t, 'Island')]).toStrictEqual(['battlefield', 'battlefield']);
    t.cast(0, 'Test Reclaim', both(say(true), pick('Swamp')));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Swamp'))).toMatchObject({ zone: 'battlefield', controller: 0, tapped: true });
  });
});

describe('the rest', () => {
  it('nobody may activate loyalty abilities, and other abilities stay', () => {
    const sun = readCard('Test Sun', 'Artifact', '{6}', "Players can't activate planeswalkers' loyalty abilities.");
    const walker = readCard('Test Wanderer', 'Planeswalker — Test', '{3}', '+1: You gain 1 life.', '4');
    const lamp = readCard('Test Lamp', 'Artifact', '{1}', '{T}: You gain 1 life.');
    const t = playTable({ battlefield: [[sun, placed(walker, { counters: { loyalty: 4 } }), lamp], []] });
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Wanderer'), ability: 0 })).toMatch(/can't activate/);
    t.activate(0, 'Test Lamp', 0);
    expect(t.life(0)).toBe(41);
  });
  it('protection from multicolored (CR 702.16, 105.2)', () => {
    const t = playTable({ battlefield: [[being('Test Serpent', 'Protection from multicolored')], []], hands: [[], [spell('Test Gold', 'Destroy target creature.', '{B}{R}', 'Instant'), spell('Test Mono', 'Destroy target creature.', '{B}', 'Instant')]], turn: { active: 0, priority: 1 } });
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Test Gold'), face: 'front' })).toBeTruthy();
    t.cast(1, 'Test Mono', aimAt(['Test Serpent']));
    expect(zoneOf(t, 'Test Serpent')).toBe('graveyard');
  });
  it('a token created tapped and attacking, and an amount by equipped creatures', () => {
    const ship = being('Test Cutter', 'Whenever Test Cutter attacks, create a tapped and attacking 4/3 colorless Bird artifact creature token with flying. Exile that token at end of combat.', '1/1');
    const t = playTable({ battlefield: [[ship], []] });
    const life = t.life(1);
    fight(t, [['Test Cutter', 1]]);
    expect([life - t.life(1), countNamed(t, 'Bird')]).toStrictEqual([5, 0]);
  });
  it('"her power" is the power of the card, and a list ends at a bare comma', () => {
    const queen = being('Test Queen', 'Whenever a creature with flying attacks you, Test Queen deals damage equal to her power to that creature.', '3/3');
    expect(readings(queen)).toStrictEqual(['understood']);
    const pump = being('Test Smith', 'Whenever Test Smith attacks, if you control two or more artifacts, creatures you control get +2/+2 until end of turn.', '1/1');
    const t = playTable({ battlefield: [[pump, gem('Gem A'), gem('Gem B')], []] });
    const life = t.life(1);
    fight(t, [['Test Smith', 1]]);
    expect(life - t.life(1)).toBe(3);
  });
});
