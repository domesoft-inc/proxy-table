// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: the fifteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { describe as logLine } from './log.js';
import type { Prompt } from './prompts.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, token, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const ox = (name: string): CardSpec => creature('Test ' + name, '{1}', 2, 2);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const no: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const questions = (t: PlayTable): [number, string][] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [[p.seat, p.body.text] as [number, string]] : []));
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
/** Plays on until that step of the turn, with nothing on the stack. */
const until = (t: PlayTable, step: string, choose?: Chooser): void => {
  advance(t, (s) => s.turn.step === step && !s.pending && s.zones.stack.length === 0, choose);
};
const pass = (t: PlayTable): void => { t.d.act(t.sc.state.turn.priority as number, { t: 'pass' }); };
/** Declares these attackers of the active player, and stops with what that triggered on the stack. */
const declare = (t: PlayTable, attacks: [string, number][]): void => {
  advance(t, (s) => s.zones.stack.length > 0, (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: attacks.map(([name, player]) => ({ id: t.sc.id(name), target: { player } })) } : undefined));
};

describe('"each opponent may ... Each opponent who doesn\'t ...": what is offered, and what a no leads to (CR 608.2d)', () => {
  const lord = readCard('Test Lord', 'Creature — Wizard', '{3}{B}', "At the beginning of your end step, each opponent may sacrifice a nontoken creature of their choice. Each opponent who doesn't loses 2 life for each instant and sorcery card in your graveyard.", '4/5');
  const spells = [readCard('Test Zap', 'Instant', '{R}', 'You gain 1 life.'), readCard('Test Rite', 'Sorcery', '{B}', 'You gain 1 life.')];
  const end = (choose: Chooser): PlayTable => {
    const t = playTable({ players: 4, libraries: [lands(), lands(), lands(), lands()], graveyards: [spells, [], [], []], battlefield: [[lord], [ox('Ox')], [token('Test Bug', 1, 1)], [ox('Elk')]] });
    until(t, 'end', choose);
    return t;
  };
  it('says both, and asks nobody who has no such creature (CR 609.3)', () => {
    const t = end((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
    expect(questions(t)).toStrictEqual([1, 3].map((seat) => [seat, 'You may: sacrifice a nontoken creature. If you do not: lose 4 life.']));
    expect([lives(t), zoneOf(t, 'Test Ox'), zoneOf(t, 'Test Bug'), zoneOf(t, 'Test Elk')]).toStrictEqual([[40, 40, 36, 36], 'graveyard', 'battlefield', 'battlefield']);
  });
  it('and what a yes leads to, where the card says that', () => {
    const gift = readCard('Test Gift', 'Sorcery', '{1}', 'Each opponent may discard a card. Each opponent who does draws two cards.');
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[gift], [ox('Ox')], [ox('Elk')]] });
    t.cast(0, 'Test Gift', no);
    expect(questions(t)).toStrictEqual([1, 2].map((seat) => [seat, 'You may: discard a card. If you do: draw two cards.']));
  });
});

describe('another player who may search is told for what (CR 608.2d, 702.124j)', () => {
  it('partner with', () => {
    const twin = readCard('Test Twin', 'Legendary Creature — Elf', '{2}{W}', 'Partner with Test Brother', '3/2');
    const t = playTable({ players: 3, libraries: [lands(), [ox('Brother'), ...lands()], lands()], hands: [[twin], [], []] });
    t.cast(0, 'Test Twin', both(aimAt([1]), both(yes, pick('Test Brother'))));
    const [asked, ...more] = questions(t);
    expect([asked?.[0], more]).toStrictEqual([1, []]);
    expect(asked?.[1]).toMatch(/^You may: search your library for a card named Test Brother.* hand/);
    expect(zoneOf(t, 'Test Brother')).toBe('hand');
  });
});

describe('a copy of a token you control, with none to choose (CR 609.3)', () => {
  const mirror = readCard('Test Mirror', 'Enchantment', '{1}', "Whenever you cast a noncreature spell, create a token that's a copy of a non-Saga token you control.");
  const zap = readCard('Test Zap', 'Instant', '{R}', 'You gain 1 life.');
  const cast = (mine: CardSpec[]): PlayTable => {
    const t = playTable({ hands: [[zap], []], battlefield: [[mirror, ...mine], [token('Test Fly', 1, 1)]] });
    t.cast(0, 'Test Zap');
    return t;
  };
  it('nothing is created, and nobody is told to do it by hand', () => {
    const t = cast([ox('Ox')]);
    expect(t.asked.filter((p) => p.body.k !== 'pay')).toStrictEqual([]);
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Mirror', 'Test Ox', 'Test Fly']);
  });
  it('with one it is copied', () => {
    expect(cast([token('Test Bug', 1, 1)]).sc.all('Test Bug', { zone: 'battlefield' })).toHaveLength(2);
  });
});

