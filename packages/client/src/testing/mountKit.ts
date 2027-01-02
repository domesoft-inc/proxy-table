// The demo table on the fake DOM. Apart from tableKit.ts because it loads the whole table and the
// server's game, which takes longer than most test files run.
import type { ClientMsg, PlayerView } from '@proxytable/shared';
import { demoIndex } from '../demo/demoCards.js';
import { createDemoGame, DEMO_SEAT } from '../demo/demoGame.js';
import { Overrides } from '../ui/overrides.js';
import { disposeTable, renderTable } from '../ui/table.js';
import { asElement, FakeElement } from './fakeDom.js';
import { byClass, fireOnDocument } from './tableKit.js';

/** The real table drawn from the demo game on the fake DOM; `happen` applies a move and redraws. */
export function mountTable({ draw: drawNow = true }: { draw?: boolean } = {}) {
  const game = createDemoGame();
  const root = new FakeElement('div');
  const sent: ClientMsg[] = [];
  const index = demoIndex();
  const draw = (view: PlayerView = game.viewFor(DEMO_SEAT)): void =>
    renderTable(view, { index, overrides: new Overrides(null), root: asElement(root), images: async () => null, send: (m) => sent.push(m) });
  if (drawNow) draw();
  return {
    game, root, sent, draw,
    happen(seat: number, msg: ClientMsg): void {
      game.applyMessage(seat, msg);
      draw();
    },
    /** Whatever the last click sent comes back as a move by the viewer. */
    echo(): void {
      this.happen(DEMO_SEAT, sent.at(-1)!);
    },
    hand: () => game.viewFor(DEMO_SEAT).hand,
    me: () => game.viewFor(DEMO_SEAT).players[DEMO_SEAT]!,
    last: () => sent.at(-1),
    panel: (cls: string) => byClass(root, cls),
    escape: (): void => fireOnDocument('keydown', { key: 'Escape', defaultPrevented: false, target: root }),
    close: () => disposeTable(asElement(root)),
  };
}
