// "Host a game": runs the game server that ships inside the desktop app on this computer, and asks
// Tailscale to give it a public address (Tailscale Funnel), so friends can reach it without anyone
// opening a port. Each host uses their own free Tailscale account; players need no Tailscale.
// Both programs are children of the app and stop when it closes.
import { socketUrl } from '../net/serverAddress.js';

export const HOST_PORT = 8787;

export type HostingState =
  | { step: 'off' }
  | { step: 'starting'; note: string }
  /** Tailscale is not installed, or nobody is signed in to it. */
  | { step: 'needs-tailscale'; why: 'missing' | 'signed out' }
  /** Tailscale wants Funnel turned on for this account, on the page at `url`. */
  | { step: 'approve'; url: string; address: string }
  /** Friends can reach the server at `address`. `listed`: it is in the group's list of hosts. */
  | { step: 'on'; address: string; listed: boolean }
  | { step: 'failed'; why: string };

export interface Child {
  kill(): Promise<void>;
}

/** What hosting asks of the shell. */
export interface HostShell {
  /** The output of `tailscale status --json`; rejects when Tailscale is not installed. */
  tailscaleStatus(): Promise<string>;
  startServer(env: Record<string, string>, onExit: (code: number | null) => void): Promise<Child>;
  /** `tailscale funnel <port>`, which runs for as long as the address should work. */
  startFunnel(port: number, onLine: (line: string) => void, onExit: (code: number | null) => void): Promise<Child>;
}

export interface HostingDeps {
  shell: HostShell;
  /** True when a game server answers at a websocket address (net/findHost.ts). */
  probe: (url: string) => Promise<boolean>;
  /** The group's hosts, as listed. */
  hosts: () => readonly string[];
  /** The version of a newer release, when there is one; null when this is the newest or it cannot be told. */
  newerVersion?: () => Promise<string | null>;
  sleep?: (ms: number) => Promise<void>;
  port?: number;
}

