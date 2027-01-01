// Enlist (CR 702.154): a creature that stays home is tapped as the attack is declared, and adds its power.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { ENLIST_TITLE } from './promptTitles.js';
import { basic, creature, placed } from './testing/scenario.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { fight, playTable, readCard, readings, written } from './testing/play.js';
import { viewFor } from './view.js';

const scout = () => readCard('Test Scout', 'Creature — Human Soldier', '{1}{W}', 'Enlist', '1/3');
const ox = (name = 'Test Ox', power = 3) => creature(name, '{2}{G}', power, 3);
/** Taps the creature of that name for enlist; null: declines. */
const taking = (name: string | null): Chooser => (p, t) =>
  (p.title === ENLIST_TITLE && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: name === null ? [] : [t.sc.id(name)] } : undefined);
const offered = (t: PlayTable) => t.asked.flatMap((p) => (p.title === ENLIST_TITLE && p.body.k === 'chooseObjects' ? [p.body.from] : []));

describe('enlist', () => {
  it('paid: the creature is tapped and its power is added until end of turn', () => {
    const t = playTable({ battlefield: [[scout(), ox()], []] });
    fight(t, [['Test Scout', 1]], [], taking('Test Ox'));
    expect([t.life(1), t.sc.find('Test Ox').status.tapped]).toStrictEqual([40 - 4, true]);
  });

  it('declined: nothing is tapped, nothing added', () => {
    const t = playTable({ battlefield: [[scout(), ox()], []] });
    fight(t, [['Test Scout', 1]], [], taking(null));
    expect([offered(t).length, t.life(1), t.sc.find('Test Ox').status.tapped]).toStrictEqual([1, 39, false]);
  });

  it('only an untapped creature of yours that stays home can be tapped, and each for one attacker', () => {
    const t = playTable({ battlefield: [[scout(), readCard('Test Guide', 'Creature — Human', '{W}', 'Enlist', '1/1'), ox(), ox('Test Bull', 2), basic('Forest')], [ox('Test Foe')]] });
    fight(t, [['Test Scout', 1], ['Test Guide', 1], ['Test Bull', 1]], [], taking('Test Ox'));
    // Asked once: the other attacker finds nobody left to tap.
    expect(offered(t)).toStrictEqual([[t.sc.id('Test Ox')]]);
    expect(t.life(1)).toBe(40 - (1 + 3) - 1 - 2);
  });

  it('one that just came under your control only with haste, and never a tapped one (CR 702.154a)', () => {
    const swift = readCard('Test Racer', 'Creature — Goblin', '{R}', 'Haste', '2/1');
    const t = playTable({ battlefield: [[scout(), placed(ox(), { sick: true }), placed(ox('Test Bull'), { tapped: true }), placed(swift, { sick: true })], []] });
    fight(t, [['Test Scout', 1]], [], taking('Test Racer'));
    expect([offered(t), t.life(1)]).toStrictEqual([[[t.sc.id('Test Racer')]], 40 - 3]);
  });

  it('"whenever ~ enlists a creature" and "if it enlisted a creature this combat"', () => {
    const cards = () => [
      readCard('Test Veteran', 'Creature — Human', '{2}{W}', 'Enlist\nWhenever ~ enlists a creature, you gain 2 life.', '1/3'),
      readCard('Test Drum', 'Artifact', '{2}', "Whenever a creature you control attacks, if it enlisted a creature this combat, the creature that attacked gains double strike until end of turn. If that creature's power is 1 or greater, draw a card."),
      ox(), ox('Test Bull', 2)];
    const library = () => [Array.from({ length: 5 }, () => basic('Forest')), []];
    const yes = playTable({ battlefield: [cards(), []], libraries: library() });
    fight(yes, [['Test Veteran', 1], ['Test Bull', 1]], [], taking('Test Ox'));
    // Only the attacker that enlisted has double strike, and one card is drawn for it.
    expect([yes.life(0), yes.life(1), yes.hand(0).length]).toStrictEqual([42, 40 - 2 * (1 + 3) - 2, 1]);
    const no = playTable({ battlefield: [cards(), []], libraries: library() });
    fight(no, [['Test Veteran', 1], ['Test Bull', 1]], [], taking(null));
    expect([no.life(0), no.life(1), no.hand(0).length]).toStrictEqual([40, 40 - 1 - 2, 0]);
  });

  it('a creature tapped for it is no mana source for the cost of attacking', () => {
    const toll = readCard('Test Toll', 'Enchantment', '{W}', "Creatures can't attack you unless their controller pays {1} for each of those creatures.");
    const dork = readCard('Test Druid', 'Creature — Elf Druid', '{G}', '{T}: Add {G}.', '1/1');
    const t = playTable({ battlefield: [[scout(), dork, basic('Forest')], [toll]] });
    fight(t, [['Test Scout', 1]], [], taking('Test Druid'));
    expect([t.life(1), t.sc.find('Test Druid').status.tapped, t.sc.find('Forest').status.tapped]).toStrictEqual([40 - 2, true, true]);
  });

  it('the computer player taps the strongest that stayed home', () => {
    const t = playTable({ battlefield: [[scout(), ox('Test Calf', 1), ox()], []] });
    let move: unknown = null;
    fight(t, [['Test Scout', 1]], [], (p, x) => {
      if (p.title === ENLIST_TITLE) move = decide(viewFor(x.sc.state, x.sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return taking(null)(p, x);
    });
    expect(move).toMatchObject({ t: 'answer', answer: { k: 'chooseObjects', objs: [t.sc.id('Test Ox')] } });
  });

  it('is read alone and in a list, and near misses are not', () => {
    for (const s of ['Enlist', 'Vigilance, enlist']) expect(readings(written('Test Odd', 'Creature — Cat', '{W}', s, { pt: '1/1' })), s).not.toContain('none');
    for (const s of ['Enlist 2', 'Whenever ~ enlists a creature, that creature gains haste until end of turn.', 'Whenever ~ attacks, if it enlisted two creatures this combat, draw a card.']) {
      expect(readings(written('Test Odd', 'Creature — Cat', '{W}', s, { pt: '1/1' })), s).toContain('none');
    }
  });
});
