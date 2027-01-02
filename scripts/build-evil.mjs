// Writes packages/client/src/data/evilCards.txt: our evil scores of the real cards that players mind
// more than their text shows. Run it after changing the patterns in data/evil.ts, or once a year after
// EDHREC's salt vote. The votes come from MTGJSON's open card data (some 50 MB, kept in memory only):
// they are one ingredient, and neither they nor the cards' texts are saved.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { runnerImport } from 'vite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.join(root, 'packages', 'client', 'src', 'data');
/** Below this vote hardly anyone minds a card. */
const MINDED = 0.5;

const { cardEvil, withVotes } = (await runnerImport(path.join(data, 'evil.ts'), { configFile: false, root })).module;
const answer = await fetch('https://mtgjson.com/api/v5/AtomicCards.json.gz');
if (!answer.ok) throw new Error(`MTGJSON answered ${answer.status}`);
const { data: cards } = JSON.parse(gunzipSync(Buffer.from(await answer.arrayBuffer())));

const scores = new Map();
for (const [name, faces] of Object.entries(cards)) {
  const salt = Math.max(...faces.map((f) => f.edhrecSaltiness ?? 0));
  if (salt < MINDED || /\bBasic\b/.test(faces[0].type)) continue;
  // A card of two faces is one card or two in a Cockatrice folder: it is listed under each name.
  const whole = { name, typeLine: faces[0].type, text: faces.map((f) => f.text ?? '').join('\n') };
  const parts = faces.length > 1 ? faces.map((f) => ({ name: f.faceName ?? f.name, typeLine: f.type, text: f.text ?? '' })) : [];
  for (const card of [whole, ...parts]) {
    // "X // X", the same card printed on both sides: nobody's folder has it under that name.
    if (/^(.+) \/\/ \1$/.test(card.name)) continue;
    const { value } = cardEvil(card);
    const hundredths = Math.round(withVotes(value, salt) * 100);
    // What the text says anyway needs no line.
    if (hundredths > Math.round(value * 100)) scores.set(card.name, hundredths);
  }
}
const lines = [...scores].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, hundredths]) => `${hundredths} ${name}`);
writeFileSync(path.join(data, 'evilCards.txt'), lines.join('\n') + '\n');
console.log(`evilCards.txt: ${lines.length} cards`);
