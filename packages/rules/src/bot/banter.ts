// What the computer player says at the table: dry, polite, brief, and rare. Its lines are made from
// what everyone at the table can see (never from its own hand) and from the names on the seats. It
// has no other source, so there is nothing else it could let slip.
import type { SeatView } from '../contracts.js';
import type { Seat } from '../state.js';
import { boardWorth, is, name, tableOf, worthOf } from './table.js';

export interface TalkMemory {
  /** The turn it last said something optional. */
  spoke: number;
  /** Things said once a game: a player reaching low life, a card done without, the greeting. */
  said: string[];
  /** Lines used, so that none is heard twice in a game while another is left. */
  used: string[];
}
export const newTalk = (): TalkMemory => ({ spoke: -10, said: [], used: [] });

/** {you}: whoever it is about. {card}: a card everyone can see. */
export const LINES = {
  hello: [
    'Welcome, {you}. I have shuffled. I trust you will not hold the results against me.',
    'At your service, {you}. Do your worst; it is what I am here for.',
    'Ready when you are, {you}. I promise to be a gracious opponent, whichever way this goes.',
    'A pleasure, {you}. Shall we find out what that deck of yours is made of?',
  ],
  helloAll: [
    'Welcome, everyone. I have shuffled. I trust nobody will hold the results against me.',
    'At your service, all of you. Kindly remember I am only here to test your decks.',
  ],
  myCommander: [
    '{card}, if you please.',
    'I believe this calls for {card}.',
    'Allow me to introduce {card}.',
  ],
  theirCommander: [
    'Ah, {card}. I had rather hoped you would forget.',
    '{card}. Noted, with some concern.',
    'And there is {card}. The table feels smaller already.',
  ],
  theirBig: [
    '{card}. How very measured of you, {you}.',
    'I see. {card}. I shall revise my plans accordingly.',
    'A subtle play, {you}. {card} is nothing if not subtle.',
  ],
  sweptMe: [
    'I was rather fond of those, {you}.',
    'Tidy. Alarmingly tidy.',
    'I shall add that to the list of things we do not discuss, {you}.',
  ],
  bigHitOnMe: [
    'I felt that, {you}. In a manner of speaking.',
    'Duly noted. All of it.',
    'Very good, {you}. I shall pretend that was part of the plan.',
  ],
  bigHitByMe: [
    'My apologies, {you}. It seemed the efficient thing to do.',
    'Nothing personal, {you}. The arithmetic was quite insistent.',
    'Do forgive the intrusion, {you}.',
  ],
  meLow: [
    'I should mention that I am running a little low. Purely as a point of interest.',
    'My prospects have looked better. Do carry on.',
  ],
  themLow: [
    'Might I suggest a blocker, {you}? I ask as a friend.',
    'You are looking a touch pale, {you}.',
  ],
  won: [
    'Well played, {you}. The deck has promise. Shall we go again?',
    'A close-run thing, {you}, and I shall say so to anyone who asks.',
    'Good game, {you}. I would look at the mana first, but then I always do.',
  ],
  lost: [
    'Splendidly done, {you}. I withdraw with what dignity remains.',
    'Beaten, and rather handsomely. Congratulations, {you}.',
    'Well played, {you}. I shall be reviewing that at some length.',
  ],
  draw: ['A draw. How diplomatic of us.'],
  notDone: ['I have not carried out this part of {card}: "{text}" I never type a fix. If it matters, one of you may do it for me.'],
} as const;
type Occasion = keyof typeof LINES;

/** Occasions that are always worth a line. The rest wait their turn. */
const ALWAYS: readonly Occasion[] = ['hello', 'helloAll', 'won', 'lost', 'draw'];
/** Turns of quiet after an optional line. */
const QUIET_TURNS = 3;

export interface TalkOptions {
  /** The names on the seats. */
  names: readonly string[];
  dice(): number;
}

function say(talk: TalkMemory, turn: number, what: Occasion, o: TalkOptions, words: { you?: Seat; card?: string } = {}): string | null {
  if (!ALWAYS.includes(what)) {
    if (turn - talk.spoke < QUIET_TURNS || o.dice() > 0.6) return null;
    talk.spoke = turn;
  }
  const all: readonly string[] = LINES[what];
  const fresh = all.filter((l) => !talk.used.includes(l));
  const from = fresh.length > 0 ? fresh : all;
  const line = from[Math.min(from.length - 1, Math.floor(o.dice() * from.length))]!;
  talk.used.push(line);
  // As functions, so that a "$&" in a name is only a name.
  return line.replaceAll('{you}', () => (words.you === undefined ? 'my friend' : (o.names[words.you] ?? 'my friend'))).replaceAll('{card}', () => words.card ?? 'that');
}

