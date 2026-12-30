// Keywords and the wordings beside them, from invented card text: foretell (CR 702.143), blitz (CR
// 702.152), dethrone (CR 702.105), backup (CR 702.165), what a spell remembers of how it was cast,
// and the player who has the most life or is the monarch.
import { describe, expect, it } from 'vitest';
import { castableElsewhere } from './castWays.js';
import { chars } from './characteristics.js';
import type { GameState, Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { eventsFor, viewFor } from './view.js';

const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const lands = (type: 'Swamp' | 'Mountain' | 'Forest', n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic(type, 'My ' + type + ' ' + i));
const way = (re: RegExp): Chooser => (p) => {
  if (p.title !== 'choosing how to cast a spell' || p.body.k !== 'modes') return undefined;
  return { k: 'modes', modes: [p.body.texts.findIndex((o) => re.test(o))] };
};
const automatic = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const bear = (name = 'Test Bear') => readCard(name, 'Creature — Bear', '{1}{G}', '', '2/2');
const later = (t: PlayTable, seat: Seat = 0): void => { advance(t, mainOf(seat, t.sc.state.turn.number)); };

describe('foretell (CR 702.143)', () => {
  const plan = () => readCard('Test Plan', 'Sorcery', '{4}{B}{B}', 'You gain 3 life. If this spell was foretold, you gain 5 life instead.\nForetell {1}{B}');
  const table = (card: CardSpec) => playTable({ pools: ['', ''], hands: [[card], []], battlefield: [lands('Swamp', 6), []], libraries: [deck(), deck()] });
  it('is exiled face down for {2}, and cast for its foretell cost on a later turn only', () => {
    const t = table(plan());
    t.activate(0, 'Test Plan', t.sc.state.zones.hand[0]?.length ? of(t, 'Test Plan').abilities.findIndex((a) => a.ir.kind === 'activated') : 0);
    const card = t.sc.find('Test Plan');
    expect([card.zone, card.status.faceDown, t.sc.state.zones.stack.length]).toStrictEqual(['exile', true, 0]);
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.tapped)).toHaveLength(2);
    expect(castableElsewhere(t.sc.state, t.sc.lib, 0)).toHaveLength(0);
    later(t);
    expect([castableElsewhere(t.sc.state, t.sc.lib, 0).length, castableElsewhere(t.sc.state, t.sc.lib, 1).length]).toStrictEqual([1, 0]);
    const before = t.life(0);
    t.cast(0, 'Test Plan');
    expect([t.life(0) - before, t.sc.find('Test Plan').zone]).toStrictEqual([5, 'graveyard']);
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.tapped)).toHaveLength(2);
  });
  it('cast from the hand it was not foretold', () => {
    const t = table(plan());
    const before = t.life(0);
    t.cast(0, 'Test Plan');
    expect(t.life(0) - before).toBe(3);
  });
  it('nobody else learns which card it is before it is cast (CR 702.143a, 406.3)', () => {
    const t = table(plan());
    const told = (seat: Seat | null): boolean => {
      const seen = JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events)]);
      return seen.includes('Test Plan') || seen.includes('oretell {1}{B}');
    };
    const leaks: string[] = [];
    const watch = (when: string): void => { for (const seat of [1, null]) if (told(seat)) leaks.push(when + ' ' + seat); };
    const index = of(t, 'Test Plan').abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Plan', index, () => { watch('while paying'); return undefined; });
    watch('exiled');
    advance(t, (s: GameState) => { watch('turn ' + s.turn.number); return mainOf(0, 3)(s); });
    expect(t.sc.find('Test Plan').zone).toBe('exile');
    expect([leaks, told(0)]).toStrictEqual([[], true]);
    t.cast(0, 'Test Plan');
    expect(told(1)).toBe(true);
  });
  it('nor when the player takes it back while paying', () => {
    const t = table(plan());
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Plan'), ability: of(t, 'Test Plan').abilities.findIndex((a) => a.ir.kind === 'activated') });
    expect(t.sc.state.pending).not.toBeNull();
    t.d.act(0, { t: 'cancel' });
    expect([t.sc.find('Test Plan').zone, JSON.stringify([viewFor(t.sc.state, t.sc.lib, 1), eventsFor(t.sc.state, t.sc.lib, 1, t.sc.state.events)]).includes('Test Plan')]).toStrictEqual(['hand', false]);
  });
  it('is not foretold on another player\'s turn', () => {
    const t = playTable({ pools: ['UU', ''], hands: [[plan()], []], turn: { active: 1, priority: 0 }, libraries: [deck(), deck()] });
    const index = of(t, 'Test Plan').abilities.findIndex((a) => a.ir.kind === 'activated');
    expect(() => t.activate(0, 'Test Plan', index)).toThrow(/only during your own turn/);
  });
});

