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

describe('cards looked at with none that fits: the looker still sees them, and the others learn nothing (CR 701.20e, 400.2)', () => {
  const smith = readCard('Test Smith', 'Sorcery', '{W}', 'Look at the top three cards of your library. You may put an Aura or Equipment card from among them onto the battlefield. If an Equipment is put onto the battlefield this way, you may attach it to a creature you control. Put the rest of those cards on the bottom of your library in a random order.');
  const drake = readCard('Test Drake', 'Creature — Dragon', '{4}{R}', 'Whenever Test Drake attacks, look at the top two cards of your library. You may cast an instant or sorcery spell with mana value less than or equal to Test Drake\'s power from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.', '3/5');
  const sword = readCard('Test Sword', 'Artifact — Equipment', '{1}', 'Equip {2}');
  const zap = readCard('Test Zap', 'Instant', '{R}', 'You gain 1 life.');
  const listen = (t: PlayTable): string[] => {
    const heard: string[] = [];
    const { act } = t.d;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      for (const v of [1, null]) heard.push(JSON.stringify([viewFor(r.state, t.sc.lib, v), eventsFor(r.state, t.sc.lib, v, r.events)]));
      return r;
    };
    return heard;
  };
  /** What seat 1 and a spectator have been sent when the question is open, and what seat 0 sees then of the cards. */
  const open = (t: PlayTable, heard: readonly string[]): { others: string; seen: string[]; prompt: Prompt | undefined } => {
    const prompt = t.sc.state.pending?.prompts[0];
    const others = heard.join('\n');
    const mine = JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0));
    return { others, prompt, seen: ['Test Sword', 'Test Zap', 'Test Ox', 'Test Elk'].filter((n) => mine.includes(n)) };
  };
  const smithed = (library: CardSpec[]) => {
    const t = playTable({ libraries: [[...library, ...lands()], []], hands: [[smith], []] });
    const heard = listen(t);
    t.put(0, 'Test Smith');
    while (!t.sc.state.pending) pass(t);
    return { ...open(t, heard), t };
  };
  it('"you may put an Aura or Equipment card from among them"', () => {
    const none = smithed([ox('Ox'), ox('Elk')]);
    expect(none.prompt).toMatchObject({ seat: 0, private: true, body: { k: 'chooseObjects', from: [], max: 0, text: 'You are looking at these cards. None of them can be chosen to put onto the battlefield.' } });
    expect(none.seen).toStrictEqual(['Test Ox', 'Test Elk']);
    expect(none.others).toBe(smithed([sword, ox('Elk')]).others);
    none.t.settle();
    expect([zoneOf(none.t, 'Test Ox'), none.t.sc.state.zones.stack]).toStrictEqual(['library', []]);
  });
  it('"you may cast an instant or sorcery spell from among them"', () => {
    const dragon = (library: CardSpec[]) => {
      const t = playTable({ libraries: [[...library, ...lands()], lands()], battlefield: [[drake], []] });
      const heard = listen(t);
      declare(t, [['Test Drake', 1]]);
      while (!t.sc.state.pending) pass(t);
      return open(t, heard);
    };
    const none = dragon([ox('Ox'), ox('Elk')]);
    expect(none.prompt).toMatchObject({ seat: 0, private: true, body: { k: 'chooseObjects', from: [], max: 0, text: 'You are looking at these cards. None of them can be cast.' } });
    expect(none.seen).toStrictEqual(['Test Ox', 'Test Elk']);
    expect(none.others).toBe(dragon([zap, ox('Elk')]).others);
  });
  it('of cards everybody has seen nothing is asked', () => {
    const mill = readCard('Test Sift', 'Sorcery', '{1}', 'Reveal the top three cards of your library. You may put an artifact card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.');
    const t = playTable({ libraries: [[ox('Ox'), ox('Elk'), ...lands()], []], hands: [[mill], []] });
    t.cast(0, 'Test Sift');
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects' && /None of them/.test(p.body.text))).toStrictEqual([]);
  });
});

