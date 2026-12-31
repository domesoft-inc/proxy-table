// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: the thirteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { describe as logLine } from './log.js';
import { aimAt, both, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import type { Answer, Prompt } from './prompts.js';
import { basic, commander, creature, placed, token, type CardSpec, type Placed } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const toCommand = (move: boolean): Chooser => (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined);

describe('"its controller", of a permanent put into a hand or a library that is no object there (CR 608.2h, 111.7, 903.9b)', () => {
  const ways = [
    "Return target creature to its owner's hand.", "Put target creature on the bottom of its owner's library.",
    "Shuffle target creature into its owner's library.", 'The owner of target creature shuffles it into their library.',
  ];
  /** The life totals after "... Its controller loses 3 life." and "... Its owner gains 1 life." of a creature that seat 1 owns. */
  const after = (way: string, what: CardSpec | Placed, move = true): number[][] => ['Its controller loses 3 life.', 'Its owner gains 1 life.'].map((then) => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Push', 'Sorcery', '{1}', way + ' ' + then)], []], battlefield: [[], [what]] });
    t.cast(0, 'Test Push', toCommand(move));
    expect(t.sc.state.zones.battlefield).toStrictEqual([]);
    return lives(t);
  });
  const theirs = [[40, 37], [40, 41]];
  it.each(ways)('%s', (way) => {
    expect(after(way, creature('Test Ox', '{1}', 2, 2))).toStrictEqual(theirs);
    expect(after(way, token('Test Bug', 1, 1))).toStrictEqual(theirs);
    // A commander, whether it goes to the command zone instead or not.
    for (const move of [true, false]) expect(after(way, commander('Test Lord', '{3}', 3, 3), move)).toStrictEqual(theirs);
    // One that seat 0 had taken: who last controlled it, and who owns it.
    expect(after(way, placed(creature('Test Ox', '{1}', 2, 2), { controller: 0 }))).toStrictEqual([[37, 40], [40, 41]]);
  });
});

describe('"the rest on the bottom of their library in any order" is a choice of the player whose library it is (CR 401.4)', () => {
  const rod = readCard('Test Rod', 'Artifact', '{3}', "{2}{U}, {T}: Put target creature on the bottom of its owner's library. That creature's controller reveals cards from the top of their library until they reveal a creature card. The player puts that card onto the battlefield and the rest on the bottom of their library in any order. Activate only as a sorcery.");
  const card = (name: string): CardSpec => (name.startsWith('Ox') ? creature('Test ' + name, '{1}', 2, 2) : basic('Plains', 'Test ' + name));
  /** seat 1's library from the top down. answer: the order chosen, by name. */
  const poke = (library: string[], what: CardSpec, answer: string[] = []): PlayTable => {
    const t = playTable({ libraries: [[], library.map(card)], battlefield: [[rod], [what]] });
    t.activate(0, 'Test Rod', 0, both(toCommand(true), (p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: answer.map((n) => t.sc.id('Test ' + n)) } : undefined)));
    return t;
  };
  const library = (t: PlayTable): string[] => t.names([...(t.sc.state.zones.library[1] ?? [])].reverse()).map((n) => n.slice(5));
  const orders = (t: PlayTable): unknown[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? [[p.seat, p.body.from.length, p.private === true]] : []));
  it('asked with two or more, in private: the order is not told, though everyone has seen the cards', () => {
    const t = poke(['One', 'Two', 'Three', 'Ox', 'Deep'], creature('Test Old', '{1}', 1, 1), ['Three', 'One']);
    expect(orders(t)).toStrictEqual([[1, 3, true]]);
    expect(library(t)).toStrictEqual(['Deep', 'Old', 'Three', 'One', 'Two']);
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Rod', 'Test Ox']);
  });
  it('not asked for one card, and as they lie when nothing is said', () => {
    expect(orders(poke(['One', 'Ox', 'Deep'], creature('Test Old', '{1}', 1, 1)))).toStrictEqual([]);
    expect(library(poke(['One', 'Two', 'Ox', 'Deep'], creature('Test Old', '{1}', 1, 1)))).toStrictEqual(['Deep', 'Old', 'One', 'Two']);
  });
  it('a token or a commander has a controller too, who reveals', () => {
    expect(library(poke(['One', 'Ox', 'Deep'], token('Test Bug', 1, 1)))).toStrictEqual(['Deep', 'One']);
    expect(library(poke(['One', 'Ox', 'Deep'], commander('Test Lord', '{3}', 3, 3)))).toStrictEqual(['Deep', 'One']);
  });
});

