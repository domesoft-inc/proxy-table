// "Send to a player…": any of your decks, to any of the others in the room.
import { defaultStore } from '../../data/kvStore.js';
import { createMyDecks, infoOf, type MyDecks, type StoredDeck } from '../../data/myDecks.js';
import { sendDeck, shareTargets } from '../deckShare.js';
import { h, setText } from '../dom.js';
import { dialog } from './dialogs.js';
import { plural, type EditorCtx } from './kit.js';
import './sendDialog.css';

/** Between two messages, so that a long list stays under the server's limit of 30 a second. */
const GAP_MS = 50;

export async function sendDialog(ctx: Pick<EditorCtx, 'layer' | 'toast'>, open: StoredDeck, decks: MyDecks = createMyDecks(defaultStore())): Promise<void> {
  const players = shareTargets();
  if (players.length === 0) return ctx.toast('Nobody to send it to: join a room with another player first.');
  // The open deck first, as it is now, saved or not; then the rest of My decks.
  const saved = (await decks.list()).filter((d) => d.id !== open.id);
  const choices = [...(open.entries.length > 0 ? [infoOf(open)] : []), ...saved];
  if (choices.length === 0) return ctx.toast('You have no deck to send yet.');

  const tick = (label: string, checked: boolean): { box: HTMLInputElement; row: HTMLElement } => {
    const box = h('input', { type: 'checkbox', checked });
    box.addEventListener('change', () => update());
    return { box, row: h('label.de-send-row', null, box, h('span', null, label)) };
  };
  const who = players.map((p) => ({ p, ...tick(p.name, players.length === 1) }));
  const what = choices.map((d) => ({ d, ...tick(`${d.name || 'Unnamed deck'}${d.id === open.id ? ' (open now)' : ''}`, d.id === open.id) }));
  const alls: HTMLButtonElement[] = [];
  const column = (title: string, rows: { box: HTMLInputElement; row: HTMLElement }[]): HTMLElement => {
    const all = h('button.btn.mini', { type: 'button' }, 'All');
    alls.push(all);
    all.addEventListener('click', () => {
      const on = rows.some((r) => !r.box.checked);
      for (const r of rows) r.box.checked = on;
      update();
    });
    return h('section.de-send-column', null, h('header', null, h('h3', null, title), all), h('div.de-send-list', null, ...rows.map((r) => r.row)));
  };

  const go = h('button.btn.primary', { type: 'button' }, 'Send');
  const cancel = h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel');
  let sending = false;
  let cancelled = false;
  const update = (): void => {
    if (sending) return;
    const [people, count] = [who.filter((w) => w.box.checked).length, what.filter((w) => w.box.checked).length];
    go.disabled = people === 0 || count === 0;
    setText(go, go.disabled ? 'Send' : `Send ${plural(count, 'deck')} to ${plural(people, 'player')}`);
  };
  go.addEventListener('click', () => {
    sending = true;
    go.disabled = true;
    for (const el of [...alls, ...[...who, ...what].map((r) => r.box)]) el.disabled = true;
    const to = who.filter((w) => w.box.checked).map((w) => w.p);
    const chosen = what.filter((w) => w.box.checked).map((w) => w.d);
    void (async () => {
      let sent = 0;
      for (const info of chosen) {
        // Closing the box stops what has not gone yet.
        if (cancelled) return;
        // A deck that cannot be read counts as not sent.
        const deck = info.id === open.id ? open : await decks.load(info.id).catch(() => undefined);
        for (const player of to) {
          if (cancelled) return;
          // Still the same person in that seat.
          if (!deck || !shareTargets().some((p) => p.seat === player.seat && p.name === player.name) || !sendDeck(player.seat, deck, player.name)) continue;
          sent += 1;
          await new Promise((done) => setTimeout(done, GAP_MS));
        }
      }
      d.close();
      const wanted = chosen.length * to.length;
      ctx.toast(sent === wanted ? `Sent ${plural(chosen.length, 'deck')} to ${to.map((p) => p.name).join(', ')}.` : `Only ${sent} of ${wanted} could be sent: check the connection and who is still here.`);
    })();
  });

  const d = dialog(ctx, 'Send decks', h('div.de-dialog-body', null, h('div.de-send', null, column('To', who), column('Decks', what)), h('div.de-dialog-actions', null, cancel, go)), { wide: true, onClose: () => void (cancelled = true) });
  update();
}
