// Gravy Downs: the races, on a great screen on the wall. Back a horse, and everyone near sees it run.
import * as THREE from 'three';
import { HORSES, HORSE_MOST, horseBet, horsePays } from '@proxytable/shared';
import { act, onProfile, profile } from '../../../progress/profile.js';
import { button, make } from '../../../progress/ui.js';
import { testRefill } from '../../refill.js';
import { betRow, n } from '../../room.js';
import { bell, crowd, deny, jingle, womp } from '../../sound.js';
import { CHROME, DARK, GOLD, WOOD, glow, paint, type Kit } from '../kit.js';
import { isNumbers, live, type Offer } from '../play.js';
import { DONE_S, POST_S, gallop } from './horseRace.js';
import { TAU, bulbs, caption, clamp, glassOn, marquee } from './shell.js';

const W = 1600;
const H = 800;
/** Dots from the gate to the post. */
const LONG = 7600;
/** The race on show: its number, who wins, how long it has run, whom the player backs and for how much. */
interface Look { race: number[] }

export function horses(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  const w = 5.6;
  const h = (w * H) / W;
  const Y = 2.75;
  kit.box(w + 0.34, h + 0.34, 0.14, GOLD, 0, Y, -0.3);
  kit.box(w + 0.16, h + 0.16, 0.16, DARK, 0, Y, -0.28);
  marquee(kit, 'GRAVY DOWNS', '#5cf08a', 4.2, 0.7, 0, Y + h / 2 + 0.62, -0.18);
  bulbs(kit, [-w / 2, Y + h / 2 + 0.2, -0.2], [w / 2, Y + h / 2 + 0.2, -0.2], 37, 0.03);
  bulbs(kit, [-w / 2, Y - h / 2 - 0.2, -0.2], [w / 2, Y - h / 2 - 0.2, -0.2], 37, 0.03);
  // The rail you lean on, with the betting slips.
  kit.box(w, 0.08, 0.34, WOOD, 0, 1.02, 0.3);
  kit.box(w + 0.04, 0.03, 0.38, GOLD, 0, 0.97, 0.3);
  for (const x of [-2.6, -0.9, 0.9, 2.6]) kit.cylinder(0.05, 0.07, 0.97, GOLD, x, 0.48, 0.3, 14);
  HORSES.forEach((horse, i) => {
    kit.box(0.16, 0.012, 0.22, paint(horse.silk, 0.6), -1.4 + i * 0.4, 1.066, 0.3).rotation.y = (i % 3) * 0.2 - 0.2;
  });
  kit.box(0.5, 0.36, 0.2, paint('#1d3a2a', 0.5), 2.2, 1.24, 0.26);
  kit.box(0.4, 0.05, 0.02, glow('#5cf08a', 1.6), 2.2, 1.28, 0.365);
  kit.cylinder(0.02, 0.02, 0.2, CHROME, 2.4, 1.5, 0.26, 8);
  const glass = glassOn(group, W, H, w, 0, Y, -0.195);
  live(glass.mesh);

  let race: number[] | null = null;
  let clock = 0;
  let t = 0;

  function runner(g: CanvasRenderingContext2D, i: number, x: number, y: number, size: number, stride: number): void {
    const { coat, silk } = HORSES[i]!;
    g.save();
    g.translate(x, y + Math.sin(stride) * 5 * size);
    g.scale(size, size);
    g.rotate(Math.sin(stride + 0.6) * 0.045);
    g.lineCap = g.lineJoin = 'round';
    const leg = (px: number, py: number, phase: number, dark: boolean, hind: boolean): void => {
      const a = Math.sin(stride + phase) * 0.95 + (hind ? 0.1 : -0.1);
      const kneeX = px + Math.sin(a) * 34;
      const kneeY = py + Math.cos(a) * 34;
      const b = a + (hind ? -1 : 1) * -(0.45 + Math.max(0, Math.cos(stride + phase)) * 1.15) * (hind ? -1 : 1);
      g.strokeStyle = coat;
      g.lineWidth = 15;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(kneeX, kneeY);
      g.stroke();
      g.lineWidth = 8;
      g.beginPath();
      g.moveTo(kneeX, kneeY);
      g.lineTo(kneeX + Math.sin(b) * 34, kneeY + Math.cos(b) * 34);
      g.stroke();
      g.fillStyle = '#15100c';
      g.beginPath();
      g.arc(kneeX + Math.sin(b) * 36, kneeY + Math.cos(b) * 36, 6, 0, TAU);
      g.fill();
      if (!dark) return;
      g.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      g.lineWidth = 15;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(kneeX, kneeY);
      g.stroke();
    };
    leg(-46, 16, 2.6, true, true);
    leg(48, 16, 0.5, true, false);
    // The tail streams out behind.
    g.strokeStyle = '#1b120d';
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(-72, -14);
    g.quadraticCurveTo(-108, -26 + Math.sin(stride) * 7, -138, 2 + Math.sin(stride + 1) * 12);
    g.stroke();
    const skin = g.createLinearGradient(0, -36, 0, 36);
    skin.addColorStop(0, coat);
    skin.addColorStop(1, '#120b08');
    g.fillStyle = skin;
    g.beginPath();
    g.ellipse(-2, -2, 76, 31, 0, 0, TAU);
    g.fill();
    const nod = Math.sin(stride + 1) * 7;
    g.beginPath();
    g.moveTo(34, -24);
    g.quadraticCurveTo(66, -58, 96, -74 + nod);
    g.lineTo(108, -56 + nod);
    g.quadraticCurveTo(86, -20, 66, 14);
    g.fill();
    g.beginPath();
    g.moveTo(88, -82 + nod);
    g.lineTo(98, -98 + nod);
    g.lineTo(104, -80 + nod);
    g.lineTo(144, -56 + nod);
    g.quadraticCurveTo(148, -42 + nod, 134, -42 + nod);
    g.lineTo(98, -52 + nod);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(110, -70 + nod, 4, 0, TAU);
    g.fill();
    g.strokeStyle = '#1b120d';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(40, -36);
    g.quadraticCurveTo(66, -72, 92, -86 + nod);
    g.stroke();
    leg(-54, 14, 3.2, false, true);
    leg(54, 14, 0, false, false);
    // The cloth with the number, and the jockey crouched over it.
    g.fillStyle = silk;
    g.fillRect(-22, -31, 40, 34);
    caption(g, String(i + 1), -2, -13, 25, '#ffffff');
    g.strokeStyle = '#f4f0e6';
    g.lineWidth = 13;
    g.beginPath();
    g.moveTo(-14, -48);
    g.lineTo(14, -32);
    g.lineTo(4, -12);
    g.stroke();
    g.strokeStyle = silk;
    g.lineWidth = 25;
    g.beginPath();
    g.moveTo(-10, -54);
    g.lineTo(22, -72);
    g.stroke();
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(24, -68);
    g.lineTo(52, -54 + nod * 0.5);
    g.stroke();
    g.fillStyle = '#e8b48a';
    g.beginPath();
    g.arc(40, -84, 11, 0, TAU);
    g.fill();
    g.fillStyle = silk;
    g.beginPath();
    g.arc(38, -88, 14, Math.PI * 0.95, Math.PI * 2.05);
    g.fill();
    g.fillRect(46, -89, 12, 4);
    g.restore();
  }

  const stands: HTMLCanvasElement[] = [];
  function stand(way: number): HTMLCanvasElement {
    if (stands[way]) return stands[way];
    const it = stands[way] = document.createElement('canvas');
    it.width = 540;
    it.height = 190;
    const g = it.getContext('2d')!;
    g.translate(30, -70);
    g.fillStyle = '#f2ead8';
    g.fillRect(0, 108, 480, 150);
    g.fillStyle = '#b3223a';
    g.beginPath();
    g.moveTo(-24, 112);
    g.lineTo(40, 74);
    g.lineTo(440, 74);
    g.lineTo(504, 112);
    g.fill();
    for (let k = 0; k < 108; k++) {
      const up = way && (k * 7 + way) % 2 ? 5 : 0;
      g.fillStyle = `hsl(${(k * 47) % 360} 62% 52%)`;
      g.fillRect(12 + (k % 27) * 17, 140 + Math.floor(k / 27) * 28 - up, 11, 15);
      g.fillStyle = ['#f0c8a0', '#8a5a3c', '#dca57a'][k % 3]!;
      g.fillRect(14 + (k % 27) * 17, 131 + Math.floor(k / 27) * 28 - up, 7, 8);
    }
    return it;
  }

  function turf(g: CanvasRenderingContext2D, scroll: number): void {
    const sky = g.createLinearGradient(0, 0, 0, 260);
    sky.addColorStop(0, '#4aa3e8');
    sky.addColorStop(1, '#d8f0ff');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, 260);
    g.fillStyle = '#5f9a5a';
    g.beginPath();
    g.moveTo(0, 260);
    for (let x = 0; x <= W; x += 40) g.lineTo(x, 196 - Math.sin((x + scroll * 0.12) * 0.006) * 28 - Math.sin((x + scroll * 0.12) * 0.017) * 10);
    g.lineTo(W, 260);
    g.fill();
    // The stand and its crowd, who jump by turns.
    const jumping = race && clock > 0 ? 1 + (Math.floor(t * 7) % 2) : 0;
    for (let i = -1; i < 4; i++) {
      const x = i * 620 - ((scroll * 0.35) % 620);
      if (x < W) g.drawImage(stand(jumping), x - 30, 70);
    }
    const grass = g.createLinearGradient(0, 250, 0, H);
    grass.addColorStop(0, '#3f9a4a');
    grass.addColorStop(1, '#237a35');
    g.fillStyle = grass;
    g.fillRect(0, 250, W, H - 250);
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    for (let x = -((scroll) % 240) - 240; x < W + 240; x += 240) {
      g.beginPath();
      g.moveTo(x + 60, 290);
      g.lineTo(x + 180, 290);
      g.lineTo(x + 130, H);
      g.lineTo(x - 30, H);
      g.fill();
    }
    g.fillStyle = '#ffffff';
    g.fillRect(0, 272, W, 7);
    for (let x = -(scroll % 120); x < W; x += 120) g.fillRect(x, 272, 7, 34);
  }

  function odds(g: CanvasRenderingContext2D, mine: number): void {
    turf(g, t * 40);
    g.fillStyle = 'rgba(6, 24, 14, 0.86)';
    g.fillRect(70, 40, W - 140, H - 80);
    caption(g, 'TODAY AT GRAVY DOWNS', W / 2, 92, 54, '#ffe58a');
    HORSES.forEach((horse, i) => {
      const x = 110 + Math.floor(i / 4) * 700;
      const y = 200 + (i % 4) * 145;
      g.fillStyle = i === mine ? 'rgba(255, 210, 63, 0.28)' : 'rgba(255, 255, 255, 0.06)';
      g.fillRect(x, y - 58, 680, 126);
      runner(g, i, x + 118, y + 8, 0.72, t * 5 + i);
      caption(g, horse.name, x + 240, y - 18, 40, '#ffffff', 'left');
      caption(g, `pays ${horsePays(i)}×`, x + 240, y + 32, 34, '#7dffb0', 'left');
    });
  }

  function run(g: CanvasRenderingContext2D): void {
    const [seed, winner, , mine] = race as [number, number, number, number, number];
    const at = gallop(seed, winner, clock);
    const lead = Math.min(1.04, Math.max(...at));
    const eye = clamp(lead * LONG - W * 0.7, -260, LONG - W * 0.62);
    turf(g, eye + 400);
    // The post.
    const post = LONG - eye;
    if (post < W + 200) for (let y = 0; y < 16; y++) for (let k = 0; k < 2; k++) {
      g.fillStyle = (y + k) % 2 ? '#ffffff' : '#16161c';
      g.fillRect(post + k * 16 - y * 3, 284 + y * 32, 16, 32);
    }
    HORSES.forEach((_, i) => {
      const x = at[i]! * LONG - eye - 140;
      const y = 340 + i * 54;
      g.fillStyle = 'rgba(0, 0, 0, 0.25)';
      g.beginPath();
      g.ellipse(x, y + 62, 92, 11, 0, 0, TAU);
      g.fill();
      runner(g, i, x, y, 0.8 + i * 0.035, clock > 0 ? clock * 17 + i * 1.3 : 0.4);
      if (i === mine) caption(g, '▼', x, y - 122 - Math.abs(Math.sin(t * 5)) * 10, 40, '#ffd23f');
    });
    const order = at.map((far, i) => ({ far, i })).sort((a, b) => b.far - a.far);
    g.fillStyle = 'rgba(6, 24, 14, 0.8)';
    g.fillRect(18, 18, 372, 212);
    order.slice(0, 5).forEach(({ i }, k) => caption(g, `${k + 1}  ${HORSES[i]!.name}`, 36, 46 + k * 39, 28, i === mine ? '#ffd23f' : '#ffffff', 'left'));
    if (clock < 0) caption(g, 'AND THEY ARE OFF…', W / 2, 150, 84, '#ffe58a');
    if (clock > POST_S + 0.3) {
      caption(g, `${HORSES[winner]!.name.toUpperCase()} WINS!`, W / 2, 300, 96, '#ffd23f');
      caption(g, `pays ${horsePays(winner)}×`, W / 2, 390, 56, '#7dffb0');
    }
  }

  let backed = -1;
  offer({
    show(raw) {
      const it = (raw as Partial<Look> | null)?.race;
      if (!isNumbers(it, 4) || !HORSES[it[1]!]) return void (race = null);
      // The same race goes on by its own clock.
      if (race?.[0] === it[0] && Math.abs(clock - it[2]!) < 0.6) return;
      race = it;
      clock = it[2]!;
    },
    move(dt, away) {
      t += dt;
      if (race) clock += dt;
      glass.paint(dt, away, (g) => (race ? run(g) : odds(g, backed)));
    },
    sit(host) {
      const panel = make('div', 'cs-arcade');
      const box = make('div', 'cs-arcade-box cs-horses');
      panel.append(box);
      const said = make('p', 'cs-arcade-how');
      said.setAttribute('aria-live', 'polite');
      const bets = betRow(() => {
        amount.value = String(bets.bet);
        draw();
      });
      // Any other bet is typed in.
      const amount = make('input');
      amount.type = 'number';
      amount.min = amount.step = '1';
      amount.max = String(HORSE_MOST);
      amount.value = String(bets.bet);
      amount.addEventListener('input', () => {
        if (Number(amount.value) > HORSE_MOST) amount.value = String(HORSE_MOST);
        draw();
      });
      const field = make('label', 'cs-field');
      field.append(make('span', 'cs-label', 'OR YOUR OWN'), amount, make('small', '', `up to ${n(HORSE_MOST)}`));
      bets.element.append(field);
      const betNow = (): number => Number(amount.value);
      let horse = 0;
      let busy = false;
      let hidden = 0;
      let told = 0;
      let mine: { win: number; bet: number; winner: number; done: boolean } | null = null;
      let gone = false;
      backed = horse;
      said.textContent = 'Pick a horse and a bet. The likelier it is to win, the less it pays.';
      const row = make('div', 'cs-horse-row');
      const picks = HORSES.map((it, i) => {
        const b = button('st-btn cs-horse', '', () => {
          horse = backed = i;
          draw();
        });
        b.style.setProperty('--silk', it.silk);
        b.append(make('b', '', `${i + 1}. ${it.name}`), make('span', '', `${horsePays(i)}×`));
        row.append(b);
        return b;
      });
      const go = button('cs-spin cs-arcade-go', 'And they’re off!', () => void start());
      const purse = make('small');
      box.append(said, row, bets.element, go, purse, ...testRefill());
      function draw(): void {
        const running = busy || (!!mine && !mine.done);
        box.classList.toggle('running', running);
        picks.forEach((b, i) => {
          b.setAttribute('aria-pressed', String(i === horse));
          b.disabled = running;
        });
        bets.draw(betNow());
        go.disabled = running || !horseBet(betNow());
        purse.textContent = `${n(profile().rolls - hidden)} Pizza Rolls · a win pays ${n(Math.floor((horseBet(betNow()) ? betNow() : 0) * horsePays(horse)))}`;
      }
      async function start(): Promise<void> {
        if (busy) return;
        busy = true;
        const bet = betNow();
        // Known before the race is run, but kept quiet until the post.
        const came = await act({ k: 'horses', bet, horse });
        busy = false;
        if (gone) return;
        if (!came.ok || !came.horses) {
          said.textContent = came.reason ?? 'That did not go through.';
          deny();
          return draw();
        }
        const { winner, win } = came.horses;
        hidden = win;
        mine = { win, bet, winner, done: false };
        said.textContent = `${n(bet)} on ${HORSES[horse]!.name}. Come on!`;
        host.show({ race: [Math.floor(Math.random() * 1e6), winner, -1.4, horse] } satisfies Look);
        told = 1;
        bell();
        host.purse();
        draw();
      }
      const off = onProfile(draw);
      draw();
      host.show({});
      return {
        panel,
        view: () => {
          const high = Math.max((h * 1.08) / (1 - host.below()), (w * 1.06) / host.aspect());
          const to = new THREE.Vector3(0, Y - (host.below() / 2) * high, -0.19);
          return { from: to.clone().setZ(high / 2 / Math.tan(Math.PI / 8)), to };
        },
        stand: () => ({ x: 0, z: 1.1, yaw: 0 }),
        hidden: () => hidden,
        move(dt) {
          if (!mine || !race) return;
          told -= dt;
          if (told <= 0 && clock < DONE_S) {
            told = 1;
            host.show({ race: [race[0]!, race[1]!, Math.round(clock * 100) / 100, race[3]!] });
          }
          if (!mine.done && clock > POST_S + 0.2) {
            mine.done = true;
            hidden = 0;
            crowd();
            const name = HORSES[mine.winner]!.name;
            said.textContent = mine.win ? `${name} wins! You get ${n(mine.win)} Pizza Rolls.` : `${name} wins. Better luck next race.`;
            if (mine.win) jingle(mine.win >= mine.bet * 8);
            else womp();
            host.purse();
            draw();
          }
          if (clock > DONE_S + 3 && mine.done) {
            mine = null;
            race = null;
            host.show({});
          }
        },
        close() {
          gone = true;
          backed = -1;
          off();
        },
      };
    },
  });
  return () => {};
}
