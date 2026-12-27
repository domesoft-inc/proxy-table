// The deck the computer player brings: built from the library, a precon, or one of his own files.
import { describe, expect, it } from 'vitest';
import { PLAYMAT_PRESETS, type Card } from '@proxytable/shared';
import { brew, PRECONS, preconCards } from '@proxytable/rules/bot/decks';
import { deckIndex, SOLDIERS } from '../testing/tableKit.js';
import { deckPrefix, ownDeck, ownMat, type OwnDeckDeps } from './botDecks.js';

const card = (name: string, more: Partial<Card> = {}): Card =>
  ({ name, text: '', typeLine: 'Creature — Elf', manaCost: '{1}{G}', cmc: 2, colors: ['G'], colorIdentity: ['G'], pt: '2/2', side: 'front', related: [], isToken: false, printings: [{ set: 'TST', num: '1' }], ...more }) as unknown as Card;

function indexOf(cards: Card[], decks: string[] = []): OwnDeckDeps['index'] {
  const base = deckIndex(async () => SOLDIERS);
  return Object.assign(Object.create(base) as OwnDeckDeps['index'], {
    byName: new Map([...base.byName, ...cards.map((c) => [c.name, c] as const)]),
    bySetNum: new Map(),
    findCard: (ref: { name: string }) => cards.find((c) => c.name === ref.name) ?? base.findCard(ref as never),
    listDecks: async () => decks.map((name) => ({ file: 'Soldiers.cod', name })),
  });
}
/** Dice that fall as told, then in the middle. */
const dice = (...throws: number[]) => () => throws.shift() ?? 0.5;

const WHO = 'J.A.R.V.I.S.';
const precon = PRECONS[0]!;
const itsCards = [...precon.commanders, ...preconCards(precon).map((c) => c.name)].map((n) => card(n));

describe('his own deck', () => {
  it('is a precon now and then, whole, with its commander', async () => {
    const own = await ownDeck({ who: WHO, index: indexOf(itsCards), dice: dice(0, 0), recent: [] });
    expect(own!.about).toContain(precon.name);
    expect(own!.selection.commanders).toHaveLength(precon.commanders.length);
  });

  it('is never a precon with a card missing', async () => {
    const own = await ownDeck({ who: WHO, index: indexOf(itsCards.slice(0, -1)), dice: dice(0, 0, 0.99), recent: [] });
    expect(own?.about ?? '').not.toContain('precon');
  });

  it('is one of his files when he has some, and not the one he just played', async () => {
    const index = indexOf([], ['Ann\'s deck', `${deckPrefix(WHO)}Goblins`, `${deckPrefix(WHO)}Elves`]);
    const own = await ownDeck({ who: WHO, index, dice: dice(0.9, 0, 0), recent: ['Goblins'] });
    expect(own!.about).toBe('Elves, one of his own');
  });

  it('is never one the host has just turned down, even when it is his only file', async () => {
    const index = indexOf(itsCards, [`${deckPrefix(WHO)}Goblins`]);
    // Played lately and nothing else to play: he repeats himself.
    expect((await ownDeck({ who: WHO, index, dice: dice(0.9, 0, 0), recent: ['Goblins'] }))!.about).toBe('Goblins, one of his own');
    // Turned down: he finds something else, here a deck he builds.
    const own = await ownDeck({ who: WHO, index, dice: dice(0.9, 0, 0), recent: [], passed: ['Goblins'] });
    expect(own?.about ?? '').not.toContain('Goblins');
  });

  it('is a colleague\'s own, in her own words', async () => {
    const index = indexOf([], [`${deckPrefix(WHO)}Goblins`, 'Veronica plays Faeries']);
    expect((await ownDeck({ who: 'Veronica', index, dice: dice(0.9, 0, 0), recent: [] }))!.about).toBe('Faeries, one of her own');
  });

  it('is nobody else\'s, and none at all when the library is too small', async () => {
    expect(await ownDeck({ who: WHO, index: indexOf([], ['Ann\'s deck']), dice: dice(0.9, 0), recent: [] })).toBeNull();
    expect(brew([card('Lone Elf')], { dice: dice() })).toBeNull();
  });
});

it('every precon has a commander and makes a hundred cards', () => {
  for (const p of PRECONS) expect([p.name, p.commanders.length + preconCards(p).reduce((n, c) => n + c.count, 0)]).toEqual([p.name, 100]);
});

describe('his mat', () => {
  const pictures = (...names: string[]) => ({ listPlaymats: async () => names.map((name) => ({ name, read: async () => new Blob([name]) })) });
  const encode = async (b: Blob): Promise<string> => 'data:' + (await b.text());

  it('is one of his pictures, and never somebody else\'s', async () => {
    expect(await ownMat(WHO, pictures('Ann\'s cat', 'J.A.R.V.I.S. 1', 'J.A.R.V.I.S. 2'), dice(0.9), encode)).toEqual({ kind: 'image', data: 'data:J.A.R.V.I.S. 2', fit: 'cover' });
    expect(await ownMat(WHO, pictures('Ann\'s cat'), dice(0), encode)).toMatchObject({ kind: 'preset' });
  });

  it('is a built-in one when there is no picture, or a broken one', async () => {
    expect(await ownMat(WHO, {}, dice(0))).toMatchObject({ kind: 'preset' });
    // Any of the built-in ones, by the dice.
    const got = new Set<string>();
    for (let i = 0; i < PLAYMAT_PRESETS.length; i++) {
      const mat = await ownMat(WHO, {}, dice(0, (i + 0.5) / PLAYMAT_PRESETS.length));
      if (mat.kind === 'preset') got.add(mat.id);
    }
    expect([...got].sort()).toEqual([...PLAYMAT_PRESETS].sort());
    expect(await ownMat(WHO, pictures('J.A.R.V.I.S. 1'), dice(0, 0), () => Promise.reject(new Error('damaged')))).toMatchObject({ kind: 'preset' });
  });
});