describe('an Incubator token enters with its counters (CR 701.53a, 122.6)', () => {
  const brood = readCard('Test Brood', 'Sorcery', '{2}', 'Incubate 3.');
  const made = (...mine: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[brood], []], battlefield: [mine, []] });
    t.cast(0, 'Test Brood');
    return t;
  };
  it('so what sees it enter sees them, and they are not put on it a second time', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[brood], []] });
    const events: unknown[] = [];
    const { act } = t.d;
    t.d.act = (seat, action) => { const r = act(seat, action); events.push(...r.events.filter((e) => e.e.k === 'counters').map((e) => e.e)); return r; };
    t.cast(0, 'Test Brood');
    expect([countersOf(t, 'Incubator'), events]).toStrictEqual([3, []]);
  });
  it('what adds to counters adds to them once, and "whenever counters are put on" triggers once', () => {
    const more = readCard('Test More', 'Enchantment', '{G}', 'If one or more +1/+1 counters would be put on a permanent you control, that many plus one +1/+1 counters are put on it instead.');
    const glad = readCard('Test Glad', 'Enchantment', '{G}', 'Whenever one or more +1/+1 counters are put on a permanent you control, you gain 1 life.');
    const t = made(more, glad);
    expect([countersOf(t, 'Incubator'), t.life(0)]).toStrictEqual([4, 41]);
  });
  it('each token of a doubled one has them; incubate 0 makes one without', () => {
    const twice = readCard('Test Twice', 'Enchantment', '{G}', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
    expect(made(twice).sc.all('Incubator').map((o) => o.counters)).toStrictEqual([{ '+1/+1': 3 }, { '+1/+1': 3 }]);
    const husk = readCard('Test Husk', 'Sorcery', '{X}{G}', 'Incubate X.');
    const t = playTable({ hands: [[husk], []] });
    t.cast(0, 'Test Husk', (p) => (p.body.k === 'x' ? { k: 'x', x: 0 } : undefined));
    expect(t.sc.find('Incubator').counters).toStrictEqual({});
  });
});

describe('a spell that may be cast for nothing, and its mana cost (CR 118.9, 601.2b)', () => {
  const rite = readCard('Test Rite', 'Sorcery', '{3}{R}', 'If you control a commander, you may cast this spell without paying its mana cost.\nYou gain 5 life.');
  const ways = (n: number, extra: CardSpec[] = []): string[] => {
    const t = playTable({ pools: ['', ''], hands: [[rite], []], battlefield: [[commander('Test Lord', '{3}', 3, 3), ...extra, ...Array.from({ length: n }, () => basic('Mountain'))], []] });
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.life(0)).toBe(45);
    return t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []));
  };
  it('the mana cost is not offered to a player who cannot pay it', () => {
    expect([ways(0), ways(3)]).toStrictEqual([[], []]);
  });
  it('and is to one who can: "may" is a choice', () => {
    expect(ways(4)).toStrictEqual(['Pay its mana cost {3}{R}', 'Cast it without paying its mana cost']);
  });
});

describe('the proposed payment makes no more mana than it needs, where it can (CR 106.4, 605.3a)', () => {
  const rock = (name: string, text: string): CardSpec => readCard(name, 'Artifact', '{0}', text);
  const twin = rock('Test A Twin', '{T}: Add {C}{C}.');
  const single = rock('Test B Single', '{T}: Add one mana of any color.');
  const thing = (cost: string): CardSpec => readCard('Test Thing', 'Artifact', cost, 'You gain 1 life.'.replace(/.*/, '{T}: Add {C}.'));
  /** What is tapped or gone, and what floats, after paying that cost with those. */
  const paid = (cost: string, ...mine: CardSpec[]): unknown[] => {
    const t = playTable({ pools: ['', ''], hands: [[thing(cost)], []], battlefield: [mine, []] });
    const before = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.card);
    t.cast(0, 'Test Thing');
    const used = mine.map((c) => c.card.name).filter((name, i) => { const o = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).find((x) => x?.card === before[i]); return o === undefined || o.status.tapped || name === ''; });
    return [used, t.sc.state.players[0]?.pool.length];
  };
  it('a one-mana source for a single symbol', () => {
    expect(paid('{1}', twin, single)).toStrictEqual([['Test B Single'], 0]);
    expect(paid('{3}', twin, { ...twin, card: { ...twin.card, name: 'Test A Twin Two' } }, single)[1]).toBe(0);
  });
  it('the larger one where it is needed, or where there is no other', () => {
    expect(paid('{2}', twin)).toStrictEqual([['Test A Twin'], 0]);
    expect(paid('{1}', twin)).toStrictEqual([['Test A Twin'], 1]);
  });
  it('a creature is not tapped to spare one mana of an artifact', () => {
    expect(paid('{1}', twin, readCard('Test Elf', 'Creature — Elf', '{G}', '{T}: Add {G}.', '1/1'))).toStrictEqual([['Test A Twin'], 1]);
  });
  it('of Treasures that make two, one that makes one for the last symbol', () => {
    const drake = readCard('Test Drake', 'Creature — Dragon', '{5}', 'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."', '4/4');
    const treasure = (n: string): CardSpec => readCard('Test T' + n, 'Artifact — Treasure', '{0}', '{T}, Sacrifice this artifact: Add one mana of any color.');
    const [used, floats] = paid('{3}', drake, treasure('1'), treasure('2'), treasure('3'));
    expect([(used as string[]).length, floats]).toStrictEqual([2, 0]);
    expect(paid('{1}', drake, treasure('1'))[1]).toBe(0);
  });
});

