// Monopoly by the full rules: auctions, trades, mortgages, even building out of a limited stock of
// houses, jail, debts and bankruptcy; the usual house rules are options.
import { int, range, shuffle, who, whole, type Random, type TableGame } from './game.js';

/** `rent`: with no house, one to four, and a hotel. Groups 8 and 9 are the railroads and the utilities. */
export interface Lot { name: string; price?: number; group?: number; rent?: readonly number[]; house?: number; tax?: number; kind?: 'go' | 'jail' | 'parking' | 'police' | 'chance' | 'chest' }
const street = (name: string, group: number, price: number, house: number, ...rent: number[]): Lot => ({ name, group, price, house, rent });
const rail = (name: string): Lot => ({ name, group: 8, price: 200 });
const CHANCE: Lot = { name: 'Chance', kind: 'chance' };
const CHEST: Lot = { name: 'Community Chest', kind: 'chest' };
export const LOTS: readonly Lot[] = [
  { name: 'Go', kind: 'go' }, street('Mediterranean Avenue', 0, 60, 50, 2, 10, 30, 90, 160, 250), CHEST, street('Baltic Avenue', 0, 60, 50, 4, 20, 60, 180, 320, 450), { name: 'Income Tax', tax: 200 }, rail('Reading Railroad'),
  street('Oriental Avenue', 1, 100, 50, 6, 30, 90, 270, 400, 550), CHANCE, street('Vermont Avenue', 1, 100, 50, 6, 30, 90, 270, 400, 550), street('Connecticut Avenue', 1, 120, 50, 8, 40, 100, 300, 450, 600),
  { name: 'Jail', kind: 'jail' }, street('St. Charles Place', 2, 140, 100, 10, 50, 150, 450, 625, 750), { name: 'Electric Company', group: 9, price: 150 }, street('States Avenue', 2, 140, 100, 10, 50, 150, 450, 625, 750), street('Virginia Avenue', 2, 160, 100, 12, 60, 180, 500, 700, 900), rail('Pennsylvania Railroad'),
  street('St. James Place', 3, 180, 100, 14, 70, 200, 550, 750, 950), CHEST, street('Tennessee Avenue', 3, 180, 100, 14, 70, 200, 550, 750, 950), street('New York Avenue', 3, 200, 100, 16, 80, 220, 600, 800, 1000),
  { name: 'Free Parking', kind: 'parking' }, street('Kentucky Avenue', 4, 220, 150, 18, 90, 250, 700, 875, 1050), CHANCE, street('Indiana Avenue', 4, 220, 150, 18, 90, 250, 700, 875, 1050), street('Illinois Avenue', 4, 240, 150, 20, 100, 300, 750, 925, 1100), rail('B. & O. Railroad'),
  street('Atlantic Avenue', 5, 260, 150, 22, 110, 330, 800, 975, 1150), street('Ventnor Avenue', 5, 260, 150, 22, 110, 330, 800, 975, 1150), { name: 'Water Works', group: 9, price: 150 }, street('Marvin Gardens', 5, 280, 150, 24, 120, 360, 850, 1025, 1200),
  { name: 'Go to Jail', kind: 'police' }, street('Pacific Avenue', 6, 300, 200, 26, 130, 390, 900, 1100, 1275), street('North Carolina Avenue', 6, 300, 200, 26, 130, 390, 900, 1100, 1275), CHEST, street('Pennsylvania Avenue', 6, 320, 200, 28, 150, 450, 1000, 1200, 1400), rail('Short Line'),
  CHANCE, street('Park Place', 7, 350, 200, 35, 175, 500, 1100, 1300, 1500), { name: 'Luxury Tax', tax: 100 }, street('Boardwalk', 7, 400, 200, 50, 200, 600, 1400, 1700, 2000),
];
export const GROUPS: readonly number[][] = range(10).map((g) => range(40).filter((i) => LOTS[i]!.group === g));
export const LOT_COLOURS = ['#8a4a24', '#9fdcf5', '#d83a92', '#f08a1c', '#e02030', '#f7df1e', '#1fa050', '#1f4fb0', '#30303a', '#8fa0b0'] as const;
export const TOKENS = ['Top hat', 'Race car', 'Raccoon', 'Boot', 'Battleship', 'Pizza', 'Dice', 'Crown'] as const;

