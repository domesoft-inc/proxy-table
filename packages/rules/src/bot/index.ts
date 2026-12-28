// The computer player: decide() for its moves, remark() for its manners (docs/COMPUTER-PLAYER.md).
// Pure, like the rest of the package.
export { BOT_LEVELS, decide, newMemory, refused, type BotLevel, type BotMemory, type BotOptions } from './mind.js';
export { hearing } from './personas.js';
export { answer, dinged, visibleCard, notDoneRemark, LINES, newTalk, remark, type TalkMemory, type TalkOptions } from './banter.js';
export type { OwnCard } from './table.js';
