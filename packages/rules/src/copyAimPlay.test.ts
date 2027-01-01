// Copies of a spell that target something else than it does: "for each other creature you control that the spell could
// target. Each copy targets a different one of those creatures" (CR 707.10d), "the copy targets ~" (CR 707.10e).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const COPIES_FOR_EACH = 'Whenever you cast an instant or sorcery spell that targets only this creature, copy that spell for each other creature you control that the spell could target. Each copy targets a different one of those creatures.';
const THEIRS = 'Whenever a player casts an instant or sorcery spell that targets only this creature, that player copies that spell for each other creature they control that the spell could target. Each copy targets a different one of those creatures.';
const GOLEM = 'Whenever a player casts an instant or sorcery spell that targets only a single Golem, that player copies that spell for each other Golem that spell could target. Each copy targets a different one of those Golems.';
const IVY = 'Whenever a player casts a spell that targets only a single creature other than this creature, you may copy that spell. The copy targets this creature.';
const TOKEN = 'Whenever you cast a spell that targets only a single creature you control, create a 1/1 red Soldier creature token with haste, then copy that spell. The copy targets that token.';

const beast = (name: string, text = '', type = 'Creature — Beast') => readCard(name, type, '{1}', text, '2/2');
const grow = readCard('Test Growth', 'Instant', '{G}', 'Put a +1/+1 counter on target creature.');
const counters = (t: PlayTable, ...names: string[]): number[] => names.map((n) => countersOf(t, n));

describe('near misses stay by hand', () => {
  it.each([
    'Whenever you cast an instant or sorcery spell that targets only this creature, copy that spell for each other creature you control that the spell could target.',
    'Whenever you cast an instant or sorcery spell that targets only this creature, copy that spell for each other creature that the spell could target. Each copy targets the same one of those creatures.',
    'Whenever a player casts a spell that targets only a single creature other than this creature, you may copy that spell. The copy targets that player.',
  ])('%s', (text) => expect(readings(written('Test Card', 'Creature — Ox', '{1}', text, { pt: '2/2' }))).not.toEqual(['understood']));
});

describe('at the table', () => {
  const table = (mine: ReturnType<typeof beast>[], theirs: ReturnType<typeof beast>[], spell = grow, seat: 0 | 1 = 0) =>
    playedWhole({ hands: seat === 0 ? [[spell], []] : [[], [spell]], battlefield: [mine, theirs], turn: { active: seat } });
  const cast = (t: PlayTable, at: string, choose: Chooser = say(true), seat: 0 | 1 = 0): void => { t.cast(seat, t.names(t.hand(seat))[0] as string, both(aimAt([at]), choose)); };

  it('one copy for each other creature you control, and none for those of others', () => {
    const t = table([beast('Test Host', COPIES_FOR_EACH), beast('Test Ox'), beast('Test Elk')], [beast('Test Foe')]);
    cast(t, 'Test Host');
    expect(counters(t, 'Test Host', 'Test Ox', 'Test Elk', 'Test Foe')).toEqual([1, 1, 1, 0]);
  });
  it('none for a creature the spell could not target, or when it targets another', () => {
    const shy = beast('Test Shade', 'Shroud');
    const t = table([beast('Test Host', COPIES_FOR_EACH), shy, beast('Test Elk')], []);
    cast(t, 'Test Host');
    expect(counters(t, 'Test Host', 'Test Shade', 'Test Elk')).toEqual([1, 0, 1]);
    const only = table([beast('Test Host', COPIES_FOR_EACH), beast('Test Elk')], [], readCard('Test Lesson', 'Sorcery', '{G}', 'Put a +1/+1 counter on target Elf.'));
    expect(() => cast(only, 'Test Host')).toThrow();
    const u = table([beast('Test Host', COPIES_FOR_EACH), beast('Test Elk')], []);
    cast(u, 'Test Elk');
    expect(counters(u, 'Test Host', 'Test Elk')).toEqual([0, 1]);
  });
  it('the player who cast it copies it for their own creatures', () => {
    const t = table([beast('Test Host', THEIRS), beast('Test Ox')], [beast('Test Foe'), beast('Test Elk')], grow, 1);
    cast(t, 'Test Host', say(true), 1);
    expect(counters(t, 'Test Host', 'Test Ox', 'Test Foe', 'Test Elk')).toEqual([1, 0, 1, 1]);
  });
  it('hexproof is judged for the one who controls the copies', () => {
    const t = table([beast('Test Host', THEIRS)], [beast('Test Foe', 'Hexproof'), beast('Test Elk')], grow, 1);
    cast(t, 'Test Host', say(true), 1);
    expect(counters(t, 'Test Foe', 'Test Elk')).toEqual([1, 1]);
  });
  it('each other Golem, whoever controls it', () => {
    const golem = (n: string, text = '') => beast(n, text, 'Artifact Creature — Golem');
    const t = table([golem('Test Host', GOLEM), golem('Test Clay'), beast('Test Ox')], [golem('Test Stone')]);
    cast(t, 'Test Clay');
    expect(counters(t, 'Test Host', 'Test Clay', 'Test Stone', 'Test Ox')).toEqual([1, 1, 1, 0]);
  });
  it('the copy targets this creature, if you want it and if it can', () => {
    const run = (yes: boolean, text = IVY, spell = grow): number[] => {
      const t = table([beast('Test Host', text)], [beast('Test Foe')], spell);
      cast(t, 'Test Foe', say(yes));
      return counters(t, 'Test Host', 'Test Foe');
    };
    expect([run(true), run(false)]).toEqual([[1, 1], [0, 1]]);
    expect(run(true, IVY, readCard('Test Curse', 'Sorcery', '{B}', 'Put a +1/+1 counter on target creature an opponent controls.'))).toEqual([0, 1]);
  });
  it('an Aura spell is copied too: the token is attached to this creature', () => {
    const aura = readCard('Test Garland', 'Enchantment — Aura', '{G}', 'Enchant creature\nEnchanted creature gets +2/+2.');
    const t = table([beast('Test Host', IVY)], [beast('Test Foe')], aura);
    cast(t, 'Test Foe');
    expect(['Test Host', 'Test Foe'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toEqual([4, 4]);
  });
  it('the copy targets the token just made', () => {
    const t = table([beast('Test Host', TOKEN), beast('Test Ox')], []);
    cast(t, 'Test Ox');
    expect(counters(t, 'Test Host', 'Test Ox', 'Soldier')).toEqual([0, 1, 1]);
  });
});
