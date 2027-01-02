import { describe, expect, it } from 'vitest';
import { createHosting, readTailscaleStatus, type Child, type HostShell } from './hosting.js';

const STATUS = JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'den.fox-hare.ts.net.' } });

function world(options: { status?: string | null; hosts?: string[]; approveFirst?: boolean; says?: string; portTaken?: boolean } = {}) {
  const up = new Set<string>();
  const log: string[] = [];
  const envs: Record<string, string>[] = [];
  let funnelSays: (line: string) => void = () => {};
  const exits: { server?: (code: number | null) => void; funnel?: (code: number | null) => void } = {};
  const child = (name: string, onKill: () => void): Child => ({
    async kill() {
      log.push(`kill ${name}`);
      onKill();
    },
  });
  const shell: HostShell = {
    async tailscaleStatus() {
      if (options.status === null) throw new Error('program not found');
      return options.status ?? STATUS;
    },
    async startServer(env, onExit) {
      log.push(`server ${env.HOST}:${env.PORT}`);
      envs.push(env);
      exits.server = onExit;
      if (!options.portTaken) up.add('ws://127.0.0.1:8787/ws');
      return child('server', () => up.delete('ws://127.0.0.1:8787/ws'));
    },
    async startFunnel(port, onLine, onExit) {
      log.push(`funnel ${port}`);
      exits.funnel = onExit;
      funnelSays = onLine;
      if (!options.approveFirst) up.add('wss://den.fox-hare.ts.net/ws');
      if (options.says) queueMicrotask(() => onLine(options.says!));
      return child('funnel', () => up.delete('wss://den.fox-hare.ts.net/ws'));
    },
  };
  const hosting = createHosting({ shell, probe: async (url) => up.has(url), hosts: () => options.hosts ?? [], sleep: async () => {} });
  const steps: string[] = [];
  hosting.onChange(() => steps.push(hosting.state.step));
  return { hosting, log, envs, up, steps, exits, funnelSays: (line: string) => funnelSays(line) };
}

