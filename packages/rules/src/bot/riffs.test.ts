import { describe, expect, it } from 'vitest';
import { answer, dinged, LINES, newTalk } from './index.js';
import { hearing, VOICES } from './personas.js';
import { riff, RIFFS } from './riffs.js';

/** The same rolls over and over. */
const rolls = (...n: number[]) => { let i = 0; return () => n[i++ % n.length]!; };
const max = (all: Iterable<string>) => Math.max(...[...all].map((s) => s.length));

describe('the lines a computer player can put together', () => {
  it('are each short enough for the chat, with a long name and a long card in them', () => {
    for (const [who, r] of Object.entries(RIFFS)) {
      const voice = VOICES[who]!;
      const moments = Object.keys(LINES).filter((m) => m !== 'notDone') as (keyof typeof voice.lines)[];
      const bodies = [...moments.flatMap((m) => voice.lines[m] ?? LINES[m]), ...Object.values(voice.replies).flat(), ...Object.values(r.replies).flat()]
        .map((l) => l.replaceAll('{you}', 'N'.repeat(40)).replaceAll('{card}', 'C'.repeat(60)));
      expect(max(r.openers) + max(bodies) + max(r.closers) + 2, who).toBeLessThan(500);
    }
  });

  it('has at least ten replies of every kind', () => {
    for (const [who, r] of Object.entries(RIFFS)) for (const [heard, more] of Object.entries(r.replies)) expect(new Set([...VOICES[who]!.replies[heard as keyof typeof r.replies], ...more]).size, who + ' ' + heard).toBeGreaterThanOrEqual(10);
  });

  it('has something for every personality', () => {
    expect(Object.keys(RIFFS).sort()).toEqual(Object.keys(VOICES).sort());
  });
});

describe('what stands around a line', () => {
  it('is an opener and a sign-off, or nothing', () => {
    const [, opener] = RIFFS.coach!.openers;
    const [, closer] = RIFFS.coach!.closers;
    expect(riff('coach', 'Hm.', rolls(0)).line).toBe('Hm.');
    expect(riff('coach', 'Hm.', rolls(0.25)).line).toBe(opener + ' Hm. ' + closer);
    expect(riff('nobody', 'Hm.', rolls(0.25))).toStrictEqual({ line: 'Hm.', around: [] });
  });
  it('is not the same twice in a row, whatever the dice say; nothing may follow nothing', () => {
    for (const who of Object.keys(RIFFS)) {
      const talk = newTalk();
      let before: string[] = [];
      for (let i = 0; i < 12; i++) {
        answer('hm', 'Ann', talk, { names: [], persona: who, dice: rolls(0.5) });
        for (const s of talk.around!) expect(s !== '' && before.includes(s), who + ': ' + s).toBe(false);
        before = talk.around!;
      }
      expect(riff(who, 'Hm.', rolls(0), ['', '']).around).toStrictEqual(['', '']);
    }
  });
});

describe('an answer in the chat', () => {
  it.each([
    ['hello there', 'greet'], ['good luck!', 'greet'], ['nice one', 'praise'], ['thanks', 'praise'], ['you idiot', 'insult'], ['who are you?', 'question'], ['my turn', 'other'],
  ])('"%s" is heard as %s', (text, heard) => { expect(hearing(text)).toBe(heard); });

  it('leaves no slot open, with a card to speak of or without, and never speaks of one that is not there', () => {
    for (const persona of Object.keys(VOICES)) for (const text of ['hello', 'nice', 'you idiot', 'why?', 'hm']) for (const card of [undefined, 'Oak Bear']) {
      const talk = newTalk();
      for (let i = 0; i < 30; i++) {
        const line = answer(text, 'Ann', talk, { names: [], persona, dice: rolls(i / 30, 0.3, 0.7) }, card);
        expect(line).not.toMatch(/[{}]/);
        if (card === undefined) expect(talk.used.at(-1)).not.toContain('{card}');
      }
    }
  });
  it('to the bell names who rang it', () => {
    for (const persona of Object.keys(VOICES)) expect(dinged('Ann', newTalk(), { names: [], persona, dice: rolls(0) })).not.toMatch(/[{}]/);
    expect(dinged('Ann', newTalk(), { names: [], dice: rolls(0) })).toBe('You rang, Ann?');
  });
});
