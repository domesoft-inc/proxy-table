// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the fourteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { eventsFor, viewFor } from './view.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{0}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{0}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard(name, 'Instant', cost, text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const doom = spell('Test Doom', 'Destroy target permanent.');
const nope = spell('Test Nope', 'Counter target spell.');
const jet = (name = 'Test Jet'): CardSpec => spell(name, name + ' deals X damage to any target.', '{X}{R}');
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const hand = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.hand[seat] ?? []);
const yard = (t: PlayTable, seat = 0): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const orders = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'orderTriggers' ? [p.body.items.map((x) => x.text)] : []));
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const kinds = (t: PlayTable): string[] => t.asked.map((p) => p.body.k);
/** Answers what is asked while something is announced, and stops once it is on the stack. */
const announce = (t: PlayTable, choose: Chooser): void => {
  for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
};
/** Another seat casts this with what is there on the stack. */
const respond = (t: PlayTable, seat: number, name: string, choose: Chooser): void => {
  while (t.sc.state.turn.priority !== seat) t.d.pass(t.sc.state.turn.priority as number);
  t.d.act(seat, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  announce(t, choose);
};

describe('"you may have ~ become a copy ... If you do": nothing follows when ~ is gone (CR 608.2c, 608.2d)', () => {
  const mime = being('Test Mime', 'Wizard', '2/4', 'At the beginning of combat on your turn, you may have Test Mime become a copy of another target creature you control until end of turn, except its name is Test Mime. If you do, Test Mime and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able.');
  const run = (gone: boolean): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[], [doom]], battlefield: [[mime, ox('Test Beast', 4, 4)], []] });
    advance(t, (s) => s.turn.step === 'beginCombat' && s.zones.stack.length > 0 && s.turn.priority !== null);
    if (gone) { respond(t, 1, 'Test Doom', aimAt(['Test Mime'])); }
    t.settle(say(true));
    return t;
  };
  const power = (t: PlayTable, name: string): number | null | undefined => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
  it('neither the question nor the bonus', () => {
    const t = run(true);
    expect([questions(t), power(t, 'Test Beast'), yard(t)]).toStrictEqual([[], 4, ['Test Mime']]);
  });
  it('with both there, both get it', () => {
    const t = run(false);
    expect([questions(t).length, power(t, 'Test Beast'), power(t, 'Test Mime')]).toStrictEqual([1, 6, 6]);
  });
});

describe('"chooses up to two creatures they control, then sacrifices the rest" (CR 608.2d, 701.21a)', () => {
  const fiend = being('Test Fiend', 'Demon', '5/4', "Flying\nAt the beginning of each opponent's end step, that player chooses up to two creatures they control, then sacrifices the rest.");
  const run = (n: number, choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [Array.from({ length: n }, (_, i) => ox('Ox ' + i)), [fiend]] });
    advance(t, (s) => s.turn.active === 1, choose);
    return t;
  };
  const asks = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.title + ': ' + p.body.text] : []));
  it('says that it is about what stays, and a player who does not answer keeps all they may', () => {
    const t = run(4);
    expect([asks(t), board(t)]).toStrictEqual([['choosing what is kept: Choose up to 2 of these to keep.'], ['Ox 0', 'Ox 1', 'Test Fiend']]);
    expect(board(run(2))).toStrictEqual(['Ox 0', 'Ox 1', 'Test Fiend']);
  });
  it('fewer may be kept, and with no creature nobody is asked', () => {
    expect(board(run(3, pick('Ox 2')))).toStrictEqual(['Ox 2', 'Test Fiend']);
    expect(board(run(3, pick()))).toStrictEqual(['Test Fiend']);
    expect(asks(run(0))).toStrictEqual([]);
  });
  it('a choice of up to two that is about something else still proposes nothing', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Snare', 'Tap up to two creatures.')], []], battlefield: [[ox()], []] });
    t.cast(0, 'Test Snare');
    expect(t.sc.find('Test Ox').status.tapped).toBe(false);
  });
});

