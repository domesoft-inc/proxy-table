// Stage 6: wordings and rules added for breadth. As in pipeline.test.ts, every case is an invented
// card written as text, compiled, played through engine.apply and checked in the game state; and
// what the compiler read is explained and read again (the round trip).
import { describe, expect, it } from 'vitest';
import { chars } from '../characteristics.js';
import { defaultAnswer, waitingOn } from '../engine.js';
import type { Step } from '../state.js';
import { aimAt, both, fight, playTable, readings, say, written, type Chooser, type PlayTable } from '../testing/play.js';
import { basic, type CardSpec } from '../testing/scenario.js';
import type { Card } from '@proxytable/shared';
import { compileCards, compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { withoutSpans } from './testing.js';

/** A card whose every ability the compiler understood, and whose reading survives explain and compile again. */
const card = (name: string, type: string, cost: string, text: string, pt?: string, back?: CardSpec): CardSpec => {
  const c = written(name, type, cost, text, { ...(pt === undefined ? {} : { pt }), ...(back ? { back } : {}) });
  expect(readings(c), name + ': ' + text).toStrictEqual(readings(c).map(() => 'understood'));
  if (text !== '') expect(c.extra.length, name).toBeGreaterThan(0);
  const isSpell = /Instant|Sorcery/.test(type);
  for (const ir of c.extra) {
    const english = explainAbility(ir);
    expect(withoutSpans(compileText(english, { isSpell })), name + ' explained: ' + english).toStrictEqual(withoutSpans([ir]));
  }
  return c;
};
/** Cards read together, as a deck's are: what one explains, the others may use (compileCards). */
const poolOf = (cards: { name: string; typeLine: string; manaCost: string; pt: string; text: string }[]): CardSpec[] => {
  const full = cards.map((c) => ({ ...c, mainType: 'Creature', cmc: 0, printings: [] }) as unknown as Card);
  const compiled = compileCards(full);
  return cards.map((c, i) => {
    const spec = written(c.name, c.typeLine, c.manaCost, c.text, { pt: c.pt });
    return { ...spec, extra: compiled[i]?.faces[0]?.abilities ?? [] };
  });
};
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = card('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ogre = card('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
const drake = card('Test Drake', 'Creature — Drake', '{2}{U}', 'Flying', '2/2');
const relic = card('Test Relic', 'Artifact', '{1}', '');
const bolt = card('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const tokens = (t: PlayTable, name: string, seat?: number): number =>
  t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name && (seat === undefined || chars(t.sc.state, t.sc.lib, id).controller === seat)).length;
const abilityOf = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
const stats = (t: PlayTable, name: string): [number | null, number | null] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const counters = (t: PlayTable, name: string, kind = '+1/+1'): number => t.sc.find(name).counters[kind] ?? 0;
const floating = (t: PlayTable, seat: number): number => t.sc.state.players[seat]?.pool.length ?? 0;
/** Everyone takes the default (passes, mostly) until that step of a turn of that seat begins, with nothing waiting. */
const passTo = (t: PlayTable, step: Step, active: number, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 600; i++) {
    const state = t.sc.state;
    if (i > 0 && state.turn.step === step && state.turn.active === active && state.zones.stack.length === 0 && !state.pending && state.turn.priority !== null) return;
    const waiting = waitingOn(state)[0];
    if (!waiting || state.stage !== 'playing') throw new Error('passTo: nobody to wait for at ' + state.turn.step + ' of seat ' + state.turn.active + ', stage ' + state.stage);
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('passTo: no default');
    if (fallback.t !== 'answer') { t.d.act(waiting.seat, fallback); continue; }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt);
    t.d.act(waiting.seat, { t: 'answer', prompt: fallback.prompt, answer: (prompt && choose(prompt, t)) ?? fallback.answer });
  }
  throw new Error('passTo: ' + step + ' never came');
};
const modes = (...chosen: number[]): Chooser => (prompt) => (prompt.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);

describe('a card that misspells or lengthens its own name is still itself (CR 201.5)', () => {
  it('a slip of one letter in a long name word', () => {
    const wyvern = card('Test Frostwyvern', 'Creature — Drake', '{2}{U}', 'When Test Frostwyvren enters, draw a card.', '2/2');
    const t = playTable({ hands: [[wyvern], []], libraries: [[bear], []] });
    t.cast(0, 'Test Frostwyvern');
    expect(t.names(t.hand(0))).toStrictEqual(['Test Bear']);
  });

  it('a title after the short name', () => {
    const zog = card('Zogmar', 'Legendary Creature — Ogre', '{2}{R}', 'When Zogmar, Hungry King enters, you gain 2 life.', '3/3');
    const t = playTable({ hands: [[zog], []] });
    t.cast(0, 'Zogmar');
    expect(t.life(0)).toBe(42);
  });

  it('another card\'s name is not this card', () => {
    const c = written('Test Squire', 'Creature — Human', '{W}', 'When Test Knight enters, draw a card.', { pt: '1/1' });
    expect(readings(c)).not.toStrictEqual(['understood']);
  });
});

