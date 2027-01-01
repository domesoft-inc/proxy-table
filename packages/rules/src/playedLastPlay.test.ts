// More wordings of much-played cards, read from invented text and played; and three wordings that were read a little wrong.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type PlayTable } from './testing/play.js';

const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const has = (t: PlayTable, name: string, kw: string) => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear') => readCard(name, type, '{1}{G}', text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell') => readCard(name, 'Sorcery', cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library' | 'exile', seat: number) => t.names((z === 'exile' ? t.sc.state.zones.exile : t.sc.state.zones[z][seat]) ?? []);
const deck = (n = 9) => Array.from({ length: n }, (_x, i) => being('Card ' + i));
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const explained = (text: string, isSpell = true) => compileText(text, { isSpell }).map((a) => explainAbility(a)).join(' ');

describe('the untap step of an extra turn, and of no other (CR 500.7, 614.10)', () => {
  const savor = 'Take an extra turn after this one. Skip the untap step of that turn.';
  it('is skipped in that turn though another extra turn comes first', () => {
    const t = playedWhole({ hands: [[spell(savor, '{U}', 'Savor'), spell('Take an extra turn after this one.', '{U}', 'Warp')], []], libraries: [deck(), deck()], battlefield: [[being('Bear A')], []] });
    t.cast(0, 'Savor');
    t.cast(0, 'Warp');
    t.sc.find('Bear A').status.tapped = true;
    const n = t.sc.state.turn.number;
    t.d.run((s) => s.turn.number === n + 1 && s.turn.step === 'upkeep');
    expect([t.sc.state.turn.active, t.sc.find('Bear A').status.tapped]).toEqual([0, false]);
    t.sc.find('Bear A').status.tapped = true;
    t.d.run((s) => s.turn.number === n + 2 && s.turn.step === 'upkeep');
    expect([t.sc.state.turn.active, t.sc.find('Bear A').status.tapped]).toEqual([0, true]);
    t.d.run((s) => s.turn.number === n + 4 && s.turn.step === 'upkeep');
    expect([t.sc.state.turn.active, t.sc.find('Bear A').status.tapped]).toEqual([0, false]);
  });
  it('is said back; another step is not "the turn"', () => {
    expect(explained(savor)).toBe('Take an extra turn after this one. Skip the untap step of that turn.');
    expect(understood('Take two extra turns after this one. Skip the untap step of that turn.')).toBe(false);
  });
});

describe('counters a permanent enters with (CR 614.1c, 122.6)', () => {
  it('two kinds at once, seen as it enters', () => {
    const t = playedWhole({ hands: [[spell('Return target creature card from your graveyard to the battlefield with a flying counter and a lifelink counter on it.')], []], graveyards: [[being('Bear A')], []], battlefield: [[thing('Test Watch', 'Whenever a creature you control with flying enters, you gain 1 life.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect([countersOf(t, 'Bear A', 'flying'), countersOf(t, 'Bear A', 'lifelink'), t.life(0)]).toEqual([1, 1, 41]);
  });
  it('each of several with what its kind gets; those of a card that waits until the end step', () => {
    const t = playedWhole({ libraries: [deck(), deck()], hands: [[readCard('Test Spell', 'Instant', '{W}', "Exile any number of target creatures and/or planeswalkers you control. At the beginning of the next end step, return each of them to the battlefield under its owner's control. Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker.")], []],
      battlefield: [[being('Bear A'), being('Cub', '1/1', 'Cub enters with a +1/+1 counter on it.'), being('Watcher', '1/1', 'Whenever a creature you control with power 3 or greater enters, you gain 1 life.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A', 'Cub']));
    t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1);
    expect([size(t, 'Bear A'), size(t, 'Cub'), t.life(0)]).toEqual([[3, 3], [3, 3], 42]);
  });
  it('said of one branch of a choice alone', () => {
    const t = playedWhole({ libraries: [deck(), deck()], battlefield: [[being('Guard', '1/1', "{2}: Exile another target creature you control. You may return that card to the battlefield under its owner's control. If you don't, at the beginning of the next end step, return that card to the battlefield under its owner's control with a vigilance counter and a lifelink counter on it."), being('Bear A')], []] });
    t.activate(0, 'Guard', 0, both(aimAt(['Bear A']), say(true)));
    expect([t.sc.find('Bear A').zone, countersOf(t, 'Bear A', 'lifelink')]).toEqual(['battlefield', 0]);
    t.activate(0, 'Guard', 0, both(aimAt(['Bear A']), say(false)));
    expect([t.sc.find('Bear A').zone, countersOf(t, 'Bear A', 'lifelink')]).toEqual(['exile', 0]);
    t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1);
    expect([has(t, 'Bear A', 'vigilance'), countersOf(t, 'Bear A', 'lifelink')]).toEqual([true, 1]);
  });
});

describe('"this combat" ends with the combat (CR 511.3)', () => {
  it('a creature that assigned no combat damage does in the next combat of the turn', () => {
    const run = (span: string) => {
      const t = playedWhole({ battlefield: [[being('Brute', '4/4', 'Whenever Brute attacks, untap it. Brute assigns no combat damage this ' + span + '. After this phase, there is an additional combat phase. This ability triggers only once each turn.')], []] });
      fight(t, [['Brute', 1 as Seat]]);
      return t.life(1);
    };
    expect([run('combat'), run('turn')]).toEqual([36, 40]);
    expect(explained('Target creature assigns no combat damage this combat.')).toBe('Target creature assigns no combat damage this combat.');
  });
});

describe('the order of two effects on one draw is for the player who draws (CR 616.1)', () => {
  it('takes the order that gives that player more, whoever controls the effects', () => {
    const more = thing('Test Riddle', 'As long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many cards plus one instead.');
    const alms = being('Test Alms', '3/4', 'If an opponent would draw two or more cards, instead you and that player each draw a card.');
    const t = playedWhole({ hands: [[spell('Draw three cards.')], []], libraries: [deck(), deck()], battlefield: [[more], [alms]] });
    t.cast(0, 'Test Spell');
    expect([zone(t, 'hand', 0).length, zone(t, 'hand', 1).length]).toEqual([2, 1]);
  });
});
void pick;