describe('"target opponent may have you draw three cards. If the player doesn\'t, ...": the question says what comes of each answer, and names no payment (CR 608.2d)', () => {
  const hulk = being('Test Hulk', 'Construct', '6/6', "When this creature enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards.");
  const run = (yes: boolean): PlayTable => {
    const t = playTable({ libraries: [[ox('L1'), ox('L2'), basic('Island'), ox('L4')], []], hands: [[hulk], []] });
    t.cast(0, 'Test Hulk', say(yes));
    return t;
  };
  it('to the player asked', () => {
    const t = run(true);
    expect(questions(t)).toStrictEqual(['Have this happen: Seat 1 draws three cards? If you do not: Seat 1 mills three cards, then Test Hulk deals damage equal to the total mana value of those cards to you.']);
    expect([hand(t).length, yard(t), lives(t)]).toStrictEqual([3, [], [40, 40]]);
    const no = run(false);
    expect([hand(no).length, yard(no), lives(no)]).toStrictEqual([0, ['L1', 'L2', 'Island'], [40, 38]]);
  });
  it('a cost that is {0} is still a payment (CR 118.5)', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[being('Test Idol', 'Golem', '1/1', 'At the beginning of your end step, sacrifice Test Idol unless you pay {0}.')], []] });
    advance(t, (s) => s.turn.active === 1, say(true));
    expect(questions(t)[0]).toContain('Pay {0}?');
  });
});

describe('"each player may discard a card": everybody chooses, then all is discarded at once (CR 101.4, 101.4a)', () => {
  const mog = being('Test Mog', 'Moogle', '1/2', 'At the beginning of your end step, each player may discard a card. Each player who discarded a card this way draws a card. If a creature card was discarded this way, you create a 1/2 white Moogle creature token with lifelink. Then if a noncreature card was discarded this way, put a +1/+1 counter on each Moogle you control.');
  const table = (hands: CardSpec[][]): PlayTable => playTable({ players: 3, libraries: [[ox('D0')], [ox('D1')], [ox('D2')]], hands, battlefield: [[mog], [], []] });
  const end = (t: PlayTable, choose: Chooser): void => { advance(t, (s) => s.turn.active === 1, choose); };
  it('nobody sees what another gives up before all have chosen', () => {
    const t = table([[ox('H0'), basic('Island')], [ox('H1'), basic('Swamp')], [ox('H2')]]);
    const seen: string[][] = [];
    end(t, both(say(true), (p) => { if (p.body.k === 'chooseObjects') seen.push([...yard(t, 0), ...yard(t, 1), ...yard(t, 2)]); return undefined; }));
    expect(seen).toStrictEqual([[], []]);
    expect([yard(t, 0), yard(t, 1), yard(t, 2)]).toStrictEqual([['H0'], ['H1'], ['H2']]);
    expect([hand(t, 0), hand(t, 1), hand(t, 2)]).toStrictEqual([['Island', 'D0'], ['Swamp', 'D1'], ['D2']]);
  });
  it('a player with no card in hand is not asked and draws nothing; one who declines keeps theirs', () => {
    const t = table([[], [basic('Swamp')], [ox('H2')]]);
    end(t, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([1, 2]);
    expect([hand(t, 0), hand(t, 1), hand(t, 2)]).toStrictEqual([[], ['D1'], ['H2']]);
    expect([board(t), countersOf(t, 'Test Mog')]).toStrictEqual([['Test Mog'], 1]);
  });
  it('what was discarded by any of them counts: a creature and a noncreature card', () => {
    const t = table([[ox('H0')], [basic('Swamp')], []]);
    end(t, say(true));
    expect([board(t), countersOf(t, 'Test Mog'), countersOf(t, 'Moogle')]).toStrictEqual([['Moogle', 'Test Mog'], 1, 1]);
  });
});

describe('two permissions to cast a card for the same cost are told apart (CR 601.2b, 601.3)', () => {
  const smith = (name: string): CardSpec => being(name, 'Artificer', '2/4', 'Once during each of your turns, you may cast an artifact spell from your graveyard. If you cast a spell this way, that artifact enters tapped.');
  const rock = (name: string): CardSpec => thing(name, 'Artifact', '{T}: Add {C}.', '{2}');
  const ways = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.texts] : []));
  it('by whose they are, and each is used up by itself', () => {
    const t = playTable({ libraries: lands(2), graveyards: [[rock('Rock A'), rock('Rock B'), rock('Rock C')], []], battlefield: [[smith('Smith A'), smith('Smith B')], []] });
    t.cast(0, 'Rock A');
    expect(ways(t)).toStrictEqual([['Pay its mana cost {2} (allowed by Smith A)', 'Pay its mana cost {2} (allowed by Smith B)']]);
    t.cast(0, 'Rock B');
    expect([ways(t).length, board(t)]).toStrictEqual([1, ['Rock A', 'Rock B', 'Smith A', 'Smith B']]);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Rock C'), face: 'front' })).not.toBe('');
  });
  it('two of one name are one way, and still allow a spell each', () => {
    const t = playTable({ libraries: lands(2), graveyards: [[rock('Rock A'), rock('Rock B'), rock('Rock C')], []], battlefield: [[smith('Smith A'), smith('Smith A')], []] });
    t.cast(0, 'Rock A');
    t.cast(0, 'Rock B');
    expect([ways(t), board(t)]).toStrictEqual([[], ['Rock A', 'Rock B', 'Smith A', 'Smith A']]);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Rock C'), face: 'front' })).not.toBe('');
  });
  it('one alone asks nothing', () => {
    const t = playTable({ libraries: lands(2), graveyards: [[rock('Rock A')], []], battlefield: [[smith('Smith A')], []] });
    t.cast(0, 'Rock A');
    expect(ways(t)).toStrictEqual([]);
  });
});

