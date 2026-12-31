// What a review of the card reader, the effects and the computer player found: each case is an invented
// card whose words were read or carried out wrongly, played to the end.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playTable, read, readCard, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
