// Cloak, meld, up to X targets, modes that copy their spell and words of power: invented cards
// written as text, compiled, and carried out by engine.apply.
import { describe, expect, it } from 'vitest';
import type { Card } from '@proxytable/shared';
import { activateProblem } from './casting.js';
import { chars } from './characteristics.js';
import type { AbilityIR } from './ir.js';
import { compileCard, compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { quantity } from './triggers.js';
import { eventsFor, viewFor } from './view.js';

const understood = (c: CardSpec, text: string): CardSpec => {
  expect(readings(c), text).toStrictEqual(readings(c).map(() => 'understood'));
  if (text !== '') expect(c.extra.length, text).toBeGreaterThan(0);
  return c;
};
const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => understood(written(name, type, cost, text, pt === undefined ? {} : { pt }), text);
/** The same, read in a pool that has cards of these names. */
const among = (names: string[], c: CardSpec): CardSpec => understood({ ...c, extra: compileCard({ ...c.card, cmc: 0, printings: [] } as unknown as Card, null, { names }).faces[0]?.abilities ?? [] }, c.card.text);
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const drake = card('Test Drake', 'Creature — Dragon', '{2}{R}', '', '4/4');
const relic = card('Test Relic', 'Artifact', '{1}', '');
const bolt = card('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target creature.');
const murder = card('Test Murder', 'Instant', '{B}', 'Destroy target permanent.');
const filler = Array.from({ length: 10 }, (_, i) => again(bear, 'Filler ' + i));
const on = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const mode = (i: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);
const raw = (texts: string, opts: object = {}): string[] => compileText(texts, opts).map((a: AbilityIR) => a.conf);

describe('cloak (CR 701.58)', () => {
  const hide = card('Test Hide', 'Sorcery', '{B}', "Cloak the top card of target player's library.");
  const cloaked = (top: CardSpec, more: CardSpec[] = []): PlayTable => {
    const t = playTable({ battlefield: [[], []], hands: [[hide], [bolt, ...more]], libraries: [filler, [top, ...filler]] });
    // The library's first card is its top or its bottom, whichever way the table lays it out.
    const lib = t.sc.state.zones.library[1] as string[];
    const at = lib.indexOf(t.sc.id(top.card.name));
    lib.push(...lib.splice(at, 1));
    t.cast(0, 'Test Hide', aimAt([1]));
    return t;
  };
  const only = (t: PlayTable): string => t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.status.faceDown) as string;

  it('is a nameless 2/2 with ward {2} that only its controller can tell', () => {
    const t = cloaked(drake);
    const id = only(t);
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.power, d.toughness, d.types, d.controller, d.owner, d.keywords]).toStrictEqual(['', 2, 2, ['creature'], 0, 1, ['ward']]);
    const seen = (seat: number | null) => viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((o) => o.id === id);
    expect([seen(0)?.def?.name, seen(1)?.def, seen(null)?.def]).toStrictEqual(['Test Drake', null, null]);
    expect([seen(1)?.rules, JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Drake')]).toStrictEqual([null, false]);
    expect(eventsFor(t.sc.state, t.sc.lib, 1, t.sc.state.events ?? []).some((e) => JSON.stringify(e).includes('Test Drake'))).toBe(false);
  });

  it('a creature card is turned up for its mana cost, without the stack', () => {
    const t = cloaked(drake);
    const id = only(t);
    t.d.act(0, { t: 'activate', obj: id, ability: 1 });
    while (t.sc.state.pending) t.settle();
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.power, d.keywords, t.sc.state.zones.stack.length]).toStrictEqual(['Test Drake', 4, [], 0]);
    // It was shown to everyone, which the server takes as final: no undo.
    expect(t.sc.state.events.some((e) => e.e.k === 'reveal' && e.e.to === 'all' && e.e.objs.includes(id))).toBe(true);
  });

  it('its enters trigger and static ability do not work face down, and turning it up is no entering (CR 708.3, 708.8)', () => {
    const chief = card('Test Chief', 'Creature \u{2014} Bear', '{2}', 'When Test Chief enters, you gain 5 life.\nCreatures you control get +1/+1.', '3/3');
    const t = cloaked(chief);
    const id = only(t);
    const power = () => chars(t.sc.state, t.sc.lib, id).power;
    expect([t.life(0), t.life(1), power()]).toStrictEqual([40, 40, 2]);
    t.d.act(0, { t: 'activate', obj: id, ability: 1 });
    while (t.sc.state.pending) t.settle();
    t.settle();
    expect([t.life(0), t.life(1), power()]).toStrictEqual([40, 40, 4]);
  });

  it('another card cannot be turned up, and enters as nothing but a 2/2', () => {
    const slow = card('Test Slow Relic', 'Artifact', '{1}', 'Test Slow Relic enters tapped.');
    const t = cloaked(slow);
    const id = only(t);
    expect(t.sc.state.objects[id]?.status.tapped).toBe(false);
    expect(chars(t.sc.state, t.sc.lib, id).abilities.some((a) => a.ir.kind === 'activated')).toBe(false);
  });

  it('comes from a trigger about the creature damaged, with its target chosen then', () => {
    const mask = card('Test Mask', 'Artifact', '{1}', "{T}: Target Dragon you control deals damage equal to its power to target creature. When that creature dies this turn, cloak the top card of target player's library.");
    const t = playTable({ battlefield: [[mask, drake], [bear]], libraries: [filler, filler] });
    t.activate(0, 'Test Mask', 0, (p, x) => (p.body.k !== 'targets' ? undefined : p.body.reqs.length === 2 ? aimAt(['Test Drake'], ['Test Bear'])(p, x) : aimAt([1])(p, x)));
    const d = chars(t.sc.state, t.sc.lib, only(t));
    expect([d.owner, d.controller]).toStrictEqual([1, 0]);
  });
});

