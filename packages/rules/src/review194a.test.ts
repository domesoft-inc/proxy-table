// Findings of a review of the engine's core, each reproduced with invented cards before it was fixed:
// what an ability, a cost, a replacement effect or a hidden card did, and what the rules say of it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import type { ObjId, Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const way = (re: RegExp): Chooser => (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);

describe('what dying causes (CR 603.2d, 700.4)', () => {
  const hall = thing('Hall', 'Artifact', 'If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
  const doom = spell('Doom', 'Destroy target permanent.');
  const gained = (when: string, dead: string): number => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[doom], []], battlefield: [[hall, thing('Watch', 'Enchantment', when + ', you gain 1 life.'), ox('Ox'), thing('Relic', 'Artifact', '')], []] });
    t.cast(0, 'Test Doom', aimAt([dead]));
    return t.life(0) - 40;
  };
  it('a creature put into a graveyard from the battlefield has died, however the ability says it', () => {
    expect(gained('Whenever a creature is put into your graveyard from the battlefield', 'Test Ox')).toBe(2);
    expect(gained('Whenever a creature card is put into your graveyard from anywhere', 'Test Ox')).toBe(2);
    // The spell is put there too, and neither it nor the artifact is a creature.
    expect(gained('Whenever a card is put into your graveyard from anywhere', 'Test Relic')).toBe(2);
  });
});

describe('an extra phase that waits for the second main phase (CR 500.8, 500.11)', () => {
  it('a skipped combat phase does not count the first main phase twice', () => {
    const war = spell('War', "After the second main phase this turn, there's an additional combat phase followed by an additional main phase.");
    const t = playTable({ libraries: [lands(), lands()], hands: [[war, spell('Truce', 'Target player skips their next combat phase this turn.')], []] });
    t.cast(0, 'Test War');
    t.cast(0, 'Test Truce', aimAt([0]));
    const seen = advance(t, (s) => s.turn.step === 'end').flatMap((e) => (e.e.k === 'step' ? [e.e.step] : []));
    expect(seen.filter((s) => s === 'beginCombat' || s === 'main2')).toStrictEqual(['main2', 'beginCombat', 'main2']);
  });
});

describe('echo looks back to the last upkeep there was (CR 702.30a)', () => {
  const echo = being('Echo', 'Spirit', '2/2', 'Echo {2}', '{0}');
  it('not paid at the next upkeep, it is sacrificed', () => {
    const t = playTable({ libraries: [lands(20), lands(20)], hands: [[echo], []] });
    t.cast(0, 'Test Echo');
    advance(t, (s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', say(false));
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
  });
  it('also when it was phased out as the turn began', () => {
    const t = playTable({ libraries: [lands(20), lands(20)], hands: [[echo, spell('Fade', 'Target creature phases out.')], []] });
    t.cast(0, 'Test Echo');
    t.cast(0, 'Test Fade', aimAt(['Test Echo']));
    advance(t, (s) => s.turn.active === 0 && s.turn.number > 1 && s.turn.step === 'draw', say(false));
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
  });
  it('and a skipped upkeep does not use it up', () => {
    const t = playTable({ libraries: [lands(20), lands(20)], hands: [[echo, spell('Haste', 'Target player skips their next upkeep step.')], []] });
    advance(t, mainOf(0, 1));
    const before = t.sc.state.turn.number;
    t.cast(0, 'Test Echo');
    t.cast(0, 'Test Haste', aimAt([0]));
    advance(t, mainOf(0, before), say(false));
    expect(t.sc.find('Test Echo').zone).toBe('battlefield');
    const n = t.sc.state.turn.number;
    advance(t, (s) => s.turn.active === 0 && s.turn.number > n && s.turn.step === 'draw', say(false));
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
  });
});
