// The room's game settings in the waiting room. The controls are built once and show the server's
// values; a change sends only the field the player touched.
import { LIMITS, seatLimit, type GameSettings } from '@proxytable/shared';
import { h, setChildren } from './dom.js';
import { heading } from './lobbyKit.js';

/** The starting life totals offered; a room holding another value shows that one too. */
const STARTING_LIFE = [20, 30, 40];

type Flag = 'autoUntap' | 'autoDraw' | 'skipFirstDraw';

const FLAGS: readonly (readonly [Flag, string])[] = [
  ['autoUntap', 'Untap automatically at the start of a turn'],
  ['autoDraw', 'Draw automatically in the draw step'],
  ['skipFirstDraw', 'The first player skips the first draw'],
];

export interface RoomSettingsPanel {
  element: HTMLElement;
  /**
   * `enabled` is false while there is no connection to send a change on. `betting`: whether the
   * Bookie Zone is on, which only the host can change; left out by a server that has none. `table`:
   * whether this is the host, who alone sets the number of seats, and how many are taken.
   */
  update(settings: GameSettings, enabled: boolean, betting?: { on: boolean; host: boolean }, table?: { host: boolean; seated: number }): void;
}

/** Choices for a rules room's timers, in seconds; a room holding another value shows that one too. */
const ABSENT = [0, 30, 60, 120, 300];
const TURN_TIMER = [0, 30, 60, 120, 300, 600];

const seconds = (n: number): string => (n === 0 ? 'never' : n < 60 ? n + ' seconds' : n % 60 === 0 ? n / 60 + ' minute' + (n === 60 ? '' : 's') : n + ' seconds');

/** A select of whole seconds that sends its field on change. */
function secondsSelect(choices: number[], off: string, change: (n: number) => void) {
  const el = h('select.seconds');
  el.addEventListener('change', () => change(Number(el.value)));
  return {
    el,
    show(value: number, enabled: boolean): void {
      const values = [...new Set([...choices, value])].sort((a, b) => a - b);
      setChildren(el, values.map((n) => h('option', { value: String(n) }, n === 0 ? off : seconds(n))));
      el.value = String(value);
      el.disabled = !enabled;
    },
  };
}

export function createRoomSettings(onChange: (change: Partial<GameSettings>) => void, onBetting: (on: boolean) => void = () => {}): RoomSettingsPanel {
  const life = h('select.start-life');
  life.addEventListener('change', () => onChange({ startingLife: Number(life.value) }));
  const players = h('select.max-players');
  players.addEventListener('change', () => onChange({ maxPlayers: Number(players.value) }));
  const sizes = Array.from({ length: LIMITS.maxPlayers - 1 }, (_, i) => h('option', { value: String(i + 2) }, String(i + 2)));
  setChildren(players, sizes);
  const options = new Map<number, HTMLOptionElement>();
  const option = (n: number): HTMLOptionElement => {
    let found = options.get(n);
    if (!found) {
      found = h('option', { value: String(n) }, String(n));
      options.set(n, found);
    }
    return found;
  };
  const boxes = FLAGS.map(([key, label]) => {
    const input = h('input.ptl-switch', { type: 'checkbox' });
    input.addEventListener('change', () => onChange({ [key]: input.checked }));
    return { key, input, row: h('label.check', null, input, label) };
  });
  // -1 is the usual rule, which the server keeps by forgetting the choice.
  const mulligans = h('select.free-mulligans');
  setChildren(mulligans, [-1, 0, 1, 2, 3].map((n) => h('option', { value: String(n) }, n === -1 ? 'usual rule' : n === 0 ? 'none' : String(n))));
  mulligans.addEventListener('change', () => onChange({ freeMulligans: Number(mulligans.value) }));
  const mulliganRow = h('label.life-row', { title: 'A free mulligan puts no card on the bottom. The usual rule: none at a free table; with the rules, the first one for three or more players.' }, h('span', null, 'Free mulligans'), mulligans);
  const absent = secondsSelect(ABSENT, 'never', (n) => onChange({ absentSeconds: n }));
  const turnTimer = secondsSelect(TURN_TIMER, 'off', (n) => onChange({ turnTimerSeconds: n }));
  const rulesRows = [
    h('label.life-row.absent-row', { title: 'Once a disconnected player has been away this long, the game gives their usual answer whenever it waits on them.' }, h('span', null, 'Answer for a disconnected player after'), absent.el),
    h('label.life-row.timer-row', { title: 'A connected player who takes longer than this over one decision gets the usual answer.' }, h('span', null, 'Turn timer per decision'), turnTimer.el),
  ];
  const timers = h(
    'div.ptl-set-group.ptl-set-timers',
    null,
    h('h4', null, 'When someone is away or slow'),
    ...rulesRows,
    h('p.ptl-hint', null, 'Then the game gives that player\'s usual answer for them, so nobody is left waiting.'),
  );
  const bets = h('input.ptl-switch', { type: 'checkbox' });
  bets.addEventListener('change', () => onBetting(bets.checked));
  const betting = h(
    'div.ptl-set-group.ptl-set-betting',
    { hidden: true },
    h('h4', null, 'Bookie Zone'),
    h('label.check', null, bets, 'Open the Bookie Zone before the game'),
    h('p.ptl-hint', null, 'Two minutes to bet Pizza Rolls once everyone is ready. Only the host can switch it.'),
  );
  const element = h(
    'section.room-settings.ptl-card.ptl-settings',
    null,
    heading('Game settings', 'anyone here can change these until the start'),
    h('div.ptl-set-group', null, h('h4', null, 'Players'), h('label.life-row', { title: 'Only the host can change this.' }, h('span', null, 'Seats at the table'), players)),
    h('div.ptl-set-group', null, h('h4', null, 'Life'), h('label.life-row', null, h('span', null, 'Starting life'), life)),
    h('div.ptl-set-group', null, h('h4', null, 'Opening hand'), mulliganRow),
    h('div.ptl-set-group', null, h('h4', null, 'Each turn'), ...boxes.map((box) => box.row)),
    betting,
    timers,
  );

  return {
    element,
    update(settings, enabled, zone, table) {
      // Nobody is put out of their seat: a smaller table than that is not offered.
      for (const size of sizes) size.disabled = Number(size.value) < (table?.seated ?? 0);
      if (players.value !== String(seatLimit(settings))) players.value = String(seatLimit(settings));
      players.disabled = !enabled || !table?.host;
      betting.hidden = zone === undefined;
      if (zone) bets.checked = zone.on;
      bets.disabled = !enabled || !zone?.host;
      const values = [...new Set([...STARTING_LIFE, settings.startingLife])].sort((a, b) => a - b);
      setChildren(life, values.map(option));
      // Written only when different, so an update from someone else leaves an open list alone.
      if (life.value !== String(settings.startingLife)) life.value = String(settings.startingLife);
      life.disabled = !enabled;
      mulligans.value = String(settings.freeMulligans ?? -1);
      mulligans.disabled = !enabled;
      // A rules room untaps and draws by the rules; it has timers for away and slow players instead.
      const rules = settings.mode === 'rules';
      for (const { key, input, row } of boxes) {
        input.checked = settings[key];
        input.disabled = !enabled;
        row.hidden = rules && key !== 'skipFirstDraw';
      }
      for (const row of rulesRows) row.hidden = !rules;
      timers.hidden = !rules;
      if (rules) {
        absent.show(settings.absentSeconds ?? 60, enabled);
        turnTimer.show(settings.turnTimerSeconds ?? 0, enabled);
      }
    },
  };
}
