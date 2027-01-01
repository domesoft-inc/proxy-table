// The words for extra turns and phases, skipping, ending the turn and leaving combat (explain.ts).
import type { EffectIR, ObjectFilter, PlayerRef, Quantity, Ref, RuleModIR, SkipWhat, StepIR } from '../ir.js';

type TurnStep = Extract<StepIR, { op: 'extraTurn' | 'extraPhase' | 'endTurn' | 'endCombat' | 'skip' | 'removeFromCombat' }>;
export interface TurnWords { ref: (r: Ref) => string; filter: (f: ObjectFilter) => string; player: (p: PlayerRef) => string; amount: (q: Quantity) => string; chain: (e: EffectIR) => string }

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = (n: number): string => NUMBERS[n] ?? String(n);
const UNIT: Readonly<Record<SkipWhat, [string, string]>> = {
  turn: ['turn', 'turns'], untap: ['untap step', 'untap steps'], upkeep: ['upkeep step', 'upkeep steps'], draw: ['draw step', 'draw steps'], combat: ['combat phase', 'combat phases'],
};
const phasesText = (phases: Extract<StepIR, { op: 'extraPhase' }>['phases']): string =>
  phases.map((p) => 'an additional ' + p + (p === 'upkeep' || p === 'end' ? ' step' : ' phase')).join(' followed by ');

export function turnStepText(s: TurnStep, w: TurnWords): string {
  switch (s.op) {
    case 'extraTurn': {
      const n = s.n ?? 1;
      const heads = typeof n === 'object' && 'bound' in n && n.bound === 'heads';
      const vote = typeof n === 'object' && 'bound' in n && n.bound.startsWith('votes:') ? n.bound.slice(6) : null;
      const turns = heads || vote !== null ? 'an extra turn' : typeof n !== 'number' ? w.amount(n) + ' extra turns' : n === 1 ? 'an extra turn' : num(n) + ' extra turns';
      const first = (vote !== null ? 'for each ' + vote + ' vote, ' : '') + (s.who === 'you' ? 'take ' : w.player(s.who) + ' takes ') + turns + ' after this one' + (heads ? ' for each coin that came up heads' : '');
      if (s.skip) return first + '. Skip the ' + UNIT[s.skip][0] + ' of that turn';
      return s.atEndStep ? first + ". At the beginning of that turn's end step, " + w.chain(s.atEndStep) : first;
    }
    case 'extraPhase':
      if (s.n !== undefined) return 'you get ' + w.amount(s.n) + ' additional ' + s.phases[0] + ' steps after this phase';
      if (s.soon) return (s.yours ? 'you get' : 'there is') + ' an additional upkeep step after this step';
      if (s.phases[0] === 'end') return 'there is an additional end step after this step';
      if (s.untapEach || s.after) return (s.after ? 'after the second main phase this turn, there is ' : 'after this phase, there is ') + phasesText(s.phases) + (s.untapEach ? '. At the beginning of that combat, untap ' + w.ref({ t: 'each', filter: s.untapEach }) : '');
      if (s.sent) return 'after this phase, there is ' + phasesText(s.phases) + '. Each of those creatures attacks that combat if able. They can\'t attack you or planeswalkers you control that combat';
      if (s.onlyAttack) return 'after this phase, there is ' + phasesText(s.phases) + '. Only ' + w.filter(s.onlyAttack) + ' can attack during that combat phase';
      return s.untap ? 'untap ' + w.ref(s.untap) + ' after this phase and there is ' + phasesText(s.phases) : 'after this phase, there is ' + phasesText(s.phases);
    case 'endTurn': return 'end the turn';
    case 'endCombat': return 'end the combat phase';
    case 'skip': {
      if (s.allOfTurn) return w.player(s.who) + ' skips all combat phases of their next turn';
      const n = s.n ?? 1;
      const unit = UNIT[s.unit][n === 1 ? 0 : 1];
      if (typeof n === 'object' && 'bound' in n && n.bound === 'heads') return (s.who === 'you' ? 'skip your next ' : w.player(s.who) + ' skips their next ') + UNIT[s.unit][0] + ' for each coin that came up heads';
      return (s.who === 'you' ? 'skip your next ' : w.player(s.who) + ' skips their next ') + (n === 1 ? '' : (typeof n === 'number' ? num(n) : w.amount(n)) + ' ') + unit + (s.thisTurn ? ' this turn' : '');
    }
    case 'removeFromCombat': return 'remove ' + w.ref(s.what) + ' from combat';
  }
}

export function skipRuleText(r: Extract<RuleModIR, { k: 'skip' }>): string {
  if (r.what === 'extraTurn') return 'If ' + (r.who === 'eachOpponent' ? 'an opponent' : r.who === 'you' ? 'you' : 'a player') + ' would begin an extra turn, that player skips that turn instead';
  if (r.who === 'you') return 'Skip your ' + UNIT[r.what][0];
  return (r.who === 'eachOpponent' ? 'Your opponents' : 'Players') + ' skip their ' + UNIT[r.what][1];
}
