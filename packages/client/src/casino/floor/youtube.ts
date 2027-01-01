// Finding a YouTube video: a pasted link anywhere, and a search in the app. A page of another site may
// not read YouTube's search page, but the app's shell may, and that needs no key.
import { VIDEO_ID } from '@proxytable/shared';
import { isDesktopApp } from '../../net/serverAddress.js';

export interface Video {
  v: string;
  title: string;
  /** Who made it, and how long it is ('' for what is live). */
  by: string;
  long: string;
}

export const canSearch = isDesktopApp;
export const pictureOf = (v: string): string => `https://i.ytimg.com/vi/${v}/mqdefault.jpg`;

/** The video a link leads to, or a bare id; null for anything else. */
export function linked(text: string): string | null {
  const words = text.trim();
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(words) ? words : `https://${words}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const [, first = '', second = ''] = url.pathname.split('/');
  const v = host === 'youtu.be' ? first : host === 'youtube.com' || host === 'youtube-nocookie.com' ? (['shorts', 'embed', 'live'].includes(first) ? second : url.searchParams.get('v')) : null;
  return v && VIDEO_ID.test(v) ? v : null;
}

type Tree = Record<string, unknown>;
const words = (it: unknown): string => {
  const { simpleText, runs } = (it ?? {}) as { simpleText?: unknown; runs?: { text?: unknown }[] };
  return typeof simpleText === 'string' ? simpleText : Array.isArray(runs) ? runs.map((r) => String(r?.text ?? '')).join('') : '';
};

/** The videos on a search page, in its order. */
export function videosOn(page: string): Video[] {
  const data = /ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(page)?.[1];
  if (!data) return [];
  const found = new Map<string, Video>();
  const look = (it: unknown): void => {
    if (!it || typeof it !== 'object') return;
    const video = (it as Tree).videoRenderer as Tree | undefined;
    if (video && typeof video.videoId === 'string' && VIDEO_ID.test(video.videoId) && !found.has(video.videoId)) {
      found.set(video.videoId, { v: video.videoId, title: words(video.title), by: words(video.ownerText), long: words(video.lengthText) });
    }
    for (const child of Object.values(it)) look(child);
  };
  look(JSON.parse(data));
  return [...found.values()].filter((v) => v.title).slice(0, 20);
}

export async function search(text: string): Promise<Video[]> {
  const { fetch } = await import('@tauri-apps/plugin-http');
  const response = await fetch(`https://www.youtube.com/results?${new URLSearchParams({ search_query: text, hl: 'en' })}`, { headers: { 'Accept-Language': 'en' } });
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
  return videosOn(await response.text());
}
