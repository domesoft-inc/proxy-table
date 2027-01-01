// Review fixes: orders nobody is asked about (plainlyBetter.ts), searches and names, entering (replace.ts), speed, attacks
// counted for a player (state.ts), static abilities that read other cards (statics.ts) and targets kept apart (targetChoice.ts).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { giveControl } from './control.js';
import { createEmblem } from './emblems.js';
import { noteLinks } from './linked.js';
import { compileText } from './text/compile.js';
import { moreIsBetter } from './plainlyBetter.js';
import { searchedCards } from './playerRules.js';
import { isNamed, withinNames } from './sameNames.js';
import { attackedLastTurn, happened, playerOf } from './state.js';
import type { GameState } from './state.js';
import { aimAt, both, fight, pick, playedWhole, read, readCard, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';
import { apartProblem, firstTargets } from './targetChoice.js';
import type { TargetReq } from './ir.js';

const thing = (name: string, text: string, type = 'Enchantment') => readCard(name, type, '{1}', text);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const deck = (n = 9) => Array.from({ length: n }, (_, i) => basic('Island', 'Spare Island ' + i));
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const keywords = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;

describe('when more is plainly better (ruling 9b)', () => {
  it('not for land tokens with something that makes a land entering hurt; other tokens do not mind it', () => {
    const trap = thing('Test Trap', "Whenever a land an opponent controls enters, that player loses 2 life.");
    const t = playedWhole({ battlefield: [[], [trap]] });
    const of = (lands: boolean) => moreIsBetter(t.sc.state, t.sc.lib, 0, { k: 'token', lands });
    expect([of(true), of(false)]).toStrictEqual([false, true]);
  });
  it('not for draws an emblem makes something of', () => {
    const t = playedWhole();
    const better = () => moreIsBetter(t.sc.state, t.sc.lib, 0, { k: 'draw' });
    expect(better()).toBe(true);
    createEmblem(t.sc.state, 1, compileText('Whenever an opponent draws a card, that player loses 1 life.', {}));
    expect(better()).toBe(false);
  });
});

describe('searches and names', () => {
  it('a search held to the top 0 cards looks at none', () => {
    const top = (n: number) => {
      const t = playedWhole({ battlefield: [[], [thing('Test Keeper', 'If an opponent would search a library, that player searches the top ' + n + ' cards of that library instead.')]], libraries: [deck(6), []] });
      return searchedCards(t.sc.state, t.sc.lib, 0, 0).length;
    };
    expect([top(4), top(0)]).toStrictEqual([4, 0]);
  });
  it('a card called as every object is called inside has no name that was not recorded', () => {
    const limits = { bear: 1 };
    expect([isNamed(limits, 'Bear'), isNamed(limits, 'Constructor')]).toStrictEqual([true, false]);
    expect(withinNames(['Bear', 'Bear', 'Constructor', 'Constructor', 'toString'], limits, (id) => id)).toStrictEqual(['Bear']);
    expect(withinNames(['Constructor', 'Constructor'], { constructor: 1 } as unknown as Record<string, number>, (id) => id)).toStrictEqual(['Constructor']);
  });
});

describe('entering (CR 614.12)', () => {
  const paid = (text: string, set: (u: GameState['players'][number]['pool'][number]) => object) => {
    const t = playedWhole({ pools: ['GG', ''], hands: [[readCard('Test Golem', 'Artifact Creature — Golem', '{2}', text, '2/2')], []] });
    const p = playerOf(t.sc.state, 0);
    p.pool = p.pool.map((u) => ({ ...u, ...set(u) }));
    t.cast(0, 'Test Golem');
    return t.sc.find('Test Golem');
  };
  it('snow mana spent is mana a snow source made, of any type', () => {
    const text = 'Test Golem enters tapped if {S} was spent to cast it.';
    expect([paid(text, () => ({ snow: true })).status.tapped, paid(text, () => ({})).status.tapped]).toStrictEqual([true, false]);
  });
  it('mana from Treasures is only theirs', () => {
    const text = 'Test Golem enters with two +1/+1 counters on it if two or more mana from Treasures was spent to cast it.';
    expect([paid(text, () => ({ source: 'x', treasure: true })).counters, paid(text, () => ({})).counters]).toStrictEqual([{ '+1/+1': 2 }, {}]);
  });
  it('it never has more counters than it can have, asked about their order or not', () => {
    const jar = readCard('Test Jar', 'Artifact Creature — Golem', '{0}', "Test Jar enters with six charge counters on it.\nTest Jar can't have more than four charge counters on it.", '2/2');
    const twice = thing('Test Twice', 'If one or more counters would be put on a permanent you control, twice that many of each of those kinds of counters are put on that permanent instead.');
    const more = thing('Test More', 'If one or more counters would be put on a permanent you control, that many plus one of each of those kinds of counters are put on that permanent instead.');
    const t = playedWhole({ battlefield: [[twice, more], []], hands: [[jar], []] });
    const seen: (number | undefined)[] = [];
    t.cast(0, 'Test Jar', (p) => { if (p.body.k === 'replacement') seen.push(t.sc.find('Test Jar').counters.charge); return undefined; });
    expect([seen, t.sc.find('Test Jar').counters.charge]).toStrictEqual([[4], 4]);
  });
});

it('life lost before a player had speed does not raise it (CR 702.179d)', () => {
  const racer = readCard('Test Racer', 'Creature — Goblin', '{R}', 'Start your engines!', '1/1');
  const cast = (text: string) => {
    const t = playedWhole({ hands: [[racer, readCard('Test Rush', 'Sorcery', '{1}', text)], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rush', both(say(true), pick('Test Racer')));
    return t.sc.state.players[0]!.speed;
  };
  expect(cast('Each opponent loses 1 life. You may put a creature card from your hand onto the battlefield.')).toBe(1);
  // Nor does life lost after it entered but before the instructions are over: having speed comes of a state-based action (CR 702.179a, 704.5aa, 704.3).
  expect(cast('You may put a creature card from your hand onto the battlefield. Each opponent loses 1 life.')).toBe(1);
  const t = playedWhole({ hands: [[racer, readCard('Test Sting', 'Sorcery', '{1}', 'Each opponent loses 1 life.')], []] });
  t.cast(0, 'Test Racer');
  t.cast(0, 'Test Sting');
  expect(t.sc.state.players[0]!.speed).toBe(2);
});

describe('attacks, of the player who attacked', () => {
  it('a creature held by another player attacked in the last turn of that player', () => {
    const t = playedWhole({ battlefield: [[ox()], []] });
    const s = t.sc.state;
    const obj = t.sc.find('Test Ox');
    playerOf(s, 1).lastTurn = s.turn.number - 1;
    playerOf(s, 1).attackersOf = [{ turn: s.turn.number - 1, ids: [obj.id] }];
    expect(attackedLastTurn(s, obj.id)).toBe(false);
    obj.heldBy = 1;
    expect(attackedLastTurn(s, obj.id)).toBe(true);
  });
  it('"for each creature you attacked with this turn" counts none of an opponent', () => {
    const t = playedWhole({ battlefield: [[], [ox('Test Ox'), ox('Test Cow')]], libraries: [deck(), deck()], turn: { active: 1, step: 'main1', priority: 1 } });
    fight(t, [['Test Ox', 0], ['Test Cow', 0]]);
    const count = (who: 'you' | 'opponents' | 'anyone', you: number) => happened(t.sc.state, 'creatureAttacked', who, you);
    expect([count('you', 0), count('opponents', 0), count('anyone', 0), count('you', 1), count('opponents', 1)]).toStrictEqual([0, 2, 2, 2, 0]);
  });
});

describe('static abilities that read other cards', () => {
  it('the top card of a library may be asked for an Adventure', () => {
    const scout = read(written('Test Scout // Test Trip', 'Creature — Elf // Sorcery — Adventure', '{1} // {5}', 'Vigilance\n---\nYou gain 10 life.', { pt: '1/1', layout: 'adventure' }));
    const seer = readCard('Test Seer', 'Creature — Elf', '{1}', 'As long as the top card of your library is a creature card that has an Adventure, Test Seer gets +2/+2.', '1/1');
    const on = (top: CardSpec) => size(playedWhole({ battlefield: [[seer], []], libraries: [[top, ...deck()], []] }), 'Test Seer');
    expect([on(scout), on(ox())]).toStrictEqual([[3, 3], [1, 1]]);
  });
  it('a keyword of a card in a graveyard is the activated ability it stands for', () => {
    const climber = readCard('Test Climber', 'Creature — Elf', '{1}', 'Level up {1}', '1/1');
    const heir = readCard('Test Heir', 'Creature — Elf', '{1}', 'Test Heir has all activated abilities of all creature cards in your graveyard.', '1/1');
    const t = playedWhole({ battlefield: [[heir], []], graveyards: [[climber], []] });
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Test Heir')).abilities.findIndex((a) => a.ir.kind === 'activated');
    expect(at).toBeGreaterThanOrEqual(0);
    t.activate(0, 'Test Heir', at);
    expect(t.sc.find('Test Heir').counters).toStrictEqual({ level: 1 });
  });
  it('"a creature card exiled with ~" is no artifact card', () => {
    const urn = readCard('Test Urn', 'Artifact Creature — Golem', '{1}', 'When Test Urn enters, exile target card from a graveyard.\nAs long as a creature card exiled with Test Urn has flying, Test Urn has flying.', '1/1');
    const flies = (card: CardSpec) => {
      const t = playedWhole({ battlefield: [[urn], []], exile: [[card], []] });
      noteLinks(t.sc.state, t.sc.id('Test Urn'), 'exiled', [t.sc.id(card.card.name)]);
      return keywords(t, 'Test Urn').includes('flying');
    };
    expect([flies(readCard('Test Bird', 'Creature — Bird', '{1}', 'Flying', '1/1')), flies(readCard('Test Kite', 'Artifact', '{1}', 'Flying'))]).toStrictEqual([true, false]);
  });
  it('"Auras and Equipment you control" are those of who controls the Aura now', () => {
    const veil = readCard('Test Veil', 'Enchantment — Aura', '{W}', "Enchant creature\nEnchanted creature has protection from white. This effect doesn't remove Auras and Equipment you control that are already attached to it.");
    const t = playedWhole({ hands: [[veil], []], battlefield: [[ox()], []] });
    t.cast(0, 'Test Veil', aimAt(['Test Ox']));
    const spares = () => chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'protection' ? [a.ir.sparesOf] : []));
    expect(spares()).toStrictEqual([0]);
    giveControl(t.sc.state, t.sc.lib, [{ obj: t.sc.id('Test Veil'), to: 1 }], { source: null, controller: 1, duration: 'permanent' });
    expect(spares()).toStrictEqual([1]);
  });
});

describe('targets that each have a different creature type (CR 601.2c)', () => {
  const req = (min: number): TargetReq => ({ what: 'object', min, max: 2, text: 'two target creatures', apartBy: 'creatureType', groups: [['A', 'B'], ['B', 'C']] });
  const of = (...ids: string[]) => ids.map((obj) => ({ obj }));
  it('two that share any of their types are refused', () => {
    expect(apartProblem([req(2)], [of('A', 'C')])).toBeNull();
    for (const pair of [of('A', 'B'), of('B', 'C')]) expect(apartProblem([req(2)], [pair])).toContain('different creature type');
  });
  it('a choice is found where the first two that fit are not next to each other', () => {
    expect(firstTargets([req(2)], [of('A', 'B', 'C')])).toStrictEqual([of('A', 'C')]);
    expect(firstTargets([req(2)], [of('B', 'A', 'C')])).toStrictEqual([of('A', 'C')]);
    expect(firstTargets([req(2)], [of('A', 'B')])).toBeNull();
  });
});
