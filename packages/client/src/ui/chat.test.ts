// The chat box: a message stays in the box unless it was really sent.
import type { ClientMsg } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { emitServerMessage, noteSend } from '../net/serverBus.js';
import { asFake } from '../testing/fakeDom.js';
import { byClass, useFakeDom } from '../testing/tableKit.js';
import { ChatPanel, groupLog, logText } from './chat.js';
import { ChatTab } from './chatTab.js';
import type { Ui } from './uiTypes.js';
import { followWhispers } from './whispers.js';

useFakeDom();

/** `went` is what the connection reports for the send; 'not reported' is the demo, which reports nothing. */
function send(text: string, went: boolean | 'not reported') {
  const sent: ClientMsg[] = [];
  const ui = {
    view: { log: [], players: [] },
    send: (m: ClientMsg) => {
      sent.push(m);
      if (went !== 'not reported') noteSend(went);
    },
  } as unknown as Ui;
  const element = asFake(new ChatTab((t) => ui.send({ t: 'chat', text: t })).element);
  const input = byClass(element, 'chat-input');
  input.value = text;
  element.find('chat form', (el) => el.tagName === 'form').dispatch('submit');
  return { sent, box: input.value };
}

describe('sending chat', () => {
  it('clears the box once the message went, trimmed', () => {
    expect(send(' hello ', true)).toEqual({ sent: [{ t: 'chat', text: 'hello' }], box: '' });
  });

  it('keeps what was typed when there was no connection to send it on', () => {
    expect(send('hello', false)).toMatchObject({ box: 'hello' });
  });

  it('clears the box where nothing reports the outcome (the demo)', () => {
    noteSend(false); // left over from an earlier failure
    expect(send('hello', 'not reported').box).toBe('');
  });

  it('sends nothing for an empty box', () => {
    expect(send('   ', true).sent).toEqual([]);
  });
});

describe('the Chat tab\'s count of what has been said', () => {
  const names = ['Ann', 'Bob'];
  const whisper = (text: string, mine = false) => emitServerMessage({ t: 'whisper', from: mine ? 'Ann' : 'Bob', to: mine ? 'Bob' : 'Ann', text, ...(mine ? { mine: true } : {}) }, () => true);

  it('starts at nothing: what was said before the tab was made is not news', () => {
    emitServerMessage({ t: 'room', id: 'ZZZA', name: 'A room', mode: 'manual', spectators: 0 }, () => true);
    whisper('zz earlier');
    const tab = new ChatTab(() => {});
    tab.update(['Ann: hi', 'Bob: yo', 'Ann draws a card.'], names, 'Ann');
    expect(tab.said).toBe(0);
    tab.update(['Ann: hi', 'Bob: yo', 'Ann draws a card.', 'Bob: again'], names, 'Ann');
    expect(tab.said).toBe(1);
    whisper('zz now');
    expect(tab.said).toBe(2);
    tab.destroy();
  });

  it('hands a new tab the last 200 whispers, and none of another room', () => {
    emitServerMessage({ t: 'room', id: 'ZZZB', name: 'A room', mode: 'manual', spectators: 0 }, () => true);
    for (let i = 0; i < 205; i++) whisper(`zz ${i}`);
    const got: string[] = [];
    const stop = followWhispers((w) => got.push(w.text));
    expect([got.length, got[0], got.at(-1)]).toEqual([200, 'zz 5', 'zz 204']);
    // One already listening is still told of each.
    whisper('zz last');
    expect(got.at(-1)).toBe('zz last');
    stop();
    const tab = new ChatTab(() => {});
    tab.update(['Ann: hi', 'Bob: yo'], names, 'Ann');
    const shown = byClass(asFake(tab.element), 'ct-lines').childNodes.map((n) => (n as ReturnType<typeof asFake>).textContent);
    expect([shown.length, shown.at(-1)]).toEqual([200, 'Bobyo']);
    tab.destroy();
  });

  it('leaves out what the player said themselves', () => {
    const tab = new ChatTab(() => {});
    tab.update([], names, 'Ann');
    tab.update(['Ann: mine', 'Bob: theirs'], names, 'Ann');
    whisper('zz to Bob', true);
    expect(tab.said).toBe(1);
    tab.destroy();
  });
});

