// The card of the match: what each of a player's cards did, and which of them stood out. Built
// from one seat's own cards only, so it never says anything about anybody else's.

/** What one card did over a game. Plain data, so that an undo can put it back. */
export interface CardFeats {
  name: string;
  token: boolean;
  land: boolean;
  /** Damage it dealt, to players and permanents. */
  dealt: number;
  /** Damage it took and lived through. */
  soaked: number;
  /** Its longest stay on the battlefield, in turns of the table. */
  turns: number;
  casts: number;
  activations: number;
  /** Times it came back from the graveyard. */
  returns: number;
}

export const noFeats = (name: string, token = false, land = false): CardFeats => ({ name, token, land, dealt: 0, soaked: 0, turns: 0, casts: 0, activations: 0, returns: 0 });

export interface Mvp {
  name: string;
  /** The printing its player brought it as, for its art. */
  set?: string;
  num?: string;
  token: boolean;
  /** Why it won, in words: "Dealt 18 total damage". */
  headline: string;
  /** Everything it did, the biggest first. */
  feats: string[];
  /** The one thing it did more than any other card of yours; '' when nothing. */
  title: string;
}

type Deed = 'dealt' | 'soaked' | 'turns' | 'casts' | 'activations' | 'returns';

/** What a unit of each is worth when cards are compared, and the least that counts as a feat. */
const DEEDS: Record<Deed, { worth: number; from: number; say: (n: number) => string; title: string }> = {
  dealt: { worth: 1, from: 1, say: (n) => `dealt ${n} total damage`, title: 'Your biggest damage dealer' },
  soaked: { worth: 0.7, from: 1, say: (n) => `soaked ${n} damage and lived`, title: 'Your toughest survivor' },
  turns: { worth: 1.5, from: 2, say: (n) => `survived ${n} turns`, title: 'Longest on your battlefield' },
  casts: { worth: 2, from: 1, say: (n) => (n === 1 ? 'cast once' : `cast ${n} times`), title: 'Your most cast card' },
  activations: { worth: 2, from: 1, say: (n) => (n === 1 ? 'activated once' : `activated ${n} times`), title: 'Your most activated card' },
  returns: { worth: 5, from: 1, say: (n) => (n === 1 ? 'resurrected once' : `resurrected ${n} times`), title: 'Your most resurrected card' },
};
const NAMES = Object.keys(DEEDS) as Deed[];

const worthOf = (c: CardFeats, d: Deed): number => (c[d] >= DEEDS[d].from ? c[d] * DEEDS[d].worth : 0);
const scoreOfCard = (c: CardFeats): number => NAMES.reduce((n, d) => n + worthOf(c, d), 0);
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The standout of these cards; null when none did anything worth naming. */
export function pickMvp(cards: readonly CardFeats[]): Mvp | null {
  // A land stays on the battlefield by being a land: it has to have fought to count.
  const running = cards.filter((c) => c.name && (!c.land || c.dealt > 0));
  let best: CardFeats | null = null;
  for (const c of running) {
    const score = scoreOfCard(c);
    if (score <= 0) continue;
    const top = best ? scoreOfCard(best) : 0;
    if (!best || score > top || (score === top && (c.dealt > best.dealt || (c.dealt === best.dealt && c.name < best.name)))) best = c;
  }
  if (!best) return null;
  const won = best;
  const deeds = NAMES.filter((d) => worthOf(won, d) > 0).sort((a, b) => worthOf(won, b) - worthOf(won, a));
  const first = deeds[0]!;
  const second = deeds[1] && worthOf(won, deeds[1]) >= worthOf(won, first) * 0.4 ? deeds[1] : null;
  const headline = capital(DEEDS[first].say(won[first])) + (second ? ` & ${DEEDS[second].say(won[second])}` : '');
  const lead = deeds.find((d) => running.every((c) => c === won || c[d] < won[d]));
  return { name: won.name, token: won.token, headline, feats: deeds.map((d) => capital(DEEDS[d].say(won[d]))), title: lead && running.length > 1 ? DEEDS[lead].title : '' };
}
