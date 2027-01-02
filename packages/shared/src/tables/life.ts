// Fortune's Road: spin, drive, and see what becomes of you. Who has the most at the end of the road wins.
// Pets, fame and goals are add-ons; the three lives differ in all that is written on them.
import { LEVEL, int, pick, range, shuffle, whole, who, type Random, type TableGame } from './game.js';
import { LIVES, type Life, type LifeId } from './lifeBook.js';

// pay, event, kid, twins (W), luck, duel, tax, holiday (H), number (S), raise, fired, animal, glory (G), wild event (X);
// stops: job, marriage, crossroads, building a home (B), the end (Z).
export const ROADS = {
  school: 'ESEDELHEJ', work: 'PEGELPAE', first: 'PEAESRPGDELPEM', family: 'KEPAKWEKPE', open: 'HEPLGHSPDE', middle: 'PEAETPSGECPKELDPREB', calm: 'PEREAPEHPE', wild: 'XPLXFPXDXP', last: 'PGEATPKHEDPSETPEPZ',
} as const;
export type Road = keyof typeof ROADS;
const AFTER: Record<Road, Road | null> = { school: 'first', work: 'first', first: null, family: 'middle', open: 'middle', middle: null, calm: 'last', wild: 'last', last: null };
export interface Place { road: Road; i: number }
export const STOPS = 'JMCBZ';
export const LOAN = 50;
export const OWED = 60;
const NUMBER_PRICE = 30;
const NUMBER_PAYS = 10;
/** For the number of your job, when you spin it yourself. */
const LUCKY_PAYS = 20;
const RETIRED = [100, 60, 40, 20, 0, 0];

export interface Driver {
  at: Place | null;
  cash: number;
  loans: number;
  job: { name: string; salary: number; lucky: number } | null;
  learned: boolean;
  partner: boolean;
  kids: number;
  home: { name: string; price: number; low: number; high: number } | null;
  memories: number[];
  numbers: number[];
  pets: string[];
  stars: number;
  goals: number[];
  /** When they reached the end: 0 for the first. */
  place: number | null;
}
interface Pick { label: string; small: string; worth: number }
export interface LifeState {
  life: LifeId;
  add: string;
  drivers: Driver[];
  turn: number;
  phase: 'spin' | 'roll' | 'move' | 'choose' | 'card' | 'over';
  spun: number;
  /** How often it has been spun: the wheel turns when this does. */
  spins: number;
  /** Where the car goes now. */
  path: Place[];
  ask: { kind: 'start' | 'job' | 'marry' | 'lane' | 'cross' | 'home' | 'road' | 'luck' | 'duel' | 'trip' | 'number' | 'pet' | 'fired'; title: string; picks: Pick[] } | null;
  card: { title: string; words: string; good: boolean } | null;
  n: number;
  decks: { events: number[]; wild: number[] };
  ends: { parts: [what: string, much: number][]; total: number }[] | null;
  level: number;
  said: string;
}
const book = (s: { life: LifeId }): Life => LIVES[s.life];
const list = (text: string): string[] => text.split('|');
const jobs = (text: string): { name: string; salary: number }[] => list(text).map((t) => ({ name: t.split(':')[0]!, salary: Number(t.split(':')[1]) }));
const money = (n: number): string => `${n < 0 ? '−' : ''}$${Math.abs(n)}K`;
export const has = (s: { add: string }, what: 'pets' | 'fame' | 'goals'): boolean => s.add === what || s.add === 'all';

