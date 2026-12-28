// The log of a rules room, made readable: the engine writes a line for every step of every turn and
// for every land tapped for mana. Those stay in the log; by default they fold into one heading per
// turn, and "Every step" shows them again. Pure.

/** "Turn 4 (Ann): first main phase." */
export const STEP = /^Turn (\d+) \((.+)\): ([a-z -]+)\.$/;
/** The words a step line can end in (rules/src/log.ts). */
export const STEP_WORDS: ReadonlySet<string> = new Set([
  'untap step', 'upkeep', 'draw step', 'first main phase', 'beginning of combat', 'declare attackers step', 'declare blockers step',
  'first-strike damage step', 'combat damage step', 'end of combat step', 'second main phase', 'end step', 'cleanup step',
]);
/** "Plains becomes tapped.", "Ann adds {W} (white) from Plains." (no colon, so never a chat line). */
const DETAIL = /^[^:]+ (becomes tapped|becomes untapped|adds (\{[^}]+\})+( \([a-z, ]+\))?( from [^:]+)?)\.$/;
/** "Bear moves from Ann's graveyard to exile and ceases to exist." (tokens, and a leaving player's cards) */
const CEASES = /^[^:]+ moves from .+ and ceases to exist\.$/;
/** From this many such lines in a row they fold into one (a player leaving takes every card they own). */
const CEASE_RUN = 3;

export interface LogEntry {
  text: string;
  /** turn: a heading for a new turn; detail: a step or mana line, shown only with every step. */
  kind: 'line' | 'turn' | 'detail';
}

export function compactLog(log: readonly string[], everyStep: boolean): LogEntry[] {
  const out: LogEntry[] = [];
  let turn: string | null = null;
  for (let i = 0; i < log.length; i++) {
    const text = log[i]!;
    if (!everyStep && CEASES.test(text)) {
      let end = i;
      while (end < log.length && CEASES.test(log[end]!)) end++;
      if (end - i >= CEASE_RUN) {
        out.push({ text: end - i + ' cards leave the game and cease to exist ("Every step" lists them).', kind: 'line' });
        i = end - 1;
        continue;
      }
    }
    const step = STEP.exec(text);
    if (step) {
      if (step[1] !== turn) {
        turn = step[1]!;
        out.push({ text: 'Turn ' + step[1] + ' · ' + step[2], kind: 'turn' });
      }
      if (everyStep) out.push({ text, kind: 'detail' });
      continue;
    }
    if (DETAIL.test(text)) {
      if (everyStep) out.push({ text, kind: 'detail' });
      continue;
    }
    out.push({ text, kind: 'line' });
  }
  return out;
}