describe('meld (CR 701.42, 712.4)', () => {
  const NAMES = ['Vane 1', 'Orrin 1', 'Test Crown 1'];
  const back: CardSpec = card('Test Crown 2', 'Legendary Artifact', '', 'Hexproof\nTest Crown enters tapped.');
  const crown = (): CardSpec => {
    const c = written('Test Crown 1', 'Artifact', '{1}', 'At the beginning of your end step, if you both own and control Vane, Orrin, and this artifact, exile them, then meld them into Test Crown.', { back });
    return among(NAMES, c);
  };
  const end = (t: PlayTable): void => { t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } }); t.settle(); };
  const vane = again(relic, 'Vane 1');
  const orrin = again(relic, 'Orrin 1');

  it('all of them leave and one permanent comes back with its other side up; they leave together (CR 712.21)', () => {
    const t = playTable({ battlefield: [[crown(), vane, orrin]], hands: [[murder]] });
    end(t);
    expect([on(t), t.sc.find('Test Crown 2').status.tapped, t.names(t.sc.state.zones.exile).sort()]).toStrictEqual([['Test Crown 2'], true, ['Orrin 1', 'Vane 1']]);
    t.cast(0, 'Test Murder', aimAt(['Test Crown 2']));
    expect([t.names(t.sc.state.zones.graveyard[0] ?? []).sort(), t.sc.state.zones.exile.length]).toStrictEqual([['Orrin 1', 'Test Crown 1', 'Test Murder', 'Vane 1'], 0]);
  });

  it('nothing happens with one of them missing, or owned by somebody else', () => {
    for (const mine of [[crown(), vane], [crown(), vane, placed(orrin, { controller: 1 } as never)]]) {
      const t = playTable({ battlefield: [mine] });
      end(t);
      expect(on(t)).toContain('Test Crown 1');
    }
  });

  it('is left to the players where no such condition says who "them" are', () => {
    expect(raw('When ~ enters, exile them, then meld them into ~.')).toStrictEqual(['none']);
  });
});