describe('what only one player may know stays with that player (CR 400.2, 701.20e)', () => {
  type Allowed = Record<string, readonly number[] | 'all'>;
  /** Plays, and reads after every action what each seat and a spectator are sent: the names and hidden ids that are not theirs. */
  const leaks = (t: PlayTable, allowed: Allowed, play: () => void): string[] => {
    const out = new Set<string>();
    const { act } = t.d;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      const { lib } = t.sc;
      for (const v of [0, 1, 2, null]) {
        const text = JSON.stringify([viewFor(r.state, lib, v), eventsFor(r.state, lib, v, r.events)]);
        for (const [name, who] of Object.entries(allowed)) {
          if (who === 'all' || (v !== null && who.includes(v))) continue;
          if (text.includes(name)) out.add(v + ' reads ' + name);
          for (const o of Object.values(r.state.objects)) if ((o.zone === 'library' || o.zone === 'hand') && o.card !== null && lib.defs[r.state.cards[o.card]?.def ?? '']?.name === name && text.includes('"' + o.id + '"')) out.add(v + ' sees the id of ' + name);
        }
      }
      for (const name of Object.keys(allowed)) if (allowed[name] !== 'all' && r.events.some((e) => e.vis === 'public' && (logLine(r.state, lib, e, ['P0', 'P1', 'P2']) ?? '').includes(name))) out.add('the log says ' + name);
      return r;
    };
    play();
    return [...out];
  };
  const hidden = (...names: string[]): CardSpec[] => names.map((n) => creature('Hidden ' + n, '{1}', 1, 1));
  it('cards looked at as a creature attacks, one of them taken or none', () => {
    const knight = readCard('Test Knight', 'Creature — Cat Knight', '{2}{W}', 'Whenever this creature attacks, look at the top three cards of your library. You may put an Aura or Equipment card from among them onto the battlefield. If an Equipment is put onto the battlefield this way, you may attach it to a creature you control. Put the rest of those cards on the bottom of your library in a random order.', '3/3');
    const blade = readCard('Hidden Sword', 'Artifact — Equipment', '{1}', 'Equip {2}');
    for (const [top, choose, blades] of [[[blade, ...hidden('A', 'B')], no, [0]], [hidden('C', 'A', 'B'), no, [0]], [[blade, ...hidden('A', 'B')], both(pick('Hidden Sword'), yes), 'all']] as const) {
      const t = playTable({ players: 3, libraries: [[...top, ...hidden('Under'), ...lands()], lands(), lands()], battlefield: [[knight], [], []] });
      expect(leaks(t, { 'Hidden A': [0], 'Hidden B': [0], 'Hidden C': [0], 'Hidden Sword': blades, 'Hidden Under': [] }, () => fight(t, [['Test Knight', 1]], [], choose))).toStrictEqual([]);
    }
  });
  it('a card another player exiles from their library and one casts: not the one under it, not before a yes either', () => {
    const relm = readCard('Test Painter', 'Legendary Creature — Human Wizard', '{2}{R}', '{2}{R}, {T}: Target opponent exiles cards from the top of their library until they exile an instant, sorcery, or creature card. You may cast that card without paying its mana cost. If you cast a creature spell this way, it gains haste and "At the beginning of the end step, sacrifice this creature." Activate only as a sorcery.', '3/3');
    for (const answer of [yes, no]) {
      const t = playTable({ players: 3, libraries: [lands(), [basic('Forest'), ...hidden('Top', 'Under')], lands()], battlefield: [[relm], [], []] });
      expect(leaks(t, { 'Hidden Under': [] }, () => t.activate(0, 'Test Painter', 0, both(aimAt([1]), answer)))).toStrictEqual([]);
      expect(zoneOf(t, 'Hidden Top')).toBe(answer === yes ? 'battlefield' : 'exile');
    }
  });
});
