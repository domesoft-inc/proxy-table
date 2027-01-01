// Well-played wordings that say a known rule in other words, and even and odd mana values (CR 202.3, 601.3a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { inKnownWords } from './text/sameWords.js';
import { aimAt, playedWhole, readCard, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const auto = (text: string, isSpell = false): boolean => compileText(inKnownWords({ name: 'Test Thing', text } as never), { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const may = (t: PlayTable, seat: number, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));
const lands = (n: number) => Array.from({ length: n }, () => basic('Mountain'));
const bear = (name: string, cost: string, text = '') => readCard(name, 'Creature — Bear', cost, text, '2/2');

describe('reading', () => {
  it.each([
    ["Your opponents can't cast spells with even mana values."], ["Your opponents can't block with creatures with even mana values."],
    ["Players can't get counters."], ["Counters can't be put on artifacts, creatures, enchantments, or lands."],
    ['Protection from planeswalkers and from Wizards'], ['Creatures attacking your opponents have double strike.'],
    ['{1}: Enchanted creature gets +1/-1 or -1/+1 until end of turn.'],
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([['Exile all the cards from your hand, then draw that many cards. Until the end of your next turn, you may play cards exiled this way.']])('a spell: %s', (text) => expect(auto(text, true)).toBe(true));
});

describe('even mana values (CR 601.3a)', () => {
  const winner = bear('Test Winner', '{8}{B}', "Your opponents can't cast spells with even mana values.\nYour opponents can't block with creatures with even mana values.");
  const burst = readCard('Test Burst', 'Sorcery', '{X}{R}', 'You gain X life.');
  const surge = readCard('Test Surge', 'Sorcery', '{X}{R}{R}', 'You gain X life.');
  it('no even spell; an X spell only with the X that make it odd', () => {
    const t = playedWhole({ hands: [[bear('Test Two', '{1}{R}'), bear('Test Three', '{2}{R}'), burst, surge], []], battlefield: [lands(5), [winner]] });
    expect(may(t, 0, 'Test Two')).toBe(false);
    expect(may(t, 0, 'Test Three')).toBe(true);
    const asked: unknown[] = [];
    t.cast(0, 'Test Surge', (p) => { if (p.body.k !== 'x') return undefined; asked.push(p.body.only); return { k: 'x', x: 3 }; });
    expect((asked[0] as number[]).every((x) => x % 2 === 1)).toBe(true);
    expect(t.life(0)).toBe(43);
  });
});

describe('no counters', () => {
  it('a player and a creature get none', () => {
    const t = playedWhole({
      hands: [[readCard('Test Dose', 'Sorcery', '{R}', 'Target opponent gets two poison counters. Put a +1/+1 counter on each creature.')], []],
      battlefield: [[...lands(1), readCard('Test Calm', 'Enchantment', '{2}{W}', "Players can't get counters.\nCounters can't be put on artifacts, creatures, enchantments, or lands."), bear('Test Two', '{1}{R}')], []],
    });
    t.cast(0, 'Test Dose', aimAt([1]));
    expect(t.sc.state.players[1]!.counters.poison ?? 0).toBe(0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Two')).power).toBe(2);
  });
});

describe('creatures attacking your opponents (CR 508.1b)', () => {
  it('have it while they attack an opponent of its controller, whoever controls them', () => {
    const t = playedWhole({ battlefield: [[bear('Test Lord', '{5}', 'Creatures attacking your opponents have double strike.'), bear('Test Two', '{1}{R}')], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Two')).keywords).not.toContain('doubleStrike');
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Two'), target: { player: 1 } }] } });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Two')).keywords).toContain('doubleStrike');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Lord')).keywords).not.toContain('doubleStrike');
  });
});

describe('+1/-1 or -1/+1', () => {
  it('its controller chooses as it resolves', () => {
    const cloak = readCard('Test Cloak', 'Enchantment — Aura', '{U}', 'Enchant creature\n{1}: Enchanted creature gets +1/-1 or -1/+1 until end of turn.');
    for (const yes of [true, false]) {
      const t = playedWhole({ hands: [[cloak], []], battlefield: [[...lands(3), bear('Test Two', '{1}{R}')], []] });
      t.cast(0, 'Test Cloak', aimAt(['Test Two']));
      t.activate(0, 'Test Cloak', 1, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [yes ? 0 : 1] } : undefined));
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Two'));
      expect([d.power, d.toughness]).toEqual(yes ? [3, 1] : [1, 3]);
    }
  });
});
