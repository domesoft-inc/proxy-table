// Instructions done once for each of several things, others of the same controller, one of several targets, and what fought this turn.
import { describe, expect, it } from 'vitest';
import type { Seat } from './state.js';
import { aimAt, fight, playedWhole, readCard, say } from './testing/play.js';

const meant = (card: ReturnType<typeof readCard>): unknown => JSON.parse(JSON.stringify(card.extra, (k, v: unknown) => (k === 'span' ? undefined : v)));
const spell = (text: string) => readCard('Test Word', 'Instant', '{0}', text);
const says = (pairs: [string, string][]) => { for (const [said, plain] of pairs) expect(meant(spell(said)), said).toStrictEqual(meant(spell(plain))); };
const body = (name: string, pt: string, kind = 'Bear', cost = '{0}') => readCard(name, 'Creature — ' + kind, cost, '', pt);
const cub = body('Cub', '2/2');
const mole = body('Mole', '1/1', 'Mole');
const ox = body('Ox', '3/5', 'Ox');

describe('once for each of them', () => {
  it('each land destroyed asks the one who controlled it (CR 608.2c)', () => {
    const field = (name: string) => readCard(name, 'Basic Land — Plains', '', '');
    const t = playedWhole({ hands: [[spell('Destroy all Plains. For each land destroyed this way, Test Word deals 1 damage to that land\'s controller unless they pay {2}.')], []], battlefield: [[field('Field')], [field('Meadow'), field('Lea')]] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Word');
    expect([before[0]! - t.life(0), before[1]! - t.life(1)]).toStrictEqual([1, 2]);
  });
  it('each of the tokens may take an Equipment', () => {
    const blade = (name: string) => readCard(name, 'Artifact — Equipment', '{0}', 'Equipped creature gets +1/+1.\nEquip {1}');
    const t = playedWhole({ hands: [[spell('Create two 2/2 red Rebel creature tokens. For each of those tokens, you may attach an Equipment you control to it.')], []], battlefield: [[blade('Blade')], []] });
    t.cast(0, 'Test Word', say(true));
    const on = t.sc.find('Blade').attachedTo;
    expect(on && 'obj' in on ? t.sc.state.objects[on.obj]?.zone : null).toBe('battlefield');
  });
  it('the life of each artifact destroyed goes to its own controller', () => {
    const urn = readCard('Urn', 'Artifact', '{3}', '');
    const orb = readCard('Orb', 'Artifact', '{5}', '');
    const t = playedWhole({ hands: [[spell('Destroy all artifacts. The controller of each of those artifacts gains life equal to its mana value.')], []], battlefield: [[urn], [orb]] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Word');
    expect([t.life(0) - before[0]!, t.life(1) - before[1]!]).toStrictEqual([3, 5]);
  });
});

describe('others, and one of several', () => {
  it('each other creature of the same controller, and nobody else\'s', () => {
    const t = playedWhole({ hands: [[spell('Test Word deals 4 damage to target creature an opponent controls. Then Test Word deals 1 damage to each other creature that player controls.')], []], battlefield: [[cub], [ox, body('Elk', '3/3', 'Elk')]] });
    t.cast(0, 'Test Word', aimAt(['Ox']));
    expect([t.sc.find('Cub').damage, t.sc.find('Ox').damage, t.sc.find('Elk').damage]).toStrictEqual([0, 4, 1]);
  });
  it('each of the two deals its own damage', () => {
    const t = playedWhole({ hands: [[spell('Up to two target creatures you control each get +1/+0 until end of turn. They each deal damage equal to their power to target creature an opponent controls.')], []], battlefield: [[cub, mole], [body('Wall', '0/9', 'Wall')]] });
    t.cast(0, 'Test Word', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Cub') }, { obj: t.sc.id('Mole') }], [{ obj: t.sc.id('Wall') }]] } : undefined));
    expect(t.sc.find('Wall').damage).toBe(5);
  });
  it('one of the three at random', () => {
    const t = playedWhole({ hands: [[spell('Choose three target permanents. Destroy one of them at random.')], []], battlefield: [[], [cub, mole, ox]] });
    t.cast(0, 'Test Word', aimAt(['Cub', 'Mole', 'Ox']));
    expect([t.sc.state.zones.battlefield.length, t.sc.state.zones.graveyard[1]?.length]).toStrictEqual([2, 1]);
  });
  it('one goes, the other grows', () => {
    const t = playedWhole({ hands: [[spell('Choose two target creatures controlled by the same player. Exile one of those creatures and put two +1/+1 counters on the other.')], []], battlefield: [[], [cub, mole]] });
    t.cast(0, 'Test Word', aimAt(['Cub', 'Mole']));
    const left = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.counters['+1/+1']);
    expect([left, t.sc.state.zones.exile.length]).toStrictEqual([[2], 1]);
  });
});

describe('this turn', () => {
  it('what blocked it dies at the end of combat (CR 509.1)', () => {
    const ram = readCard('Ram', 'Creature — Sheep', '{0}', 'Whenever Ram attacks, at this turn\'s next end of combat, destroy all creatures that blocked it this turn.', '1/6');
    const t = playedWhole({ battlefield: [[ram], [ox, cub]] });
    fight(t, [['Ram', 1 as Seat]], [['Ox', 'Ram']]);
    expect([t.sc.find('Ox').zone, t.sc.find('Cub').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('snow mana, and mana of a color, that was spent', () => says([
    ['You gain 1 life for each red mana spent to cast this spell.', 'You gain 1 life for each {R} spent to cast this spell.'],
    ['You gain 1 life for each snow mana spent to cast this spell.', 'You gain 1 life for each {S} spent to cast this spell.'],
  ]));
  it('a player loses the mana they have', () => {
    const t = playedWhole({ hands: [[spell('Target player loses all unspent mana.')], []] });
    const pool = t.sc.state.players[1]!.pool;
    pool.push({ type: 'R', snow: false, source: null, restriction: null });
    t.cast(0, 'Test Word', aimAt([1]));
    expect(t.sc.state.players[1]!.pool).toStrictEqual([]);
  });
  it('a creature that left, but not an artifact', () => {
    const got = (gone: string) => {
      const t = playedWhole({ hands: [[readCard('Broom', 'Instant', '{0}', 'Return target permanent to its owner\'s hand.'), spell('If a creature left the battlefield under your control this turn, you gain 4 life.')], []], battlefield: [[cub, readCard('Urn', 'Artifact', '{0}', '')], []] });
      t.cast(0, 'Broom', aimAt([gone]));
      const before = t.life(0);
      t.cast(0, 'Test Word');
      return t.life(0) - before;
    };
    expect([got('Cub'), got('Urn')]).toStrictEqual([4, 0]);
  });
  it('the same in other words', () => says([
    ['Target creature gets +1/+1 until end of turn. That creature gets an additional +4/+4 until end of turn unless any player pays {2}.', 'Target creature gets +1/+1 until end of turn. Any player may pay {2}. If no one does, that creature gets +4/+4 until end of turn.'],
    ['Choose a basic land type. Each land you control becomes that type until end of turn.', 'Each land you control becomes the basic land type of your choice until end of turn.'],
    ['Prevent the next 3 damage that would be dealt to any target this turn by a source of your choice.', 'Prevent the next 3 damage that a source of your choice would deal to any target this turn.'],
  ]));
});