/** What can be aimed for, and what it brings. */
export const GOALS: readonly { name: string; worth: number; met: (d: Driver, all: readonly Driver[]) => boolean }[] = [
  { name: 'Have three children or more', worth: 80, met: (d) => d.kids >= 3 },
  { name: 'Reach the end first', worth: 80, met: (d) => d.place === 0 },
  { name: 'Never marry', worth: 60, met: (d) => !d.partner },
  { name: 'Collect three memories', worth: 80, met: (d) => d.memories.length >= 3 },
  { name: 'Own three lucky numbers', worth: 90, met: (d) => d.numbers.length >= 3 },
  { name: 'Owe nobody anything', worth: 50, met: (d) => d.loans === 0 },
  { name: 'Have the dearest home of all', worth: 80, met: (d, all) => !!d.home && all.every((o) => o === d || (o.home?.price ?? 0) < d.home!.price) },
  { name: 'Earn 120 or more on payday', worth: 80, met: (d) => (d.job?.salary ?? 0) >= 120 },
  { name: 'Never own a home', worth: 70, met: (d) => !d.home },
  { name: 'Do it without a degree', worth: 60, met: (d) => !d.learned },
  { name: 'Hold 600 in cash at the end', worth: 90, met: (d) => d.cash >= 600 },
  { name: 'Reach the end last', worth: 60, met: (d, all) => d.place === all.length - 1 },
];
export const spaceAt = (p: Place): string => ROADS[p.road][p.i]!;
/** The place after this one; null where the driver has to choose, or at the end. */
function after(p: Place): Place | null {
  if (p.i + 1 < ROADS[p.road].length) return { road: p.road, i: p.i + 1 };
  const road = AFTER[p.road];
  return road ? { road, i: 0 } : null;
}
function gain(s: LifeState, seat: number, much: number): void {
  const d = s.drivers[seat]!;
  d.cash += much;
  // Nobody is ever broke: the bank lends.
  while (d.cash < 0) {
    d.cash += LOAN;
    d.loans += 1;
  }
}
const show = (s: LifeState, title: string, words: string, good = true): void => {
  s.card = { title, words, good };
  s.ask = null;
  s.phase = 'card';
  s.n += 1;
};
function ask(s: LifeState, kind: NonNullable<LifeState['ask']>['kind'], title: string, picks: Pick[]): void {
  s.ask = { kind, title, picks };
  s.card = null;
  s.phase = 'choose';
  s.n += 1;
}
function jobPicks(s: LifeState, learned: boolean, n: number, random: Random): Pick[] {
  const taken = s.drivers.map((d) => d.job?.name);
  return shuffle(jobs(learned ? book(s).learned : book(s).simple).filter((j) => !taken.includes(j.name)), random).slice(0, n).map((j) => ({ label: j.name, small: `${money(j.salary)} a payday`, worth: j.salary }));
}
function takeJob(s: LifeState, seat: number, name: string, random: Random): void {
  const all = [...jobs(book(s).learned), ...jobs(book(s).simple)];
  const job = all.find((j) => j.name === name)!;
  s.drivers[seat]!.job = { ...job, lucky: 1 + int(random, 10) };
}
/** Every spin pays whoever has its number, whatever it is spun for. */
const spin = (s: LifeState, seat: number, random: Random): number => {
  s.spins += 1;
  const n = (s.spun = 1 + int(random, 10));
  if (s.drivers[seat]!.job?.lucky === n) gain(s, seat, LUCKY_PAYS);
  s.drivers.forEach((d, i) => d.numbers.includes(n) && gain(s, i, NUMBER_PAYS));
  return n;
};
function event(s: LifeState, seat: number, wild: boolean, random: Random): void {
  const lines = book(s)[wild ? 'wild' : 'events'].split('\n');
  const deck = s.decks[wild ? 'wild' : 'events'];
  if (!deck.length) deck.push(...shuffle(range(lines.length), random));
  const [text, effect] = lines[deck.pop()!]!.split('|') as [string, string];
  const d = s.drivers[seat]!;
  const n = Number(effect.slice(1));
  const others = range(s.drivers.length).filter((i) => i !== seat);
  let much = 0;
  let words = '';
  if (effect[0] === '+') much = n;
  else if (effect[0] === '-') much = -n;
  else if (effect[0] === 'e' || effect[0] === 'g') {
    const sign = effect[0] === 'e' ? 1 : -1;
    others.forEach((i) => gain(s, i, -sign * n));
    much = sign * n * others.length;
    words = sign > 0 ? `Everyone gives you ${money(n)}` : `You give everyone ${money(n)}`;
  } else if (effect[0] === 'r') {
    if (d.job) {
      d.job.salary += n;
      words = `Your payday grows by ${money(n)}`;
    } else much = n;
  } else if (effect === 'm') {
    d.memories.push(20 + int(random, 5) * 10);
    words = 'You keep the memory';
  } else if (effect[0] === 'k') {
    much = n * d.kids;
  } else if (effect[0] === 'K') much = -n * d.kids;
  else if (d.home) much = -n;
  gain(s, seat, much);
  words ||= much ? `${much > 0 ? 'You get' : 'You pay'} ${money(Math.abs(much))}` : effect[0] === 'h' ? 'Good thing it is not your house' : effect[0] === 'k' ? 'But you have no children' : 'No children, no cost';
  show(s, text, words, much >= 0);
}
/** What a place does to whoever comes to rest on it. */
function land(s: LifeState, seat: number, random: Random): void {
  const d = s.drivers[seat]!;
  const life = book(s);
  const others = range(s.drivers.length).filter((i) => i !== seat);
  const paid = s.drivers.length * 7;
  switch (spaceAt(d.at!)) {
    case 'P':
      gain(s, seat, 20);
      return show(s, 'Payday, right on the spot', `${money(20)} more for your timing`);
    case 'K':
    case 'W': {
      const n = spaceAt(d.at!) === 'W' ? 2 : 1;
      d.kids += n;
      others.forEach((i) => gain(s, i, -5));
      gain(s, seat, 5 * others.length);
      return show(s, n > 1 ? 'Twins!' : 'A new little passenger', `Everyone gives you ${money(5)}`);
    }
    case 'L':
      return ask(s, 'luck', 'Feeling lucky? Spin 6 or more to double it', [0, 20, 50, 100].map((n) => ({ label: n ? `Bet ${money(n)}` : 'Keep it', small: n ? 'double or nothing' : 'nothing happens', worth: n ? 1 + (d.cash > n * 4 ? n / 100 : -n / 10) : 1 })));
    case 'D':
      return ask(s, 'duel', 'A challenge! Whoever spins higher takes $40K', others.map((i) => ({ label: who(i), small: `has ${money(s.drivers[i]!.cash)}`, worth: s.drivers[i]!.cash / 100 })));
    case 'T': {
      const n = Math.round((d.job?.salary ?? 20) / 20) * 10;
      gain(s, seat, -n);
      return show(s, 'Taxes', `Half a payday: ${money(n)}`, false);
    }
    case 'H':
      return ask(s, 'trip', pick(list(life.trips), random), [{ label: 'Go!', small: `costs ${money(20)}, a memory for life`, worth: 40 }, { label: 'Stay home', small: 'another year, perhaps', worth: 20 }]);
    case 'S': {
      const free = shuffle(range(10).map((i) => i + 1).filter((i) => !s.drivers.some((o) => o.numbers.includes(i))), random).slice(0, 3).sort((a, b) => a - b);
      if (free.length) return ask(s, 'number', `A lucky number brings ${money(NUMBER_PAYS)} whenever anybody spins it`, [...free.map((i) => ({ label: `${i}`, small: `costs ${money(NUMBER_PRICE)}`, worth: paid })), { label: 'No thanks', small: 'keep the money', worth: NUMBER_PRICE }]);
      return event(s, seat, false, random);
    }
    case 'R':
      if (d.job) d.job.salary += 15;
      return show(s, 'Promoted', `Your payday grows by ${money(15)}`);
    case 'A': {
      if (!has(s, 'pets')) return event(s, seat, false, random);
      if (d.pets.length) {
        const n = spin(s, seat, random);
        const much = n >= 5 ? 20 * d.pets.length : 10;
        gain(s, seat, much);
        return show(s, `${d.pets.at(-1)} enters the pet show`, `${n >= 5 ? 'First prize' : 'Nice try'}: ${money(much)}`);
      }
      const free = shuffle(list(life.pets).filter((p) => !s.drivers.some((o) => o.pets.includes(p))), random).slice(0, 2);
      return ask(s, 'pet', 'Somebody needs a home', [...free.map((p) => ({ label: p, small: `costs ${money(15)}, worth 30 at the end`, worth: 45 })), { label: 'Not now', small: 'no hair on the sofa', worth: 15 }]);
    }
    case 'G': {
      if (!has(s, 'fame')) return event(s, seat, false, random);
      const n = spin(s, seat, random);
      const was = d.stars;
      d.stars = Math.max(0, Math.min(5, was + (n >= 8 ? 2 : n >= 4 ? 1 : -1)));
      return show(s, n >= 4 ? 'Everybody talks about you' : 'Yesterday’s news', `You spin ${n}: ${d.stars} ${d.stars === 1 ? 'star' : 'stars'} of five`, n >= 4);
    }
    case 'F':
      return ask(s, 'fired', 'The boss waves goodbye. What now?', jobPicks(s, d.learned, 2, random));
    case 'X':
      return event(s, seat, true, random);
    case 'J':
      return ask(s, 'job', 'You did it! What will you be?', jobPicks(s, true, 3, random));
    case 'M':
      return ask(s, 'marry', 'Somebody special asks you', [{ label: 'Yes, I do', small: `everyone gives you ${money(10)}, and 50 at the end`, worth: 50 + others.length * 10 }, { label: 'Stay free', small: `${money(60)} for yourself`, worth: 60 }]);
    case 'C':
      return ask(s, 'cross', 'Half way. Is this still what you want?', [{ label: 'Keep my job', small: `${money(d.job?.salary ?? 0)} a payday`, worth: (d.job?.salary ?? 0) * 6 }, { label: 'Night school', small: `costs ${money(100)}: pick from three good jobs`, worth: d.learned ? 110 * 6 - 130 : 107 * 6 - 100 }]);
    case 'B': {
      const homes = shuffle(list(life.homes), random).slice(0, 3).map((t) => t.split(':'));
      return ask(s, 'home', 'Time to settle down?', [...homes.map(([name, price, low, high]) => ({ label: name!, small: `${money(Number(price))}, sells for ${low} to ${high}`, worth: (Number(low) + Number(high)) / 2 - Number(price) - Math.max(0, Number(price) - d.cash) * 0.2 })), { label: 'Rent', small: 'no cares, no house', worth: 20 }]);
    }
    case 'Z': {
      d.place = s.drivers.filter((o) => o.place !== null).length;
      const much = RETIRED[d.place]!;
      gain(s, seat, much);
      return show(s, 'The end of the road', much ? `${d.place ? 'For being early' : 'First to arrive'}: ${money(much)}` : 'Feet up at last');
    }
    default:
      return event(s, seat, false, random);
  }
}
const roadPicks = (s: LifeState, a: number, small: [string, string]): Pick[] => [{ label: book(s).ways[a]!, small: small[0], worth: 30 }, { label: book(s).ways[a + 1]!, small: small[1], worth: 30 }];

