// Which game server to talk to. In a browser it is whoever served the page. The desktop app is
// served by nobody, so the player types a host's address once and it is remembered.
import { serverUrl } from './connection.js';
import { firstAnswering } from './findHost.js';

const SERVER_KEY = 'proxytable:server';

/** True inside the desktop app's window (Tauri puts this object on the page before any script runs). */
export function isDesktopApp(page: object = globalThis): boolean {
  return '__TAURI_INTERNALS__' in page;
}

/**
 * The websocket address for what a player typed: "table.example.ts.net", "192.168.1.20:8787",
 * "https://table.example.ts.net/" or a full ws address. A bare name is taken as https unless it
 * looks like a machine on the local network (an IP address, localhost, a name with no dot, or a
 * port), where a home server speaks plain http. Null when it is not an address.
 */
export function socketUrl(typed: string): string | null {
  const text = typed.trim();
  if (text === '') return null;
  const m = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(text);
  const scheme = m ? m[1]!.toLowerCase() : null;
  if (scheme !== null && !['http', 'https', 'ws', 'wss'].includes(scheme)) return null;
  const rest = (m ? m[2]! : text).replace(/[/?#].*$/, '');
  if (!/^(\[[0-9a-f:]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)(:\d{1,5})?$/i.test(rest)) return null;
  const host = rest.replace(/:\d+$/, '');
  const local = /^(\[.*\]|\d+\.\d+\.\d+\.\d+|localhost)$/i.test(host) || !host.includes('.') || rest !== host;
  const secure = scheme === null ? !local : scheme === 'https' || scheme === 'wss';
  return `${secure ? 'wss' : 'ws'}://${rest}/ws`;
}

export interface ServerChoice {
  /** True when the player must say where the server is (the desktop app). */
  readonly asks: boolean;
  /** What the player typed last, '' when nothing. */
  readonly typed: string;
  /** The websocket address to use; null until there is a usable one. */
  readonly url: string | null;
  /** Remember what the player typed; '' forgets it. Returns false, and changes nothing, when it is not an address. */
  set(typed: string): boolean;
}

/** An address that could not be saved: still the one in use for this run. */
let unsaved: string | null = null;

export function serverChoice(
  location: { protocol: string; host: string },
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  desktop: boolean = isDesktopApp(),
): ServerChoice {
  if (!desktop) return { asks: false, typed: '', url: serverUrl(location), set: () => false };
  let typed = '';
  try {
    typed = storage?.getItem(SERVER_KEY) ?? '';
  } catch {
    // No storage: the address is asked for again next time.
  }
  return {
    asks: true,
    get typed() {
      return typed;
    },
    get url() {
      return socketUrl(typed);
    },
    set(next: string): boolean {
      if (next.trim() !== '' && socketUrl(next) === null) return false;
      typed = next.trim();
      try {
        storage?.setItem(SERVER_KEY, typed);
        unsaved = null;
      } catch {
        // Kept for this run only.
        unsaved = typed;
      }
      return true;
    },
  };
}

/** The group's hosts, as the home screen knows them: for what connects from elsewhere (billiards). */
let knownHosts: () => readonly string[] = () => [];
export const setKnownHosts = (hosts: () => readonly string[]): void => void (knownHosts = hosts);

/** The game server to connect to now: in the desktop app the first of the player's and the group's that answers. */
export async function findServer(): Promise<string | null> {
  const choice = serverChoice(location, localStorage);
  if (!choice.asks) return choice.url;
  const urls = [unsaved ?? choice.typed, ...knownHosts()].map(socketUrl).filter((u): u is string => u !== null);
  return firstAnswering(urls);
}
