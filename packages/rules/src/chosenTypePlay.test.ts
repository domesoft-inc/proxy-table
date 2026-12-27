// A chosen creature type on spells and on the top card of a library, and changeling (CR 614.12,
// 601.2f, 118.7c, 702.73), from invented card text: "Creature spells you cast of the chosen type
// cost {1} less to cast", "look at the top card of your library. If it's a creature card of the
// chosen type, you may reveal it and put it into your hand", and "Spells of the chosen type you
// cast cost {W}{U}{B}{R}{G} less to cast. This effect reduces only the amount of colored mana you pay."
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import { advance, mainOf } from './testing/advance.js';
import { playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';

const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const HORN = 'As Type Horn enters, choose a creature type.\nCreature spells you cast of the chosen type cost {1} less to cast.\nAt the beginning of your upkeep, look at the top card of your library. If it\'s a creature card of the chosen type, you may reveal it and put it into your hand.';
const horn = (): CardSpec => read('Type Horn', 'Artifact', '{3}', HORN);
const SHIFTER = 'Changeling (This card is every creature type.)\nAs Vast Shifter enters, choose a creature type.\nSpells of the chosen type you cast cost {W}{U}{B}{R}{G} less to cast. This effect reduces only the amount of colored mana you pay.\nOther creatures you control of the chosen type get +1/+1.';
const shifter = (): CardSpec => read('Vast Shifter', 'Legendary Creature — Shapeshifter', '{7}', SHIFTER, '6/6');
const elf = written('Test Elf', 'Creature — Elf', '{1}{G}', '', { pt: '1/1' });
const elf2 = written('Top Elf', 'Creature — Elf', '{1}{G}', '', { pt: '1/1' });
const ogre = written('Test Ogre', 'Creature — Ogre', '{1}{R}', '', { pt: '2/2' });
const typing = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);
const looking = (p: Prompt): boolean => p.title === 'looking at the top of their library';
const offered = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const reveals = (events: readonly GameEvent[]) => events.filter((ev) => ev.e.k === 'reveal' && ev.e.to === 'all');

describe('the reader', () => {
  it('reads the cost change, the look and the colored-only reduction whole, and says them back', () => {
    expect(horn().extra.map((a) => explainAbility(a))).toStrictEqual([
      'As ~ enters, choose a creature type.',
      'Creature spells of the chosen type you cast cost {1} less to cast.',
      "At the beginning of your upkeep, look at the top card of your library. If it's a creature card of the chosen type, you may reveal it and put it into your hand.",
    ]);
    const s = shifter().extra;
    expect(s[0]).toMatchObject({ kind: 'keyword', kw: 'changeling' });
    expect(explainAbility(s[2]!)).toBe('Spells of the chosen type you cast cost {W}{U}{B}{R}{G} less to cast. This effect reduces only the amount of colored mana you pay.');
    expect(s[2]).toMatchObject({ mods: [{ rule: { k: 'costChange', coloredOnly: true, reduce: true } }] });
  });

  it('"reduces only colored mana" is not read after a reduction with generic mana in it', () => {
    expect(written('Odd Idol', 'Artifact', '{2}', 'Spells you cast cost {1}{G} less to cast. This effect reduces only the amount of colored mana you pay.').extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});

describe('creature spells of the chosen type cost {1} less (CR 601.2f)', () => {
  it('a creature of the chosen type costs one generic mana less; another type, or a noncreature spell of the type, does not', () => {
    const kin = written('Elf Song', 'Kindred Sorcery — Elf', '{1}{G}', 'Draw a card.');
    const t = playTable({ pools: ['GGGG', ''], hands: [[horn(), elf, ogre, kin], []], libraries: [deck(), deck()] });
    t.cast(0, 'Type Horn', typing('Elf'));
    // One green mana is left: the Elf creature ({1}{G}, now {G}) can be cast, the others not.
    expect([offered(t, 'Test Elf'), offered(t, 'Test Ogre'), offered(t, 'Elf Song')]).toStrictEqual([true, false, false]);
    t.cast(0, 'Test Elf');
    expect(t.sc.find('Test Elf').zone).toBe('battlefield');
  });

  it('only generic mana is taken off: a spell that costs {G} still costs {G}', () => {
    const sprout = written('Test Sprout', 'Creature — Elf', '{G}', '', { pt: '1/1' });
    const t = playTable({ pools: ['GGG', ''], hands: [[horn(), sprout], []], libraries: [deck(), deck()] });
    t.cast(0, 'Type Horn', typing('Elf'));
    expect(offered(t, 'Test Sprout')).toBe(false);
  });
});

describe('the top card, taken if it is a creature of the chosen type (CR 701.20)', () => {
  const upkeep = (top: CardSpec, choose: Chooser): { t: PlayTable; events: GameEvent[] } => {
    const t = playTable({ hands: [[horn()], []], libraries: [[top, ...deck()], deck()] });
    t.cast(0, 'Type Horn', typing('Elf'));
    const turn = t.sc.state.turn.number;
    const events = advance(t, mainOf(0, turn), (p, tt) => (looking(p) ? choose(p, tt) : undefined));
    return { t, events };
  };
  const take: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: [p.body.from[0]!] } : undefined);

  it('a creature card of the type: revealed to everyone and put into the hand', () => {
    const { t, events } = upkeep(elf, take);
    const asked = t.asked.filter(looking);
    expect(asked.map((p) => [p.seat, p.private])).toStrictEqual([[0, true]]);
    expect(reveals(events).some((ev) => ev.e.k === 'reveal' && ev.e.objs.includes(t.sc.id('Test Elf')))).toBe(true);
    // In hand: taken by the Horn, and the turn's draw took the next card.
    expect(t.sc.find('Test Elf').zone).toBe('hand');
  });

  it('declined: the card stays on top, unrevealed, and is the card drawn', () => {
    const { t, events } = upkeep(elf, () => undefined);
    expect(reveals(events)).toHaveLength(0);
    expect(t.sc.find('Test Elf').zone).toBe('hand');
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Elf');
  });

  it('another card: looked at, nothing to take, never shown', () => {
    const { t, events } = upkeep(ogre, take);
    const asked = t.asked.find(looking)!;
    expect(asked.body.k === 'chooseObjects' ? asked.body.from : null).toStrictEqual([]);
    expect(reveals(events)).toHaveLength(0);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Ogre');
  });
});

describe('no creature type chosen (the permanent was put onto the battlefield with no choice made)', () => {
  it('no spell costs less, and the top card is looked at but can never be taken', () => {
    const t = playTable({ pools: ['G', ''], hands: [[elf], []], battlefield: [[horn()], []], libraries: [[elf2, ...deck()], deck()] });
    expect(offered(t, 'Test Elf')).toBe(false);
    advance(t, mainOf(0, t.sc.state.turn.number), (p) => (looking(p) && p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: [p.body.from[0]!] } : undefined));
    const asked = t.asked.find(looking)!;
    expect(asked.body.k === 'chooseObjects' ? asked.body.from : null).toStrictEqual([]);
  });
});

