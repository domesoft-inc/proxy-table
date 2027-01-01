import { describe, expect, it } from 'vitest';
import { linked, videosOn } from './youtube.js';

describe('finding a video', () => {
  it('knows a video by any of its links', () => {
    for (const link of ['https://www.youtube.com/watch?v=abc-DEF_123&t=4s', 'youtu.be/abc-DEF_123?si=x', 'https://m.youtube.com/shorts/abc-DEF_123', 'https://youtube.com/live/abc-DEF_123']) {
      expect(linked(link), link).toBe('abc-DEF_123');
    }
    for (const other of ['cats', 'https://example.com/watch?v=abc-DEF_123', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/@someone', '']) expect(linked(other), other).toBeNull();
  });

  it('reads the videos off a search page, each once', () => {
    const video = (videoId: string, title: string) => ({ videoRenderer: { videoId, title: { runs: [{ text: title }] }, ownerText: { runs: [{ text: 'Someone' }] }, lengthText: { simpleText: '3:21' } } });
    const data = { contents: [{ list: [video('aaaaaaaaaaa', 'One; and </b> more'), { adSlot: {} }, video('bbbbbbbbbbb', 'Two')] }, video('aaaaaaaaaaa', 'Again'), video('bad', 'Bad')] };
    const page = `<html><script>var ytInitialData = ${JSON.stringify(data)};</script><script>var x = {};</script></html>`;
    expect(videosOn(page)).toEqual([
      { v: 'aaaaaaaaaaa', title: 'One; and </b> more', by: 'Someone', long: '3:21' },
      { v: 'bbbbbbbbbbb', title: 'Two', by: 'Someone', long: '3:21' },
    ]);
    expect(videosOn('<html>Try again later</html>')).toEqual([]);
  });
});
