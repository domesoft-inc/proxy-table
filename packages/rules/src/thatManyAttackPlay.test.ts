// "Whenever one or more Dragons you control attack, draw that many cards, then you may put a
// permanent card from your hand onto the battlefield" (CR 508.1, 603.2c, 110.4): one trigger for the
// whole declaration, whoever is attacked; "that many" is how many of them were declared, fixed then.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, fight, pick, playTable, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const elder = () => written('Test Elder', 'Legendary Creature — Dragon Avatar', '{4}{W}{U}{B}{R}{G}',
  'Flying\nWhenever one or more Dragons you control attack, draw that many cards, then you may put a permanent card from your hand onto the battlefield.', { pt: '10/10' });
const whelp = (name: string) => written(name, 'Creature — Dragon', '{1}{R}', 'Flying', { pt: '2/2' });
const ogre = () => written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });
const relic = () => written('Test Relic', 'Artifact', '{9}', '');
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Mountain', 'Spare Mountain ' + i));
const table = (hand: CardSpec[] = [relic(), snuff()], theirs: CardSpec[] = []): PlayTable => playTable({
  players: 3, hands: [hand, theirs, []],
  battlefield: [[elder(), whelp('Test Whelp A'), whelp('Test Whelp B'), ogre()], [basic('Swamp', 'Their Swamp')], []], libraries: [deck(), deck(), deck()],
});
/** What a chooseObjects prompt offered, by name. */
const offeredTo = (seen: string[]): Chooser => (prompt, t) => { if (prompt.body.k === 'chooseObjects') seen.push(...t.names(prompt.body.from)); return undefined; };

describe('"whenever one or more Dragons you control attack, draw that many cards, then you may put a permanent card from your hand onto the battlefield"', () => {
  it('reads whole', () => {
    const a = elder().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('Whenever one or more Dragons you control attack, draw that many cards. You may choose a permanent card from your hand, then return it to the battlefield.');
  });

  it('three Dragons attacking two players are one trigger that draws three; the Ogre is not counted; one permanent card may be put onto the battlefield', () => {
    const t = table();
    const seen: string[] = [];
    fight(t, [['Test Elder', 1], ['Test Whelp A', 2], ['Test Whelp B', 1], ['Test Ogre', 2]], [], both(offeredTo(seen), say(true), pick('Test Relic')));
    // Two cards in hand, three drawn, one put onto the battlefield.
    expect(t.hand(0)).toHaveLength(4);
    expect(t.sc.find('Test Relic').zone).toBe('battlefield');
    // Lands drawn are permanent cards too; the instant is not offered.
    expect(seen).toContain('Test Relic');
    expect(seen).not.toContain('Test Snuff');
    expect(seen.filter((n) => n.startsWith('Spare Mountain'))).toHaveLength(3);
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(1);
  });

  it('putting a card onto the battlefield may be declined; only the Ogre attacking is no trigger', () => {
    const t = table();
    fight(t, [['Test Whelp A', 1]], [], say(false));
    expect(t.hand(0)).toHaveLength(3);
    expect(t.sc.find('Test Relic').zone).toBe('hand');
    const none = table();
    fight(none, [['Test Ogre', 1]]);
    expect(none.hand(0)).toHaveLength(2);
  });

  it('a Dragon destroyed in response is still counted', () => {
    const t = table([], [snuff()]);
    let cast = false;
    fight(t, [['Test Whelp A', 1], ['Test Whelp B', 1]], [], say(false));
    expect(t.hand(0)).toHaveLength(2);
    const t2 = table([], [snuff()]);
    // Seat 1 answers the trigger on the stack by destroying one of the attackers.
    for (let i = 0; i < 200 && t2.sc.state.turn.step !== 'main2'; i++) {
      const s = t2.sc.state;
      if (!cast && s.zones.stack.length === 1 && !s.pending && s.turn.priority === 1) {
        cast = true;
        t2.cast(1, 'Test Snuff', both(aimAt(['Test Whelp A']), say(false)));
        continue;
      }
      const prompt = s.pending?.prompts[0];
      if (prompt?.body.k === 'attackers') t2.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: ['Test Whelp A', 'Test Whelp B'].map((n) => ({ id: t2.sc.id(n), target: { player: 1 } })) } });
      else if (prompt) t2.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : prompt.default });
      else if (s.turn.priority !== null) t2.d.pass(s.turn.priority);
      else break;
    }
    expect(cast).toBe(true);
    expect(t2.sc.find('Test Whelp A').zone).toBe('graveyard');
    expect(t2.hand(0)).toHaveLength(2);
  });
});
