// What a triggered ability asks with "if" right after its event (CR 603.4), of the object the event was about, of the turn and
// of who is attacked (text/grammar/conditionAsked.ts). Each is played where it holds and where it does not.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playedWhole, readings, written } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import type { CardSpec, Placement } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string): CardSpec => written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {});
const table = (mine: Placement[], theirs: Placement[], hand: CardSpec[], more: Parameters<typeof playedWhole>[0] = {}): PlayTable =>
  playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
const gained = (t: PlayTable): number => t.life(0) - 40;
const bolt = (n: number): CardSpec => written('Test Bolt', 'Instant', '{0}', '~ deals ' + n + ' damage to target creature.');

describe('read and said', () => {
  it.each([
    ["Whenever a creature an opponent controls attacks, if you're the defending player, you gain 1 life.", /if you're the defending player/],
    ["Whenever a player casts a spell, if it's not that player's turn, you gain 1 life.", /if it's not that player's turn/],
    ['Whenever a creature you control enters, if that creature is 1/1, you gain 1 life.', /if it is 1\/1/],
    ['Whenever you cast a spell, if that spell was kicked, you gain 1 life.', /kicked/],
    ['At the beginning of your upkeep, if your devotion to white and black is seven or greater, you gain 1 life.', /devotion to white and black/],
  ])('%s', (text, want) => { expect(readings(host(text))).toEqual(['understood']); expect(explainAbility(host(text).extra[0]!)).toMatch(want); });
  it.each([
    'Whenever a creature dies, if it had power greater than its toughness, you gain 1 life.',
    'At the beginning of your upkeep, if there are cards exiled with ~, you gain 1 life.',   // Nothing of it exiles.
  ])('not read: %s', (text) => expect(readings(host(text))).not.toEqual(['understood']));
});

describe('of the object of the event', () => {
  const entering = (cond: string, pt: [number, number], mine = '2/3'): number => {
    const t = table([host('Whenever another creature you control enters, if ' + cond + ', you gain 1 life.', mine)], [], [creature('Test Elk', '{G}', ...pt)]);
    t.cast(0, 'Test Elk'); t.settle();
    return gained(t);
  };
  it('its size against the source', () => {
    expect([[3, 1], [1, 4], [2, 3]].map(([p, n]) => entering('it has greater power or toughness than ~', [p!, n!]))).toEqual([1, 1, 0]);
    expect([[3, 1], [1, 4], [2, 3]].map(([p, n]) => entering("its power is greater than ~'s power or its toughness is greater than ~'s toughness", [p!, n!]))).toEqual([1, 1, 0]);
  });
  it('1/1', () => { expect([[1, 1], [1, 2], [2, 1]].map(([p, n]) => entering('that creature is 1/1', [p!, n!]))).toEqual([1, 0, 0]); });
  it('a creature that died, as it last was', () => {
    for (const [p, want] of [[3, 1], [2, 0]] as const) {
      const t = table([host("Whenever a creature dies, if it had power greater than ~'s power, you gain 1 life.", '2/3')], [creature('Test Elk', '{G}', p, 2)], [bolt(2)]);
      t.cast(0, 'Test Bolt', aimAt(['Test Elk'])); t.settle();
      expect(gained(t)).toBe(want);
    }
  });
  it('the creature that was dealt the damage, not what dealt it', () => {
    for (const [toughness, want] of [[2, 1], [4, 0]] as const) {
      const t = table([host('Whenever ~ deals combat damage to a creature, if that creature was dealt excess damage this turn, you gain 1 life.', '4/4')], [creature('Test Elk', '{G}', 5, toughness)], []);
      fight(t, [['Test Host', 1]], [['Test Elk', 'Test Host']]);
      expect(gained(t)).toBe(want);
    }
  });
  it('a keyword it lacks, and modified', () => {
    for (const [text, want] of [["if it doesn't have first strike", 1], ["if it doesn't have vigilance", 0], ["if it's modified", 0]] as const) {
      const t = table([host('Vigilance\nWhenever ~ attacks, ' + text + ', you gain 1 life.', '2/2')], [], []);
      fight(t, [['Test Host', 1]]);
      expect(gained(t)).toBe(want);
    }
    const t = table([host("Whenever ~ attacks, if it's modified, you gain 1 life.", '2/2')], [], []);
    t.sc.find('Test Host').counters = { stun: 1 };
    fight(t, [['Test Host', 1]]);
    expect(gained(t)).toBe(1);
  });
  it('asked as it would trigger, also in words only the instructions knew (CR 603.4)', () => {
    for (const text of [
      'Whenever ~ attacks, if it has first strike, it gains double strike until end of turn.',
      "Whenever ~ attacks, if it's not suspected, you may suspect it.",
      'Whenever ~ deals combat damage to a player, if it has fewer than four +1/+1 counters on it, put a +1/+1 counter on it.',
      "Whenever ~ is dealt damage, if it's a creature, sacrifice that many permanents.",
      "Whenever a permanent you control is turned face up, if it's a creature, it gets +2/+2 until end of turn.",
      'Whenever you discard a card, if it has madness, untap ~.',
    ]) expect([text, host(text, '2/2').extra.map((a) => a.kind === 'triggered' && a.ifCond !== undefined && a.effect.steps[0]?.op !== 'if')]).toEqual([text, [true]]);
    // Without first strike as it attacks nothing triggers; with it, it does.
    for (const own of ['', 'First strike\n']) {
      const t = table([host(own + 'Whenever ~ attacks, if it has first strike, you gain 1 life.', '2/2')], [], []);
      const events = fight(t, [['Test Host', 1]]);
      expect([gained(t), events.some((e) => JSON.stringify(e.e).includes('"trigger'))]).toEqual(own ? [1, true] : [0, false]);
    }
    // The card discarded, which madness puts into exile, and what was dealt damage.
    for (const [cost, want] of [['\nMadness {1}', false], ['', true]] as const) {
      const t = table([placed(host('Whenever you discard a card, if it has madness, untap ~.', '2/2'), { tapped: true })], [], [written('Test Toss', 'Sorcery', '{0}', 'Discard a card.'), written('Test Rune', 'Sorcery', '{9}', 'You gain 1 life.' + cost)]);
      t.cast(0, 'Test Toss'); t.settle();
      expect(t.sc.find('Test Host').status.tapped).toBe(want);
    }
    const hurt = table([host("Whenever ~ is dealt damage, if it's a creature, sacrifice that many permanents.", '5/5'), creature('Test Elk', '{G}', 1, 1), creature('Test Cub', '{G}', 1, 1), creature('Test Ox', '{G}', 1, 1)], [], [bolt(3)]);
    hurt.cast(0, 'Test Bolt', (p, x) => aimAt(['Test Host'])(p, x) ?? (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 3) } : undefined));
    expect(hurt.sc.state.zones.battlefield).toHaveLength(1);
  });
  it('a kicked spell', () => {
    const spell = written('Test Charm', 'Sorcery', '{0}', 'Kicker {0}\nYou gain 5 life.');
    for (const yes of [true, false]) {
      const t = table([host('Whenever you cast a spell, if that spell was kicked, you gain 1 life.')], [], [spell]);
      t.cast(0, 'Test Charm', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined)); t.settle();
      expect(gained(t)).toBe(yes ? 6 : 5);
    }
  });
});