describe('"copy that spell" when the spell has left the stack: the copy is of what it last was (CR 608.2h, 707.10)', () => {
  const owl = being('Test Owl', 'Bird Wizard', '3/3', 'Whenever you cast your first spell with {X} in its mana cost each turn, you may copy it. You may choose new targets for the copy.');
  const run = (card: CardSpec, choose: Chooser, own: CardSpec[] = [owl]): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[card], [nope]], battlefield: [own, []] });
    t.put(0, card.card.name, choose);
    respond(t, 1, 'Test Nope', aimAt([card.card.name]));
    t.settle(both(say(true), choose));
    return t;
  };
  it('a spell that was countered, with its X and its target', () => {
    const t = run(jet(), both(x(3), aimAt([1])));
    expect([lives(t), yard(t), kinds(t)]).toStrictEqual([[40, 37], ['Test Jet'], expect.not.arrayContaining(['resolveByHand'])]);
  });
  it('a permanent spell: the token enters with that X', () => {
    const t = run(being('Test Hydra', 'Hydra', '0/0', 'Test Hydra enters with X +1/+1 counters on it.', '{X}{G}'), x(4));
    expect([board(t), t.sc.all('Test Hydra').find((o) => o.zone === 'battlefield')?.counters]).toStrictEqual([['Test Hydra', 'Test Owl'], { '+1/+1': 4 }]);
  });
  it('storm and replicate, whose source is the spell itself', () => {
    const storm = playTable({ libraries: lands(2), hands: [[spell('Test Drop', 'You gain 1 life.'), spell('Test Gale', 'Test Gale deals 2 damage to any target.\nStorm')], [nope]] });
    storm.cast(0, 'Test Drop');
    storm.put(0, 'Test Gale', aimAt([1]));
    respond(storm, 1, 'Test Nope', aimAt(['Test Gale']));
    storm.settle(aimAt([1]));
    expect([lives(storm), kinds(storm).includes('resolveByHand')]).toStrictEqual([[41, 38], false]);
  });
  it('declined, no copy; and a spell nothing copies leaves nothing behind', () => {
    const t = playTable({ libraries: lands(2), hands: [[jet()], [nope]], battlefield: [[owl], []] });
    t.put(0, 'Test Jet', both(x(3), aimAt([1])));
    respond(t, 1, 'Test Nope', aimAt(['Test Jet']));
    t.settle(say(false));
    expect(lives(t)).toStrictEqual([40, 40]);
    const plain = run(jet(), both(x(3), aimAt([1])), []);
    expect([lives(plain), plain.sc.state.leftSpells]).toStrictEqual([[40, 40], undefined]);
  });
});

