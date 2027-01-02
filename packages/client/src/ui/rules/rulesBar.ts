// The rules game's dock, at the bottom of the rail: the turn as a line of step pips (the current one
// lit, your stops ringed: click a pip to set or clear a stop), whose turn it is and whom the game
// waits for, the question being asked, ONE big button that always says what it will do (Space), the
// "pass until" buttons, and a row of tools. Built once; a new view only changes text and what
// is greyed out, so a click is never lost to a redraw.
import { STEPS } from './basics.js';
import type { Step } from '@proxytable/rules';
import { askConfirm } from '../confirm.js';
import { h, setChildren, setText } from '../dom.js';
import { manaCounts, poolCounts, poolTitle } from '../manaPool.js';
import { openMenu } from '../menus.js';
import { openSettings } from '../settingsDialog.js';
import { everyTurnTip, tableTurn } from '../tableTurn.js';
import type { Ui } from '../uiTypes.js';
import { NAG_MS } from './controller.js';
import { openFixPanel } from './fixPanel.js';
import { openShortcutSheet } from './keys.js';
import { LoopOfferChip } from './loopOffer.js';
import { refreshPictures, settlePictures } from './pickCards.js';
import { forgetPicture } from './pickCards.js';
import { renderPrompt } from './promptPanel.js';
import { STEP_LABEL, forYou, seatName } from './words.js';

/** Steps that begin a new part of the turn: the pips before them get a little more room. */
const GROUP_START: readonly Step[] = ['main1', 'beginCombat', 'main2', 'end'];
/** Steps where no player gets priority (CR 502.4, 514.3): no stop can be set on them. */
const NO_STOP: readonly Step[] = ['untap', 'cleanup'];

const and = (names: readonly string[]): string => (names.length <= 2 ? names.join(' and ') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1));

/** What the "pass until" buttons do (rules passing.ts). */
const PASS_TITLE = {
  endOfTurn: 'I am done for this turn: pass now and until the turn ends, past your stops and without attacking. It waits when an opponent casts or activates something, when you are attacked and when you are asked something, then goes on.',
  myTurn: 'Pass now and until your next turn begins, past your stops and without attacking. It waits when an opponent casts or activates something, when you are attacked and when you are asked something, then goes on.',
  change: 'Pass now and until something happens: an opponent casts or activates something, an ability of yours triggers, you are attacked or asked something, or your turn begins. Then it is over. Steps, draws and lands do not count.',
} as const;

export class RulesBar {
  readonly element = h('div.turnbar.rules-bar');
  private readonly turn = h('span.turn-num');
  private readonly who = h('span.turn-who');
  private readonly stepName = h('span.r-stepname');
  private readonly pips: HTMLButtonElement[];
  private readonly status = h('div.r-status', { role: 'status' });
  private readonly notice = h('div.r-notice', { role: 'status' });
  private readonly promptBox = h('div.r-prompt-box');
  private readonly primary: HTMLButtonElement;
  private readonly endTurn: HTMLButtonElement;
  private readonly untilMine: HTMLButtonElement;
  private readonly untilChange: HTMLButtonElement;
  private readonly stopPassing: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private readonly fix: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly stops: HTMLButtonElement;
  private readonly loops = new LoopOfferChip(() => this.ui().rules!);
  private promptKey = '';

