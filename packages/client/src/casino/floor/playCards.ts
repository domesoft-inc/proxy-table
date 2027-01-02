// The two card tables: blackjack, for one or for four friends round the felt, and higher or lower.
import * as THREE from 'three';
import { openBlackjack, type BlackjackLook } from '../blackjack.js';
import { openHiLo, type HiLoLook } from '../hilo.js';
import { cardFace3d, cardRow, isCard, readCards } from './cards.js';
import { flat } from './flat.js';
import { paint, make3d } from './kit.js';
import { label } from './label.js';
import { corners, frame, live, type Offer } from './play.js';

const TOP = 1.008;
/** Where each seat is round the dealer, in radians. */
export const SEATS = [-1.05, -0.38, 0.38, 1.05];
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const word = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 40) : '');

export function blackjackStand(group: THREE.Group, decor: THREE.Object3D, offer: Offer): void {
  const spot = (x: number, z: number, turn: number): THREE.Group => {
    const at = new THREE.Group();
    at.position.set(x, TOP, z);
    at.rotation.y = turn;
    group.add(at);
    return at;
  };
  const words = (to: THREE.Object3D, w: number, z: number) => {
    const l = label(to, w, 0.13);
    l.mesh.rotation.x = -0.95;
    l.mesh.position.set(0, 0.07, z);
    return l;
  };
  const house = spot(0, -0.42, 0);
  const shoe = new THREE.Vector3(-1.3, 0.2, -0.1);
  const dealer = { cards: cardRow(house, 8, 0.15, shoe), total: words(house, 0.2, 0.02) };
  dealer.total.mesh.position.x = -0.62;
  const colours = ['#c3122f', '#2a63d6', '#1d8f4d', '#1a1a22'];
  const hands = SEATS.map((a) => {
    const at = spot(Math.sin(a) * 1.5, -0.75 + Math.cos(a) * 1.5, a);
    const kit = make3d(at);
    const chips = Array.from({ length: 12 }, (_, i) => live(kit.cylinder(0.055, 0.055, 0.017, i % 3 ? paint(colours[Math.floor(i / 3)]!, 0.4, 0) : paint('#fff6e0', 0.5, 0), 0.02 * Math.sin(i * 7), 0.01 + i * 0.0175, -0.29, 18)));
    return { cards: cardRow(at, 10, 0.12, new THREE.Vector3(-0.4, 0.2, -1.2)), chips, name: words(at, 0.62, 0.29) };
  });
  let look: BlackjackLook | null = null;
  /** At a friends' table, where the seat is yours. */
  let together = false;
  const stool = (seat: number) => {
    const a = SEATS[seat]!;
    return { x: Math.sin(a) * 2.62, z: -0.75 + Math.cos(a) * 2.57, yaw: a };
  };
  const dress = (): void => {
    decor.visible = !look;
    dealer.cards.show(look ? [...look.dealer, ...Array.from({ length: look.back }, () => null)] : []);
    dealer.total.say(look?.house ? String(look.house) : '');
    hands.forEach((hand, seat) => {
      const it = look?.hands.find((h) => h.seat === seat);
      hand.cards.show(it?.cards ?? []);
      hand.chips.forEach((chip, i) => void (chip.visible = !!it?.bet && i < Math.min(12, 1 + Math.floor(Math.log2(it.bet)))));
      const said = it ? [it.name, it.total || '', it.words].filter(Boolean).join(' · ') : '';
      hand.name.say(said, it?.turn ? '#7dff9a' : '#ffe58a');
    });
  };
  dress();
  decor.visible = true;
  offer({
    show(raw) {
      const it = raw as Partial<BlackjackLook> | null;
      together = typeof (raw as { table?: unknown } | null)?.table === 'string';
      look = it && Array.isArray(it.hands) ? {
        seat: Math.max(0, Math.min(3, Math.floor(num(it.seat)))),
        dealer: readCards(it.dealer, 8), back: Math.max(0, Math.min(2, Math.floor(num(it.back)))), house: num(it.house),
        hands: it.hands.slice(0, 4).map((h) => ({ seat: num(h?.seat), cards: readCards(h?.cards, 10), bet: num(h?.bet), total: num(h?.total), name: word(h?.name), words: word(h?.words), turn: !!h?.turn })),
      } : null;
      dress();
    },
    move(dt) {
      if (!look) return;
      dealer.cards.move(dt);
      for (const hand of hands) hand.cards.move(dt);
    },
    sit: (host) => flat(host, openBlackjack, () => ({
      view() {
        const a = SEATS[look?.seat ?? 1]!;
        // Your own hand and the dealer's; everyone's at a friends' table.
        const seats = (look?.hands.length ?? 0) > 1 ? look!.hands.map((h) => SEATS[h.seat] ?? a) : [a];
        const mine = seats.flatMap((b) => corners(Math.sin(b) * 1.55 - 0.45, Math.sin(b) * 1.55 + 0.45, TOP, TOP + 0.1, -0.75 + Math.cos(b) * 1.55 - 0.25, -0.75 + Math.cos(b) * 1.55 + 0.35));
        return frame([...mine, ...corners(-0.5, 0.5, TOP, TOP + 0.1, -0.65, -0.1)], new THREE.Vector3(Math.sin(a) * 0.6, 1.05, Math.cos(a)), host.aspect(), host.below());
      },
      stand: () => ({ ...stool(look?.seat ?? 1), own: together }),
      // Each who plays alone has the same seat in their own game, and a stool of their own here.
      spare: [0, 1, 2, 3].map(stool),
    })),
  });
}

