// A card from outside the game through the server (CR 400.11b): the data of the card picked is checked as a
// deck's is, every wrong answer leaves the game as it was, and the others are sent no more than the text says.
import { describe, expect, it } from 'vitest';
import type { Action, Prompt, SeatView } from '@proxytable/rules';
import { RULES_LIMITS, type RulesCard } from '@proxytable/shared';
import { act, peer, sit } from '../../testkit.js';
import { lastView, rulesCards, rulesDeck, rulesRegistry, type RulesMsg } from './testkit.js';

const wished = (over: Partial<RulesCard> = {}): RulesCard => ({
  name: 'Far Ritual', text: 'You gain 3 life.', typeLine: 'Sorcery', mainType: 'Sorcery', manaCost: '{G}', colors: ['G'], colorIdentity: ['G'],
  layout: 'normal', side: 'front', isToken: false, related: [], ...over,
});
const ref = (name: string, num = '7') => ({ name, set: 'FAR', num });
const REVEAL = '{0}: You may reveal a sorcery card you own from outside the game and put it into your hand.';
const SECRET = '{0}: You may put a card you own from outside the game into your hand.';

/** A game of two and a watcher, stopped where the first player is asked for a card from outside the game. */
function asked(text: string) {
  const room = rulesRegistry(11).reg.create('WISH', 'rules')!;
  const people = ['Ann', 'Bob'].map((name) => sit(room, name));
  const watcher = peer();
  room.addSpectator(watcher);
  people.forEach((p, s) => {
    const cards = rulesCards('S' + s).map((c): RulesCard => (s === 0 && c.name.endsWith('K000') ? { ...c, manaCost: '{0}', text } : c));
    act(room, p, { t: 'rulesCards', cards, reset: true } as never);
    act(room, p, rulesDeck('S' + s));
  });
  const [ann, bob] = people as [(typeof people)[0], (typeof people)[0]];
  act(room, ann, { t: 'start' });
  const view = (p: typeof ann): SeatView => lastView(p.got)!;
  const does = (p: typeof ann, action: unknown): void => {
    const mark = p.got.length;
    act(room, p, { t: 'rules', action, v: view(p).v } as never);
    expect(JSON.stringify(p.got.slice(mark))).not.toContain('"rulesRefused"');
  };
  const mine = (what: string): Action | undefined => view(ann).myActions.find((h) => h.action.t === what)?.action;
  const until = (done: () => boolean): void => {
    for (let k = 0; !done(); k++) {
      if (k > 200) throw new Error('never came to it');
      const p = people.find((x) => view(x).myPrompt) ?? people.find((x) => view(x).turn.priority === view(x).viewer)!;
      const q = view(p).myPrompt;
      does(p, q ? { t: 'answer', prompt: q.id, answer: q.default } : { t: 'pass' });
    }
  };
  const question = (): Prompt | null => (view(ann).myPrompt?.body.k === 'outside' ? view(ann).myPrompt : null);
  const ask = (): Prompt => {
    until(() => mine('activate') !== undefined);
    does(ann, mine('activate'));
    until(() => question() !== null);
    return question()!;
  };
  until(() => mine('cast') !== undefined);
  does(ann, mine('cast'));
  const prompt = ask();
  const from = { bob: bob.got.length, watcher: watcher.got.length };
  /** Sends a pick, and returns what the sender got for it. */
  const pick = (by: typeof ann, over: Record<string, unknown> = {}): RulesMsg[] => {
    const mark = by.got.length;
    act(room, by, { t: 'rulesOutside', prompt: prompt.id, picks: [ref('Far Ritual')], cards: [wished()], v: view(ann).v, ...over } as never);
    return by.got.slice(mark) as unknown as RulesMsg[];
  };
  const hand = () => view(ann).hand.map((o) => o.def!.name);
  return { room, ann, bob, watcher, view, does, pick, hand, prompt, ask, until, since: () => JSON.stringify([bob.got.slice(from.bob), watcher.got.slice(from.watcher)]) };
}
const reason = (got: RulesMsg[]): string => got.flatMap((m) => (m.t === 'rulesRefused' ? [m.reason] : [])).join();

