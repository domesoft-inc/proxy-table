// The action and impact effects. Each takes elements on screen; nothing here knows the game rules.
// Cards move with `translate` and `scale`, which leave a tapped card's rotation alone.
import { terrainOf, tintOf } from './idle.js';
import { bit, burst, centre, delta, flashOn, fly, lunge, px, ring, run, screenShake, shake, slash, sound, wait, type Point } from './kit.js';
export { burst, lunge, ring, screenShake, shake, stage, unseen, wait, type Stage } from './kit.js';
export { bounce, flying } from './looks/flying.js';
export { hasteAttack, hasteEnter } from './looks/haste.js';
export { menace } from './looks/menace.js';
export { reach } from './looks/reach.js';

// ---- impacts --------------------------------------------------------------------------------

export async function deathtouch(source: HTMLElement, target: HTMLElement): Promise<void> {
  await lunge(source, target);
  const c = centre(target);
  burst(c, '#58e04a', 16, 80, 12);
  burst(c, '#0e2410', 10, 55, 16);
  void fly(bit('skull', c, c.w, c.w), [{ scale: 0.4, opacity: 0 }, { scale: 1.1, opacity: 1, offset: 0.3 }, { scale: 1.3, opacity: 0, translate: '0 -18px' }], { duration: 850 });
  await run(target, [
    { filter: 'none', opacity: 1 },
    { filter: 'hue-rotate(60deg) saturate(2) brightness(.8)', opacity: 1, offset: 0.25 },
    { filter: 'grayscale(1) brightness(.35) blur(3px)', opacity: 0.1, scale: 0.85, translate: '0 16px' },
  ], { duration: 900, easing: 'ease-in' });
}

export async function defenderClank(card: HTMLElement): Promise<void> {
  const c = centre(card);
  await run(card, [{ translate: '0 0' }, { translate: '0 -26px' }], { duration: 120, easing: 'ease-in' });
  sound('clank');
  void fly(bit('barrier', { x: c.x, y: c.y - c.h / 2 - 20 }, c.w * 1.5, 8), [{ opacity: 1 }, { opacity: 0 }], { duration: 600 });
  burst({ x: c.x, y: c.y - c.h / 2 - 20 }, '#cfd6e4', 9, 40, 6);
  await shake(card, 7);
}

export async function doubleStrike(source: HTMLElement, target: HTMLElement, which: 'both' | 'first' | 'second' = 'both'): Promise<void> {
  if (which !== 'second') {
    await lunge(source, target, { ms: 340, trail: '#ff4a5e', onHit: () => slash(target, '#ff6274', 6) });
  }
  if (which === 'both') await wait(90);
  if (which !== 'first') {
    await lunge(source, target, { ms: 420, trail: '#ffc53d', onHit: () => { slash(target, '#ffd257', 13); void shake(target, 9); } });
  }
}

export async function firstStrike(source: HTMLElement, target: HTMLElement, answer = true): Promise<void> {
  await lunge(source, target, { ms: 230, trail: '#ffffff', onHit: () => { slash(target, '#ffffff', 5); void shake(target, 6, 200); } });
  // The other card only now begins to swing back.
  if (answer) await lunge(target, source, { ms: 520, share: 0.6 });
}

export async function flash(card: HTMLElement): Promise<void> {
  const c = centre(card);
  sound('ping');
  // Shards of the card's outline rush in and snap together.
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const far = `${Math.cos(angle) * c.w * 1.4}px ${Math.sin(angle) * c.h}px`;
    void fly(bit('shard', c, c.w * 0.22, c.w * 0.3), [{ translate: far, rotate: `${i * 77}deg`, opacity: 0 }, { opacity: 1, offset: 0.5 }, { translate: '0 0', rotate: '0deg', opacity: 0.6 }], { duration: 300, easing: 'ease-in' });
  }
  await run(card, [{ opacity: 0, scale: 1.3 }, { opacity: 0, scale: 1.3, offset: 0.7 }, { opacity: 1, scale: 0.94, filter: 'brightness(2.5)', offset: 0.85 }, { opacity: 1, scale: 1, filter: 'none' }], { duration: 440 });
  void ring(c, '#d9d0ff', c.w * 1.5, 450);
}

