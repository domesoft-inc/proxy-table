// Findings of a second review of the engine's core, each reproduced with invented cards before it was
// fixed: what a card did, and what the rules say of it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const give = (seat: Seat): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
/** Activates a mana ability and answers what it asks. */
const tapFor = (t: PlayTable, seat: Seat, name: string, choice: number | null = null, choose?: Chooser): void => {
  t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice });
  t.settle(choose);
};

describe('activating a mana ability (CR 605.1a, 106.12, 602.2)', () => {
  const grove = thing('Grove', 'Artifact', '{T}: Add {G} for each Elf you control.');
  const chimes = thing('Chimes', 'Artifact', '{T}: A player of your choice adds {C}.');
  const both2 = thing('Pair', 'Artifact', '{T}: Add {W}. A player of your choice adds {C}.');
  const mine = thing('Mine', 'Enchantment', 'Whenever you activate an ability, you gain 1 life.');
  const taps = thing('Taps', 'Enchantment', 'Whenever an opponent taps an artifact for mana, you gain 1 life.');
  const lives = (board: CardSpec, choose?: Chooser): number[] => {
    const t = playTable({ libraries: [lands(), lands()], pools: ['', ''], battlefield: [[board, mine], [mine, taps]] });
    // The second copy of the watcher is the other player's: both watch the one activation.
    tapFor(t, 0, board.card.name, null, choose);
    return [t.life(0) - 40, t.life(1) - 40];
  };
  it('counts also when it adds no mana, but nothing was tapped for mana then (G10)', () => {
    expect(lives(grove)).toStrictEqual([1, 0]);
  });
  it('is done by who activated it, whoever gets the mana (G11), and tapped the artifact for mana (G12)', () => {
    expect(lives(chimes, give(0))).toStrictEqual([1, 1]);
    expect(lives(chimes, give(1))).toStrictEqual([1, 1]);
  });
  it('is one activation when only part of the mana is for a chosen player', () => {
    expect(lives(both2, give(1))).toStrictEqual([1, 1]);
  });
  it('gives the chosen player their mana in each of the ways the rest can come out (G14)', () => {
    const well = thing('Well', 'Artifact', '{T}: Add an amount of mana of a chosen color equal to your devotion to that color. A player of your choice adds {C}.');
    const made = (choice: number): string[] => {
      const t = playTable({ libraries: [lands(), lands()], pools: ['', ''], battlefield: [[well, being('Monk', 'Monk', '1/1', '', '{W}'), being('Elf', 'Elf', '1/1', '', '{G}{G}{G}')], []] });
      tapFor(t, 0, 'Test Well', choice, give(1));
      return t.sc.state.players.map((p) => p.pool.map((u) => u.type).join(''));
    };
    expect([made(0), made(1)]).toStrictEqual([['W', 'C'], ['GGG', 'C']]);
  });
});

describe('mana kept until the end of combat (CR 500.5)', () => {
  it('is ordinary mana once combat is over, whatever kept it as combat ended (G13)', () => {
    const drum = being('Drummer', 'Goblin', '2/2', 'Firebending 1');
    const keep = thing('Vessel', 'Artifact', 'You don\'t lose unspent red mana as steps and phases end.');
    const doom = spell('Doom', 'Destroy target artifact.');
    const t = playTable({ libraries: [lands(), lands()], pools: ['', 'BB'], hands: [[doom], []], battlefield: [[drum, keep], []] });
    fight(t, [['Test Drummer', 1]]);
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
    t.cast(0, 'Test Doom', aimAt(['Test Vessel']));
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
    advance(t, (s) => s.turn.step === 'end');
    expect(t.sc.state.players[0]!.pool.length).toBe(0);
  });
});

