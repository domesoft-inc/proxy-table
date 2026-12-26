// "Whenever one or more Dragons you control attack, draw that many cards, then you may put a
// permanent card from your hand onto the battlefield" (CR 508.1, 603.2c, 110.4): one trigger for the
// whole declaration, whoever is attacked; "that many" is how many of them were declared, fixed then.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, fight, pick, playTable, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { advance } from './testing/advance.js';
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

describe('"that many" in what an effect sets up for later (CR 603.12, 603.7)', () => {
  const lands = (): CardSpec[] => Array.from({ length: 4 }, (_x, i) => basic('Mountain', 'My Mountain ' + i));
  const raider = () => written('Test Raider', 'Creature — Ogre', '{2}{R}', 'Whenever Test Raider deals damage to a player, you may discard a card. When you do, draw that many cards.', { pt: '3/3' });
  const vow = () => written('Test Vow', 'Sorcery', '{R}', 'Until end of turn, whenever you gain life, draw that many cards.');
  const balm = () => written('Test Balm', 'Sorcery', '{R}', 'You gain 3 life.');

  it('a reflexive "when you do" keeps the damage dealt: discard one, draw three', () => {
    expect(raider().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[basic('Mountain', 'Held A'), basic('Mountain', 'Held B')], []], battlefield: [[raider()], []], libraries: [deck(), deck()] });
    fight(t, [['Test Raider', 1]], [], both(say(true), pick('Held A')));
    expect(t.sc.find('Held A').zone).toBe('graveyard');
    expect(t.hand(0)).toHaveLength(4);
  });

  it('a delayed "whenever you gain life" draws the life gained', () => {
    expect(vow().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[vow(), balm()], []], battlefield: [lands(), []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Vow');
    expect(t.hand(0)).toHaveLength(1);
    t.cast(0, 'Test Balm');
    expect(t.hand(0)).toHaveLength(3);
  });

  it('"You may roll a d6. If you do, draw that many cards": the die rolled by choice is the number; not for "if you don\'t"', () => {
    const gamble = () => written('Test Gamble', 'Sorcery', '{R}', 'You may roll a d6. If you do, draw that many cards.');
    expect(gamble().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const reads = (text: string) => written('Test Card', 'Sorcery', '{R}', text).extra.map((a) => isAutomatic(a));
    expect(reads('You may roll a d6. If you don\'t, draw that many cards.')).toStrictEqual([false]);
    expect(reads('You may gain 1 life. If you do, draw that many cards.')).toStrictEqual([false]);
    const t = playTable({ hands: [[gamble()], []], battlefield: [lands(), []], libraries: [deck(), deck()] });
    const rolled = t.cast(0, 'Test Gamble', say(true)).flatMap((ev) => (ev.e.k === 'roll' ? [ev.e] : []));
    expect(rolled).toHaveLength(1);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
    // The result itself, not any number the event has (its sides are a number too).
    expect(t.hand(0)).toHaveLength(rolled[0]!.result);
    const no = playTable({ hands: [[gamble()], []], battlefield: [lands(), []], libraries: [deck(), deck()] });
    no.cast(0, 'Test Gamble', say(false));
    expect(no.hand(0)).toHaveLength(0);
  });

  it('"You may roll a d6. When you do, draw that many cards": the reflexive trigger draws the die rolled by choice (CR 603.12)', () => {
    const wager = () => written('Test Wager', 'Sorcery', '{R}', 'You may roll a d6. When you do, draw that many cards.');
    expect(wager().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ hands: [[wager()], []], battlefield: [lands(), []], libraries: [deck(), deck()] });
    const events = t.cast(0, 'Test Wager', say(true));
    const rolled = events.flatMap((ev) => (ev.e.k === 'roll' ? [ev.e] : []));
    expect(rolled).toHaveLength(1);
    expect(events.filter((ev) => ev.e.k === 'trigger')).toHaveLength(1);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
    expect(t.hand(0)).toHaveLength(rolled[0]!.result);
    const no = playTable({ hands: [[wager()], []], battlefield: [lands(), []], libraries: [deck(), deck()] });
    expect(no.cast(0, 'Test Wager', say(false)).filter((ev) => ev.e.k === 'trigger')).toStrictEqual([]);
    expect(no.hand(0)).toHaveLength(0);
  });

  it('with no number to stand on, the line stays unread', () => {
    const reads = (text: string, type = 'Sorcery') => written('Test Card', type, '{R}', text).extra.map((a) => isAutomatic(a));
    expect(reads('Whenever Test Card enters, you may discard a card. When you do, draw that many cards.', 'Creature — Ogre')).toStrictEqual([false]);
    expect(reads('Until end of turn, whenever a creature dies, draw that many cards.')).toStrictEqual([false]);
    expect(reads('Whenever Test Card deals damage to a player, at the beginning of the next end step, draw that many cards.', 'Creature — Ogre')).toStrictEqual([false]);
  });

  it('"that many" in an ability a delayed trigger hands out is that ability\'s own: the damage its creature deals (CR 113.3)', () => {
    const QUOTED = '"Whenever this creature deals damage to a player, draw that many cards"';
    const oath = () => written('Test Oath', 'Sorcery', '{R}', 'At the beginning of your next upkeep, creatures you control gain ' + QUOTED + ' until end of turn.');
    expect(oath().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const reads = (text: string) => written('Test Card', 'Sorcery', '{R}', text).extra.map((a) => isAutomatic(a));
    expect(reads('At the beginning of the next end step, target creature gains ' + QUOTED + ' until end of turn.')).toStrictEqual([true]);
    // The delayed trigger's own "that many" still has no number, and neither has a quoted trigger whose event has none.
    expect(reads('At the beginning of your next upkeep, draw that many cards and creatures you control gain ' + QUOTED + ' until end of turn.')).toStrictEqual([false]);
    expect(reads('At the beginning of your next upkeep, creatures you control gain "Whenever this creature attacks, draw that many cards" until end of turn.')).toStrictEqual([false]);
    const t = playTable({ hands: [[oath()], []], battlefield: [[ogre(), ...lands()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Oath');
    const turn = t.sc.state.turn.number;
    advance(t, (s) => s.turn.active === 0 && s.turn.number > turn && s.turn.step === 'main1' && s.turn.priority === 0 && !s.pending && s.zones.stack.length === 0);
    const held = t.hand(0).length;
    fight(t, [['Test Ogre', 1]]);
    expect(t.hand(0)).toHaveLength(held + 3);
  });

  it('a delayed trigger whose event has no number draws the number its own body chooses or rolls first', () => {
    const pact = () => written('Test Pact', 'Sorcery', '{R}', 'At the beginning of the next end step, choose a number between 1 and 3, then draw that many cards.');
    expect(pact().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const reads = (text: string) => written('Test Card', 'Sorcery', '{R}', text).extra.map((a) => isAutomatic(a));
    expect(reads('Until end of turn, whenever a creature dies, roll a d6, then draw that many cards.')).toStrictEqual([true]);
    // The number must come first, and from the body itself (CR 603.7).
    expect(reads('Until end of turn, whenever a creature dies, draw that many cards, then roll a d6.')).toStrictEqual([false]);
    expect(reads('Choose a number between 1 and 3. At the beginning of the next end step, draw that many cards.')).toStrictEqual([false]);
    const t = playTable({ hands: [[pact()], []], battlefield: [lands(), []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Pact');
    expect(t.hand(0)).toHaveLength(0);
    advance(t, (s) => s.turn.active === 1, (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
    expect(t.asked.filter((p) => p.body.k === 'chooseNumber')).toHaveLength(1);
    expect(t.hand(0)).toHaveLength(2);
  });
});
