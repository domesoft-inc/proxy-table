// Chat on its own: in the room before the game, and as the table's Chat tab. It keeps what has been
// said itself, since the log it is read from drops its oldest lines as a game goes on.
import { LIMITS } from '@proxytable/shared';
import { lastSendWent, noteSend } from '../net/serverBus.js';
import { added, emotePicker, logContent, matchLine } from '../store/match.js';
import './chatTab.css';
import { watchingRoom } from './deckShare.js';
import { h } from './dom.js';
import { isChatLine } from './viewModel.js';
import { openWhisper } from './whisperDialog.js';
import { CHAT_KEPT, followWhispers, type Whisper } from './whispers.js';

export class ChatTab {
  readonly element: HTMLElement;
  private readonly list = h('div.ct-lines', { role: 'log', 'aria-label': 'Chat' });
  private readonly notices = h('div.notices');
  private readonly empty = h('p.ct-empty', null, 'Nobody has said anything yet.');
  private readonly input = h('input.chat-input', { type: 'text', placeholder: 'Say something…', maxLength: LIMITS.maxChat });
  private log: readonly string[] = [];
  private count = 0;
  /** The log has been read once: what is in it then, and the whispers kept from before, were said before this was made. */
  private heard = false;
  private replaying = false;
  private readonly form: HTMLElement;
  /** Told when something arrives between two updates of the log. */
  onSaid?: () => void;
  readonly destroy: () => void;

  /** `events`: show what happened too (joins, decks, settings), not only what was said. */
  constructor(
    send: (text: string) => void,
    private readonly events = false,
    /** At the table the emote wheel answers its key; the room before the game has none. */
    hotkey = false,
  ) {
    const picker = emotePicker(send, Date.now, hotkey);
    picker.classList.add('ct-emotes');
    const form = h('form.chat-form', null, this.input, picker, h('button.btn.small', { type: 'submit' }, 'Send'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.input.value.trim();
      if (!text) return;
      const said = text.slice(0, LIMITS.maxChat);
      // "/whisper" asks who and what. Someone watching cannot say anything aloud, so whatever they
      // type goes the same way.
      const command = /^\/(?:whisper|w)(?:\s+|$)/i.exec(said);
      if (command || watchingRoom()) {
        if (openWhisper(said.slice(command?.[0].length ?? 0))) this.input.value = '';
        else this.notice('There is nobody here to whisper to.');
        return;
      }
      noteSend(true);
      send(said);
      if (lastSendWent()) this.input.value = '';
    });
    this.form = form;
    this.element = h('section.ct', null, this.empty, this.list, this.notices, form);
    // Those already kept are handed over at once: shown, and not counted.
    this.replaying = true;
    const stop = followWhispers((w) => this.showWhisper(w));
    this.replaying = false;
    this.destroy = () => {
      stop();
      picker.dispose();
    };
    this.forWatcher();
  }

  /** A watcher keeps a box to type in, for whispers alone. */
  private forWatcher(): void {
    const watching = watchingRoom();
    this.form.classList.toggle('whisper-only', watching);
    (this.input as HTMLInputElement).placeholder = watching ? 'Type /whisper to message a player' : 'Say something…';
  }

  private showWhisper(w: Whisper): void {
    const who = w.mine ? `To ${w.to} (whisper)` : `${w.from} whispers`;
    this.add(h('div.ct-line.ct-whisper', null, h('b.ct-who', null, who), h('span', null, w.text)));
    if (!w.mine && !this.replaying) {
      this.count += 1;
      this.onSaid?.();
    }
  }

  private add(...lines: HTMLElement[]): void {
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 24;
    this.list.append(...lines);
    while (this.list.childElementCount > CHAT_KEPT) this.list.firstElementChild?.remove();
    this.empty.hidden = true;
    if (atBottom) this.list.scrollTop = this.list.scrollHeight;
  }

  /** How many chat lines others have said since this was made, for marking the tab unread. */
  get said(): number {
    return this.count;
  }

  /** Shows a server error briefly over the box, such as a message that was not taken. */
  notice(text: string): void {
    const line = h('div.ct-line.error', { role: 'alert' }, text);
    // The line takes its height from the chat: one that was at the bottom stays there, or it would stop following.
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 24;
    this.notices.append(line);
    if (atBottom) this.list.scrollTop = this.list.scrollHeight;
    setTimeout(() => line.remove(), 8000);
  }

  /** me: the name of the player at this page, whose own lines are nothing new to them. */
  update(log: readonly string[], names: readonly string[], me?: string): void {
    this.forWatcher();
    const fresh = added(this.log, log).filter((line) => this.events || isChatLine(line, names));
    this.log = [...log];
    const news = this.heard;
    this.heard = true;
    if (fresh.length === 0) return;
    const lines: HTMLElement[] = [];
    for (const line of fresh) {
      if (!isChatLine(line, names)) {
        lines.push(h('div.ct-line.ct-event', null, line));
        continue;
      }
      const code = matchLine(line);
      const who = names.find((n) => line.startsWith(`${n}: `)) ?? '';
      lines.push(h('div.ct-line', null, ...(code ? [logContent(code)] : [h('b.ct-who', null, who), h('span', null, line.slice(who.length + 2))])));
      // "Ann: Bob: hi" may be Ann's, or one called "Ann: Bob": it is news unless it can only be the player's own.
      if (news && names.some((n) => n !== me && line.startsWith(`${n}: `))) this.count += 1;
    }
    this.add(...lines);
  }
}
