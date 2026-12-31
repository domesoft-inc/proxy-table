// The Sky Race: eight characters, an upright picture, and the music belongs to whoever is in front.
// Everything of it is in this folder, but for its line in ../casino.ts. It bets through the Marble
// Race's profile actions, as a race of eight marbles.
import '../casino.css';
import './skyRace.css';
import { MARBLE_LENGTHS, marblePays } from '@proxytable/shared';
import { act, profile } from '../../progress/profile.js';
import { button, make } from '../../progress/ui.js';
import { STEP, makeRace, step, type Race } from '../marbleSim.js';
import { betRow, n, openRoom, type Room } from '../room.js';
import { count as beep, crowd, jingle, womp } from '../sound.js';
import { skyCourse } from './course.js';
import { createSkyPainter } from './draw.js';
import { leaderMusic, type LeaderMusic } from './leaderMusic.js';
import { RACERS } from './racers.js';

/** Which of the marble race's lengths its pay is taken from. */
const LENGTH = MARBLE_LENGTHS[1];
const COUNTDOWN_MS = 3000;
const AFTER_MS = 4000;

function newRace(): Race {
  const course = skyCourse(Math.random);
  // The physics slows a race that runs ahead of its time: about a second to every 140 down the course.
  const race = makeRace(RACERS.length, course.finish / 140, Math.random, undefined, course);
  // Bigger than marbles, to be seen for who they are.
  race.r = 17;
  return race;
}

export function openSkyRace(root: HTMLElement, onClose: () => void): void {
  let mine = 0;
  let racing = false;
  let music: LeaderMusic | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const canvas = make('canvas', 'sr-canvas');
  const painter = createSkyPainter(canvas);
  let showing = newRace();
  const picks = RACERS.map((racer, i) => {
    const b = button('st-btn sr-pick', '', () => {
      mine = i;
      room.draw();
    });
    const face = make('img');
    face.src = racer.art;
    face.alt = '';
    b.append(face, make('span', '', racer.name));
    return b;
  });
  const who = make('div', 'sr-picks');
  who.append(...picks);
  const bets = betRow(() => room.draw());
  const go = button('cs-spin sr-go', 'Race', () => void start());
  bets.element.append(go);

  const room: Room = openRoom(root, () => {
    clearTimeout(timer);
    music?.stop();
    onClose();
  }, {
    game: 'marbles',
    title: 'Sky Race',
    pays: [['Your racer wins', `${n(marblePays(100, RACERS.length, LENGTH.id) / 100)}× bet`]],
    footnote: 'The song you hear is the leader’s. Leaving during a race loses the bet. Its totals are counted with the Marble Race’s.',
    draw() {
      picks.forEach((b, i) => {
        b.setAttribute('aria-pressed', String(i === mine));
        b.disabled = racing;
      });
      bets.draw();
      go.disabled = racing || profile().rolls < bets.bet;
    },
  });
  room.play.append(canvas, who, bets.element);
  room.said.textContent = 'Pick your racer.';
  room.draw();
  painter.paint(showing, '', mine);
  // The faces load after the first painting.
  timer = setTimeout(() => painter.paint(showing, '', mine), 300);

  async function start(): Promise<void> {
    if (racing) return;
    racing = true;
    const bet = bets.bet;
    const came = await act({ k: 'marbleStart', bet, marbles: RACERS.length, length: LENGTH.id });
    if (!came.ok) {
      racing = false;
      room.said.textContent = came.reason ?? 'That did not go through.';
      return room.draw();
    }
    const id = profile().casinoStats?.marbles?.plays ?? 0;
    const yours = mine;
    clearTimeout(timer);
    showing = newRace();
    const race = showing;
    music?.stop();
    music = leaderMusic(RACERS.map((r) => r.song));
    canvas.classList.add('live');
    room.said.textContent = `You are backing ${RACERS[yours]!.name}.`;
    room.draw();

    const from = Date.now();
    let was = from;
    let owed = 0;
    let over = 0;
    let said = '';
    let words = '';
    const frame = (): void => {
      if (!canvas.isConnected) return;
      const now = Date.now();
      const waited = now - from;
      owed = Math.min(5 * STEP, owed + Math.min(0.1, (now - was) / 1000));
      was = now;
      let banner = waited < COUNTDOWN_MS ? String(Math.ceil((COUNTDOWN_MS - waited) / 1000)) : waited < COUNTDOWN_MS + 700 ? 'GO!' : '';
      if (over) {
        banner = words;
        if (now - over > AFTER_MS) return void finish(race.winner ?? race.leader);
      } else if (waited >= COUNTDOWN_MS) {
        for (; owed >= STEP && race.winner === null; owed -= STEP) step(race);
        race.hits.length = 0;
        music?.lead(RACERS[race.leader]!.song);
        if (race.winner !== null || race.time > race.seconds * 4) {
          over = now;
          const winner = race.winner ?? race.leader;
          words = winner === yours ? 'YOU WIN!' : `${RACERS[winner]!.name} wins!`;
          crowd();
        }
      } else owed = 0;
      if (/^\d$|^GO!$/.test(banner) && banner !== said) beep(banner === 'GO!');
      said = banner;
      painter.paint(race, banner, yours);
      timer = setTimeout(frame, 16);
    };
    const finish = async (winner: number): Promise<void> => {
      music?.stop();
      canvas.classList.remove('live');
      const won = winner === yours;
      await act({ k: 'marbleEnd', race: id, won });
      racing = false;
      if (won) {
        jingle(true);
        room.said.textContent = `${RACERS[yours]!.name} wins! You won ${n(marblePays(bet, RACERS.length, LENGTH.id))} Pizza Rolls.`;
      } else {
        womp();
        room.said.textContent = `${RACERS[winner]!.name} wins. Better luck next time.`;
      }
      room.draw();
    };
    frame();
  }
}