function finish(s: LifeState, random: Random): void {
  s.ends = s.drivers.map((d) => {
    const parts: [string, number][] = [['cash', d.cash]];
    if (d.home) parts.push([d.home.name.toLowerCase(), Math.round((d.home.low + ((d.home.high - d.home.low) * int(random, 10)) / 9) / 10) * 10]);
    if (d.partner) parts.push(['partner', 50]);
    if (d.kids) parts.push(['children', d.kids * 30]);
    if (d.memories.length) parts.push(['memories', d.memories.reduce((a, b) => a + b, 0)]);
    if (d.pets.length) parts.push(['pets', d.pets.length * 30]);
    if (d.stars) parts.push(['fame', d.stars * d.stars * 10]);
    for (const g of d.goals) if (GOALS[g]!.met(d, s.drivers)) parts.push([`goal: ${GOALS[g]!.name.toLowerCase()}`, GOALS[g]!.worth]);
    if (d.loans) parts.push(['loans', -d.loans * OWED]);
    return { parts, total: parts.reduce((sum, [, n]) => sum + n, 0) };
  });
  s.phase = 'over';
  s.card = null;
  const top = winners(s);
  s.said = `${top.map(who).join(' and ')} ${top.length > 1 ? 'win' : 'wins'} with ${money(s.ends[top[0]!]!.total)}`;
}
const winners = (s: LifeState): number[] => {
  const most = Math.max(...s.ends!.map((e) => e.total));
  return range(s.drivers.length).filter((i) => s.ends![i]!.total === most);
};
function next(s: LifeState, random: Random): void {
  s.card = null;
  s.ask = null;
  if (s.drivers.every((d) => d.place !== null)) return finish(s, random);
  do s.turn = (s.turn + 1) % s.drivers.length;
  while (s.drivers[s.turn]!.place !== null);
  begin(s);
}
function begin(s: LifeState): void {
  s.path = [];
  if (s.drivers[s.turn]!.at) s.phase = 'spin';
  else ask(s, 'start', 'How will you begin?', roadPicks(s, 0, [`costs ${money(100)}, better jobs`, 'pick a job now, and earn']));
}
function choose(s: LifeState, seat: number, i: number, random: Random): void {
  const d = s.drivers[seat]!;
  const { kind, picks } = s.ask!;
  const { label } = picks[i]!;
  const last = i === picks.length - 1;
  s.said = '';
  switch (kind) {
    case 'start':
      if (i === 0) {
        gain(s, seat, -100);
        d.learned = true;
        d.at = { road: 'school', i: -1 };
        s.ask = null;
        s.phase = 'spin';
        return;
      }
      d.at = { road: 'work', i: -1 };
      return ask(s, 'job', 'Your first job', jobPicks(s, false, 3, random));
    case 'job':
    case 'fired': {
      const first = d.at!.i < 0;
      takeJob(s, seat, label, random);
      s.said = `${who(seat)}: ${label}`;
      if (first) {
        s.ask = null;
        s.phase = 'spin';
        return;
      }
      return show(s, label, `${money(d.job!.salary)} every payday, and ${money(LUCKY_PAYS)} when you spin ${d.job!.lucky}`);
    }
    case 'marry': {
      if (i === 0) {
        d.partner = true;
        range(s.drivers.length).forEach((o) => o !== seat && gain(s, o, -10));
        gain(s, seat, 10 * (s.drivers.length - 1));
      } else gain(s, seat, 60);
      s.said = i === 0 ? `${who(seat)} gets married` : `${who(seat)} stays free`;
      return ask(s, 'lane', 'Which way now?', roadPicks(s, 2, ['children, and all that comes with them', 'trips, bets and lucky numbers']));
    }
    case 'lane':
      d.at = { road: i ? 'open' : 'family', i: -1 };
      return next(s, random);
    case 'cross':
      if (i === 0) return show(s, 'Steady on', 'You know what you are good at');
      gain(s, seat, -100);
      d.learned = true;
      return ask(s, 'job', 'A new start', jobPicks(s, true, 3, random));
    case 'home': {
      if (!last) {
        const [name, price, low, high] = list(book(s).homes).map((t) => t.split(':')).find((t) => t[0] === label)!;
        d.home = { name: name!, price: Number(price), low: Number(low), high: Number(high) };
        gain(s, seat, -d.home.price);
      }
      s.said = last ? `${who(seat)} rents` : `${who(seat)} moves in: ${label}`;
      return ask(s, 'road', 'The road parts once more', roadPicks(s, 4, ['slow and sure', 'a fortune, or the ditch']));
    }
    case 'road':
      d.at = { road: i ? 'wild' : 'calm', i: -1 };
      return next(s, random);
    case 'luck': {
      const bet = [0, 20, 50, 100][i]!;
      if (!bet) return show(s, 'Not today', 'Your money stays where it is');
      const n = spin(s, seat, random);
      gain(s, seat, n >= 6 ? bet : -bet);
      return show(s, n >= 6 ? 'It pays off!' : 'Gone', `You spin ${n}: ${n >= 6 ? 'you win' : 'you lose'} ${money(bet)}`, n >= 6);
    }
    case 'duel': {
      const rival = range(s.drivers.length).filter((o) => o !== seat)[i]!;
      const theirs = spin(s, rival, random);
      const mine = spin(s, seat, random);
      const sign = Math.sign(mine - theirs);
      gain(s, seat, sign * 40);
      gain(s, rival, -sign * 40);
      return show(s, `${who(seat)} against ${who(rival)}`, `${mine} to ${theirs}: ${sign ? `${money(40)} for ${who(sign > 0 ? seat : rival)}` : 'nobody wins'}`, sign >= 0);
    }
    case 'trip':
      if (last) return show(s, 'Another year, perhaps', 'The sofa is nice too');
      gain(s, seat, -20);
      d.memories.push(20 + int(random, 5) * 10);
      return show(s, s.ask!.title, 'Nobody can take that from you');
    case 'number':
      if (last) return show(s, 'You do not believe in numbers', 'They believe in you');
      gain(s, seat, -NUMBER_PRICE);
      d.numbers.push(Number(label));
      return show(s, `Number ${label} is yours`, `${money(NUMBER_PAYS)} whenever anybody spins it`);
    default:
      if (last) return show(s, 'Not now', 'It looks at you for a long time', false);
      gain(s, seat, -15);
      d.pets.push(label);
      return show(s, label, 'A new friend moves in');
  }
}