describe('triggers with the same words are told apart, or not asked about when their order cannot matter (CR 603.3b)', () => {
  const flask = (name: string): CardSpec => thing(name, 'Artifact', '{T}: Add {C}{C}. When you next cast a spell with {X} in its mana cost this turn, you draw a card and gain half X life, rounded down.');
  it('two delayed triggers that do the same are not', () => {
    const t = playTable({ libraries: lands(2), pools: ['R', ''], hands: [[jet()], []], battlefield: [[flask('Flask A'), flask('Flask B')], []] });
    t.cast(0, 'Test Jet', both(x(4), aimAt([1])));
    expect([orders(t), lives(t), hand(t).length]).toStrictEqual([[], [44, 36], 2]);
  });
  it('nor the same ability of two creatures, when it says nothing of the creature', () => {
    const calf = token('Test Calf', 1, 1, { abilities: being('Test Calf', 'Ox', '1/1', 'Whenever you cast an instant spell, you gain 1 life.').extra });
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Drop', 'You gain 1 life.')], []], battlefield: [[calf, calf], []] });
    t.cast(0, 'Test Drop');
    expect([orders(t), lives(t)]).toStrictEqual([[], [43, 40]]);
  });
  it('two tokens of one name whose ability is about themselves: by size, or by which of them it is', () => {
    const calf = token('Test Calf', 1, 1, { abilities: being('Test Calf', 'Ox', '1/1', 'Whenever you cast an instant spell, put a +1/+1 counter on this creature.').extra });
    const said = (big: boolean): string[] | undefined => {
      const t = playTable({ libraries: lands(2), hands: [[spell('Test Drop', 'You gain 1 life.')], []], battlefield: [[calf, calf], []] });
      if (big) (t.sc.all('Test Calf')[1] as { counters: Record<string, number> }).counters = { '+1/+1': 2 };
      t.cast(0, 'Test Drop');
      return orders(t)[0]?.map((s) => s.replace(/^.*\(/, '('));
    };
    expect(said(false)).toStrictEqual(['(Test Calf, number 1 of 2)', '(Test Calf, number 2 of 2)']);
    expect(said(true)).toStrictEqual(['(Test Calf, 1/1)', '(Test Calf, 3/3)']);
  });
  it('different abilities are asked about as before', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Drop', 'You gain 1 life.')], []], battlefield: [[being('Test Elk', 'Elk', '1/1', 'Whenever you cast an instant spell, you gain 1 life.'), being('Test Yak', 'Ox', '1/1', 'Whenever you cast an instant spell, draw a card.')], []] });
    t.cast(0, 'Test Drop');
    expect(orders(t)).toStrictEqual([['Whenever you cast an instant spell, you gain 1 life.', 'Whenever you cast an instant spell, draw a card.']]);
  });
});