/** `pair` is the great card over the table, `turning` whether it turns by itself. */
export function hiloStand(group: THREE.Group, o: { pair: THREE.Group; front: THREE.Mesh; up: THREE.Mesh; low: THREE.Mesh; decor: THREE.Object3D; idle(on: boolean): void }, offer: Offer): void {
  const own = o.front.material;
  const trail = new THREE.Group();
  trail.position.set(0, 1.02, 0.75);
  group.add(trail);
  const seen = cardRow(trail, 9, 0.2, new THREE.Vector3(0, 0.9, -0.7));
  const pot = label(group, 1.3, 0.24);
  pot.mesh.position.set(0, 1.14, 0.25);
  const pays = [label(group, 0.52, 0.2), label(group, 0.52, 0.2)];
  pays.forEach((l, i) => l.mesh.position.set(i ? 1 : -1, 1.42, 0.05));
  let look: HiLoLook | null = null;
  /** 1 when a new card has just come, and the great card goes round once. */
  let turn = 0;
  let next: THREE.Material | null = null;
  offer({
    show(raw) {
      const it = raw as Partial<HiLoLook> | null;
      const before = look;
      look = it && (it.card === null || isCard(it.card)) ? { card: it.card, trail: readCards(it.trail, 200).slice(-9), pot: word(it.pot), up: num(it.up), low: num(it.low) } : null;
      o.idle(!look);
      o.decor.visible = !look;
      seen.show(look?.trail ?? []);
      pot.say(look?.pot ?? '');
      pays[0]!.say(look?.up ? `${look.up.toFixed(2)}×` : '', '#7dff9a');
      pays[1]!.say(look?.low ? `${look.low.toFixed(2)}×` : '', '#ff9a8a');
      if (!look) {
        o.front.material = own;
        return;
      }
      if (!before || before.card !== look.card || before.trail.length !== look.trail.length) {
        next = cardFace3d(look.card);
        turn = 1;
      }
    },
    move(dt) {
      if (!look) return;
      seen.move(dt);
      turn = Math.max(0, turn - dt * 2);
      o.pair.rotation.y = turn * Math.PI * 2;
      if (turn < 0.75 && next) {
        o.front.material = next;
        next = null;
      }
    },
    sit: (host) => flat(host, openHiLo, (machine) => ({
      view: () => frame(corners(-1.3, 1.3, 1.02, 2.68, 0, 0.3), new THREE.Vector3(0, 0.3, 1), host.aspect(), host.below()),
      stand: () => ({ x: 0, z: 1.75, yaw: 0 }),
      move() {
        for (const arrow of [o.up, o.low]) arrow.scale.setScalar(host.on(arrow) ? 1.3 : 1);
      },
      press(e) {
        if (e.button !== 0) return;
        if (host.on(o.up) || host.on(pays[0]!.mesh)) machine.press?.(0, false);
        else if (host.on(o.low) || host.on(pays[1]!.mesh)) machine.press?.(1, false);
      },
    })),
  });
}
