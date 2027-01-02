// Events told of one player or one attack: "a creature enchanted player controls enters" or "dies" (CR 303.4m, 603.10a), and damage to
// "the player or planeswalker it's attacking" (CR 508.1b), which is who was attacked as it was declared (CR 608.2h).
import { expect, it } from 'vitest';

import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, fight, playedWhole, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const elk = (name = 'Test Elk'): CardSpec => creature(name, '{G}', 2, 2, { subtypes: ['Elk'] });
const understood = (c: CardSpec): CardSpec => { expect(readings(c).every((r) => r === 'understood')).toBe(true); return c; };
const host = (text: string, pt?: string): CardSpec => understood(written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {}));
const table = (mine: CardSpec[], hands: [CardSpec[], CardSpec[]], theirs: CardSpec[] = []): PlayTable =>
  playedWhole({ battlefield: [mine, theirs], hands, libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 } });

it('a creature the enchanted player controls enters or dies; nobody else\'s does', () => {
  const curse = (text: string): CardSpec => understood(written('Test Curse', 'Enchantment \u{2014} Aura Curse', '{B}', 'Enchant player\n' + text));
  for (const cursed of [0, 1] as const) {
    const t = table([], [[curse('Whenever a creature enchanted player controls enters, that player loses 1 life and you gain 1 life.'), elk()], []]);
    t.cast(0, 'Test Curse', aimAt([cursed])); t.settle(aimAt([cursed]));
    expect(t.sc.find('Test Curse').attachedTo).toEqual({ player: cursed });
    const life = [t.life(0), t.life(1)];
    t.cast(0, 'Test Elk'); t.settle();
    // On yourself you lose 1 and gain 1; on the other player nothing of yours counts.
    expect([t.life(0), t.life(1)]).toEqual(life);
    expect(t.sc.state.events.some((e) => e.e.k === 'life')).toBe(cursed === 0);
  }
  const t = table([elk('My Elk')], [[curse('Whenever a nontoken creature enchanted player controls dies, exile it and you gain 1 life.'), understood(written('Test Doom', 'Sorcery', '{B}', 'Destroy all creatures.'))], []], [elk('Their Elk')]);
  t.cast(0, 'Test Curse', aimAt([1])); t.settle(aimAt([1]));
  const before = t.life(0);
  t.cast(0, 'Test Doom'); t.settle();
  expect([t.life(0) - before, t.sc.find('Their Elk').zone, t.sc.find('My Elk').zone]).toEqual([1, 'exile', 'graveyard']);
});

it('damage to the player that creature is attacking, also when it has gone since', () => {
  const t = table([host('Whenever a creature you control attacks, sacrifice it. ~ deals 3 damage to the player or planeswalker that creature is attacking.'), elk()], [[], []]);
  const before = t.life(1);
  fight(t, [['Test Elk', 1]]);
  expect([t.sc.find('Test Elk').zone, before - t.life(1)]).toEqual(['graveyard', 3]);
});

it('a planeswalker that is attacked is dealt the damage, its controller none', () => {
  const walker = written('Test Walker', 'Legendary Planeswalker \u{2014} Test', '{3}', '[+1]: You gain 1 life.', { loyalty: '5' });
  const t = table([host("Whenever a creature you control with power 2 or less attacks, ~ deals 1 damage to the player or planeswalker that creature is attacking."), elk(), creature('Test Giant', '{G}', 5, 5)], [[], []], [walker, creature('Test Wall', '{G}', 0, 9), creature('Other Wall', '{G}', 0, 9)]);
  const walk = t.sc.find('Test Walker');
  walk.counters.loyalty = 5;
  const before = t.life(1);
  const go: Chooser = (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Test Elk'), target: { obj: walk.id } }, { id: t.sc.id('Test Giant'), target: { player: 1 } }] }
    : p.body.k === 'blockers' ? { k: 'blockers', blocks: [{ id: t.sc.id('Test Wall'), attackers: [t.sc.id('Test Elk')] }, { id: t.sc.id('Other Wall'), attackers: [t.sc.id('Test Giant')] }] } : undefined);
  advance(t, (s) => s.turn.step === 'main2', go);
  expect([t.sc.find('Test Walker').counters.loyalty, before - t.life(1)]).toEqual([4, 0]);
});

it('of more than one attacker, or none, it stays by hand', () => {
  for (const line of ["Whenever you attack, ~ deals 2 damage to the player or planeswalker it's attacking.", "Whenever ~ blocks, it deals 1 damage to the player or planeswalker it's attacking."]) {
    expect(readings(written('Test Host', 'Creature \u{2014} Ox', '{1}', line, { pt: '1/1' })).every((r) => r === 'understood'), line).toBe(false);
  }
});
