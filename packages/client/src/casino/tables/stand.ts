// An open table in the hall: whoever walks up sits down at it. Here are the chairs, the words and the
// buttons that every game has; what each game looks like is in its own set.
import * as THREE from 'three';
import { LEVEL, TABLE_GAMES, type Options, type PokerSeat, type TableState } from '@proxytable/shared/tables';
import { getPref, setPref } from '../../prefs.js';
import { act, profile } from '../../progress/profile.js';
import { button, make } from '../../progress/ui.js';
import type { Kit } from '../floor/kit.js';
import { STATIONS } from '../floor/plan.js';
import { NEAR, frame, live, seated, type Host, type Offer, type Played, type View } from '../floor/play.js';
import { bell, clink, deny, draws, jingle, womp } from '../sound.js';
import { joinTable, type TableLine } from './line.js';
import { Pieces } from './pieces.js';
import { COLOURS, type Angle, type Part, type Seen, type TableSet } from './set.js';
import './tables.css';

const n = (x: number): string => x.toLocaleString('en-US');
/** How long a table may take to answer your last move after you got up. */
const ANSWER_MS = 1500;
/** One money move at a time, whatever table it is for: all of them hold the same chips. */
let paying: Promise<unknown> = Promise.resolve();
function inTurn<T>(move: () => Promise<T>): Promise<T> {
  const now = paying.then(move);
  paying = now.catch(() => {});
  return now;
}
const TELL_MS = 3200;
/** What lies on a table, and the names over it, are lower than this; its sign is higher. */
const CLEAR = 1.75;
/** How far behind a chair one waits. */
const BEHIND = 1.15;
/** What the button to another view says. */
const VIEWS: Record<Angle, string> = { seat: 'View: from your chair', top: 'View: from above', near: 'View: up close', far: 'View: all of it' };
const BUYS = [100, 250, 500, 1000, 2500, 5000];

interface Look { table: string; v: object | null; chairs: TableState['chairs']; phase: TableState['phase']; turn: readonly number[]; winners: readonly number[] | null }
const words = (text: string, name: (i: number) => string): string => text.replace(/\{(\d+)\}/g, (_, i: string) => name(Number(i)));