describe('"You may put that card onto the battlefield. If you don\'t, put it into your hand", of an Aura revealed', () => {
  const song = readCard('Test Song', 'Enchantment — Aura', '{3}{G}', "Enchant creature\nWhenever enchanted creature attacks, reveal cards from the top of your library until you reveal an Aura card. You may put that card onto the battlefield. If you don't, put it into your hand. Put the rest on the bottom of your library in a random order.");
  const sing = (enchant: string, choose: Chooser): PlayTable => {
    const t = playTable({ libraries: [[basic('Forest'), readCard('Test Veil', 'Enchantment — Aura', '{1}', 'Enchant ' + enchant), ox('Deep')], lands()], battlefield: [[placed(song, { attachedTo: 'Test Ox' }), ox('Ox')], []] });
    fight(t, [['Test Ox', 1]], [], choose);
    return t;
  };
  it('one that can enchant nothing was not put there: it goes to the hand (CR 303.4g, 608.2c)', () => {
    const t = sing('planeswalker', yes);
    expect([zoneOf(t, 'Test Veil'), zoneOf(t, 'Forest')]).toStrictEqual(['hand', 'library']);
  });
  it('one that can goes there, and one not wanted goes to the hand', () => {
    const t = sing('creature', yes);
    expect([zoneOf(t, 'Test Veil'), t.sc.find('Test Veil').attachedTo]).toStrictEqual(['battlefield', { obj: t.sc.id('Test Ox') }]);
    expect(zoneOf(sing('creature', no), 'Test Veil')).toBe('hand');
  });
  it('the question names the card, which does not return from anywhere (CR 608.2d)', () => {
    expect(questions(sing('creature', no))).toStrictEqual([[0, 'You may: put Test Veil onto the battlefield. If you do not: put it into your hand.']]);
  });
});

describe('"if two or more of those creatures are attacking you ..." is asked again as the ability resolves (CR 603.4, 506.4)', () => {
  const toll = readCard('Test Toll', 'Creature — Bird', '{2}', 'Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or planeswalkers you control, that opponent loses 3 life and you draw a card.', '1/1');
  const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
  const raid = (at: number[], killed: string | null): number[] => {
    const names = ['Raider A', 'Raider B', 'Raider C'];
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[], [kill], []], battlefield: [names.map(ox), [toll, basic('Swamp')], []] });
    declare(t, names.map((n, i) => ['Test ' + n, at[i] as number]));
    if (killed !== null) {
      while (t.sc.state.turn.priority !== 1) pass(t);
      t.cast(1, 'Test Kill', aimAt([killed]));
    }
    t.settle();
    return [t.life(0), t.names(t.hand(1)).filter((n) => n === 'Plains').length];
  };
  it('one of two gone in response: nothing happens', () => {
    expect(raid([1, 1, 2], 'Test Raider A')).toStrictEqual([40, 0]);
  });
  it('two still there, or nothing done: it does', () => {
    expect(raid([1, 1, 1], 'Test Raider A')).toStrictEqual([37, 1]);
    expect(raid([1, 1, 2], 'Test Raider C')).toStrictEqual([37, 1]);
    expect(raid([1, 1, 2], null)).toStrictEqual([37, 1]);
  });
});

describe('attaching with nothing to attach to cannot be chosen (CR 608.2d, 701.3)', () => {
  const smith = readCard('Test Smith', 'Sorcery', '{W}', 'Look at the top three cards of your library. You may put an Aura or Equipment card from among them onto the battlefield. If an Equipment is put onto the battlefield this way, you may attach it to a creature you control. Put the rest of those cards on the bottom of your library in a random order.');
  const sword = readCard('Test Sword', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {2}');
  const forge = (mine: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: [[sword, ...lands()], []], hands: [[smith], []], battlefield: [mine, [ox('Elk')]] });
    t.cast(0, 'Test Smith', both(pick('Test Sword'), yes));
    return t;
  };
  it('not asked without a creature of one\'s own', () => {
    const t = forge([]);
    expect([questions(t), zoneOf(t, 'Test Sword'), t.sc.find('Test Sword').attachedTo]).toStrictEqual([[], 'battlefield', null]);
  });
  it('asked with one', () => {
    const t = forge([ox('Ox')]);
    expect([questions(t).length, t.sc.find('Test Sword').attachedTo]).toStrictEqual([1, { obj: t.sc.id('Test Ox') }]);
  });
});
