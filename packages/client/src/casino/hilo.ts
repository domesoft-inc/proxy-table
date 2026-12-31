// Higher or lower. The profile holds the run, so leaving keeps it where it was.
import { hiloPays, type Guess } from '@proxytable/shared';
import { act, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { cardFace } from './blackjackCards.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { chips, deal as dealSound, flip, jingle, register, rise, womp } from './sound.js';

export function openHiLo(root: HTMLElement, onClose: () => void): void {
  let busy = false;
  const shown = make('div', 'cs-hand cs-one');
  const pot = make('div', 'cs-pot');
  const bets = betRow(() => room.draw());
  const dealButton = button('cs-spin cs-deal', 'Deal', () => void deal());
  bets.element.append(dealButton);
  const higher = button('cs-bet cs-move cs-higher', '', () => void go('higher'));
  const lower = button('cs-bet cs-move cs-lower', '', () => void go('lower'));
  const cash = button('cs-spin cs-cash', '', () => void go('cash'));
  const playing = make('div', 'cs-controls');
  playing.append(higher, lower, cash);

  const room: Room = openRoom(root, onClose, {
    game: 'hilo',
    title: 'Higher or Lower',
    pays: [['A likely guess', 'pays a little'], ['A long shot', 'pays up to 12×'], ['Equal card', 'loses']],
    footnote: 'Each right guess multiplies the pot. Cash out after any of them; one wrong guess loses it all. Ace is low.',
    draw() {
      bets.draw();
      const run = profile().hilo;
      const live = run !== undefined && !run.outcome;
      shown.replaceChildren(run ? cardFace(run.card) : make('div', 'cs-card back'));
      pot.textContent = live ? `Pot: ${n(run.pot)}` : '';
      bets.element.hidden = live;
      playing.hidden = !live;
      if (live) {
        for (const [el, guess, label] of [[higher, 'higher', '▲ Higher'], [lower, 'lower', '▼ Lower']] as const) {
          const pays = hiloPays(run.card, guess);
          el.textContent = pays ? `${label} ${pays.toFixed(2)}×` : label;
          el.disabled = pays === 0;
        }
        cash.textContent = `Cash out ${n(run.pot)}`;
        cash.disabled = run.step === 0;
      }
    },
  });
  room.said.textContent = profile().hilo?.outcome === undefined && profile().hilo ? 'Higher or lower?' : 'Pick a bet and deal.';
  room.play.append(shown, pot, bets.element, playing);
  room.draw();

  async function deal(): Promise<void> {
    if (busy) return;
    busy = true;
    const came = await act({ k: 'hilodeal', bet: bets.bet });
    busy = false;
    room.said.textContent = came.ok ? 'Higher or lower?' : (came.reason ?? 'That did not go through.');
    if (came.ok) {
      chips(3);
      dealSound();
    }
    room.draw();
  }

  async function go(move: Guess | 'cash'): Promise<void> {
    const run = profile().hilo;
    if (busy || !run) return;
    busy = true;
    const came = await act({ k: 'hilo', move, run: profile().casinoStats?.hilo?.plays ?? 0, step: run.step });
    busy = false;
    const now = profile().hilo;
    if (!came.ok || !now) room.said.textContent = came.reason ?? 'That did not go through.';
    else if (now.outcome === 'cashed') {
      room.said.textContent = `You cashed out ${n(now.pot)} Pizza Rolls.`;
      register();
      jingle(false);
    } else if (now.outcome === 'lost') {
      room.said.textContent = `Wrong. You lose your ${n(now.bet)}.`;
      flip();
      setTimeout(womp, 200);
    } else {
      room.said.textContent = 'Right! Again, or cash out?';
      flip();
      setTimeout(() => rise(now.step), 150);
    }
    room.draw();
  }
}