export function openTable(kit: Kit, set: TableSet, offer: Offer): void {
  const game = TABLE_GAMES[set.kind];
  const station = STATIONS.findIndex((s) => s.kind === set.kind);
  const colours = set.colours ?? COLOURS;
  set.build(kit);
  const angles = set.angles ?? ['seat'];
  const angleKey = `casino.view.${set.kind}`;
  /** The way you like to look at this game, kept for next time. */
  const liked = (): Angle => {
    const had = getPref<Angle>(angleKey, angles[0]!);
    return angles.includes(had) ? had : angles[0]!;
  };
  const root = live(new THREE.Group());
  kit.to.add(root);
  const pieces = new Pieces(root, set.make);

  const bare = (): Seen => ({
    v: null, seat: null, n: 0, phase: 'lobby', turn: [], chairs: [], winners: null, mine: false, angle: 'seat', turned: 0, ui: {},
    name: (i) => seen.chairs[i]?.name ?? 'Someone', play: () => {}, again: () => {}, tell: () => {},
  });
  /** What is drawn now; its parts change, so that what was made for it earlier keeps up. */
  let seen = bare();
  let playing = false;
  /** Round the name plates, which the view takes in too. */
  let plates: THREE.Vector3[] = [];
  const draw = (): void => {
    try {
      const things = set.things(seen.v ? seen : null);
      plates = things.filter((t) => /^(n|who)\d+$/.test(t.id)).flatMap(({ at: [x, y, z] }) => [[-0.22, 0], [0.22, 0], [0, -0.22], [0, 0.22]].map(([dx, dz]) => new THREE.Vector3(x + dx!, y + 0.1, z + dz!)));
      pieces.show(things);
    } catch (e) {
      // A look from another player's newer or broken app must not stop the hall.
      if (playing) throw e;
      pieces.show([]);
    }
  };
  draw();
  pieces.rest();

  function sit(host: Host): Played {
    playing = true;
    pieces.wake();
    seen = bare();
    const s = seen;
    s.angle = liked();
    const panel = make('div', 'ct-panel');
    const line = make('p', 'cs-said ct-said');
    line.setAttribute('aria-live', 'polite');
    const who = make('div', 'ct-player');
    const bar = make('div', 'ct-bar');
    const foot = make('div', 'ct-foot');
    const rules = make('div', 'ct-rules');
    rules.append(make('b', '', game.name), ...set.rules.map((r) => make('p', '', r)));
    rules.hidden = true;
    const how = button('st-btn ct-small', 'How to play', () => void (rules.hidden = !rules.hidden));
    const other = button('st-btn ct-small', VIEWS[s.angle], () => turnTo());
    other.title = 'Another view (V)';
    function turnTo(): void {
      s.angle = angles[(angles.indexOf(s.angle) + 1) % angles.length]!;
      setPref(angleKey, s.angle === angles[0] ? undefined : s.angle);
      other.textContent = VIEWS[s.angle];
      draw();
    }
    const box = make('div', 'ct-box');
    box.append(line, who, bar, foot);
    const last = angles.length > 1 ? [other, how] : [how];
    panel.append(rules, box);

    let state: TableState | null = null;
    let table: TableLine | null = null;
    let together = false;
    let moment = '';
    let quiet: ReturnType<typeof setTimeout> | undefined;
    /** The clock of a slow move runs on between two words of the server. */
    const clock = setInterval(() => {
      if (!state?.left) return;
      state.left -= 1;
      dress();
    }, 1000);
    let closed = false;
    /** A move the table has not answered yet. */
    let asked = false;
    /** Set when you get up before that answer: what is left to do then. */
    let leaving: (() => void) | null = null;
    s.play = (move) => {
      asked = true;
      table?.say({ t: 'table', a: 'move', move });
    };
    s.again = () => {
      draw();
      dress();
    };
    s.tell = (text) => {
      moment = text;
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        moment = '';
        say();
      }, TELL_MS);
      say();
    };

    // ---- the chips of a table played for Pizza Rolls
    let buy = 500;
    const pay = (action: Parameters<typeof act>[0]): ReturnType<typeof act> => inTurn(() => act(action));
    function purchase(): HTMLElement[] {
      const can = BUYS.filter((b) => b <= profile().rolls);
      if (!can.length) return [make('span', '', 'You need at least 100 Pizza Rolls to sit down here.')];
      if (!can.includes(buy)) buy = can.at(-1)!;
      return [
        make('span', 'cs-label', 'BUY CHIPS'),
        ...can.map((b) => {
          const it = button('st-btn cs-bet', n(b), () => {
            buy = b;
            dress();
          });
          it.setAttribute('aria-pressed', String(b === buy));
          return it;
        }),
        button('ct-go', table ? 'Buy in again' : 'Sit down', () => void buyIn()),
      ];
    }
    /** Chips that are paid for and not yet told to the table: what it says you have is too little. */
    let bought = false;
    /** From the click until the table has those chips: one purchase at a time. */
    let buying = false;
    async function buyIn(): Promise<void> {
      if (buying) return;
      buying = true;
      const amount = buy;
      const came = await inTurn(() => {
        // Not before its turn: what the table said until then still counts.
        bought = true;
        return act({ k: 'pokerBuy', table: set.kind as 'holdem', amount });
      });
      host.purse();
      // You got up meanwhile: closing has paid them back.
      if (closed) return;
      bought = false;
      if (!came.ok) {
        buying = false;
        return s.tell(came.reason ?? 'That did not go through.');
      }
      if (table) s.play({ do: 'more', chips: amount });
      else open();
    }
    /** Looks at what the profile holds only when it is its turn. */
    function keepChips(): void {
      const mine = seat() as PokerSeat | null;
      if (mine) void inTurn(async () => {
        const kept = profile().pokerChips;
        // Chips on their way to the table come with its next word.
        if (!bought && !asked && kept && kept.chips !== mine.chips) await act({ k: 'pokerStack', chips: mine.chips });
      });
    }
    const seat = (): PokerSeat | null => (game.cash && state?.seat !== null && state ? ((state.view as { p: (PokerSeat | null)[] } | null)?.p[state.seat!] ?? null) : null);

    // ---- what the table says
    function open(): void {
      line.textContent = 'Sitting down…';
      table = joinTable({
        station, game: set.kind,
        ...(game.cash ? { chips: () => Math.max(1, profile().pokerChips?.chips ?? 1) } : {}),
        together: (on) => void (together = on),
        lost() {
          buying = false;
          s.tell('The connection dropped. Sitting back down…');
        },
        heard(msg) {
          asked = false;
          if (closed) {
            if (msg.t !== 'tableError') state = msg;
            return leaving?.();
          }
          if (msg.t === 'tableError') {
            buying = false;
            deny();
            return s.tell(msg.text);
          }
          hear(msg);
        },
      });
    }
    const mapOf = (at: TableState): unknown => (at.view as { map?: unknown } | null)?.map;
    function hear(msg: TableState): void {
      const before = state;
      const was = { ...s };
      state = msg;
      if ((seat()?.chips ?? 1) > 0) buying = false;
      Object.assign(s, {
        v: msg.view, seat: msg.seat, phase: msg.phase, turn: msg.turn, chairs: msg.chairs, winners: msg.winners, n: msg.chairs.length,
        mine: msg.seat !== null && msg.phase === 'playing' && msg.turn.includes(msg.seat),
      });
      // Something picked up is put down when the game has moved on.
      if (before && JSON.stringify(before.view) !== JSON.stringify(msg.view)) {
        if (!set.hand && !set.keeps) s.ui = {};
        // A new game: only how the hand is sorted stays.
        else if (msg.phase === 'playing' && (before.phase === 'lobby' || mapOf(before) !== mapOf(msg))) s.ui = s.ui.byColour ? { byColour: true } : {};
        if (was.v && s.v) set.sound ? set.sound(was, s) : clink();
      }
      if (s.mine && !was.mine && before) bell();
      if (msg.winners && !before?.winners && before) {
        if (!msg.winners.length) draws();
        else if (msg.seat !== null) {
          const won = msg.winners.includes(msg.seat);
          won ? jingle(false) : womp();
          if (won && !game.cash) void act({ k: 'won', game: set.kind });
        }
      }
      if (game.cash) keepChips();
      host.show({ table: set.kind, v: msg.pub, chairs: msg.chairs, phase: msg.phase, turn: msg.turn, winners: msg.winners } satisfies Look, {});
      draw();
      dress();
    }

    // ---- words and buttons
    const was = new WeakMap<HTMLElement, string>();
    const fresh = new WeakMap<HTMLElement, HTMLElement>();
    const fill = (el: HTMLElement, parts: Part[]): void => {
      const old = [...el.children] as HTMLElement[];
      // What has not changed stays as it is, with whatever the player is doing in it; a click on it
      // goes to the one that was made last, which knows how the game stands now.
      const next = parts.map((part, i) => {
        const now = typeof part === 'string' ? make('span', '', part) : part;
        const had = old[i];
        if (had && was.get(had) === now.outerHTML) {
          fresh.set(had, now);
          return had;
        }
        was.set(now, now.outerHTML);
        return now;
      });
      if (next.length !== old.length || next.some((it, i) => it !== old[i])) {
        next.forEach((it, i) => {
          if (el.children[i] !== it) el.children[i] ? el.children[i]!.replaceWith(it) : el.append(it);
        });
        while (el.children.length > next.length) el.lastElementChild!.remove();
      }
      el.hidden = !parts.length;
    };
    for (const el of [bar, foot]) el.addEventListener('click', (e) => {
      let at = e.target as HTMLElement;
      const way: number[] = [];
      while (at.parentElement && at.parentElement !== el) {
        way.unshift([...at.parentElement.children].indexOf(at));
        at = at.parentElement;
      }
      const now = fresh.get(at);
      if (!now || now === at) return;
      const same = way.reduce<Element | undefined>((it, i) => it?.children[i], now) as HTMLElement | undefined;
      if (!same || same.closest('input, select, label')) return;
      e.stopPropagation();
      same.click();
    }, true);
    function said(): string {
      if (moment) return moment;
      if (!state) return line.textContent ?? '';
      if (state.seat === null) return 'Every chair is taken. You get the next one that is free.';
      if (state.phase === 'lobby') {
        const people = state.chairs.filter((c) => c).length;
        return people > 1 ? 'Everyone here? Start when you like.' : together ? 'The table is open: friends can walk up and sit down. Or add computer players.' : 'No game server, so nobody can join you. Add computer players to play.';
      }
      if (state.winners) {
        const names = state.winners.map(s.name);
        return !names.length ? (state.chairs.length > 1 ? 'A draw!' : words((state.view as { said?: string }).said || 'The end.', s.name)) : state.winners.includes(state.seat) ? (names.length > 1 ? `${names.join(' and ')} win!` : 'You win!') : `${names.join(' and ')} ${names.length > 1 ? 'win' : 'wins'}.`;
      }
      const own = words((state.view as { said?: string }).said ?? '', s.name);
      const extra = set.words?.(s);
      const turn = s.mine ? 'Your turn' : state.turn.length ? `${state.turn.map(s.name).join(', ')} to play` : '';
      return [own, words(extra ?? turn, s.name)].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase());
    }
    function say(): void {
      const text = said();
      if (line.textContent !== text) line.textContent = text;
    }
    function dress(): void {
      say();
      if (!state) {
        fill(bar, game.cash && !table ? purchase() : []);
        fill(foot, last);
        return;
      }
      const at = state;
      fill(who, at.chairs.flatMap((c, i) => {
        if (!c) return [];
        const el = make('span', `ct-name${at.turn.includes(i) && at.phase === 'playing' ? ' on' : ''}${c.is === 'open' ? ' open' : ''}`);
        const dot = make('i');
        dot.setAttribute('style', `background: ${colours[i % colours.length]}`);
        const score = at.view ? set.score?.(s, i) : '';
        el.append(dot, make('b', '', i === at.seat ? 'You' : c.name), ...(score ? [make('span', '', score)] : []), ...(c.is === 'open' ? [make('small', '', 'chair free')] : c.is === 'bot' ? [make('small', '', 'computer')] : []));
        return [el];
      }));
      const mine = seat();
      fill(bar, at.phase === 'lobby' ? lobby(at) : at.seat === null ? [] : game.cash && mine && mine.chips === 0 && !mine.live ? purchase() : (set.bar?.(s) ?? []));
      const free = at.phase === 'playing' && !game.cash && !game.noBots && at.chairs.some((c) => c?.is === 'open');
      fill(foot, [
        ...(at.left !== undefined ? [make('span', 'ct-clock', `${at.turn.map((i) => (i === at.seat ? 'You' : s.name(i))).join(', ')}: ${at.left} s`)] : []),
        ...(free ? [button('st-btn ct-small', 'Let the computer play the free chair', () => table?.say({ t: 'table', a: 'fill' }))] : []),
        ...(game.cash && at.seat !== null ? [bots(at, (v) => ({ options: { bots: v } }), Number(at.options.bots))] : []),
        ...(at.phase !== 'lobby' && !game.cash && at.seat !== null ? [button(at.phase === 'over' ? 'ct-go' : 'st-btn ct-small', at.again && at.phase !== 'over' ? `New game (${at.again[0]} of ${at.again[1]} want one)` : 'New game', () => table?.say({ t: 'table', a: 'new' }))] : []),
        ...last,
      ]);
    }
    /** How many the computer plays: a number with a button on either side. */
    function bots(at: TableState, ask: (v: number) => { bots?: number; options?: Options }, now: number): HTMLElement {
      const el = make('span', 'ct-step');
      const most = game.seats.at(-1)! - 1;
      const set1 = (v: number): void => table?.say({ t: 'table', a: 'set', ...ask(Math.max(0, Math.min(most, v))) });
      const less = button('st-btn', '−', () => set1(now - 1));
      const more = button('st-btn', '+', () => set1(now + 1));
      less.setAttribute('aria-label', 'Fewer computer players');
      more.setAttribute('aria-label', 'More computer players');
      less.disabled = now <= 0;
      more.disabled = now >= most;
      el.append(make('span', '', 'Computer players'), less, make('b', '', String(now)), more);
      void at;
      return el;
    }
    function lobby(at: TableState): Part[] {
      if (at.seat === null) return [];
      const picks = game.options.filter((o) => o.id !== LEVEL.id || at.bots > 0).map((o) => {
        const label = make('label', 'ct-pick');
        const list = make('select');
        for (const c of o.choices) {
          const it = make('option', '', c.label);
          it.value = String(c.value);
          if (c.value === at.options[o.id]) it.setAttribute('selected', '');
          list.append(it);
        }
        list.addEventListener('change', () => table?.say({ t: 'table', a: 'set', options: { ...state!.options, [o.id]: o.choices.find((c) => String(c.value) === list.value)!.value } }));
        label.append(make('span', '', o.label), list);
        return label;
      });
      return [...picks, ...(game.noBots ? [] : [bots(at, (v) => ({ bots: v }), at.bots)]), button('ct-go', 'Start', () => table?.say({ t: 'table', a: 'start' }))];
    }

    // Chips left on a table when the app was last closed come back first.
    if (profile().pokerChips && game.cash) void pay({ k: 'pokerCash' }).then(() => {
      host.purse();
      dress();
    });
    if (game.cash) line.textContent = `${game.name}: everyone plays for their own Pizza Rolls. Blinds are 5 and 10.`;
    else open();
    dress();

    let viewed = '';
    let shown!: View;
    let rayAt = new THREE.Ray();
    const aim = (): void => {
      rayAt = host.sight();
      const thing = pieces.of(host.pick(pieces.targets())?.object ?? null);
      pieces.point(thing?.press ? thing.id : null);
      const place = thing?.press ? null : s.v && set.hit?.(s, rayAt);
      const over = place ? place.key : null;
      if ((s.ui.over ?? null) !== over) {
        s.ui.over = over;
        draw();
      }
      hand.style.cursor = thing?.press || place ? 'pointer' : '';
    };
    let hand: HTMLElement = panel;
    const keys = new Set<string>();
    return {
      panel,
      view: () => {
        s.turned = host.turned();
        const sight = set.view(s);
        const points = [...sight.points, ...plates];
        // Worked out again only when something it hangs on is another.
        const key = JSON.stringify([s.angle, host.aspect(), host.below(), 'eye' in sight ? sight.eye : sight.way, points]);
        if (key !== viewed) {
          viewed = key;
          shown = 'eye' in sight ? seated(sight.eye, points, host.aspect(), host.below(), sight.points) : frame(points, sight.way, host.aspect(), host.below());
          // From above, the sign that hangs over the table is looked through.
          if (s.angle === 'top') shown.near = Math.max(NEAR, shown.from.y - CLEAR);
        }
        return shown;
      },
      ...(set.orbit ? { orbit: true } : {}),
      key(code: string) {
        if (code === 'KeyV' && angles.length > 1) return turnTo(), true;
        return !!set.keys?.includes(code) && (set.key?.(s, code), true);
      },
      stand() {
        const n = s.n || game.seats[0]!;
        if (s.seat !== null) return { ...set.place(s.seat, n), own: true };
        // No chair yet: behind the first one, out of everybody's.
        const { x, z, yaw } = set.place(0, n);
        return { x: x + Math.sin(yaw) * BEHIND, z: z + Math.cos(yaw) * BEHIND, yaw, waits: true };
      },
      move(dt) {
        set.frame?.(s, dt);
      },
      point(e) {
        hand = e.target as HTMLElement;
        aim();
        set.hand?.(s, rayAt, 'move');
      },
      press(e) {
        if (e.button !== 0) return;
        aim();
        if (set.hand?.(s, rayAt, 'down')) return;
        const thing = pieces.of(host.pick(pieces.targets())?.object ?? null);
        if (thing?.press) return thing.press();
        set.hit?.(s, rayAt)?.act();
      },
      release() {
        set.hand?.(s, rayAt, 'up');
      },
      ...(set.keys ? { held: Object.assign(keys, {
        add(code: string) {
          // A key counts once, however long it is held.
          if (!Set.prototype.has.call(keys, code) && set.keys!.includes(code)) set.key?.(s, code);
          return Set.prototype.add.call(keys, code) as Set<string>;
        },
      }) } : {}),
      hidden: () => 0,
      close() {
        closed = true;
        clearInterval(clock);
        clearTimeout(quiet);
        hand.style.cursor = '';
        const off = (): void => {
          table?.say({ t: 'table', a: 'leave' });
          table?.close();
        };
        if (!game.cash || !asked) off();
        // All of it in one turn, so that nobody sits down at the next table before these chips are back.
        if (game.cash) void inTurn(async () => {
          // Chips just bet are still counted as yours until the table has said so.
          if (asked) {
            await new Promise<void>((done) => {
              leaving = done;
              setTimeout(done, ANSWER_MS);
            });
          }
          off();
          const [mine, kept] = [asked || bought ? null : seat(), profile().pokerChips];
          if (mine && kept && mine.chips !== kept.chips) await act({ k: 'pokerStack', chips: mine.chips });
          if (profile().pokerChips) await act({ k: 'pokerCash' });
        });
        playing = false;
        seen = bare();
        draw();
      },
    };
  }

  offer({
    show(raw) {
      if (playing) return;
      const it = raw as Partial<Look> | null;
      seen = bare();
      if (it && it.v && typeof it.v === 'object' && Array.isArray(it.chairs)) Object.assign(seen, { v: it.v, chairs: it.chairs, n: it.chairs.length, phase: it.phase ?? 'playing', turn: Array.isArray(it.turn) ? it.turn : [], winners: it.winners ?? null });
      draw();
    },
    move(dt, away) {
      if (playing || away < 16) pieces.move(dt);
      if (!playing && !seen.v) pieces.rest();
    },
    sit,
  });
}
