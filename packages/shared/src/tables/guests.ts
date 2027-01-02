// Mystery Guest: two dozen guests, one of them in each player's secret. Ask about what can be seen, and
// turn down who it cannot be. The game answers for both, so nobody can answer wrong.
import { LEVEL, best, int, pick, range, shuffle, whole, who, type Random, type TableGame } from './game.js';

/** Something guests differ in; the words of each value finish the question. */
export interface Trait { id: string; values: readonly { id: string; ask: string }[] }
export interface Party { name: string; names: readonly string[]; traits: readonly Trait[] }
const trait = (id: string, values: Record<string, string>): Trait => ({ id, values: Object.entries(values).map(([v, ask]) => ({ id: v, ask })) });
/** The guest lists. */
export const PARTIES = {
  ball: {
    name: 'The Masked Ball',
    names: ['Odalys', 'Bram', 'Cosima', 'Dashiell', 'Ettie', 'Fitz', 'Ginevra', 'Huxley', 'Isolde', 'Jasper', 'Kiki', 'Lorcan', 'Maude', 'Nico', 'Ottoline', 'Percy', 'Quill', 'Rosalba', 'Stellan', 'Tansy', 'Ulric', 'Vesper', 'Wilf', 'Xanthe', 'Yorick', 'Zelda-May'],
    traits: [
      trait('hair', { black: 'Is the hair black?', red: 'Is the hair red?', blond: 'Is the hair blond?', blue: 'Is the hair blue?' }),
      trait('cut', { short: 'Is the hair short?', long: 'Is the hair long?', curly: 'Is the hair curly?', plaits: 'Is the hair in plaits?' }),
      trait('top', { none: 'Is the head bare?', tophat: 'Is there a top hat?', crown: 'Is there a crown?', flower: 'Is there a flower in the hair?' }),
      trait('eyes', { plain: 'Are the eyes uncovered?', glasses: 'Are there glasses?', mask: 'Is there a mask?', monocle: 'Is there a monocle?' }),
      trait('lip', { bare: 'Is the lip bare?', moustache: 'Is there a moustache?', beard: 'Is there a beard?' }),
      trait('mood', { smile: 'Is it a smile?', frown: 'Is it a frown?', gasp: 'Is the mouth open?' }),
      trait('coat', { ruby: 'Is the coat red?', jade: 'Is the coat green?', violet: 'Is the coat purple?' }),
    ],
  },
  lagoon: {
    name: 'Monsters of the Lagoon',
    names: ['Blub', 'Gloop', 'Snorkle', 'Murk', 'Fizzle', 'Grumbo', 'Wobb', 'Skreek', 'Oozy', 'Plonk', 'Drizzle', 'Krakkle', 'Mossy', 'Nibbs', 'Slurp', 'Thud', 'Urgle', 'Vlop', 'Warty', 'Yawp', 'Zorp', 'Bilge', 'Chomper', 'Dribbs', 'Eeli', 'Flump'],
    traits: [
      trait('skin', { green: 'Is the skin green?', purple: 'Is the skin purple?', orange: 'Is the skin orange?', teal: 'Is the skin teal?' }),
      trait('eyes', { one: 'Is there one eye?', two: 'Are there two eyes?', three: 'Are there three eyes?' }),
      trait('top', { horns: 'Are there horns?', fin: 'Is there a fin on the head?', antennae: 'Are there feelers?', bald: 'Is the head smooth?' }),
      trait('mouth', { fangs: 'Are there fangs?', grin: 'Is it a toothless grin?', tongue: 'Is the tongue out?' }),
      trait('marks', { spots: 'Are there spots?', stripes: 'Are there stripes?', clean: 'Is the skin unmarked?' }),
      trait('ears', { big: 'Are the ears big?', none: 'Are there no ears?' }),
      trait('wears', { bowtie: 'Is there a bow tie?', shells: 'Is there a string of shells?', nothing: 'Is the neck bare?' }),
    ],
  },
  tinker: {
    name: 'The Tinker’s Robots',
    names: ['Cog', 'Rivet', 'Sprocket', 'Gasket', 'Tinny', 'Ratchet', 'Widget', 'Bolt', 'Piston', 'Fuse', 'Dynamo', 'Gimbal', 'Hinge', 'Ingot', 'Jolt', 'Klaxon', 'Lathe', 'Magneto-9', 'Nozzle', 'Ohm', 'Pulley', 'Quartz', 'Rusty', 'Solder', 'Toggle', 'Vane'],
    traits: [
      trait('metal', { copper: 'Is it copper?', steel: 'Is it steel?', gold: 'Is it gold?', rust: 'Is it rusty?' }),
      trait('head', { square: 'Is the head square?', round: 'Is the head round?', tall: 'Is the head tall and narrow?' }),
      trait('eyes', { lamps: 'Are the eyes round lamps?', visor: 'Is there a visor?', screen: 'Is the face a screen?' }),
      trait('top', { aerial: 'Is there an aerial?', chimney: 'Is there a chimney?', propeller: 'Is there a propeller?', bare: 'Is the top bare?' }),
      trait('glow', { red: 'Do the lights glow red?', green: 'Do the lights glow green?', blue: 'Do the lights glow blue?' }),
      trait('mouth', { grille: 'Is there a grille for a mouth?', zip: 'Is the mouth a zigzag?', none: 'Is there no mouth?' }),
      trait('chest', { dial: 'Is there a dial on the chest?', gear: 'Is there a gear on the chest?', heart: 'Is there a heart on the chest?' }),
    ],
  },
} as const satisfies Record<string, Party>;
export type PartyId = keyof typeof PARTIES;