interface Card { text: string; to?: number; near?: 'rail' | 'utility'; back?: number; cash?: number; each?: number; jail?: boolean; free?: boolean; repairs?: readonly [number, number] }
const CHANCES: readonly Card[] = [
  { text: 'Head straight for Go. Collect $200.', to: 0 }, { text: 'Take a trip to Illinois Avenue.', to: 24 }, { text: 'Off to St. Charles Place.', to: 11 },
  { text: 'Go on to the nearest utility. If it is owned, pay ten times what you rolled.', near: 'utility' }, { text: 'Go on to the nearest railroad. If it is owned, pay double.', near: 'rail' }, { text: 'Your train is waiting: on to the nearest railroad. If it is owned, pay double.', near: 'rail' },
  { text: 'The bank pays you a dividend of $50.', cash: 50 }, { text: 'Get out of jail free. Keep this until you need it.', free: true }, { text: 'Go back three spaces.', back: 3 }, { text: 'Go to jail. No $200 on the way.', jail: true },
  { text: 'Repairs on everything you own: $25 a house, $100 a hotel.', repairs: [25, 100] }, { text: 'Caught speeding: pay $15.', cash: -15 }, { text: 'Catch the train at Reading Railroad.', to: 5 }, { text: 'A stroll along Boardwalk.', to: 39 },
  { text: 'You have been elected chair of the board. Pay each player $50.', each: -50 }, { text: 'Your building loan has matured: collect $150.', cash: 150 },
];
const CHESTS: readonly Card[] = [
  { text: 'Head straight for Go. Collect $200.', to: 0 }, { text: 'The bank made a mistake in your favour: collect $200.', cash: 200 }, { text: 'Doctor’s bill: pay $50.', cash: -50 }, { text: 'You sold some stock: collect $50.', cash: 50 },
  { text: 'Get out of jail free. Keep this until you need it.', free: true }, { text: 'Go to jail. No $200 on the way.', jail: true }, { text: 'Your holiday savings have matured: collect $100.', cash: 100 }, { text: 'A tax refund: collect $20.', cash: 20 },
  { text: 'It is your birthday! Collect $10 from every player.', each: 10 }, { text: 'Your life insurance pays out $100.', cash: 100 }, { text: 'Hospital bill: pay $100.', cash: -100 }, { text: 'School fees: pay $50.', cash: -50 },
  { text: 'A fee for your good advice: collect $25.', cash: 25 }, { text: 'Street repairs: $40 a house, $115 a hotel.', repairs: [40, 115] }, { text: 'Second prize in a beauty contest: collect $10.', cash: 10 }, { text: 'You inherit $100.', cash: 100 },
];

export interface Offer { cash: number; lots: number[]; cards: number }
export interface MonopolyState {
  cash: number[];
  at: number[];
  /** 0 is free; else one more than the rolls tried in jail. */
  jail: number[];
  /** Get out of jail free cards held: 0 chance, 1 community chest. */
  free: number[][];
  own: number[];
  /** 5 is a hotel. */
  houses: number[];
  owed: boolean[];
  out: boolean[];
  turn: number;
  phase: 'roll' | 'buy' | 'end';
  dice: [number, number];
  thrown: number;
  doubles: number;
  decks: [number[], number[]];
  card: { text: string; deck: 0 | 1; n: number } | null;
  auction: { lot: number; high: number; by: number | null; left: number[]; turn: number } | null;
  /** Lots of someone who went broke, still to be sold. */
  sale: number[];
  debts: { seat: number; to: number | null; amount: number }[];
  trade: { from: number; to: number; give: Offer; get: Offer } | null;
  /** How often each has offered a trade in this turn. */
  asked: number;
  refusedLots: string[];
  pot: number;
  rules: { pot: boolean; go: boolean; auction: boolean };
  rounds: number;
  most: number;
  log: string[];
  won: number | null;
}
export type MonopolyMove =
  | { do: 'roll' | 'pay' | 'card' | 'buy' | 'pass' | 'end' | 'settle' | 'broke' | 'accept' | 'decline' }
  | { do: 'bid'; amount: number } | { do: 'build' | 'sell' | 'mortgage' | 'redeem'; lot: number }
  | { do: 'offer'; to: number; give: Offer; get: Offer };

