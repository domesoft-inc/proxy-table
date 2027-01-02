// Set-up that checks itself as it goes, and throws when something is not as the test needs it.
import type { GameEvent } from '../events.js';
import type { AbilityIR } from '../ir.js';
import type { GameState } from '../state.js';
import { compileText } from '../text/compile.js';
import { wood } from './cards.js';
import type { PlayTable } from './play.js';
import { playedWhole, readings } from './play.js';
import type { CardSpec, ScenarioOptions } from './scenario.js';

/** The one ability this text has. */
export const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  if (got.length !== 1) throw new Error(text + ': ' + got.length + ' abilities, not one');
  return got[0] as AbilityIR;
};
/** The card, every ability of which was understood; one with text must have an ability to show for it. */
export const allUnderstood = (c: CardSpec, text: string): CardSpec => {
  if (readings(c).some((r) => r !== 'understood')) throw new Error(text + ': read as ' + readings(c).join(', '));
  if (text !== '' && c.extra.length === 0) throw new Error(text + ': nothing was read');
  return c;
};
/** The first player's main phase with these on the battlefield and in hand, each of the first player's cards understood. */
export const readTable = (mine: CardSpec[], hand: CardSpec[] = [], theirs: CardSpec[] = [], more: ScenarioOptions = {}): PlayTable => {
  for (const c of [...mine, ...hand]) if (readings(c).some((r) => r !== 'understood')) throw new Error(c.card.name + ': read as ' + readings(c).join(', '));
  return playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
/** Plays on with every default, and the game must get there within that many actions. */
export const reach = (t: PlayTable, done: (s: GameState) => boolean, max: number): GameEvent[] => {
  const events = t.d.run(done, max);
  if (!done(t.sc.state)) throw new Error('the game did not get there');
  return events;
};
