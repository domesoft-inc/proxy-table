// More lines for the computer players from a text file of the group's own (bot-lines.txt), one a line:
//
//   rude hello | Oh look who showed up, {you}.
//   mean reply insult | ...
//
// Before the bar: a personality, and either a moment or "reply" and what was heard. Every line says
// this for itself, so that any piece of the file can be read without the rest. Lines starting with #
// are notes, and anything not known is left out. The game's own lines are in packages/rules/src/bot.
import { isPersona } from './progress/botKit.js';

export const BOT_MOMENTS = ['hello', 'helloAll', 'myCommander', 'theirCommander', 'theirBig', 'sweptMe', 'bigHitOnMe', 'bigHitByMe', 'meLow', 'themLow', 'won', 'lost', 'draw'] as const;
export const BOT_HEARD = ['greet', 'praise', 'insult', 'question', 'other'] as const;
/** The most one game is given, so that it fits in one message. */
export const BOT_LINES_PER_GAME = 20_000;
/** A longer line would be cut off in the chat. */
const LONGEST = 300;

/** By personality, then by moment ("hello") or reply ("reply insult"). */
export type ExtraLines = Record<string, Record<string, string[]>>;

export function parseBotLines(text: string): ExtraLines {
  const out: ExtraLines = {};
  for (const raw of text.split(/\r?\n/)) {
    const found = /^\s*(\w+)\s+(reply\s+)?(\w+)\s*\|(.*)$/.exec(raw);
    if (!found) continue;
    const [, who = '', reply, what = '', rest = ''] = found;
    const line = rest.trim();
    if (!line || line.length > LONGEST || !isPersona(who) || !((reply ? BOT_HEARD : BOT_MOMENTS) as readonly string[]).includes(what)) continue;
    ((out[who] ??= {})[reply ? `reply ${what}` : what] ??= []).push(line);
  }
  return out;
}

/** A random part of the lines, written as such a file again, no longer than `most` characters. */
export function sampleBotLines(all: ExtraLines, most: number, random: () => number): string {
  const left = Object.entries(all).flatMap(([who, by]) => Object.entries(by).flatMap(([what, lines]) => lines.map((line) => `${who} ${what} | ${line}`)));
  const taken: string[] = [];
  let size = 0;
  while (left.length > 0) {
    const [line] = left.splice(Math.floor(random() * left.length), 1);
    if (size + line!.length + 1 > most) continue;
    size += line!.length + 1;
    taken.push(line!);
  }
  return taken.join('\n');
}