export const HOUSES = 32;
export const HOTELS = 12;
type Build = Pick<MonopolyState, 'own' | 'houses' | 'owed' | 'cash'>;
export const housesLeft = (s: Pick<MonopolyState, 'houses'>): number => HOUSES - s.houses.reduce((n, h) => n + (h < 5 ? h : 0), 0);
export const hotelsLeft = (s: Pick<MonopolyState, 'houses'>): number => HOTELS - s.houses.filter((h) => h === 5).length;
const whole3 = (s: Pick<MonopolyState, 'own'>, lot: number): boolean => s.own[lot]! >= 0 && GROUPS[LOTS[lot]!.group!]!.every((i) => s.own[i] === s.own[lot]);
export function rentOf(s: Pick<MonopolyState, 'own' | 'houses' | 'owed'>, lot: number, rolled: number): number {
  const { group, rent } = LOTS[lot]!;
  const has = GROUPS[group!]!.filter((i) => s.own[i] === s.own[lot]).length;
  if (group === 8) return 25 * 2 ** (has - 1);
  if (group === 9) return rolled * (has === 2 ? 10 : 4);
  const h = s.houses[lot]!;
  return h ? rent![h]! : rent![0]! * (whole3(s, lot) ? 2 : 1);
}
/** Why a house cannot be built there, or null. */
export function cannotBuild(s: Build, seat: number, lot: number): string | null {
  const it = LOTS[lot];
  if (!it?.house || s.own[lot] !== seat) return 'That is no street of yours.';
  const group = GROUPS[it.group!]!;
  if (!whole3(s, lot)) return 'You need every street of that colour.';
  if (group.some((i) => s.owed[i])) return 'A street of that colour is mortgaged.';
  const h = s.houses[lot]!;
  if (h === 5) return 'It has a hotel already.';
  if (group.some((i) => s.houses[i]! < h)) return 'Build evenly: another street comes first.';
  if (h === 4 ? !hotelsLeft(s) : !housesLeft(s)) return h === 4 ? 'The bank is out of hotels.' : 'The bank is out of houses.';
  return s.cash[seat]! < it.house ? 'You cannot afford it.' : null;
}
export function cannotSell(s: Build, seat: number, lot: number): string | null {
  if (s.own[lot] !== seat || !s.houses[lot]) return 'There is nothing to sell there.';
  if (GROUPS[LOTS[lot]!.group!]!.some((i) => s.houses[i]! > s.houses[lot]!)) return 'Sell evenly: another street comes first.';
  return null;
}
export function cannotMortgage(s: Build, seat: number, lot: number): string | null {
  if (s.own[lot] !== seat || s.owed[lot]) return 'That cannot be mortgaged.';
  return GROUPS[LOTS[lot]!.group!]!.some((i) => s.houses[i]) ? 'Sell the houses of that colour first.' : null;
}
export const redeemCost = (lot: number): number => Math.ceil((LOTS[lot]!.price! / 2) * 1.1);
const alive = (s: MonopolyState): number[] => range(s.cash.length).filter((i) => !s.out[i]);
const note = (s: MonopolyState, text: string): void => {
  s.log.push(text);
  s.log = s.log.slice(-40);
};
const nextOf = (s: MonopolyState, from: number, list = alive(s)): number => list.find((i) => i > from) ?? list[0]!;

