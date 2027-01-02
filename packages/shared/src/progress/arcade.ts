// The arcade: games of skill. A play costs a little; how much comes back goes by the score.

/** Each game's price, and the scores for Bronze, Silver, Gold and Platinum. */
export const ARCADE = {
  fishing: { cost: 30, goals: [120, 240, 400, 2000] },
  cars: { cost: 60, goals: [500, 700, 800, 815] },
  bikes: { cost: 60, goals: [500, 700, 800, 810] },
  karts: { cost: 60, goals: [500, 700, 800, 815] },
  hoops: { cost: 30, goals: [40, 80, 120, 210] },
  gridiron: { cost: 30, goals: [100, 200, 380, 560] },
  alley: { cost: 30, goals: [180, 280, 380, 700] },
  pusher: { cost: 30, goals: [10, 18, 28, 32] },
  bonk: { cost: 30, goals: [150, 260, 380, 1000] },
  halo: { cost: 30, goals: [60, 120, 200, 260] },
  hammer: { cost: 30, goals: [180, 240, 285, 295] },
  tower: { cost: 30, goals: [8, 14, 20, 40] },
  crypt: { cost: 30, goals: [200, 400, 650, 1400] },
  steps: { cost: 30, goals: [9_000, 13_000, 16_500, 19_000] },
  crossing: { cost: 30, goals: [15, 30, 50, 100] },
  swarm: { cost: 30, goals: [300, 700, 1200, 4000] },
} as const satisfies Record<string, { cost: number; goals: readonly [number, number, number, number] }>;
/** Games whose points were worth something else before: a best score from then is no longer one. */
const RULES: Partial<Record<string, number>> = { gridiron: 2, pusher: 2, steps: 2 };
/** The best score by today's rules; 0 without one. */
export const bestOf = (game: ArcadeGame, stats: { best?: number; rules?: number } | undefined): number => ((stats?.rules ?? 1) === (RULES[game] ?? 1) ? (stats?.best ?? 0) : 0);
/** Puts a score among the totals, where it is the best. */
export function keepBest(game: ArcadeGame, stats: { best?: number; rules?: number }, score: number): void {
  const best = Math.max(bestOf(game, stats), Math.round(score));
  if (!best) return;
  stats.best = best;
  if (RULES[game]) stats.rules = RULES[game];
}

export type ArcadeGame = keyof typeof ARCADE;
export const ARCADE_GAMES = Object.keys(ARCADE) as ArcadeGame[];
export const isArcade = (game: unknown): game is ArcadeGame => typeof game === 'string' && Object.hasOwn(ARCADE, game);

/** How many of the four goals a score reaches. */
export const arcadeStars = (game: ArcadeGame, score: number): number => ARCADE[game].goals.filter((g) => score >= g).length;
/** Bronze gives back the price and no more, so that easy rounds earn nothing; Silver pays it twice, Gold four times. */
export const arcadePays = (game: ArcadeGame, stars: number): number => ARCADE[game].cost * ([0, 1, 2, 4, 4][stars] ?? 0);
/** Whether it brings a chest too: Platinum does, one that can hold anything. */
export const arcadeChest = (stars: number): boolean => stars >= 4;
/** How long a game gives no other chest after one, so that an easy one is not played for nothing else. */
export const ARCADE_CHEST_HOURS = 6;
const CHEST_WAIT = ARCADE_CHEST_HOURS * 60 * 60 * 1000;
/** When each game last gave a chest. */
export type ArcadeChests = Partial<Record<ArcadeGame, number>>;
/** How long until a game gives a chest again; 0 when it does now. A time still to come (the clock was wrong then) counts for nothing. */
export function arcadeChestWait(given: ArcadeChests | undefined, game: ArcadeGame, now: number): number {
  const at = given?.[game];
  return at === undefined || at > now ? 0 : Math.max(0, at + CHEST_WAIT - now);
}

/** The horses, the favourite first. `chance` is in a hundred. */
export const HORSES = [
  { name: 'Gravy Train', silk: '#e8364f', coat: '#6b3d22', chance: 24 },
  { name: 'Duchess of Dip', silk: '#ffd23f', coat: '#2c211d', chance: 19 },
  { name: 'Captain Crouton', silk: '#2f7bff', coat: '#a86a35', chance: 16 },
  { name: 'Midnight Microwave', silk: '#a35bff', coat: '#1c1c26', chance: 13 },
  { name: 'Wobbly Table', silk: '#2fc46b', coat: '#8a5330', chance: 11 },
  { name: 'Soggy Bottom', silk: '#ff8a1e', coat: '#cfc6b8', chance: 8 },
  { name: 'Last Slice', silk: '#ffffff', coat: '#54301c', chance: 6 },
  { name: 'Sleepy Colander', silk: '#ff6bd6', coat: '#dcb98a', chance: 3 },
] as const;
/** The most that can be bet on a horse. */
export const HORSE_MOST = 1000;
export const horseBet = (bet: number): boolean => Number.isInteger(bet) && bet >= 1 && bet <= HORSE_MOST;
/** Times the bet a win on it pays, the bet among it. */
export const horsePays = (horse: number): number => Math.round((92 / HORSES[horse]!.chance) * 10) / 10;
export function pickHorse(random: () => number): number {
  let at = random() * 100;
  const hit = HORSES.findIndex((h) => (at -= h.chance) < 0);
  return hit < 0 ? 0 : hit;
}
