// Step Riot: arrows rise to the beat of a song; step on them as they cross the line. The songs are the
// app's own or the player's (songShelf.ts), the keys are whichever they like.
import * as THREE from 'three';
import { wakeMusic, musicContext } from '../../../audio/context.js';
import { duckMusic } from '../../../audio/musicPlayer.js';
import { gainFor } from '../../../audio/volumes.js';
import { getPref, setPref } from '../../../prefs.js';
import { button, make } from '../../../progress/ui.js';
import { clack, tick as tock } from '../../sound.js';
import { CHROME, DARK, GOLD, glow, type Kit } from '../kit.js';
import { straightOn, type Offer } from '../play.js';
import { arcadeStand, type Round } from './cabin.js';
import { GRADES, scoreOf, worthOf, type Note } from './charts.js';
import { songShelf, type Loaded, type Song } from './songShelf.js';
import { TAU, attract, caption, flatten, glassOn, marquee } from './shell.js';

type G = CanvasRenderingContext2D;
const HUES = ['#ff5f9e', '#39d5ff', '#5cf08a', '#ffb52e'];
const WORDS = ['Left', 'Down', 'Up', 'Right'];
const ARROWS = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];
/** Before the song begins, so that its first step can be seen coming. */
const LEAD_S = 2.2;
/** How far ahead a step is shown, and told to those who watch. */
const AHEAD_S = 2.6;
/** A held arrow may be let go of this much too soon. */
const SLACK_S = 0.14;
/** Keys that stay what they are: the way out, the window's own, and what types nothing. */
const TAKEN = /^(Escape|Enter|Tab|F\d+|Meta.*|ContextMenu|PrintScreen|ArrowLeft|ArrowDown|ArrowUp|ArrowRight)$/;

