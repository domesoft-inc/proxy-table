// A ping is heard as well as seen.
import { describe, expect, it, vi } from 'vitest';
import { emitServerMessage } from '../net/serverBus.js';

const play = vi.fn();
vi.mock('../audio/engine.js', () => ({ audio: () => ({ play }) }));
const features: ((parts: unknown, ui: unknown) => { destroy(): void })[] = [];
vi.mock('./tableFeatures.js', () => ({ registerTableFeature: (f: (typeof features)[number]) => features.push(f) }));

describe('pinging a card', () => {
  it('chimes on every ping, and not for other cues', async () => {
    await import('./ping.js');
    const table = features[0]!({ root: { offsetWidth: 0 } }, {});
    emitServerMessage({ t: 'cue', cue: 'ping', from: 0, iid: 'a' }, () => true);
    emitServerMessage({ t: 'cue', cue: 'ding', from: 0, to: 1 }, () => true);
    expect(play.mock.calls).toEqual([[['ping']]]);
    table.destroy();
  });
});

describe('a ping on a card inside a pile', () => {
  it('lights the card that stands for the pile', async () => {
    await import('./ping.js');
    const lit = new Set<string>();
    const top = { dataset: { iid: 'a', pile: 'a b' }, classList: { toggle: (name: string, on: boolean) => void (on ? lit.add(name) : lit.delete(name)) } };
    const table = features[0]!({ root: { offsetWidth: 0, querySelectorAll: () => [top] } }, {});
    emitServerMessage({ t: 'cue', cue: 'ping', from: 0, iid: 'b' }, () => true);
    expect([...lit]).toEqual(['pinged']);
    table.destroy();
  });
});
