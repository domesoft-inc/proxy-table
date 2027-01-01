// "Venture into the dungeon" and "you take the initiative" (CR 701.49, 727; dungeons.ts).
import { makePrompt } from '../agenda.js';
import { DUNGEONS, completeDungeon, dungeonsFor, enterDungeon, moveMarker, roomOf, takeInitiative } from '../dungeons.js';
import type { Answer } from '../prompts.js';
import { playerOf, zoneList } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, players } from './context.js';
import { showForNow } from './looks.js';

/** CR 701.49a-d: into the next room, asked where the arrows part, or into a dungeon that the player chooses. */
export function venture(run: Run, step: StepOf<'venture'>, answers: Answer[] | null): Out {
  const { state, you } = run;
  const said = answers?.[0]?.k === 'modes' ? answers[0].modes[0] ?? 0 : null;
  const choose = (title: string, texts: string[]): Out => askFor(run, makePrompt(state, {
    seat: you, for: run.obj.id, title, body: { k: 'modes', min: 1, max: 1, texts }, default: { k: 'modes', modes: [0] },
  }));
  const at = playerOf(state, you).dungeon;
  const next = roomOf(state, you)?.to ?? [];
  if (at && next.length > 0) {
    const rooms = DUNGEONS[at.name];
    if (next.length > 1 && said === null) return choose('choosing the next room of ' + at.name, next.map((r) => rooms[r]?.name + ': ' + rooms[r]?.text));
    moveMarker(state, you, next[said ?? 0] ?? next[0] as number);
    return 'next';
  }
  // On the last room the dungeon is completed first (CR 701.49c).
  completeDungeon(state, you);
  const names = dungeonsFor(step.undercity === true);
  if (names.length > 1 && said === null) return choose('choosing a dungeon', names.map((n) => n + ' (' + DUNGEONS[n].length + ' rooms, the first: ' + DUNGEONS[n][0]?.text + ')'));
  enterDungeon(state, you, names[said ?? 0] ?? names[0] as typeof names[number]);
  return 'next';
}

export function takeInitiativeStep(run: Run, step: StepOf<'takeInitiative'>): Out {
  const seats = players(run, step.who, step.whoRef);
  if (seats.length > 1) return MANUAL('Only one player can have the initiative: say who takes it, with a fix.');
  if (seats[0] !== undefined) takeInitiative(run.state, seats[0]);
  return 'next';
}

export function drawn(run: Run, step: StepOf<'_drawn'>): Out {
  const hand = zoneList(run.state, 'hand', run.you);
  if (step.at === 'before') { run.memo.handBefore = [...hand]; return 'next'; }
  const before = run.memo.handBefore ?? [];
  delete run.memo.handBefore;
  run.memo.them = hand.filter((id) => !before.includes(id));
  showForNow(run, run.memo.them, 'all');
  return 'next';
}
