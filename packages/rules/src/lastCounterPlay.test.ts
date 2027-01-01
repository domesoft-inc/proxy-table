// States that empty or turn the permanent, the last counter of a kind, one payment or another of whoever controls a target, lands that
// lose their land types, and face-down creatures looked at for the turn (CR 118.12, 305.7, 603.8, 706.2, 708.5). Read, and one game each.
import { describe, expect, it } from 'vitest';
import { manaSources } from './mana.js';
import { seenFaceDown } from './castWays.js';
import { advance } from './testing/advance.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const box = (text: string, type = 'Artifact') => readCard('Test Box', type, '{1}', text, type.includes('Creature') ? '2/2' : undefined);
const TIDE = 'This creature enters with three tide counters on it.\n{0}: Put a tide counter on this creature.\nWhenever there are four or more tide counters on this creature, remove all tide counters from it.';
const ORE = 'Enchant land\nThis Aura enters with two ore counters on it.\n{0}: Remove an ore counter from this Aura.\nWhen the last ore counter is removed from this Aura, destroy enchanted land and this Aura deals 2 damage to that land\'s controller.';
const BLIGHT = 'Enchant land\nEnchanted land loses all land types and abilities and has "{T}: Add {C}" and "{T}, Pay 1 life: Add one mana of any color."';
const HEX = 'At the beginning of your upkeep, for each player, this artifact deals 1 damage to that player unless they pay {B} or {3}.';

describe('read', () => {
  it.each([
    ['Creature — Test', TIDE], ['Enchantment — Aura', ORE], ['Enchantment — Aura', BLIGHT], ['Artifact', HEX],
    ['Creature — Test', 'Whenever you roll a 1 or 2, put that many +1/+1 counters on this creature.'],
    ['Creature — Test', "{1}{B}: Counter target black spell unless that spell's controller pays {B} or {3}."],
    ['Creature — Test', '{T}: Counter target spell unless its controller pays {1} and 1 life.'],
    ['Sorcery', 'Destroy target land unless its controller pays {1} or 1 life.'],
    ['Enchantment — Aura', "Enchant land\nAt the beginning of the upkeep of enchanted land's controller, destroy that land unless that player pays {1} or 1 life."],
    ['Enchantment', 'As this enchantment enters, choose a nonbasic land card name.\nLands your opponents control with the chosen name lose all land types and abilities, and they gain "{T}: Add one mana of any color."'],
    ['Artifact', "{2}: Until end of turn, you may look at face-down creatures you don't control any time."],
  ])('%s: %s', (type, text) => expect(readings(written('Test Box', type, '{1}', text, type.includes('Creature') ? { pt: '2/2' } : {})).every((c) => c === 'understood')).toBe(true));
  // Having few counters is not ended by taking them off: such a state would trigger for ever.
  it.each(['When this creature has two or fewer tide counters on it, remove all tide counters from it.'])('stays with the players: %s', (text) =>
    expect(readings(written('Test Box', 'Creature — Test', '{1}', text, { pt: '2/2' })).every((c) => c === 'understood')).toBe(false));
});

/** Says yes or no to each payment in turn. */
const answers = (...yes: boolean[]): Chooser => (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: yes.shift() ?? false } : undefined);

describe('played', () => {
  it('the fourth counter takes all of them off, once', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[box(TIDE, 'Creature — Test')], []], libraries: [[ant], [ant]] });
    t.cast(0, 'Test Box');
    const tide = (): number => t.sc.state.objects[t.sc.id('Test Box')]?.counters.tide ?? 0;
    expect(tide()).toBe(3);
    t.activate(0, 'Test Box', 1);
    expect(tide()).toBe(0);
    t.activate(0, 'Test Box', 1);
    expect(tide()).toBe(1);
  });
  it('the last ore counter destroys the land, the one before it does not', () => {
    const t = playedWhole({ battlefield: [[], [basic('Forest')]], hands: [[box(ORE, 'Enchantment — Aura')], []], libraries: [[ant], [ant]] });
    t.cast(0, 'Test Box', aimAt(['Forest']));
    const life = t.life(1);
    const index = [0, 1, 2, 3].find((i) => { try { t.activate(0, 'Test Box', i); return true; } catch { return false; } }) as number;
    expect([t.names(t.sc.state.zones.battlefield).sort(), t.life(1)]).toStrictEqual([['Forest', 'Test Box'], life]);
    t.activate(0, 'Test Box', index);
    expect([t.names(t.sc.state.zones.battlefield), t.life(1)]).toStrictEqual([[], life - 2]);
  });
  it('its controller may pay the one or the other, and it is destroyed for neither', () => {
    for (const [given, kept, lost] of [[[true], true, 0], [[false, true], true, 1], [[false, false], false, 0]] as const) {
      const t = playedWhole({ battlefield: [[], [basic('Forest'), basic('Island')]], hands: [[readCard('Test Spell', 'Sorcery', '{B}', 'Destroy target land unless its controller pays {1} or 1 life.')], []], libraries: [[ant], [ant]] });
      const life = t.life(1);
      t.cast(0, 'Test Spell', both(aimAt(['Island']), answers(...given)));
      expect([t.names(t.sc.state.zones.battlefield).includes('Island'), life - t.life(1)]).toStrictEqual([kept, lost]);
    }
  });
  it('each player decides for themselves', () => {
    const t = playedWhole({ battlefield: [[box(HEX)], [basic('Swamp')]], hands: [[], []], libraries: [[ant, ant, ant], [ant, ant, ant]] });
    const life = [t.life(0), t.life(1)];
    advance(t, (s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw');
    expect([t.life(0), t.life(1)]).toStrictEqual([(life[0] as number) - 1, (life[1] as number) - 1]);
  });
  it('the land is no Forest any more and has the two abilities it was given', () => {
    const t = playedWhole({ battlefield: [[basic('Forest')], []], hands: [[box(BLIGHT, 'Enchantment — Aura')], []], libraries: [[ant], [ant]] });
    t.cast(0, 'Test Box', aimAt(['Forest']));
    const made = manaSources(t.sc.state, t.sc.lib, 0).filter((m) => m.source === t.sc.id('Forest')).flatMap((m) => m.produces);
    expect(made.length).toBeGreaterThan(1);
    expect(made.some((m) => JSON.stringify(m).includes('C'))).toBe(true);
  });
  it('face-down creatures of others are seen for the turn, by whoever paid for it', () => {
    const morph = readCard('Test Lurker', 'Creature — Test', '{2}', 'Morph {1}', '2/2');
    const t = playedWhole({ battlefield: [[box('{0}: Until end of turn, you may look at face-down creatures you don\'t control any time.')], [morph]], hands: [[], []], libraries: [[ant, ant], [ant, ant]] });
    t.sc.find('Test Lurker').status.faceDown = true;
    const sees = (seat: number): number => seenFaceDown(t.sc.state, t.sc.lib, seat).length;
    expect(sees(0)).toBe(0);
    t.activate(0, 'Test Box', 0);
    expect([sees(0), sees(1)]).toStrictEqual([1, 0]);
    const now = t.sc.state.turn.number;
    advance(t, (s) => s.turn.number > now);
    expect(sees(0)).toBe(0);
  });
});
