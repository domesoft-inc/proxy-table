// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: what is asked and how it is said, "if it was an
// artifact" of a commander that went elsewhere, questions whose answer changes nothing, and costs that nobody could pay.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, placed, type CardSpec, type Placement } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const spell = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);
const rock = (name = 'Test Rock', text = ''): CardSpec => readCard(name, 'Artifact', '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const asked = (t: PlayTable, k: string): number => t.asked.filter((p) => p.body.k === k).length;
const modes = (...chosen: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);

describe('the colour of "that much mana of any one color" is asked with the amount (CR 608.2d, 106.1)', () => {
  const ray = (p: number): CardSpec => readCard('Test Ray', 'Legendary Creature — Hero', '{1}', "Flying\nWhenever Test Ray deals combat damage to a player, add that much mana of any one color. Until end of turn, you don't lose this mana as steps and phases end.", p + '/3');
  const hit = (p: number): [string | undefined, string[]] => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], battlefield: [[ray(p)], []] });
    fight(t, [['Test Ray', 1]], [], modes(4));
    expect([t.sc.state.turn.step, lives(t)]).toStrictEqual(['main2', [40, 40 - p]]);
    const q = t.asked.find((x) => x.body.k === 'modes');
    return [q?.body.k === 'modes' ? q.body.texts[4] : undefined, (t.sc.state.players[0]?.pool ?? []).map((u) => u.type)];
  };
  it('each choice shows all of the mana, and the mana is kept until the second main phase', () => {
    expect(hit(3)).toStrictEqual(['Add {G}{G}{G}', ['G', 'G', 'G']]);
    expect(hit(1)).toStrictEqual(['Add {G}', ['G']]);
  });
  it('a large amount is said as a number', () => {
    expect(hit(12)[0]).toBe('Add {G} 12 times');
  });
});

describe('"If it was an artifact" of a permanent that was returned (CR 608.2h, 903.9b)', () => {
  const saver = being('Test Saver', 'Hero', '2/2', "Flash\nFlying\nWhen Test Saver enters, return up to one other target artifact or creature you control to its owner's hand. If it was an artifact, put a +1/+1 counter on Test Saver.");
  const rescue = (what: Placement, name: string | null, move = true): [number, string[], string[]] => {
    const t = playTable({ libraries: lands(2), battlefield: [[what], []], hands: [[saver], []] });
    t.cast(0, 'Test Saver', both(aimAt(name === null ? [] : [name]), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined)));
    return [countersOf(t, 'Test Saver'), t.names(t.hand(0)), t.names(t.sc.state.zones.command)];
  };
  const chief = asCommander(readCard('Test Chief', 'Legendary Artifact Creature — Golem', '{2}', '', '2/2'));
  it('a commander that its owner puts into the command zone was an artifact all the same', () => {
    expect(rescue(chief, 'Test Chief')).toStrictEqual([1, [], ['Test Chief']]);
    expect(rescue(chief, 'Test Chief', false)).toStrictEqual([1, ['Test Chief'], []]);
  });
  it('one that was no artifact, and none at all, give nothing', () => {
    expect(rescue(asCommander(readCard('Test Boss', 'Legendary Creature — Ogre', '{2}', '', '2/2')), 'Test Boss')).toStrictEqual([0, [], ['Test Boss']]);
    expect(rescue(rock(), null)).toStrictEqual([0, [], []]);
    expect(rescue(rock(), 'Test Rock')).toStrictEqual([1, ['Test Rock'], []]);
  });
  it('"returned to its owner\'s hand this way" still asks where it went', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[chief], []], hands: [[spell('Test Recall', "Return target permanent to its owner's hand. If an artifact was returned to its owner's hand this way, you gain 3 life.")], []] });
    t.cast(0, 'Test Recall', both(aimAt(['Test Chief']), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: true } : undefined)));
    expect(lives(t)).toStrictEqual([40, 40]);
  });
});

describe('"blight 1" and other counters put on what is chosen: the question says so (CR 608.2d, 701.68a)', () => {
  const ask = (text: string, c?: Chooser): [string[], number, number] => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Ox A', 5, 5), ox('Ox B', 5, 5)], [ox('Theirs')]], hands: [[spell('Test Act', text)], []] });
    t.cast(0, 'Test Act', c ?? pick('Ox B'));
    return [t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : [])), countersOf(t, 'Ox B', '-1/-1'), countersOf(t, 'Ox B')];
  };
  it('what kind of counter, and how many', () => {
    expect(ask('Draw a card and blight 1. (Put a -1/-1 counter on a creature you control.)')).toStrictEqual([['Choose one of these to put a -1/-1 counter on.'], 1, 0]);
    expect(ask('Blight 2. (Put two -1/-1 counters on a creature you control.)')).toStrictEqual([['Choose one of these to put 2 -1/-1 counters on.'], 2, 0]);
  });
  it('with one creature there is nothing to ask', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox()], [ox('Theirs')]], hands: [[spell('Test Act', 'Blight 1. (Put a -1/-1 counter on a creature you control.)')], []] });
    t.cast(0, 'Test Act');
    expect([asked(t, 'chooseObjects'), countersOf(t, 'Test Ox', '-1/-1')]).toStrictEqual([0, 1]);
  });
});
