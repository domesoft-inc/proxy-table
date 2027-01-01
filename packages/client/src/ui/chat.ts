// Game log. What people say is on the Chat tab (chatTab.ts).
import { h, setChildren } from './dom.js';
import type { Ui } from './uiTypes.js';
import { nameLinker, notePrints, type SeenPrints } from './logNames.js';
import { compactLog } from './rules/logLines.js';
import { isChatLine } from './viewModel.js';
import { added, announce, matchLine } from '../store/match.js';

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

interface Line {
  key: string;
  /** A heading for a turn. */
  turn: boolean;
  make: () => HTMLElement;
}
const line = (of: { kind: string }, text: string, make: () => HTMLElement): Line => ({ key: `${of.kind}|${text}`, turn: of.kind === 'turn', make });

export class ChatPanel {
  readonly element: HTMLElement;
  private readonly list = h('div.log');
  private readonly notices = h('div.notices');
  private shown: readonly string[] = [];
  /** Rules rooms: show every step and mana line (otherwise one heading per turn). */
  private everyStep = true;
  private shownSteps = true;
  private lines: { key: string; turn: boolean; el: HTMLElement }[] = [];
  /** The pointer is on a card name: the log holds still under it. */
  private pointing = false;
  /** False until the first log arrives, so joining a game does not replay its emotes. */
  private heard = false;
  private readonly stepsBox = h('input', { type: 'checkbox', checked: true });
  private readonly stepsToggle = h('label.log-steps', { title: 'Show a line for every step of every turn and every land tapped for mana' }, this.stepsBox, ' Every step');

  /** The printings seen this game, for the names in the log. */
  private readonly seen: SeenPrints = new Map();

  constructor(private readonly ui: () => Ui) {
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
    this.element = h('section.chat', null, h('div.panel-head', null, h('span.panel-title', null, 'Table log'), this.stepsToggle), this.list, this.notices);
  }

  /**
   * Lines already on screen stay as they are, so that a name being pointed at is not replaced. The
   * log grows at the end and drops off the front: find how far it has moved on, and keep those. The
   * headings of turns are matched by themselves: the oldest turn's moves down as its lines go.
   */
  private keep(wanted: readonly Line[]): HTMLElement[] {
    const old = this.lines.filter((l) => !l.turn);
    const lines = wanted.filter((l) => !l.turn);
    let from = 0;
    let first = 0;
    let same = 0;
    // The first line may read differently (its repeat count goes down as the oldest go): then from the second.
    search: for (first = 0; first < 2; first++) {
      for (from = 0; from < old.length; from++) {
        same = 0;
        while (first + same < lines.length && from + same < old.length && old[from + same]!.key === lines[first + same]!.key) same++;
        // All that is left of the old log, but perhaps its last line (a repeat count goes up).
        if (same > 0 && same >= old.length - from - 1) break search;
        same = 0;
      }
    }
    const headings = new Map(this.lines.filter((l) => l.turn).map((l) => [l.key, l.el]));
    let at = -first;
    this.lines = wanted.map(({ key, turn, make }) => {
      if (!turn) {
        const el = at >= 0 && at < same ? old[from + at]!.el : make();
        at++;
        return { key, turn, el };
      }
      const el = headings.get(key) ?? make();
      headings.delete(key);
      return { key, turn, el };
    });
    return this.lines.map((l) => l.el);
  }

  render(): void {
    const { log, players, settings } = this.ui().view;
    const names = players.map((p) => p.name);
    const rules = settings.mode === 'rules';
    this.stepsToggle.hidden = !rules;
    this.list.classList.toggle('manual', !rules);
    // Also when no line is new: a line's card may reach the table after the line does.
    notePrints(this.seen, this.ui());
    if (this.shownSteps === this.everyStep && log.length === this.shown.length && log.every((line, i) => line === this.shown[i])) return;
    if (this.heard) {
      for (const line of added(this.shown, log)) {
        const code = isChatLine(line, names) ? matchLine(line) : null;
        if (code) announce(code);
      }
    }
    this.heard = true;
    const link = nameLinker(this.ui(), this.seen);
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 24;
    // Emotes are still played above as they arrive; the lines themselves stay out of the log.
    const happened = log.filter((text) => !isChatLine(text, names));
    const wanted = rules
      ? compactLog(happened, this.everyStep).map((e) =>
          line(e, e.text, () =>
            e.kind === 'turn' ? h('div.log-line.log-turn', null, e.text) : h('div.log-line', { class: e.kind === 'detail' ? 'log-detail' : '' }, ...link(e.text)),
          ),
        )
      : groupLog(happened).map((e) =>
          line(e, logText(e), () =>
            e.kind === 'turn'
              ? h('div.log-line.log-turn', { role: 'separator' }, e.text)
              : h('div.log-line', { title: e.count > 1 ? `${e.count} times in a row` : '' }, ...link(logText(e))),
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
    // The line takes its height from the log: one that was at the bottom stays there, or it would stop following.
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 24;
    this.notices.append(line);
    if (atBottom) this.list.scrollTop = this.list.scrollHeight;
    setTimeout(() => line.remove(), 8000);
  }
}
