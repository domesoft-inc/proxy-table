// The words of an ability as players read them. A quoted ability ("creatures you control have '...'", a
// token made with one) is kept with "~" for whatever has it (CR 201.5): here that is written out.
import type { Derived } from './state.js';

/** For the text shown with the permanent itself: "this token", "this creature", "this emblem". */
export function ownWords(text: string, d: Pick<Derived, 'kind' | 'types'>): string {
  if (!text.includes('~')) return text;
  const noun = d.kind === 'token' ? 'token' : d.kind === 'emblem' ? 'emblem' : d.types.includes('creature') ? 'creature' : d.types.length === 1 ? String(d.types[0]) : 'permanent';
  return outside(text, 'this ' + noun).replace(/(^|\n|[.:!?] |— |• )this /g, (_m, lead: string) => lead + 'This ');
}

/** For the text shown apart from it (the stack, the log, a question): its name; nothing is changed when that is not known. */
export function namedWords(text: string, name: string | undefined): string {
  return name === undefined || name === '' ? text : outside(text, name);
}

/** Inside quotation marks is an ability of something else, whose "~" is that permanent. */
function outside(text: string, who: string): string {
  let quotes = 0;
  return text.replace(/ ?"|~/g, (m) => {
    if (m !== '~') { quotes += m === '"' ? -1 : 1; return m; }
    return quotes > 0 ? 'this permanent' : who;
  });
}