/** Moves money; what cannot be paid at once becomes a debt to settle. To nobody is to the bank. */
function pay(s: MonopolyState, seat: number, to: number | null, amount: number): void {
  if (amount <= 0) return;
  if (s.cash[seat]! < amount) return void s.debts.push({ seat, to, amount });
  s.cash[seat]! -= amount;
  if (to !== null) s.cash[to]! += amount;
  else if (s.rules.pot) s.pot += amount;
}
function toJail(s: MonopolyState, seat: number): void {
  s.at[seat] = 10;
  s.jail[seat] = 1;
  s.doubles = 0;
  s.phase = 'end';
  note(s, `${who(seat)} goes to jail`);
}
function walkTo(s: MonopolyState, seat: number, to: number, random: Random, more?: 'rail' | 'utility'): void {
  if (to < s.at[seat]! || (to === 0 && s.at[seat] !== 0)) {
    const got = to === 0 && s.rules.go ? 400 : 200;
    s.cash[seat]! += got;
    note(s, `${who(seat)} passes Go: $${got}`);
  }
  s.at[seat] = to;
  land(s, seat, random, more);
}
function land(s: MonopolyState, seat: number, random: Random, more?: 'rail' | 'utility'): void {
  const at = s.at[seat]!;
  const lot = LOTS[at]!;
  const rolled = s.dice[0] + s.dice[1];
  s.phase = 'end';
  if (lot.kind === 'police') return toJail(s, seat);
  if (lot.tax) {
    note(s, `${who(seat)} pays ${lot.name}: $${lot.tax}`);
    return pay(s, seat, null, lot.tax);
  }
  if (lot.kind === 'parking' && s.rules.pot && s.pot) {
    s.cash[seat]! += s.pot;
    note(s, `${who(seat)} takes $${s.pot} from Free Parking`);
    s.pot = 0;
    return;
  }
  if (lot.kind === 'chance' || lot.kind === 'chest') return draw(s, seat, lot.kind === 'chance' ? 0 : 1, random);
  if (!lot.price) return;
  const owner = s.own[at]!;
  if (owner < 0) {
    s.phase = 'buy';
    return;
  }
  if (owner === seat || s.owed[at]) return;
  const rent = more === 'utility' ? rolled * 10 : rentOf(s, at, rolled) * (more === 'rail' ? 2 : 1);
  note(s, `${who(seat)} pays ${who(owner)} $${rent} for ${lot.name}`);
  pay(s, seat, owner, rent);
}
function draw(s: MonopolyState, seat: number, deck: 0 | 1, random: Random): void {
  const cards = deck ? CHESTS : CHANCES;
  if (!s.decks[deck].length) s.decks[deck] = shuffle(range(16).filter((i) => !cards[i]!.free || !s.free.some((f) => f.includes(deck))), random);
  const card = cards[s.decks[deck].pop()!]!;
  s.card = { text: card.text, deck, n: (s.card?.n ?? 0) + 1 };
  note(s, `${who(seat)}: ${card.text}`);
  if (card.free) s.free[seat]!.push(deck);
  if (card.cash) {
    if (card.cash > 0) s.cash[seat]! += card.cash;
    else pay(s, seat, null, -card.cash);
  }
  if (card.each) for (const other of alive(s)) if (other !== seat) {
    if (card.each > 0) pay(s, other, seat, card.each);
    else pay(s, seat, other, -card.each);
  }
  if (card.repairs) {
    const mine = range(40).filter((i) => s.own[i] === seat);
    pay(s, seat, null, mine.reduce((sum, i) => sum + (s.houses[i] === 5 ? card.repairs![1] : s.houses[i]! * card.repairs![0]), 0));
  }
  if (card.jail) return toJail(s, seat);
  if (card.to !== undefined) return walkTo(s, seat, card.to, random);
  if (card.back) {
    s.at[seat]! -= card.back;
    return land(s, seat, random);
  }
  if (card.near) {
    const group = GROUPS[card.near === 'rail' ? 8 : 9]!;
    return walkTo(s, seat, group.find((i) => i > s.at[seat]!) ?? group[0]!, random, card.near);
  }
}
function roll(s: MonopolyState, seat: number, random: Random): void {
  s.dice = [1 + int(random, 6), 1 + int(random, 6)];
  s.thrown += 1;
  const sum = s.dice[0] + s.dice[1];
  const double = s.dice[0] === s.dice[1];
  if (s.jail[seat]) {
    if (!double && s.jail[seat]! < 3) {
      s.jail[seat]! += 1;
      s.phase = 'end';
      note(s, `${who(seat)} rolls ${s.dice.join(' and ')} and stays in jail`);
      return;
    }
    if (!double) pay(s, seat, null, 50);
    s.jail[seat] = 0;
    note(s, `${who(seat)} rolls ${s.dice.join(' and ')} and leaves jail`);
    s.doubles = 0;
  } else {
    s.doubles = double ? s.doubles + 1 : 0;
    note(s, `${who(seat)} rolls ${s.dice.join(' and ')}`);
    if (s.doubles === 3) return toJail(s, seat);
  }
  walkTo(s, seat, (s.at[seat]! + sum) % 40, random);
}
/** After doubles one goes on rolling. */
function settleTurn(s: MonopolyState): void {
  if (s.phase === 'end' && s.doubles && !s.debts.length && !s.auction && !s.out[s.turn]) s.phase = 'roll';
}
function endTurn(s: MonopolyState): void {
  const was = s.turn;
  s.turn = nextOf(s, was);
  if (s.turn <= was) s.rounds += 1;
  Object.assign(s, { phase: 'roll', doubles: 0, asked: 0, card: s.card });
  if (s.most && s.rounds >= s.most) finish(s);
}
/** All that someone has, for the end of a game with a limit. */
export const wealth = (s: Pick<MonopolyState, 'cash' | 'own' | 'owed' | 'houses'>, seat: number): number => s.cash[seat]! + range(40).filter((i) => s.own[i] === seat).reduce((sum, i) => sum + (s.owed[i] ? LOTS[i]!.price! / 2 : LOTS[i]!.price!) + s.houses[i]! * (LOTS[i]!.house ?? 0), 0);
function finish(s: MonopolyState): void {
  s.won = alive(s).sort((a, b) => wealth(s, b) - wealth(s, a))[0]!;
}
function startAuction(s: MonopolyState, lot: number, from: number): void {
  const left = alive(s);
  s.auction = { lot, high: 0, by: null, left, turn: left.includes(from) ? from : nextOf(s, from) };
  note(s, `${LOTS[lot]!.name} goes to auction`);
}
function auctionOn(s: MonopolyState): void {
  const a = s.auction!;
  if (a.left.length > 1 || (a.left.length === 1 && a.by === null)) return void (a.turn = nextOf(s, a.turn, a.left));
  if (a.by !== null) {
    s.cash[a.by]! -= a.high;
    s.own[a.lot] = a.by;
    note(s, `${who(a.by)} buys ${LOTS[a.lot]!.name} for $${a.high}`);
  } else note(s, `Nobody wants ${LOTS[a.lot]!.name}`);
  s.auction = null;
  const more = s.sale.shift();
  if (more !== undefined) startAuction(s, more, s.turn);
}
function goBroke(s: MonopolyState, seat: number, to: number | null): void {
  const mine = range(40).filter((i) => s.own[i] === seat);
  // The houses go back to the bank for half their price.
  for (const i of mine) {
    s.cash[seat]! += (s.houses[i]! * (LOTS[i]!.house ?? 0)) / 2;
    s.houses[i] = 0;
  }
  note(s, `${who(seat)} is bankrupt`);
  s.out[seat] = true;
  s.jail[seat] = 0;
  if (to !== null && !s.out[to]) {
    s.cash[to]! += s.cash[seat]!;
    s.free[to]!.push(...s.free[seat]!);
    let interest = 0;
    for (const i of mine) {
      s.own[i] = to;
      if (s.owed[i]) interest += Math.ceil(LOTS[i]!.price! / 20);
    }
    if (interest) pay(s, to, null, interest);
  } else for (const i of mine) {
    s.own[i] = -1;
    s.owed[i] = false;
    s.sale.push(i);
  }
  s.cash[seat] = 0;
  s.free[seat] = [];
  s.debts = s.debts.filter((d) => d.seat !== seat).map((d) => (d.to === seat ? { ...d, to: null } : d));
  s.trade = null;
  const left = alive(s);
  if (left.length === 1) {
    s.won = left[0]!;
    return;
  }
  const first = s.sale.shift();
  if (first !== undefined) startAuction(s, first, seat);
  if (s.turn === seat) endTurn(s);
}
function goodOffer(s: MonopolyState, seat: number, o: Offer): boolean {
  return !!o && whole(o.cash, 0, s.cash[seat]!) && whole(o.cards, 0, s.free[seat]!.length) && Array.isArray(o.lots) && new Set(o.lots).size === o.lots.length
    && o.lots.every((i) => whole(i, 0, 39) && s.own[i] === seat && !GROUPS[LOTS[i]!.group!]!.some((k) => s.houses[k]));
}
function swap(s: MonopolyState, from: number, to: number, o: Offer): void {
  s.cash[from]! -= o.cash;
  s.cash[to]! += o.cash;
  s.free[to]!.push(...s.free[from]!.splice(0, o.cards));
  for (const i of o.lots) s.own[i] = to;
}

