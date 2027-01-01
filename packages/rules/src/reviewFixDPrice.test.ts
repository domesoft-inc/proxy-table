// What a card asks for before it may enter (enterInstead.ts, CR 614.1a, 614.12): which face's price, what
// may be given, when it is asked at all, and that the card waits until what was given has gone.
import { describe, expect, it } from 'vitest';
import { both, countNamed, pick, playTable, readCard, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const PRICE = "sacrifice two lands instead. If you do, put ~ onto the battlefield. If you don't, put it into its owner's graveyard.";
const vale = readCard('Test Vale', 'Land', '', 'If ~ would enter, ' + PRICE);
const woods = [basic('Forest', 'Wood A'), basic('Forest', 'Wood B'), basic('Forest', 'Wood C')];
const inYard = (t: PlayTable): string[] => t.names(t.sc.state.zones.graveyard[0] ?? []).sort();
const play = (t: PlayTable, name: string, choose?: Chooser, face: 'front' | 'back' = 'front') => { const e = t.d.act(0, { t: 'playLand', obj: t.sc.id(name), face }).events; return [...e, ...t.settle(choose)]; };

describe('what a card asks for before it enters', () => {
  it('asks nothing while its condition does not hold', () => {
    const shy = readCard('Test Shy Vale', 'Land', '', 'If you control an Island, if ~ would enter, ' + PRICE);
    const without = playTable({ battlefield: [[]], hands: [[shy]] });
    play(without, 'Test Shy Vale');
    expect([countNamed(without, 'Test Shy Vale'), inYard(without)]).toStrictEqual([1, []]);
    const withIt = playTable({ battlefield: [[basic('Island')]], hands: [[shy]] });
    play(withIt, 'Test Shy Vale');
    expect([countNamed(withIt, 'Test Shy Vale'), inYard(withIt)]).toStrictEqual([0, ['Test Shy Vale']]);
  });
  it("neither offers nor takes what can't be sacrificed (CR 701.21)", () => {
    const keeper = readCard('Test Keeper', 'Enchantment', '{W}', "Basic lands you control can't be sacrificed.");
    const plain = [1, 2].map((n) => readCard('Test Field ' + n, 'Land', '', ''));
    const t = playTable({ battlefield: [[keeper, ...woods, ...plain]], hands: [[vale]] });
    play(t, 'Test Vale', (p) => { if (p.body.k === 'chooseObjects') expect(t.names(p.body.from).sort()).toStrictEqual(['Test Field 1', 'Test Field 2']); return undefined; });
    expect([countNamed(t, 'Test Vale'), inYard(t)]).toStrictEqual([1, ['Test Field 1', 'Test Field 2']]);
    const none = playTable({ battlefield: [[keeper, ...woods]], hands: [[vale]] });
    play(none, 'Test Vale');
    expect([countNamed(none, 'Test Vale'), inYard(none)]).toStrictEqual([0, ['Test Vale']]);
  });
  it('the price of the back face is paid once, and the card enters', () => {
    const two = readCard('Test Front', 'Creature — Bear', '{1}', '', '2/2');
    const back = written('Test Back Vale', 'Land', '', "If ~ would enter, you may discard a land card instead. If you do, put ~ onto the battlefield. If you don't, put it into its owner's graveyard.");
    two.back = { ...back, card: { ...back.card, side: 'back', layout: 'modal_dfc' } };
    two.card.layout = 'modal_dfc';
    const t = playTable({ hands: [[two, basic('Island')]] });
    play(t, 'Test Front', pick('Island'), 'back');
    expect([countNamed(t, 'Test Back Vale'), inYard(t), t.asked.length]).toStrictEqual([1, ['Island'], 1]);
  });
  it('waits until what was given has gone where it goes (CR 616.1)', () => {
    const clay = readCard('Test Clay', 'Land Creature — Golem', '', "If ~ would be put into a graveyard from anywhere, shuffle it into its owner's library instead.", '2/2');
    const t = playTable({ battlefield: [[placed(clay, { counters: { finality: 1 } }), woods[0]!]], hands: [[vale]] });
    const seen: number[] = [];
    const events = play(t, 'Test Vale', both(pick('Test Clay', 'Wood A'), (p) => { if (p.body.k === 'replacement') seen.push(countNamed(t, 'Test Vale')); return undefined; }));
    expect(seen).toStrictEqual([0]);
    expect([countNamed(t, 'Test Vale'), countNamed(t, 'Test Clay'), countNamed(t, 'Wood A'), t.sc.state.players[0]?.landsPlayed]).toStrictEqual([1, 0, 0, 1]);
    expect(events.filter((e) => e.e.k === 'landPlayed')).toHaveLength(1);
    const left = events.findIndex((e) => e.e.k === 'zone' && e.e.from === 'battlefield' && e.e.lki.name === 'Test Clay');
    expect(events.findIndex((e) => e.e.k === 'zone' && e.e.to === 'battlefield')).toBeGreaterThan(left);
  });
});