export interface Guest { name: string; looks: number[] }
export interface GuestsState {
  party: PartyId;
  guests: Guest[];
  /** Whom each has to be found out; null where it may not be known. */
  secret: (number | null)[];
  /** By player: who is turned down. */
  down: boolean[][];
  asked: { seat: number; trait: number; value: number; yes: boolean }[];
  turn: number;
  /** The game turns down for you who it cannot be. */
  help: boolean;
  won: number | null;
  level: number;
  said: string;
}
function invite(party: Party, many: number, random: Random): Guest[] {
  const names = shuffle(party.names, random).slice(0, many);
  const seen = new Set<string>();
  // Each trait is dealt out evenly, so that no question is wasted.
  const decks = party.traits.map((t) => shuffle(range(many).map((i) => i % t.values.length), random));
  return names.map((name, i) => {
    const looks = decks.map((d) => d[i]!);
    while (seen.has(looks.join())) {
      const t = int(random, looks.length);
      looks[t] = int(random, party.traits[t]!.values.length);
    }
    seen.add(looks.join());
    return { name, looks };
  });
}
const upright = (s: GuestsState, seat: number): number[] => range(s.guests.length).filter((i) => !s.down[seat]![i]);
/** Who it can still be, going by the answers. */
const possible = (s: GuestsState, seat: number): number[] => range(s.guests.length).filter((i) => s.asked.every((a) => a.seat !== seat || (s.guests[i]!.looks[a.trait] === a.value) === a.yes));

