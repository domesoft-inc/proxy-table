// `node node_modules/tsx/dist/cli.mjs scripts/botmatch.mjs`, with `node scripts/playtest.mjs` already
// running: opens a room with four computer players to watch at http://127.0.0.1:5199/?fixtures.
// A new match starts after one ends. Ctrl+C stops it.
import { versionProtocol } from '@proxytable/shared';
import { demoIndex } from '../packages/client/src/demo/demoCards.js';
import { deckCardData } from '../packages/client/src/net/rulesCards.js';
import { BotSeat } from '../packages/server/src/bot.js';

const URL = 'ws://127.0.0.1:8787/ws';
/** The host seat takes its time, so that the game can be followed. */
const HOST_SLOWER = 3;
/** Starting life, lower than usual so that players fall and the board closes up. */
const LIFE = [30, 12, 22, 18];

const index = demoIndex();
const many = (name, n) => Array.from({ length: n }, () => ({ name, set: 'DMO', num: '' }));
const deck = (commander, ...lines) => ({ cards: [...many(commander, 1), ...lines.flatMap(([name, n]) => many(name, n))], commanders: many(commander, 1) });
const DECKS = [
  deck('Captain Ilsa Vane', ['Plains', 14], ['Island', 12], ['Dawn Recruit', 16], ['Tidecaller Adept', 12], ['Copper Warden', 6], ['Amber Idol', 3]),
  deck('Old Rootmother', ['Forest', 16], ['Swamp', 12], ['Grave Whisperer', 18], ['Stormcrown Titan', 6], ['Ember Volley', 4], ['Amber Idol', 3]),
];
const deckFor = (seat) => DECKS[seat % DECKS.length];
const cardsFor = (seat) => deckCardData(deckFor(seat), index).cards;

function match() {
  const socket = new WebSocket(URL, versionProtocol());
  const send = (msg) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(msg));
  let stage = 'joining';
  /** Seats whose life is still to be lowered. */
  let next = 0;
  const host = new BotSeat({
    level: 'steady',
    rng: Math.random,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms * HOST_SLOWER), clearTimeout: (id) => clearTimeout(id) },
    act: send,
    giveUp: () => {},
    company: () => true,
  });
  host.learn(cardsFor(0), true);

  socket.onopen = () => send({ t: 'create', name: 'Host bot', mode: 'rules', roomName: 'Four bot match' });
  socket.onerror = () => {
    console.error('No game server at ' + URL + '. Start `node scripts/playtest.mjs` first.');
    process.exit(1);
  };
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.t === 'error') console.error(msg.text);
    if (msg.t === 'seat' && stage === 'joining') {
      stage = 'seated';
      send({ t: 'share', on: true });
      send({ t: 'rulesCards', cards: cardsFor(0), reset: true });
      send({ t: 'deck', ...deckFor(0) });
      for (let seat = 1; seat < 4; seat++) {
        send({ t: 'bot', op: 'add', level: 'steady' });
        send({ t: 'bot', op: 'give', seat, msg: { t: 'rulesCards', cards: cardsFor(seat), reset: true } });
        send({ t: 'bot', op: 'give', seat, msg: { t: 'deck', ...deckFor(seat) } });
      }
      setTimeout(() => send({ t: 'start' }), 500);
    }
    if (msg.t === 'rulesRefused') console.error(msg.reason);
    if (msg.t === 'rulesView') {
      const view = msg.view;
      // Once everyone has kept a hand, the players' own "fix" sets the life totals: one at a time,
      // as each change makes the table newer than the one it was sent against.
      if (next < LIFE.length && view.stage === 'playing') {
        if (view.players[next].life === LIFE[next]) next += 1;
        if (next < LIFE.length) send({ t: 'rules', v: msg.v, action: { t: 'fix', op: { op: 'life', seat: next, set: LIFE[next] } } });
        else console.log('The match is on. Watch it at http://127.0.0.1:5199/?fixtures (room "Four bot match").');
        // Its own moves wait until the totals are set.
        if (next < LIFE.length) return;
      }
      if (view.result && stage !== 'over') {
        stage = 'over';
        console.log('Match over; a new one starts in 30 seconds.');
        setTimeout(() => {
          host.close();
          socket.close();
          match();
        }, 30_000);
      }
    }
    host.send(msg);
  };
}

match();