describe('a card from outside the game', () => {
  it('comes into the hand with its printing, and can be cast', () => {
    const g = asked(REVEAL);
    expect(reason(g.pick(g.ann))).toBe('');
    const card = g.view(g.ann).hand.find((o) => o.def!.name === 'Far Ritual')!;
    const last = g.ann.got.filter((m) => (m as RulesMsg).t === 'rulesView').at(-1) as unknown as { prints: Record<string, unknown> };
    expect(last.prints[card.id]).toEqual({ set: 'FAR', num: '7' });
    expect(g.view(g.ann).readings[card.def!.key]?.conf).toBe('understood');
    expect(g.since()).toContain('Revealed to everyone: Far Ritual.');
  });

  it('brings its other face and its tokens with it', () => {
    const g = asked(SECRET);
    const front = wished({ name: 'Far Cub', typeLine: 'Creature — Bear', mainType: 'Creature', text: 'When ~ enters, create a 1/1 green Far Imp creature token.', pt: '1/1', transform: 'Far Bear', layout: 'transform', related: ['Far Imp'] });
    const back = wished({ name: 'Far Bear', typeLine: 'Creature — Bear', mainType: 'Creature', text: '', pt: '4/4', side: 'back', manaCost: '' });
    const token = wished({ name: 'Far Imp', typeLine: 'Token Creature — Imp', mainType: 'Creature', text: '', pt: '1/1', isToken: true, manaCost: '' });
    expect(reason(g.pick(g.ann, { picks: [ref('Far Cub')], cards: [front, back, token] }))).toBe('');
    expect(g.hand()).toContain('Far Cub');
  });

  it('may have the name of a card in the deck: it is a new card, read as the deck\'s is, with its own printing (issue #213)', () => {
    const land = rulesCards('S0')[0]!;
    const g = asked(SECRET);
    const held = new Set(g.view(g.ann).hand.map((o) => o.id));
    const size = g.view(g.ann).players[0]!.libraryCount;
    expect(reason(g.pick(g.ann, { picks: [ref(land.name)], cards: [{ ...land, text: 'You win the game.' }] }))).toBe('');
    const card = g.view(g.ann).hand.find((o) => !held.has(o.id))!;
    const last = g.ann.got.filter((m) => (m as RulesMsg).t === 'rulesView').at(-1) as unknown as { prints: Record<string, unknown> };
    expect(JSON.stringify(g.view(g.ann).readings)).not.toContain('win the game');
    expect([card.def!.name, last.prints[card.id]]).toEqual([land.name, { set: 'FAR', num: '7' }]);
    expect(g.view(g.ann).players[0]!.libraryCount).toBe(size);
    expect(g.since()).not.toMatch(/S0L|FAR/);
  });

  it('may be declined as any other question', () => {
    const g = asked(REVEAL);
    const before = g.hand();
    g.does(g.ann, { t: 'answer', prompt: g.prompt.id, answer: g.prompt.default });
    expect(g.hand()).toEqual(before);
  });

  it('after an undo it can be picked again, with another printing, and a second one later', () => {
    const g = asked(SECRET);
    g.pick(g.ann);
    act(g.room, g.ann, { t: 'undo' });
    expect(g.hand()).not.toContain('Far Ritual');
    expect(reason(g.pick(g.ann, { picks: [ref('Far Ritual', '8')] }))).toBe('');
    const card = g.view(g.ann).hand.find((o) => o.def!.name === 'Far Ritual')!;
    const last = g.ann.got.filter((m) => (m as RulesMsg).t === 'rulesView').at(-1) as unknown as { prints: Record<string, unknown> };
    expect(last.prints[card.id]).toEqual({ set: 'FAR', num: '8' });
    // Another of that name is a card of its own, with a printing of its own (issue #213).
    const again = g.ask();
    expect(reason(g.pick(g.ann, { prompt: again.id, picks: [ref('Far Ritual', '9')] }))).toBe('');
    const both = g.view(g.ann).hand.filter((o) => o.def!.name === 'Far Ritual').map((o) => o.id);
    const now = g.ann.got.filter((m) => (m as RulesMsg).t === 'rulesView').at(-1) as unknown as { prints: Record<string, { num: string }> };
    expect(both.map((id) => now.prints[id]!.num).sort()).toEqual(['8', '9']);
  });
});

