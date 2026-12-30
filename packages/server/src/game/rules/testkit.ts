// Shared setup for the rules-room tests: invented cards (never the group's own), decks, rooms with
// fake connections, and a simple player that answers from its own view the way a client would.
import type { CardRef, RulesCard, RulesServerMsg } from '@proxytable/shared';
import type { Action, SeatView } from '@proxytable/rules';
import { Game } from '../../game.js';
import { RoomRegistry, type Room } from '../../rooms.js';
import { ManualClock } from '../../clock.js';
import { keys, seeded } from '../testkit.js';
import { RulesRoom } from './host.js';

const card = (over: Partial<RulesCard> & Pick<RulesCard, 'name' | 'typeLine'>): RulesCard => ({
  text: '', mainType: over.typeLine.split(' — ')[0]!.split(' ').at(-1)!, manaCost: '', colors: [], colorIdentity: [],
  layout: 'normal', side: 'front', isToken: false, related: [], ...over,
});

const pad = (n: number): string => String(n).padStart(3, '0');
const KEYWORDS = ['Flying', 'Trample', 'Vigilance', 'Haste', 'Reach', 'Deathtouch', 'Lifelink', 'First strike', 'Menace', ''];

/**
 * A 40-card invented deck for one tag, every card named uniquely and matching NAME_PATTERN, so a
 * name can be searched for in raw frames: 16 Forests, 22 green creatures with Stage 1 keywords,
 * one card nothing reads, and a legendary commander. Lands are named <tag>L000, creatures
 * <tag>N000, the unread one <tag>U000, the commander <tag>K000.
 */
export function rulesCards(tag: string): RulesCard[] {
  const lands = Array.from({ length: 16 }, (_, i) => card({ name: tag + 'L' + pad(i), typeLine: 'Land — Forest', mainType: 'Land' }));
  const creatures = Array.from({ length: 22 }, (_, i) => {
    const cost = i % 3 === 0 ? '{G}' : i % 3 === 1 ? '{1}{G}' : '{2}{G}';
    const size = 1 + (i % 3);
    return card({ name: tag + 'N' + pad(i), typeLine: 'Creature — Beast', manaCost: cost, colors: ['G'], colorIdentity: ['G'], text: KEYWORDS[i % KEYWORDS.length]!, pt: size + '/' + size });
  });
  const odd = card({ name: tag + 'U000', typeLine: 'Sorcery', manaCost: '{G}', colors: ['G'], text: 'Zorble the flarn twice.' });
  const commander = card({ name: tag + 'K000', typeLine: 'Legendary Creature — Elf Druid', manaCost: '{1}{G}', colors: ['G'], colorIdentity: ['G'], text: 'Vigilance', pt: '2/3' });
  return [...lands, ...creatures, odd, commander];
}

/** Matches every card name rulesCards makes, for tags of the form S0..S9. */
export const NAME_PATTERN = /S\d[LNUK]\d\d\d/g;

/** The deck message for rulesCards(tag): every card once, the commander in the command zone. */
export function rulesDeck(tag: string): { t: 'deck'; cards: CardRef[]; commanders: CardRef[] } {
  const ref = (name: string): CardRef => ({ name, set: 'RUL', num: '1' });
  const all = rulesCards(tag);
  return { t: 'deck', cards: all.filter((c) => !c.name.endsWith('K000')).map((c) => ref(c.name)), commanders: [ref(tag + 'K000')] };
}

/** A rules game with seeded randomness and the rules host, as the server makes one. */
export function rulesGame(seed = 1, settings: Partial<import('@proxytable/shared').GameSettings> = {}): Game {
  return new Game({ rng: seeded(seed), settings, newSeatKey: keys(), mode: 'rules', rulesHost: (g) => new RulesRoom(g) });
}

/** A registry whose rooms are rules rooms on a ManualClock, as rooms.ts makes them for the server. */
export function rulesRegistry(seed = 1, flavor: () => number = seeded(seed + 1000)): { reg: RoomRegistry; clock: ManualClock } {
  const clock = new ManualClock();
  const reg = new RoomRegistry({
    ttlMs: 30 * 60_000,
    unstartedTtlMs: 2 * 60_000,
    maxRooms: 10,
    seatGraceMs: 60_000,
    makeGame: (mode) => new Game({ rng: seeded(seed), newSeatKey: keys(), mode, rulesHost: (g) => new RulesRoom(g) }),
    now: clock.now,
    timers: clock,
    flavor,
  });
  return { reg, clock };
}

export type RulesMsg = RulesServerMsg<SeatView, unknown, Action>;

/** The latest rulesView in a list of messages, or null. */
export function lastView(msgs: readonly unknown[]): SeatView | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i] as RulesMsg;
    if (m.t === 'rulesView') return m.view;
  }
  return null;
}

/**
 * What a simple client would do with this view: answer its prompt with the default (cancel a
 * payment it cannot make), else pass. null when the seat has nothing to do.
 */
export function defaultMove(view: SeatView): Action | null {
  const p = view.myPrompt;
  if (p) {
    if (p.body.k === 'pay' && p.body.plan === null) return { t: 'cancel' };
    return { t: 'answer', prompt: p.id, answer: p.default };
  }
  return view.myActions.find((h) => h.action.t === 'pass')?.action ?? null;
}

/** The seat the game waits on first, from a view everyone gets. */
export function waitedOn(view: SeatView): number | null {
  return view.waiting[0]?.seat ?? null;
}

export type { Room };
