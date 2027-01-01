// Video poker on its cabinet's screen: the pay table, and under it the five cards.
import * as THREE from 'three';
import { POKER_PAYS } from '@proxytable/shared';
import { RANKS, SUITS } from '../blackjackCards.js';
import { openPoker, type PokerLook } from '../poker.js';
import { isCard, readCards } from './cards.js';
import { flat } from './flat.js';
import { fitText } from './paint.js';
import { straightOn, type Stand } from './play.js';
import { screenOn } from './screen.js';

const W = 960;
const H = 640;
const CARD = { w: 164, h: 236, y: 372 };
const cardX = (i: number): number => 26 + i * 186;

function card(g: CanvasRenderingContext2D, value: number | null, x: number, y: number, held: boolean): void {
  g.fillStyle = value === null ? '#8d1430' : '#fffdf5';
  g.strokeStyle = held ? '#ffe45c' : '#1a1030';
  g.lineWidth = held ? 10 : 3;
  g.beginPath();
  g.roundRect(x, y, CARD.w, CARD.h, 16);
  g.fill();
  g.stroke();
  if (value === null) {
    g.strokeStyle = '#ffcf6b';
    g.lineWidth = 5;
    g.strokeRect(x + 16, y + 16, CARD.w - 32, CARD.h - 32);
    return;
  }
  const [suit, name] = SUITS[Math.floor(value / 13)]!;
  g.fillStyle = name === 'hearts' || name === 'diamonds' ? '#c8102e' : '#15161a';
  fitText(g, RANKS[value % 13]!, x + 40, y + 46, 66, 64);
  fitText(g, suit, x + CARD.w / 2, y + 150, 140, 130);
}

function paint(g: CanvasRenderingContext2D, look: PokerLook): boolean {
  g.fillStyle = '#0c1a5c';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#071038';
  g.fillRect(16, 12, W - 32, 304);
  // Two columns of what pays, the hand that lies there lit.
  POKER_PAYS.forEach(({ name, pays }, i) => {
    const x = i < 5 ? 34 : 498;
    const y = 18 + (i % 5) * 58;
    const lit = i === look.has;
    if (lit) {
      g.fillStyle = look.over ? '#ffd23f' : '#a3132c';
      g.fillRect(x - 10, y + 2, 448, 54);
    }
    g.fillStyle = lit && look.over ? '#1a0a08' : lit ? '#ffffff' : '#ffe58a';
    g.font = '800 34px "Segoe UI", system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText(name, x, y + 31);
    g.textAlign = 'right';
    g.fillText(String(pays * look.bet), x + 428, y + 31);
  });
  g.textAlign = 'center';
  g.fillStyle = look.win ? '#7dff9a' : '#ffffff';
  fitText(g, look.win ? `WIN ${look.win.toLocaleString('en-US')}` : look.over && look.cards.length ? 'GAME OVER' : look.cards.length ? '' : 'JACKS OR BETTER', W / 2, 344, 600, 40);
  for (let i = 0; i < 5; i++) {
    card(g, look.cards[i] ?? null, cardX(i), CARD.y, !!look.held[i]);
    if (!look.held[i]) continue;
    g.fillStyle = '#ffe45c';
    fitText(g, 'HELD', cardX(i) + CARD.w / 2, 350, 120, 40);
  }
  return false;
}

export function pokerStand(mesh: THREE.Mesh, w: number, h: number): Stand {
  const screen = screenOn<PokerLook>(mesh, W, H, paint);
  return {
    show(raw) {
      const it = raw as Partial<PokerLook> | null;
      const num = (v: unknown, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
      screen.show(it && Array.isArray(it.cards) && it.cards.every(isCard) ? {
        cards: readCards(it.cards, 5), held: Array.isArray(it.held) ? it.held.slice(0, 5).map(Boolean) : [], bet: num(it.bet, 0), has: num(it.has, -1), over: !!it.over, win: num(it.win, 0),
      } : null);
    },
    move: (dt, away) => screen.move(dt, away),
    sit: (host) => flat(host, openPoker, (machine) => ({
      view: () => straightOn(mesh, w, h, host.aspect(), host.below(), 1.12),
      stand: () => ({ x: 0, z: 1.05, yaw: 0 }),
      press(e) {
        const at = screen.under(host);
        if (e.button !== 0 || !at || at.y < CARD.y) return;
        const i = Math.floor((at.x - 26) / 186);
        if (i >= 0 && i < 5) machine.press?.(i, false);
      },
    })),
  };
}
