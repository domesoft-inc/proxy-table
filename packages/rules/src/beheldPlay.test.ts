// "Behold a Dragon" as an additional cost, in the words of old and new cards: whether it was paid, and the power of what
// was chosen or shown, as it is or as it last was (CR 601.2b, 608.2h, 701.4a).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { playedWhole, readCard, readings, written } from './testing/play.js';

const NEW = 'As an additional cost to cast this spell, you may behold a Dragon.\nYou gain 1 life. If a Dragon was beheld, you gain 10 life.';
const OLD = 'As an additional cost to cast this spell, you may reveal a Dragon card from your hand or choose a Dragon you control.\n'
  + 'Test Spell deals 3 damage to target creature. If you revealed a Dragon card or chose a Dragon as you cast this spell, Test Spell deals damage equal to the power of that card or creature instead.';
const MUST = 'As an additional cost to cast this spell, choose a creature you control or reveal a creature card from your hand.\nTest Spell deals damage equal to the power of the creature you chose or the card you revealed to target creature.';
const dragon = (name: string, pt: string) => readCard('Test ' + name, 'Creature — Dragon', '{5}', '', pt);
const wall = readCard('Test Wall', 'Creature — Wall', '{5}', '', '0/20');
const table = (text: string, hand = [dragon('Whelp', '5/5')], mine = [dragon('Elder', '7/7')]): PlayTable =>
  playedWhole({ hands: [[readCard('Test Spell', 'Instant', '{0}', text), ...hand], []], battlefield: [mine, [wall, readCard('Test Elk', 'Creature — Elk', '{1}', '', '1/1')]] });
/** Answers the offer, what is beheld, and the wall as the target. */
const how = (yes: boolean, name?: string, asked: string[] = []): Chooser => (p, t) => {
  asked.push(p.body.k);
  if (p.body.k === 'yesNo') return { k: 'yesNo', yes };
  if (p.body.k === 'chooseObjects' && name !== undefined) return { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === name) };
  return p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Wall') }]] } : undefined;
};
const hurt = (t: PlayTable): number => t.sc.find('Test Wall').damage;

describe('behold as a cost', () => {
  it('"if a Dragon was beheld" is whether it was paid', () => {
    const life = (yes: boolean): number => { const t = table(NEW); t.cast(0, 'Test Spell', how(yes, 'Test Whelp')); return t.life(0); };
    expect([life(true), life(false)]).toEqual([51, 41]);
  });
  it('with no Dragon at all it is not paid', () => {
    const t = table(NEW, [], []);
    t.cast(0, 'Test Spell', how(true));
    expect(t.life(0)).toBe(41);
  });
  it('the power of the card shown, of the Dragon chosen, or the printed amount', () => {
    const run = (yes: boolean, name?: string): number => { const t = table(OLD); t.cast(0, 'Test Spell', how(yes, name)); return hurt(t); };
    expect([run(true, 'Test Whelp'), run(true, 'Test Elder'), run(false)]).toEqual([5, 7, 3]);
  });
  it('as it last was, when the one chosen has gone meanwhile', () => {
    const t = table(OLD, [readCard('Test End', 'Instant', '{0}', 'Destroy target creature.')]);
    t.put(0, 'Test Spell', how(true, 'Test Elder'));
    t.sc.find('Test Elder').counters['+1/+1'] = 2;
    t.cast(0, 'Test End', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Elder') }]] } : undefined));
    expect([hurt(t), t.sc.find('Test Elder').zone]).toEqual([9, 'graveyard']);
  });
  it('where it must be paid, a creature somebody else controls does not do', () => {
    const t = table(MUST);
    t.cast(0, 'Test Spell', how(true, 'Test Elder'));
    expect(hurt(t)).toBe(7);
    expect(() => table(MUST, [], []).cast(0, 'Test Spell', how(true))).toThrow();
  });
});

it.each([
  'You gain 1 life. If a Dragon was beheld, you gain 10 life.',
  'As an additional cost to cast this spell, you may behold a Dragon.\nIf an Elf was beheld, you gain 10 life.',
])('left by hand: %s', (text) => expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).toContain('none'));
