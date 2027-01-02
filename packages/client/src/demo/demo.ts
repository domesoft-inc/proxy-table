// Demo mode (`?demo` on the Vite dev server): the whole table with invented cards and no server.
// You are seat 0. From the console, `proxyTableDemo.send(1, {...})` acts as another player.
import type { CardRef, ClientMsg } from '@proxytable/shared';
import { emitServerMessage } from '../net/serverBus.js';
import { Overrides, renderTable, tableNotice, type TableContext } from '../ui/table.js';
import { demoIndex } from './demoCards.js';
import { createDemoGame, DEMO_SEAT } from './demoGame.js';

/** Stand-in pictures, so image layout is exercised too. The other cards use the text face. */
const ART_HUES: Readonly<Record<string, number>> = {
  Plains: 48,
  Island: 210,
  Swamp: 275,
  Mountain: 12,
  Forest: 125,
  'Captain Ilsa Vane': 195,
  'Dawn Recruit': 38,
  'Tidecaller Adept': 225,
  'Stormcrown Titan': 160,
  'Hollow Moon Stalker': 345,
  'Amber Idol': 30,
  'Ember Volley': 5,
};

function picture(name: string, hue: number): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680" viewBox="0 0 488 680">` +
    `<rect width="488" height="680" rx="24" fill="hsl(${hue},30%,14%)"/>` +
    `<rect x="26" y="26" width="436" height="628" rx="14" fill="hsl(${hue},42%,40%)"/>` +
    `<circle cx="244" cy="300" r="128" fill="hsl(${hue},70%,70%)"/>` +
    `<path d="M26 500L170 350L300 480L376 400L462 486V654H26Z" fill="hsl(${hue},38%,22%)"/>` +
    `<rect x="44" y="46" width="400" height="70" rx="8" fill="#f3ead6"/>` +
    `<text x="60" y="93" font-family="Georgia,serif" font-size="38" fill="#1b1710">${name}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

async function demoImages(ref: CardRef): Promise<string | null> {
  const hue = ART_HUES[ref.name];
  return hue === undefined ? null : picture(ref.name, hue);
}

export function startDemo(root: HTMLElement, options: { lobby?: boolean; rules?: boolean; playtest?: boolean; duel?: boolean } = {}): void {
  if (options.duel) {
    void import('./duel.js').then(({ startDuel }) => startDuel(root, demoImages));
    return;
  }
  if (options.playtest) {
    void import('./playtest.js').then(({ startPlaytest }) => startPlaytest(root, demoImages));
    return;
  }
  if (options.rules) {
    void import('./rulesDemo.js').then(({ startRulesDemo }) => startRulesDemo(root, demoImages));
    return;
  }
  const game = createDemoGame(options);

  const render = (): void => {
    const messages = game.takeMessages(DEMO_SEAT);
    renderTable(game.viewFor(DEMO_SEAT), context);
    for (const m of messages) {
      if (m.t === 'error') tableNotice(m.text, root);
      emitServerMessage(m, () => false);
    }
  };
  const act = (seat: number, msg: ClientMsg): void => {
    // The demo has no room, so there is nobody else to show the piles to.
    if (msg.t === 'piles') return;
    // The room passes a ping on, not the game.
    if (msg.t === 'pingCard') return emitServerMessage({ t: 'cue', cue: 'ping', from: seat, iid: msg.iid }, () => false);
    game.applyMessage(seat, msg);
    // Later, like a reply from a server.
    setTimeout(render, 0);
  };
  const context: TableContext = {
    index: demoIndex(),
    overrides: new Overrides(null),
    root,
    images: demoImages,
    title: 'Demo · no server',
    send: (msg) => act(DEMO_SEAT, msg),
  };

  (window as { proxyTableDemo?: unknown }).proxyTableDemo = { send: act };
  render();
}
