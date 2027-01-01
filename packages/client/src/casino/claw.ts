// The claw machine: steer the claw over the capsules, let it down, and hope. What a capsule holds is an
// item of the store; whether the claw keeps its grip is the profile's luck (shared progress/claw.ts).
import { CLAW_COST, ITEM_ENTRIES, TIERS, clawOdds, grantItem, inCapsules, type Grab, type ItemEntry } from '@proxytable/shared';
import { act, changeLocal, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { itemById } from '../store/catalog.js';
import type { Machine } from './machine.js';
import { prizeArt, showPrize } from './prize.js';
import { openRoom, type Room } from './room.js';
import { chips, clink, crowd, flick, plop, pocket, whirl, womp } from './sound.js';

/** The inside of the cabinet, in metres: x to the right, z towards you, y up from the floor of it. */
export const PIT = { x: 0.95, z: 0.6, top: 1.35 };
export const CAPSULE_R = 0.13;
/** Where a won capsule is let go: the chute, front left. */
export const CHUTE = { x: -0.76, z: 0.42, r: 0.2 };
const MANY = 24;
const SPEED = 0.75;
const STEP = 1 / 60;
const TIER_OF = new Map(TIERS.map((t, i) => [t.id, i]));

export interface Capsule { x: number; y: number; z: number; vy: number; item: ItemEntry }
type Phase = 'steer' | 'down' | 'close' | 'up' | 'home' | 'open';

/** What the machine in the hall shows. */
export interface ClawLook {
  claw: [x: number, y: number, z: number];
  /** 0 open, 1 closed. */
  grip: number;
  /** x, y, z and the tier's number of each capsule. */
  caps: number[][];
  /** The capsule the claw would close on, or -1. */
  aim: number;
  /** Counts the capsules won here. */
  won: number;
}

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** Fills the pit: layers of capsules, none over the chute. */
export function fillPit(random: () => number = Math.random): Capsule[] {
  const pool = ITEM_ENTRIES.filter((i) => inCapsules(profile(), i));
  const some = (): ItemEntry => {
    let left = random() * 100;
    const tier = TIERS.find((t) => (left -= t.drop) < 0)?.id;
    const like = pool.filter((i) => i.rarity === tier);
    const from = like.length ? like : pool;
    return from[Math.floor(random() * from.length)]!;
  };
  const caps: Capsule[] = [];
  for (let tries = 0; caps.length < MANY && tries < 4000; tries++) {
    const x = (random() * 2 - 1) * (PIT.x - CAPSULE_R);
    const z = (random() * 2 - 1) * (PIT.z - CAPSULE_R);
    if (Math.hypot(x - CHUTE.x, z - CHUTE.z) < CHUTE.r + CAPSULE_R) continue;
    const y = restAt(x, z, caps);
    if (y > CAPSULE_R * 3.4) continue;
    // The ones below first, or a high one would hang over a gap.
    if (caps.length < 15 && y > CAPSULE_R * 1.2) continue;
    caps.push({ x, y, z, vy: 0, item: some() });
  }
  return caps;
}
/** The height at which a capsule let fall there comes to lie. */
function restAt(x: number, z: number, caps: readonly Capsule[]): number {
  let y = CAPSULE_R;
  for (const c of caps) {
    const flat = Math.hypot(c.x - x, c.z - z);
    if (flat < CAPSULE_R * 2) y = Math.max(y, c.y + Math.sqrt((CAPSULE_R * 2) ** 2 - flat ** 2));
  }
  return y;
}

export const capsLook = (caps: readonly Capsule[]): number[][] => caps.map((c) => [round(c.x), round(c.y), round(c.z), TIER_OF.get(c.item.rarity)!]);

export function openClaw(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  let caps = fillPit();
  const claw = { x: 0, y: PIT.top, z: 0, grip: 0 };
  let phase: Phase = 'steer';
  let wait = 0;
  let held: Capsule | null = null;
  let grab: Grab | null = null;
  let wins = 0;
  let asking = false;
  /** The testing screen's button: the next grab wins. */
  let rigged = false;
  const ways = new Set<string>();

  const canvas = make('canvas', 'cs-claw');
  canvas.width = 640;
  canvas.height = 520;
  const g = canvas.getContext?.('2d') ?? null;
  const pad = make('div', 'cs-controls cs-claw-pad');
  for (const [way, sign, name] of [['left', '◀', 'Left'], ['up', '▲', 'Away from you'], ['down', '▼', 'Towards you'], ['right', '▶', 'Right']] as const) {
    const b = button('st-btn cs-claw-way', sign, () => {});
    b.setAttribute('aria-label', name);
    b.addEventListener('pointerdown', () => ways.add(way));
    for (const end of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(end, () => ways.delete(way));
    pad.append(b);
  }
  const drop = button('cs-spin cs-claw-drop', `Grab · ${CLAW_COST} 🍕`, () => void lower());
  pad.append(drop);
  const aimed = make('div', 'cs-claw-aim');
  let shownItem = '';

  const room: Room = openRoom(root, () => {
    halt();
    onClose();
  }, {
    game: 'claw',
    title: 'Claw Machine',
    pays: [['Generic to Uncommon', `1 good grab in ${clawOdds('common')}`], ...TIERS.filter((t) => clawOdds(t.id) > 100).map((t) => [t.label, `1 in ${clawOdds(t.id)}`] as const)],
    footnote: `${CLAW_COST} Pizza Rolls a grab. The capsules hold cosmetics you can win, and the claw hardly ever keeps its grip. Steer with W A S D or the arrow keys, and grab with Space.`,
    extras: profileState().test ? [button('st-btn cs-test', 'Test: win the next grab', () => void (rigged = true))] : [],
    draw() {
      drop.disabled = phase !== 'steer' || asking || profile().rolls < CLAW_COST;
    },
  });
  room.said.textContent = 'Steer the claw over a capsule.';
  room.play.append(canvas, aimed, pad);
  room.draw();

  /** The highest capsule the claw would close on from here. */
  function under(): Capsule | null {
    let best: Capsule | null = null;
    for (const c of caps) if (Math.hypot(c.x - claw.x, c.z - claw.z) < CAPSULE_R * 0.95 && (!best || c.y > best.y)) best = c;
    return best;
  }

  async function lower(): Promise<void> {
    if (phase !== 'steer' || asking) return;
    asking = true;
    room.draw();
    const target = under();
    if (rigged && target) {
      rigged = false;
      changeLocal((p) => void grantItem(p, target.item.id));
      grab = { won: true, slip: 1 };
    } else {
      const came = await act({ k: 'claw', item: target?.item.id ?? null });
      if (!came.claw) {
        asking = false;
        room.said.textContent = came.reason ?? 'That did not go through.';
        return room.draw();
      }
      grab = came.claw;
    }
    asking = false;
    held = target;
    phase = 'down';
    chips(2);
    whirl(1);
    room.hold = true;
    room.said.textContent = 'Down it goes…';
    room.draw();
  }

  /** The capsule in the claw falls out of it. */
  function slip(): void {
    if (!held) return;
    const at = held;
    held = null;
    at.vy = 0;
    // Beside the chute, never into it: what falls in there is won.
    const away = Math.hypot(at.x - CHUTE.x, at.z - CHUTE.z);
    if (away < CHUTE.r + CAPSULE_R) at.x = Math.min(PIT.x - CAPSULE_R, CHUTE.x + CHUTE.r + CAPSULE_R * 1.3);
    flick();
    womp();
    room.said.textContent = 'It slipped! So close.';
  }

  /** How far of the way a capsule is carried before a grip that fails lets go: 0 is off the pile, 1 is at the chute. */
  let from = { x: 0, z: 0, y: 0 };
  function carried(): number {
    const whole = Math.hypot(from.x - CHUTE.x, from.z - CHUTE.z) || 1;
    return phase === 'up' ? (0.45 * (claw.y - from.y)) / (PIT.top - from.y) : 0.45 + 0.55 * (1 - Math.hypot(claw.x - CHUTE.x, claw.z - CHUTE.z) / whole);
  }

  function tick(): void {
    const to = (value: number, end: number, speed: number): number => value + Math.sign(end - value) * Math.min(Math.abs(end - value), speed * STEP);
    if (phase === 'steer') {
      const has = (way: string): number => (ways.has(way) ? 1 : 0);
      const dx = has('right') - has('left');
      const dz = has('down') - has('up');
      const pace = (SPEED * STEP) / Math.max(1, Math.hypot(dx, dz));
      const [lx, lz] = [PIT.x - CAPSULE_R, PIT.z - CAPSULE_R];
      claw.x = Math.max(-lx, Math.min(lx, claw.x + dx * pace));
      claw.z = Math.max(-lz, Math.min(lz, claw.z + dz * pace));
    } else if (phase === 'down') {
      // The claw settles over the capsule as it comes down on it.
      if (held) {
        claw.x = to(claw.x, held.x, 0.15);
        claw.z = to(claw.z, held.z, 0.15);
      }
      const end = (held ? held.y : restAt(claw.x, claw.z, caps)) + 0.12;
      claw.y = to(claw.y, end, 0.9);
      if (claw.y === end) {
        phase = 'close';
        wait = 0.55;
        clink();
      }
    } else if (phase === 'close') {
      claw.grip = Math.min(1, claw.grip + STEP * 2.4);
      if ((wait -= STEP) <= 0) {
        phase = 'up';
        from = { x: claw.x, z: claw.z, y: claw.y };
        whirl(1.2);
        if (!held) room.said.textContent = 'Nothing but air.';
      }
    } else if (phase === 'up') {
      claw.y = to(claw.y, PIT.top, 0.55);
      if (claw.y === PIT.top) phase = 'home';
    } else if (phase === 'home') {
      const far = Math.hypot(CHUTE.x - claw.x, CHUTE.z - claw.z);
      const pace = Math.min(1, (0.7 * STEP) / Math.max(far, 1e-6));
      claw.x += (CHUTE.x - claw.x) * pace;
      claw.z += (CHUTE.z - claw.z) * pace;
      if (far < 0.002) {
        phase = 'open';
        wait = 0.8;
      }
    } else {
      claw.grip = Math.max(0, claw.grip - STEP * 4);
      if (held) {
        // Down the chute.
        held.vy -= 5 * STEP;
        held.y += held.vy * STEP;
        if (held.y < -0.3) home(held);
      } else if ((wait -= STEP) <= 0) {
        phase = 'steer';
        room.hold = false;
        room.draw();
      }
    }
    if (held && (phase === 'up' || phase === 'home')) {
      Object.assign(held, { x: claw.x, y: claw.y - 0.12, z: claw.z });
      if (!grab!.won && carried() >= 0.08 + 0.86 * grab!.slip) slip();
    }
    for (const c of caps) {
      if (c === held) continue;
      const rest = restAt(c.x, c.z, caps.filter((o) => o !== c && o !== held && o.y < c.y));
      if (c.y <= rest + 0.001) continue;
      c.vy -= 5 * STEP;
      c.y += c.vy * STEP;
      if (c.y > rest) continue;
      if (c.vy < -0.8) plop();
      c.y = rest;
      c.vy = 0;
    }
  }

  function home(capsule: Capsule): void {
    held = null;
    wait = 0.5;
    wins += 1;
    caps = caps.filter((c) => c !== capsule);
    pocket();
    crowd();
    room.said.textContent = 'You got one! It is in your Inventory.';
    showPrize(root, capsule.item.id);
    // What was just won, and cannot be won twice, is changed for something else.
    const fresh = fillPit();
    caps.forEach((c, i) => {
      if (!inCapsules(profile(), c.item)) c.item = fresh[i % fresh.length]!.item;
    });
  }

  function tell(): void {
    const target = phase === 'steer' ? under() : null;
    const item = held?.item ?? target?.item;
    if ((item?.id ?? '') !== shownItem) {
      shownItem = item?.id ?? '';
      const tier = TIERS.find((t) => t.id === item?.rarity);
      aimed.setAttribute('style', `--tier: ${tier?.color ?? '#6b6480'}`);
      const words = make('div');
      words.append(make('b', '', item ? itemById(item.id)?.name ?? item.id : 'No capsule under the claw'), make('span', '', tier?.label ?? ''));
      aimed.replaceChildren(...(item ? [prizeArt(item.id, 76, 76)] : []), words);
    }
    const look: ClawLook = {
      claw: [round(claw.x), round(claw.y), round(claw.z)], grip: round(claw.grip),
      caps: capsLook(caps),
      aim: target ? caps.indexOf(target) : -1, won: wins,
    };
    machine?.show(look);
    if (g && !machine) paint(g, look);
  }

  const KEYS: Record<string, string> = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down' };
  const key = (e: KeyboardEvent): void => {
    const way = KEYS[e.code];
    if (e.ctrlKey || e.altKey || e.metaKey || (!way && e.code !== 'Space')) return;
    // A prize on screen has its own button to press.
    if (root.querySelector('.cs-win')) return;
    e.preventDefault();
    if (way) ways.add(way);
    else if (!e.repeat) void lower();
  };
  const up = (e: KeyboardEvent): void => void (KEYS[e.code] && ways.delete(KEYS[e.code]!));
  const lose = (): void => ways.clear();
  document.addEventListener('keydown', key);
  document.addEventListener('keyup', up);
  window.addEventListener('blur', lose);
  let was = Date.now();
  let owed = 0;
  const timer = setInterval(() => {
    const now = Date.now();
    owed = Math.min(0.25, owed + (now - was) / 1000);
    was = now;
    for (; owed >= STEP; owed -= STEP) tick();
    tell();
  }, 16);
  tell();

  return () => room.leave();
  /** Run by every way out, the room's own included. */
  function halt(): void {
    clearInterval(timer);
    document.removeEventListener('keydown', key);
    document.removeEventListener('keyup', up);
    window.removeEventListener('blur', lose);
  }
}

/** The machine from the front, for its own screen: what is further off is higher and smaller. */
function paint(g: CanvasRenderingContext2D, look: ClawLook): void {
  const W = 640;
  const H = 520;
  const at = (x: number, y: number, z: number): [number, number, number] => {
    const size = 1 + (z / PIT.z) * 0.14;
    return [W / 2 + x * 290 * size, H - 66 + z * 62 - y * 262 * size, size];
  };
  const back = g.createLinearGradient(0, 0, 0, H);
  back.addColorStop(0, '#4a1470');
  back.addColorStop(1, '#ff5fa8');
  g.fillStyle = back;
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(20, 6, 30, 0.45)';
  g.beginPath();
  for (const [x, z] of [[-PIT.x, -PIT.z], [PIT.x, -PIT.z], [PIT.x, PIT.z], [-PIT.x, PIT.z]] as const) g.lineTo(...(at(x, 0, z).slice(0, 2) as [number, number]));
  g.fill();
  const [hx, hy] = at(CHUTE.x, 0, CHUTE.z);
  g.fillStyle = '#0a0410';
  g.beginPath();
  g.ellipse(hx, hy, 62, 24, 0, 0, Math.PI * 2);
  g.fill();
  const [cx, cy, size] = at(...look.claw);
  // The shadow says where the claw will come down.
  const [sx, sy] = at(look.claw[0], 0, look.claw[2]);
  const things = look.caps.map(([x, y, z, tier], i) => ({ z: z!, draw: (): void => {
    const [px, py, s] = at(x!, y!, z!);
    const r = CAPSULE_R * 285 * s;
    g.fillStyle = TIERS[tier!]!.color;
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.beginPath();
    g.arc(px, py, r, Math.PI, 0);
    g.fill();
    g.lineWidth = i === look.aim ? 5 : 2;
    g.strokeStyle = i === look.aim ? '#fff35c' : 'rgba(20, 6, 30, 0.6)';
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.moveTo(px - r, py);
    g.lineTo(px + r, py);
    g.stroke();
  } }));
  things.push({ z: look.claw[2] + 0.01, draw() {
    g.strokeStyle = '#e8edf5';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(cx, 0);
    g.lineTo(cx, cy - 34 * size);
    g.stroke();
    g.fillStyle = '#ffc93c';
    g.beginPath();
    g.arc(cx, cy - 34 * size, 17 * size, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 7;
    for (const side of [-1, 0, 1]) {
      const wide = side * (50 - look.grip * 18) * size;
      g.beginPath();
      g.moveTo(cx, cy - 34 * size);
      g.quadraticCurveTo(cx + wide * 1.3, cy - 18 * size, cx + wide * (1 - look.grip * 0.25), cy + 34 * size);
      g.stroke();
    }
  } });
  g.fillStyle = 'rgba(20, 6, 30, 0.35)';
  g.beginPath();
  g.ellipse(sx, sy, 34, 12, 0, 0, Math.PI * 2);
  g.fill();
  for (const thing of things.sort((a, b) => a.z - b.z)) thing.draw();
}

