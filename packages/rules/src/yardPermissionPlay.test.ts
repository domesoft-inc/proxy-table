// Playing lands and casting permanent spells from the graveyard by a permission good for one a turn: one of
// each permanent type (CR 110.4, 601.2a), or one card, which gains an ability (CR 305.1, 611.2c).
import { describe, expect, it } from 'vitest';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const muld = () => readCard('Test Tidecaller', 'Creature — Elemental Avatar', '{3}{B}{G}{U}', 'During each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard.', '6/6');
const paragon = () => readCard('Test Keeper', 'Creature — Angel', '{2}{W}{W}', 'Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life."', '3/4');
const golem = (name = 'Test Golem') => ({ ...creature(name, '{1}', 2, 2), card: { ...creature(name, '{1}', 2, 2).card, typeLine: 'Artifact Creature — Golem' } });
const spark = () => readCard('Test Spark', 'Instant', '{R}', 'Destroy target creature.');
const lands = (t: PlayTable, seat: 0 | 1, name: string) => { t.d.act(seat, { t: 'playLand', obj: t.sc.id(name), face: 'front' }); t.settle(); };

describe('a permanent spell of each permanent type', () => {
  it('one land and one spell of each type; what is neither is refused', () => {
    const t = playTable({ battlefield: [[placed(muld(), {})], []], graveyards: [[basic('Forest'), creature('Test Elk', '{1}', 2, 2), creature('Test Boar', '{1}', 2, 2), readCard('Test Lamp', 'Artifact', '{1}', '{T}: You gain 1 life.'), spark()], []] });
    t.cast(0, 'Test Elk');
    expect(() => t.cast(0, 'Test Boar')).toThrow();
    expect(() => t.cast(0, 'Test Spark')).toThrow();
    t.cast(0, 'Test Lamp');
    lands(t, 0, 'Forest');
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Tidecaller', 'Test Elk', 'Test Lamp', 'Forest']);
  });
  it('of a card with two types the caster names the one it uses up', () => {
    const go = (type: string) => {
      const t = playTable({ battlefield: [[placed(muld(), {})], []], graveyards: [[golem(), creature('Test Elk', '{1}', 2, 2)], []] });
      t.cast(0, 'Test Golem', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((m) => m.includes('your ' + type))] } : undefined));
      return t;
    };
    const asArtifact = go('artifact');
    asArtifact.cast(0, 'Test Elk');
    expect(asArtifact.names(asArtifact.sc.state.zones.battlefield)).toContain('Test Elk');
    expect(() => go('creature').cast(0, 'Test Elk')).toThrow();
  });
  it('not in the turn of another player, and not from their graveyard', () => {
    const t = playTable({ turn: { active: 1, priority: 0 }, battlefield: [[placed(muld(), {})], []], graveyards: [[readCard('Test Moth', 'Creature — Insect', '{1}', 'Flash', '1/1')], []] });
    expect(() => t.cast(0, 'Test Moth')).toThrow();
    const u = playTable({ battlefield: [[placed(muld(), {})], []], graveyards: [[], [creature('Test Elk', '{1}', 2, 2)]] });
    expect(() => u.cast(0, 'Test Elk')).toThrow();
  });
});

describe('one land or one cheap permanent spell', () => {
  it('the land uses it up, and what was played gains the ability', () => {
    const t = playTable({ battlefield: [[placed(paragon(), {})], []], graveyards: [[basic('Forest'), creature('Test Elk', '{1}', 2, 2)], []] });
    lands(t, 0, 'Forest');
    expect(() => t.cast(0, 'Test Elk')).toThrow();
  });
  it('the spell uses it up; the creature is exiled when it dies, with 2 life gained', () => {
    const t = playTable({ battlefield: [[placed(paragon(), {})], []], hands: [[spark()], []], graveyards: [[basic('Forest'), creature('Test Elk', '{1}', 2, 2), creature('Test Whale', '{4}', 2, 2)], []] });
    expect(() => t.cast(0, 'Test Whale')).toThrow();
    t.cast(0, 'Test Elk');
    expect(() => lands(t, 0, 'Forest')).toThrow();
    t.cast(0, 'Test Spark', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Elk') }]] } : undefined));
    expect(t.life(0)).toBe(42);
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Elk']);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'During each of your turns, you may play a land and cast an instant spell of each permanent type from your graveyard.',
    'Once during each of your turns, you may play a land from your graveyard or cast a permanent spell from your hand.',
    'Once during each turn, you may play a land from your graveyard or cast a permanent spell from your graveyard.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