describe('conditions inside an effect (CR 608.2c)', () => {
  it('"Then, if you control three or more creatures, ..."', () => {
    const rally = card('Test Rally', 'Sorcery', '{1}{W}', 'Put a +1/+1 counter on each creature you control. Then, if you control three or more creatures, draw a card.');
    const few = playTable({ hands: [[rally], []], battlefield: [[bear, cub], []], libraries: [[relic], []] });
    few.cast(0, 'Test Rally');
    expect([counters(few, 'Test Bear'), few.hand(0).length]).toStrictEqual([1, 0]);
    const many = playTable({ hands: [[rally], []], battlefield: [[bear, cub, ogre], []], libraries: [[relic], []] });
    many.cast(0, 'Test Rally');
    expect([counters(many, 'Test Ogre'), many.hand(0).length]).toStrictEqual([1, 1]);
  });

  it('"..., if you control an artifact" at the end of the sentence', () => {
    const tinker = card('Test Tinker', 'Creature — Gnome', '{1}{U}', 'When Test Tinker enters, draw a card if you control an artifact.', '1/1');
    const without = playTable({ hands: [[tinker], []], libraries: [[bear], []] });
    without.cast(0, 'Test Tinker');
    expect(without.hand(0)).toHaveLength(0);
    const withOne = playTable({ hands: [[tinker], []], battlefield: [[relic], []], libraries: [[bear], []] });
    withOne.cast(0, 'Test Tinker');
    expect(withOne.hand(0)).toHaveLength(1);
  });

  it('"If that creature has flying, destroy it": what the object is, as the effect finds it', () => {
    const arrow = card('Test Arrow', 'Instant', '{G}', 'Test Arrow deals 1 damage to target creature. If that creature has flying, destroy it.');
    const t = playTable({ hands: [[arrow, again(arrow, 'Other Arrow')], []], battlefield: [[], [ogre, drake]] });
    t.cast(0, 'Test Arrow', aimAt(['Test Ogre']));
    expect(t.sc.find('Test Ogre').zone).toBe('battlefield');
    t.cast(0, 'Other Arrow', aimAt(['Test Drake']));
    expect(t.sc.find('Test Drake').zone).toBe('graveyard');
  });

  it('"If you control a Bear, you may discard a card. If you do, draw two cards": the "if you do" belongs to the "may" inside', () => {
    const lesson = card('Test Lesson', 'Sorcery', '{U}', 'If you control a Bear, you may discard a card. If you do, draw two cards.');
    const no = playTable({ hands: [[lesson, relic], []], libraries: [[cub, ogre], []] });
    no.cast(0, 'Test Lesson', say(true));
    expect(no.names(no.hand(0))).toStrictEqual(['Test Relic']);
    const yes = playTable({ hands: [[lesson, relic], []], battlefield: [[bear], []], libraries: [[cub, ogre], []] });
    yes.cast(0, 'Test Lesson', say(true));
    expect(yes.names(yes.hand(0)).sort()).toStrictEqual(['Test Cub', 'Test Ogre']);
  });

  it('"enters tapped unless you control a Forest or an Island": either will do', () => {
    const marsh = card('Test Marsh', 'Land', '', 'Test Marsh enters tapped unless you control a basic Forest land or a basic Island land.\n{T}: Add {B}.');
    const play = (lands: CardSpec[]): boolean => {
      const t = playTable({ hands: [[marsh], []], battlefield: [lands, []] });
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Marsh'), face: 'front' });
      return t.sc.find('Test Marsh').status.tapped;
    };
    expect([play([]), play([basic('Swamp')]), play([basic('Island')]), play([basic('Forest')])]).toStrictEqual([true, true, false, false]);
  });

  it('"{T}: Add {G}. ~ enters tapped unless ..." written on one line is two abilities', () => {
    const grove = card('Test Grove', 'Land', '', '{T}: Add {G}. Test Grove enters tapped unless you control a Bear.');
    expect(grove.extra.map((a) => a.kind)).toStrictEqual(['activated', 'replacement']);
    const t = playTable({ hands: [[grove], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Grove'), face: 'front' });
    expect(t.sc.find('Test Grove').status.tapped).toBe(true);
  });
});

describe('amounts worked out from the game (CR 107.3, 608.2h)', () => {
  it('"Create X ... tokens, where X is the number of lands you control"', () => {
    const bloom = card('Test Bloom', 'Sorcery', '{2}{G}', 'Create X 1/1 green Saproling creature tokens, where X is the number of lands you control.');
    const t = playTable({ hands: [[bloom], []], battlefield: [[basic('Forest'), basic('Island'), basic('Swamp')], [basic('Plains')]] });
    t.cast(0, 'Test Bloom');
    expect(tokens(t, 'Saproling')).toBe(3);
  });

  it('"gets -X/-X until end of turn, where X is the number of creatures you control"', () => {
    const wither = card('Test Wither', 'Instant', '{1}{B}', 'Target creature gets -X/-X until end of turn, where X is the number of creatures you control.');
    const t = playTable({ hands: [[wither], []], battlefield: [[bear, cub], [ogre]] });
    t.cast(0, 'Test Wither', aimAt(['Test Ogre']));
    expect(stats(t, 'Test Ogre')).toStrictEqual([2, 2]);
  });

  it('"deals 2 damage to any target for each artifact you control": the amount times the count', () => {
    const spark = card('Test Spark', 'Sorcery', '{2}{R}', 'Test Spark deals 2 damage to any target for each artifact you control.');
    const t = playTable({ hands: [[spark], []], battlefield: [[relic, again(relic, 'Other Relic'), again(relic, 'Third Relic')], []] });
    t.cast(0, 'Test Spark', aimAt([1]));
    expect(t.life(1)).toBe(34);
  });

  it('"where X is the number of charge counters on ~" and "the number of cards in your hand"', () => {
    const coil = card('Test Coil', 'Artifact', '{2}', '{2}: Target creature gets +X/+0 until end of turn, where X is the number of charge counters on Test Coil.\n{T}: You gain X life, where X is the number of cards in your hand.');
    const t = playTable({ battlefield: [[coil, bear], []], hands: [[cub, ogre, relic], []] });
    t.sc.find('Test Coil').counters.charge = 3;
    t.activate(0, 'Test Coil', 0, aimAt(['Test Bear']));
    expect(stats(t, 'Test Bear')).toStrictEqual([5, 2]);
    t.activate(0, 'Test Coil', 1);
    expect(t.life(0)).toBe(43);
  });

  it('"gets +1/+1 until end of turn for each artifact you control"', () => {
    const smith = card('Test Smith', 'Creature — Dwarf', '{1}{R}', 'Whenever Test Smith attacks, it gets +1/+1 until end of turn for each artifact you control.', '1/1');
    const t = playTable({ battlefield: [[smith, relic, again(relic, 'Other Relic')], []] });
    fight(t, [['Test Smith', 1]]);
    expect(t.life(1)).toBe(37);
  });
});

describe('whose things an instruction speaks of', () => {
  it('"target creature defending player controls": only theirs, in a game of three (CR 506.2, 115.1)', () => {
    const lasher = card('Test Lasher', 'Creature — Snake', '{1}{G}', 'Whenever Test Lasher attacks, tap target creature defending player controls.', '2/2');
    const t = playTable({ players: 3, battlefield: [[lasher], [bear], [ogre]] });
    fight(t, [['Test Lasher', 2]]);
    expect([t.sc.find('Test Bear').status.tapped, t.sc.find('Test Ogre').status.tapped]).toStrictEqual([false, true]);
    const other = playTable({ players: 3, battlefield: [[lasher], [bear], [ogre]] });
    fight(other, [['Test Lasher', 1]]);
    expect([other.sc.find('Test Bear').status.tapped, other.sc.find('Test Ogre').status.tapped]).toStrictEqual([true, false]);
  });

  it('"Its controller creates a ... token": the token is theirs (CR 111.2)', () => {
    const swap = card('Test Swap', 'Instant', '{W}', 'Exile target artifact. Its controller creates a 1/1 white Citizen creature token.');
    const t = playTable({ hands: [[swap], []], battlefield: [[], [relic]] });
    t.cast(0, 'Test Swap', aimAt(['Test Relic']));
    expect(t.sc.find('Test Relic').zone).toBe('exile');
    expect([tokens(t, 'Citizen', 0), tokens(t, 'Citizen', 1)]).toStrictEqual([0, 1]);
  });

  it('"Put a +1/+1 counter on each of up to three target creatures"', () => {
    const boon = card('Test Boon', 'Sorcery', '{1}{G}', 'Put a +1/+1 counter on each of up to three target creatures.');
    const t = playTable({ hands: [[boon], []], battlefield: [[bear, cub], [ogre]] });
    t.cast(0, 'Test Boon', aimAt(['Test Bear', 'Test Ogre']));
    expect([counters(t, 'Test Bear'), counters(t, 'Test Cub'), counters(t, 'Test Ogre')]).toStrictEqual([1, 0, 1]);
  });

  it('"up to two target creatures each get +1/+1 until end of turn"', () => {
    const cheer = card('Test Cheer', 'Instant', '{W}', 'Up to two target creatures each get +1/+1 until end of turn.');
    const t = playTable({ hands: [[cheer], []], battlefield: [[bear, cub], []] });
    t.cast(0, 'Test Cheer', aimAt(['Test Bear', 'Test Cub']));
    expect([stats(t, 'Test Bear'), stats(t, 'Test Cub')]).toStrictEqual([[3, 3], [2, 2]]);
  });
});

describe('trigger events (CR 603.2)', () => {
  it('"attacks or blocks": either event', () => {
    const guard = card('Test Guard', 'Creature — Soldier', '{1}{W}', 'Whenever Test Guard attacks or blocks, you gain 1 life.', '1/4');
    const attacking = playTable({ battlefield: [[guard], []] });
    fight(attacking, [['Test Guard', 1]]);
    expect(attacking.life(0)).toBe(41);
    const blocking = playTable({ battlefield: [[bear], [guard]] });
    fight(blocking, [['Test Bear', 1]], [['Test Guard', 'Test Bear']]);
    expect(blocking.life(1)).toBe(41);
  });

  it('"deals combat damage to a creature": not to a player', () => {
    const biter = card('Test Biter', 'Creature — Wolf', '{1}{G}', 'Whenever Test Biter deals combat damage to a creature, put a +1/+1 counter on Test Biter.', '2/3');
    const unblocked = playTable({ battlefield: [[biter], [cub]] });
    fight(unblocked, [['Test Biter', 1]]);
    expect(counters(unblocked, 'Test Biter')).toBe(0);
    const blocked = playTable({ battlefield: [[biter], [cub]] });
    fight(blocked, [['Test Biter', 1]], [['Test Cub', 'Test Biter']]);
    expect(counters(blocked, 'Test Biter')).toBe(1);
  });

  it('"Whenever an opponent casts a spell during your turn": only then', () => {
    const snare = card('Test Snare', 'Enchantment', '{1}{U}', 'Whenever an opponent casts a spell during your turn, draw a card.');
    const mine = playTable({ battlefield: [[snare], []], hands: [[], [bolt]], libraries: [[bear], []], turn: { priority: 1 } });
    mine.cast(1, 'Test Bolt', aimAt([0]));
    expect(mine.hand(0)).toHaveLength(1);
    const theirs = playTable({ battlefield: [[], [snare]], hands: [[bolt], []], libraries: [[], [bear]] });
    theirs.cast(0, 'Test Bolt', aimAt([1]));
    expect(theirs.hand(1)).toHaveLength(0);
  });
});

describe('a creature that comes back as its other face', () => {
  it('"... transformed. If it\'s an Equipment, attach it to target creature you control"', () => {
    const axe = card('Test Axe', 'Artifact — Equipment', '', 'Equipped creature gets +2/+0.\nEquip {1}');
    const text = "When Test Raider dies, return it to the battlefield transformed under its owner's control. If it's an Equipment, attach it to target creature you control.";
    const raider = card('Test Raider', 'Creature — Human', '{1}{R}', text, '2/1', axe);
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [raider, bear]] });
    t.cast(0, 'Test Bolt', both(aimAt(['Test Raider']), (p, tt) => (p.body.k === 'targets' && p.seat === 1 ? { k: 'targets', chosen: [[{ obj: tt.sc.id('Test Bear') }]] } : undefined)));
    const back = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.name === 'Test Axe');
    expect(back).toMatchObject({ controller: 1, types: ['artifact'] });
    expect(stats(t, 'Test Bear')).toStrictEqual([4, 2]);
  });
});

