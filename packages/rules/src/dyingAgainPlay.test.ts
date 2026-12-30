// "If a creature dying causes a triggered ability of a permanent you control to trigger, that ability
// triggers an additional time" (CR 603.2d) beside abilities worded "leaves the battlefield". Dying is
// one way of leaving the battlefield (CR 603.6c, 700.4): when a creature dies, an ability that waits
// for it to leave has triggered because it died, and triggers again. Exiled or returned to a hand,
// it left without dying, and the ability triggers once. Both abilities look back in time (CR 603.10a).
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, readCard } from './testing/play.js';

const hall = () => readCard('Test Echo Hall', 'Artifact', '{1}', 'If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
const watcher = (when: string) => readCard('Test Watcher', 'Enchantment', '{G}', when + ', you gain 1 life.');
const spell = (text: string) => readCard('Test Farewell', 'Instant', '{0}', text);
const DESTROY = 'Destroy target creature.';
const EXILE = 'Exile target creature.';
const BOUNCE = "Return target creature to its owner's hand.";
const ox = (text = '') => readCard('Test Ox', 'Creature — Ox', '{W}', text, '2/2');

describe('a creature dying makes abilities trigger again (CR 603.2d)', () => {
  it.each([
    ['Whenever a creature leaves the battlefield', DESTROY, 42],
    ['Whenever a creature leaves the battlefield', EXILE, 41],
    ['Whenever a creature leaves the battlefield', BOUNCE, 41],
    ['Whenever a creature dies', DESTROY, 42],
    ['Whenever a creature dies', EXILE, 40],
  ])('%s: %s', (when, text, life) => {
    const t = playTable({ hands: [[spell(text)], []], battlefield: [[hall(), watcher(when), ox()], []] });
    t.cast(0, 'Test Farewell', aimAt(['Test Ox']));
    expect(t.life(0)).toBe(life);
  });
  it.each([[DESTROY, 42], [EXILE, 41], [BOUNCE, 41]])('the creature that leaves has the ability itself: %s', (text, life) => {
    const t = playTable({ hands: [[spell(text)], []], battlefield: [[hall(), ox('When Test Ox leaves the battlefield, you gain 1 life.')], []] });
    t.cast(0, 'Test Farewell', aimAt(['Test Ox']));
    expect(t.life(0)).toBe(life);
  });
  it('an artifact that is no creature leaves without a creature dying', () => {
    const relic = readCard('Test Relic', 'Artifact', '{1}', '');
    const t = playTable({ hands: [[spell('Destroy target artifact.')], []], battlefield: [[hall(), watcher('Whenever a permanent leaves the battlefield'), relic], []] });
    t.cast(0, 'Test Farewell', aimAt(['Test Relic']));
    expect(t.life(0)).toBe(41);
  });
});
