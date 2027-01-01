import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const seer = written('Seer', 'Artifact', '{1}', "{T}: Each player reveals the top card of their library. You may put the revealed cards into their owners' graveyards. If you don't, each player draws a card.");
const a = written('Ay', 'Sorcery', '{9}', '');
const b = written('Bee', 'Sorcery', '{9}', '');
const run = (yes: boolean) => {
  const t = playTable({ hands: [[], []], battlefield: [[seer], []], libraries: [[a], [b]] });
  t.activate(0, 'Seer', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
  return [t.sc.find('Ay').zone, t.sc.find('Bee').zone];
};

describe('each player reveals their top card', () => {
  it('both go to graveyards when taken', () => expect(run(true)).toEqual(['graveyard', 'graveyard']));
  it('each draws it otherwise', () => expect(run(false)).toEqual(['hand', 'hand']));
});