describe('up to X targets (CR 601.2c, 603.3d)', () => {
  const tutor = card('Test Tutor', 'Creature — Wizard', '{U}', "At the beginning of your end step, put a +1/+1 counter on each of up to X target creatures, where X is the number of cards you've drawn this turn minus 1.", '1/1');
  const deep = card('Test Deep Thought', 'Sorcery', '{U}', 'Draw three cards.');
  const go = (cast: boolean, choose?: Chooser): PlayTable => {
    const t = playTable({ battlefield: [[tutor, bear, drake]], hands: [[deep]], libraries: [filler] });
    if (cast) t.cast(0, 'Test Deep Thought');
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    t.settle(choose);
    return t;
  };
  it('as many as X is when the ability goes on the stack', () => {
    const t = go(true, aimAt(['Test Bear', 'Test Drake']));
    const req = t.asked.map((p) => p.body).find((b) => b.k === 'targets');
    expect(req?.k === 'targets' ? [req.reqs[0]?.min, req.reqs[0]?.max] : null).toStrictEqual([0, 2]);
    expect([of(t, 'Test Bear').power, of(t, 'Test Drake').power, of(t, 'Test Tutor').power]).toStrictEqual([3, 5, 1]);
  });
  it('asks nobody when X is 0 or less', () => {
    const t = go(false);
    expect(t.asked.filter((p) => p.body.k === 'targets')).toStrictEqual([]);
    expect(of(t, 'Test Bear').power).toBe(2);
  });
  it('takes the X a spell was cast with', () => {
    const rally = card('Test Rally', 'Sorcery', '{X}{G}', 'Put a +1/+1 counter on each of up to X target creatures.');
    const t = playTable({ battlefield: [[bear, drake]], hands: [[rally]] });
    t.cast(0, 'Test Rally', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['Test Bear', 'Test Drake'])));
    expect([of(t, 'Test Bear').power, of(t, 'Test Drake').power]).toStrictEqual([3, 5]);
  });
});

describe('modes that copy their spell, and words of power (CR 601.2b, 700.2, 707.10)', () => {
  const rime = card('Test Rime', 'Sorcery — Shout', '{R}', 'Choose one and pay the additional cost. If you control a Dragon, cast it without paying the additional cost.\n'
    + "• Rime — {0} — Test Rime deals 1 damage to each opponent.\n• Rime Tor — {1} — When you cast this spell, copy it. Test Rime deals 1 damage to each opponent.\n"
    + '• Rime Tor Vael — {3} — When you cast this spell, copy it twice. Test Rime deals 1 damage to each opponent.');
  const wall = card('Test Wall', 'Artifact', '{3}', 'Whenever you cast a Shout spell, put a +1/+1 counter on target creature you control for each word of power used to cast it.');
  it('copies are made by the mode that says so, and copies make no copies', () => {
    for (const i of [0, 1, 2]) {
      const t = playTable({ battlefield: [[drake]], hands: [[rime]] });
      const before = t.life(1);
      t.cast(0, 'Test Rime', mode(i));
      expect(before - t.life(1), 'mode ' + i).toBe(i + 1);
    }
  });
  it('counts the words in the name of the mode chosen, for each spell that is cast', () => {
    for (const i of [0, 1, 2]) {
      const t = playTable({ battlefield: [[wall, drake]], hands: [[rime]] });
      t.cast(0, 'Test Rime', mode(i));
      expect(t.sc.find('Test Drake').counters['+1/+1'], 'mode ' + i).toBe(i + 1);
    }
  });
  it('is read only where a spell was cast', () => {
    expect(raw('When ~ enters, put a +1/+1 counter on ~ for each word of power used to cast it.')).toStrictEqual(['none']);
  });
});

describe('cards named that are not in the deck (CR 201.2)', () => {
  it('an emblem makes spells of that name cheaper', () => {
    const page = among(['Test Drake'], written('Lost Page', 'Creature — Human', '{W}', 'When Lost Page dies, you get an emblem with "Spells you cast named Test Drake cost {2} less to cast."', { pt: '1/1' }));
    const t = playTable({ pools: ['BR', ''], battlefield: [[page]], hands: [[murder, drake]] });
    t.cast(0, 'Test Murder', aimAt(['Lost Page']));
    t.cast(0, 'Test Drake');
    expect(on(t)).toContain('Test Drake');
  });
  it('a name nobody knows is still not guessed', () => {
    expect(raw('Search your library for a card named Nobody Here, reveal it, put it into your hand, then shuffle.', { isSpell: true })).toStrictEqual(['none']);
  });
});

