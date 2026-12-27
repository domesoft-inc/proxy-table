// What the UI themes are called and where each one is set: all the item list needs of them. Nothing
// is drawn here and no colour is worked out, so this file is small and is loaded when the app
// starts; the themes themselves (uiThemes.ts, with the forty places) are fetched when one is worn
// or looked at.
import type { Rarity } from '../cosmetics/types.js';
import { QUALITY } from './names.js';
import { SLOTS_OF_ONE_TYPE, type SetTheme, type Slot } from './spec.js';

export interface ThemeEntry {
  id: string;
  name: string;
  rarity: Rarity;
  blurb: string;
  flavour: SetTheme;
  /** 0 common .. 5 super epic legendary: how finely it is drawn, and how the app is dressed. */
  tier: number;
  /** Which of the theme's ten places, and the hour. */
  place: number;
  when: number;
}

const NAMES: Record<SetTheme, readonly string[]> = {
  hoops: ['Blacktop', 'Locker Room', 'Hardwood', 'Rucker Park', 'Courtside', 'Jumbotron', 'Draft Night', 'Buzzer Beater', 'Parquet', 'Finals'],
  scrolls: ['Whiterun', 'Solitude', 'Windhelm', 'Riften', 'Markarth', 'Winterhold', 'Riverwood', 'Blackreach', 'Vivec', 'Sovngarde'],
  usa: ['Texas', 'New York', 'Grand Canyon', 'Route 66', 'Alaska', 'Yellowstone', 'Philadelphia', 'New Orleans', 'Vegas', 'Capitol Hill'],
  magic: ['Academy', 'Swamp', 'Island', 'Mountain', 'Forest', 'Plains', 'Phyrexia', 'Zendikar', 'Ravnica', 'The Void'],
};

/** The five places a theme shows off at the top tier; the other five are its legendaries. */
const FLAGSHIPS: Record<SetTheme, readonly number[]> = { hoops: [9, 0, 5, 2, 7], scrolls: [0, 9, 5, 7, 2], usa: [9, 1, 2, 8, 4], magic: [9, 0, 3, 7, 2] };

const ADJECTIVES: readonly (readonly string[])[] = [['Crayon', 'Scribbled', 'Finger-Painted'], ['Notebook', 'Sketched'], ['Studio'], ['Arcade'], ['Golden'], ['Living']];
const HOURS = ['', ' by Night', ' at Dawn'];

/** The place and hour a slot gets. */
function where(slot: Slot): [number, number] {
  const flagships = FLAGSHIPS[slot.theme.id];
  if (slot.tier === 5) return [flagships[slot.n % 5]!, 0];
  if (slot.tier === 4) return [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((i) => !flagships.includes(i))[slot.n % 5]!, 0];
  // Commons and uncommons go round the ten again at other hours.
  if (slot.tier < 2) return [(slot.n + slot.tier * 5) % 10, Math.floor(slot.n / 10)];
  return [slot.n % 10, 0];
}

export const THEME_LIST: readonly ThemeEntry[] = SLOTS_OF_ONE_TYPE.map((slot) => {
  const [place, when] = where(slot);
  const words = ADJECTIVES[slot.tier]!;
  return {
    id: `theme-${slot.theme.id}-${slot.tier}-${slot.n}`,
    name: `${words[slot.n % words.length]!} ${NAMES[slot.theme.id][place]!}${HOURS[when]}`,
    rarity: slot.rarity,
    blurb: QUALITY[slot.tier]!,
    flavour: slot.theme.id,
    tier: slot.tier,
    place,
    when,
  };
});