/** What is asked in someone's own words: the question whose words it has most of. */
export function understand(party: PartyId, words: string): { trait: number; value: number } | null {
  const plain = (text: string): string[] => text.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['the', 'are', 'does', 'they', 'have', 'has', 'there', 'your', 'guest', 'person', 'wear', 'wearing', 'with', 'she', 'his', 'her', 'for'].includes(w)).map((w) => w.replace(/s$/, ''));
  const said = plain(words);
  let found: { trait: number; value: number } | null = null;
  let most = 0;
  for (const [t, { values }] of PARTIES[party].traits.entries()) for (const [value, { id, ask }] of values.entries()) {
    const own = new Set([...plain(ask), ...plain(id)]);
    const hits = said.filter((w) => own.has(w)).length;
    const share = hits + hits / own.size;
    if (hits && share > most) [found, most] = [{ trait: t, value }, share];
  }
  return found;
}
export const GUESTS: TableGame<GuestsState> = {
  kind: 'guests',
  name: 'Mystery Guest',
  seats: [2],
  options: [
    { id: 'party', label: 'Guests', choices: Object.entries(PARTIES).map(([value, { name }]) => ({ value, label: name })) },
    { id: 'many', label: 'How many', choices: [24, 16, 20].map((value) => ({ value, label: String(value) })) },
    { id: 'help', label: 'Turn guests down', choices: [{ value: 'yes', label: 'The game does it' }, { value: 'no', label: 'By hand' }] },
    LEVEL,
  ],
  deal(_, o, random) {
    const party = o.party as PartyId;
    const many = Number(o.many);
    const [a, b] = shuffle(range(many), random);
    return { party, guests: invite(PARTIES[party], many, random), secret: [a!, b!], down: [0, 1].map(() => range(many).map(() => false)), asked: [], turn: int(random, 2), help: o.help === 'yes', won: null, level: Number(o.level), said: '' };
  },
  turn: (s) => (s.won === null ? [s.turn] : []),
  play(s, seat, m) {
    if (s.won !== null) return 'The game is over.';
    if (m?.do === 'flip') {
      if (!whole(m.at, 0, s.guests.length - 1)) return 'No such guest.';
      s.down[seat]![m.at] = !s.down[seat]![m.at];
      return;
    }
    if (s.turn !== seat) return 'It is not your turn.';
    const theirs = s.secret[1 - seat]!;
    if (m?.do === 'ask') {
      const t = PARTIES[s.party].traits[m.trait];
      if (!t?.values[m.value]) return 'No such question.';
      const yes = s.guests[theirs]!.looks[m.trait] === m.value;
      s.asked.push({ seat, trait: m.trait, value: m.value, yes });
      if (s.help) s.guests.forEach((g, i) => {
        if ((g.looks[m.trait] === m.value) !== yes) s.down[seat]![i] = true;
      });
      s.said = `${who(seat)}: “${t.values[m.value]!.ask}” ${yes ? 'Yes!' : 'No.'}`;
      s.turn = 1 - seat;
      return;
    }
    if (m?.do !== 'guess' || !whole(m.at, 0, s.guests.length - 1)) return 'Ask something, or name a guest.';
    if (m.at === theirs) {
      s.won = seat;
      s.said = `${who(seat)} found ${s.guests[theirs]!.name}`;
      return;
    }
    s.down[seat]![m.at] = true;
    s.said = `${who(seat)} guesses ${s.guests[m.at]!.name}. Wrong!`;
    s.turn = 1 - seat;
  },
  bot(s, seat, random) {
    const open = possible(s, seat).filter((i) => !s.down[seat]![i] || s.help === false);
    const left = open.length ? open : upright(s, seat);
    if (left.length === 1 || (s.level === 3 && left.length === 2) || (s.level === 1 && left.length < 5 && random() < 0.4)) return { do: 'guess', at: pick(left, random) };
    const all = PARTIES[s.party].traits.flatMap((t, k) => t.values.map((_, value) => ({ do: 'ask', trait: k, value })));
    // The nearer to half of them, the better the question.
    return best(all, (q) => {
      const yes = left.filter((i) => s.guests[i]!.looks[q.trait] === q.value).length;
      return (yes && yes < left.length ? Math.min(yes, left.length - yes) : -99) + random() * [0, 6, 1.5, 0][s.level]!;
    }, random);
  },
  see({ level: _, ...s }, seat) {
    // By each player's secret only they may know it, until it is all over.
    return { ...s, secret: s.secret.map((g, i) => (i === seat || s.won !== null ? g : null)) };
  },
  over: (s) => (s.won === null ? null : [s.won]),
  pace: 2600,
  clock: 120,
};