interface Saved { keys: string[]; speed: number; late: number; song: string; chart: string }
const DEFAULT: Saved = { keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], speed: 1, late: 0, song: 'house:neon', chart: 'Medium' };
/** What was set up, whatever was really saved. */
export function settingsOf(raw: Partial<Record<keyof Saved, unknown>>): Saved {
  const keys = Array.isArray(raw.keys) ? raw.keys : [];
  const fine = keys.length === 4 && keys.every((k) => typeof k === 'string' && k.length < 24 && !TAKEN.test(k)) && new Set(keys).size === 4;
  const number = (v: unknown, low: number, high: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : or);
  return {
    keys: fine ? (keys as string[]) : [...DEFAULT.keys],
    speed: number(raw.speed, 0.5, 3, 1),
    late: number(raw.late, -250, 250, 0),
    song: typeof raw.song === 'string' ? raw.song : DEFAULT.song,
    chart: typeof raw.chart === 'string' ? raw.chart : DEFAULT.chart,
  };
}
/** A key by what is printed on it. */
export const keyName = (code: string): string => code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ').replace(/^(Shift|Control|Alt)(Left|Right)$/, '$2 $1')
  .replace(/^(Semicolon|Quote|Comma|Period|Slash|Backslash|BracketLeft|BracketRight|Minus|Equal|Backquote)$/, (w) => ({ Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`' })[w]!);

export interface Steps extends Round {
  /** Seconds into the song; below 0 before it begins. */
  time: number;
  speed: number;
  /** The steps in sight: when, which arrow, until when it is held, and how it stands: 0 to come, 1 hit, 2 missed, 3 held now. */
  notes: number[][];
  combo: number; most: number;
  /** For each arrow how lately it was hit. */
  lit: number[];
  judged: string;
  since: number;
  title: string;
  /** What has been earned, and what the whole song is worth. */
  good: number; worth: number;
  /** How many steps were perfect, great, ok and missed. */
  tally: number[];
}

/** One round over a chart; the chart itself stays here, for it may be long. */
export function roundOf(notes: readonly Note[], title: string, speed: number): { fresh(): Steps; step(s: Steps, time: number, tapped: readonly boolean[], held: readonly boolean[]): string[] } {
  const all = notes.map(([at, way, until]) => [at, way, until, 0]);
  const end = notes.length ? Math.max(...notes.slice(-40).map((n) => Math.max(n[0], n[2]))) + 1.6 : 0;
  let from = 0;
  return {
    fresh: () => ({ score: 0, left: end + LEAD_S, over: false, say: 'Get ready…', time: -LEAD_S, speed, notes: [], combo: 0, most: 0, lit: [0, 0, 0, 0], judged: '', since: 9, title, good: 0, worth: worthOf(notes), tally: [0, 0, 0, 0] }),
    step(s, time, tapped, held) {
      const heard: string[] = [];
      s.time = time;
      s.left = Math.max(0, end - time);
      const judge = (grade: number, words: string, good: number): void => {
        s.judged = words;
        s.since = 0;
        s.tally[grade]! += 1;
        if (good) {
          s.good += good;
          s.combo += 1;
          s.most = Math.max(s.most, s.combo);
          heard.push('hit');
        } else {
          s.combo = 0;
          heard.push('miss');
        }
        s.score = scoreOf(s.good, s.worth);
        s.say = s.combo > 4 ? `${s.combo} in a row` : words;
      };
      const near = GRADES.at(-1)!.within;
      tapped.forEach((down, way) => {
        if (!down) return;
        for (let i = from; i < all.length && all[i]![0]! - time < near; i++) {
          const n = all[i]!;
          const off = Math.abs(n[0]! - time);
          if (n[3] || n[1] !== way || off > near) continue;
          const grade = GRADES.findIndex((g) => off <= g.within);
          n[3] = n[2] ? 3 : 1;
          s.lit[way] = 1;
          return judge(grade, GRADES[grade]!.words, GRADES[grade]!.good);
        }
        heard.push('empty');
      });
      for (let i = from; i < all.length && all[i]![0]! - time < AHEAD_S; i++) {
        const n = all[i]!;
        if (n[3] === 0 && time - n[0]! > near) {
          n[3] = 2;
          // The end of an arrow never stood on is lost along with it.
          judge(3, 'MISS', 0);
        } else if (n[3] === 3) {
          s.lit[n[1]!] = Math.max(s.lit[n[1]!]!, 0.7);
          if (time >= n[2]!) {
            n[3] = 1;
            judge(0, 'HELD', 1);
          } else if (!held[n[1]!] && n[2]! - time > SLACK_S) {
            n[3] = 2;
            judge(3, 'LET GO', 0);
          }
        }
      }
      while (from < all.length && Math.max(all[from]![0]!, all[from]![2]!) < time - 1) from += 1;
      s.notes = [];
      for (let i = from; i < all.length && all[i]![0]! - time < AHEAD_S / Math.min(1, speed) && s.notes.length < 90; i++) if (all[i]![3] !== 1) s.notes.push(all[i]!);
      if (time >= end) s.over = true;
      return heard;
    },
  };
}

/** The song as it is heard: its own clock tells the time, not the picture's. */
function playSong(buffer: AudioBuffer): { time(): number; stop(): void } | null {
  const audio = musicContext();
  if (!audio) return null;
  wakeMusic();
  const out = audio.createGain();
  out.gain.value = gainFor('music') * 0.9;
  out.connect(audio.destination);
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(out);
  const from = audio.currentTime + LEAD_S;
  source.start(from);
  // The clock moves on in steps of the sound card's: between them the picture's own fills in.
  let [was, at] = [audio.currentTime, performance.now()];
  let told = -Infinity;
  return {
    time() {
      const now = audio.currentTime;
      if (now !== was) [was, at] = [now, performance.now()];
      const since = audio.state === 'running' ? Math.min(0.25, (performance.now() - at) / 1000) : 0;
      told = Math.max(told, was + since - from - (audio.outputLatency || audio.baseLatency || 0));
      return told;
    },
    stop() {
      out.gain.setTargetAtTime(0, audio.currentTime, 0.08);
      source.stop(audio.currentTime + 0.5);
      setTimeout(() => out.disconnect(), 700);
    },
  };
}

export function steps(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  // The stage: four lit arrows in a steel floor, a rail behind, the screen beyond.
  kit.box(2.3, 0.18, 1.7, DARK, 0, 0.09, 0.55);
  kit.box(2.36, 0.05, 1.76, GOLD, 0, 0.16, 0.55);
  const pads = HUES.map((c, i) => {
    const material = glow(c, 0.5).clone();
    const [x, z] = [[-0.55, 0], [0, 0.5], [0, -0.5], [0.55, 0]][i]!;
    kit.box(0.5, 0.04, 0.46, CHROME, x!, 0.185, 0.55 + z!);
    const arrow = new THREE.Shape([[0, 0.17], [0.17, 0], [0.07, 0], [0.07, -0.16], [-0.07, -0.16], [-0.07, 0], [-0.17, 0]].map(([a, b]) => new THREE.Vector2(a, b)));
    const m = kit.mesh(new THREE.ShapeGeometry(arrow), material, x!, 0.208, 0.55 + z!);
    m.rotation.set(-Math.PI / 2, 0, [Math.PI / 2, Math.PI, 0, -Math.PI / 2][i]!);
    m.userData.live = true;
    return material;
  });
  for (const s of [-1, 1]) {
    kit.cylinder(0.03, 0.03, 1, CHROME, s * 0.7, 0.68, 1.32, 12);
    // Loudspeakers.
    kit.box(0.5, 2.5, 0.5, DARK, s * 1.0, 1.25, -0.6);
    for (const [y, r] of [[0.5, 0.2], [1.05, 0.2], [1.55, 0.13], [1.95, 0.1]] as const) {
      kit.mesh(new THREE.TorusGeometry(r, 0.025, 8, 28), glow(HUES[y > 1.3 ? 1 : 0]!, 1.2), s, y, -0.34);
      kit.cylinder(r * 0.8, r * 0.5, 0.05, DARK, s, y, -0.35, 24).rotation.x = Math.PI / 2;
    }
  }
  kit.cylinder(0.03, 0.03, 1.4, CHROME, 0, 1.18, 1.32, 12).rotation.z = Math.PI / 2;
  flatten(kit, [[-0.85, 0], [-0.4, 0], [-0.4, 1], [-0.5, 1.1], [-0.55, 2.5], [-0.85, 2.5]], 1.5, DARK);
  marquee(kit, 'STEP RIOT', '#ff5f9e', 2.4, 0.46, 0, 2.78, -0.5);
  const glass = glassOn(group, 1024, 832, 1.42, 0, 1.78, -0.47, -0.04);
  let t = 0;
  const X = (i: number): number => 512 + (i - 1.5) * 170;
  const LINE = 150;
  const arrow = (g: G, x: number, y: number, way: number, colour: string, r = 58): void => {
    g.save();
    g.translate(x, y);
    g.rotate([-Math.PI / 2, Math.PI, 0, Math.PI / 2][way]!);
    g.beginPath();
    for (const [a, b] of [[0, -1], [1, 0], [0.42, 0], [0.42, 1], [-0.42, 1], [-0.42, 0], [-1, 0]] as const) g.lineTo(a * r, b * r);
    g.closePath();
    g.fillStyle = colour;
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.stroke();
    g.restore();
  };

  let set = settingsOf(getPref('stepriot', {}));
  const keep = (change: Partial<Saved>): void => {
    set = { ...set, ...change };
    setPref('stepriot', set);
  };
  const shelf = songShelf();
  let songs: Song[] = [];
  let loaded: Loaded | null = null;
  let round = roundOf([], '', 1);
  let music: ReturnType<typeof playSong> = null;
  /** The beat the floor pulses to: how lately a step went by. */
  let beat = 0;

  // ---- choosing a song, and setting up
  function extras(again: () => void): HTMLElement {
    const box = make('div', 'cs-steps');
    const said = make('p', 'cs-arcade-why');
    said.setAttribute('aria-live', 'polite');
    const song = make('select', 'st-btn');
    song.setAttribute('aria-label', 'Song');
    const chart = make('select', 'st-btn');
    chart.setAttribute('aria-label', 'Difficulty');
    const gone = button('st-btn', 'Remove', () => {
      const it = songs.find((s) => s.id === set.song);
      if (it?.own) void shelf.remove(it.id).then(list, fail);
    });
    const fail = (): void => void (said.textContent = 'Your songs cannot be saved here.');
    const fill = (): void => {
      const option = (value: string, text: string, on: boolean): HTMLOptionElement => {
        const o = make('option', '', text);
        o.value = value;
        o.selected = on;
        return o;
      };
      const it = songs.find((s) => s.id === set.song) ?? songs[0];
      if (!it) return;
      const parts = [['Your songs', songs.filter((s) => s.own)], ['From the soundtrack', songs.filter((s) => !s.own)]] as const;
      song.replaceChildren(...parts.filter(([, all]) => all.length).map(([name, all]) => {
        const part = make('optgroup');
        part.label = name;
        part.append(...all.map((s) => option(s.id, s.artist ? `${s.title} · ${s.artist}` : s.title, s === it)));
        return part;
      }));
      const level = it.charts.includes(set.chart) ? set.chart : it.charts[Math.min(1, it.charts.length - 1)]!;
      chart.replaceChildren(...it.charts.map((c) => option(c, c, c === level)));
      gone.hidden = !it.own;
      if (it.id !== set.song || level !== set.chart) keep({ song: it.id, chart: level });
    };
    const list = async (): Promise<void> => {
      songs = await shelf.songs();
      fill();
    };
    song.onchange = () => {
      keep({ song: song.value });
      fill();
    };
    chart.onchange = () => keep({ chart: chart.value });
    const picker = make('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = '.osz,.osu,.zip,.smzip,.sm,.ssc,.mp3,.ogg,.opus,.wav,.m4a,.flac';
    picker.hidden = true;
    const add = button('st-btn', 'Add songs…', () => picker.click());
    picker.onchange = () => {
      const files = [...(picker.files ?? [])];
      picker.value = '';
      const audio = musicContext();
      if (!files.length || !audio) return;
      said.textContent = 'Reading the songs…';
      add.disabled = true;
      void shelf.add(files, audio).then(async (came) => {
        if (came.first) keep({ song: came.first });
        await list();
        said.textContent = came.said;
      }).catch(fail).finally(() => void (add.disabled = false));
    };
    const first = make('div', 'cs-steps-row');
    first.append(song, chart, add, gone, picker);

    const keys = make('div', 'cs-steps-row');
    /** Waits for the key of one arrow. */
    const ask = (way: number, on: HTMLButtonElement): void => {
      on.textContent = `${WORDS[way]}: press a key`;
      said.textContent = '';
      const stop = new AbortController();
      const done = (): void => {
        stop.abort();
        draw();
      };
      addEventListener('keydown', (e) => {
        if (!on.isConnected) return stop.abort();
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code === 'Escape') return done();
        if (!e.code || TAKEN.test(e.code)) return void (said.textContent = 'That key cannot be used. Press another.');
        const next = [...set.keys];
        const other = next.indexOf(e.code);
        // Another arrow's key: the two change places.
        if (other >= 0) next[other] = next[way]!;
        next[way] = e.code;
        keep({ keys: next });
        done();
      }, { capture: true, signal: stop.signal });
      on.addEventListener('blur', done, { signal: stop.signal });
    };
    const draw = (): void => {
      keys.replaceChildren(make('span', '', 'Keys'), ...set.keys.map((code, way) => {
        const it: HTMLButtonElement = button('st-btn', `${WORDS[way]}: ${keyName(code)}`, () => ask(way, it));
        return it;
      }));
    };
    draw();
    const slider = (name: string, low: number, high: number, by: number, now: number, words: (v: number) => string, to: (v: number) => void): HTMLElement => {
      const label = make('label', '');
      const input = make('input');
      const value = make('b', '', words(now));
      input.type = 'range';
      [input.min, input.max, input.step, input.value] = [low, high, by, now].map(String) as [string, string, string, string];
      input.oninput = () => {
        to(Number(input.value));
        value.textContent = words(Number(input.value));
      };
      label.append(`${name} `, input, value);
      return label;
    };
    const fine = make('div', 'cs-steps-row');
    fine.append(
      slider('Arrow speed', 0.5, 3, 0.25, set.speed, (v) => `×${v}`, (speed) => keep({ speed })),
      slider('Timing', -250, 250, 5, set.late, (v) => `${v > 0 ? '+' : ''}${v} ms`, (late) => keep({ late })),
    );
    box.append(first, keys, fine, make('small', '', 'Add songs takes osu! maps (.osz), StepMania songs (.zip, or the .sm with its music) and plain music files. They stay on this computer. Raise Timing if the arrows come before the beat.'), said);
    void list().catch(() => {
      fail();
      again();
    });
    return box;
  }

  offer(arcadeStand<Steps>('steps', 'Step Riot', {
    how: 'Press an arrow\'s key as it crosses the line, to the beat, and hold on to the long ones. The arrow keys always work too. A whole song without a fault is worth 20,000, if it has at least 150 steps.',
    extras,
    keys: () => set.keys,
    async ready() {
      const audio = musicContext();
      if (!audio) return 'There is no sound here to step to.';
      if (!songs.length) songs = await shelf.songs();
      try {
        loaded = await shelf.load(set.song, audio);
      } catch (error) {
        return error instanceof Error ? error.message : 'That song could not be played.';
      }
      const chart = loaded.charts.find((c) => c.name === set.chart) ?? loaded.charts[0];
      if (!chart?.notes.length) return 'That song has no steps.';
      round = roundOf(chart.notes, songs.find((s) => s.id === set.song)?.title.slice(0, 60) ?? '', set.speed);
      return null;
    },
    fresh: () => round.fresh(),
    whole: (s) => s.notes.every((n) => n.length === 4 && Number.isInteger(n[1]) && n[1]! >= 0 && n[1]! < 4) && s.speed >= 0.5 && s.speed <= 3,
    place: { x: 0, z: 0.6, yaw: 0 },
    view: (host) => straightOn(glass.mesh, glass.w, glass.h, host.aspect(), host.below(), 1.08),
    play(on) {
      music?.stop();
      music = on && loaded ? playSong(loaded.buffer) : null;
      duckMusic(on, 'steps');
    },
    tick(s, dt, hand) {
      s.since += dt;
      s.lit = s.lit.map((v) => Math.max(0, v - dt * 4));
      const time = music ? music.time() + set.late / -1000 : s.time + dt;
      const was = s.combo;
      const heard = round.step(s, time, ARROWS.map((code, i) => hand.tapped(code, set.keys[i]!)), ARROWS.map((code, i) => hand.held.has(code) || hand.held.has(set.keys[i]!)));
      if (heard.includes('hit')) {
        beat = 1;
        clack();
      } else if (heard.includes('empty') || (heard.includes('miss') && was > 9)) tock();
    },
    draw(s, dt, away) {
      t += dt;
      beat = Math.max(0, beat - dt * 3);
      pads.forEach((p, i) => void (p.emissiveIntensity = s ? 0.35 + s.lit[i]! * 3 : 0.4 + 1.4 * Math.max(0, Math.sin(t * 4 - i * 1.6))));
      glass.paint(dt, away, (g) => {
        const time = s?.time ?? t;
        const pulse = s ? beat : 1 - ((t * 2) % 1);
        const ground = g.createRadialGradient(512, 420, 40, 512, 420, 700);
        ground.addColorStop(0, `hsl(${(((time * 13) % 360) + 360) % 360} 70% ${22 + pulse * 14}%)`);
        ground.addColorStop(1, '#080418');
        g.fillStyle = ground;
        g.fillRect(0, 0, 1024, 832);
        for (let i = 0; i < 12; i++) {
          g.save();
          g.translate(512, 420);
          g.rotate((i / 12) * TAU + t * 0.2);
          g.fillStyle = `rgba(255, 255, 255, ${0.03 + pulse * 0.02})`;
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(900, -90);
          g.lineTo(900, 90);
          g.fill();
          g.restore();
        }
        for (let i = 0; i < 4; i++) {
          g.fillStyle = 'rgba(0, 0, 0, 0.34)';
          g.fillRect(X(i) - 78, 0, 156, 832);
          if (s && s.lit[i]! > 0) {
            const beam = g.createLinearGradient(0, LINE, 0, 620);
            beam.addColorStop(0, `${HUES[i]!}aa`);
            beam.addColorStop(1, `${HUES[i]!}00`);
            g.globalAlpha = s.lit[i]!;
            g.fillStyle = beam;
            g.fillRect(X(i) - 78, LINE, 156, 470);
            g.globalAlpha = 1;
          }
          arrow(g, X(i), LINE, i, s && s.lit[i]! > 0 ? HUES[i]! : 'rgba(255, 255, 255, 0.14)', 58 + (s?.lit[i] ?? 0) * 12);
        }
        const pace = 400 * (s?.speed ?? 1);
        const notes = s?.notes ?? Array.from({ length: 8 }, (_, i) => [Math.floor(t * 2) / 2 + i / 2, ((Math.floor(t * 2) + i) * 7) % 4, 0, 0]);
        // The long ones first, so that an arrow lies over its own tail.
        for (const [when, way, until, done] of notes) {
          if (!until || done === 1) continue;
          const top = done === 3 ? LINE : LINE + (when! - time) * pace;
          const foot = Math.min(900, LINE + (until - time) * pace);
          if (foot < 0 || top > 840 || foot < top) continue;
          g.globalAlpha = done === 2 ? 0.25 : done === 3 ? 0.95 : 0.6;
          g.fillStyle = HUES[way!]!;
          g.fillRect(X(way!) - 30, top, 60, foot - top);
          g.fillStyle = 'rgba(255, 255, 255, 0.4)';
          g.fillRect(X(way!) - 8, top, 16, foot - top);
          g.globalAlpha = 1;
        }
        for (const [when, way, , done] of notes) {
          const y = done === 3 ? LINE : LINE + (when! - time) * pace;
          if (done === 1 || y > 900 || y < -80) continue;
          g.globalAlpha = done === 2 ? 0.3 : 1;
          arrow(g, X(way!), y, way!, HUES[way!]!);
          g.globalAlpha = 1;
        }
        if (!s) return attract(g, 1024, 832, 'STEP RIOT', '#ff9ec6', t);
        if (s.time < 0) caption(g, String(Math.ceil(-s.time)), 512, 400, 150, '#ffe58a');
        if (s.since < 0.6) caption(g, s.judged, 512, 440, 84 + (0.6 - s.since) * 40, s.judged === 'MISS' || s.judged === 'LET GO' ? '#ff5f7a' : '#ffe58a');
        if (s.combo > 4) caption(g, `${s.combo}`, 512, 520, 74, '#7ff3ff');
        caption(g, `${Math.round(s.score)}`, 28, 780, 54, '#ffffff', 'left');
        caption(g, s.title, 996, 784, Math.min(34, 900 / Math.max(1, s.title.length)), '#d9ccff', 'right');
        if (!s.over) return;
        g.fillStyle = 'rgba(6, 3, 16, 0.78)';
        g.fillRect(212, 250, 600, 400);
        ['Perfect', 'Great', 'OK', 'Missed'].forEach((name, i) => {
          caption(g, name, 270, 310 + i * 62, 44, ['#ffe58a', '#5cf08a', '#39d5ff', '#ff5f7a'][i]!, 'left');
          caption(g, String(s.tally[i] ?? 0), 754, 310 + i * 62, 44, '#ffffff', 'right');
        });
        caption(g, `Longest run ${s.most}`, 512, 594, 48, '#7ff3ff');
      });
    },
  }));
  return () => {};
}