describe('a condition at the end of what "otherwise" does (CR 608.2c)', () => {
  const seer = card('Test Seer', 'Creature — Dragon', '{G}', "When Test Seer enters, reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put that card into your hand, then draw a card if you control another Dragon.", '2/3');
  // (With only "and" before it the sentence is by hand: text/reviewReader.test.ts.)
  it('is said of the last instruction alone, after a comma or "then"', () => {
    for (const [other, land, hand] of [[true, false, 2], [false, false, 1], [true, true, 0]] as const) {
      const top = land ? Array.from({ length: 5 }, (_, i) => basic('Forest', 'Forest ' + i)) : filler;
      const t = playTable({ battlefield: [other ? [drake] : [relic]], hands: [[seer]], libraries: [top] });
      t.cast(0, 'Test Seer');
      expect([t.hand(0).length, on(t).some((n) => n.startsWith('Forest'))]).toStrictEqual([hand, land]);
    }
  });
});

describe('the cards of a melded permanent (CR 712.21)', () => {
  const back = card('Test Crown 2', 'Legendary Artifact', '', '');
  const crown = among(['Vane 1', 'Test Crown 1'], written('Test Crown 1', 'Artifact', '{1}', 'At the beginning of your end step, if you both own and control Vane and this artifact, exile them, then meld them into Test Crown.', { back }));
  const jail = card('Test Jail', 'Enchantment', '{W}', 'When Test Jail enters, exile target artifact until Test Jail leaves the battlefield.');
  const melded = (): PlayTable => {
    const t = playTable({ battlefield: [[crown, again(relic, 'Vane 1')]], hands: [[jail, murder]] });
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    t.settle();
    expect(on(t)).toStrictEqual(['Test Crown 2']);
    return t;
  };
  const move = (t: PlayTable, name: string, to: 'graveyard' | 'exile'): void => { t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id(name), to, pos: 'top', controller: null, tapped: false } }); };

  it('are all exiled until the source leaves, and all come back front face up', () => {
    const t = melded();
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'main1', active: 0 } });
    t.cast(0, 'Test Jail', aimAt(['Test Crown 2']));
    expect(on(t)).toStrictEqual(['Test Jail']);
    t.cast(0, 'Test Murder', aimAt(['Test Jail']));
    expect(on(t).sort()).toStrictEqual(['Test Crown 1', 'Vane 1']);
  });

  it('do not go along when they were moved meanwhile: they are other objects (CR 400.7)', () => {
    const t = melded();
    move(t, 'Vane 1', 'graveyard');
    move(t, 'Vane 1', 'exile');
    move(t, 'Test Crown 2', 'graveyard');
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Vane 1']);
  });
});

describe('a token with the name of a piece (CR 701.42c)', () => {
  it('is exiled with the others, and nothing melds', () => {
    const back = card('Test Crown 2', 'Legendary Artifact', '', '');
    const crown = among(['Vane', 'Test Crown 1'], written('Test Crown 1', 'Artifact', '{1}', 'At the beginning of your end step, if you both own and control Vane and this artifact, exile them, then meld them into Test Crown.', { back }));
    const maker = card('Test Maker', 'Sorcery', '{W}', 'Create a 1/1 colorless Construct artifact creature token named Vane.');
    const t = playTable({ battlefield: [[crown]], hands: [[maker]] });
    t.cast(0, 'Test Maker');
    expect(on(t).sort()).toStrictEqual(['Test Crown 1', 'Vane']);
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    t.settle();
    expect([on(t), t.names(t.sc.state.zones.exile)]).toStrictEqual([[], ['Test Crown 1']]);
  });
});

