// Game log and chat. The input box is built once, so typing survives every state update.
import { LIMITS } from '@proxytable/shared';
import { h, setChildren } from './dom.js';
import type { Ui } from './uiTypes.js';
import { nameLinker } from './logNames.js';
import { compactLog } from './rules/logLines.js';
import { isChatLine } from './viewModel.js';
import { lastSendWent, noteSend } from '../net/serverBus.js';
import { added, announce, emotePicker, logContent, matchLine } from '../store/match.js';

/** One row of the manual table's log: a line (shown once with a count when repeated) or a turn divider. */
export type LogEntry = { kind: 'line'; text: string; count: number } | { kind: 'turn'; text: string };

const TURN_PASSED = /^.+ passes the turn(?:\.| for .+, who is disconnected\.) Turn (\d+): (.+)$/;
const GAME_STARTS = /^The game starts\. (.+) goes first\.$/;

/**
 * The manual table's log as shown: the same line said again and again in a row is shown once with
 * a count ("Dan taps Island ×3"), and a divider names each new turn and whose it is.
 */
export function groupLog(lines: readonly string[]): LogEntry[] {
  const out: LogEntry[] = [];
  for (const text of lines) {
    const last = out.at(-1);
    if (last?.kind === 'line' && last.text === text) {
      last.count += 1;
      continue;
    }
    out.push({ kind: 'line', text, count: 1 });
    const passed = TURN_PASSED.exec(text);
    const started = GAME_STARTS.exec(text);
    if (passed) out.push({ kind: 'turn', text: `Turn ${passed[1]} · ${passed[2]}` });
    else if (started) out.push({ kind: 'turn', text: `Turn 1 · ${started[1]}` });
  }
  return out;
}

/** The text a log entry shows. */
export function logText(entry: LogEntry): string {
  return entry.kind === 'line' && entry.count > 1 ? `${entry.text} ×${entry.count}` : entry.text;
}

export class ChatPanel {
  readonly element: HTMLElement;
  private readonly list = h('div.log');
  private readonly notices = h('div.notices');
  private readonly input = h('input.chat-input', { type: 'text', placeholder: 'Say something…', maxLength: LIMITS.maxChat });
  private shown: readonly string[] = [];
  /** Rules rooms: show every step and mana line (otherwise one heading per turn). */
  private everyStep = true;
  private shownSteps = true;
  private lines: { key: string; el: HTMLElement }[] = [];
  /** The pointer is on a card name: the log holds still under it. */
  private pointing = false;
  /** False until the first log arrives, so joining a game does not replay its emotes. */
  private heard = false;
  /** Lets go of what listens beyond the panel. */
  readonly destroy: () => void;
  private readonly stepsBox = h('input', { type: 'checkbox', checked: true });
  private readonly stepsToggle = h('label.log-steps', { title: 'Show a line for every step of every turn and every land tapped for mana' }, this.stepsBox, ' Every step');

  constructor(private readonly ui: () => Ui) {
    const picker = emotePicker((text) => this.ui().send({ t: 'chat', text }));
    this.destroy = picker.dispose;
    const form = h('form.chat-form', null, this.input, picker, h('button.btn.small', { type: 'submit' }, 'Send'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.input.value.trim();
      if (!text) return;
      noteSend(true); // a sender that does not report (the demo) counts as sent
      this.ui().send({ t: 'chat', text: text.slice(0, LIMITS.maxChat) });
      // Not connected: the message did not go, so it stays in the box to be sent again (an error is shown).
      if (lastSendWent()) this.input.value = '';
    });
    const onName = (e: Event): boolean => (e.target as HTMLElement).classList?.contains('log-card') === true;
    this.list.addEventListener('pointerover', (e) => {
      this.pointing = onName(e);
    });
    this.list.addEventListener('pointerout', (e) => {
      if (onName(e)) this.pointing = false;
    });
    this.stepsBox.addEventListener('change', () => {
      this.everyStep = this.stepsBox.checked;
      this.render();
    });
    this.stepsToggle.hidden = true;
    this.element = h('section.chat', null, h('div.panel-head', null, h('span.panel-title', null, 'Table log'), this.stepsToggle), this.list, this.notices, form);
  }

  /**
   * Lines already on screen stay as they are, so that a name being pointed at is not replaced. The
   * log grows at the end and drops off the front: find how far it has moved on, and keep those.
   */
  private keep(wanted: readonly { key: string; make: () => HTMLElement }[]): HTMLElement[] {
    const old = this.lines;
    let from = 0;
    let same = 0;
    for (; from < old.length; from++) {
      same = 0;
      while (same < wanted.length && from + same < old.length && old[from + same]!.key === wanted[same]!.key) same++;
      // All that is left of the old log, but perhaps its last line (a repeat count goes up).
      if (same > 0 && same >= old.length - from - 1) break;
      same = 0;
    }
    this.lines = wanted.map((w, i) => ({ key: w.key, el: i < same ? old[from + i]!.el : w.make() }));
    return this.lines.map((l) => l.el);
  }

  render(): void {
    const { log, players, settings } = this.ui().view;
    const names = players.map((p) => p.name);
    const rules = settings.mode === 'rules';
    this.stepsToggle.hidden = !rules;
    this.list.classList.toggle('manual', !rules);
    if (this.shownSteps === this.everyStep && log.length === this.shown.length && log.every((line, i) => line === this.shown[i])) return;
    if (this.heard) {
      for (const line of added(this.shown, log)) {
        const code = isChatLine(line, names) ? matchLine(line) : null;
        if (code) announce(code);
      }
    }
    this.heard = true;
    const link = nameLinker(this.ui());
    const said = (text: string): (HTMLElement | string)[] => {
      const code = isChatLine(text, names) ? matchLine(text) : null;
      return code ? [logContent(code)] : link(text);
    };
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 24;
    type Line = { key: string; make: () => HTMLElement };
    const line = (key: string, make: () => HTMLElement): Line => ({ key, make });
    const wanted = rules
      ? compactLog(log, this.everyStep).map((e) =>
          line(`${e.kind}|${e.text}`, () =>
            e.kind === 'turn' ? h('div.log-line.log-turn', null, e.text) : h('div.log-line', { class: e.kind === 'detail' ? 'log-detail' : isChatLine(e.text, names) ? 'said' : '' }, ...said(e.text)),
          ),
        )
      : groupLog(log).map((e) =>
          line(`${e.kind}|${logText(e)}`, () =>
            e.kind === 'turn'
              ? h('div.log-line.log-turn', { role: 'separator' }, e.text)
              : h('div.log-line', { class: isChatLine(e.text, names) ? 'said' : '', title: e.count > 1 ? `${e.count} times in a row` : '' }, ...(matchLine(e.text) ? said(e.text) : link(logText(e)))),
          ),
        );
    const drawn = this.keep(wanted);
    setChildren(this.list, drawn);
    this.shown = [...log];
    this.shownSteps = this.everyStep;
    if ((atBottom && !this.pointing) || this.shown.length <= 1) this.list.scrollTop = this.list.scrollHeight;
  }

  /** Shows a server error briefly under the log (it is not part of view.log). */
  notice(text: string): void {
    const line = h('div.log-line.error', { role: 'alert' }, text);
    this.notices.append(line);
    setTimeout(() => line.remove(), 8000);
  }
}