describe('{W}{U}{B}{R}{G} less, colored mana only (CR 118.7c)', () => {
  const table = (pool: string, ...hand: CardSpec[]): PlayTable => {
    const t = playTable({ pools: ['WWWWWWW', ''], hands: [[shifter(), ...hand], []], libraries: [deck(), deck()] });
    t.cast(0, 'Vast Shifter', typing('Elf'));
    (t.sc.state.players[0]!).pool = [];
    for (const ch of pool) t.sc.state.players[0]!.pool.push({ type: ch as 'W', snow: false, source: null, restriction: null });
    return t;
  };

  it('one mana of each color the cost has is taken off: {4}{R}{W}{W} costs {4}{W}', () => {
    const big = written('Big Elf', 'Creature — Elf', '{4}{R}{W}{W}', '', { pt: '5/5' });
    expect(offered(table('GGGGW', big), 'Big Elf')).toBe(true);
    expect(offered(table('GGGGG', big), 'Big Elf')).toBe(false);
    expect(offered(table('GGGW', big), 'Big Elf')).toBe(false);
  });

  it('generic mana is never taken off', () => {
    const plain = written('Plain Elf', 'Artifact Creature — Elf', '{3}', '', { pt: '2/2' });
    expect(offered(table('GG', plain), 'Plain Elf')).toBe(false);
    expect(offered(table('GGG', plain), 'Plain Elf')).toBe(true);
  });

  it('a hybrid symbol is taken off as the half paid: {2}{W/U}{W/U} costs {2}', () => {
    const two = written('Split Elf', 'Creature — Elf', '{2}{W/U}{W/U}', '', { pt: '2/2' });
    expect(offered(table('RR', two), 'Split Elf')).toBe(true);
    expect(offered(table('R', two), 'Split Elf')).toBe(false);
  });

  it('a spell of another type is not changed, and a noncreature spell of the type is', () => {
    const kin = written('Elf Song', 'Kindred Sorcery — Elf', '{G}', 'Draw a card.');
    const t = table('', ogre, kin);
    expect([offered(t, 'Test Ogre'), offered(t, 'Elf Song')]).toStrictEqual([false, true]);
  });
});

