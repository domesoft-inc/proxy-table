// The group's own lines for the computer players: bot-lines.txt in the shared folder, when the
// desktop app can reach it. The file may be of any size. It is never downloaded whole: each game
// reads a few small pieces from random places. With no internet the built-in lines are all there is.
import { BOT_LINES_PER_GAME, parseBotLines, sampleBotLines } from '@proxytable/shared';

export interface BotLinesSource {
  size: number;
  /** The bytes from `from` to `to`, both included. */
  read(from: number, to: number): Promise<Uint8Array>;
}

export const PIECE = 4096;
export const PIECES = 16;

let source: BotLinesSource | null = null;

export function setBotLinesSource(next: BotLinesSource | null): void {
  source = next;
}

export const hasBotLines = (): boolean => source !== null && source.size > 0;

/** One piece's whole lines: those the cut went through are dropped. */
async function piece(from: BotLinesSource, start: number, end: number): Promise<string> {
  const lines = new TextDecoder().decode(await from.read(start, end - 1)).split('\n');
  if (end < from.size) lines.pop();
  if (start > 0) lines.shift();
  return lines.join('\n');
}

/** A different selection each time; '' when there is none to be had. */
export async function botLinesForGame(random: () => number = Math.random): Promise<string> {
  const from = source;
  if (!from || from.size <= 0) return '';
  const small = from.size <= PIECE * PIECES;
  const starts = small ? [0] : Array.from({ length: PIECES }, () => Math.floor(random() * (from.size - PIECE)));
  const read = await Promise.allSettled(starts.map((start) => piece(from, start, small ? from.size : start + PIECE)));
  const text = read.map((r) => (r.status === 'fulfilled' ? r.value : '')).join('\n');
  return sampleBotLines(parseBotLines(text), BOT_LINES_PER_GAME, random);
}
