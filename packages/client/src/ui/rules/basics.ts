// The few small things the table needs of the rules package while it loads, each from its own file. The
// package's front door (@proxytable/rules) brings the whole engine and the card-text compiler, over a
// megabyte before it is shrunk: it is only for code that is fetched when it is needed (the offline
// room, the deck editor's readings, tokenReader.ts). Types may come from there; they leave nothing behind.
export { chosenWords } from '../../../../rules/src/chosen.js';
export { KEYWORD_IDS } from '../../../../rules/src/ir.js';
export { defKey } from '../../../../rules/src/library.js';
export { STEPS } from '../../../../rules/src/state.js';
export { parseLoyalty, parsePT, parseTypeLine } from '../../../../rules/src/typeLine.js';
