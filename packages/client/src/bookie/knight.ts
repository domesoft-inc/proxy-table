// What someone who will not gamble gets: a knight drives a sword through the bookie's chips.
import { audio } from '../audio/engine.js';
import { motionLevel } from '../ui/motion.js';
import { make } from '../progress/ui.js';
import { KNIGHT, drawing } from './art.js';

const LASTS_MS = 4200;
const CHIPS = 26;
const VOWS = ['I do not gamble.', 'My sword is my only wager.', 'The house may keep its chips.', 'Honour is not for sale.', 'I came here to fight.'];

/** Over everything, on the page itself: the game may start while it plays. A click or any key ends it. */
export function showKnight(name: string, random: () => number = Math.random): () => void {
  const still = motionLevel() !== 'full';
  const over = make('div', `bz-knight${still ? ' still' : ''}`);
  over.setAttribute('role', 'status');
  const chips = make('div', 'bz-k-chips');
  for (let i = 0; i < CHIPS; i++) {
    const chip = make('i', 'bz-k-chip');
    const angle = Math.PI * (1.08 + 0.84 * ((i + random()) / CHIPS));
    const far = 260 + random() * 420;
    chip.setAttribute('style', `--x: ${Math.round(Math.cos(angle) * far)}px; --y: ${Math.round(Math.sin(angle) * far)}px; --turn: ${Math.round(360 + random() * 900)}deg; --hue: ${[348, 265, 152, 42][i % 4]}`);
    chips.append(chip);
  }
  const words = make('div', 'bz-k-words');
  words.append(make('strong', '', VOWS[Math.min(VOWS.length - 1, Math.floor(random() * VOWS.length))]), make('span', '', `${name} refuses to gamble`));
  over.append(make('div', 'bz-k-rays'), drawing(KNIGHT, 'bz-k-figure'), chips, make('div', 'bz-k-slash'), words);
  document.body.append(over);
  audio().play(['combat']);
  const end = (): void => {
    clearTimeout(timer);
    over.remove();
    document.removeEventListener('keydown', end);
  };
  const timer = setTimeout(end, still ? LASTS_MS / 2 : LASTS_MS);
  over.addEventListener('click', end);
  document.addEventListener('keydown', end);
  return end;
}