describe('a meld that is stopped (CR 614.17a)', () => {
  it('leaves the cards in exile as they were', () => {
    const back = card('Test Crown 2', 'Legendary Artifact', '', '');
    const crown = among(['Vane 1', 'Test Crown 1'], written('Test Crown 1', 'Artifact', '{1}', 'At the beginning of your end step, if you both own and control Vane and this artifact, exile them, then meld them into Test Crown.', { back }));
    const lock = card('Test Lock', 'Enchantment', '{W}', "Artifacts your opponents control can't enter the battlefield from exile.");
    const t = playTable({ battlefield: [[crown, again(relic, 'Vane 1')], [lock]] });
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    t.settle();
    expect([on(t), t.names(t.sc.state.zones.exile).sort()]).toStrictEqual([['Test Lock'], ['Test Crown 1', 'Vane 1']]);
  });
});

describe('a meld under a second condition', () => {
  it('still takes every piece along', () => {
    const back = card('Test Crown 2', 'Legendary Artifact', '', '');
    const crown = among(['Vane 1', 'Test Crown 1'], written('Test Crown 1', 'Artifact', '{1}', 'At the beginning of your end step, if you both own and control Vane and this artifact, if you control a Dragon, exile them, then meld them into Test Crown.', { back }));
    const t = playTable({ battlefield: [[crown, again(relic, 'Vane 1'), drake]] });
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    t.settle();
    expect([on(t).sort(), t.names(t.sc.state.zones.exile)]).toStrictEqual([['Test Crown 2', 'Test Drake'], ['Vane 1']]);
  });
  it('stays by hand when only another condition stands before it', () => {
    expect(raw('When ~ enters, if you control a Dragon, exile them, then meld them into ~.')).toStrictEqual(['none']);
  });
});

describe('a cloaked creature that loses its abilities (CR 613.1f)', () => {
  it('loses ward and can still be turned up', () => {
    const hide = card('Test Hide', 'Sorcery', '{B}', 'Cloak the top card of your library.');
    const blank = card('Test Blank', 'Enchantment', '{U}', 'All creatures lose all abilities.');
    const t = playTable({ battlefield: [[blank]], hands: [[hide]], libraries: [Array.from({ length: 5 }, (_, i) => again(drake, 'Drake ' + i))] });
    t.cast(0, 'Test Hide');
    const id = t.sc.state.zones.battlefield.find((x) => t.sc.state.objects[x]?.status.faceDown) as string;
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.keywords, d.abilities.map((a) => a.ir.kind)]).toStrictEqual([[], ['activated']]);
  });
});

describe('turning up a creature card by its mana cost', () => {
  it('{0} is a cost, no mana cost is none', () => {
    const hide = card('Test Hide', 'Sorcery', '{B}', 'Cloak the top card of your library.');
    for (const [cost, can] of [['{0}', true], ['', false]] as const) {
      const mite = card('Test Mite', 'Artifact Creature — Construct', cost, '', '1/1');
      const t = playTable({ battlefield: [[]], hands: [[hide]], libraries: [Array.from({ length: 5 }, (_, i) => again(mite, 'Mite ' + i))] });
      t.cast(0, 'Test Hide');
      const id = t.sc.state.zones.battlefield[0] as string;
      expect(chars(t.sc.state, t.sc.lib, id).abilities.some((a) => a.ir.kind === 'activated'), cost).toBe(can);
    }
  });
});

describe('cloaking where creatures cannot enter', () => {
  it('goes by the face-down creature, whatever the card is', () => {
    const hide = card('Test Hide', 'Sorcery', '{B}', 'Cloak the top card of your library.');
    for (const [what, enters] of [['Creatures', false], ['Artifacts', true]] as const) {
      const lock = card('Test Lock', 'Enchantment', '{W}', what + " your opponents control can't enter the battlefield from their libraries.");
      const t = playTable({ battlefield: [[], [lock]], hands: [[hide]], libraries: [Array.from({ length: 5 }, (_, i) => again(relic, 'Relic ' + i))] });
      t.cast(0, 'Test Hide');
      expect(t.sc.state.zones.battlefield.length, what).toBe(enters ? 2 : 1);
    }
  });
});