describe('a question about targets names the card itself (CR 201.5, 601.2c)', () => {
  const small = (n: number): CardSpec[] => Array.from({ length: n }, (_, i) => creature('Test Ox ' + i, '{1}', 1, 1));
  const asked = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs.map((r) => r.text) : []));
  it('for an activated ability and a copy of it', () => {
    const cage = readCard('Test Cage', 'Creature — Construct', '{3}', "{1}: Destroy target creature with power less than Test Cage's power.", '3/3');
    const t = playTable({ libraries: lands(2), hands: [[], [readCard('Test Echo', 'Instant', '{U}', 'Copy target activated ability. You may choose new targets for the copy.')]], battlefield: [[cage], small(3)] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Cage'), ability: 0 });
    const first = t.sc.state.pending?.prompts[0];
    expect(first?.body.k === 'targets' && first.body.reqs[0]?.text).toBe("target creature with power less than Test Cage's power");
    while (t.sc.state.pending) {
      const p = t.sc.state.pending.prompts[0] as Prompt;
      t.d.act(0, { t: 'answer', prompt: p.id, answer: p.body.k === 'targets' ? { k: 'targets', chosen: [(p.body.legal[0] ?? []).slice(0, 1)] } : p.default as Answer });
    }
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Echo');
    expect(asked(t)).toContain("target creature with power less than Test Cage's power");
    expect(asked(t).join()).not.toContain('~');
  });
  it('for a triggered ability', () => {
    const cage = readCard('Test Cage', 'Creature — Construct', '{3}', "Whenever you gain life, destroy target creature with power less than or equal to Test Cage's power.", '3/3');
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Balm', 'Instant', '{W}', 'You gain 1 life.')], []], battlefield: [[cage], small(2)] });
    t.cast(0, 'Test Balm');
    expect(asked(t)).toStrictEqual(["target creature with power less than or equal to Test Cage's power"]);
  });
});

describe('a triggered ability none of whose modes has a legal target is removed and nobody is asked (CR 603.3c, 700.2b)', () => {
  const smith = (choose: string, more = ''): CardSpec => readCard('Test Smith', 'Creature — Human', '{2}', 'When Test Smith enters, ' + choose + ' —\n• Destroy target artifact an opponent controls.\n• Tap target creature an opponent controls.' + more, '3/3');
  const rock = readCard('Test Rock', 'Artifact', '{1}', '');
  /** The modes offered, with what is left of the board of seat 1. */
  const enter = (card: CardSpec, theirs: CardSpec[], modes = [0]): unknown[] => {
    const t = playTable({ libraries: lands(2), hands: [[card], []], battlefield: [[], theirs] });
    t.cast(0, 'Test Smith', (p) => (p.body.k === 'modes' ? { k: 'modes', modes } : undefined));
    return [t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.texts.map((x) => x.endsWith('(nothing to target)'))] : [])), t.names(t.sc.state.zones.graveyard[1] ?? []), t.sc.state.zones.stack.length];
  };
  it('"choose one" with nothing to target, and with something for one of them', () => {
    expect(enter(smith('choose one'), [])).toStrictEqual([[], [], 0]);
    expect(enter(smith('choose one'), [rock])).toStrictEqual([[[false, true]], ['Test Rock'], 0]);
  });
  it('a mode without a target can always be chosen', () => {
    expect(enter(smith('choose one', '\n• You gain 2 life.'), [], [2])).toStrictEqual([[[true, true, false]], [], 0]);
  });
  it('"choose two" needs two that can be chosen', () => {
    expect(enter(smith('choose two'), [rock])).toStrictEqual([[], [], 0]);
    expect(enter(smith('choose two'), [rock, creature('Test Ox', '{1}', 1, 1)], [0, 1])).toStrictEqual([[[false, false]], ['Test Rock'], 0]);
  });
});

