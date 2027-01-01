// Words for copying a spell and for a copy's exceptions (ir.ts StepIR copySpell, TokenSpec except),
// as grammar/copies.ts reads them back. explain.ts calls these.
import type { ObjectFilter, Quantity, Ref, StepIR } from '../ir.js';
import type { Modification } from '../state.js';
import { COLOR_NAMES } from './grammar/vocab.js';

const times = (n: Quantity | undefined, say: (q: Quantity) => string): string => {
  if (n === undefined || n === 1) return '';
  if (n === 2) return ' twice';
  if (typeof n === 'number') return ' ' + n + ' times';
  if ('x' in n && Object.keys(n).length === 1) return ' X times';
  if ('bound' in n && n.bound === 'castBefore') return ' for each spell cast before it this turn';
  if ('bound' in n) return ' that many times';
  if ('turned' in n) return ' for each other ' + say({ ...n, butIt: true }).replace(/^the number of (.*?) spells\b/, '$1 spell').replace(/ this turn$/, (n.butIt === 'before' ? ' before it' : '') + ' this turn');
  return ' a number of times equal to ' + say(n);
};

export function copySpellText(s: Extract<StepIR, { op: 'copySpell' }>, refText: (r: Ref) => string, by: string | null, say: (q: Quantity) => string, filterWords: (f: ObjectFilter) => string): string {
  const many = s.n !== undefined && s.n !== 1;
  const subject = by === null ? (s.optional ? 'you may copy ' : 'copy ') : by + (s.optional ? ' may copy ' : ' copies ');
  const what = s.what.t === 'it' ? 'that spell' : refText(s.what);
  const who = by === null ? 'You' : 'They';
  if (s.aim && 'each' in s.aim) {
    const { controller, ...f } = s.aim.each;
    return subject + what + ' for each other ' + filterWords(f) + (s.aim.players ? ' or player' : '') + (controller === undefined ? '' : by === null ? ' you control' : ' they control') + ' that spell could target. Each copy targets a different one of them' + aimedExcept(s.except, true);
  }
  if (s.aim) return subject + what + '. The copy targets ' + (s.aim.at.t === 'it' ? 'that token' : refText(s.aim.at)) + aimedExcept(s.except, false);
  return subject + what + times(s.n, say) + exceptText(s.except, many) + (s.newTargets ? '. ' + who + ' may choose new targets for the ' + (many ? 'copies' : 'copy') : '');
}

/** The exceptions of a copy whose target is said in a sentence of its own: another sentence after that one. */
function aimedExcept(mods: readonly Modification[] | undefined, many: boolean): string {
  const said = exceptText(mods, many).replace(/^, except /, '');
  return said === '' ? '' : '. ' + said.replace(/^(?:it|they)\b/, many ? 'The copies' : 'The copy');
}

/** ", except it isn't legendary and it's a 1/1" (CR 707.9); '' with no exceptions. */
export function exceptText(mods: readonly Modification[] | undefined, many: boolean): string {
  if (!mods || mods.length === 0) return '';
  const it = many ? 'they' : 'it';
  const is = many ? 'they are' : "it's";
  const article = (w: string): string => (many ? '' : /^[aeiou]/i.test(w) ? 'an ' : 'a ');
  const parts = mods.map((m): string => {
    switch (m.k) {
      case 'removeTypes': {
        const words = [...m.supertypes, ...m.types, ...m.subtypes];
        return words.length === 1 ? (many ? "they aren't " : "it isn't ") + words[0] : it + ' ' + (many ? 'lose' : 'loses') + ' ' + words.join(', ');
      }
      case 'addTypes': {
        if (m.chosen) return is + ' the chosen type in addition to ' + (many ? 'their' : 'its') + ' other types';
        const words = [...m.supertypes, ...m.subtypes, ...m.types].join(' ');
        // "it's legendary in addition to its other types": a supertype alone takes no article.
        return is + ' ' + (m.subtypes.length + m.types.length === 0 ? '' : article(words)) + words + ' in addition to ' + (many ? 'their' : 'its') + ' other types';
      }
      case 'setPT': return is + ' ' + (m.power === null ? '' : String(m.power)) + '/' + (m.toughness === null ? '' : String(m.toughness));
      case 'setTypes': { const words = [...(m.subtypes ?? []), ...(m.types ?? [])].join(' '); return is + ' ' + article(words) + words + (m.types ? ' and ' + (many ? 'lose' : 'loses') + ' all other card types' : ''); }
      case 'setColors': return is + ' ' + (m.colors.length === 5 ? 'all colors' : m.colors.length === 0 ? 'colorless' : m.colors.map((c) => COLOR_NAMES[c]).join(' and '));
      case 'addColors': return is + ' ' + m.colors.map((c) => COLOR_NAMES[c]).join(' and ') + ' in addition to ' + (many ? 'their' : 'its') + ' other colors';
      case 'addAbilities': if (m.ifType) { const { ifType, ...rest } = m; return exceptText([rest], many).replace(/^, except /, '') + " if it's " + (/^[aeiou]/.test(ifType) ? 'an ' : 'a ') + ifType; } return it + ' ' + (many ? 'have' : 'has') + ' ' + m.abilities.map((a) => (a.kind === 'keyword' ? a.span.text.toLowerCase() + (a.n === undefined || /\d/.test(a.span.text) ? '' : ' ' + a.n) : '"' + a.span.text + '"')).join(' and ') + (m.unlessHas ? " if what it copies doesn't have " + m.unlessHas : '');
      case 'noManaCost': return it + ' ' + (many ? 'have' : 'has') + ' no mana cost';
      default: return it + ' ' + (many ? 'are' : 'is') + ' changed (' + m.k + ')';
    }
  });
  return ', except ' + parts.join(' and ');
}