describe('modes with an additional cost each, as an invented keyword explains them (CR 601.2b, 700.2)', () => {
  const text = 'Wyrmcall (Choose one and pay the additional cost. If you control a Dragon, cast it without paying the additional cost.)\n• Roar — {1} — Draw a card.\n• Flame — {3} — Test Shout deals 3 damage to any target.';
  const shout = card('Test Shout', 'Sorcery', '{R}', text);
  const dragon = card('Test Dragon', 'Creature — Dragon', '{4}{R}', 'Flying', '4/4');

  it('the chosen mode\'s cost is paid with the spell', () => {
    const cheap = playTable({ hands: [[shout], []], libraries: [[bear], []] });
    cheap.cast(0, 'Test Shout', modes(0));
    expect([cheap.hand(0).length, floating(cheap, 0)]).toStrictEqual([1, 13]);
    const dear = playTable({ hands: [[shout], []], libraries: [[bear], []] });
    dear.cast(0, 'Test Shout', both(modes(1), aimAt([1])));
    expect([dear.life(1), floating(dear, 0)]).toStrictEqual([37, 11]);
  });

  it('with the creature the keyword names, the additional cost is not paid', () => {
    const t = playTable({ hands: [[shout], []], battlefield: [[dragon], []] });
    t.cast(0, 'Test Shout', both(modes(1), aimAt([1])));
    expect([t.life(1), floating(t, 0)]).toStrictEqual([37, 14]);
  });

  it('reads as one modal spell with a cost per mode', () => {
    expect(shout.extra).toHaveLength(1);
    expect(shout.extra[0]).toMatchObject({ kind: 'spell', effect: { steps: [{ op: 'modal', min: 1, max: 1, costs: [{ mana: [{ kind: 'generic', n: 1 }] }, { mana: [{ kind: 'generic', n: 3 }] }], freeIf: { c: 'controls' } }] } });
  });
});

