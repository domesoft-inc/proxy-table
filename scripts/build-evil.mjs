// Writes packages/client/src/data/evilCards.txt: our evil scores of the real cards that players mind
// more, or less, than their text shows. Run it after changing the patterns in data/evil.ts, or once a year after
// EDHREC's salt vote. The votes come from MTGJSON's open card data (some 50 MB, kept in memory only):
// they are one ingredient, and neither they nor the cards' texts are saved.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { runnerImport } from 'vite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.join(root, 'packages', 'client', 'src', 'data');
/** A vote that moves a score by less than this needs no line. */
const MATTERS = 0.25;

const { cardEvil, withVotes } = (await runnerImport(path.join(data, 'evil.ts'), { configFile: false, root })).module;
const answer = await fetch('https://mtgjson.com/api/v5/AtomicCards.json.gz');
if (!answer.ok) throw new Error(`MTGJSON answered ${answer.status}`);
const { data: cards } = JSON.parse(gunzipSync(Buffer.from(await answer.arrayBuffer())));

const scores = new Map();
for (const [name, faces] of Object.entries(cards)) {
  const votes = faces.map((f) => f.edhrecSaltiness).filter((salt) => salt !== undefined);
  if (votes.length === 0 || /\bBasic\b/.test(faces[0].type)) continue;
  const salt = Math.max(...votes);
  // A card of two faces is one card or two in a Cockatrice folder: it is listed under each name.
  const whole = { name, typeLine: faces[0].type, text: faces.map((f) => f.text ?? '').join('\n'), cmc: faces[0].manaValue };
  const parts = faces.length > 1 ? faces.map((f) => ({ name: f.faceName ?? f.name, typeLine: f.type, text: f.text ?? '', cmc: f.manaValue })) : [];
  for (const card of [whole, ...parts]) {
    // "X // X", the same card printed on both sides: nobody's folder has it under that name.
    if (/^(.+) \/\/ \1$/.test(card.name)) continue;
    const { value } = cardEvil(card);
    const voted = withVotes(value, salt);
    if (Math.abs(voted - value) >= MATTERS) scores.set(card.name, Math.round(voted * 100));
  }
}
const lines = [...scores].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, hundredths]) => `${hundredths} ${name}`);
writeFileSync(path.join(data, 'evilCards.txt'), lines.join('\n') + '\n');
console.log(`evilCards.txt: ${lines.length} cards`);