describe('a vote says what is voted on and what comes of it (CR 701.38a)', () => {
  const texts = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.title === 'voting' && (p.body.k === 'chooseType' || p.body.k === 'chooseObjects') ? [p.body.text] : []));
  it('for words: to the player whose spell it is, and to the others, to whom "you" is that player', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Council', "Council's dilemma — Starting with you, each player votes for tide or ember. Draw a card for each tide vote. Test Council deals 2 damage to each opponent for each ember vote.")], []] });
    t.cast(0, 'Test Council');
    const [mine, theirs] = texts(t);
    expect(mine).toMatch(/^Vote for tide or ember\. Then: .*draw a card for each tide vote.*Test Council deals 2 damage to each opponent for each ember vote.*\.$/i);
    expect(theirs).toMatch(/^Vote for tide or ember\. Then \("you" is Seat 1\): .*draw a card for each tide vote.*ember vote.*\.$/i);
  });
  it('for a permanent', () => {
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Verdict', 'Will of the council — Starting with you, each player votes for a creature you don\'t control. Exile each creature with the most votes or tied for most votes.')], []], battlefield: [[], [ox('Ox A'), ox('Ox B')]] });
    t.cast(0, 'Test Verdict');
    expect(texts(t)[0]).toMatch(/^Vote for one of these\. Then: exile each .*most votes.*\.$/i);
    expect(board(t)).toStrictEqual(['Ox B']);
  });
});

describe('no seat learns of a card it may not know (CR 400.2, 701.20e)', () => {
  /** The seats (null: a spectator) whose view, or whose events, name the card. */
  const seen = (t: PlayTable, name: string): (number | null)[] => [0, 1, 2, null].filter((seat) => JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events)]).includes(name));
  const sage = being('Test Sage', 'Human Wizard', '2/2', 'Magecraft — Whenever you cast or copy an instant or sorcery spell, look at the top three cards of your library. You may reveal a land card from among them and put that card into your hand. Put the rest on the bottom of your library in any order.');
  const library = [ox('Secret A'), basic('Island', 'Secret Isle'), ox('Secret B'), ox('Secret C')];
  it('look at three, reveal one, the rest to the bottom: at every question and after it', () => {
    for (const take of [true, false]) {
      const t = playTable({ players: 3, libraries: [library, [], []], hands: [[spell('Test Drop', 'You gain 1 life.')], [], []], battlefield: [[sage], [], []] });
      let asked = 0;
      t.cast(0, 'Test Drop', (p) => {
        if (p.body.k !== 'chooseObjects') return undefined;
        asked += 1;
        expect([seen(t, 'Secret A'), seen(t, 'Secret B'), seen(t, 'Secret C')]).toStrictEqual([[0], [0], []]);
        if (asked === 1) expect(seen(t, 'Secret Isle')).toStrictEqual([0]);
        return asked === 1 && take ? pick('Secret Isle')(p, t) : undefined;
      });
      expect([asked, seen(t, 'Secret A'), seen(t, 'Secret B'), seen(t, 'Secret C')]).toStrictEqual([2, [0], [0], []]);
      // The card taken was shown as it was taken, and is its owner's alone once the ability has resolved (CR 701.20a).
      expect(t.sc.state.events.some((e) => e.e.k === 'reveal' && e.e.to === 'all' && e.e.objs.includes(t.sc.id('Secret Isle')))).toBe(take);
      expect(seen(t, 'Secret Isle')).toStrictEqual([0]);
    }
  });
  it('a land discarded to cast a card from the graveyard: not named before it is paid, nor after a cancel', () => {
    const echo = spell('Test Echo', 'You gain 1 life.\nRetrace', '{1}');
    const t = playTable({ players: 3, libraries: lands(3), hands: [[basic('Island', 'Secret Isle'), basic('Swamp', 'Secret Bog'), ox('Secret Ox')], [], []], graveyards: [[echo], [], []] });
    const names = ['Secret Isle', 'Secret Bog', 'Secret Ox'];
    const only = (): void => { for (const n of names) expect(seen(t, n)).toStrictEqual([0]); };
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Echo'), face: 'front' });
    only();
    while (t.sc.state.pending?.prompts[0] && t.sc.state.pending.prompts[0].body.k !== 'pay') {
      const p = t.sc.state.pending.prompts[0];
      t.d.act(0, { t: 'answer', prompt: p.id, answer: p.default });
      only();
    }
    t.d.act(0, { t: 'cancel' });
    only();
    expect(yard(t)).toStrictEqual(['Test Echo']);
  });
});
