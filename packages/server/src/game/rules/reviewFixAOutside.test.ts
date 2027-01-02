// A card from outside the game: the data of a card that says what a token is (CR 111.11) is taken, other
// cards' is not; and a printing brought in counts among those of its card.
import { describe, expect, it } from 'vitest';
import type { Action, Prompt, SeatView } from '@proxytable/rules';
import type { RulesCard } from '@proxytable/shared';
import { act, peer, sit } from '../../testkit.js';
import { lastView, rulesCards, rulesDeck, rulesRegistry, type RulesMsg } from './testkit.js';

const wished = (over: Partial<RulesCard> = {}): RulesCard => ({
  name: 'Far Ritual', text: 'You gain 3 life.', typeLine: 'Sorcery', mainType: 'Sorcery', manaCost: '{G}', colors: ['G'], colorIdentity: ['G'],
  layout: 'normal', side: 'front', isToken: false, related: [], ...over,
});
const ref = (name: string, num = '7') => ({ name, set: 'FAR', num });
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


const maker = (over: Partial<RulesCard> = {}): RulesCard => wished({ text: 'Create a Far Coin token.', manaCost: '{0}', colors: [], colorIdentity: [], ...over });
const coin = (over: Partial<RulesCard> = {}): RulesCard => wished({ name: 'Far Coin', text: '{T}: Add {C}.', typeLine: 'Artifact', mainType: 'Artifact', manaCost: '{1}', colors: [], colorIdentity: [], ...over });

describe('the card that says what a token is', () => {
  it('is taken with the card that creates the token, which is then made', () => {
    const g = asked(SECRET);
    expect(reason(g.pick(g.ann, { cards: [maker(), coin()] }))).toBe('');
    // It came as data only: no such card is in the game.
    expect(g.hand()).not.toContain('Far Coin');
    const cast = (): Action | undefined => {
      const v = g.view(g.ann);
      const held = v.hand.find((o) => o.def!.name === 'Far Ritual')?.id;
      return v.myActions.find((h) => h.action.t === 'cast' && h.obj === held)?.action;
    };
    g.until(() => cast() !== undefined);
    g.does(g.ann, cast());
    g.until(() => g.view(g.ann).battlefield.some((o) => o.kind === 'token'));
    expect(g.view(g.ann).battlefield.filter((o) => o.kind === 'token').map((o) => [o.def?.name, o.rules?.types])).toStrictEqual([['Far Coin', ['artifact']]]);
  });

  it('may be what the other face speaks of', () => {
    const g = asked(SECRET);
    const front = wished({ transform: 'Far Side', layout: 'transform' });
    const back = wished({ name: 'Far Side', side: 'back', manaCost: '', text: 'Create a Far Coin token.' });
    expect(reason(g.pick(g.ann, { cards: [front, back, coin()] }))).toBe('');
  });

  const refused: [string, RulesCard[]][] = [
    ['a card the text only names', [maker({ text: 'Search your library for a card named Far Coin.' }), coin()]],
    ['a card of another name', [maker(), coin(), coin({ name: 'Far Rite' })]],
    ['a token the text describes itself', [maker({ text: 'Create a 1/1 green Far Coin creature token.' }), coin()]],
    ['one that only another card not chosen speaks of', [wished(), coin({ name: 'Far Rite', text: 'Create a Far Coin token.' }), coin()]],
    ['one sent as a back face', [maker(), coin({ side: 'back' })]],
  ];
  it.each(refused)('is refused: %s', (_what, cards) => {
    const g = asked(SECRET);
    const before = JSON.stringify(g.view(g.ann));
    expect(reason(g.pick(g.ann, { cards }))).toContain('did not choose');
    expect(JSON.stringify(g.view(g.ann))).toBe(before);
  });
});

describe('the printing shown for an ability whose card has left', () => {
  /** The printing on the stack for the ability the first player's commander was sacrificed for, after another card of its name came in as this printing. */
  const shown = (print: { set: string; num: string }): unknown => {
    const g = asked(SECRET + '\nSacrifice ~: You gain 1 life.');
    const own = g.view(g.ann).battlefield.find((o) => o.def?.name === 'S0K000')!;
    const data = { ...rulesCards('S0').find((c) => c.name === 'S0K000')! };
    expect(reason(g.pick(g.ann, { picks: [{ name: 'S0K000', ...print }], cards: [data] }))).toBe('');
    const gain = (): Action | undefined => g.view(g.ann).myActions.find((h) => h.action.t === 'activate' && h.obj === own.id && h.action.ability === 1)?.action;
    g.until(() => gain() !== undefined);
    g.does(g.ann, gain());
    const last = g.ann.got.filter((m) => (m as RulesMsg).t === 'rulesView').at(-1) as unknown as { view: SeatView; prints: Record<string, unknown> };
    expect([last.view.stack.length, last.view.battlefield.some((o) => o.id === own.id)]).toStrictEqual([1, false]);
    return last.prints[last.view.stack[0]!.id];
  };
  it('is the only one of it in the game', () => {
    expect(shown({ set: 'RUL', num: '1' })).toStrictEqual({ set: 'RUL', num: '1' });
  });
  it('is none when the card brought in is another printing: which of them it was cannot be told', () => {
    expect(shown({ set: 'FAR', num: '7' })).toBeUndefined();
  });
});
