// Cards from outside the game (CR 400.11, outside.ts): "you may reveal a sorcery card you own from outside
// the game and put it into your hand", the same with a card in exile as the other choice, and the longer
// words of learn (CR 701.48), which cards print beside the keyword.
//
// The filter is judged on a card that is in no zone, by what is printed on it: a description that asks
// anything else is not read.
import type { ObjectFilter, StepIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import { alt, lit, map, number, opt, punct, seq, word, type P } from './kit.js';
import type { Steps } from './kit.js';

type Outside = Extract<StepIR, { op: 'outside' }>;

/** What a filter of such a card may ask: what is printed on it. outside.ts outsideFits judges each of them; nothing else is read. */
const OUTSIDE_FIELDS = ['types', 'allTypes', 'subtypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'manaValue', 'name', 'not', 'anyOf'] as const satisfies readonly (keyof ObjectFilter)[];

/** Whether outsideFits (outside.ts) understands every word of the filter. */
function outsideCanTell(f: ObjectFilter): boolean {
  return Object.keys(f).every((k) => (OUTSIDE_FIELDS as readonly string[]).includes(k)) && (f.not === undefined || outsideCanTell(f.not)) && (f.anyOf ?? []).every(outsideCanTell);
}

/** What is asked of the card; null when it is more than a card outside the game can show. */
const printed = (f: ObjectFilter): ObjectFilter | null => (outsideCanTell(f) ? sortFilter(f) : null);

const fromOutside = lit('from outside the game');
/** "a creature or land card you own from outside the game", "a card you own named ~ from outside the game". */
const one: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase, lit('you own'), opt(lit('named ~')), fromOutside), ([, { f, plural }, , self]) =>
  (plural || (self !== undefined && f.name !== undefined) ? null : printed(self === undefined ? f : { ...f, name: '~' })));
const several: P<{ f: ObjectFilter; n: number }> = map(seq(lit('up to'), number, filterPhrase, lit('you own'), fromOutside), ([, n, { f, plural }]) => {
  const said = plural ? printed(f) : null;
  return said && { f: said, n };
});

const step = (filter: ObjectFilter, to: Outside['to'], more: Partial<Outside> = {}): Steps => [{ op: 'outside', filter, n: 1, to, ...more }];

/** "into your hand", "on top of your library". */
const place = alt<P<Outside['to']>[]>(map(lit('into your hand'), () => 'hand' as const), map(lit('on top of your library'), () => 'libraryTop' as const));

const reveals: P<Steps> = map(seq(word('reveal'), one, lit('and put it'), place), ([, f, , to]) => step(f, to, { reveal: true }));
const puts: P<Steps> = map(seq(word('put'), one, place), ([, f, to]) => step(f, to));

/** "... or choose a face-up artifact card you own in exile. Put that card into your hand": both halves describe the same cards. Two sentences (effect.ts acrossSentences). */
export const outsideOrExiled: P<Steps> = map(
  seq(lit('you may reveal'), one, lit('or choose a'), filterPhrase, punct('.'), lit('put that card into your hand')),
  ([, f, , there]): Steps | null => {
    const { faceDown, zone, controller, ...rest } = there.f;
    const said = there.plural || faceDown !== false || zone !== 'exile' || controller !== 'you' ? null : printed(rest);
    return said && JSON.stringify(said) === JSON.stringify(f) ? step(f, 'hand', { reveal: true, orExile: true }) : null;
  },
);

/** CR 701.48a: first the discard and the draw; the Lesson is offered to whoever did not discard. */
export const learnSteps = (): Steps => [
  {
    op: 'may', who: 'you', body: { steps: [{ op: 'discard', who: 'you', n: 1 }] }, ifYouDo: { steps: [{ op: 'draw', who: 'you', n: 1 }] },
    ifYouDont: { steps: step({ subtypes: ['Lesson'] }, 'hand', { reveal: true }) },
  },
];

/** What cards print in parentheses after "Learn": it stands for the keyword action, whose own words the rules give. */
const learnReminder: P<Steps> = map(
  lit('reveal a lesson card you own from outside the game and put it into your hand , or discard a card to draw a card'), learnSteps);

/** "You may ..." from outside the game: an offer by itself, as the step can always be declined (effect.ts asks this before its own "you may"). */
export const outsideOffer: P<Steps> = map(seq(lit('you may'), alt(learnReminder, reveals, puts)), ([, s]) => s);

/** The same told and not offered: nobody else can check what a player owns, so none may be chosen all the same (CR 701.23b, by likeness). */
export const outsideTold: P<Steps> = alt(
  reveals, puts,
  map(seq(word('shuffle'), several, lit('into your library')), ([, { f, n }]) => step(f, 'libraryShuffled', { n })),
);
