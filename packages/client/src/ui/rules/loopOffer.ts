// The loop shortcut (rules/src/loops.ts): once the player has played the same loop three times by
// hand the dock offers to repeat it as many times as they type. It is only a chip: it can be ignored,
// or put away for that loop until the turn is over. The others are asked in the usual pop-up.
import type { Answer, PromptBody, SeatView } from '@proxytable/rules';
import { h, setChildren } from '../dom.js';
import type { RulesController } from './controller.js';
import type { Names } from './words.js';
import { seatName } from './words.js';
import './loopOffer.css';

/** The engine knows players as "Seat 1": the table reads their names. */
export const withSeatNames = (names: Names, text: string): string =>
  text.replace(/\bSeat (\d+)\b/g, (_all, n: string) => seatName(names, Number(n) - 1));

const describeLoop = (names: Names, steps: readonly string[], changes: readonly string[]): HTMLElement[] => [
  h('ul.r-loop-steps', null, ...steps.map((s) => h('li', null, withSeatNames(names, s)))),
  ...(changes.length > 0 ? [h('p.r-loop-each', null, 'Each time: ' + withSeatNames(names, changes.join(', ')) + '.')] : []),
];

/** What another player is shown of the loop, with the two answers they have. */
export function loopQuestion(names: Names, loop: NonNullable<Extract<PromptBody, { k: 'yesNo' }>['loop']>, option: (label: string, answer: Answer) => HTMLElement): HTMLElement[] {
  return [
    h('p', null, seatName(names, loop.by) + ' wants to repeat this loop ' + (loop.times === 1 ? 'once' : loop.times + ' times') + ':'),
    ...describeLoop(names, loop.steps, loop.changes),
    h('p.r-loop-each', null, 'To cast something or use an ability, respond: the loop stops at your next chance to act.'),
    h('div.r-prompt-actions', null, option('Let it run', { k: 'yesNo', yes: true }), option('Respond', { k: 'yesNo', yes: false })),
  ];
}

export class LoopOfferChip {
  readonly element = h('div.r-loop');
  private shown = '';
  private open = false;
  /** Loops the player put away this turn. */
  private away: { turn: number; ids: Set<string> } = { turn: -1, ids: new Set() };

  constructor(private readonly rules: () => RulesController) {
    this.element.hidden = true;
  }

  /** Draws again only when the offer changes, so that a number being typed stays. */
  update(view: SeatView, names: Names): void {
    if (this.away.turn !== view.turn.number) this.away = { turn: view.turn.number, ids: new Set() };
    const offer = view.loop && !this.away.ids.has(view.loop.id) ? view.loop : null;
    const key = offer ? JSON.stringify([offer, this.open]) : '';
    if (key === this.shown) return;
    this.shown = key;
    this.element.hidden = offer === null;
    if (!offer) {
      // Closed when the loop is over or proposed; while it is only another player's turn to pass there is nothing to press.
      this.open = false;
      setChildren(this.element, []);
      return;
    }
    const again = (open: boolean): void => {
      this.open = open;
      this.update(view, names);
    };
    if (!this.open) {
      const dismiss = (): void => {
        this.away.ids.add(offer.id);
        this.update(view, names);
      };
      setChildren(this.element, [
        h('div.r-loop-chip', null,
          h('button.btn.small', { type: 'button', title: 'You have played the same loop three times. Say how often to repeat it; the others may respond first.', onclick: () => again(true) }, 'Repeat this loop…'),
          h('button.btn.ghost.small', { type: 'button', title: 'Not this loop, for the rest of the turn', ariaLabel: 'Do not offer this loop again this turn', onclick: dismiss }, '×')),
      ]);
      return;
    }
    const number = h('input', { type: 'number', value: '10', ariaLabel: 'How many times' }) as HTMLInputElement;
    number.min = '1';
    number.max = String(offer.max);
    const send = (): void => {
      const times = Math.floor(Number(number.value));
      if (!(times >= 1 && times <= offer.max)) return this.rules().tell('Type a number from 1 to ' + offer.max + '.');
      this.rules().act({ t: 'loop', id: offer.id, times }, { el: this.element });
    };
    number.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') send();
    });
    setChildren(this.element, [
      ...describeLoop(names, offer.steps, offer.changes),
      h('div.r-loop-times', null, number, h('span', null, 'times (at most ' + offer.max + ')')),
      h('div.r-prompt-actions', null,
        h('button.btn.accent.small', { type: 'button', onclick: send }, 'Repeat it'),
        h('button.btn.small', { type: 'button', onclick: () => again(false) }, 'Not now')),
    ]);
    number.focus?.();
  }
}