describe('what happened earlier this turn (the turn\'s log)', () => {
  it('"Whenever a creature dealt damage by ~ this turn dies": only its victims', () => {
    const fiend = card('Test Fiend', 'Creature — Vampire', '{2}{B}', 'Whenever a creature dealt damage by Test Fiend this turn dies, put a +1/+1 counter on Test Fiend.', '3/3');
    const t = playTable({ battlefield: [[fiend], [bear, cub]], hands: [[bolt], []] });
    t.cast(0, 'Test Bolt', aimAt(['Test Cub']));
    expect(counters(t, 'Test Fiend')).toBe(0);
    fight(t, [['Test Fiend', 1]], [['Test Bear', 'Test Fiend']]);
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(counters(t, 'Test Fiend')).toBe(1);
  });

  it('"Whenever you cast your second spell each turn": the second, not the first or third', () => {
    const scribe = card('Test Scribe', 'Creature — Human', '{1}{U}', 'Whenever you cast your second spell each turn, draw a card.', '1/3');
    const t = playTable({ battlefield: [[scribe], []], hands: [[bolt, again(bolt, 'Second Bolt'), again(bolt, 'Third Bolt')], []], libraries: [[bear, cub, ogre], []] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect(t.hand(0)).toHaveLength(2);
    t.cast(0, 'Second Bolt', aimAt([1]));
    expect(t.hand(0)).toHaveLength(2);
    t.cast(0, 'Third Bolt', aimAt([1]));
    expect(t.hand(0)).toHaveLength(1);
  });

  it('"Whenever an opponent casts their first spell each turn"', () => {
    const toll = card('Test Toll', 'Enchantment', '{1}{W}', 'Whenever an opponent casts their first spell each turn, you gain 2 life.');
    const t = playTable({ battlefield: [[], [toll]], hands: [[bolt, again(bolt, 'Second Bolt')], []] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    t.cast(0, 'Second Bolt', aimAt([1]));
    expect(t.life(1)).toBe(40 - 6 + 2);
  });

  it('"Activate only once each turn and only if a creature you control died this turn"', () => {
    const altar = card('Test Altar', 'Artifact', '{2}', '{1}: Draw a card. Activate only once each turn and only if a creature you control died this turn.');
    const t = playTable({ battlefield: [[altar, cub], []], hands: [[bolt], []], libraries: [[bear, ogre], []] });
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Altar'), ability: 0 })).toBeTypeOf('string');
    t.cast(0, 'Test Bolt', aimAt(['Test Cub']));
    t.activate(0, 'Test Altar', 0);
    expect(t.hand(0)).toHaveLength(1);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Altar'), ability: 0 })).toBeTypeOf('string');
  });

  it('"... if an opponent lost life this turn" and "if you\'ve cast a noncreature spell this turn"', () => {
    const stalker = card('Test Stalker', 'Creature — Rogue', '{1}{B}', 'When Test Stalker enters, put two +1/+1 counters on it if an opponent lost life this turn.', '1/1');
    const calm = playTable({ hands: [[stalker], []] });
    calm.cast(0, 'Test Stalker');
    expect(counters(calm, 'Test Stalker')).toBe(0);
    const hurt = playTable({ hands: [[stalker, bolt], []] });
    hurt.cast(0, 'Test Bolt', aimAt([1]));
    hurt.cast(0, 'Test Stalker');
    expect(counters(hurt, 'Test Stalker')).toBe(2);
    const mage = card('Test Mage', 'Creature — Wizard', '{1}{R}', "Whenever Test Mage attacks, it gets +2/+0 until end of turn if you've cast a noncreature spell this turn.", '1/1');
    const quiet = playTable({ battlefield: [[mage], []], hands: [[bolt], []] });
    fight(quiet, [['Test Mage', 1]]);
    expect(quiet.life(1)).toBe(39);
    const loud = playTable({ battlefield: [[mage], []], hands: [[bolt], []] });
    loud.cast(0, 'Test Bolt', aimAt([1]));
    fight(loud, [['Test Mage', 1]]);
    expect(loud.life(1)).toBe(34);
  });

  it('"At the beginning of your end step, if ~ attacked this turn, ..."', () => {
    const raider = card('Test Looter', 'Creature — Pirate', '{1}{R}', 'At the beginning of your end step, if Test Looter attacked this turn, create a Treasure token.', '2/1');
    const home = playTable({ battlefield: [[raider], []] });
    passTo(home, 'end', 0);
    expect(tokens(home, 'Treasure')).toBe(0);
    const away = playTable({ battlefield: [[raider], []] });
    fight(away, [['Test Looter', 1]]);
    passTo(away, 'end', 0);
    expect(tokens(away, 'Treasure')).toBe(1);
  });

  it('"where X is the number of creatures that died this turn"', () => {
    const dirge = card('Test Dirge', 'Sorcery', '{1}{B}', 'You gain X life, where X is the number of creatures that died this turn.');
    const t = playTable({ hands: [[dirge, bolt], []], battlefield: [[], [cub]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Cub']));
    t.cast(0, 'Test Dirge');
    expect(t.life(0)).toBe(41);
  });
});

describe('amounts and choices that follow from an event', () => {
  it('"that player discards that many cards" and "put that many +1/+1 counters on that creature"', () => {
    const maul = card('Test Mauler', 'Creature — Ogre', '{2}{B}', 'Whenever Test Mauler deals combat damage to a player, that player discards that many cards.', '2/2');
    const chief = card('Test Warchief', 'Creature — Orc', '{2}{R}', 'Whenever another creature you control deals combat damage to a player, put that many +1/+1 counters on that creature.', '1/1');
    const t = playTable({ battlefield: [[maul, chief], []], hands: [[], [bear, cub, relic]] });
    fight(t, [['Test Mauler', 1]]);
    expect(t.hand(1)).toHaveLength(1);
    expect(counters(t, 'Test Mauler')).toBe(2);
  });

  it('"You may ... If you don\'t, ...": one or the other', () => {
    const text = "Whenever Test Ferryman attacks, you may draw a card. If you don't, you gain 3 life.";
    const ferry = card('Test Ferryman', 'Creature — Spirit', '{2}{U}', text, '2/2');
    const yes = playTable({ battlefield: [[ferry], []], libraries: [[bear], []] });
    fight(yes, [['Test Ferryman', 1]], [], say(true));
    expect([yes.hand(0).length, yes.life(0)]).toStrictEqual([1, 40]);
    const no = playTable({ battlefield: [[ferry], []], libraries: [[bear], []] });
    fight(no, [['Test Ferryman', 1]], [], say(false));
    expect([no.hand(0).length, no.life(0)]).toStrictEqual([0, 43]);
  });

  it('"You may have that player discard a card": you decide, they do it', () => {
    const shove = card('Test Shove', 'Instant', '{1}{U}', "Return target creature to its owner's hand. You may have that player discard a card.");
    const t = playTable({ hands: [[shove], [relic]], battlefield: [[], [bear]] });
    t.cast(0, 'Test Shove', both(aimAt(['Test Bear']), say(true)));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([0]);
    expect(t.hand(1)).toHaveLength(1);
  });

  it('"Discard your hand, then draw three cards"', () => {
    const wheel = card('Test Wheel', 'Sorcery', '{2}{R}', 'Discard your hand, then draw three cards.');
    const t = playTable({ hands: [[wheel, bear, cub], []], libraries: [[ogre, relic, drake], []] });
    t.cast(0, 'Test Wheel');
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Test Drake', 'Test Ogre', 'Test Relic']);
  });

  it('"{2}: Sacrifice ~: ..." with two colons is one cost', () => {
    const idol = card('Test Idol', 'Artifact', '{1}', '{2}: Sacrifice Test Idol: Test Idol deals 2 damage to any target.');
    const t = playTable({ battlefield: [[idol], []] });
    t.activate(0, 'Test Idol', 0, aimAt([1]));
    expect([t.life(1), t.sc.find('Test Idol').zone, floating(t, 0)]).toStrictEqual([38, 'graveyard', 13]);
  });
});

describe('looking at the top of a library (CR 701.16a)', () => {
  it('"You may reveal a creature card from among them": only the card taken is shown to the others', () => {
    const dowse = card('Test Dowse', 'Sorcery', '{1}{G}', 'Look at the top three cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.');
    const t = playTable({ hands: [[dowse], []], libraries: [[relic, bear, bolt], []], shuffle: false, draw: 0 });
    const events = t.cast(0, 'Test Dowse', (p, tt) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => tt.names([id])[0] === 'Test Bear') } : undefined));
    expect(t.names(t.hand(0))).toStrictEqual(['Test Bear']);
    const shown = events.filter((ev) => ev.e.k === 'reveal' && ev.vis === 'public').flatMap((ev) => (ev.e.k === 'reveal' ? ev.e.objs : []));
    expect(shown).toStrictEqual(t.hand(0));
  });

  it('"Reveal any number of Bear cards from among them and put them into your hand"', () => {
    const muster = card('Test Muster', 'Sorcery', '{2}{G}', 'Look at the top four cards of your library. Reveal any number of Bear cards from among them and put them into your hand. Put the rest on the bottom of your library in any order.');
    const t = playTable({ hands: [[muster], []], libraries: [[relic, bear, cub, bolt], []], shuffle: false, draw: 0 });
    t.cast(0, 'Test Muster', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [...p.body.from] } : undefined));
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Test Bear', 'Test Cub']);
  });
});

describe('stun counters (CR 122.1d)', () => {
  it('a stunned permanent loses a counter instead of untapping', () => {
    const net = card('Test Net', 'Instant', '{U}', 'Tap target creature and put a stun counter on it.');
    const deck = [cub, ogre, relic, drake];
    const t = playTable({ hands: [[net], []], battlefield: [[], [bear]], libraries: [deck, deck.map((c, i) => again(c, 'Their Card ' + i))] });
    t.cast(0, 'Test Net', aimAt(['Test Bear']));
    expect([t.sc.find('Test Bear').status.tapped, counters(t, 'Test Bear', 'stun')]).toStrictEqual([true, 1]);
    passTo(t, 'upkeep', 1);
    expect([t.sc.find('Test Bear').status.tapped, counters(t, 'Test Bear', 'stun')]).toStrictEqual([true, 0]);
    passTo(t, 'upkeep', 0);
    passTo(t, 'upkeep', 1);
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
  });

  it('"can\'t be blocked except by two or more creatures" is menace (CR 702.111b)', () => {
    const sharks = card('Test Sharks', 'Sorcery', '{3}{U}', 'Create two 2/2 blue Shark creature tokens with "This creature can\'t be blocked except by two or more creatures."');
    expect(sharks.extra[0]).toMatchObject({ effect: { steps: [{ op: 'token', spec: { abilities: [{ kind: 'keyword', kw: 'menace' }] } }] } });
  });
});

describe('keyword actions a group invents and explains in reminder text (CR 207.2a)', () => {
  const pool = (): CardSpec[] => {
    const cards = [
      { name: 'Test Scout', typeLine: 'Creature — Human', manaCost: '{1}{W}', pt: '1/1', text: 'When Test Scout enters, muster. (Draw a card, then discard a card. If you discard a nonland card this way, create a 1/1 white Soldier creature token.)' },
      { name: 'Test Sergeant', typeLine: 'Creature — Human', manaCost: '{2}{W}', pt: '2/2', text: 'Whenever Test Sergeant attacks, muster.' },
      { name: 'Test Thief', typeLine: 'Creature — Rogue', manaCost: '{1}{U}', pt: '1/2', text: 'Whenever Test Thief attacks, you may rummage. (To rummage, draw a card and then discard. If a nonland card was discarded this way, create a Treasure token.),\n{2}: Rummage twice.' },
    ];
    return poolOf(cards);
  };

  it('the word means its explanation, on the card that explains it and on the others', () => {
    const [scout, sergeant] = pool() as [CardSpec, CardSpec, CardSpec];
    expect([...readings(scout), ...readings(sergeant)]).toStrictEqual(['understood', 'understood']);
    // A nonland card discarded: a token. A land discarded: none.
    const t = playTable({ hands: [[scout, bear], []], libraries: [[basic('Forest')], []] });
    t.cast(0, 'Test Scout', (p, tt) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => tt.names([id])[0] === 'Test Bear') } : undefined));
    expect([tokens(t, 'Soldier'), t.names(t.hand(0))]).toStrictEqual([1, ['Forest']]);
    const land = playTable({ battlefield: [[sergeant], []], hands: [[basic('Island')], []], libraries: [[basic('Forest')], []] });
    fight(land, [['Test Sergeant', 1]]);
    expect([tokens(land, 'Soldier'), land.hand(0).length]).toStrictEqual([0, 1]);
  });

  it('"rummage twice" does it twice, and "you may rummage" asks first', () => {
    const thief = pool()[2] as CardSpec;
    expect(readings(thief)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ battlefield: [[thief], []], hands: [[bear, cub], []], libraries: [[ogre, relic], []], shuffle: false, draw: 0 });
    t.activate(0, 'Test Thief', abilityOf(t, 'Test Thief'));
    expect([tokens(t, 'Treasure'), t.hand(0).length]).toStrictEqual([2, 2]);
  });
});