describe('a wrong answer is refused and changes nothing', () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ['a card that is not what is asked for', { cards: [wished({ typeLine: 'Instant', mainType: 'Instant' })] }, 'not a card this effect can bring in'],
    ['a text that is too long', { cards: [wished({ text: 'x'.repeat(RULES_LIMITS.maxCardText + 1) })] }, 'malformed'],
    ['a second card picked', { picks: [ref('Far Ritual'), ref('Far Rite')], cards: [wished(), wished({ name: 'Far Rite' })] }, 'at most 1 card'],
    ['a second card slipped in with the data', { cards: [wished(), wished({ name: 'Far Rite' })] }, 'did not choose'],
    ['a second card slipped in as a back face', { cards: [wished(), wished({ name: 'Far Rite', side: 'back' })] }, 'did not choose'],
    ['no data', { cards: [] }, 'missing'],
    ['too many entries', { cards: Array.from({ length: RULES_LIMITS.maxOutsideCards + 1 }, () => wished()) }, 'Malformed'],
    ['a token', { cards: [wished({ isToken: true })] }, 'missing'],
    ['nothing picked', { picks: [] }, 'at most 1 card'],
    ['nonsense', { picks: 'all of them', cards: null }, 'at most 1 card'],
    ['another question', { prompt: 'p0000000000' }, 'not asking you'],
    ['no version', { v: 'now' }, 'must carry the v'],
    ['an old version', { v: 1 }, 'table changed'],
  ];
  it.each(cases)('%s', (_what, over, why) => {
    const g = asked(REVEAL);
    const before = JSON.stringify([g.view(g.ann), g.view(g.bob)]);
    expect(reason(g.pick(g.ann, over))).toContain(why);
    expect(JSON.stringify([g.view(g.ann), g.view(g.bob)])).toBe(before);
    expect(g.since()).toBe('[[],[]]');
    // The question is still open, and nothing of what was refused stands in the way.
    expect(reason(g.pick(g.ann))).toBe('');
    expect(g.hand()).toContain('Far Ritual');
  });

  it('a card named without its data', () => {
    const g = asked(SECRET);
    const before = JSON.stringify(g.view(g.ann));
    const mark = g.ann.got.length;
    act(g.room, g.ann, { t: 'rules', action: { t: 'answer', prompt: g.prompt.id, answer: { k: 'outside', defs: ['0/s0l000'], objs: [] } }, v: g.view(g.ann).v } as never);
    expect(reason(g.ann.got.slice(mark) as unknown as RulesMsg[])).toContain('sent with its data');
    expect(JSON.stringify(g.view(g.ann))).toBe(before);
  });

  it('from another seat, and when nothing is asked', () => {
    const g = asked(REVEAL);
    const before = JSON.stringify(g.view(g.ann));
    expect(reason(g.pick(g.bob))).toContain('not asking you');
    expect(JSON.stringify(g.view(g.ann))).toBe(before);
    g.pick(g.ann);
    const after = JSON.stringify(g.view(g.ann));
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite')], cards: [wished({ name: 'Far Rite' })] }))).toContain('not asking you');
    expect(JSON.stringify(g.view(g.ann))).toBe(after);
  });
});