describe('"Creatures you control can\'t have -1/-1 counters put on them" (CR 614.17, 122.6)', () => {
  const angel = readCard('Test Angel', 'Artifact Creature — Angel', '{3}', "Creatures you control can't have -1/-1 counters put on them.", '3/3');
  const kill = (name = 'Test Kill'): CardSpec => readCard(name, 'Instant', '{B}', 'Destroy target creature.');
  /** The counters on the creature of that name, null when it is not on the battlefield. */
  const on = (t: PlayTable, name: string): Record<string, number> | null => t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).flatMap((o) => (o && t.names([o.id])[0] === name ? [o.counters] : []))[0] ?? null;
  const dies = (rules: CardSpec[], what: CardSpec): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[kill(), kill('Test Slay')], []], battlefield: [[what, ...rules], []] });
    t.cast(0, 'Test Kill', aimAt([what.card.name]));
    return t;
  };
  it('a creature that persists comes back without one, and so persists again', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{1}', 'Persist', '2/2');
    expect(on(dies([], imp), 'Test Imp')).toStrictEqual({ '-1/-1': 1 });
    const t = dies([angel], imp);
    expect(on(t, 'Test Imp')).toStrictEqual({});
    t.cast(0, 'Test Slay', aimAt(['Test Imp']));
    expect(on(t, 'Test Imp')).toStrictEqual({});
  });
  it('another kind of counter still comes with it, and it speaks of creatures only', () => {
    expect(on(dies([angel], readCard('Test Elf', 'Creature — Elf', '{1}', 'Undying', '2/2')), 'Test Elf')).toStrictEqual({ '+1/+1': 1 });
    const cast = (rules: CardSpec[], card: CardSpec): Record<string, number> | null => {
      const t = playTable({ libraries: lands(2), hands: [[card], []], battlefield: [rules, []] });
      t.cast(0, card.card.name);
      return on(t, card.card.name);
    };
    const enters = (type: string, pt?: string): CardSpec => readCard('Test Husk', type, '{2}', 'This permanent enters with two -1/-1 counters on it.', pt);
    expect(cast([], enters('Creature — Horror', '5/5'))).toStrictEqual({ '-1/-1': 2 });
    expect(cast([angel], enters('Creature — Horror', '5/5'))).toStrictEqual({});
    expect(cast([angel], enters('Artifact'))).toStrictEqual({ '-1/-1': 2 });
  });
  it('"you may put a -1/-1 counter on a creature you control. If you do, ..." is not offered (CR 608.2d)', () => {
    const offer = (text: string, board: CardSpec[], pick?: string): unknown[] => {
      const t = playTable({ libraries: lands(2), hands: [[readCard('Test Pact', 'Sorcery', '{B}', text)], []], battlefield: [board, []] });
      t.cast(0, 'Test Pact', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' && pick ? { k: 'chooseObjects', objs: [t.sc.id(pick)] } : undefined));
      return [t.asked.filter((p) => p.body.k === 'yesNo').length, t.hand(0).length];
    };
    const ox = creature('Test Ox', '{1}', 3, 3);
    for (const text of ['You may put a -1/-1 counter on a creature you control. If you do, draw two cards.', 'You may blight 1. If you do, draw two cards.']) {
      expect(offer(text, [ox])).toStrictEqual([1, 2]);
      expect(offer(text, [ox, angel])).toStrictEqual([0, 0]);
    }
  });
});

describe('"that ability triggers an additional time", of a permanent that dies in the same event (CR 603.10a, 603.2d)', () => {
  const shaman = (text: string): CardSpec => readCard('Test Shaman', 'Creature — Orc Shaman', '{1}', text, '1/1');
  const prodigy = readCard('Test Prodigy', 'Creature — Human Wizard', '{2}', 'If a triggered ability of a Shaman or another Wizard you control triggers, that ability triggers an additional time.', '1/3');
  const warden = readCard('Test Warden', 'Creature — Human', '{2}', 'If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.', '1/3');
  const life = (sweep: string, board: CardSpec[], ...then: string[]): number => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Sweep', 'Sorcery', '{B}', sweep), readCard('Test Slay', 'Instant', '{B}', 'Destroy target creature.')], []], battlefield: [board, []] });
    for (const at of then) t.cast(0, 'Test Slay', aimAt([at]));
    t.cast(0, 'Test Sweep');
    return t.life(0) - 40;
  };
  const dies = shaman('When Test Shaman dies, you gain 5 life.');
  it('counts for an ability that looks back at the board before the event', () => {
    expect(life('Destroy all creatures.', [dies])).toBe(5);
    expect(life('Destroy all creatures.', [dies, prodigy])).toBe(10);
    expect(life('Destroy all creatures.', [dies, warden])).toBe(10);
    expect(life('Destroy all creatures.', [dies, prodigy, warden])).toBe(15);
  });
  it('and not when it had left before', () => {
    expect(life('Destroy all creatures.', [dies, prodigy], 'Test Prodigy')).toBe(5);
  });
  it('an ability that does not look back asks what there is now', () => {
    const totem = readCard('Test Totem', 'Kindred Enchantment — Shaman', '{1}', 'Whenever you gain life, you draw a card.');
    const drawn = (sweep: string): number => {
      const t = playTable({ libraries: lands(2), hands: [[readCard('Test Sweep', 'Sorcery', '{B}', sweep)], []], battlefield: [[totem, prodigy], []] });
      t.cast(0, 'Test Sweep');
      return t.hand(0).length;
    };
    expect(drawn('You gain 1 life. Destroy all creatures.')).toBe(2);
    expect(drawn('Destroy all creatures. You gain 1 life.')).toBe(1);
  });
});