describe('what a spell remembers of how it was cast', () => {
  it('"if this spell was cast from exile"', () => {
    const boon = () => readCard('Test Boon', 'Sorcery', '{B}', 'You gain 1 life. If this spell was cast from exile, you gain 4 life.\nForetell {B}');
    const t = playTable({ pools: ['', ''], hands: [[boon()], []], battlefield: [lands('Swamp', 6), []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Boon', of(t, 'Test Boon').abilities.findIndex((a) => a.ir.kind === 'activated'));
    later(t);
    const before = t.life(0);
    t.cast(0, 'Test Boon');
    expect(t.life(0) - before).toBe(5);
    const plain = playTable({ pools: ['B', ''], hands: [[boon()], []] });
    const was = plain.life(0);
    plain.cast(0, 'Test Boon');
    expect(plain.life(0) - was).toBe(1);
  });
  it('the greatest power as the spell was cast, whatever has become of the creature (CR 608.2h)', () => {
    const gift = readCard('Test Gift', 'Instant', '{G}', 'You gain X life, where X is the greatest power among creatures you controlled as you cast this spell.');
    const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
    const big = readCard('Test Giant', 'Creature — Giant', '{4}{G}', '', '5/5');
    const t = playTable({ pools: ['GB', ''], hands: [[gift, kill], []], battlefield: [[big, bear()], []] });
    const before = t.life(0);
    t.put(0, 'Test Gift');
    t.cast(0, 'Test Kill', aimAt(['Test Giant']));
    t.settle();
    expect([t.sc.find('Test Giant').zone, t.life(0) - before]).toStrictEqual(['graveyard', 5]);
  });
  it('"twice X", and near misses that stay by hand', () => {
    expect(automatic('Draw X cards. You gain twice X life.', true)).toBe(true);
    expect(automatic('If this spell was cast from a galaxy, draw a card.', true)).toBe(false);
    expect(automatic('You gain X life, where X is the greatest power among creatures your opponents control as you cast this spell.', true)).toBe(false);
  });
  it('"instead" after a choice takes the place of the choice too (CR 608.2c)', () => {
    const rise = () => readCard('Test Rise', 'Sorcery', '{B}', 'Return up to one creature card from your graveyard to the battlefield. If this spell was foretold, return all creature cards from your graveyard to the battlefield instead.\nForetell {B}');
    const t = playTable({ pools: ['B', ''], hands: [[rise()], []], graveyards: [[bear('Test Ape'), bear('Test Elk')], []] });
    t.cast(0, 'Test Rise', pick('Test Ape'));
    expect([t.sc.find('Test Ape').zone, t.sc.find('Test Elk').zone]).toStrictEqual(['battlefield', 'graveyard']);
    const u = playTable({ pools: ['', ''], hands: [[rise()], []], graveyards: [[bear('Test Ape'), bear('Test Elk')], []], battlefield: [lands('Swamp', 4), []], libraries: [deck(), deck()] });
    u.activate(0, 'Test Rise', of(u, 'Test Rise').abilities.findIndex((a) => a.ir.kind === 'activated'));
    later(u);
    u.cast(0, 'Test Rise');
    expect([u.sc.find('Test Ape').zone, u.sc.find('Test Elk').zone]).toStrictEqual(['battlefield', 'battlefield']);
  });
});

describe('blitz (CR 702.152)', () => {
  const runner = () => readCard('Test Runner', 'Creature — Human', '{4}{R}', 'Blitz—{1}{R}, Discard a card.\nYou may cast this card from your graveyard using its blitz ability.', '3/2');
  it('has haste, is sacrificed at the end step, and draws a card as it dies', () => {
    const t = playTable({ pools: ['RR', ''], hands: [[runner(), bear()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Runner', way(/blitz/));
    expect([of(t, 'Test Runner').keywords.includes('haste'), t.sc.find('Test Bear').zone, t.hand(0).length]).toStrictEqual([true, 'graveyard', 0]);
    advance(t, (s) => s.turn.active === 1);
    expect([t.sc.find('Test Runner').zone, t.hand(0).length]).toStrictEqual(['graveyard', 1]);
  });
  it('cast for its mana cost it stays and draws nothing', () => {
    const t = playTable({ pools: ['RRRRR', ''], hands: [[runner(), bear()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Runner', way(/^Pay its mana cost/));
    advance(t, (s) => s.turn.active === 1);
    expect([t.sc.find('Test Runner').zone, t.hand(0).length]).toStrictEqual(['battlefield', 1]);
  });
  it('from the graveyard only for its blitz cost (CR 118.9a)', () => {
    const t = playTable({ pools: ['RRRRR', ''], hands: [[bear()], []], graveyards: [[runner()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Runner');
    expect([t.asked.some((p) => p.title === 'choosing how to cast a spell'), t.sc.find('Test Bear').zone, of(t, 'Test Runner').keywords.includes('haste')]).toStrictEqual([false, 'graveyard', true]);
  });
});

describe('the player with the most life, and the monarch', () => {
  const usurper = () => readCard('Test Usurper', 'Creature — Dragon', '{4}{R}', 'Dethrone', '3/3');
  const attack = (life: number[], seat: Seat): PlayTable => {
    const t = playTable({ players: 3, life, battlefield: [[usurper()], [], []], libraries: [deck(), deck(), deck()] });
    fight(t, [['Test Usurper', seat]]);
    return t;
  };
  it('dethrone counts players tied for the most life too (CR 702.105a)', () => {
    expect(countersOf(attack([10, 20, 30], 2), 'Test Usurper')).toBe(1);
    expect(countersOf(attack([10, 30, 30], 1), 'Test Usurper')).toBe(1);
    expect(countersOf(attack([10, 20, 30], 1), 'Test Usurper')).toBe(0);
    expect(countersOf(attack([40, 20, 30], 2), 'Test Usurper')).toBe(0);
  });
  it('"if it\'s attacking the player with the most life or tied for most life"', () => {
    const text = "Whenever this creature attacks, if it's attacking the player with the most life or tied for most life, you gain 2 life.";
    const gain = (seat: Seat): number => {
      const t = playTable({ players: 3, life: [10, 20, 30], battlefield: [[readCard('Test Drake', 'Creature — Drake', '{2}{R}', text, '1/1')], [], []] });
      fight(t, [['Test Drake', seat]]);
      return t.life(0) - 10;
    };
    expect([gain(1), gain(2)]).toStrictEqual([0, 2]);
  });
  it('"attacks one of your opponents, if that player is the monarch"', () => {
    const text = 'Whenever a creature attacks one of your opponents, if that player is the monarch, that creature gets +1/+1 and gains trample until end of turn.';
    const hit = (seat: Seat): number => {
      const crown = readCard('Test Crown', 'Sorcery', '{W}', 'Target opponent becomes the monarch.');
      const t = playTable({ players: 3, pools: ['W', '', ''], hands: [[crown], [], []], life: [20, 20, 20], battlefield: [[readCard('Test Rebel', 'Creature — Human', '{2}{R}', text, '1/1'), bear()], [], []] });
      t.cast(0, 'Test Crown', aimAt([1]));
      fight(t, [['Test Bear', seat]]);
      return 20 - t.life(seat);
    };
    expect([hit(1), hit(2)]).toStrictEqual([3, 2]);
    expect(automatic('Whenever a creature deals combat damage to a player, if that player is the monarch, draw a card.')).toBe(false);
  });
});

describe('backup (CR 702.165)', () => {
  const mentor = () => readCard('Test Mentor', 'Creature — Soldier', '{3}{W}', 'Vigilance\nBackup 1\nFlying\nWhenever this creature attacks, you gain 2 life.', '2/2');
  it('another creature gets the counter and what is printed below until end of turn', () => {
    const t = playTable({ pools: ['WWWW', ''], hands: [[mentor()], []], battlefield: [[bear()], []], libraries: [deck(), deck()] });
    const before = t.life(0);
    t.cast(0, 'Test Mentor', aimAt(['Test Bear']));
    expect([countersOf(t, 'Test Bear'), of(t, 'Test Bear').keywords.includes('flying'), of(t, 'Test Bear').keywords.includes('vigilance')]).toStrictEqual([1, true, false]);
    fight(t, [['Test Bear', 1]]);
    expect(t.life(0) - before).toBe(2);
    later(t, 1);
    expect([countersOf(t, 'Test Bear'), of(t, 'Test Bear').keywords.includes('flying')]).toStrictEqual([1, false]);
  });
  it('put on itself it gives only the counter', () => {
    const t = playTable({ pools: ['WWWW', ''], hands: [[mentor()], []] });
    t.cast(0, 'Test Mentor', both(aimAt(['Test Mentor'])));
    expect([countersOf(t, 'Test Mentor'), of(t, 'Test Mentor').abilities.filter((a) => a.ir.kind === 'triggered' && a.ir.when.ev === 'attacks').length]).toStrictEqual([1, 1]);
  });
  it('stays by hand when what it would give is not read', () => {
    const read = compileText('Backup 1\nWhenever this creature attacks, wobble the moon.');
    expect(read.map((a) => a.kind)[0]).toBe('unread');
    expect(automatic('Backup 2\nFlying')).toBe(true);
  });
});
