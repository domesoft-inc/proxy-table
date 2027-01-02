// "Reveal / tap / return any number of ..." (CR 608.2d, 701.20a) and what counts them "this way", played through the engine.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';
import { viewFor } from './view.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as Read).extra.every(isAutomatic);
const said = (text: string): string => (written('Test Words', 'Instant', '{1}', text) as Read).extra.map((a) => explainAbility(a)).join(' ');
const choose = (...names: string[]): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: names.map((n) => t.sc.id(n)) } : undefined);
const green = (name: string) => readCard(name, 'Creature — Elf', '{G}', '', '1/1');

describe('reveal any number of cards in your hand', () => {
  const scent = readCard('Test Scent', 'Instant', '{G}', 'Reveal any number of green cards in your hand. You gain 2 life for each card revealed this way.');
  const table = (): PlayTable => playTable({ hands: [[scent, green('Test Elf'), green('Test Sprite'), readCard('Test Imp', 'Creature — Imp', '{B}', '', '1/1')], []] });

  it('only such cards are offered; those chosen are counted and seen by all, the others are not', () => {
    const t = table();
    const events = t.cast(0, 'Test Scent', choose('Test Elf'));
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects')!;
    expect(asked.body.k === 'chooseObjects' ? [asked.body.from.length, asked.body.min, asked.body.max] : null).toStrictEqual([2, 0, 2]);
    expect(asked.private).toBe(true);
    expect(t.life(0)).toBe(42);
    expect(events.flatMap((e) => (e.e.k === 'reveal' ? [[e.e.to, e.e.objs, e.was?.shown?.length]] : []))).toStrictEqual([['all', [t.sc.id('Test Elf')], 1]]);
    // Once it has resolved the hand is its owner's alone again (CR 701.20a).
    const seen = JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1));
    expect([seen.includes('Test Elf'), seen.includes('Test Sprite'), seen.includes('Test Imp')]).toStrictEqual([false, false, false]);
    expect(t.hand(0)).toHaveLength(3);
  });
  it('none is a choice too', () => {
    const t = table();
    t.cast(0, 'Test Scent', choose());
    expect(t.life(0)).toBe(40);
  });
  it('mana for each of them', () => {
    const t = playTable({ pools: [''], hands: [[readCard('Test Cog', 'Artifact', '{1}', ''), readCard('Test Gear', 'Artifact', '{1}', '')], []],
      battlefield: [[placed(readCard('Test Smelter', 'Artifact Creature — Construct', '{3}', '{T}: Reveal any number of artifact cards in your hand. Add {C}{C} for each card revealed this way.', '1/2'), {})], []] });
    // It asks something, so it is activated with priority and not in the middle of a payment (docs section 7).
    t.activate(0, 'Test Smelter', 0, choose('Test Cog', 'Test Gear'));
    expect(t.sc.state.players[0]!.pool).toHaveLength(4);
  });
});

describe('tap or return any number of your permanents', () => {
  it('untapped creatures you control are tapped and counted', () => {
    const t = playTable({ hands: [[readCard('Test Rally', 'Sorcery', '{W}', 'Tap any number of untapped creatures you control. You gain 4 life for each creature tapped this way.')], []],
      battlefield: [[placed(creature('Test Ox', '{1}', 2, 2), {}), placed(creature('Test Yak', '{1}', 2, 2), {}), placed(creature('Test Elk', '{1}', 2, 2), { tapped: true })], [placed(creature('Test Boar', '{1}', 2, 2), {})]] });
    t.cast(0, 'Test Rally', choose('Test Ox', 'Test Yak'));
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects')!;
    expect(asked.body.k === 'chooseObjects' ? asked.body.from.length : 0).toBe(2);
    expect([t.life(0), t.sc.find('Test Ox').status.tapped, t.sc.find('Test Yak').status.tapped]).toStrictEqual([48, true, true]);
  });
  it('lands returned are counted', () => {
    const t = playTable({ hands: [[readCard('Test Slide', 'Sorcery', '{R}', "Return any number of Mountains you control to their owner's hand. Test Slide deals 2 damage to target player for each Mountain returned this way.")], []],
      battlefield: [[placed(basic('Mountain', 'Test Peak'), {}), placed(basic('Mountain', 'Test Crag'), {}), placed(basic('Forest', 'Test Grove'), {})], []] });
    t.cast(0, 'Test Slide', both(aimAt([1]), choose('Test Peak', 'Test Crag')));
    expect([t.life(1), t.hand(0).length]).toStrictEqual([36, 2]);
  });
});

describe('the words', () => {
  it('are said back', () => {
    expect(said('Reveal any number of green cards in your hand. You gain 2 life for each card revealed this way.')).toMatch(/Reveal any number of green cards/);
    expect(said("Return any number of Plains you control to their owner's hand.")).toMatch(/Return any number of Plains you control to their owner's hand/);
    expect(said('Tap any number of untapped creatures you control.')).toMatch(/tap any number of untapped creatures you control/i);
  });
  it('and close ones stay by hand', () => {
    expect(reads('Instant', 'Reveal any number of green cards in target player\'s hand.')).toBe(false);
    expect(reads('Instant', 'Reveal any number of green cards.')).toBe(false);
    expect(reads('Instant', 'Tap any number of shiny creatures you control.')).toBe(false);
    expect(reads('Instant', "Return any number of cards in your hand to their owner's hand.")).toBe(false);
  });
});
