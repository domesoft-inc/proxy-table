// Creatures found and handed out: "reveal until X creature cards ..., then shuffle", "goaded for the rest
// of the game" (CR 701.15) and "for each of those permanents, choose a different opponent" (CR 608.2d).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name: string): CardSpec => creature('Test ' + name, '{1}', 2, 2);
const lands = (n = 12): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const host = readCard('Test Host', 'Creature — Human', '{0}', "When Test Host enters, reveal cards from the top of your library until you reveal X creature cards, where X is the number of opponents you have. Put those creature cards onto the battlefield, then shuffle. They're goaded for the rest of the game. For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen.", '4/6');
const holder = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.find(name, { zone: 'battlefield' }).id).controller;
const enters = (library: CardSpec[], choose?: Chooser, players = 3): PlayTable => {
  const t = playTable({ players, libraries: [library, ...Array.from({ length: players - 1 }, () => lands())], hands: [[host], ...Array.from({ length: players - 1 }, () => [])] });
  t.cast(0, 'Test Host', choose);
  return t;
};
const last: Chooser = (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: p.body.options.at(-1) as number } : undefined);

describe('each opponent gets a different one of the creatures found', () => {
  it('as their controller chooses, each opponent one', () => {
    const lib = [basic('Plains'), ox('A'), basic('Plains'), ox('B'), ox('C')];
    const t = enters(lib);
    expect([holder(t, 'Test A'), holder(t, 'Test B'), t.sc.find('Test C').zone]).toStrictEqual([1, 2, 'library']);
    const other = enters(lib, last);
    expect([holder(other, 'Test A'), holder(other, 'Test B')]).toStrictEqual([2, 1]);
    expect(other.asked.filter((p) => p.body.k === 'choosePlayer').map((p) => p.seat)).toStrictEqual([0]);
  });
  it('fewer creatures than opponents: somebody gets none; none at all: nothing', () => {
    const t = enters([basic('Plains'), ox('A')], last, 4);
    expect(holder(t, 'Test A')).toBe(3);
    expect(enters(lands()).sc.state.zones.battlefield).toHaveLength(1);
  });
  it('they stay goaded by who found them, turn after turn', () => {
    const t = enters([ox('A'), ox('B'), ...lands()]);
    for (const after of [t.sc.state.turn.number, t.sc.state.turn.number + 3]) {
      advance(t, (s) => s.turn.active === 1 && s.turn.number > after && s.pending?.prompts[0]?.body.k === 'attackers');
      const body = t.sc.state.pending?.prompts[0]?.body;
      const mine = body?.k === 'attackers' ? body : null;
      expect([mine?.options.map((o) => o.targets), mine?.must]).toStrictEqual([[[{ player: 2 }]], [t.sc.id('Test A')]]);
    }
  });
});

describe('the pieces, on other cards', () => {
  it('"until you reveal two land cards. Put those land cards onto the battlefield and the rest on the bottom ..."', () => {
    const t = playTable({ libraries: [[ox('A'), basic('Plains'), ox('B'), basic('Plains'), ox('C')], lands()], hands: [[readCard('Test Path', 'Sorcery', '{0}', 'Reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield and the rest on the bottom of your library in a random order.')], []] });
    t.cast(0, 'Test Path');
    expect([t.sc.all('Plains', { zone: 'battlefield' }).length, t.sc.state.zones.library[0]?.length]).toStrictEqual([2, 3]);
  });
  it('"then shuffle" of one card', () => {
    const t = playTable({ libraries: [[basic('Plains'), ox('A'), ox('B')], lands()], hands: [[readCard('Test Call', 'Sorcery', '{0}', 'Reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield, then shuffle.')], []] });
    t.cast(0, 'Test Call');
    expect([holder(t, 'Test A'), t.sc.state.zones.library[0]?.length]).toStrictEqual([0, 2]);
  });
  it('tokens "are goaded for the rest of the game", and one creature "is"', () => {
    for (const text of [
      'Target opponent creates a 2/2 black Bird creature token with flying. The token is goaded for the rest of the game.',
      'Each opponent creates a 2/2 black Bird creature token with flying. The tokens are goaded for the rest of the game.',
      "Target creature an opponent controls gets +1/+0 until end of turn. It's goaded for the rest of the game.",
    ]) {
      const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], battlefield: [[], [ox('Ox')], []], hands: [[readCard('Test Gift', 'Sorcery', '{0}', text)], [], []] });
      t.cast(0, 'Test Gift');
      const rules = t.sc.state.ruleEffects.filter((e) => e.goad);
      expect(rules.map((e) => [e.duration, e.controller]), text).toStrictEqual([['permanent', 0]]);
      expect(rules[0]?.objs.length, text).toBe(text.startsWith('Each') ? 2 : 1);
    }
  });
});
