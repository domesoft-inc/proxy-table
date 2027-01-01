// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the sixth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string): CardSpec => readCard(name, type, '{1}', text);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{0}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const doom = spell('Test Doom', 'Destroy target permanent.');

describe('"you may" of something that cannot be done is not asked, and "if you do" does not hold (CR 608.2d)', () => {
  /** An enchantment with this ability of a dying creature; one creature dies and its controller would say yes to everything. */
  const after = (words: string, dies: CardSpec, more: { hand?: CardSpec[]; board?: CardSpec[] } = {}): { life: number; asked: string[]; hand: number } => {
    const t = playTable({ libraries: lands(2), hands: [[doom, ...more.hand ?? []], []], battlefield: [[thing('Test Shrine', 'Enchantment', 'Whenever a creature you control dies, you may ' + words), dies, ...more.board ?? []], []] });
    t.cast(0, 'Test Doom', both(aimAt([dies.card.name]), say(true)));
    return { life: t.life(0), asked: questions(t), hand: t.hand(0).length };
  };
  const calf = token('Test Calf', 1, 1);
  it('a token that has died cannot be exiled or returned (CR 111.7); a card can', () => {
    const none = { life: 40, asked: [], hand: 0 };
    expect(after('exile it. If you do, you gain 5 life.', calf)).toStrictEqual(none);
    expect(after("return it to its owner's hand. If you do, you gain 5 life.", calf)).toStrictEqual(none);
    expect(after('exile it. If you do, you gain 5 life.', ox())).toStrictEqual({ life: 45, asked: ['You may: exile it (Test Ox). If you do: gain 5 life.'], hand: 0 });
    expect(after("return it to its owner's hand. If you do, you gain 5 life.", ox())).toMatchObject({ life: 45, hand: 1 });
  });
  it('no artifact to return or to sacrifice; with one there, it is asked', () => {
    const rock = thing('Test Rock', 'Artifact', '');
    for (const words of ["return an artifact you control to its owner's hand. If you do, you gain 5 life.", 'sacrifice an artifact. If you do, you gain 5 life.']) {
      expect(after(words, ox())).toMatchObject({ life: 40, asked: [] });
      expect(after(words, ox(), { board: [rock] })).toMatchObject({ life: 45, asked: [expect.any(String)] });
    }
  });
  it('a card of an empty hand is not discarded; a whole hand is, however few cards it holds (CR 118.5)', () => {
    expect(after('discard a card. If you do, you gain 5 life.', ox())).toMatchObject({ life: 40, asked: [] });
    expect(after('discard your hand. If you do, you gain 5 life.', ox())).toMatchObject({ life: 45, asked: [expect.any(String)] });
    expect(after('discard your hand. If you do, you gain 5 life.', ox(), { hand: [ox('Test Elk')] })).toMatchObject({ life: 45, hand: 0 });
    expect(after('discard your hand and draw three cards.', ox())).toMatchObject({ asked: [expect.any(String)], hand: 3 });
  });
  it('a hand with cards is asked about whatever it holds: the others may not learn that it has no land', () => {
    expect(after('put a land card from your hand onto the battlefield.', ox(), { hand: [ox('Test Elk')] })).toMatchObject({ asked: [expect.any(String)], hand: 1 });
    expect(after('put a land card from your hand onto the battlefield.', ox())).toMatchObject({ asked: [], hand: 0 });
  });
  it('"if you don\'t" is what happens then', () => {
    expect(after("exile it. If you don't, you lose 3 life.", calf)).toMatchObject({ life: 37, asked: [] });
    expect(after("exile it. If you don't, you lose 3 life.", ox())).toMatchObject({ life: 40, asked: [expect.any(String)] });
  });
  it('a land card from a graveyard, with none in any graveyard; and with one in an opponent\'s', () => {
    const soul = thing('Test Soul', 'Legendary Creature — Cat Avatar', '');
    const cat: CardSpec = readCard('Test Soul', soul.card.typeLine, '{1}', 'Whenever Test Soul enters or attacks, you may put a land card from a graveyard onto the battlefield tapped under your control.', '5/4');
    const enter = (yard: CardSpec[]): PlayTable => { const t = playTable({ libraries: lands(2), hands: [[cat], []], graveyards: [[ox()], yard] }); t.cast(0, 'Test Soul', say(true)); return t; };
    expect(questions(enter([]))).toStrictEqual([]);
    const t = enter([basic('Island')]);
    expect([questions(t).length, board(t), t.sc.find('Island').controller, t.sc.find('Island').status.tapped]).toStrictEqual([1, ['Test Soul', 'Island'], 0, true]);
  });
});

