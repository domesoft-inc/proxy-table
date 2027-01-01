// What the last audit by play found wrong in wordings that read as understood: one game for each, with invented cards.
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const wood = (n: number) => Array.from({ length: n }, () => basic('Forest'));
const bear = (name: string, p = 2, t = 2) => creature(name, '{1}{G}', p, t);

describe('who does it, and with what', () => {
  it('each opponent chooses a different card: not one chosen before them (CR 101.4)', () => {
    const t = playedWhole({ players: 3, hands: [[readCard('Test Counsel', 'Sorcery', '{U}', 'Reveal the top four cards of your library. Starting with the next opponent in turn order, each opponent chooses a different nonland card from among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order.')], [], []], battlefield: [[], [], []], libraries: [[bear('Test Ox'), bear('Test Elk'), bear('Test Hen'), ...wood(5)], wood(5), wood(5)] });
    const asked: [number, number][] = [];
    t.cast(0, 'Test Counsel', (p) => { if (p.body.k === 'chooseObjects' && p.body.max === 1) asked.push([p.seat, p.body.from.length]); return undefined; });
    expect([asked, t.names(t.sc.state.zones.hand[0] ?? [])]).toStrictEqual([[[1, 3], [2, 2]], ['Test Ox', 'Test Elk']]);
  });
});
