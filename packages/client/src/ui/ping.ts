// A pinged card flashes on every screen, so that the whole table knows what is being talked about.
import { audio } from '../audio/engine.js';
import { onServerMessage } from '../net/serverBus.js';
import './ping.css';
import { registerTableFeature } from './tableFeatures.js';

export const PING_MS = 4000;

registerTableFeature(({ root }) => {
  const pinged = new Map<string, ReturnType<typeof setTimeout>>();
  const paint = (): void => {
    for (const card of Array.from(root.querySelectorAll?.<HTMLElement>('.card') ?? [])) {
      // The top of a pile stands for every card in it.
      const ids = card.dataset.pile?.split(' ') ?? [card.dataset.iid ?? ''];
      card.classList.toggle('pinged', ids.some((id) => pinged.has(id)));
    }
  };
  const off = onServerMessage((m) => {
    if (m.t !== 'cue' || m.cue !== 'ping') return;
    audio().play(['ping']);
    clearTimeout(pinged.get(m.iid));
    // Off and on again, so that a second ping starts the flashing over.
    pinged.delete(m.iid);
    paint();
    void root.offsetWidth;
    pinged.set(m.iid, setTimeout(() => {
      pinged.delete(m.iid);
      paint();
    }, PING_MS));
    paint();
  });
  return {
    update: paint,
    destroy() {
      off();
      for (const timer of pinged.values()) clearTimeout(timer);
    },
  };
});