describe('several questions of one kind say what each is about (CR 608.2d)', () => {
  const urn = thing('Test Urn', 'Artifact', "Whenever a creature with toughness 4 or greater is put into your graveyard from the battlefield, you may exile it.\nAt the beginning of the end step, if three or more cards have been exiled with this artifact, sacrifice it. If you do, return those cards to the battlefield under their owner's control.");
  const wipe = spell('Test Wipe', 'Destroy all creatures.');
  const four = (name: string): CardSpec => ox(name, 1, 4);
  const table = (own: CardSpec[], choose: Chooser): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[wipe, doom], []], battlefield: [[urn, ...own], [ox('Their Ox', 4, 4)]] });
    t.cast(0, 'Test Wipe', choose);
    return t;
  };
  it('each names its creature, also when they died together; the token that is gone is not among them', () => {
    const t = table([four('Ox A'), four('Ox B'), four('Ox C'), ox('Test Runt', 4, 3), token('Test Calf', 4, 4)], say(true));
    expect(questions(t).sort()).toStrictEqual(['You may: exile it (Ox A)', 'You may: exile it (Ox B)', 'You may: exile it (Ox C)']);
    expect(exiled(t).sort()).toStrictEqual(['Ox A', 'Ox B', 'Ox C']);
    advance(t, (s) => s.turn.active === 1);
    expect([board(t).sort(), exiled(t)]).toStrictEqual([['Ox A', 'Ox B', 'Ox C'], []]);
  });
  it('the one said yes to is the one exiled; with fewer than three nothing comes back', () => {
    const t = table([four('Ox A'), four('Ox B'), four('Ox C')], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: !p.body.text.includes('Ox B') } : undefined));
    expect(exiled(t).sort()).toStrictEqual(['Ox A', 'Ox C']);
    advance(t, (s) => s.turn.active === 1);
    expect(board(t)).toStrictEqual(['Test Urn']);
  });
  it('the artifact destroyed while its ability waits is not sacrificed, and the cards stay in exile', () => {
    const t = table([four('Ox A'), four('Ox B'), four('Ox C')], say(true));
    advance(t, (s) => s.turn.step === 'end' && s.zones.stack.length === 1);
    t.cast(0, 'Test Doom', aimAt(['Test Urn']));
    expect([board(t), exiled(t).length]).toStrictEqual([[], 3]);
  });
});

describe('"you may gain life equal to the power of target creature" says how much (CR 608.2d, 608.2h)', () => {
  const wall = being('Test Wall', 'Spirit Wall', '1/6', 'Defender, flying\nAt the beginning of your end step, you may gain life equal to the power of target creature you control.');
  const end = (target: CardSpec): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[wall, target], []] });
    advance(t, (s) => s.turn.active === 1, both(aimAt([target.card.name]), say(true)));
    return t;
  };
  it('the number is in the question', () => {
    const t = end(ox('Test Giant', 5, 5));
    expect([questions(t), t.life(0)]).toStrictEqual([['You may: gain 5 life'], 45]);
  });
  it('of no power or less there is nothing to gain, and nothing is asked', () => {
    for (const p of [0, -2]) expect([questions(end(ox('Test Husk', p, 5))), end(ox('Test Husk', p, 5)).life(0)]).toStrictEqual([[], 40]);
  });
});

describe('a payment says what it takes besides tapping (CR 118.3, 605.3a)', () => {
  const staff = thing('Test Staff', 'Artifact', '{T}, Pay 1 life: Destroy target permanent you own.\n{T}, Pay 2 life: Add one mana of any color.');
  const roots = being('Test Roots', 'Plant Wall', '0/5', 'Defender\nPut a -0/-1 counter on this creature: Add {G}. Activate only once each turn.');
  const moss = readCard('Test Moss', 'Artifact', '{G}', '');
  const paid = (own: CardSpec[]): { takes: string[] | undefined; life: number; counters: number } => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[moss], []], battlefield: [own, []] });
    t.cast(0, 'Test Moss');
    const pay = t.asked.flatMap((p) => (p.body.k === 'pay' ? [p.body] : []))[0];
    return { takes: pay?.takes, life: t.life(0), counters: t.sc.all('Test Roots')[0]?.counters['-0/-1'] ?? 0 };
  };
  it('life and counters are named; what only taps is used first and says nothing', () => {
    expect(paid([staff])).toStrictEqual({ takes: ['Test Staff: pay 2 life'], life: 38, counters: 0 });
    expect(paid([roots])).toStrictEqual({ takes: ['Test Roots: put a -0/-1 counter on it'], life: 40, counters: 1 });
    expect(paid([staff, roots, basic('Forest')])).toStrictEqual({ takes: undefined, life: 40, counters: 0 });
  });
  it('follows the payer who makes the mana by hand', () => {
    const t = playTable({ libraries: lands(2), pools: ['', ''], hands: [[moss], []], battlefield: [[staff, placed(basic('Forest'), { tapped: true })], []] });
    const now = (): string[] | undefined => { const b = t.sc.state.pending?.prompts[0]?.body; return b?.k === 'pay' ? b.takes : undefined; };
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Moss'), face: 'front' });
    expect(now()).toStrictEqual(['Test Staff: pay 2 life']);
    t.d.act(0, { t: 'fix', op: { op: 'tap', obj: t.sc.id('Forest'), tapped: false } } as never);
    expect(now()).toBeUndefined();
  });
});

describe('"up to one hundred target creatures" (CR 601.2c)', () => {
  it('may be a hundred, and not one more', () => {
    const herder = readCard('Test Herder', 'Legendary Creature — Human Warrior', '{1}', 'Whenever Test Herder attacks, up to one hundred target creatures each get +0/+X until end of turn, where X is the number of cards in your hand.', '0/7');
    const t = playTable({ libraries: lands(2), hands: [[ox('Card A'), ox('Card B')], []], battlefield: [[herder, ...Array.from({ length: 101 }, (_, i) => token('Calf ' + i, 1, 1))], []] });
    const all = (n: number): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [(p.body.legal[0] ?? []).slice(0, n)] } : undefined);
    advance(t, (s) => s.pending?.prompts[0]?.body.k === 'targets', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Test Herder'), target: { player: 1 } }] } : undefined));
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: all(101)(prompt, t)! })).not.toBe('');
    t.settle(all(100));
    const grown = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]?.startsWith('Calf') && chars(t.sc.state, t.sc.lib, id).toughness === 3).length;
    expect(grown).toBe(99);
  });
});