function act(s: MonopolyState, seat: number, m: MonopolyMove, random: Random): string | void {
  if (s.out[seat]) return 'You are out of the game.';
  // ---- an offer waits for an answer, and money matters come before the rest
  if (s.trade && (m?.do === 'accept' || m?.do === 'decline')) {
    const { from, to, give, get } = s.trade;
    if (seat !== to && !(seat === from && m.do === 'decline')) return 'That offer is not for you.';
    s.trade = null;
    if (m.do === 'decline') return void note(s, seat === from ? `${who(from)} takes the offer back` : `${who(to)} says no`);
    if (!goodOffer(s, from, give) || !goodOffer(s, to, get)) return void note(s, 'The trade is no longer possible');
    swap(s, from, to, give);
    swap(s, to, from, get);
    // Whoever takes on a mortgage pays a tenth of it.
    for (const [who2, lots] of [[to, give.lots], [from, get.lots]] as const) pay(s, who2, null, lots.reduce((sum, i) => sum + (s.owed[i] ? Math.ceil(LOTS[i]!.price! / 20) : 0), 0));
    return void note(s, `${who(from)} and ${who(to)} trade`);
  }
  if (s.auction) {
    const a = s.auction;
    if (a.turn !== seat) return 'It is not your bid.';
    if (m?.do === 'pass') {
      const at = a.turn;
      a.left = a.left.filter((i) => i !== seat);
      a.turn = at;
      if (!a.left.length || (a.left.length === 1 && a.by === a.left[0])) a.left = a.by === null ? [] : [a.by];
      return auctionEnd(s);
    }
    if (m?.do !== 'bid') return 'Bid or pass.';
    if (!whole(m.amount, a.high + 1, s.cash[seat]!)) return m.amount > s.cash[seat]! ? 'You do not have that much.' : `Bid more than $${a.high}.`;
    a.high = m.amount;
    a.by = seat;
    return auctionEnd(s);
  }
  // ---- what anyone may do with their own at any time
  const lot = (m as { lot?: number })?.lot as number;
  if (m?.do === 'sell' || m?.do === 'mortgage') {
    const why = m.do === 'sell' ? cannotSell(s, seat, lot) : cannotMortgage(s, seat, lot);
    if (why) return why;
    if (m.do === 'sell') {
      // A hotel is broken up into four houses, if the bank has them; else the whole colour is sold.
      if (s.houses[lot] === 5 && housesLeft(s) < 4) {
        for (const i of GROUPS[LOTS[lot]!.group!]!) {
          s.cash[seat]! += (s.houses[i]! * LOTS[i]!.house!) / 2;
          s.houses[i] = 0;
        }
        return void note(s, `${who(seat)} sells every building of a colour: the bank is short of houses`);
      }
      s.houses[lot]! -= 1;
      s.cash[seat]! += LOTS[lot]!.house! / 2;
      return void note(s, `${who(seat)} sells a building on ${LOTS[lot]!.name}`);
    }
    s.owed[lot] = true;
    s.cash[seat]! += LOTS[lot]!.price! / 2;
    return void note(s, `${who(seat)} mortgages ${LOTS[lot]!.name}`);
  }
  if (s.debts.length) {
    const d = s.debts[0]!;
    if (d.seat !== seat) return `Waiting for ${who(d.seat)} to settle a debt.`;
    if (m?.do === 'settle') {
      if (s.cash[seat]! < d.amount) return `You still need $${d.amount - s.cash[seat]!}.`;
      s.debts.shift();
      pay(s, seat, d.to, d.amount);
      return settleTurn(s);
    }
    if (m?.do === 'broke') {
      s.debts.shift();
      goBroke(s, seat, d.to);
      return settleTurn(s);
    }
    return 'Settle your debt first: sell, mortgage, or give up.';
  }
  if (m?.do === 'build') {
    const why = cannotBuild(s, seat, lot);
    if (why) return why;
    s.cash[seat]! -= LOTS[lot]!.house!;
    s.houses[lot]! += 1;
    return void note(s, `${who(seat)} builds ${s.houses[lot] === 5 ? 'a hotel' : 'a house'} on ${LOTS[lot]!.name}`);
  }
  if (m?.do === 'redeem') {
    if (s.own[lot] !== seat || !s.owed[lot]) return 'That is not mortgaged.';
    if (s.cash[seat]! < redeemCost(lot)) return 'You cannot afford it.';
    s.cash[seat]! -= redeemCost(lot);
    s.owed[lot] = false;
    return void note(s, `${who(seat)} pays off ${LOTS[lot]!.name}`);
  }
  if (m?.do === 'offer') {
    if (s.trade) return 'There is an offer on the table.';
    if (!whole(m.to, 0, s.cash.length - 1) || m.to === seat || s.out[m.to]) return 'Pick who to trade with.';
    if (!goodOffer(s, seat, m.give) || !goodOffer(s, m.to, m.get)) return 'That cannot be traded. Streets with houses on their colour cannot change hands.';
    const size = (o: Offer): number => o.cash + o.cards + o.lots.length;
    if (!size(m.give) && !size(m.get)) return 'The offer is empty.';
    s.trade = { from: seat, to: m.to, give: m.give, get: m.get };
    if (seat === s.turn) s.asked += 1;
    return;
  }
  // ---- your turn
  if (s.turn !== seat) return 'It is not your turn.';
  if (s.trade) return 'Wait for an answer to the offer.';
  if (m?.do === 'pay' || m?.do === 'card') {
    if (!s.jail[seat] || s.phase !== 'roll') return 'You are not in jail.';
    if (m.do === 'pay') {
      if (s.cash[seat]! < 50) return 'You cannot afford the $50.';
      pay(s, seat, null, 50);
    } else {
      const deck = s.free[seat]!.pop();
      if (deck === undefined) return 'You have no such card.';
      s.decks[deck as 0 | 1].unshift(deck ? 4 : 7);
    }
    s.jail[seat] = 0;
    return void note(s, `${who(seat)} gets out of jail`);
  }
  if (m?.do === 'roll') {
    if (s.phase !== 'roll') return 'You have rolled already.';
    roll(s, seat, random);
    return settleTurn(s);
  }
  if (s.phase === 'buy' && (m?.do === 'buy' || m?.do === 'pass')) {
    const at = s.at[seat]!;
    const { price, name } = LOTS[at]!;
    if (m.do === 'buy') {
      if (s.cash[seat]! < price!) return 'You cannot afford it. Sell or mortgage something, or let it go.';
      s.cash[seat]! -= price!;
      s.own[at] = seat;
      note(s, `${who(seat)} buys ${name} for $${price}`);
    } else if (s.rules.auction) startAuction(s, at, nextOf(s, seat));
    s.phase = 'end';
    return settleTurn(s);
  }
  if (m?.do === 'end' && s.phase === 'end') return endTurn(s);
  return s.phase === 'roll' ? 'Roll the dice.' : s.phase === 'buy' ? 'Buy it or let it go.' : 'That cannot be done now.';
}
function auctionEnd(s: MonopolyState): void {
  auctionOn(s);
  settleTurn(s);
}