describe('the proposed payment sacrifices no more Treasures than it needs (CR 601.2g, 605.3a)', () => {
  const treasure = (name: string): CardSpec => readCard(name, 'Artifact — Treasure', '{0}', '{T}, Sacrifice this artifact: Add one mana of any color.');
  const drake = readCard('Test Drake', 'Creature — Dragon', '{5}', 'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."', '4/4');
  /** How many Treasures are left, of three, after casting something of that cost with nothing else to pay with. */
  const left = (cost: string, ...board: CardSpec[]): number => {
    const t = playTable({ pools: ['', ''], libraries: lands(2), hands: [[readCard('Test Spark', 'Sorcery', cost, 'You gain 1 life.')], []], battlefield: [[treasure('Test Gem A'), treasure('Test Gem B'), treasure('Test Gem C'), ...board], []] });
    t.cast(0, 'Test Spark');
    expect(t.life(0)).toBe(41);
    return t.names(t.sc.state.zones.battlefield).filter((n) => n.startsWith('Test Gem')).length;
  };
  it('one that makes two mana at once pays for two', () => {
    expect(left('{R}{R}', drake)).toBe(2);
    expect(left('{2}{R}{R}', drake)).toBe(1);
    expect(left('{R}{G}', drake)).toBe(1);
    expect(left('{R}', drake)).toBe(2);
  });
  it('and without such an ability each pays for one', () => {
    expect(left('{R}{R}')).toBe(1);
  });
  it('a land that can pay is still tapped first', () => {
    expect(left('{W}{W}', drake, basic('Plains'), basic('Plains'))).toBe(3);
  });
});

describe('a question says what a yes leads to and what a choice is for (CR 608.2d)', () => {
  const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
  const asked = (text: string, board: CardSpec[] = [], hand: CardSpec[] = []): string[] => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Lesson', 'Sorcery', '{1}', text), ...hand], []], battlefield: [board, []] });
    t.cast(0, 'Test Lesson', yes);
    return t.asked.flatMap((p) => (p.body.k === 'yesNo' || p.body.k === 'chooseObjects' ? [p.body.text] : []));
  };
  const tokens = [token('Test Bug', 1, 1), token('Test Cow', 2, 2)];
  it('"if you do", "when you do" and "if you don\'t"', () => {
    expect(asked('You may discard a card. If you do, draw two cards.', [], [basic('Plains')])).toStrictEqual(['You may: discard a card. If you do: draw two cards.']);
    expect(asked('You may sacrifice a creature. When you do, you gain 3 life.', [creature('Test Ox', '{1}', 2, 2)])[0]).toBe('You may: sacrifice a creature. If you do: gain 3 life.');
    expect(asked("You may discard a card. If you don't, you lose 2 life.", [], [basic('Plains')])).toStrictEqual(['You may: discard a card. If you do not: lose 2 life.']);
    expect(asked('You may gain 2 life.')).toStrictEqual(['You may: gain 2 life']);
  });
  it('with demonstrate, that an opponent copies the spell too (CR 702.144a)', () => {
    expect(asked('Demonstrate\nYou gain 1 life.')[0]).toBe('You may: copy Test Lesson. You may choose new targets for the copy. If you do: choose an opponent, then that player copies Test Lesson. They may choose new targets for the copy.');
  });
  it('another player reads whose cards they are', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Lesson', 'Sorcery', '{1}', 'Target opponent may draw a card. If they do, you draw two cards.')], []] });
    t.cast(0, 'Test Lesson', yes);
    expect(t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [[p.seat, p.body.text]] : []))).toStrictEqual([[1, 'You may: draw a card. If you do: Seat 1 draws two cards.']]);
  });
  it('a token chosen for others to become copies of, and for populate (CR 701.36a)', () => {
    expect(asked('You may choose a token you control. If you do, each other token you control becomes a copy of that token.', tokens)).toStrictEqual(['You may: choose a token you control. If you do: each token you control other than it becomes a copy of it.', 'Choose one of these to copy.']);
    expect(asked('Populate.', tokens)).toStrictEqual(['Choose one of these to copy.']);
  });
});

