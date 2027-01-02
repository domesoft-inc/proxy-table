// Adds a line to docs/PATCH-NOTES.md, what players read when the app starts after an update:
//   node scripts/patch-note.mjs <important|new|better|fixed> "<title>" "<what it means for a player>"
//   node scripts/patch-note.mjs released <x.y.z>   what is under "Next version" was released as that
//   node scripts/patch-note.mjs                    checks the file
// scripts/patch-note.test.mjs checks the file with the rest of the tests.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const FILE = new URL('../docs/PATCH-NOTES.md', import.meta.url);
/** In the order they are shown. */
export const KINDS = { important: 'Important', new: 'New', better: 'Better', fixed: 'Fixed' };
export const LIMITS = { title: 32, text: 150, perKind: 6 };
const NEXT = '## Next version';
const NOTE = /^- \*\*([^*]+):\*\* (.+)$/;

/** What is wrong with one note, in words for whoever wrote it. */
export function noteProblems(title, text) {
  const out = [];
  if (title.length > LIMITS.title) out.push(`"${title}": the title has ${title.length} characters, at most ${LIMITS.title}.`);
  if (text.length > LIMITS.text) out.push(`"${title}": the text has ${text.length} characters, at most ${LIMITS.text}. Details belong in docs/PLAYING.md.`);
  if (!/[.!?]$/.test(text)) out.push(`"${title}": end the text with a full stop.`);
  if (/[*`#\r\n]/.test(title + text) || title.trim() !== title || text.trim() !== text || title === '' || title.endsWith(':')) out.push(`"${title}": plain words on one line, with no Markdown and no colon after the title.`);
  return out;
}

/** What is wrong with the whole file; empty when it is as it should be. */
export function problems(file) {
  const out = [];
  const titles = Object.values(KINDS);
  let version = null;
  let kind = -1;
  let count = 0;
  let seen = new Set();
  for (const line of file.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      version = line.slice(3);
      [kind, count, seen] = [-1, 0, new Set()];
      if (line !== NEXT && !/^## \d+\.\d+\.\d+$/.test(line)) out.push(`"${line}": a version is "${NEXT}" or a number such as "## 0.1.24".`);
    } else if (version === null || line === '') continue;
    else if (line.startsWith('### ')) {
      const at = titles.indexOf(line.slice(4));
      if (at < 0) out.push(`"${line}": the headings are ${titles.join(', ')}.`);
      else if (at <= kind) out.push(`"${line}" in ${version}: each heading once, in the order ${titles.join(', ')}.`);
      [kind, count] = [Math.max(at, kind), 0];
    } else {
      const note = NOTE.exec(line);
      if (!note || kind < 0) {
        out.push(`"${line.slice(0, 60)}" in ${version}: each note is one line under a heading, "- **Title:** Text."`);
        continue;
      }
      out.push(...noteProblems(note[1], note[2]));
      if (seen.has(note[1].toLowerCase())) out.push(`"${note[1]}" is there twice in ${version}: change the first instead.`);
      seen.add(note[1].toLowerCase());
      if (++count === LIMITS.perKind + 1) out.push(`${titles[kind]} in ${version} has more than ${LIMITS.perKind} notes: join two, or leave out the one players will miss least.`);
    }
  }
  return out;
}

/** The file with the note at the end of its kind under "Next version"; one with the same title is replaced. */
export function addNote(file, kind, title, text) {
  if (!Object.hasOwn(KINDS, kind)) throw new Error(`The kinds are ${Object.keys(KINDS).join(', ')}.`);
  const wrong = noteProblems(title, text);
  if (wrong.length > 0) throw new Error(wrong.join('\n'));
  const eol = file.includes('\r\n') ? '\r\n' : '\n';
  const lines = file.replaceAll('\r\n', '\n').trimEnd().split('\n');
  if (!lines.includes(NEXT)) {
    const first = lines.findIndex((l) => l.startsWith('## '));
    if (first < 0) lines.push('', NEXT);
    else lines.splice(first, 0, NEXT, '');
  }
  const from = lines.indexOf(NEXT) + 1;
  const after = lines.findIndex((l, i) => i >= from && l.startsWith('## '));
  const to = after < 0 ? lines.length : after;
  const notes = Object.fromEntries(Object.values(KINDS).map((k) => [k, []]));
  let under = null;
  for (const line of lines.slice(from, to)) {
    if (line === '') continue;
    if (line.startsWith('### ')) under = notes[line.slice(4)] ?? null;
    else if (under) under.push(line);
    if (under === null) throw new Error(`Put this right first: "${line}"`);
  }
  const note = `- **${title}:** ${text}`;
  const same = (l) => NOTE.exec(l)?.[1].toLowerCase() === title.toLowerCase();
  const old = Object.values(notes).find((list) => list.some(same));
  if (old === notes[KINDS[kind]]) old.splice(old.findIndex(same), 1, note);
  else {
    old?.splice(old.findIndex(same), 1);
    notes[KINDS[kind]].push(note);
  }
  const section = Object.entries(notes).flatMap(([k, list]) => (list.length > 0 ? ['', `### ${k}`, '', ...list] : []));
  const rest = lines.slice(to);
  const result = [...lines.slice(0, from), ...section, ...(rest.length > 0 ? ['', ...rest] : []), ''].join('\n');
  const left = problems(result);
  if (left.length > 0) throw new Error(left.join('\n'));
  return result.replaceAll('\n', eol);
}

/** The file with what is under "Next version" kept as the notes of a released version. */
export function released(file, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Say which version, such as 0.1.24.');
  if (!/^## Next version\r?$/m.test(file)) throw new Error('There is nothing under "Next version".');
  if (file.split(/\r?\n/).includes(`## ${version}`)) throw new Error(`${version} has its notes already.`);
  return file.replace(/^## Next version(\r?)$/m, `## ${version}$1`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [kind, ...words] = process.argv.slice(2);
  try {
    const file = readFileSync(FILE, 'utf8');
    if (kind === undefined) {
      const found = problems(file);
      if (found.length > 0) throw new Error(found.join('\n'));
      console.log('The patch notes are fine.');
    } else {
      if (words.length !== (kind === 'released' ? 1 : 2)) throw new Error('node scripts/patch-note.mjs <important|new|better|fixed> "<title>" "<text>"\nnode scripts/patch-note.mjs released <x.y.z>');
      writeFileSync(FILE, kind === 'released' ? released(file, words[0]) : addNote(file, kind, words[0], words[1]));
      console.log(kind === 'released' ? `Kept as the notes of ${words[0]}.` : 'Added to docs/PATCH-NOTES.md.');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