  constructor(private readonly ui: () => Ui) {
    const rules = () => this.ui().rules!;
    this.pips = STEPS.map((s) =>
      h('button.r-pip', { type: 'button', dataset: { step: s }, class: GROUP_START.includes(s) ? 'group' : '', onclick: () => this.toggleStop(s) }, h('span.r-pip-dot')),
    );
    this.primary = h('button.btn.accent.r-primary', { type: 'button', dataset: { key: 'Space' }, onclick: () => void rules().primary({ el: this.primary }) }, 'Pass');
    this.endTurn = h(
      'button.btn.small.r-sec',
      { type: 'button', dataset: { key: 'E' }, title: PASS_TITLE.endOfTurn, onclick: () => void rules().passUntil('endOfTurn', { el: this.endTurn }) },
      'Pass to end of turn',
    );
    this.untilMine = h(
      'button.btn.small.r-sec',
      { type: 'button', title: PASS_TITLE.myTurn, onclick: () => void rules().passUntil('myTurn', { el: this.untilMine }) },
      'Pass until your turn',
    );
    this.untilChange = h(
      'button.btn.small.r-sec',
      { type: 'button', dataset: { key: 'N' }, title: PASS_TITLE.change, onclick: () => void rules().passUntil('change', { el: this.untilChange }) },
      'Pass until something happens',
    );
    this.stopPassing = h('button.btn.small.r-sec.r-stop-passing', { type: 'button', dataset: { key: 'N' }, onclick: () => void rules().stopPassing() }, 'Stop passing');
    this.cancel = h('button.btn.small.r-sec', { type: 'button', dataset: { key: 'Esc' }, title: 'Take back the spell or ability you are casting', onclick: () => void rules().act({ t: 'cancel' }, { el: this.cancel }) }, 'Cancel');
    this.undo = h(
      'button.btn.small.r-sec',
      { type: 'button', dataset: { key: 'Z' }, title: 'Undo your last action, if nobody has acted since. Draws, shuffles, reveals and mulligans are final.', onclick: () => void rules().undo() },
      'Undo',
    );
    this.fix = h('button.btn.ghost.small', { type: 'button', title: 'Put anything right by hand (logged for everyone)', onclick: () => void openFixPanel(rules()) }, 'Fix…');
    this.more = h('button.btn.ghost.small', { type: 'button', title: 'Dice, a coin, conceding', onclick: () => this.openMore() }, 'More ▾');
    this.stops = h('button.btn.ghost.small', { type: 'button', title: 'When the game stops to let you act (the ringed dots above are the same stops)', onclick: () => openSettings() }, 'Stops…');
    this.element.append(
      h('div.r-phase', { role: 'group', ariaLabel: 'The steps of the turn. Click one to stop there.' }, ...this.pips),
      h('div.r-turnline', null, this.turn, this.who, this.stepName),
      this.status,
      this.notice,
      this.promptBox,
      this.loops.element,
      this.primary,
      h('div.r-secondary', null, this.endTurn, this.untilMine, this.untilChange, this.stopPassing, this.cancel, this.undo),
      h(
        'div.r-utility',
        null,
        this.fix,
        this.stops,
        this.more,
        h('span.spacer'),
        h('button.btn.ghost.small.r-help', { type: 'button', title: 'Keyboard shortcuts', ariaLabel: 'Keyboard shortcuts', onclick: () => void openShortcutSheet() }, '?'),
      ),
    );
    this.notice.hidden = true;
  }

  /** The table is gone: nothing here listens or keeps it any more. */
  destroy(): void {
    this.loops.destroy();
    forgetPicture();
  }

  /** Which of the viewer's two lists of stops the pips show: their own turn's, or other players' turns'. */
  private stopKey(): 'own' | 'opponents' {
    const rules = this.ui().rules;
    return rules?.view?.turn.active === rules?.seat ? 'own' : 'opponents';
  }

  /** A click on a pip: sets or clears the stop for that step, for the kind of turn it is now. */
  private toggleStop(step: Step): void {
    const rules = this.ui().rules;
    const me = rules?.seat ?? null;
    const stops = me === null ? null : rules?.view?.players[me]?.stops;
    if (!rules || !stops || NO_STOP.includes(step)) return;
    const key = this.stopKey();
    const list = stops[key].includes(step) ? stops[key].filter((s) => s !== step) : [...stops[key], step];
    rules.setStops({ ...stops, [key]: list });
  }

  /** Dice, the coin and conceding: used seldom, so behind one button. */
  private openMore(): void {
    const ui = this.ui();
    const rules = ui.rules;
    const view = rules?.view;
    if (!rules || !view) return;
    const watching = rules.spectator;
    const die = (sides: number) => (): void => ui.send({ t: 'die', sides });
    // Once the game is over there is nothing to concede.
    const cannotConcede = watching || view.result !== null || (view.viewer !== null && view.players[view.viewer]?.status !== 'playing');
    const r = this.more.getBoundingClientRect() as Partial<DOMRect>;
    openMenu(r.left ?? 0, (r.top ?? 0) - 150, [
      { header: 'Roll' },
      { label: 'd6', hint: 'Roll a six-sided die', disabled: watching, action: die(6) },
      { label: 'd20', hint: 'Roll a twenty-sided die', disabled: watching, action: die(20) },
      { label: 'Coin', hint: 'Flip a coin', disabled: watching, action: die(2) },
      { separator: true },
      {
        label: 'Concede',
        hint: 'Leave this game (you lose)',
        disabled: cannotConcede,
        action: () => {
          askConfirm('Concede this game? You lose and the others play on.', 'Concede', () => {
            if (rules.view?.result === null) void rules.act({ t: 'concede' });
          });
        },
      },
    ]);
  }