describe('pairs of creatures (CR 702.95)', () => {
  const mate = being('Mate', 'Human', '2/2', 'Soulbond\nCreatures paired by ~ have indestructible.');
  const yes: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);
  const paired = (t: PlayTable, name: string): string | null => { const w = t.sc.find(name).paired?.with; return w === undefined ? null : t.names([w])[0] ?? null; };
  const rain = spell('Rain', '~ deals 2 damage to each creature.');
  it('a partner that is phased out is a partner still: no new pair is offered (G4)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[mate, ox('Ox'), spell('Fade', 'Target creature phases out.')], []], battlefield: [[ox('First')], []] });
    t.cast(0, 'Test Mate', yes);
    expect(paired(t, 'Test Mate')).toBe('Test First');
    t.cast(0, 'Test Fade', aimAt(['Test First']));
    t.cast(0, 'Test Ox', yes);
    expect(paired(t, 'Test Mate')).toBe('Test First');
    expect(paired(t, 'Test Ox')).toBe(null);
  });
  it('soulbond does not trigger without another unpaired creature of yours (G5)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[mate, ox('Ox')], []], battlefield: [[], [ox('Theirs')]] });
    const id = t.put(0, 'Test Mate');
    expect(id).toBeTruthy();
    t.d.pass(0); t.d.pass(1);
    expect([t.sc.find('Test Mate').zone, t.sc.state.zones.stack.length]).toStrictEqual(['battlefield', 0]);
    // The creature that comes later sets off the other half.
    t.cast(0, 'Test Ox', yes);
    expect(paired(t, 'Test Mate')).toBe('Test Ox');
  });
  it('a pair that has ended protects nobody from the damage already dealt (G20)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[mate, rain], [spell('Steal', 'Gain control of target creature until end of turn.')]], battlefield: [[ox('Ox')], []] });
    t.cast(0, 'Test Mate', yes);
    t.cast(0, 'Test Rain');
    expect(t.sc.find('Test Mate').zone).toBe('battlefield');
    t.d.pass(0);
    t.cast(1, 'Test Steal', aimAt(['Test Ox']));
    expect([t.sc.find('Test Mate').zone, t.sc.find('Test Ox').zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('an Aura that raises a creature enchants only a creature (CR 303.4c, 704.5m)', () => {
  it('and goes when what it raised is none (G19)', () => {
    const rouse = readCard('Test Rouse', 'Enchantment — Aura', '{1}', 'Enchant creature card in a graveyard\nWhen ~ enters, if it\'s on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with ~." Return enchanted creature card to the battlefield under your control and attach ~ to it. When ~ leaves the battlefield, that creature\'s controller sacrifices it.');
    const god = readCard('Test God', 'Legendary Enchantment Creature — God', '{3}', "Test God isn't a creature unless you control two or more Dragons.", '6/6');
    const raise = (card: CardSpec): (string | undefined)[] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[rouse], []], graveyards: [[card], []] });
      const id = t.sc.id(card.card.name);
      t.cast(0, 'Test Rouse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
      return [t.sc.find('Test Rouse').zone, t.sc.find(card.card.name).zone];
    };
    expect(raise(ox('Ox'))).toStrictEqual(['battlefield', 'battlefield']);
    expect(raise(god)).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('winning by drawing from an empty library (CR 614.1a, 704.5b)', () => {
  const scholar = being('Scholar', 'Wizard', '1/1', 'If you would draw a card while your library has no cards in it, you win the game instead.');
  it('is decided as the card would be drawn, not by what is there later (G21)', () => {
    const late = spell('Late', 'Draw a card. Return target creature card from your graveyard to the battlefield.');
    const t = playTable({ libraries: [[], lands()], hands: [[late], []], graveyards: [[scholar], []] });
    t.cast(0, 'Test Late', aimAt(['Test Scholar']));
    expect([0, 1].map((s) => t.sc.state.players[s]!.status)).toStrictEqual(['lost', 'playing']);
  });
  it('works for the draw of the draw step as well', () => {
    const t = playTable({ libraries: [lands(), []], battlefield: [[], [scholar]] });
    advance(t, (s) => s.result !== null);
    expect([0, 1].map((s) => t.sc.state.players[s]!.status)).toStrictEqual(['lost', 'playing']);
  });
});
