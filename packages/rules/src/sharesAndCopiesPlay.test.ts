// "Each opponent may sacrifice a permanent of their choice that shares a card type with it" (CR 205.2a,
// 608.2h, 101.4), who doesn't, and every other token a copy of a chosen one (CR 707.2), read and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { Seat } from './state.js';
import { playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const unread = (text: string): void => expect(readings(written('Test A', 'Creature — Elf', '{1}', text, { pt: '1/1' })).join()).not.toBe('understood');
const lib = (tag: string) => [0, 1, 2, 3].map((i) => basic('Forest', 'Wood ' + tag + i));
const onto = (t: PlayTable, step: string, how: Chooser): void => {
  for (let i = 0; i < 60 && t.sc.state.turn.step !== step; i++) {
    const seat = waitingOn(t.sc.state)[0]?.seat as Seat;
    t.d.act(seat, t.sc.state.pending ? defaultAnswer(t.sc.state, t.sc.lib, seat) as Parameters<PlayTable['d']['act']>[1] : { t: 'pass' });
  }
  t.settle(how);
};
const taking = (name: string, says: (seat: Seat) => boolean): Chooser => (p) =>
  p.body.k === 'yesNo' ? { k: 'yesNo', yes: says(p.seat) } : undefined;

describe('a permanent that shares a card type with the sacrificed one', () => {
  const nightmare = readCard('Test Nightmare', 'Enchantment', '{1}', "At the beginning of your end step, you may sacrifice an artifact, creature, enchantment, land, or planeswalker. If you do, each opponent may sacrifice a permanent of their choice that shares a card type with it. For each opponent who doesn't, that player loses 2 life and you draw a card.");
  const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{1}', '', '1/1');
  const relic = readCard('Test Relic', 'Artifact', '{1}', '');
  const board = (): PlayTable => playTable({ players: 3, libraries: [lib('A'), lib('B'), lib('C')], battlefield: [[nightmare, golem], [creature('Test Ox', '{1}', 3, 3), basic('Forest', 'Glade')], [basic('Forest', 'Copse')]] });
  const offer: Chooser = (p) => p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined;
  it('is what they may give up; who has none loses life and you draw', () => {
    const t = board();
    onto(t, 'end', (p, x) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Golem')] } : offer(p, x)));
    expect(['Test Golem', 'Test Ox', 'Glade', 'Copse'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'battlefield', 'battlefield']);
    expect([t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([40, 38, 1]);
  });
  it('nothing more happens when you give up nothing', () => {
    const t = board();
    onto(t, 'end', taking('', () => false));
    expect([t.life(1), t.life(2), t.hand(0).length, t.sc.state.zones.battlefield.length]).toStrictEqual([40, 40, 0, 5]);
  });
  it('the second opponent is still asked about what you gave up, not about what the first did', () => {
    const t = playTable({ players: 3, libraries: [lib('A'), lib('B'), lib('C')], battlefield: [[nightmare, relic], [golem], [creature('Test Ox', '{1}', 3, 3)]] });
    onto(t, 'end', (p, x) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Relic')] } : offer(p, x)));
    // The Golem was given up for the Relic; the Ox is a creature as the Golem was, but no artifact.
    expect([t.sc.find('Test Golem').zone, t.sc.find('Test Ox').zone, t.life(1), t.life(2)]).toStrictEqual(['graveyard', 'battlefield', 40, 38]);
  });
  it('is not read where nothing was sacrificed', () => {
    unread('When this creature enters, destroy target creature. Each opponent sacrifices a permanent of their choice that shares a card type with it.');
  });
});

describe('each other token becomes a copy of the chosen one', () => {
  const smith = readCard('Test Smith', 'Artifact Creature — Artificer', '{1}', 'At the beginning of combat on your turn, create a 2/1 blue Phyrexian Myr artifact creature token. Then you may choose a token you control. If you do, each other token you control becomes a copy of that token.', '4/4');
  const herd = readCard('Test Herd', 'Sorcery', '{0}', 'Create two 3/3 green Elephant creature tokens.');
  const sizes = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.controller === 0).map((d) => d.power + '/' + d.toughness).sort();
  const run = (yes: boolean): PlayTable => {
    const t = playTable({ hands: [[herd], []], battlefield: [[smith], []], libraries: [lib('A'), lib('B')] });
    t.cast(0, 'Test Herd');
    onto(t, 'beginCombat', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes }
      : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => chars(t.sc.state, t.sc.lib, id).power === 3).slice(0, 1) } : undefined));
    return t;
  };
  it('all of them, and no card', () => {
    expect(sizes(run(true))).toStrictEqual(['3/3', '3/3', '3/3', '4/4']);
  });
  it('or none, when you choose none', () => {
    expect(sizes(run(false))).toStrictEqual(['2/1', '3/3', '3/3', '4/4']);
  });
});