describe('hosting a game', () => {
  it('starts the server on this computer only, then the funnel, and gives the address to pass on', async () => {
    const w = world();
    await w.hosting.start();
    expect(w.log).toEqual(['server 127.0.0.1:8787', 'funnel 8787']);
    expect(w.hosting.state).toEqual({ step: 'on', address: 'den.fox-hare.ts.net', listed: false });
  });

  it('raises the limits for one address, since through the funnel everyone comes from the same one', async () => {
    const w = world();
    await w.hosting.start();
    expect(w.envs).toEqual([expect.objectContaining({ MAX_SOCKETS_PER_ADDRESS: '200', MAX_ROOM_CREATES_PER_MINUTE: '60' })]);
  });

  it('knows when the address is already in the group\'s list, however it is written there', async () => {
    const w = world({ hosts: ['other.example.ts.net', 'https://den.fox-hare.ts.net/'] });
    await w.hosting.start();
    expect(w.hosting.state).toMatchObject({ step: 'on', listed: true });
  });

  it('says what is missing when Tailscale is not installed or not signed in, and starts nothing', async () => {
    const missing = world({ status: null });
    await missing.hosting.start();
    expect(missing.hosting.state).toEqual({ step: 'needs-tailscale', why: 'missing' });
    const out = world({ status: JSON.stringify({ BackendState: 'NeedsLogin', Self: { DNSName: '' } }) });
    await out.hosting.start();
    expect(out.hosting.state).toEqual({ step: 'needs-tailscale', why: 'signed out' });
    expect([...missing.log, ...out.log]).toEqual([]);
  });

  it('shows the page Tailscale asks the host to approve, and carries on once the address works', async () => {
    const w = world({ approveFirst: true, says: 'Funnel is not enabled on your tailnet. To enable, visit: https://login.tailscale.com/f/funnel?node=abc123' });
    let seen: unknown;
    w.hosting.onChange(() => {
      if (w.hosting.state.step !== 'approve') return;
      seen = w.hosting.state;
      w.up.add('wss://den.fox-hare.ts.net/ws'); // the host approved it
    });
    await w.hosting.start();
    expect(seen).toEqual({ step: 'approve', url: 'https://login.tailscale.com/f/funnel?node=abc123', address: 'den.fox-hare.ts.net' });
    expect(w.hosting.state.step).toBe('on');
  });

  it('gives up, stopping what it started, when the server cannot start or the address never works', async () => {
    const taken = world({ portTaken: true });
    await taken.hosting.start();
    expect(taken.hosting.state).toMatchObject({ step: 'failed', why: expect.stringContaining('port 8787') });
    expect(taken.log).toEqual(['server 127.0.0.1:8787', 'kill server']);
    const never = world({ approveFirst: true });
    await never.hosting.start();
    expect(never.hosting.state).toMatchObject({ step: 'failed', why: expect.stringContaining('Funnel') });
    expect(never.log.slice(-2)).toEqual(['kill funnel', 'kill server']);
  });

  it('stop ends both programs; a server that dies by itself is reported', async () => {
    const w = world();
    await w.hosting.start();
    await w.hosting.stop();
    expect(w.log.slice(-2)).toEqual(['kill funnel', 'kill server']);
    expect(w.hosting.state).toEqual({ step: 'off' });
    w.exits.server?.(1); // the exit that follows the kill changes nothing
    expect(w.hosting.state).toEqual({ step: 'off' });
    const crash = world();
    await crash.hosting.start();
    crash.exits.server?.(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(crash.hosting.state).toMatchObject({ step: 'failed', why: expect.stringContaining('stopped') });
    expect(crash.log).toContain('kill funnel');
  });
});

describe('cancelling at the wrong moment', () => {
  /** A shell whose programs start only when the test lets them, and a count of what is running. */
  function slow() {
    const running = new Set<string>();
    const waiting: Record<string, () => void> = {};
    let n = 0;
    const begin = (name: string) =>
      new Promise<Child>((resolve) => {
        waiting[name] = () => {
          const id = `${name} ${++n}`;
          running.add(id);
          resolve({ kill: async () => void running.delete(id) });
        };
      });
    const up = (url: string): boolean => [...running].some((id) => id.startsWith(url.includes('127.0.0.1') ? 'server' : 'funnel'));
    const shell: HostShell = { tailscaleStatus: async () => STATUS, startServer: () => begin('server'), startFunnel: () => begin('funnel') };
    const hosting = createHosting({ shell, probe: async (url) => up(url), hosts: () => [], sleep: async () => {} });
    const starting = async (name: string): Promise<void> => {
      for (let i = 0; i < 50 && !waiting[name]; i++) await new Promise((r) => setTimeout(r, 0));
      expect(waiting[name]).toBeDefined();
    };
    const release = (name: string): void => {
      waiting[name]!();
      delete waiting[name];
    };
    return { hosting, running, starting, release };
  }

  it.each(['server', 'funnel'])('leaves nothing running when the %s was just being started', async (name) => {
    const w = slow();
    // Whenever the card says off, nothing may be up.
    const upWhileOff: string[] = [];
    w.hosting.onChange(() => w.hosting.state.step === 'off' && upWhileOff.push(...w.running));
    const start = w.hosting.start();
    await w.starting('server');
    if (name === 'funnel') {
      w.release('server');
      await w.starting('funnel');
    }
    const stop = w.hosting.stop();
    w.release(name);
    await Promise.all([start, stop]);
    expect([...w.running]).toEqual([]);
    expect(upWhileOff).toEqual([]);
    expect(w.hosting.state).toEqual({ step: 'off' });
  });

  it('hosts properly when started again before the cancelled server is gone', async () => {
    const w = slow();
    const first = w.hosting.start();
    await w.starting('server');
    const stop = w.hosting.stop();
    const second = w.hosting.start();
    w.release('server');
    await Promise.all([first, stop]);
    await w.starting('server');
    w.release('server');
    await w.starting('funnel');
    w.release('funnel');
    await second;
    expect(w.hosting.state.step).toBe('on');
    expect([...w.running].map((id) => id.split(' ')[0])).toEqual(['server', 'funnel']);
  });
});

describe('hosting on an old version', () => {
  it('is refused before anything starts, and allowed when the check itself cannot be made', async () => {
    const shell: HostShell = { tailscaleStatus: async () => STATUS, startServer: async () => ({ kill: async () => {} }), startFunnel: async () => ({ kill: async () => {} }) };
    const started: string[] = [];
    const watched: HostShell = { ...shell, startServer: async (...a) => (started.push('server'), shell.startServer(...a)) };
    const old = createHosting({ shell: watched, probe: async () => true, hosts: () => [], sleep: async () => {}, newerVersion: async () => '9.9.9' });
    await old.start();
    expect(old.state).toMatchObject({ step: 'failed', why: expect.stringContaining('9.9.9') });
    expect(started).toEqual([]);
    const offline = createHosting({ shell: watched, probe: async () => true, hosts: () => [], sleep: async () => {}, newerVersion: async () => Promise.reject(new Error('offline')) });
    await offline.start();
    expect(offline.state.step).toBe('on');
  });
});

describe('readTailscaleStatus', () => {
  it('reads the name without its final dot, and takes anything else as not running', () => {
    expect(readTailscaleStatus(STATUS)).toEqual({ running: true, name: 'den.fox-hare.ts.net' });
    expect(readTailscaleStatus('{"BackendState":"Stopped"}')).toEqual({ running: false, name: '' });
    expect(readTailscaleStatus('not json')).toEqual({ running: false, name: '' });
  });
});