  render(): void {
    const ui = this.ui();
    const rules = ui.rules;
    const view = rules?.view;
    if (!rules || !view) {
      setText(this.who, 'Starting…');
      return;
    }
    const names = rules.names;
    const me = rules.seat;
    const mine = view.turn.active === me;
    const playing = view.stage === 'playing';
    setText(this.turn, playing ? 'Turn ' + tableTurn(view.turn.number, view.players.length, view.turn.offset) + (view.dayNight ? ' · ' + view.dayNight : '') : 'Mulligans');
    this.turn.title = playing ? everyTurnTip(view.turn.number) : '';
    // An extra turn or phase is said so (CR 500.7, 500.8), so that nobody wonders why the order changed.
    const extra = playing ? view.turn.extra : undefined;
    const turnWord = extra?.turn ? 'extra turn' : 'turn';
    setText(this.who, mine ? 'Your ' + turnWord : seatName(names, view.turn.active) + "'s " + turnWord);
    this.who.classList.toggle('me', mine);
    setText(this.stepName, playing ? STEP_LABEL[view.turn.step] + (extra?.phase ? ' (extra phase)' : '') : '');

    // ---- the steps ----
    const stops = me === null ? null : view.players[me]?.stops;
    const key = this.stopKey();
    const at = playing ? STEPS.indexOf(view.turn.step) : -1;
    const whose = key === 'own' ? 'your turns' : "other players' turns";
    this.pips.forEach((pip, i) => {
      const step = STEPS[i]!;
      const stop = stops?.[key].includes(step) === true;
      const can = stops != null && !NO_STOP.includes(step);
      pip.classList.toggle('current', i === at);
      pip.classList.toggle('past', i < at);
      pip.classList.toggle('stop', stop);
      pip.classList.toggle('fixed', !can);
      pip.title = STEP_LABEL[step] + (i === at ? ' (now)' : '') + (can ? (stop ? ': the game stops here on ' + whose + '. Click to clear the stop.' : ': click to stop here on ' + whose + '.') : '');
      pip.setAttribute('aria-pressed', String(stop));
    });

    // ---- whom the game waits for ----
    const parts: HTMLElement[] = [];
    const waitedFor = rules.waitingOnMeFor();
    const onMe = waitedFor !== null;
    const nag = onMe && waitedFor >= NAG_MS;
    if (view.result) {
      const text = view.result.draw || view.result.winners.length === 0 ? 'The game is a draw.' : view.result.winners.map((s) => seatName(names, s)).join(' and ') + ' won.';
      parts.push(h('span.r-result', null, 'Game over: ' + text));
    } else {
      const mineWaits = view.waiting.filter((w) => w.seat === me);
      const others = view.waiting.filter((w) => w.seat !== me);
      if (mineWaits.length > 0) {
        const what = mineWaits[0]!.what;
        // The question itself is in the card below: the line only says whose move it is.
        const text = nag ? 'Waiting on you' : what === 'has priority' ? 'You have priority' : view.myPrompt ? 'Your move' : 'Your move: ' + forYou(what);
        parts.push(h('span.r-waiting.me', { class: nag ? 'nag' : '', title: forYou(what) }, text));
      }
      const seats = [...new Set(others.map((w) => w.seat))];
      if (seats.length > 0) {
        const detail = others.map((w) => seatName(names, w.seat) + ' ' + (w.what === 'has priority' ? 'has priority' : 'is ' + w.what)).join('; ');
        parts.push(
          h(
            'span.r-waiting',
            { title: detail },
            (mineWaits.length > 0 ? 'Also waiting on ' : 'Waiting on ') + and(seats.map((s) => seatName(names, s))),
            seats.length === 1 && others[0]!.what !== 'has priority' ? h('span.r-what', null, ' · ' + others[0]!.what) : null,
          ),
        );
      }
      for (const seat of seats) {
        const away = ui.view.players.find((p) => p.seat === seat)?.connected === false;
        if (away && !rules.spectator) {
          parts.push(h('button.mini.accent', { type: 'button', title: 'They are disconnected: give their usual answer now', onclick: () => void rules.actFor(seat) }, 'Answer for ' + seatName(names, seat)));
        }
      }
    }
    const pool = me === null ? [] : (view.players[me]?.pool ?? []);
    if (pool.length > 0) {
      parts.push(h('span.r-pool', { title: poolTitle(pool) }, 'Floating ', ...manaCounts(poolCounts(pool))));
    }
    if (rules.spectator) parts.push(h('span.r-watch', null, 'You are watching'));
    setChildren(this.status, parts);

    const notice = rules.notice ?? rules.passStopped;
    setText(this.notice, notice ?? '');
    this.notice.hidden = !notice;

    // ---- the question ----
    const draft = rules.draft;
    const pk = view.myPrompt ? view.myPrompt.id + ':' + (draft?.version ?? 0) + ':' + view.v + ':' + (rules.undoable ? 'u' : '') : '';
    if (pk !== this.promptKey) {
      this.promptKey = pk;
      const panel = renderPrompt(ui, () => (this.promptKey = ''));
      // The pop-up is rebuilt after every pick: it only makes its entrance when none was open,
      // and stays scrolled where it was.
      const old = this.promptBox.firstChild as HTMLElement | null;
      const scrolled = old?.scrollTop ?? 0;
      if (panel && !old) panel.dataset.enter = '';
      setChildren(this.promptBox, panel ? [panel] : []);
      if (panel && scrolled > 0) panel.scrollTop = scrolled;
      if (panel) settlePictures();
    } else if (view.myPrompt) refreshPictures();
    this.promptBox.hidden = !view.myPrompt;
    this.loops.update(view, rules.names);

    // ---- the buttons ----
    const primary = rules.primaryAction();
    // The pop-up's copy of the big button says the same as the big button.
    const confirm = this.promptBox.querySelector?.('.r-confirm');
    if (confirm && primary) setText(confirm, primary.label);
    setText(this.primary, primary ? primary.label : rules.mustPick ? 'Choose Yes or No' : 'Pass');
    this.primary.disabled = primary === null;
    this.primary.classList.toggle('ready', primary !== null);
    this.primary.classList.toggle('mine', primary !== null && onMe);
    this.primary.classList.toggle('nag', primary !== null && nag);
    this.element.classList.toggle('mine', mine);
    this.element.classList.toggle('on-me', onMe);
    const passing = stops?.passUntil ?? null;
    this.endTurn.disabled = rules.spectator || !playing;
    this.untilMine.disabled = rules.spectator || !playing;
    this.untilChange.disabled = rules.spectator || !playing;
    // While the game asks a question the answer comes first: the "pass until" buttons step aside.
    this.endTurn.hidden = passing !== null || view.myPrompt !== null || rules.spectator;
    this.untilMine.hidden = passing !== null || view.myPrompt !== null || rules.spectator;
    this.untilChange.hidden = passing !== null || view.myPrompt !== null || rules.spectator;
    // Someone watching has nothing to press: the status line says whom the game waits for.
    this.primary.hidden = rules.spectator;
    this.stopPassing.hidden = passing === null;
    // Waiting at something, with the passing still on: it goes on once that is passed or answered.
    const waits = passing !== null && rules.passStopped !== null;
    const goal = passing?.k === 'endOfTurn' ? 'to end of turn' : passing?.k === 'myTurn' ? 'until your turn' : 'until something happens';
    setText(this.stopPassing, (waits ? 'Then passing ' : 'Passing ') + goal + ': stop');
    this.stopPassing.title = waits ? 'Once you have passed or answered this, the game goes on passing for you. Click to have it stop that.' : 'The game passes for you. Click to have it stop.';
    this.cancel.hidden = !view.myActions.some((x) => x.action.t === 'cancel');
    // Always in its place beside the pass buttons, greyed out when there is nothing to take back.
    this.undo.hidden = rules.spectator;
    this.undo.disabled = !rules.undoable;
    this.fix.disabled = rules.spectator;
    // None of these is anything to someone watching.
    for (const button of [this.fix, this.stops, this.more]) button.hidden = rules.spectator;
  }
}
