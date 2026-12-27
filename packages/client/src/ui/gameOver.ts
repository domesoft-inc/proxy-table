// The bar over a decided rules game: the way back to the main menu, at a press or by itself after
// a minute at the table. It covers nothing, so a wrong verdict can still be taken back with a fix;
// the minute does not run while the rewards screen covers the table, and a player who wants longer
// says so and stays.
import './gameOver.css';
import { h, setText } from './dom.js';

const SECONDS = 60;
/** The rewards screen (progress/scoreboard.ts): while it is up nobody can see the table, or this bar. */
const REWARDS = '.sb-over';

/** Puts the bar up; the returned function takes it down without going anywhere. */
export function showGameOver(onLeave: () => void): () => void {
  let left = SECONDS;
  const count = h('span.pt-over-count', null, '');
  const say = (): void => setText(count, `Back to the main menu in ${left} s`);
  const close = (): void => {
    clearInterval(timer);
    bar.remove();
  };
  const go = (): void => {
    close();
    onLeave();
  };
  const stay = h('button.btn', {
    type: 'button',
    title: 'Stop the countdown, for instance to put a wrong result right with a fix',
    onclick: () => {
      clearInterval(timer);
      count.remove();
      stay.remove();
    },
  }, 'Stay at the table');
  const bar = h('div.pt-over', { role: 'status' }, h('b', null, 'Game over'), count, stay, h('button.btn.accent', { type: 'button', onclick: go }, 'Back to the main menu'));
  say();
  document.body.append(bar);
  const timer = setInterval(() => {
    if (document.body.querySelector(REWARDS)) return;
    left -= 1;
    if (left <= 0) go();
    else say();
  }, 1000);
  return close;
}