describe('one object, two things said of it', () => {
  it('"Target creature can\'t be blocked this turn and gains lifelink until end of turn"', () => {
    const veil = card('Test Veil', 'Instant', '{1}{U}', "Target creature can't be blocked this turn and gains lifelink until end of turn.");
    const t = playTable({ hands: [[veil], []], battlefield: [[bear], [ogre]] });
    t.cast(0, 'Test Veil', aimAt(['Test Bear']));
    fight(t, [['Test Bear', 1]]);
    expect([t.life(1), t.life(0)]).toStrictEqual([38, 42]);
  });
});

describe('Sagas (CR 714)', () => {
  const tale = card('Test Tale', 'Enchantment — Saga', '{1}{G}', [
    '(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)',
    'I — Create a 1/1 green Saproling creature token.',
    'II, III — You gain 2 life.',
  ].join('\n'));

  it('reads each chapter and writes it back', () => {
    expect(readings(tale)).toStrictEqual(['understood', 'understood']);
    expect(compileText('II, III — You gain 2 life.')[0]).toMatchObject({ kind: 'triggered', when: { ev: 'chapter', chapters: [2, 3] } });
  });

  it('enters with a lore counter, gets one each precombat main phase, and is sacrificed after the last chapter', () => {
    const t = playTable({ hands: [[tale], []], libraries: [[bear, bear, bear, bear], [bear, bear, bear, bear]] });
    t.cast(0, 'Test Tale');
    expect([tokens(t, 'Saproling'), t.life(0), tokens(t, 'Test Tale') === 1]).toStrictEqual([1, 40, true]);
    passTo(t, 'end', 1);
    passTo(t, 'main1', 0);
    t.settle();
    expect([t.life(0), tokens(t, 'Test Tale') === 1]).toStrictEqual([42, true]);
    passTo(t, 'end', 1);
    passTo(t, 'main1', 0);
    t.settle();
    expect([t.life(0), tokens(t, 'Test Tale') === 1, t.names(t.sc.state.zones.graveyard[0] ?? [])]).toStrictEqual([44, false, ['Test Tale']]);
  });

  it('a land Saga: "~ gains "{T}: Add {G}."" lasts, and mana kept until end of turn outlives the step', () => {
    const grove = card('Test Grove', 'Enchantment Land — Saga', '', [
      'I — Test Grove gains "{T}: Add {G} or {W}." and becomes tapped.',
      "III — Add {G} or {W}. You don't lose this mana until the end of the current turn.",
    ].join('\n'));
    expect(readings(grove)).toStrictEqual(['understood', 'understood']);
    card('Test Battery', 'Artifact', '{1}', "{T}: Add {G}. You don't lose this mana until end of turn.");
    const deck = [bear, bear, bear, bear, bear];
    const t = playTable({ battlefield: [[grove], []], libraries: [deck, deck] });
    passTo(t, 'end', 1);
    passTo(t, 'main1', 0);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Grove'));
    expect([d.abilities.some((a) => a.ir.kind === 'activated'), t.sc.state.objects[t.sc.id('Test Grove')]?.status.tapped, d.counters.lore]).toStrictEqual([true, true, 1]);
    passTo(t, 'end', 1);
    passTo(t, 'main1', 0);
    passTo(t, 'end', 1);
    passTo(t, 'main1', 0);
    expect([tokens(t, 'Test Grove'), t.sc.state.players[0]?.pool.map((u) => u.type)]).toStrictEqual([0, ['G']]);
    passTo(t, 'beginCombat', 0);
    expect(t.sc.state.players[0]?.pool.length).toBe(1);
    passTo(t, 'upkeep', 1);
    expect(t.sc.state.players[0]?.pool.length).toBe(0);
  });
});