export interface Hosting {
  readonly state: HostingState;
  onChange(cb: () => void): () => void;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** This computer's Tailscale name and whether it is connected, from `tailscale status --json`. */
export function readTailscaleStatus(json: string): { running: boolean; name: string } {
  try {
    const status = JSON.parse(json) as { BackendState?: unknown; Self?: { DNSName?: unknown } };
    const name = typeof status.Self?.DNSName === 'string' ? status.Self.DNSName.replace(/\.$/, '') : '';
    return { running: status.BackendState === 'Running', name };
  } catch {
    return { running: false, name: '' };
  }
}

export function createHosting(deps: HostingDeps): Hosting {
  const { shell, probe } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const port = deps.port ?? HOST_PORT;
  const local = `ws://127.0.0.1:${port}/ws`;
  const listeners = new Set<() => void>();
  let state: HostingState = { step: 'off' };
  let server: Child | null = null;
  let funnel: Child | null = null;
  /** Each start has a number; a stop or a newer start makes the older one give up quietly. */
  let run = 0;

  const set = (next: HostingState): void => {
    state = next;
    for (const cb of [...listeners]) cb();
  };
  /** The program being started just now; it settles once that is kept, or killed because its run is over. */
  let launching: Promise<unknown> = Promise.resolve();
  /** Starts a program for a run; one that comes up after its run was stopped is killed at once. */
  const launch = (mine: number, begin: () => Promise<Child>, keep: (child: Child) => void): Promise<void> => {
    const launched = begin().then(async (child) => {
      if (mine === run) keep(child);
      else await child.kill().catch(() => undefined);
    });
    launching = launched.catch(() => undefined);
    return launched;
  };
  /** Ends both programs, also one that is still starting. Call after `run` has moved on. */
  const killAll = async (): Promise<void> => {
    const children = [funnel, server];
    funnel = server = null;
    for (const child of children) await child?.kill().catch(() => undefined);
    await launching;
  };
  const waitFor = async (mine: number, url: string, tries: number, everyMs: number): Promise<boolean> => {
    for (let i = 0; i < tries && mine === run; i++) {
      if (await probe(url)) return true;
      await sleep(everyMs);
    }
    return false;
  };

  async function start(): Promise<void> {
    const mine = ++run;
    const fail = async (why: string): Promise<void> => {
      if (mine !== run) return;
      const ended = ++run;
      await killAll();
      if (ended === run) set({ step: 'failed', why });
    };
    await killAll();
    if (mine !== run) return;
    set({ step: 'starting', note: 'Checking for an update…' });
    // A host on an old version would turn away nobody and confuse everybody: update first.
    const newer = await (deps.newerVersion?.() ?? Promise.resolve(null)).catch(() => null);
    if (mine !== run) return;
    if (newer !== null) return fail(`Proxy Table ${newer} is out. Close the app and open it again to update, then host: everyone should be on the same version.`);
    set({ step: 'starting', note: 'Checking Tailscale…' });
    let status: { running: boolean; name: string };
    try {
      status = readTailscaleStatus(await shell.tailscaleStatus());
    } catch {
      if (mine === run) set({ step: 'needs-tailscale', why: 'missing' });
      return;
    }
    if (mine !== run) return;
    if (!status.running || status.name === '') return set({ step: 'needs-tailscale', why: 'signed out' });
    const address = status.name;

    set({ step: 'starting', note: 'Starting the game server…' });
    // A server already answering here (left from before) is used as it is.
    const answering = await probe(local);
    if (mine !== run) return;
    if (!answering) {
      try {
        // Friends arrive through Tailscale, so to the server they all come from this computer:
        // the per-address limits are raised to cover the whole group.
        await launch(mine, () => shell.startServer({ PORT: String(port), HOST: '127.0.0.1', MAX_SOCKETS_PER_ADDRESS: '200', MAX_ROOM_CREATES_PER_MINUTE: '60' }, () => {
          if (server !== null) void fail(`The game server stopped. Is another program using port ${port}?`);
        }), (child) => (server = child));
      } catch (error) {
        return fail(`The game server could not be started: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (mine !== run) return;
      if (!(await waitFor(mine, local, 40, 500))) return fail(`The game server did not start. Is another program using port ${port}?`);
    }
    if (mine !== run) return;

    set({ step: 'starting', note: 'Asking Tailscale for a public address…' });
    const said: string[] = [];
    try {
      await launch(mine, () => shell.startFunnel(
        port,
        (line) => {
          said.push(line.trim());
          const page = /https:\/\/login\.tailscale\.com\/\S+/.exec(line);
          if (page && mine === run && state.step !== 'on') set({ step: 'approve', url: page[0], address });
        },
        () => {
          if (funnel !== null) void fail(`Tailscale stopped sharing the address. ${said.filter(Boolean).slice(-3).join(' ')}`.trim());
        },
      ), (child) => (funnel = child));
    } catch (error) {
      return fail(`Tailscale could not be asked: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (mine !== run) return;
    // Up to ten minutes: the first time, the player has a page to approve and the new name takes a while to be known.
    if (!(await waitFor(mine, `wss://${address}/ws`, 200, 3000))) return fail('The public address never started working. Check that Funnel is turned on for your Tailscale account, then try again.');
    if (mine !== run) return;
    const mineUrl = socketUrl(address);
    set({ step: 'on', address, listed: deps.hosts().some((host) => socketUrl(host) === mineUrl) });
  }

  return {
    get state() {
      return state;
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    start,
    async stop() {
      const mine = ++run;
      await killAll();
      // Started again meanwhile: the card shows that run now.
      if (mine === run) set({ step: 'off' });
    },
  };
}

/** The real shell: the server packed into the app, and the Tailscale program on this computer. */
export function appHostShell(): HostShell {
  const lines = (onLine: (line: string) => void) => (chunk: string) => chunk.split(/\r?\n/).forEach((line) => line.trim() !== '' && onLine(line));
  return {
    async tailscaleStatus() {
      const { Command } = await import('@tauri-apps/plugin-shell');
      const result = await Command.create('tailscale-status', ['status', '--json']).execute();
      // "Tailscale is stopped" also exits with an error, but still prints its state.
      if (result.stdout.trim() === '') throw new Error(result.stderr || 'no answer from Tailscale');
      return result.stdout;
    },
    async startServer(env, onExit) {
      const { Command } = await import('@tauri-apps/plugin-shell');
      const command = Command.sidecar('binaries/proxy-table-server', [], { env });
      command.on('close', (event) => onExit(event.code));
      command.on('error', () => onExit(null));
      return command.spawn();
    },
    async startFunnel(port, onLine, onExit) {
      const { Command } = await import('@tauri-apps/plugin-shell');
      const command = Command.create('tailscale-funnel', ['funnel', String(port)]);
      command.stdout.on('data', lines(onLine));
      command.stderr.on('data', lines(onLine));
      command.on('close', (event) => onExit(event.code));
      command.on('error', () => onExit(null));
      return command.spawn();
    },
  };
}