describe('another player asking to turn up a cloaked card', () => {
  it('is told the same whatever the card is (CR 708.5)', () => {
    const hide = card('Test Hide', 'Sorcery', '{B}', 'Cloak the top card of your library.');
    const said = [drake, relic].map((top) => {
      const t = playTable({ battlefield: [[], []], hands: [[hide]], libraries: [Array.from({ length: 5 }, (_, i) => again(top, 'Card ' + i))] });
      t.cast(0, 'Test Hide');
      const state = { ...t.sc.state, turn: { ...t.sc.state.turn, priority: 1 } };
      return activateProblem(state, t.sc.lib, 1, t.sc.state.zones.battlefield[0] as string, 1);
    });
    expect(said).toStrictEqual(['That is not an ability you can activate.', 'That is not an ability you can activate.']);
  });
});

describe('what X is as the targets are chosen (CR 603.3d, 603.10)', () => {
  const most = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs.map((r) => r.max) : []));
  it('the power of a source that has died', () => {
    const martyr = card('Test Martyr', 'Creature — Human', '{W}', "When Test Martyr dies, put a +1/+1 counter on each of up to X target creatures, where X is Test Martyr's power.", '2/1');
    const t = playTable({ battlefield: [[martyr, bear, drake]], hands: [[murder]] });
    t.cast(0, 'Test Murder', (p, x) => (t.sc.state.zones.graveyard[0]?.length ? aimAt(['Test Bear', 'Test Drake'])(p, x) : aimAt(['Test Martyr'])(p, x)));
    expect(most(t)).toContain(2);
    expect([of(t, 'Test Bear').power, of(t, 'Test Drake').power]).toStrictEqual([3, 5]);
  });
  it('the greatest power among creatures', () => {
    const rally = card('Test Rally', 'Sorcery', '{G}', 'Put a +1/+1 counter on each of up to X target creatures, where X is the greatest power among creatures you control.');
    const t = playTable({ battlefield: [[bear, drake]], hands: [[rally]] });
    t.cast(0, 'Test Rally', aimAt(['Test Bear', 'Test Drake']));
    expect(of(t, 'Test Bear').power).toBe(3);
    expect(most(t).every((n) => n === 4 || n === 2)).toBe(true);
  });
});

describe('the player of an "otherwise" sentence', () => {
  it('is the one who draws under the condition at its end', () => {
    const seer = card('Test Judge', 'Sorcery', '{G}', "Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, target opponent discards a card, then draws a card if you control a Dragon.");
    for (const dragon of [true, false]) {
      const t = playTable({ battlefield: [dragon ? [drake] : [relic]], hands: [[seer], [again(bear, 'Held A'), again(bear, 'Held B')]], libraries: [filler, filler] });
      t.cast(0, 'Test Judge', aimAt([1]));
      expect([t.hand(0).length, t.hand(1).length, (t.sc.state.zones.graveyard[1] ?? []).length]).toStrictEqual([0, dragon ? 2 : 1, 1]);
    }
  });
});

describe('explaining a cloak that may be done', () => {
  it('says who does it', () => {
    expect(compileText('When ~ enters, you may cloak the top card of your library.').map(explainAbility).join(' ')).toContain('you may cloak the top card of your library');
  });
});

describe('explaining the words of power', () => {
  it('names them for several counters and for life', () => {
    const say = (text: string): string => compileText(text).map(explainAbility).join(' ');
    expect(say('Whenever you cast a Shout spell, put two +1/+1 counters on ~ for each word of power used to cast it.')).toContain('put two +1/+1 counters on ~ for each word of power used to cast it');
    expect(say('Whenever you cast a Shout spell, you gain 1 life for each word of power used to cast it.')).toContain('you gain 1 life for each word of power used to cast it');
  });
});

