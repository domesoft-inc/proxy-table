// Played: "that creature" and "that artifact" mean what the words say, not what was touched last
// (CR 608.2c; text/settleThat.ts).
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readings, written } from './testing/play.js';

const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const relic = (name = 'Test Relic') => written(name, 'Artifact', '{1}', '');

describe('"that creature" after another target was destroyed', () => {
  it('the life gained is the power of the creature, not of the artifact that is gone', () => {
    const drain = written('Test Drain', 'Sorcery', '{1}', "Target creature you control gets +1/+1 until end of turn. Destroy target artifact. You gain life equal to that creature's power.");
    expect(readings(drain)).toStrictEqual(['understood']);
    const t = playTable({ battlefield: [[bear()], [relic()]], hands: [[drain], []] });
    const before = t.life(0);
    t.cast(0, 'Test Drain', aimAt(['Test Bear'], ['Test Relic']));
    expect(t.sc.find('Test Relic').zone).toBe('graveyard');
    expect(t.life(0)).toBe(before + 3);
  });
});

describe('"that creature" after an artifact became a creature', () => {
  it('is the artifact that became one, not a creature named earlier', () => {
    const animate = written('Test Animate', 'Sorcery', '{1}', 'Target creature gets +1/+1 until end of turn. Target artifact becomes a 2/2 Golem artifact creature until end of turn. Destroy that creature.');
    expect(readings(animate)).toStrictEqual(['understood']);
    const t = playTable({ battlefield: [[bear()], [relic()]], hands: [[animate], []] });
    t.cast(0, 'Test Animate', aimAt(['Test Bear'], ['Test Relic']));
    expect([t.sc.find('Test Bear').zone, t.sc.find('Test Relic').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
});

describe('"that artifact" of the trigger event after damage to a target', () => {
  it('the artifact that entered is looked at, not the creature that was dealt damage', () => {
    const forge = written('Test Forge', 'Enchantment', '{2}', 'Whenever an artifact you control enters, ~ deals 1 damage to any target. If that artifact is a Relic, ~ deals 2 damage instead.');
    expect(readings(forge)).toStrictEqual(['understood']);
    const ox = written('Their Ox', 'Creature — Ox', '{3}', '', { pt: '0/5' });
    const t = playTable({ battlefield: [[forge], [ox]], hands: [[written('Test Idol', 'Artifact — Relic', '{1}', ''), relic('Test Plain')], []] });
    t.cast(0, 'Test Idol', aimAt(['Their Ox']));
    expect(t.sc.find('Their Ox').damage).toBe(2);
    t.cast(0, 'Test Plain', aimAt(['Their Ox']));
    expect(t.sc.find('Their Ox').damage).toBe(3);
  });
});

describe('"sacrifice ~. If you do, destroy that creature"', () => {
  it('destroys the creature that entered', () => {
    const peril = written('Test Peril', 'Enchantment', '{1}', 'When a creature enters, sacrifice ~. If you do, destroy that creature.');
    expect(readings(peril)).toStrictEqual(['understood']);
    const t = playTable({ battlefield: [[peril], []], hands: [[bear()], []] });
    t.cast(0, 'Test Bear');
    expect([t.sc.find('Test Peril').zone, t.sc.find('Test Bear').zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
});
