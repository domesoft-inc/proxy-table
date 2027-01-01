// The arcade: games of skill. A play costs a little; how much comes back goes by the score.

/** Each game's price, and the scores for Bronze, Silver, Gold and Platinum. */
export const ARCADE = {
  fishing: { cost: 10, goals: [120, 240, 400, 2000] },
  cars: { cost: 20, goals: [500, 700, 800, 815] },
  bikes: { cost: 20, goals: [500, 700, 800, 810] },
  karts: { cost: 20, goals: [500, 700, 800, 815] },
  hoops: { cost: 10, goals: [40, 80, 120, 210] },
  gridiron: { cost: 10, goals: [40, 80, 130, 2000] },
  alley: { cost: 10, goals: [180, 280, 380, 700] },
  pusher: { cost: 10, goals: [10, 18, 28, 32] },
  bonk: { cost: 10, goals: [150, 260, 380, 1000] },
  halo: { cost: 10, goals: [60, 120, 200, 260] },
  hammer: { cost: 10, goals: [180, 240, 285, 295] },
  tower: { cost: 10, goals: [8, 14, 20, 40] },
  crypt: { cost: 10, goals: [200, 400, 650, 1400] },
  steps: { cost: 10, goals: [3000, 6000, 9000, 18000] },
  crossing: { cost: 10, goals: [15, 30, 50, 100] },
  swarm: { cost: 10, goals: [300, 700, 1200, 4000] },
} as const satisfies Record<string, { cost: number; goals: readonly [number, number, number, number] }>;
export type ArcadeGame = keyof typeof ARCADE;
export const ARCADE_GAMES = Object.keys(ARCADE) as ArcadeGame[];
export const isArcade = (game: unknown): game is ArcadeGame => typeof game === 'string' && Object.hasOwn(ARCADE, game);

/** How many of the four goals a score reaches. */
export const arcadeStars = (game: ArcadeGame, score: number): number => ARCADE[game].goals.filter((g) => score >= g).length;
export const arcadePays = (game: ArcadeGame, stars: number): number => ARCADE[game].cost * ([0, 3, 6, 12, 12][stars] ?? 0);
/** Whether it brings a chest too: Platinum does, one that can hold anything. */
export const arcadeChest = (stars: number): boolean => stars >= 4;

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
