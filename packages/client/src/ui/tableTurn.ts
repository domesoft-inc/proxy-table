// The turn the whole table is on. The game counts every player's turn as one more; players count it
// once everyone has had theirs.

/**
 * 1 while the first round is being played. offset: what a rules game adds for turns passed by (of
 * players who left) and takes off for extra ones; the free table has neither.
 */
export const tableTurn = (number: number, seats: number, offset = 0): number => Math.max(1, Math.ceil((number + offset) / Math.max(1, seats)));

export const everyTurnTip = (number: number): string => `Number of turns for everybody: ${number}`;