describe('a name that starts with another player\'s name', () => {
  it('is not taken for the player themselves: what they say is news', () => {
    const names = ['Ann', 'Ann: Bob'];
    const tab = new ChatTab(() => {});
    tab.update([], names, 'Ann');
    tab.update(['Ann: Bob: hello'], names, 'Ann');
    expect(tab.said).toBe(1);
    tab.update(['Ann: Bob: hello', 'Ann: hi'], names, 'Ann');
    expect(tab.said).toBe(1);
    tab.destroy();
  });
});

describe('the manual table\'s log', () => {
  it('shows a line repeated in a row once, with how many times', () => {
    const entries = groupLog(['Dan taps Island', 'Dan taps Island', 'Dan taps Island', 'Dan taps Plains', 'Dan taps Island']);
    expect(entries.map(logText)).toEqual(['Dan taps Island ×3', 'Dan taps Plains', 'Dan taps Island']);
  });

  it('puts a divider at the start and at each new turn, naming whose it is', () => {
    const entries = groupLog([
      'The game starts. Ann goes first.',
      'Ann draws a card',
      'Ann passes the turn. Turn 2: Bob',
      'Bob draws a card',
      'Cat passes the turn for Bob, who is disconnected. Turn 3: Cat',
    ]);
    expect(entries.filter((e) => e.kind === 'turn').map((e) => e.text)).toEqual(['Turn 1 · Ann', 'Turn 2 · Bob', 'Turn 3 · Cat']);
    // The line that passed the turn stays, with the divider after it.
    expect(entries.map(logText)).toEqual([
      'The game starts. Ann goes first.',
      'Turn 1 · Ann',
      'Ann draws a card',
      'Ann passes the turn. Turn 2: Bob',
      'Turn 2 · Bob',
      'Bob draws a card',
      'Cat passes the turn for Bob, who is disconnected. Turn 3: Cat',
      'Turn 3 · Cat',
    ]);
  });

  it('draws the grouped lines and the dividers in the panel, without what was said', () => {
    const ui = { view: { log: ['The game starts. Ann goes first.', 'Ann taps Forest', 'Ann taps Forest', 'Ann: gg'], players: [{ name: 'Ann' }], settings: { mode: 'manual' } } } as unknown as Ui;
    const panel = new ChatPanel(() => ui);
    panel.render();
    const list = byClass(asFake(panel.element), 'log manual');
    const lines = list.childNodes.map((n) => [(n as ReturnType<typeof asFake>).className, (n as ReturnType<typeof asFake>).textContent]);
    expect(lines).toEqual([
      ['log-line', 'The game starts. Ann goes first.'],
      ['log-line log-turn', 'Turn 1 · Ann'],
      ['log-line', 'Ann taps Forest ×2'],
    ]);
  });
});

describe('an error shown under the log or the chat', () => {
  // The notice takes its height from the list above it, as the page lays them out.
  function squeezed(panel: { element: HTMLElement; notice(text: string): void }, list: string, scrollTop: number) {
    const element = asFake(panel.element);
    const box = byClass(element, list);
    const notices = byClass(element, 'notices');
    Object.defineProperties(box, {
      scrollHeight: { get: () => 500 },
      clientHeight: { get: () => 200 - notices.childNodes.length * 40 },
    });
    box.scrollTop = scrollTop;
    panel.notice('No.');
    return box.scrollTop;
  }

  it('leaves a list that was at the bottom still following', () => {
    expect(squeezed(new ChatPanel(() => ({}) as Ui), 'log', 300)).toBe(500);
    expect(squeezed(new ChatTab(() => {}), 'ct-lines', 300)).toBe(500);
  });

  it('does not move a list that was scrolled up to read', () => {
    expect(squeezed(new ChatPanel(() => ({}) as Ui), 'log', 40)).toBe(40);
    expect(squeezed(new ChatTab(() => {}), 'ct-lines', 40)).toBe(40);
  });
});
