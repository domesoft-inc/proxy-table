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