/** What a lot is worth to someone: more the nearer it brings them to a colour. */
function valueTo(s: MonopolyState, seat: number, lot: number): number {
  const { price, group } = LOTS[lot]!;
  const all = GROUPS[group!]!;
  const mine = all.filter((i) => i !== lot && s.own[i] === seat).length;
  const others = new Set(all.filter((i) => i !== lot && s.own[i]! >= 0 && s.own[i] !== seat).map((i) => s.own[i])).size;
  if (group === 8) return price! * (1 + mine * 0.3);
  if (group === 9) return price! * (1 + mine * 0.25);
  return price! * (mine === all.length - 1 ? 2.3 : 1 + mine * 0.35 + (others === 1 && !mine ? 0.15 : 0)) * (s.owed[lot] ? 0.6 : 1);
}
function offerValue(s: MonopolyState, seat: number, o: Offer): number {
  const own = [...s.own];
  let sum = o.cash + o.cards * 40;
  for (const i of o.lots) {
    sum += valueTo({ ...s, own }, seat, i);
    own[i] = seat;
  }
  return sum;
}
function botOffer(s: MonopolyState, seat: number, random: Random): MonopolyMove | null {
  for (const group of shuffle(GROUPS.slice(0, 8), random)) {
    const missing = group.filter((i) => s.own[i] !== seat);
    const lot = missing[0]!;
    const to = s.own[lot]!;
    if (missing.length !== 1 || to < 0 || group.some((i) => s.houses[i]) || s.refusedLots.includes(`${seat}:${lot}:${Math.floor(s.rounds / 4)}`)) continue;
    s.refusedLots.push(`${seat}:${lot}:${Math.floor(s.rounds / 4)}`);
    const price = LOTS[lot]!.price!;
    // A lot they would like in return, and money for the rest.
    const want = range(40).filter((i) => s.own[i] === seat && !group.includes(i) && !s.houses[i] && !GROUPS[LOTS[i]!.group!]!.some((k) => s.houses[k])).map((i) => ({ i, v: valueTo(s, to, i) })).sort((a, b) => b.v - a.v)[0];
    const ask = price * 1.75;
    const lots = want && want.v < ask * 1.3 && valueTo(s, to, want.i) < LOTS[want.i]!.price! * 2 ? [want.i] : [];
    const cash = Math.max(0, Math.round((ask - (lots.length ? want!.v : 0)) / 10) * 10);
    if (cash > s.cash[seat]! - 150) continue;
    return { do: 'offer', to, give: { cash, lots, cards: 0 }, get: { cash: 0, lots: [lot], cards: 0 } };
  }
  return null;
}
function botMove(s: MonopolyState, seat: number, random: Random): MonopolyMove {
  if (s.trade && s.trade.to === seat) {
    const { from, give, get } = s.trade;
    const gains = offerValue(s, seat, give);
    const loses = offerValue({ ...s, own: s.own.map((o, i) => (get.lots.includes(i) ? -1 : o)) }, seat, get);
    // What it would complete for the other costs extra.
    const helps = get.lots.some((i) => LOTS[i]!.house && GROUPS[LOTS[i]!.group!]!.every((k) => k === i || s.own[k] === from || get.lots.includes(k)));
    return { do: gains >= loses * (helps ? 1.6 : 1.05) ? 'accept' : 'decline' };
  }
  const mine = range(40).filter((i) => s.own[i] === seat);
  const cash = s.cash[seat]!;
  if (s.auction) {
    const a = s.auction;
    const most = Math.min(cash - 60, Math.round(valueTo(s, seat, a.lot) * (0.8 + random() * 0.25)));
    const bid = a.high + (a.high < 100 ? 10 : 20);
    return bid <= most ? { do: 'bid', amount: bid } : { do: 'pass' };
  }
  if (s.debts[0]?.seat === seat) {
    if (cash >= s.debts[0].amount) return { do: 'settle' };
    const spare = mine.filter((i) => !cannotMortgage(s, seat, i)).sort((a, b) => valueTo(s, seat, a) - valueTo(s, seat, b));
    const lone = spare.find((i) => !whole3(s, i));
    if (lone !== undefined) return { do: 'mortgage', lot: lone };
    const house = mine.find((i) => !cannotSell(s, seat, i));
    if (house !== undefined) return { do: 'sell', lot: house };
    return spare.length ? { do: 'mortgage', lot: spare[0]! } : { do: 'broke' };
  }
  if (s.phase === 'buy') {
    const at = s.at[seat]!;
    const price = LOTS[at]!.price!;
    return cash >= price && (cash - price > 90 || valueTo(s, seat, at) > price * 1.5) ? { do: 'buy' } : { do: 'pass' };
  }
  const danger = Math.min(450, 120 + Math.max(0, ...range(40).filter((i) => s.own[i]! >= 0 && s.own[i] !== seat && !s.owed[i]).map((i) => rentOf(s, i, 7))) * 0.5);
  const site = mine.filter((i) => !cannotBuild(s, seat, i) && cash - LOTS[i]!.house! > danger).sort((a, b) => b - a)[0];
  if (site !== undefined) return { do: 'build', lot: site };
  const back = mine.find((i) => s.owed[i] && cash - redeemCost(i) > danger + 250);
  if (back !== undefined) return { do: 'redeem', lot: back };
  if (s.phase === 'roll' && s.jail[seat]) {
    const busy = range(40).filter((i) => s.houses[i] && s.own[i] !== seat).length > 2;
    if (!busy && s.free[seat]!.length) return { do: 'card' };
    if (!busy && cash > 300) return { do: 'pay' };
  }
  if (s.phase === 'end' && !s.asked) {
    const offer = botOffer(s, seat, random);
    if (offer) return offer;
  }
  return { do: s.phase === 'roll' ? 'roll' : 'end' };
}
export const MONOPOLY: TableGame<MonopolyState> = {
  kind: 'monopoly',
  name: 'Monopoly',
  seats: [2, 3, 4, 5, 6, 7, 8],
  options: [
    { id: 'most', label: 'Ends', choices: [{ value: 0, label: 'When one is left' }, { value: 20, label: 'After 20 rounds' }, { value: 40, label: 'After 40 rounds' }] },
    { id: 'cash', label: 'Start with', choices: [1500, 1000, 2000, 3000].map((n) => ({ value: n, label: `$${n.toLocaleString('en-US')}` })) },
    { id: 'pot', label: 'Free Parking pays fines out', choices: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }] },
    { id: 'go', label: 'Landing on Go pays $400', choices: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }] },
    { id: 'auction', label: 'Auctions', choices: [{ value: 1, label: 'Yes' }, { value: 0, label: 'No' }] },
  ],
  deal: (players, o, random) => ({
    cash: range(players).map(() => Number(o.cash)), at: range(players).map(() => 0), jail: range(players).map(() => 0), free: range(players).map(() => []), own: range(40).map(() => -1), houses: range(40).map(() => 0), owed: range(40).map(() => false), out: range(players).map(() => false),
    turn: int(random, players), phase: 'roll', dice: [3, 4], thrown: 0, doubles: 0, decks: [shuffle(range(16), random), shuffle(range(16), random)], card: null, auction: null, sale: [], debts: [], trade: null, asked: 0, refusedLots: [], pot: 0,
    rules: { pot: !!o.pot, go: !!o.go, auction: !!o.auction }, rounds: 0, most: Number(o.most), log: [], won: null,
  }),
  turn: (s) => (s.trade ? [s.trade.to] : s.auction ? [s.auction.turn] : s.debts.length ? [s.debts[0]!.seat] : [s.turn]),
  play: act,
  bot: botMove,
  late: (s, seat) => (s.trade ? { do: 'decline' } : s.auction ? { do: 'pass' } : s.debts.length ? botMove(s, seat, Math.random) : s.phase === 'buy' ? { do: 'pass' } : { do: s.phase === 'roll' ? 'roll' : 'end' }),
  see: ({ decks: _, refusedLots: _r, ...s }) => ({ ...s, wealth: range(s.cash.length).map((i) => (s.out[i] ? 0 : wealth(s, i))), stock: [housesLeft(s), hotelsLeft(s)] }),
  over: (s) => (s.won === null ? null : [s.won]),
  pace: 1400,
  clock: 120,
};
