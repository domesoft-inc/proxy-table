// "Exile target creature. Its controller may search their library for a basic land card, put that
// card onto the battlefield tapped, then shuffle" (CR 608.2d, 608.2h, 701.23, 608.2b): the player
// who controlled the creature as it left decides; the library is shuffled only if they search;
// nothing at all happens when the target is gone.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, pick, playTable, say, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const path = () => written('Test Path', 'Instant', '{W}', 'Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.');
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const deck = (who: string): CardSpec[] => [written(who + ' Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' }), basic('Forest', who + ' Forest'), written(who + ' Tower', 'Land', '', '{T}: Add {C}.'), basic('Island', who + ' Island')];
const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));
const yesNo = (t: PlayTable) => t.asked.filter((p) => p.body.k === 'yesNo');

describe('"its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle"', () => {
  it('reads whole', () => {
    const a = path().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('Exile target creature. Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle their library.');
  });

  it('a sentence that goes on with an order to "you" is not read as that player\'s: the line goes to the players by hand', () => {
    const trade = (rest: string) => written('Test Trade', 'Instant', '{W}', 'Exile target creature. Its controller may draw a card' + rest);
    // (It used to be read with the creature's controller gaining the life.)
    for (const rest of [', then you gain 3 life.', ' and you gain 3 life.']) expect(trade(rest).extra.map((a) => a.conf), rest).toStrictEqual(['none']);
    // Their own orders, and a sentence of your own after theirs, still read.
    expect(trade(', then gain 3 life.').extra[0]).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'exile' }, { op: 'may', who: 'controllerOfIt', body: { steps: [{ op: 'draw', who: 'controllerOfIt' }, { op: 'gainLife', who: 'controllerOfIt' }] } }] } });
    expect(trade('. You gain 3 life.').extra[0]).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'exile' }, { op: 'may', who: 'controllerOfIt', body: { steps: [{ op: 'draw', who: 'controllerOfIt' }] } }, { op: 'gainLife', who: 'you', n: 3 }] } });
  });

  it("the creature's controller is asked, finds a basic land, and it enters tapped under their control; their library is shuffled", () => {
    const t = playTable({ hands: [[path()], []], battlefield: [[], [bear()]], libraries: [deck('My'), deck('Their')] });
    const offered: string[] = [];
    const events = t.cast(0, 'Test Path', both(aimAt(['Test Bear']), say(true), (p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from).sort()); return undefined; }, pick('Their Forest')));
    expect(t.sc.find('Test Bear').zone).toBe('exile');
    expect(yesNo(t).map((p) => p.seat)).toStrictEqual([1]);
    // Only basic lands: not the Tower.
    expect(offered).toStrictEqual(['Their Forest', 'Their Island']);
    const land = t.sc.find('Their Forest');
    expect([land.zone, land.controller, land.status.tapped]).toStrictEqual(['battlefield', 1, true]);
    expect(shuffles(events)).toStrictEqual([1]);
  });

  it('declining: no search and no shuffle', () => {
    const t = playTable({ hands: [[path()], []], battlefield: [[], [bear()]], libraries: [deck('My'), deck('Their')] });
    const events = t.cast(0, 'Test Path', both(aimAt(['Test Bear']), say(false)));
    expect(t.sc.find('Test Bear').zone).toBe('exile');
    expect(shuffles(events)).toStrictEqual([]);
    expect(t.sc.find('Their Forest').zone).toBe('library');
  });

  it('a creature controlled by another player than its owner: the one who controlled it searches', () => {
    const t = playTable({ hands: [[path()], []], battlefield: [[placed(bear(), { controller: 1 })], []], libraries: [deck('My'), deck('Their')] });
    const events = t.cast(0, 'Test Path', both(aimAt(['Test Bear']), say(true), pick('Their Forest')));
    expect(t.sc.find('Test Bear').zone).toBe('exile');
    expect(t.sc.find('Test Bear').owner).toBe(0);
    expect(yesNo(t).map((p) => p.seat)).toStrictEqual([1]);
    expect(t.sc.find('Their Forest').controller).toBe(1);
    expect(shuffles(events)).toStrictEqual([1]);
  });

  it('the target gone before it resolves: nobody is asked and nothing is searched', () => {
    const t = playTable({ hands: [[path(), snuff()], []], battlefield: [[], [bear()]], libraries: [deck('My'), deck('Their')] });
    t.put(0, 'Test Path', aimAt(['Test Bear']));
    const events = t.cast(0, 'Test Snuff', both(aimAt(['Test Bear']), say(true)));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(yesNo(t)).toStrictEqual([]);
    expect(shuffles(events)).toStrictEqual([]);
  });
});
