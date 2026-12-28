// "Wins the game" and "loses the game" by an effect (CR 104.2b, 104.3e), played from invented card
// text. The engine never applies either by itself: the controller is asked once, with the card's
// words; no (the default) leaves the game exactly as it is; a yes can be taken back with the
// 'undoVerdict' fix by anyone, also after the game is over. "Can't lose" and "can't win" (CR 101.2,
// 104.3f) stop both the effect and the state-based losses, and never a concession (CR 104.3a).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { aimAt, both, fight, playTable, say, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.length, name).toBeGreaterThan(0);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const deck = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const notes = (events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.e.k === 'note' ? [e.e.text] : []));
const statuses = (t: PlayTable): string[] => t.sc.state.players.map((p) => p.status);
const verdictPrompt = (t: PlayTable) => t.sc.state.pending?.prompts.find((p) => p.body.k === 'yesNo');

const bell = read('Test Doom Bell', 'Artifact', '{3}', '{T}: Target player loses the game.');
const three = () => playTable({ players: 3, battlefield: [[bell], [], []] });

describe('"target player loses the game" always asks first (CR 104.3e)', () => {
  it('one question to the controller, with the card\'s words; the default is no, and no leaves everyone in the game', () => {
    const t = three();
    const events = t.activate(0, 'Test Doom Bell', 0, aimAt([1]));
    const asked = t.asked.filter((p) => p.body.k === 'yesNo');
    expect(asked).toHaveLength(1);
    expect(asked[0]?.seat).toBe(0);
    expect(asked[0]?.default).toStrictEqual({ k: 'yesNo', yes: false });
    expect(asked[0]?.body.k === 'yesNo' ? asked[0].body.text : '').toContain('Target player loses the game.');
    expect(asked[0]?.body.k === 'yesNo' ? asked[0].body.text : '').toContain('Seat 2 loses the game');
    expect(statuses(t)).toStrictEqual(['playing', 'playing', 'playing']);
    expect(t.sc.state.stage).toBe('playing');
    expect(notes(events).join(' ')).toContain('Nobody loses the game');
    expect(t.sc.state.verdict).toBeUndefined();
  });

  it('yes: that player is out to an effect and the others play on', () => {
    const t = three();
    t.activate(0, 'Test Doom Bell', 0, both(aimAt([1]), say(true)));
    expect(statuses(t)).toStrictEqual(['playing', 'lost', 'playing']);
    expect(t.sc.state.players[1]?.lossReason).toBe('effect');
    expect(t.sc.state.stage).toBe('playing');
  });

  it('a yes can be taken back by anyone with a fix: the player is back and the question is open again', () => {
    const t = three();
    t.activate(0, 'Test Doom Bell', 0, both(aimAt([1]), say(true)));
    t.d.act(2, { t: 'fix', op: { op: 'undoVerdict' } });
    expect(statuses(t)).toStrictEqual(['playing', 'playing', 'playing']);
    expect(verdictPrompt(t)?.seat).toBe(0);
    t.settle();   // the default: no
    expect(statuses(t)).toStrictEqual(['playing', 'playing', 'playing']);
    expect(t.sc.state.zones.stack).toHaveLength(0);
    expect(t.sc.find('Test Doom Bell').status.tapped).toBe(true);
    expect(t.d.refuse(2, { t: 'fix', op: { op: 'undoVerdict' } })).toContain('no win or loss');
  });

  it('with two players a yes ends the game, and the fix still takes it back', () => {
    const t = playTable({ battlefield: [[bell], []] });
    const events = t.activate(0, 'Test Doom Bell', 0, both(aimAt([1]), say(true)));
    expect(t.sc.state.stage).toBe('over');
    expect(t.sc.state.result).toStrictEqual({ winners: [0], draw: false });
    expect(events.some((e) => e.e.k === 'gameOver')).toBe(true);
    expect(t.d.refuse(1, { t: 'pass' })).toContain('over');
    t.d.act(1, { t: 'fix', op: { op: 'undoVerdict' } });
    expect(t.sc.state.stage).toBe('playing');
    expect(t.sc.state.result).toBeNull();
    expect(statuses(t)).toStrictEqual(['playing', 'playing']);
    t.settle();
    expect(t.sc.state.stage).toBe('playing');
    expect(t.sc.state.turn.priority).toBe(0);
  });

  it('once the game has gone on, the yes stands: the fix says so, and other fixes still work', () => {
    const t = three();
    t.activate(0, 'Test Doom Bell', 0, both(aimAt([1]), say(true)));
    t.d.act(2, { t: 'fix', op: { op: 'life', seat: 2, set: 30 } });   // a fix in between keeps it
    t.d.pass(0);
    expect(t.d.refuse(2, { t: 'fix', op: { op: 'undoVerdict' } })).toContain('no win or loss');
    expect(t.sc.state.verdict).toBeUndefined();
  });

  it('"you lose the game" said yes to by its own controller: they are out, the others play on with a sound table', () => {
    const pact = read('Test Last Pact', 'Sorcery', '{B}', 'Each opponent loses 2 life. You lose the game.');
    const t = playTable({ players: 3, hands: [[pact], [], []], libraries: [deck('A'), deck('B'), deck('C')] });
    t.cast(0, 'Test Last Pact', say(true));
    expect(statuses(t)).toStrictEqual(['lost', 'playing', 'playing']);
    expect([t.life(1), t.life(2)]).toStrictEqual([38, 38]);
    expect(t.sc.state.stage).toBe('playing');
    expect(t.sc.state.pending).toBeNull();
    t.d.run((s) => s.turn.active === 2 && s.turn.step === 'main1', 60);
    expect(t.sc.state.stage).toBe('playing');
  });

  it('inside "you may ... if you do": asked only when the first part was done', () => {
    const altar = read('Test Altar', 'Artifact', '{2}', '{T}: You may sacrifice Test Altar. If you do, target player loses the game.');
    const no = playTable({ players: 3, battlefield: [[altar], [], []] });
    no.activate(0, 'Test Altar', 0, aimAt([1]));
    expect(statuses(no)).toStrictEqual(['playing', 'playing', 'playing']);
    expect(no.asked.filter((p) => p.body.k === 'yesNo' && p.body.text.includes('loses the game now'))).toHaveLength(0);
    const yes = playTable({ players: 3, battlefield: [[altar], [], []] });
    yes.activate(0, 'Test Altar', 0, both(aimAt([1]), say(true)));
    expect(statuses(yes)).toStrictEqual(['playing', 'lost', 'playing']);
    expect(yes.sc.find('Test Altar').zone).toBe('graveyard');
  });

  it('what is kept for the fix never reaches a view', () => {
    const t = three();
    t.activate(0, 'Test Doom Bell', 0, both(aimAt([1]), say(true)));
    expect(t.sc.state.verdict?.checkpoint).toBeDefined();
    for (const seat of [0, 1, 2, null]) {
      const view = JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat));
      expect(view.includes('checkpoint') || view.includes('verdict')).toBe(false);
    }
  });

  it('"whenever ~ deals combat damage to a player, that player loses the game": asked when it hits, and only then', () => {
    const reaper = read('Test Reaper', 'Creature — Horror', '{4}{B}', 'Whenever Test Reaper deals combat damage to a player, that player loses the game.', '2/2');
    const hit = playTable({ players: 3, battlefield: [[reaper], [], []] });
    fight(hit, [['Test Reaper', 2]], [], say(true));
    expect(statuses(hit)).toStrictEqual(['playing', 'playing', 'lost']);
    const declined = playTable({ players: 3, battlefield: [[reaper], [], []] });
    fight(declined, [['Test Reaper', 2]]);
    expect(statuses(declined)).toStrictEqual(['playing', 'playing', 'playing']);
    expect(declined.life(2)).toBe(38);
    const blocked = playTable({ players: 3, battlefield: [[reaper], [], [written('Their Wall', 'Creature — Wall', '{1}', '', { pt: '0/5' })]] });
    fight(blocked, [['Test Reaper', 2]], [['Their Wall', 'Test Reaper']], say(true));
    expect(blocked.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);
    expect(statuses(blocked)).toStrictEqual(['playing', 'playing', 'playing']);
  });
});

