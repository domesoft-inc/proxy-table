// The casino as a list: a board of every game, and a stage showing the one you point at in its own room.
import './casino.css';
import './lobby.css';
import { onProfile, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { BOARD, recordOf, type Choice } from './games.js';
import { n } from './room.js';

/** How long the pointer rests on a row before the stage changes, so that crossing the board on the way
    to the stage does not flick through every game. */
const REST_MS = 90;

/** The game last on the stage, there again when you come back from it. */
let last: Choice = BOARD[0]!.games[0]!;

/**
 * A click on a game's row, its picture or Play opens it; leaving it comes back here. `walk`, where
 * this machine can draw it, goes to the 3D floor instead.
 */
export function openLobby(root: HTMLElement, onClose: () => void, walk?: () => void): void {
  const page = make('div', 'pg-page cs-scene cs-lobby');
  let resting: ReturnType<typeof setTimeout> | undefined;
  const leave = (then: () => void): void => {
    clearTimeout(resting);
    off();
    page.remove();
    then();
  };
  const play = (game: Choice): void => {
    last = game;
    leave(() => game.open(root, () => openLobby(root, onClose, walk)));
  };

  // The rooms, one over the other: each is fetched the first time it is shown, then faded in and out.
  const rooms = make('div', 'cs-lobby-rooms');
  const seen = new Map<string, HTMLElement>();

  const art = make('img', 'cs-lobby-art');
  art.alt = '';
  const pedestal = button('cs-lobby-pedestal', '', () => play(last));
  // The Play button beside it does the same, by name.
  pedestal.tabIndex = -1;
  pedestal.setAttribute('aria-hidden', 'true');
  pedestal.append(art);
  const name = make('h2', 'cs-neon cs-lobby-name');
  const about = make('p', 'cs-lobby-about');
  const record = make('p', 'cs-lobby-record');
  const go = button('cs-lobby-play', 'Play', () => play(last));
  const words = make('div', 'cs-lobby-words');
  words.append(name, about, record, go);
  const stage = make('section', 'cs-lobby-stage');
  stage.append(pedestal, words);

  const rows = new Map<Choice, HTMLElement>();
  const show = (game: Choice): void => {
    clearTimeout(resting);
    last = game;
    let room = seen.get(game.room);
    if (!room) {
      room = make('div', `cs-lobby-room cs-${game.room}-room`);
      seen.set(game.room, room);
      rooms.append(room);
    }
    for (const other of seen.values()) other.classList.toggle('on', other === room);
    for (const [other, row] of rows) row.classList.toggle('on', other === game);
    art.src = game.art;
    pedestal.className = `cs-lobby-pedestal${game.framed ? ' framed' : ''}`;
    name.textContent = game.name;
    about.textContent = game.about;
    record.textContent = recordOf(game);
    go.setAttribute('aria-label', `Play ${game.name}`);
  };

  const list = make('nav', 'cs-lobby-list');
  list.setAttribute('aria-label', 'Games');
  for (const { title, games } of BOARD) {
    const section = make('div', 'cs-lobby-section');
    section.append(make('h2', '', title));
    for (const game of games) {
      const row = button(`cs-game cs-game-${game.kind}`, '', () => play(game));
      const icon = make('img', 'cs-game-icon');
      icon.src = game.art;
      icon.alt = '';
      row.append(icon, make('span', '', game.name));
      row.addEventListener('pointerenter', () => {
        clearTimeout(resting);
        resting = setTimeout(() => show(game), REST_MS);
      });
      row.addEventListener('pointerleave', () => clearTimeout(resting));
      row.addEventListener('focus', () => show(game));
      rows.set(game, row);
      section.append(row);
    }
    list.append(section);
  }

  // What you have to play with, at the foot of the board.
  const purse = make('div', 'cs-lobby-purse');
  const say = (): void => {
    const { rolls, scratchCards } = profile();
    const cards = scratchCards?.length ?? 0;
    purse.replaceChildren(make('b', '', `${n(rolls)} Pizza Rolls`), make('span', '', `${n(cards)} scratch card${cards === 1 ? '' : 's'}`));
    record.textContent = recordOf(last);
  };
  const off = onProfile(say);
  const head = make('div', 'cs-lobby-head');
  head.append(button('st-btn', '← Back', () => leave(onClose)), make('h1', 'cs-neon', 'Casino'));
  const board = make('aside', 'cs-lobby-board');
  board.append(head, list, ...(walk ? [button('st-btn cs-lobby-walk', 'Walk the floor', () => leave(walk))] : []), purse);

  show(last);
  say();
  page.append(rooms, board, stage);
  root.append(page);
}