describe('small wordings: counters off, evasion, types added, tokens for a target player', () => {
  it('"Remove all -1/-1 counters from target creature" and "remove all counters from ~"', () => {
    const balm = card('Test Balm', 'Instant', '{W}', 'Remove all -1/-1 counters from target creature.');
    const husk = card('Test Husk', 'Creature — Golem', '{3}', '{1}: Remove all counters from Test Husk.', '4/4');
    const t = playTable({ hands: [[balm], []], battlefield: [[bear, husk], []] });
    const bearObj = t.sc.state.objects[t.sc.id('Test Bear')];
    const huskObj = t.sc.state.objects[t.sc.id('Test Husk')];
    if (!bearObj || !huskObj) throw new Error('missing');
    bearObj.counters = { '-1/-1': 1, charge: 2 };
    huskObj.counters = { charge: 2, stun: 1 };
    t.cast(0, 'Test Balm', aimAt(['Test Bear']));
    t.activate(0, 'Test Husk', abilityOf(t, 'Test Husk'));
    expect([t.sc.state.objects[t.sc.id('Test Bear')]?.counters, t.sc.state.objects[t.sc.id('Test Husk')]?.counters]).toStrictEqual([{ charge: 2 }, {}]);
  });

  it('"can\'t be blocked except by creatures with flying", "deals 1 damage to each creature without flying"', () => {
    const glider = card('Test Glider', 'Creature — Bird', '{1}{U}', "Test Glider can't be blocked except by creatures with flying.", '1/1');
    const hawk = card('Test Hawk', 'Creature — Bird', '{1}{W}', 'Flying', '1/1');
    const t = playTable({ battlefield: [[glider], [bear, hawk]] });
    expect(() => fight(t, [['Test Glider', 1]], [['Test Bear', 'Test Glider']])).toThrow(/cannot block/);
    const air = playTable({ battlefield: [[glider], [bear, hawk]] });
    fight(air, [['Test Glider', 1]], [['Test Hawk', 'Test Glider']]);
    expect(air.life(1)).toBe(40);
    const quake = card('Test Quake', 'Sorcery', '{R}', 'Test Quake deals 3 damage to each creature without flying.');
    const q = playTable({ hands: [[quake], []], battlefield: [[bear], [hawk]] });
    q.cast(0, 'Test Quake');
    expect([tokens(q, 'Test Bear'), tokens(q, 'Test Hawk')]).toStrictEqual([0, 1]);
  });

  it('"is a Wizard in addition to its other types", "is green in addition to its other colors", "as long as it has a counter on it"', () => {
    const hat = card('Test Hat', 'Enchantment — Aura', '{U}', 'Enchant creature\nEnchanted creature gets +1/+1 and is a Wizard in addition to its other types.');
    card('Test Cap', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1 and is a Wizard in addition to its other types.\nEquip {1}');
    const moss = card('Test Moss', 'Enchantment — Aura', '{G}', 'Enchant creature\nEnchanted creature gets +1/+1 and is green in addition to its other colors.');
    const duel = card('Test Duelist', 'Creature — Human', '{1}{R}', 'Test Duelist has first strike as long as it has a +1/+1 counter on it.', '2/2');
    const t = playTable({ hands: [[moss, hat], []], battlefield: [[bear, duel], []] });
    t.cast(0, 'Test Hat', aimAt(['Test Duelist']));
    t.cast(0, 'Test Moss', aimAt(['Test Duelist']));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Duelist'));
    expect([d.subtypes.includes('Wizard'), d.subtypes.includes('Human'), d.colors, d.power, d.keywords.includes('firstStrike')]).toStrictEqual([true, true, ['R', 'G'], 4, false]);
    const obj = t.sc.state.objects[t.sc.id('Test Duelist')];
    if (obj) obj.counters = { '+1/+1': 1 };
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Duelist')).keywords.includes('firstStrike')).toBe(true);
  });

  it('"Target opponent creates a Treasure token": theirs, and the player is a target', () => {
    const gift = card('Test Gift', 'Sorcery', '{G}', 'Target opponent creates a Treasure token.');
    const t = playTable({ hands: [[gift], []] });
    t.cast(0, 'Test Gift', aimAt([1]));
    expect([tokens(t, 'Treasure', 1), tokens(t, 'Treasure', 0)]).toStrictEqual([1, 0]);
  });

  it('proliferate: the chosen permanents get one more of each kind of counter (CR 701.34)', () => {
    const tide = card('Test Tide', 'Sorcery', '{U}', 'Proliferate.');
    const t = playTable({ hands: [[tide], []], battlefield: [[bear], [ogre]] });
    for (const name of ['Test Bear', 'Test Ogre']) { const o = t.sc.state.objects[t.sc.id(name)]; if (o) o.counters = { '+1/+1': 1, charge: 2 }; }
    t.cast(0, 'Test Tide', (p, tt) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [tt.sc.id('Test Bear')] } : undefined));
    expect([t.sc.state.objects[t.sc.id('Test Bear')]?.counters, t.sc.state.objects[t.sc.id('Test Ogre')]?.counters]).toStrictEqual([{ '+1/+1': 2, charge: 3 }, { '+1/+1': 1, charge: 2 }]);
  });
});