export async function hexproof(card: HTMLElement, from: Element): Promise<void> {
  const c = centre(card);
  await arrow(from, card);
  sound('ping');
  flashOn(card, '#3dffd8', 550);
  void ring(c, '#3dffd8', c.w * 1.6);
  // Deflected away at an angle.
  const a = centre(from);
  const off = bit('spark', c, 46, 6, '#aefff0');
  await fly(off, [{ translate: '0 0', opacity: 1, rotate: '-40deg' }, { translate: `${(c.x - a.x) * 0.2 + 160}px -130px`, opacity: 0, rotate: '-40deg' }], { duration: 420, easing: 'ease-out' });
}

/** A targeting line from one element to another, stopping at its edge. */
export async function arrow(from: Element, to: Element, color = '#ff5d5d'): Promise<void> {
  const a = centre(from);
  const b = centre(to);
  const length = Math.max(0, Math.hypot(b.x - a.x, b.y - a.y) - b.w * 0.45);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const line = bit('arrow', { x: a.x + length / 2, y: a.y }, length, 6, color);
  line.style.transformOrigin = '0 50%';
  line.style.transform = `rotate(${angle}rad)`;
  await run(line, [{ clipPath: 'inset(-12px 100% -12px 0)' }, { clipPath: 'inset(-12px 0 -12px 0)' }], { duration: 300, fill: 'forwards' });
  void fly(line, [{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
}

export async function indestructible(card: HTMLElement): Promise<void> {
  const c = centre(card);
  flashOn(card, '#fff0b8', 700);
  const cracks = bit('cracks', c, c.w, c.h);
  void shake(card, 5, 250);
  await run(cracks, [{ opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1 }], { duration: 220, fill: 'forwards' });
  await wait(280);
  sound('anvil');
  burst(c, '#fff3c4', 12, 60, 6);
  await fly(cracks, [{ opacity: 1, scale: 1, filter: 'brightness(1)' }, { opacity: 0, scale: 0.9, filter: 'brightness(4)' }], { duration: 300 });
}

export async function lifelink(damaged: Element, life: HTMLElement): Promise<void> {
  const from = centre(damaged);
  const to = centre(life);
  const flights: Promise<void>[] = [];
  for (let i = 0; i < 7; i++) {
    const side = (i % 2 ? 1 : -1) * (30 + i * 9);
    flights.push(fly(bit('orb', from, 16, 16, '#ffe9a0'), [
      { translate: '0 0', scale: 0.4, opacity: 0 },
      { translate: `${(to.x - from.x) / 2 + side}px ${(to.y - from.y) / 2 - 70}px`, scale: 1.2, opacity: 1, offset: 0.5 },
      { translate: `${to.x - from.x}px ${to.y - from.y}px`, scale: 0.6, opacity: 0.9 },
    ], { duration: 620, delay: i * 55, easing: 'ease-in-out' }));
  }
  await Promise.all(flights);
  void ring(to, '#8dff9a', to.h * 2);
  await run(life, [{ scale: 1, color: 'inherit' }, { scale: 1.6, color: '#8dff9a', textShadow: '0 0 14px #ffd86b', offset: 0.35 }, { scale: 1 }], { duration: 520 });
}

export async function trample(source: HTMLElement, blocker: HTMLElement | null, player: HTMLElement): Promise<void> {
  if (blocker) {
    void wait(190).then(() => {
      burst(centre(blocker), '#ffd9a0', 14, 75, 8);
      void run(blocker, [{ translate: '0 0', rotate: '0deg' }, { translate: '46px 14px', rotate: '28deg', offset: 0.35 }, { translate: '0 0', rotate: '0deg' }], { duration: 750, easing: 'ease-out' });
    });
  }
  await lunge(source, player, {
    ms: 600,
    share: 0.92,
    trail: '#ffb45c',
    onHit: () => {
      screenShake();
      void ring(centre(player), '#ffb36b', 130);
      burst(centre(player), '#ffd9a0', 16, 90, 8);
    },
  });
}

export async function vigilance(source: HTMLElement, target: Element): Promise<void> {
  await lunge(source, target, { ms: 380, upright: true });
  const c = centre(source);
  await ring(c, '#ffe9a8', c.w * 1.6, 420);
}

export async function protection(card: HTMLElement, from: Element, color: string | undefined): Promise<void> {
  const tint = tintOf(color);
  const c = centre(card);
  await arrow(from, card, tint);
  const a = centre(from);
  const edge = { x: c.x + Math.sign(a.x - c.x) * c.w * 0.55, y: c.y };
  void ring(c, tint, c.w * 1.5);
  burst(edge, tint, 14, 55, 9);
  await run(card, [{ filter: `drop-shadow(0 0 16px ${tint})` }, { filter: 'none' }], { duration: 550 });
}

export async function banding(band: HTMLElement[], target: Element): Promise<void> {
  const links = band.slice(1).map((el, i) => {
    const a = centre(band[i]!);
    const b = centre(el);
    return bit('link', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.abs(b.x - a.x), 12);
  });
  for (const link of links) void run(link, [{ scale: '0 1' }, { scale: '1 1' }], { duration: 220, fill: 'forwards' });
  await wait(320);
  // One formation: every member moves by the same amount.
  const lead = band[Math.floor(band.length / 2)]!;
  const step = delta(lead, target, 0.6);
  const frames = [{ translate: '0 0' }, { translate: px(step), offset: 0.5 }, { translate: '0 0' }];
  await Promise.all([...band, ...links].map((el) => run(el, frames, { duration: 620, easing: 'ease-in-out' })));
  for (const link of links) link.remove();
}

/** Blockers that may not block: they flinch and gray out for a moment. */
async function lockOut(blockers: HTMLElement[]): Promise<void> {
  await Promise.all(blockers.map((el) => run(el, [
    { translate: '0 0', filter: 'none' },
    { translate: '0 -9px', filter: 'grayscale(1) brightness(.5)', offset: 0.2 },
    { translate: '0 0', filter: 'grayscale(1) brightness(.5)', offset: 0.85 },
    { filter: 'none' },
  ], { duration: 1300 })));
}

export async function fear(source: HTMLElement, ineligible: HTMLElement[]): Promise<void> {
  const c = centre(source);
  for (let i = 0; i < 3; i++) void wait(i * 170).then(() => ring(c, '#05030a', c.w * 3, 700));
  await wait(250);
  await lockOut(ineligible);
}

export async function intimidate(source: HTMLElement, ineligible: HTMLElement[], color: string | undefined): Promise<void> {
  const c = centre(source);
  const tint = tintOf(color);
  void ring(c, tint, c.w * 3.4, 750);
  burst(c, tint, 14, 90, 9);
  await wait(250);
  await lockOut(ineligible);
}

export async function landwalk(source: HTMLElement, target: Element, land: string | null): Promise<void> {
  const tint = terrainOf(land);
  const a = centre(source);
  const b = centre(target);
  const portal = (at: Point): Promise<void> => fly(bit('portal', at, a.w * 1.3, a.w * 0.6, tint), [{ scale: 0, opacity: 0 }, { scale: 1, opacity: 1, offset: 0.25 }, { scale: 1, opacity: 1, offset: 0.75 }, { scale: 0, opacity: 0 }], { duration: 750 });
  void portal({ x: a.x, y: a.y + a.h * 0.4 });
  source.classList.add('fx-moving');
  await run(source, [{ clipPath: 'inset(0 0 0 0)', translate: '0 0' }, { clipPath: 'inset(0 0 100% 0)', translate: `0 ${a.h}px` }], { duration: 380, fill: 'forwards' });
  const near = { x: a.x + (b.x - a.x) * 0.8, y: a.y + (b.y - a.y) * 0.8 };
  void portal({ x: near.x, y: near.y + a.h * 0.4 });
  const move = `${near.x - a.x}px ${near.y - a.y}px`;
  await run(source, [{ clipPath: 'inset(0 0 100% 0)', translate: `${near.x - a.x}px ${near.y - a.y + a.h}px` }, { clipPath: 'inset(0 0 0 0)', translate: move }], { duration: 380, fill: 'forwards' });
  burst(near, tint, 12, 60, 9);
  await wait(300);
  await run(source, [{ translate: move }, { translate: '0 0' }], { duration: 320, fill: 'forwards' });
  for (const animation of source.getAnimations()) if (animation.effect?.getTiming().fill === 'forwards') animation.cancel();
  source.classList.remove('fx-moving');
}

export async function shroud(card: HTMLElement, from: Element): Promise<void> {
  await arrow(from, card, '#d8cff0');
  const c = centre(card);
  const a = centre(from);
  const edge = { x: c.x + Math.sign(a.x - c.x) * c.w * 0.55, y: c.y };
  // No bounce: the arrow's tip simply turns to mist.
  for (let i = 0; i < 9; i++) {
    void fly(bit('mist', edge, 9, 9), [{ translate: '0 0', opacity: 1 }, { translate: `${((i % 3) - 1) * 40}px ${-20 - i * 6}px`, opacity: 0, rotate: '180deg', scale: 0.4 }], { duration: 800, delay: i * 40, easing: 'ease-out' });
  }
  await wait(900);
}

/** An aura arrives: chains shoot out from it and wrap the card it enchants. */
export async function enchantAttach(aura: Element, host: HTMLElement): Promise<void> {
  const a = centre(aura);
  const b = centre(host);
  const chains = [-0.35, 0.35].map((dy) => {
    const to = { x: b.x, y: b.y + dy * b.h };
    const length = Math.hypot(to.x - a.x, to.y - a.y);
    const line = bit('chain', { x: a.x + length / 2, y: a.y }, length, 9);
    line.style.transformOrigin = '0 50%';
    line.style.transform = `rotate(${Math.atan2(to.y - a.y, to.x - a.x)}rad)`;
    return line;
  });
  await Promise.all(chains.map((t) => run(t, [{ clipPath: 'inset(-8px 100% -8px 0)' }, { clipPath: 'inset(-8px 0 -8px 0)' }], { duration: 320, fill: 'forwards' })));
  void ring(b, '#c79bff', b.w * 1.5);
  await Promise.all(chains.map((t) => fly(t, [{ opacity: 1 }, { opacity: 0 }], { duration: 450, delay: 200 })));
}

/** The enchanted card left: the tether snaps and the aura slides away. */
export async function enchantSnap(host: Element, aura?: HTMLElement, graveyard?: Element): Promise<void> {
  const c = centre(host);
  sound('snap');
  burst(c, '#e2c4ff', 18, 85, 7);
  if (aura && graveyard) {
    const d = delta(aura, graveyard, 1);
    await run(aura, [{ translate: '0 0', opacity: 1 }, { translate: px(d), opacity: 0.2, scale: 0.6 }], { duration: 650, easing: 'ease-in' });
  }
}

/** A number that rises off a card: what a counter just did to it. */
function count(card: Element, text: string, color: string): Promise<void> {
  const c = centre(card);
  const el = bit('count', c, 70, 24, color);
  el.textContent = text;
  return fly(el, [{ translate: '0 8px', scale: 0.5, opacity: 0 }, { translate: '0 -8px', scale: 1.3, opacity: 1, offset: 0.3 }, { translate: '0 -34px', scale: 1, opacity: 0 }], { duration: 1100 });
}

/** Siphon: draws from what it damaged. A player gives no -1/-1 counter. */
export async function siphon(source: HTMLElement, victim: Element, creature: boolean): Promise<void> {
  const from = centre(victim);
  const to = centre(source);
  const flights: Promise<void>[] = [];
  for (let i = 0; i < 9; i++) {
    const side = ((i % 3) - 1) * 46;
    flights.push(fly(bit('orb', from, 13, 13, i % 2 ? '#8a4dff' : '#42e8c0'), [
      { translate: '0 0', opacity: 0 },
      { translate: `${(to.x - from.x) / 2 + side}px ${(to.y - from.y) / 2 - side}px`, opacity: 1, offset: 0.45 },
      { translate: `${to.x - from.x}px ${to.y - from.y}px`, opacity: 0.8, scale: 0.5 },
    ], { duration: 560, delay: i * 45, easing: 'ease-in' }));
  }
  if (creature) {
    void count(victim, '-1/-1', '#ff8095');
    void run(victim, [{ scale: 1, filter: 'none' }, { scale: 0.88, filter: 'saturate(.2) brightness(.7)', offset: 0.4 }, { scale: 1, filter: 'none' }], { duration: 800 });
  }
  await Promise.all(flights);
  void ring(to, '#42e8c0', to.w * 1.5, 450);
  void run(source, [{ scale: 1 }, { scale: 1.14, offset: 0.35 }, { scale: 1 }], { duration: 420 });
  await count(source, '+1/+1', '#7dffb0');
}