describe('what only one player may know stays with that player (CR 400.2, 701.20e)', () => {
  type Allowed = Record<string, readonly number[] | 'all'>;
  /** Plays, and says every card a seat or the spectator was given by name or by the id of a hidden object and may not know: in the views with their questions, the events and the log. */
  const leaks = (t: PlayTable, allowed: Allowed, play: () => void): string[] => {
    const out = new Set<string>();
    const act = t.d.act;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      const { lib } = t.sc;
      for (const v of [0, 1, 2, null]) {
        const text = [viewFor(r.state, lib, v), eventsFor(r.state, lib, v, r.events)].map((x) => JSON.stringify(x)).join() + r.events.map((ev) => logLine(r.state, lib, ev, ['P0', 'P1', 'P2']) ?? '').join();
        for (const [name, who] of Object.entries(allowed)) {
          if (who === 'all' || (v !== null && who.includes(v))) continue;
          if (text.includes(name)) out.add((v === null ? 'spectator' : 'seat ' + v) + ' reads ' + name);
          for (const o of Object.values(r.state.objects)) {
            if ((o.zone === 'library' || o.zone === 'hand') && o.card !== null && lib.defs[r.state.cards[o.card]?.def ?? '']?.name === name && text.includes('"' + o.id + '"')) out.add((v === null ? 'spectator' : 'seat ' + v) + ' holds the id of ' + name);
          }
        }
      }
      return r;
    };
    play();
    return [...out];
  };
  const hid = (...names: string[]): CardSpec[] => names.map((n) => creature('Hid ' + n, '{1}', 1, 1));
  const surge = (allowed: Allowed): string[] => {
    const t = playTable({ players: 3, libraries: [hid('A', 'B', 'C', 'D', 'E'), [], []], hands: [[readCard('Test Surge', 'Instant', '{U}', 'Draw four cards, then put two cards from your hand on top of your library in any order.'), ...hid('Keep')], [], []] });
    return leaks(t, allowed, () => {
      t.cast(0, 'Test Surge', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: ['Hid Keep', 'Hid C'].map((n) => t.sc.id(n)) } : undefined));
      expect(t.names([...(t.sc.state.zones.library[0] ?? [])].reverse().slice(0, 2)).sort()).toStrictEqual(['Hid C', 'Hid Keep']);
    });
  };
  const mine = { 'Hid A': [0], 'Hid B': [0], 'Hid C': [0], 'Hid D': [0], 'Hid Keep': [0], 'Hid E': [] };
  it('cards drawn, and two of the hand put back on the library', () => {
    expect(surge(mine)).toStrictEqual([]);
    // The check does see what a player sees.
    expect(surge({ ...mine, 'Hid A': [] })).toContain('seat 0 reads Hid A');
  });
  it('cards revealed are known to all, the one under them to nobody', () => {
    const t = playTable({ players: 3, libraries: [[], [basic('Plains', 'Hid One'), basic('Plains', 'Hid Two'), ...hid('Ox', 'Deep')], []], battlefield: [[], [creature('Test Old', '{1}', 1, 1)], []], hands: [[readCard('Test Change', 'Sorcery', '{U}', "Put target creature on the bottom of its owner's library. That creature's controller reveals cards from the top of their library until they reveal a creature card. The player puts that card onto the battlefield and the rest on the bottom of their library in any order.")], [], []] });
    expect(leaks(t, { 'Hid One': 'all', 'Hid Two': 'all', 'Hid Ox': 'all', 'Hid Deep': [] }, () => { t.cast(0, 'Test Change'); })).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat)).toStrictEqual([1, 1]);
  });
});