describe('prevention for a turn (CR 615.1)', () => {
  it('"Prevent all combat damage that would be dealt this turn"', () => {
    const fog = card('Test Fog', 'Instant', '{G}', 'Prevent all combat damage that would be dealt this turn.');
    const t = playTable({ hands: [[fog], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Fog');
    fight(t, [['Test Bear', 1]]);
    expect(t.life(1)).toBe(40);
    // Not combat damage, and not the next turn.
    const bolt = card('Test Spark', 'Instant', '{R}', 'Test Spark deals 2 damage to any target.');
    const s = playTable({ hands: [[fog, bolt], []] });
    s.cast(0, 'Test Fog');
    s.cast(0, 'Test Spark', aimAt([1]));
    expect(s.life(1)).toBe(38);
  });

  it('"... to and dealt by target creature this turn", "... this turn to target creature", "... by target creature"', () => {
    const hold = card('Test Hold', 'Instant', '{W}', 'Prevent all combat damage that would be dealt to and dealt by target creature this turn.');
    const ward = card('Test Guard', 'Instant', '{W}', 'Prevent all damage that would be dealt this turn to target creature you control.');
    card('Test Muzzle', 'Instant', '{W}', 'Prevent all combat damage that would be dealt this turn by target attacking creature.');
    const t = playTable({ hands: [[hold], []], battlefield: [[bear], [ogre]] });
    t.cast(0, 'Test Hold', aimAt(['Test Bear']));
    fight(t, [['Test Bear', 1]], [['Test Ogre', 'Test Bear']]);
    expect([tokens(t, 'Test Bear'), tokens(t, 'Test Ogre'), t.sc.state.objects[t.sc.id('Test Ogre')]?.damage]).toStrictEqual([1, 1, 0]);
    const bolt = card('Test Flare', 'Instant', '{R}', 'Test Flare deals 3 damage to target creature.');
    const g = playTable({ hands: [[ward, bolt], []], battlefield: [[bear], []] });
    g.cast(0, 'Test Guard', aimAt(['Test Bear']));
    g.cast(0, 'Test Flare', aimAt(['Test Bear']));
    expect(tokens(g, 'Test Bear')).toBe(1);
  });
});

describe('coin flips (CR 705) and milling triggers', () => {
  it('"Flip a coin. If you win the flip, ... If you lose the flip, ...": one of the two happens, by the seeded generator', () => {
    const gambler = card('Test Gambler', 'Creature — Human', '{1}{R}', '{1}: Flip a coin. If you win the flip, you gain 3 life. If you lose the flip, you lose 1 life.', '1/1');
    card('Test Tosser', 'Creature — Human', '{1}{R}', 'When Test Tosser enters, flip a coin. If you win the flip, create two Food tokens.', '1/1');
    const seen = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const t = playTable({ battlefield: [[gambler], []], seed });
      const ev = t.activate(0, 'Test Gambler', abilityOf(t, 'Test Gambler'));
      const coin = ev.find((e) => e.e.k === 'coin');
      if (!coin || coin.e.k !== 'coin') throw new Error('no coin');
      expect(t.life(0)).toBe(coin.e.won ? 43 : 39);
      seen.add(t.life(0));
    }
    expect([...seen].sort()).toStrictEqual([39, 43]);
  });

  it('"Whenever you mill one or more land cards": once for the cards milled together, and only for that kind', () => {
    const digger = card('Test Digger', 'Creature — Dwarf', '{1}{B}', 'Whenever you mill one or more land cards, you gain 2 life.\n{1}: Mill three cards.', '1/1');
    const t = playTable({ battlefield: [[digger], []], libraries: [[basic('Swamp'), basic('Swamp'), bear, ogre, ogre, ogre], []], shuffle: false, draw: 0 });
    t.activate(0, 'Test Digger', abilityOf(t, 'Test Digger'));
    const first = t.life(0);
    t.activate(0, 'Test Digger', abilityOf(t, 'Test Digger'));
    expect([first, t.life(0)].sort()).toStrictEqual([42, 42]);
  });
});

describe('an override of a line that holds two abilities', () => {
  it('replaces the whole line once', () => {
    const card = { name: 'Test Court', typeLine: 'Land', mainType: 'Land', manaCost: '', cmc: 0, printings: [], text: '{T}: Add {G} or {W}. Test Court enters the battlefield tapped unless you control a creature with a toughness 5 or greater.' } as unknown as Card;
    const plain = compileCards([card])[0]?.faces[0]?.abilities ?? [];
    // The second sentence is not read, so the printed line is one text again, left to the players whole.
    expect(plain.map((a) => [a.kind, a.conf])).toStrictEqual([['activated', 'none']]);
    const over = { version: 1 as const, cards: { 'Test Court': { lines: { 1: { as: '{T}: Add {G} or {W}. ~ enters tapped unless you control a creature with toughness 5 or greater.' } } } } };
    const fixed = compileCards([card], over)[0]?.faces[0]?.abilities ?? [];
    expect(fixed.map((a) => [a.kind, a.conf])).toStrictEqual([['activated', 'understood'], ['replacement', 'understood']]);
  });
});
