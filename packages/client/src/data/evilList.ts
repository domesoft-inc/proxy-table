// Our own evil scores of real cards that are worse than their text lets on (evilCards.txt, made by
// scripts/build-evil.mjs), fetched when a score is first wanted. Every other card, and every homemade
// one, is scored from its text alone (evil.ts).
import type { Card } from '@proxytable/shared';
import { cardEvil, deckEvil, type CardEvil, type DeckEvil, type EvilRow } from './evil.js';

type Scored = Pick<Card, 'text' | 'typeLine' | 'name'> & { isCustom?: boolean };

let known: ReadonlyMap<string, number> = new Map();
let loading: Promise<void> | undefined;
let learned = false;
/** Whether the list is there, so that a score asked for now is the right one. */
export const evilKnown = (): boolean => learned;
/** Each card is read once: the same ones are asked about at every hover and every change to a deck. */
let read = new WeakMap<Scored, CardEvil>();

/** One card a line, its score in hundredths before its name: "975 Some Card". */
export function parseEvilList(text: string): Map<string, number> {
  return new Map(text.split(/\r?\n/).flatMap((line) => {
    const [, hundredths, name] = /^(\d+) (.+)$/.exec(line) ?? [];
    return name === undefined ? [] : [[name, Number(hundredths) / 100] as const];
  }));
}

/** Takes the list in. Scores asked for earlier are to be asked for again. */
export function learnEvil(text: string): void {
  learned = true;
  known = parseEvilList(text);
  read = new WeakMap();
}

/** Fetches the list; without it (it could not be fetched) cards go by their text. */
export function loadEvil(): Promise<void> {
  return (loading ??= import('./evilCards.txt?raw').then(
    ({ default: text }) => learnEvil(text),
    (error: unknown) => {
      loading = undefined;
      console.error('The list of evil cards could not be read.', error);
    },
  ));
}

export function evilOf(card: Scored): CardEvil {
  let evil = read.get(card);
  if (!evil) read.set(card, (evil = cardEvil(card, card.isCustom ? undefined : known.get(card.name))));
  return evil;
}

export const evilOfDeck = (rows: readonly EvilRow[]): DeckEvil => deckEvil(rows, evilOf);