/** A line for once a game. */
function once(talk: TalkMemory, id: string, line: () => string | null): string | null {
  if (talk.said.includes(id)) return null;
  const out = line();
  if (out !== null) talk.said.push(id);
  return out;
}

/** What to say about the table having gone from `before` to `now`; null: nothing. `talk` is kept by the caller. */
export function remark(before: SeatView | null, now: SeatView, talk: TalkMemory, o: TalkOptions): string | null {
  const me = now.viewer;
  if (me === null) return null;
  const turn = now.turn.number;
  const others = now.players.filter((p) => p.seat !== me);
  if (now.result) {
    const { winners, draw } = now.result;
    if (draw || winners.length === 0) return once(talk, 'end', () => say(talk, turn, 'draw', o));
    if (winners.includes(me)) return once(talk, 'end', () => say(talk, turn, 'won', o, others.length === 1 ? { you: others[0]!.seat } : {}));
    return once(talk, 'end', () => say(talk, turn, 'lost', o, { you: winners[0]! }));
  }
  if (!talk.said.includes('hello')) {
    return once(talk, 'hello', () => (others.length === 1 ? say(talk, turn, 'hello', o, { you: others[0]!.seat }) : say(talk, turn, 'helloAll', o)));
  }
  if (!before || before.stage !== 'playing' || now.stage !== 'playing') return null;
  const t = tableOf(now, me, () => undefined);

  const swept = boardWorth(tableOf(before, me, () => undefined), me) - boardWorth(t, me);
  if (swept >= 12 && now.turn.active !== me) return say(talk, turn, 'sweptMe', o, { you: now.turn.active });

  for (const p of now.players) {
    const was = before.players.find((x) => x.seat === p.seat);
    if (!was || p.status !== 'playing') continue;
    const lost = was.life - p.life;
    if (p.seat === me) {
      if (p.life <= 8 && was.life > 8) return once(talk, 'low', () => say(talk, turn, 'meLow', o));
      if (lost >= 9 && now.turn.active !== me) return say(talk, turn, 'bigHitOnMe', o, { you: now.turn.active });
    } else if (now.turn.active === me) {
      if (p.life <= 8 && was.life > 8) return once(talk, 'low' + p.seat, () => say(talk, turn, 'themLow', o, { you: p.seat }));
      if (lost >= 9) return say(talk, turn, 'bigHitByMe', o, { you: p.seat });
    }
  }

  const old = new Set(before.battlefield.map((x) => x.id));
  for (const x of now.battlefield) {
    if (old.has(x.id) || !x.def || is(x, 'land')) continue;
    const words = { you: x.controller, card: name(x) };
    if (x.rules?.commander) {
      const line = once(talk, 'commander ' + words.card + x.owner, () => say(talk, turn, x.controller === me ? 'myCommander' : 'theirCommander', o, words));
      if (line) return line;
    } else if (x.controller !== me && worthOf(x) >= 11) return say(talk, turn, 'theirBig', o, words);
  }
  return null;
}

/** The most of a card's words a line quotes, and the most a chat message holds: the whole line must fit one. */
const MAX_QUOTED = 300;
const MAX_LINE = 500;
const cut = (s: string, most: number): string => (s.length > most ? s.slice(0, Math.max(0, most - 1)) + '\u2026' : s);

/**
 * It was asked to carry something out by hand and answered "done" without doing it (it never types
 * a fix). Said every time, with the card's name and the words that were not carried out, so that
 * nothing is passed over in silence and the people at the table can do it with a fix. card: the
 * name of the spell or of the ability's source, null when it has none to give.
 */
export function notDoneRemark(card: string | null, text: string): string {
  const words = text.replace(/\s+/g, ' ').trim();
  const line = LINES.notDone[0];
  const around = line.replaceAll('{card}', '').replaceAll('{text}', '').length;
  // The name in full where it can be (a very long one leaves room for some of the words), the words in what is left.
  const name = cut(card ?? 'an effect', MAX_LINE - around - 40);
  const quoted = cut(words, Math.min(MAX_QUOTED, MAX_LINE - around - name.length));
  // As functions, so that a "$&" in a name or a text is only that.
  // In one pass, so that a name which is itself "{text}" stays a name.
  return line.replace(/\{card\}|\{text\}/g, (slot) => (slot === '{card}' ? name : quoted));
}
