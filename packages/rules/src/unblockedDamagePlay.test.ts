// "For each creature you control, you may have that creature assign its combat damage as though it weren't blocked" (CR 510.1c).
import { expect, it } from 'vitest';
import { fight, playedWhole, readCard, readings } from './testing/play.js';

const horn = (text: string) => { const c = readCard('Test Horn', 'Artifact Creature — Horn', '{1}', text, '1/4'); expect(readings(c), text).toEqual(readings(c).map(() => 'understood')); return c; };
const worm = readCard('Test Worm', 'Creature — Wurm', '{G}', '', '5/5');
const page = readCard('Test Page', 'Creature — Human', '{G}', '', '3/3');
const wall = (n: number) => readCard('Test Wall ' + n, 'Creature — Wall', '{G}', '', '0/9');
const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);

it('is asked of each creature it speaks of, and of no other', () => {
  const t = playedWhole({ battlefield: [[horn('Reach\nFor each non-Human creature you control, you may have that creature assign its combat damage as though it weren\'t blocked.'), worm, page], [wall(1), wall(2)]] });
  fight(t, [['Test Worm', 1], ['Test Page', 1]], [['Test Wall 1', 'Test Worm'], ['Test Wall 2', 'Test Page']], yes);
  expect([t.life(1), t.sc.find('Test Wall 1').damage, t.sc.find('Test Wall 2').damage, t.asked.filter((p) => p.body.k === 'yesNo').length]).toEqual([35, 0, 3, 1]);
});

it('only while the one that says so attacks', () => {
  const text = "As long as ~ is attacking, for each creature you control, you may have that creature assign its combat damage as though it weren't blocked.";
  const run = (more: [string, number][]) => {
    const t = playedWhole({ battlefield: [[horn(text), worm], [wall(1)]] });
    fight(t, [['Test Worm', 1], ...more as [string, 1][]], [['Test Wall 1', 'Test Worm']], yes);
    return t.life(1);
  };
  expect([run([]), run([['Test Horn', 1]])]).toEqual([40, 34]);
});
