// The effects of a rules game: what its events set off, and what a refused choice shows.
import type { CardView } from '@proxytable/shared';
import { gainFor } from '../../audio/volumes.js';
import { motionLevel } from '../motion.js';
import type { RulesController } from '../rules/controller.js';
import * as act from './actions.js';
import { newMemory, perform, plan, printedKeywords, type Board, type Known } from './director.js';
import { mergeKeywords } from './spec.js';

const cardEl = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`main .card[data-iid="${CSS.escape(id)}"]`);

/** What is known of each object, kept after it leaves so its death can still be shown. */
function knowing(rules: RulesController): Board {
  const seen = new Map<string, Known>();
  const read = (id: string): Known | undefined => {
    const obj = rules.object(id);
    const r = obj?.rules;
    if (obj && r) {
      const text = r.abilities?.map((a) => a.text).join('\n') ?? '';
      seen.set(id, {
        fx: mergeKeywords(r.keywords ?? [], printedKeywords(text)),
        colors: r.colors,
        controller: obj.controller,
        toughness: r.pt?.[1] ?? null,
        damage: r.damage,
      });
    }
    return seen.get(id);
  };
  const ids = (): string[] => (rules.view?.battlefield ?? []).map((o) => o.id);
  return {
    get: read,
    creatures: (seat) => ids().filter((id) => read(id)?.controller === seat && rules.object(id)?.rules?.types.includes('creature') === true),
    attackers: () => ids().filter((id) => rules.object(id)?.rules?.attacking != null),
  };
}

const boards = new WeakMap<RulesController, Board>();
const boardOf = (rules: RulesController): Board => {
  let board = boards.get(rules);
  if (!board) boards.set(rules, (board = knowing(rules)));
  return board;
};

export function liveEffects(rules: RulesController): (events: readonly { e: unknown }[]) => void {
  const memory = newMemory();
  return (events) => {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    act.stage.volume = gainFor('cards');
    const board = boardOf(rules);
    const steps = plan(events.map((event) => event.e as { k: string }), board, memory);
    // Not saved up while nobody can see the table: they would run into each other. The table's own
    // sounds (audio/register.ts) still say what happens.
    if (act.unseen()) return;
    // After the table has been redrawn for the same news.
    if (steps.length > 0) setTimeout(() => void perform(steps, board), 60);
  };
}

/** A click the question will not take shows why: a wall, the air, or a ward. */
export function fxRefused(rules: RulesController, card: CardView, el: HTMLElement): void {
  const draft = rules.draft;
  if (!draft || motionLevel() !== 'full') return;
  const board = boardOf(rules);
  const who = board.get(card.iid);
  if (!who) return;
  const has = (id: string): boolean => (who.fx.ids as string[]).includes(id);
  const asked = draft.prompt.body.k;
  if (asked === 'attackers' && has('defender') && card.owner === rules.seat) return void act.defenderClank(el);
  if (asked === 'blockers' && card.owner === rules.seat && !has('flying') && !has('reach')) {
    const attackers = board.attackers();
    const flyer = attackers.every((id) => board.get(id)?.fx.ids.includes('flying')) ? cardEl(attackers[0] ?? '') : null;
    if (flyer) return void act.bounce(el, flyer);
  }
  if (asked === 'targets' && !draft.candidates().objs.has(card.iid)) {
    const from = document.querySelector<HTMLElement>('.stack-panel') ?? document.querySelector<HTMLElement>('[data-life-seat="' + rules.seat + '"]');
    if (!from) return;
    if (has('shroud')) void act.shroud(el, from);
    else if (who.controller !== rules.seat && has('hexproof')) void act.hexproof(el, from);
    else if (has('protection')) void act.protection(el, from, who.fx.protection[0]);
  }
}

/** A lone blocker on a menace attacker is warned. */
export function fxMenace(rules: RulesController): void {
  const draft = rules.draft;
  if (!draft || draft.prompt.body.k !== 'blockers' || motionLevel() !== 'full') return;
  const board = boardOf(rules);
  const planned = new Map<string, string[]>();
  for (const [blocker, attacked] of draft.blocks) for (const a of attacked) planned.set(a, [...(planned.get(a) ?? []), blocker]);
  for (const [attacker, blockers] of planned) {
    if (blockers.length !== 1 || !board.get(attacker)?.fx.ids.includes('menace')) continue;
    const a = cardEl(attacker);
    const b = cardEl(blockers[0]!);
    if (a && b) void act.menace(a, [b]);
  }
}