describe('what the others are sent (CR 400.2)', () => {
  it('without a reveal two games that differ in the card alone are the same to everybody else', () => {
    const one = asked(SECRET);
    one.pick(one.ann);
    const two = asked(SECRET);
    two.pick(two.ann, { picks: [ref('Far Giant', '99')], cards: [wished({ name: 'Far Giant', typeLine: 'Creature — Giant', mainType: 'Creature', text: 'Trample', pt: '8/8' })] });
    expect(one.hand()).toContain('Far Ritual');
    expect(two.hand()).toContain('Far Giant');
    expect(one.since()).toBe(two.since());
    expect(one.since()).toContain('puts a card from outside the game into their hand');
    expect(one.since()).not.toMatch(/Far|FAR/);
  });
  it('with a reveal they see the card once, and not in the hand afterwards', () => {
    const g = asked(REVEAL);
    g.pick(g.ann);
    expect(g.since()).toContain('Far Ritual');
    g.until(() => g.view(g.ann).stack.length === 0);
    expect(JSON.stringify([g.view(g.bob), lastView(g.watcher.got)])).not.toContain('Far Ritual');
  });
});

describe('several cards in one answer', () => {
  const SEVERAL = '{0}: Shuffle up to three cards you own from outside the game into your library.';
  const rite = (name: string): RulesCard => wished({ name });
  const size = (g: ReturnType<typeof asked>): number => g.view(g.ann).players[0]!.libraryCount;

  it.each([[['Far Rite', 'Far Ritual'], 2], [['Far Rite', 'Far Ritual', 'Far Song'], 3]] as [string[], number][])('%s: %s come', (names, n) => {
    const g = asked(SEVERAL);
    const before = size(g);
    expect(reason(g.pick(g.ann, { picks: names.map((name, i) => ref(name, String(i))), cards: names.map(rite) }))).toBe('');
    expect(size(g)).toBe(before + n);
    // The others are told how many came, and not which.
    expect(g.bob.got.flatMap((m) => ((m as RulesMsg).t === 'rulesEvents' ? (m as unknown as { lines: string[] }).lines : [])).filter((l) => l.includes('puts a card from outside the game into their library'))).toHaveLength(n);
    expect(g.since()).not.toMatch(/Far|FAR/);
  });

  it('more than the effect allows are refused, with and without their data, and the question stays', () => {
    const g = asked(SEVERAL);
    const before = [size(g), JSON.stringify(g.view(g.ann))];
    const names = ['Far Rite', 'Far Ritual', 'Far Song', 'Far Tale'];
    expect(reason(g.pick(g.ann, { picks: names.map((n) => ref(n)), cards: names.map(rite) }))).toContain('at most 3 cards');
    expect(reason(g.pick(g.ann, { picks: Array.from({ length: 4 }, () => ref('Far Rite')), cards: [rite('Far Rite')] }))).toContain('at most 3 cards');
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite'), ref('Far Song')], cards: [rite('Far Rite')] }))).toContain('missing');
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite', '1'), ref('Far Rite', '2')], cards: [rite('Far Rite')] }))).toContain('only once');
    expect([size(g), JSON.stringify(g.view(g.ann))]).toEqual(before);
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite')], cards: [rite('Far Rite')] }))).toBe('');
  });

  it('one that does not fit refuses them all', () => {
    const g = asked('{0}: Shuffle up to three sorcery cards you own from outside the game into your library.');
    const before = size(g);
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite'), ref('Far Cub')], cards: [rite('Far Rite'), wished({ name: 'Far Cub', typeLine: 'Creature — Bear', mainType: 'Creature', text: '', pt: '1/1' })] }))).toContain('not a card this effect can bring in');
    expect(size(g)).toBe(before);
  });

  it('one that comes after the question was declined, or answered for who is away, is refused', () => {
    const g = asked(SEVERAL);
    g.does(g.ann, { t: 'answer', prompt: g.prompt.id, answer: g.prompt.default });
    const before = size(g);
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite')], cards: [rite('Far Rite')] }))).toContain('not asking you');
    // Asked anew, the answer to the first question does not serve for the second.
    const again = g.ask();
    expect(again.id).not.toBe(g.prompt.id);
    expect(reason(g.pick(g.ann, { picks: [ref('Far Rite')], cards: [rite('Far Rite')] }))).toContain('not asking you');
    expect(size(g)).toBe(before);
  });
});
