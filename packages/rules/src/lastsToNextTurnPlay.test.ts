// "Until your next turn, ..." of what is else said of one turn (CR 611.2a): it is still there on the turns between, and gone as yours begins.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playedWhole, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';

const library = () => [1, 2, 3, 4, 5, 6].map((n) => sorcery('Page ' + n, '{1}'));
const word = (text: string) => readCard('Test Word', 'Sorcery', '{0}', text);
const table = (text: string): PlayTable =>
  playedWhole({ hands: [[word(text)], []], battlefield: [[creature('Own Ox', '{1}', 2, 9)], [creature('Far Ox', '{1}', 3, 9), creature('Far Elk', '{1}', 4, 9)]], libraries: [library(), library()] });
const main = (t: PlayTable, seat: number) => { const now = t.sc.state.turn.number; t.d.run((s) => s.turn.number !== now && s.turn.active === seat && s.turn.step === 'main1' && s.turn.priority === seat, 800); };

describe('until your next turn', () => {
  it('a prevention is there on the turn between', () => {
    const t = table('Until your next turn, prevent all damage target creature would deal.');
    t.cast(0, 'Test Word', aimAt(['Far Ox']));
    main(t, 1);
    fight(t, [['Far Ox', 0], ['Far Elk', 0]]);
    expect(t.life(0)).toBe(36);
  });
  it('and is over once your turn has begun', () => {
    const t = table('Until your next turn, prevent all damage that would be dealt to target creature.');
    t.cast(0, 'Test Word', aimAt(['Own Ox']));
    expect(t.sc.state.shields).toHaveLength(1);
    main(t, 1);
    expect(t.sc.state.shields).toHaveLength(1);
    fight(t, [['Far Ox', 0]], [['Own Ox', 'Far Ox']]);
    expect([t.sc.find('Own Ox').damage, t.sc.find('Far Ox').damage]).toStrictEqual([0, 2]);
    main(t, 0);
    expect(t.sc.state.shields ?? []).toHaveLength(0);
  });
  it('of this turn only, it is over by the next', () => {
    const t = table('Prevent all damage target creature would deal this turn.');
    t.cast(0, 'Test Word', aimAt(['Far Ox']));
    main(t, 1);
    fight(t, [['Far Ox', 0]]);
    expect(t.life(0)).toBe(37);
  });
  it.each([
    'Until your next turn, prevent the next 3 damage that would be dealt to target creature.',
    'Until your next turn, target creature attacks a player each combat if able.',
    'Until your next turn, the next spell you cast costs {1} less to cast.',
    'Until your next turn, draw a card.',
  ])('left to the players: %s', (text) => {
    expect(written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
  it.each([
    ['Until your next turn, instant and sorcery spells you cast cost {1} less to cast.', 'playerRule'],
    ['Until your next turn, target creature attacks each combat if able.', 'rule'],
  ])('%s', (text, op) => {
    const a = word(text).extra[0];
    expect(a && 'effect' in a ? a.effect.steps.map((s) => [s.op, 'dur' in s ? s.dur : undefined]) : a).toStrictEqual([[op, 'untilYourNextTurn']]);
  });
  it('creatures that come later must attack too (CR 611.2c)', () => {
    const pages = () => [1, 2, 3, 4, 5, 6].map((n) => sorcery('Page ' + n, '{1}'));
    const t = playedWhole({ hands: [[readCard('Test Urge', 'Sorcery', '{0}', 'Until your next turn, creatures your opponents control attack each combat if able.')], [readCard('Haste Ox', 'Creature — Ox', '{0}', 'Haste', '2/2')]], battlefield: [[], [creature('Far Ox', '{1}', 2, 2)]], libraries: [pages(), pages()] });
    t.cast(0, 'Test Urge');
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.turn.priority === 1, 800);
    t.cast(1, 'Haste Ox');
    t.d.run((s) => s.pending?.prompts.some((p) => p.body.k === 'attackers') === true, 400);
    const asked = t.sc.state.pending?.prompts[0]?.body;
    expect(asked?.k === 'attackers' ? [...asked.must].sort() : null).toStrictEqual([t.sc.id('Far Ox'), t.sc.id('Haste Ox')].sort());
  });
});
