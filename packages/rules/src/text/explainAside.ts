// Words for what is done with cards an effect set aside (ir.ts Ref aside, StepIR putRest, chooses
// aside, castNow of them), as grammar/aside.ts reads them.
import type { Comparison, ObjectFilter, PileFate, Quantity, Ref, StepIR } from '../ir.js';

type FilterText = (f: ObjectFilter, many?: boolean) => string;
type Total = { stat: 'power' | 'toughness' | 'manaValue'; n: Quantity };
const total = (t: Total | undefined): string => (t === undefined ? '' : ' with total ' + (t.stat === 'manaValue' ? 'mana value' : t.stat) + ' ' + (typeof t.n === 'number' ? t.n : 'X') + ' or less');

export function putRestText(s: Extract<StepIR, { op: 'putRest' }>): string {
  const to = s.to === 'hand' ? "into its owner's hand" : s.to === 'graveyard' ? "into its owner's graveyard" : "on the bottom of its owner's library" + (s.to === 'bottomRandom' ? ' in a random order' : '');
  // (Only cards of one's own library are set aside so.)
  if (s.all) return 'put the exiled cards ' + to.replace("its owner's", "their owner's");
  if (s.hits && s.to === 'hand') return 'put it into your hand';
  return s.hits ? 'if it is still there, put that card ' + to : 'put the rest ' + to.replace("its owner's", "their owner's");
}

/** "With mana value X or less", "with mana value less than X": X being how many cards were taken. */
export const keptX = (s: Extract<StepIR, { op: 'castNow' }>): boolean => typeof s.mv?.n === 'object' && 'bound' in s.mv.n && s.mv.n.bound === 'takenX';
const X_IS: Readonly<Record<Comparison, string>> = { '<': 'less than X', '<=': 'X or less', '=': 'X', '>=': 'X or greater', '>': 'greater than X', '!=': 'other than X' };
/** "an instant or sorcery card from among them", "any number of cards from among them". */
export function castAsideText(s: Extract<StepIR, { op: 'castNow' }>, filterText: FilterText): string {
  // "Vehicle or artifact creature spell": each kind is said of a spell.
  const kinds = s.only?.anyOf && Object.keys(s.only).length === 1 ? s.only.anyOf.map((f) => filterText({ ...f, zone: 'stack' }, s.any === true)).join(' or ') : null;
  const kind = kinds !== null ? kinds : s.only ? filterText({ ...s.only, zone: 'stack' }, s.any === true) : s.any ? 'spells' : 'spell';
  return (s.maxOf !== undefined ? 'up to X ' : s.max !== undefined ? 'up to ' + s.max + ' ' : s.any ? 'any number of ' : /^[aeiou]/i.test(kind) ? 'an ' : 'a ') + kind + (keptX(s) && s.mv ? ' with mana value ' + X_IS[s.mv.cmp] : '') + ' from among them';
}

/** "you may put a permanent card from among them onto the battlefield"; null for a choice with anything else after it. */
export function takeAsideText(s: Extract<StepIR, { op: 'chooses' }>, next: StepIR | undefined, filterText: FilterText, article: (w: string) => string): string | null {
  if (next?.op !== 'move' || next.what.t !== 'it') return null;
  const many = s.n !== 1;
  // "A creature card with mana value 3 or less": the noun before what qualifies it.
  const noun = many ? ' cards' : ' card';
  const bare = filterText(s.filter, false);
  const kind = (/\bcards?\b/.test(bare) ? bare.replace(/ ?\bcards?\b/, noun) : bare.replace(/(?= with(?:out)? | that | named |$)/, noun)).trim();
  // Without "up to" one has to be put there: nobody is asked whether.
  return (s.upTo ? 'you may ' : '') + 'put ' + (many ? 'any number of ' + kind : article(kind)) + total(s.atMost) + ' from among them '
    + (next.to === 'hand' ? 'into your hand' : 'onto the battlefield' + (!s.upTo && next.under === 'you' ? ' under your control' : '') + (next.tapped ? ' tapped' : '') + (next.counters ? ' with ' + (next.counters.n === 1 ? 'a ' + next.counters.kind + ' counter' : next.counters.n + ' ' + next.counters.kind + ' counters') + ' on it' + (next.countersIf ? ' if it is ' + article(filterText(next.countersIf, false)) : '') : ''));
}

const PILE_GOES: Readonly<Record<PileFate, string>> = {
  hand: 'put into your hand', graveyard: 'put into your graveyard', library: 'shuffled into your library', exile: 'exiled', battlefield: 'put onto the battlefield',
  sacrifice: 'sacrificed', destroy: 'destroyed', destroyForGood: "destroyed and can't be regenerated", stays: 'left alone', bottom: 'put on the bottom of your library in any order',
};
/** Piles you make, and cards another player chooses among (StepIR piles); null for the piles an opponent makes. */
export function pilesText(s: Extract<StepIR, { op: 'piles' }>, words: { ref: (r: Ref) => string; player: string; filter: (f: ObjectFilter) => string }): string | null {
  // Piles an opponent makes of permanents or cards that are then played, or go elsewhere than a hand and a graveyard.
  if (!s.pick && s.maker !== 'you' && (s.one === 'stays' || s.one === 'battlefield')) return 'that player separates those cards into two piles, and you choose one' + (s.one === 'stays' ? '' : ': that pile is ' + PILE_GOES[s.one] + ' and the other is ' + PILE_GOES[s.other]);
  if (!s.pick && s.maker !== 'you' && s.secret) return 'that player separates those cards into a face-down pile and a face-up pile, and you put one pile into your ' + s.one + ' and the other into your ' + s.other;
  if (!s.pick && s.maker !== 'you') return null;
  const what = s.of ? words.ref(s.of) : 'those cards';
  const rest = s.other === 'stays' ? '' : (s.pick ? ' and the rest are ' : ' and the other is ') + PILE_GOES[s.other];
  if (s.pick) return words.player + ' chooses ' + (s.pick.filter ? words.filter(s.pick.filter) + ' among them' : s.pick.n + ' of them') + ': what is chosen is ' + PILE_GOES[s.one] + rest;
  return 'separate ' + what + (s.secret ? ' into a face-down pile and a face-up pile, and ' : ' into two piles, and ') + words.player + ' chooses one: that pile is ' + PILE_GOES[s.one] + rest;
}