describe('changeling (CR 702.73)', () => {
  it('is every creature type on the battlefield, and not an artifact, land or spell type', () => {
    const t = playTable({ hands: [[shifter()], []], battlefield: [[elf], []], libraries: [deck(), deck()] });
    t.cast(0, 'Vast Shifter', typing('Elf'));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Vast Shifter'));
    expect(d.keywords).toContain('changeling');
    // Its own "other creatures of the chosen type" does not count itself; the Elf gets the bonus.
    expect([d.power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Elf')).power]).toStrictEqual([6, 2]);
  });

  it('a changeling spell is a spell of the chosen type, whatever was chosen', () => {
    const mimic = written('Test Mimic', 'Creature — Shapeshifter', '{1}{G}', 'Changeling', { pt: '1/1' });
    const t = playTable({ pools: ['GGGG', ''], hands: [[horn(), mimic], []], libraries: [deck(), deck()] });
    t.cast(0, 'Type Horn', typing('Wombat'));
    expect(offered(t, 'Test Mimic')).toBe(true);
  });

  it('counts for "you control a Dragon", and its card is a Dragon creature card in a graveyard', () => {
    const mimic = written('Test Mimic', 'Creature — Shapeshifter', '{1}{G}', 'Changeling', { pt: '1/1' });
    const gate = written('Wyrm Gate', 'Land', '', 'This land enters tapped unless you control a Dragon.');
    const t = playTable({ hands: [[gate], []], battlefield: [[mimic], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Wyrm Gate') } as never);
    t.settle();
    expect(t.sc.find('Wyrm Gate').status.tapped).toBe(false);

    const raise = written('Wyrm Raise', 'Sorcery', '{B}', 'Return target Dragon creature card from your graveyard to your hand.');
    const g = playTable({ hands: [[raise], []], graveyards: [[mimic, ogre], []] });
    let legal: string[] = [];
    g.cast(0, 'Wyrm Raise', (p, tt) => { if (p.body.k === 'targets') legal = tt.names((p.body.legal[0] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : []))); return undefined; });
    expect(legal).toStrictEqual(['Test Mimic']);
  });

  it('is no planeswalker type: a changeling that is a planeswalker too is not "an Ugin planeswalker" (CR 205.3j, 702.73a)', () => {
    const purge = read('Test Purge', 'Instant', '{B}', 'Destroy target Ugin planeswalker.');
    const mimic = written('Test Mimic', 'Legendary Planeswalker Creature — Jace Shapeshifter', '{3}', 'Changeling', { pt: '2/2', loyalty: '3' });
    const spirit = written('Test Spirit', 'Legendary Planeswalker — Ugin', '{3}', '', { loyalty: '3' });
    const t = playTable({ hands: [[purge], []], battlefield: [[], [placed(mimic, { counters: { loyalty: 3 } }), placed(spirit, { counters: { loyalty: 3 } })]] });
    let legal: string[] = [];
    t.cast(0, 'Test Purge', (p, tt) => { if (p.body.k === 'targets') legal = tt.names((p.body.legal[0] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : []))); return undefined; });
    expect(legal).toStrictEqual(['Test Spirit']);
    expect([t.sc.find('Test Mimic').zone, t.sc.find('Test Spirit').zone]).toStrictEqual(['battlefield', 'graveyard']);
    // It is still every creature type.
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Mimic')).keywords).toContain('changeling');
  });

  /** The creatures a spell that says "target Dragon creature" may be aimed at. */
  const dragons = (t: PlayTable): string[] => {
    t.d.act(0, { t: 'cast', obj: t.sc.id('Wyrm Bane'), face: 'front' });
    const body = t.sc.state.pending?.prompts[0]?.body;
    const legal = body?.k === 'targets' ? t.names((body.legal[0] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : []))) : [];
    t.d.act(0, { t: 'cancel' });
    return legal;
  };
  const bane = (): CardSpec => read('Wyrm Bane', 'Instant', '{B}', 'Destroy target Dragon creature.');
  const blank = (): CardSpec => read('Test Blank', 'Instant', '{U}', 'Target creature loses all abilities until end of turn.');
  const aim = (name: string): Chooser => (p, tt) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: tt.sc.id(name) }]] } : undefined);

  it('a planeswalker type no list knows: a changeling is not "a Zorbo planeswalker" either (issue 65)', () => {
    const purge = read('Test Purge', 'Instant', '{B}', 'Destroy target Zorbo planeswalker.');
    const mimic = written('Test Mimic', 'Legendary Planeswalker Creature — Jace Shapeshifter', '{3}', 'Changeling', { pt: '2/2', loyalty: '3' });
    const zorbo = written('Test Zorbo', 'Legendary Planeswalker — Zorbo', '{3}', '', { loyalty: '3' });
    const t = playTable({ hands: [[purge], []], battlefield: [[], [placed(mimic, { counters: { loyalty: 3 } }), placed(zorbo, { counters: { loyalty: 3 } })]] });
    let legal: string[] = [];
    t.cast(0, 'Test Purge', (p, tt) => { if (p.body.k === 'targets') legal = tt.names((p.body.legal[0] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : []))); return undefined; });
    expect(legal).toStrictEqual(['Test Zorbo']);
  });

  it('"loses all abilities" does not take its creature types: they were set first (CR 613.1d, 613.1f; issue 65)', () => {
    const mimic = written('Test Mimic', 'Creature — Shapeshifter', '{1}{G}', 'Changeling', { pt: '1/1' });
    const lord = read('Wyrm Lord', 'Enchantment', '{R}', 'Dragon creatures you control get +1/+1.');
    const t = playTable({ hands: [[blank(), bane()], []], battlefield: [[mimic, ogre, lord], []], libraries: [deck(), deck()] });
    expect(dragons(t)).toStrictEqual(['Test Mimic']);
    t.cast(0, 'Test Blank', aim('Test Mimic'));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Mimic'));
    expect(d.keywords).not.toContain('changeling');
    // Still a Dragon, for a spell's target and for "Dragon creatures you control get +1/+1" alike.
    expect(dragons(t)).toStrictEqual(['Test Mimic']);
    expect([d.power, d.toughness]).toStrictEqual([2, 2]);
  });

  it('"becomes a Frog" comes after it and replaces the creature types (CR 613.3, 205.1a)', () => {
    const mimic = written('Test Mimic', 'Creature — Shapeshifter', '{1}{G}', 'Changeling', { pt: '1/1' });
    const hex = read('Test Hex', 'Instant', '{U}', 'Target creature becomes a Frog until end of turn.');
    const t = playTable({ hands: [[hex, bane()], []], battlefield: [[mimic], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Hex', aim('Test Mimic'));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Mimic'));
    expect(d.subtypes).toStrictEqual(['Frog']);
    expect(offered(t, 'Wyrm Bane')).toBe(false);
  });

  it('"gains changeling" and "has changeling" from another card make a creature every creature type, while it has it', () => {
    const gift = read('Test Gift', 'Instant', '{U}', 'Target creature gains changeling until end of turn.');
    const mask = read('Test Mask', 'Enchantment', '{1}', 'Creatures you control have changeling.');
    const t = playTable({ hands: [[gift, blank(), bane()], []], battlefield: [[ogre], []], libraries: [deck(), deck()] });
    expect(offered(t, 'Wyrm Bane')).toBe(false);
    t.cast(0, 'Test Gift', aim('Test Ogre'));
    expect(dragons(t)).toStrictEqual(['Test Ogre']);
    // Given, not its own: when it loses all abilities afterwards, the gift goes with them.
    t.cast(0, 'Test Blank', aim('Test Ogre'));
    expect(offered(t, 'Wyrm Bane')).toBe(false);

    const s = playTable({ hands: [[bane()], []], battlefield: [[ogre, elf, mask], []], libraries: [deck(), deck()] });
    expect(dragons(s)).toStrictEqual(['Test Ogre', 'Test Elf']);
  });

  it('changeling a creature was given counts for the next thing that gives abilities by creature type (CR 613.1f, 613.7)', () => {
    const gift = read('Test Gift', 'Instant', '{U}', 'Target creature gains changeling until end of turn.');
    const captain = read('Test Captain', 'Creature — Human Soldier', '{2}{W}', 'Other Soldier creatures you control get +1/+1 and have flying.', '2/2');
    const t = playTable({ hands: [[gift, captain, blank()], []], battlefield: [[ogre], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Gift', aim('Test Ogre'));
    t.cast(0, 'Test Captain');
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ogre'));
    expect([d.power, d.toughness]).toStrictEqual([3, 3]);
    expect(d.keywords).toContain('flying');
    // Given, not its own: once it loses all abilities it is no Soldier, for the bonus as for flying.
    t.cast(0, 'Test Blank', aim('Test Ogre'));
    const after = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ogre'));
    expect([after.power, after.toughness, after.keywords]).toStrictEqual([2, 2, []]);
  });

  it('a kindred card with changeling is a card of every creature type; a card that is neither creature nor kindred has no creature types (CR 205.3d, 205.3m)', () => {
    const trick = written('Test Trick', 'Kindred Instant — Shapeshifter', '{U}', 'Changeling\nDraw a card.');
    const relic = written('Test Relic', 'Artifact', '{2}', 'Changeling');
    const raise = written('Wyrm Raise', 'Sorcery', '{B}', 'Return target Dragon card from your graveyard to your hand.');
    const g = playTable({ hands: [[raise], []], graveyards: [[trick, relic, ogre], []] });
    let legal: string[] = [];
    g.cast(0, 'Wyrm Raise', (p, tt) => { if (p.body.k === 'targets') legal = tt.names((p.body.legal[0] ?? []).flatMap((x) => ('obj' in x ? [x.obj] : []))); return undefined; });
    expect(legal).toStrictEqual(['Test Trick']);
  });
});