describe('the cards of a melded permanent, one by one', () => {
  const vane = again(relic, 'Vane 1');
  const bounce = card('Test Recall', 'Instant', '{U}', "Return target artifact to its owner's hand.");
  const melded = (whole: boolean, part: boolean, more: CardSpec[] = []): PlayTable => {
    const back = card('Test Crown 2', 'Legendary Artifact Creature — Construct', '', '', '3/3');
    const crown = among(['Vane 1', 'Test Crown 1'], written('Test Crown 1', 'Artifact', '{1}', 'At the beginning of your end step, if you both own and control Vane and this artifact, exile them, then meld them into Test Crown.', { back }));
    const t = playTable({ battlefield: [[{ ...crown, commander: whole }, { ...vane, commander: part }, ...more]], hands: [[bounce, murder]] });
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    t.settle();
    return t;
  };
  const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;
  it('only the commander among them may go to the command zone (CR 903.9b)', () => {
    for (const [whole, part] of [[true, false], [false, true]] as const) {
      const t = melded(whole, part);
      t.cast(0, 'Test Recall', aimAt(['Test Crown 2']));
      expect([zone(t, 'Test Crown 1'), zone(t, 'Vane 1')]).toStrictEqual([whole ? 'command' : 'hand', part ? 'command' : 'hand']);
    }
  });
  it('all come back when it returns instead of dying (CR 614.6)', () => {
    const warden = card('Test Warden', 'Enchantment', '{W}', 'If a creature you control would die, instead return it to the battlefield tapped.');
    const t = melded(false, false, [warden]);
    t.cast(0, 'Test Murder', aimAt(['Test Crown 2']));
    expect(on(t).sort()).toStrictEqual(['Test Crown 1', 'Test Warden', 'Vane 1']);
  });
});

describe('more of what X can be as the targets are chosen', () => {
  const most = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs.map((r) => r.max) : []));
  it('the power of the creature that entered', () => {
    const herald = card('Test Herald', 'Enchantment', '{G}', 'Whenever a creature enters under your control, put a +1/+1 counter on each of up to X target creatures, where X is its power.');
    const t = playTable({ battlefield: [[herald, drake, relic]], hands: [[bear]] });
    t.cast(0, 'Test Bear', aimAt(['Test Drake']));
    expect([most(t), of(t, 'Test Drake').power]).toStrictEqual([[2], 5]);
  });
  it('the creature cards in a graveyard', () => {
    const rite = card('Test Rite', 'Sorcery', '{G}', 'Put a +1/+1 counter on each of up to X target creatures, where X is the number of creature cards in your graveyard.');
    const t = playTable({ battlefield: [[bear, drake]], hands: [[rite, murder]] });
    t.cast(0, 'Test Murder', aimAt(['Test Bear']));
    t.cast(0, 'Test Rite', aimAt(['Test Drake']));
    expect([most(t).at(-1), of(t, 'Test Drake').power]).toStrictEqual([1, 5]);
  });
  it('a greatest power below zero is that number, and none is zero', () => {
    const q = { total: 'power', of: { types: ['creature'] }, greatest: true } as const;
    const weak = card('Test Weakling', 'Creature — Human', '{W}', '', '-1/3');
    for (const [mine, n] of [[[weak], -1], [[relic], 0]] as const) {
      const t = playTable({ battlefield: [[...mine]] });
      expect(quantity(t.sc.state, t.sc.lib, q as never, { controller: 0, source: null })).toBe(n);
    }
  });
});

describe('while the cost of turning a cloaked card up is being paid', () => {
  const paying = (): { t: PlayTable; id: string } => {
    const hide = card('Test Hide', 'Sorcery', '{B}', 'Cloak the top card of your library.');
    const t = playTable({ battlefield: [[], []], hands: [[hide]], libraries: [Array.from({ length: 5 }, (_, i) => again(drake, 'Drake ' + i))] });
    t.cast(0, 'Test Hide');
    const id = t.sc.state.zones.battlefield[0] as string;
    t.d.act(0, { t: 'activate', obj: id, ability: 1 });
    expect(t.sc.state.pending).not.toBeNull();
    return { t, id };
  };
  it('nobody else is told what is being done', () => {
    const { t } = paying();
    const told = (seat: number | null): boolean => JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events)]).includes('Turn it face up');
    expect([told(0), told(1), told(null)]).toStrictEqual([true, false, false]);
  });
  it('a new controller keeps it face down', () => {
    const { t, id } = paying();
    t.d.act(0, { t: 'fix', op: { op: 'control', obj: id, to: 1, until: 'permanent' } });
    while (t.sc.state.pending) t.settle();
    expect([t.sc.state.objects[id]?.status.faceDown, t.sc.state.zones.stack.length]).toStrictEqual([true, 0]);
  });
});
