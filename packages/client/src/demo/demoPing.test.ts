// A ping in the demo, which has no room to pass it on.
import { describe, expect, it } from 'vitest';
import type { ServerMsg } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { useFakeDom } from '../testing/tableKit.js';
import { startDemo } from './demo.js';

useFakeDom(true);

describe('pinging a card in the demo', () => {
  it('flashes it', async () => {
    const heard: ServerMsg[] = [];
    onServerMessage((m) => void heard.push(m));
    startDemo(document.createElement('div'));
    const demo = (window as unknown as { proxyTableDemo: { send(seat: number, msg: unknown): void } }).proxyTableDemo;
    demo.send(0, { t: 'pingCard', iid: 'x' });
    expect(heard.filter((m) => m.t === 'cue')).toEqual([{ t: 'cue', cue: 'ping', from: 0, iid: 'x' }]);
    expect(heard.some((m) => m.t === 'error')).toBe(false);
  });
});
