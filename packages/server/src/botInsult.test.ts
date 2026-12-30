// The computer player's bells for an insult: only when it was said to him by name. Time is a ManualClock.
import { describe, expect, it } from 'vitest';
import type { AnyServerMsg } from '@proxytable/shared';
import { BotSeat, BOT_NAME } from './bot.js';
import { ManualClock } from './clock.js';

/** A pestering computer player in seat 1 who hears these chat lines from Ann; the bells he rings, as seats. */
function bellsAfter(...lines: string[]): number[] {
  const clock = new ManualClock();
  const rung: number[] = [];
  const bot = new BotSeat({ level: 'steady', timers: clock, rng: () => 0, chatter: () => 0, act: () => undefined, giveUp: () => undefined, company: () => true, ring: (seat, why) => { if (why === 'insult') rung.push(seat); } });
  bot.persona = 'rude';
  const state = (log: string[]): AnyServerMsg => ({ t: 'state', view: { seat: 1, players: [{ name: 'Ann' }, { name: BOT_NAME }], log } } as unknown as AnyServerMsg);
  bot.send(state([]));
  bot.send(state(lines.map((l) => 'Ann: ' + l)));
  clock.advance(60_000);
  return rung;
}

describe('an insult in the chat', () => {
  it('said to him by name gets a run of bells', () => {
    expect(bellsAfter('you suck, ' + BOT_NAME).length).toBeGreaterThanOrEqual(3);
  });
  it('said of him by name gets one too', () => {
    expect(bellsAfter(BOT_NAME + ' sucks').length).toBeGreaterThanOrEqual(3);
    expect(bellsAfter('you fucking suck, ' + BOT_NAME).length).toBeGreaterThanOrEqual(3);
    expect(bellsAfter(BOT_NAME + "'s luck is terrible")).toStrictEqual([]);
  });
  it('said to nobody in particular gets none', () => {
    expect(bellsAfter('you suck')).toStrictEqual([]);
  });
  it('friendly table talk with his name in it gets none', () => {
    expect(bellsAfter('not bad, ' + BOT_NAME, 'my bad ' + BOT_NAME, 'bad luck ' + BOT_NAME)).toStrictEqual([]);
  });
});