describe('"you win the game" always asks first (CR 104.2b)', () => {
  const crown = read('Test Crown', 'Enchantment', '{4}{W}', 'At the beginning of your end step, if you control Test Crown, you win the game.');
  const toEndStep = (t: PlayTable) => t.d.run((s) => s.pending?.prompts.some((p) => p.body.k === 'yesNo') === true || s.turn.active !== 0);

  it('declined, the game goes on to the next turn; accepted, the game is over and that player has won', () => {
    const t = playTable({ players: 3, libraries: [deck('A'), deck('B'), deck('C')], battlefield: [[crown], [], []] });
    toEndStep(t);
    const prompt = verdictPrompt(t);
    expect(prompt?.seat).toBe(0);
    expect(prompt?.body.k === 'yesNo' ? prompt.body.text : '').toContain('you win the game');
    t.d.answerDefault(0);
    t.d.run((s) => s.turn.active === 1);
    expect(t.sc.state.stage).toBe('playing');
    const won = playTable({ players: 3, libraries: [deck('A'), deck('B'), deck('C')], battlefield: [[crown], [], []] });
    toEndStep(won);
    won.d.act(0, { t: 'answer', prompt: verdictPrompt(won)!.id, answer: { k: 'yesNo', yes: true } });
    expect(won.sc.state.stage).toBe('over');
    expect(won.sc.state.result).toStrictEqual({ winners: [0], draw: false });
    won.d.act(1, { t: 'fix', op: { op: 'undoVerdict' } });
    expect(won.sc.state.stage).toBe('playing');
    expect(verdictPrompt(won)?.seat).toBe(0);
  });

  it('without the permanent the "if" fails and nothing is asked', () => {
    const t = playTable({ players: 3, libraries: [deck('A'), deck('B'), deck('C')], hands: [[crown], [], []] });
    toEndStep(t);
    expect(t.sc.state.turn.active).toBe(1);
    expect(t.sc.state.stage).toBe('playing');
  });
});

