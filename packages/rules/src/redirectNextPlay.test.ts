// Damage dealt to somebody else instead (CR 614.9): the next 1 damage, or all of the next time, for what an ability names.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const monk = (text: string, name = 'Test Monk') => readCard(name, 'Creature — Human Monk', '{1}', text, '4/4');
const NEXT1 = '{0}: The next 1 damage that would be dealt to ~ this turn is dealt to target creature you control instead.';
const table = (text: string): PlayTable => playTable({ battlefield: [
  [placed(monk(text.replace(/~/g, 'Test Monk')), {}), placed(creature('Test Ox', '{1}', 9, 9), {})],
  [placed(readCard('Test Rod', 'Artifact', '{1}', '{0}: Test Rod deals 3 damage to any target.'), {}), placed(creature('Test Yak', '{1}', 5, 5), {})]] });
const at = (t: PlayTable, ...what: (string | number)[]): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: what.map((w) => [typeof w === 'number' ? { player: w } : { obj: t.sc.id(w) }]) }
  : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Rod')] } : undefined);
/** Seat 0 sets it up, then seat 1's artifact strikes. */
const strike = (t: PlayTable, to: string | number): void => {
  if (t.sc.state.turn.priority !== 1) t.d.pass(0);
  t.activate(1, 'Test Rod', 0, at(t, to));
};
const hurt = (t: PlayTable, name: string): number => t.sc.find(name).damage;

describe('the next N damage', () => {
  it('that much goes to the other, the rest stays; once', () => {
    const t = table(NEXT1);
    t.activate(0, 'Test Monk', 0, at(t, 'Test Ox'));
    strike(t, 'Test Monk');
    expect([hurt(t, 'Test Monk'), hurt(t, 'Test Ox')]).toStrictEqual([2, 1]);
    const again = table(NEXT1);
    again.activate(0, 'Test Monk', 0, at(again, 'Test Ox'));
    again.activate(0, 'Test Monk', 0, at(again, 'Test Ox'));
    strike(again, 'Test Monk');
    expect([hurt(again, 'Test Monk'), hurt(again, 'Test Ox')]).toStrictEqual([1, 2]);
    strike(again, 'Test Ox');
    expect([hurt(again, 'Test Monk'), hurt(again, 'Test Ox')]).toStrictEqual([1, 5]);
  });
  it('nothing changes once the other creature is gone (CR 614.9), and nothing for another target', () => {
    const t = table(NEXT1);
    t.activate(0, 'Test Monk', 0, at(t, 'Test Ox'));
    strike(t, 'Test Yak');
    expect([hurt(t, 'Test Yak'), hurt(t, 'Test Ox')]).toStrictEqual([3, 0]);
    // The Ox dies before the damage comes.
    t.sc.find('Test Ox').damage = 9;
    strike(t, 'Test Monk');
    expect([t.sc.find('Test Ox').zone, hurt(t, 'Test Monk')]).toStrictEqual(['graveyard', 3]);
  });
  it('to itself, for a target; and to you', () => {
    const t = table('{0}: The next 2 damage that would be dealt to target creature this turn is dealt to ~ instead.');
    t.activate(0, 'Test Monk', 0, at(t, 'Test Ox'));
    strike(t, 'Test Ox');
    expect([hurt(t, 'Test Ox'), hurt(t, 'Test Monk')]).toStrictEqual([1, 2]);
    const you = table('{0}: The next 1 damage that would be dealt to target creature this turn is dealt to you instead.');
    const life = you.life(0);
    you.activate(0, 'Test Monk', 0, at(you, 'Test Ox'));
    strike(you, 'Test Ox');
    expect([hurt(you, 'Test Ox'), you.life(0)]).toStrictEqual([2, life - 1]);
  });
  it('two monks that each send theirs to the other do not go round for ever (CR 614.5)', () => {
    const t = playTable({ battlefield: [[placed(monk(NEXT1.replace('~', 'Test Monk')), {}), placed(monk(NEXT1.replace('~', 'Test Nun'), 'Test Nun'), {})], [placed(readCard('Test Rod', 'Artifact', '{1}', '{0}: Test Rod deals 3 damage to any target.'), {})]] });
    t.activate(0, 'Test Monk', 0, at(t, 'Test Nun'));
    t.activate(0, 'Test Nun', 0, at(t, 'Test Monk'));
    strike(t, 'Test Monk');
    expect(hurt(t, 'Test Monk') + hurt(t, 'Test Nun')).toBe(3);
    expect(t.sc.state.redirects?.map((r) => r.next?.left)).toStrictEqual([0, 0]);
  });
});

describe('the next time', () => {
  it('all of it, from anything', () => {
    const t = table('{0}: The next time damage would be dealt to ~ this turn, that damage is dealt to any target instead.');
    const life = t.life(1);
    t.activate(0, 'Test Monk', 0, at(t, 1));
    strike(t, 'Test Monk');
    expect([hurt(t, 'Test Monk'), t.life(1)]).toStrictEqual([0, life - 3]);
    strike(t, 'Test Monk');
    expect([hurt(t, 'Test Monk'), t.life(1)]).toStrictEqual([3, life - 3]);
  });
  it('of the chosen source, to you', () => {
    const t = table('{0}: The next time a source of your choice would deal damage to you this turn, that damage is dealt to ~ instead.');
    const life = t.life(0);
    t.activate(0, 'Test Monk', 0, at(t));
    strike(t, 0);
    expect([t.life(0), hurt(t, 'Test Monk')]).toStrictEqual([life, 3]);
  });
});

describe('in words, and what is not read', () => {
  it.each([
    'The next 1 damage that would be dealt to ~ this turn is dealt to target creature you control instead.',
    'The next time a source of your choice would deal damage to you this turn, that damage is dealt to target creature you control instead.',
    'The next time damage would be dealt to ~ this turn, that damage is dealt to any target instead.',
  ])('%s', (text) => {
    const read = (s: string) => written('Test Odd', 'Creature', '{1}', '{T}: ' + s).extra.map(({ span: _s, ...a }) => a);
    const said = written('Test Odd', 'Creature', '{1}', '{T}: ' + text).extra.map((a) => explainAbility(a)).join(' ');
    expect(read(said.replace(/^.*?: /, ''))).toStrictEqual(read(text));
  });
  it.each([
    'The next 1 damage that would be dealt to ~ is dealt to target creature you control instead.',
    'The next time a source of your choice would deal damage to you this turn, that damage is dealt to each creature instead.',
    "The next 1 damage that would be dealt to ~ this turn is dealt to that frob's controller instead.",
  ])('left by hand: %s', (text) => {
    const read = written('Test Odd', 'Creature', '{1}', '{T}: ' + text).extra;
    expect(read.length > 0 && read.every(isAutomatic)).toBe(false);
  });
});
