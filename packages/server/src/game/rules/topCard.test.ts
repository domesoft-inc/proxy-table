// The top cards of a library that a player looks at, through the server (CR 400.2, 701.20): what the
// others at the table and a spectator are sent. The strongest form of it is asked here: two games that
// are the same but for the kind of card on top, and everything sent to the others must be word for word
// the same, the looker's own look included.
import { describe, expect, it } from 'vitest';
import type { Prompt, SeatView } from '@proxytable/rules';
import type { RulesCard } from '@proxytable/shared';
import { act, peer, sit } from '../../testkit.js';
import { lastView, rulesCards, rulesDeck, rulesRegistry } from './testkit.js';

type Pick = (p: Prompt) => unknown;
const SHOW: Pick = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.default);
const KEEP: Pick = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.min) } : p.default);

/** A game of two in which the first player's commander costs nothing and has this ability; all their other cards are of one type line. */
function game(text: string, typeLine: string, pick: Pick) {
  const room = rulesRegistry(11).reg.create('TOPS', 'rules')!;
  const people = ['Ann', 'Bob'].map((name) => sit(room, name));
  const watcher = peer();
  room.addSpectator(watcher);
  people.forEach((p, s) => {
    const cards = rulesCards('S' + s).map((c): RulesCard => (s === 1 ? c : c.name.endsWith('K000') ? { ...c, manaCost: '{0}', text } : { ...c, typeLine, mainType: 'Creature', manaCost: '{9}', text: '', pt: '1/1' }));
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
  for (const p of people) does(p, { t: 'answer', prompt: view(p).myPrompt!.id, answer: { k: 'mulligan', keep: true } });
  const mine = (what: string): unknown => view(ann).myActions.find((h) => h.action.t === what)?.action;
  /** Everybody passes, and every other question gets its default, until this can be done. */
  const until = (done: () => boolean): void => {
    for (let k = 0; !done(); k++) {
      if (k > 200) throw new Error('never came to it');
      const p = people.find((x) => view(x).myPrompt) ?? people.find((x) => view(x).turn.priority === view(x).viewer)!;
      const q = view(p).myPrompt;
      does(p, q ? { t: 'answer', prompt: q.id, answer: q.default } : { t: 'pass' });
    }
  };
  until(() => mine('cast') !== undefined);
  does(ann, mine('cast'));
  until(() => mine('activate') !== undefined);
  const from = { bob: bob.got.length, watcher: watcher.got.length };
  const asked: Prompt[] = [];
  does(ann, mine('activate'));
  for (let k = 0; k < 40; k++) {
    const q = view(ann).myPrompt;
    if (q) { asked.push(q); does(ann, { t: 'answer', prompt: q.id, answer: pick(q) }); continue; }
    if (view(ann).stack.length === 0) break;
    does([ann, bob].find((x) => view(x).turn.priority === view(x).viewer)!, { t: 'pass' });
  }
  return { ann: () => view(ann), asked, bob: bob.got.slice(from.bob), watcher: watcher.got.slice(from.watcher), others: () => [view(bob), lastView(watcher.got)!], does, top: asked.flatMap((p) => (p.body.k === 'chooseObjects' ? p.body.from : [])) };
}
const SECRET = /S0N\d\d\d|S0L\d\d\d|S0U\d\d\d/;

describe('kinship: a look at the top card, shown only when it shares a creature type', () => {
  const KIN = '{0}: You may look at the top card of your library. If it shares a creature type with ~, you may reveal it. If you do, each opponent loses 2 life.';
  it('a card that fits and is kept secret, and one that does not fit, are the same game to everybody else', () => {
    const kept = game(KIN, 'Creature — Elf', KEEP);
    const not = game(KIN, 'Creature — Ogre', SHOW);
    const max = (g: typeof kept) => g.asked.map((p) => (p.body.k === 'chooseObjects' ? p.body.max : -1));
    expect([max(kept), max(not)]).toStrictEqual([[1], [0]]);
    expect(kept.bob.length).toBeGreaterThan(2);
    expect(kept.bob).toStrictEqual(not.bob);
    expect(kept.watcher).toStrictEqual(not.watcher);
    expect(JSON.stringify([kept.bob, kept.watcher])).not.toMatch(SECRET);
  });
  it('one that is revealed is seen by all', () => {
    const shown = game(KIN, 'Creature — Elf', SHOW);
    for (const v of shown.others()) expect(v.revealed.map((o) => o.def?.name)).toEqual([expect.stringMatching(SECRET)]);
    expect(shown.others()[0]!.players[1]!.life).toBe(38);
  });
});

describe('cards taken from the top of a library', () => {
  it.each([
    'Look at the top four cards of your library. Put up to two of them into your hand and the rest on the bottom of your library in a random order.',
    'Look at the top four cards of your library. Put two of those cards into your hand and the rest on the bottom of your library in any order.',
    'Look at the top four cards of your library. Put one of them into your hand and the rest on top of your library in any order.',
  ])('only looked at: the others learn no card (%s)', (text) => {
    const g = game('{0}: ' + text, 'Creature — Elf', SHOW);
    expect(g.top.length).toBeGreaterThan(3);
    const sent = JSON.stringify([g.bob, g.watcher]);
    expect(sent).not.toMatch(SECRET);
    for (const id of g.top) expect(sent).not.toContain(id);
  });
  it.each([
    ['Look at the top four cards of your library. You may reveal up to two Elf cards from among them and put them into your hand. Put the rest on the bottom of your library in a random order.', 2],
    ['Look at the top four cards of your library. You may reveal an Elf card from among them and put it into your hand. Put the rest on the bottom of your library in any order.', 1],
  ])('only what was taken is shown (%s)', (text, n) => {
    const g = game('{0}: ' + text, 'Creature — Elf', SHOW);
    // Shown as they are taken (the names below), and hidden in the hand again once the ability is done (CR 701.20a).
    for (const v of g.others()) expect(v.revealed).toStrictEqual([]);
    const names = new Set(JSON.stringify([g.bob, g.watcher]).match(/S0[NLU]\d\d\d/g));
    expect(names.size).toBe(n);
  });
  it.each([
    'Reveal cards from the top of your library until you reveal two Elf cards. Put those cards into your hand and the rest on the bottom of your library in a random order.',
    'Reveal the top four cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.',
    'Reveal the top four cards of your library. You may put a creature card and/or a land card from among them into your hand. Put the rest on the bottom of your library in a random order.',
  ])('revealed, and hidden again where they went (%s)', (text) => {
    const g = game('{0}: ' + text, 'Creature — Elf', SHOW);
    expect(JSON.stringify(g.bob)).toMatch(SECRET);
    for (const v of g.others()) expect(v.revealed).toStrictEqual([]);
  });
});