describe('of the turn and of combat', () => {
  it('blocked this turn, as it dies', () => {
    for (const [blocks, want] of [[[['Test Elk', 'Test Host']], 1], [[], 0]] as [[string, string][], number][]) {
      const t = table([host('When ~ dies, if it was blocked this turn, you gain 1 life.', '2/2')], [creature('Test Elk', '{G}', 0, 5)], [bolt(2)]);
      fight(t, [['Test Host', 1]], blocks);
      t.cast(0, 'Test Bolt', aimAt(['Test Host'])); t.settle();
      expect(gained(t)).toBe(want);
    }
  });
  it('~ attacked this combat', () => {
    const elk = creature('Test Elk', '{G}', 1, 1);
    for (const [who, want] of [[['Test Elk'], 0], [['Test Elk', 'Test Host'], 1]] as const) {
      const t = table([host('Whenever another creature you control attacks, if ~ attacked this combat, you gain 1 life.', '2/2'), elk], [], []);
      fight(t, who.map((n) => [n, 1]));
      expect(gained(t)).toBe(want);
    }
  });
  it('the defending player', () => {
    for (const [at, want] of [[0, 1], [2, 0]] as const) {
      const t = table([host("Whenever a creature an opponent controls attacks, if you're the defending player, you gain 1 life.")], [creature('Test Elk', '{G}', 0, 1)], [],
        { players: 3, libraries: [wood('A'), wood('B'), wood('C')], hands: [[], [], []], turn: { active: 1, step: 'main1', priority: 1 } });
      fight(t, [['Test Elk', at]]);
      expect(gained(t)).toBe(want);
    }
  });
  it("another player's turn", () => {
    for (const [active, want] of [[0, 0], [1, 1]] as const) {
      const t = table([host("Whenever a player casts a spell, if it's not that player's turn, you gain 1 life."), creature('Test Elk', '{G}', 1, 1)], [], [bolt(1)], { turn: { active, step: 'main1', priority: 0 } });
      t.cast(0, 'Test Bolt', aimAt(['Test Elk'])); t.settle();
      expect(gained(t)).toBe(want);
    }
  });
  it('cards exiled with it, while they are there', () => {
    const text = 'When ~ enters, exile the top card of your library.\nAt the beginning of the end step, if there are cards exiled with ~, you gain 1 life.';
    const t = table([], [], [host(text)]);
    t.cast(0, 'Test Host'); t.settle();
    for (let i = 0; i < 20 && t.sc.state.turn.step !== 'end'; i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    t.settle();
    expect(gained(t)).toBe(1);
  });
});