describe('"you can\'t lose the game, and your opponents can\'t win the game" (CR 101.2, 104.3f)', () => {
  const angel = read('Test Guardian', 'Creature — Angel', '{5}{W}{W}', "You can't lose the game, and your opponents can't win the game.", '4/4');
  const ring = read('Test Signet Ring', 'Artifact', '{4}', "You can't lose the game while you control Test Signet Ring.");
  const triumph = read('Test Triumph', 'Sorcery', '{W}', 'You win the game.');

  it('no effect makes them lose or their opponents win: nothing is asked, and the game says why', () => {
    const t = playTable({ hands: [[triumph], []], battlefield: [[bell], [angel]] });
    const events = [...t.activate(0, 'Test Doom Bell', 0, both(aimAt([1]), say(true))), ...t.cast(0, 'Test Triumph', say(true))];
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);
    expect(statuses(t)).toStrictEqual(['playing', 'playing']);
    expect(t.sc.state.stage).toBe('playing');
    expect(notes(events).join(' ')).toContain("can't lose the game");
    expect(notes(events).join(' ')).toContain("can't win the game");
  });

  it('no state-based loss at 0 life (CR 704.5a) while the rule holds; once it is gone they lose; conceding always works', () => {
    const t = playTable({ players: 3, battlefield: [[], [ring], []] });
    t.d.act(0, { t: 'fix', op: { op: 'life', seat: 1, set: 0 } });
    t.d.pass(0);
    expect(statuses(t)).toStrictEqual(['playing', 'playing', 'playing']);
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Signet Ring'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    expect(statuses(t)).toStrictEqual(['playing', 'lost', 'playing']);
    const c = playTable({ players: 3, battlefield: [[], [ring], []] });
    c.d.act(1, { t: 'concede' });
    expect(statuses(c)[1]).not.toBe('playing');
  });

  it('tells every viewer which card is keeping a player at 0 life or less in the game, and says nothing above 0', () => {
    const t = playTable({ players: 3, battlefield: [[], [ring], []] });
    const kept = (): (string | undefined)[][] => [0, 1, null].map((viewer) => viewFor(t.sc.state, t.sc.lib, viewer).players.map((p) => p.keptAliveBy));
    expect(kept().flat().filter(Boolean)).toStrictEqual([]);
    t.d.act(0, { t: 'fix', op: { op: 'life', seat: 1, set: -3 } });
    const shown = [undefined, 'Test Signet Ring', undefined];
    expect(kept()).toStrictEqual([shown, shown, shown]);
  });

  it('a player kept in the game below 0 life plays on: lands, mana abilities and spells, but no life to pay (CR 119.4)', () => {
    const bolt = read('Test Spark', 'Instant', '{G}', 'Test Spark deals 1 damage to any target.');
    const toll = read('Test Toll', 'Artifact', '{0}', 'Pay 1 life: Draw a card.');
    const t = playTable({ life: [-3, 40], hands: [[bolt, basic('Forest', 'Test Grove')], []], battlefield: [[ring, toll, basic('Forest', 'Test Wood')], []], pools: ['', ''], libraries: [deck('A'), deck('B')] });
    const can = (): string[] => viewFor(t.sc.state, t.sc.lib, 0).myActions.map((h) => h.action.t + ' ' + ('obj' in h.action ? t.names([h.action.obj]).join() : ''));
    expect(can()).toEqual(expect.arrayContaining(['playLand Test Grove', 'manaAbility Test Wood', 'cast Test Spark']));
    expect(can()).not.toContain('activate Test Toll');
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Grove'), face: 'front' });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Grove'), ability: 0, choice: null });
    t.cast(0, 'Test Spark', aimAt([1]));
    expect(t.life(1)).toBe(39);
    expect(statuses(t)).toStrictEqual(['playing', 'playing']);
  });

  it('"you don\'t lose the game for having 0 or less life" stops only that loss, and damage may come as poison then', () => {
    const veil = read('Test Unveil', 'Enchantment', '{2}{W}', "You don't lose the game for having 0 or less life.\nAs long as you have 0 or less life, all damage is dealt to you as though its source had infect.");
    const bolt = read('Test Spark', 'Instant', '{R}', 'Test Spark deals 5 damage to any target.');
    const t = playTable({ life: [40, 4], hands: [[bolt, { ...bolt, card: { ...bolt.card, name: 'Test Spark Two' } }, { ...bolt, card: { ...bolt.card, name: 'Test Spark Three' } }], []], battlefield: [[], [veil]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Spark', aimAt([1]));
    expect([t.life(1), t.sc.state.players[1]?.poison, statuses(t)[1]]).toStrictEqual([-1, 0, 'playing']);
    expect(viewFor(t.sc.state, t.sc.lib, 0).players[1]?.keptAliveBy).toBe('Test Unveil');
    t.cast(0, 'Test Spark Two', aimAt([1]));
    expect([t.life(1), t.sc.state.players[1]?.poison, statuses(t)[1]]).toStrictEqual([-1, 5, 'playing']);
    t.cast(0, 'Test Spark Three', aimAt([1]));
    expect([statuses(t)[1], t.sc.state.players[1]?.lossReason]).toStrictEqual(['lost', 'poison']);
  });

  it('without the rule the same life total is a loss', () => {
    const t = playTable({ players: 3 });
    t.d.act(0, { t: 'fix', op: { op: 'life', seat: 1, set: 0 } });
    expect(statuses(t)).toStrictEqual(['playing', 'lost', 'playing']);
  });
});