export const LIFE: TableGame<LifeState> = {
  kind: 'life',
  name: 'Fortune’s Road',
  seats: [2, 3, 4, 5, 6],
  options: [
    { id: 'life', label: 'Life', choices: Object.entries(LIVES).map(([value, { name }]) => ({ value, label: name })) },
    { id: 'add', label: 'Add-ons', choices: [{ value: 'none', label: 'None' }, { value: 'pets', label: 'Pets' }, { value: 'fame', label: 'Fame' }, { value: 'goals', label: 'Secret goals' }, { value: 'all', label: 'All of them' }] },
    LEVEL,
  ],
  deal(players, o, random) {
    const add = String(o.add);
    const goals = shuffle(range(GOALS.length), random);
    const s: LifeState = {
      life: o.life as LifeId, add, turn: int(random, players), phase: 'spin', spun: 10, spins: 0, path: [], ask: null, card: null, n: 0, decks: { events: [], wild: [] }, ends: null, level: Number(o.level), said: '',
      drivers: range(players).map(() => ({ at: null, cash: 150, loans: 0, job: null, learned: false, partner: false, kids: 0, home: null, memories: [], numbers: [], pets: [], stars: 0, goals: has({ add }, 'goals') ? goals.splice(0, 2) : [], place: null })),
    };
    begin(s);
    return s;
  },
  turn: (s) => (s.phase === 'spin' || s.phase === 'choose' ? [s.turn] : []),
  play(s, seat, m, random) {
    if (!this.turn(s).includes(seat)) return 'It is not your turn.';
    if (s.phase === 'spin') {
      if (m?.do !== 'spin') return 'Spin the wheel.';
      const n = spin(s, seat, random);
      s.phase = 'roll';
      s.said = `${who(seat)} spins ${n}`;
      const d = s.drivers[seat]!;
      if (d.job?.lucky === n) s.said += `, the lucky number: ${money(LUCKY_PAYS)}`;
      return;
    }
    if (m?.do !== 'pick' || !whole(m.i, 0, s.ask!.picks.length - 1)) return 'Pick one of these.';
    choose(s, seat, m.i, random);
  },
  auto: (s) => (s.phase === 'roll' ? 2500 + (s.spins % 2) : s.phase === 'move' ? 700 + s.path.length * 300 + (s.spins % 2) : s.phase === 'card' ? 3400 + (s.n % 2) : null),
  step(s, random) {
    const d = s.drivers[s.turn]!;
    if (s.phase === 'roll') {
      let paydays = 0;
      s.path = [];
      for (let n = s.spun; n > 0; n--) {
        const to = after(d.at!);
        if (!to) break;
        d.at = to;
        s.path.push(to);
        if (spaceAt(to) === 'P') paydays += 1;
        if (STOPS.includes(spaceAt(to))) break;
      }
      const pay = paydays * ((d.job?.salary ?? 0) + d.stars * 5);
      gain(s, s.turn, pay);
      if (pay) s.said = `${who(s.turn)}: ${paydays > 1 ? `${paydays} paydays` : 'payday'}, ${money(pay)}`;
      s.phase = 'move';
    } else if (s.phase === 'move') land(s, s.turn, random);
    else next(s, random);
  },
  bot(s, _, random) {
    if (s.phase === 'spin') return { do: 'spin' };
    const noise = [0, 90, 35, 6][s.level]!;
    let top = { i: 0, worth: -Infinity };
    s.ask!.picks.forEach((p, i) => {
      const worth = p.worth + random() * noise;
      if (worth > top.worth) top = { i, worth };
    });
    return { do: 'pick', i: top.i };
  },
  see({ decks: _, level: __, ...s }, seat) {
    return {
      ...s, ask: s.ask && { ...s.ask, picks: s.ask.picks.map(({ label, small }) => ({ label, small })) },
      // What a memory is worth and what one aims for is nobody's business until the end.
      drivers: s.drivers.map((d, i) => ({ ...d, memories: s.ends ? d.memories : d.memories.map(() => 0), goals: s.ends || i === seat ? d.goals : d.goals.map(() => -1) })),
    };
  },
  over: (s) => (s.phase === 'over' ? winners(s) : null),
  pace: 1500,
  clock: 40,
};
export type LifeView = Omit<LifeState, 'decks' | 'level' | 'ask'> & { ask: { kind: NonNullable<LifeState['ask']>['kind']; title: string; picks: { label: string; small: string }[] } | null };
