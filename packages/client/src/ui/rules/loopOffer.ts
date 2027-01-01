// The loop shortcut (rules/src/loops.ts): once the player has played the same loop three times by
// hand a pop-up offers to repeat it as many times as they type. It never blocks the game: passing and
// playing go on under it, "Not now" folds it to a chip in the dock, and the chip can be put away for
// that loop until the turn is over. The others are asked in the usual pop-up.
import type { Answer, PromptBody, SeatView } from '@proxytable/rules';
import { h, setChildren } from '../dom.js';
import { escapeLayer } from '../escape.js';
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

const whole = (n: number): string => n.toLocaleString('en-US');

/** What was typed as a number, with or without commas or spaces between the digits; null when it is none. */
export function typedTimes(text: string): number | null {
  const digits = text.replace(/[,\s]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** The number an opponent types: how far they let the loop run. It is kept while the pop-up is drawn again. */
export interface TypedNumber {
  text: string;
  keep(text: string): void;
  send(answer: Answer, el: Element): void;
}

/** "Let it run 10 times, then respond" (CR 733.2b). */
function respondAfter(most: number, typed: TypedNumber, words = { before: 'Or let it run', button: 'Respond after that', label: 'How many times before you respond' }): HTMLElement[] {
  const number = h('input', { type: 'text', inputMode: 'numeric', value: typed.text, ariaLabel: words.label }) as HTMLInputElement;
  const wrong = h('p.r-loop-wrong', { role: 'alert', hidden: true }, 'Type a whole number from 1 to ' + whole(most) + '.');
  const send = (): void => {
    const after = typedTimes(number.value);
    wrong.hidden = after !== null && after >= 1 && after <= most;
    if (after !== null && wrong.hidden) typed.send({ k: 'yesNo', yes: false, after }, number);
  };
  number.addEventListener('input', () => typed.keep(number.value));
  number.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') send();
  });
  return [
    h('div.r-loop-times.r-loop-after', null, h('span', null, words.before), number, h('span', null, most === 1 ? 'time, then' : 'times, then'), h('button.btn', { type: 'button', onclick: send }, words.button)),
    wrong,
  ];
}

/** What another player is shown of the loop, with the answers they have. */
export function loopQuestion(names: Names, loop: NonNullable<Extract<PromptBody, { k: 'yesNo' }>['loop']>, option: (label: string, answer: Answer) => HTMLElement, typed: TypedNumber): HTMLElement[] {
  if (loop.draw) {
    return [
      loop.again ? h('p', null, 'Nobody stopped the loop for three rounds, so everyone is asked again.') : null,
      h('p', null, 'This loop goes on by itself, and nothing in it ends the game. It is a draw unless somebody can stop it.'),
      ...describeLoop(names, loop.steps, loop.changes),
      h('p.r-loop-each', null, 'The game ends in a draw when everyone agrees. If you can stop the loop, play goes on to your next chance to act, at once or after as many repeats as you type.'),
      h('div.r-prompt-actions', null, option('I can stop it now', { k: 'yesNo', yes: false }), option('Agree to a draw', { k: 'yesNo', yes: true })),
      ...(loop.times > 0 ? respondAfter(loop.times, typed, { before: 'Or repeat it', button: 'I stop it after that', label: 'How many times before you stop it' }) : []),
    ].filter((x) => x !== null);
  }
  return [
    h('p', null, seatName(names, loop.by) + ' has an infinite loop and wants to repeat this loop ' + (loop.times === 1 ? 'once' : whole(loop.times) + ' times') + ':'),
    ...describeLoop(names, loop.steps, loop.changes),
    h('p.r-loop-each', null, 'To cast something or use an ability, respond: the loop stops at your next chance to act. If several players want to respond, the earliest one decides.'),
    h('div.r-prompt-actions', null, option('Let it run', { k: 'yesNo', yes: true }), option('Respond now', { k: 'yesNo', yes: false })),
    ...(loop.times > 1 ? respondAfter(loop.times - 1, typed) : []),
  ];
}

export class LoopOfferChip {
  readonly element = h('div.r-loop');
  private shown = '';
  /** Loops whose pop-up the player folded to the chip this turn. */
  private folded = new Set<string>();
  /** Loops the player put away this turn. */
  private away: { turn: number; ids: Set<string> } = { turn: -1, ids: new Set() };

  private fold: () => void = () => {};
  /** Escape does what "Not now" does, also while the number has the focus. */
  private readonly escape = escapeLayer(() => this.fold());

  constructor(private readonly rules: () => RulesController) {
    this.element.hidden = true;
  }

  /** Draws again only when the offer changes, so that a number being typed stays. */
  update(view: SeatView, names: Names): void {
    if (this.away.turn !== view.turn.number) {
      this.away = { turn: view.turn.number, ids: new Set() };
      this.folded.clear();
    }
    const offer = view.loop && !this.away.ids.has(view.loop.id) ? view.loop : null;
    const open = offer !== null && !this.folded.has(offer.id);
    const key = offer ? JSON.stringify([offer, open]) : '';
    if (key === this.shown) return;
    this.shown = key;
    this.element.hidden = offer === null;
    this.escape.set(open);
    if (!offer) {
      setChildren(this.element, []);
      return;
    }
    const again = (show: boolean): void => {
      if (show) this.folded.delete(offer.id);
      else this.folded.add(offer.id);
      this.update(view, names);
    };
    this.fold = () => again(false);
    if (!open) {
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
    // Not a number field: those take no commas, and the wheel changes them by accident.
    const number = h('input', { type: 'text', inputMode: 'numeric', placeholder: '1,000', ariaLabel: 'How many times' }) as HTMLInputElement;
    const wrong = h('p.r-loop-wrong', { role: 'alert', hidden: true }, 'Type a whole number from 1 to ' + whole(offer.max) + '.');
    const send = (): void => {
      const times = typedTimes(number.value);
      wrong.hidden = times !== null && times >= 1 && times <= offer.max;
      if (times !== null && wrong.hidden) this.rules().act({ t: 'loop', id: offer.id, times }, { el: this.element });
    };
    number.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') send();
    });
    // The number is not focused by itself: the pop-up comes unasked, and a Space meant to pass would land in it.
    setChildren(this.element, [
      h('section.r-prompt.r-loop-ask', { role: 'dialog', ariaLabel: 'Infinite loop detected', dataset: { enter: '' } },
        h('div.r-prompt-head', null, h('span.r-prompt-title', null, 'Infinite loop detected')),
        h('div.r-prompt-body', null,
          h('p', null, 'Would you like to repeat this loop?'),
          ...describeLoop(names, offer.steps, offer.changes),
          h('div.r-loop-times', null, h('span', null, 'Repeat it'), number, h('span', null, 'times')),
          wrong,
          h('p.r-loop-each', null, 'Up to ' + whole(offer.max) + '.' + (offer.max < Number.MAX_SAFE_INTEGER ? ' This loop makes tokens, mana or cards, and the table can only hold so many.' : '')),
          h('div.r-prompt-actions.r-popup-actions', null,
            h('button.btn.accent', { type: 'button', onclick: send }, 'Repeat it'),
            h('button.btn', { type: 'button', onclick: () => again(false) }, 'Not now')))),
    ]);
  }

  destroy(): void {
    this.escape.set(false);
  }
}
