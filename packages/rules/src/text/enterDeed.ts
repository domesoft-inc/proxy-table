// "As ~ enters, <what is done>" (CR 614.1c, 614.12), read as "When ~ enters, ..." is and then told as the replacement effect it is
// (enterDeed.ts carries it out). What it enters with is put on it by the same instructions.
import type { AbilityIR, ObjectFilter } from '../ir.js';
import { COLOR_NAMES } from './grammar/vocab.js';
import { isAutomatic } from '../effects/automatic.js';

const WITH = /^~ enters with ((?:an?|two|three|four|five|X|a number of) (?:additional )?\S+(?: [a-z]+)? counters?) on (?:it|~)((?! if (?:~|it) ) .+|\. If .+)$/i;
const AS = /^as ~ (?:enters(,| or is turned face up,)|(transforms into ~|is turned face up),) (.+)$/i;

const COLORS: ReadonlySet<string> = new Set([...Object.values(COLOR_NAMES), 'colorless']);
const TYPES: ReadonlySet<string> = new Set(['artifact', 'enchantment', 'land']);

/** "It becomes your choice of a 3/3 creature, a 2/2 creature with flying, or a 1/6 creature with defender": one of them, as it enters. */
function formsOf(said: string): string[] | null {
  const m = /^it becomes your choice of (.+?)(?: in addition to its other types)?\.?$/i.exec(said);
  if (!m) return null;
  const forms = (m[1] as string).split(/, or |, | or /).map((x) => /^(?:an? )?(\d+\/\d+)((?: [A-Za-z]+)*?)(?: creature)?(?: with ([a-z ]+))?$/.exec(x));
  if (forms.length < 2 || forms.some((f) => f === null || (f[2] ?? '').trim().split(' ').some((w) => w !== '' && !/^[A-Z]/.test(w) && !COLORS.has(w) && !TYPES.has(w)))) return null;
  return forms.map((f) => {
    const [, size, kind, kw] = f as RegExpExecArray;
    // "A 1/6 Wall artifact creature in addition to its other types": what it is not yet.
    const words = (kind ?? '').trim().split(' ').filter((w) => w !== '');
    const more = words.filter((w) => !COLORS.has(w)).join(' ');
    const colors = words.filter((w) => COLORS.has(w));
    return '~ has base power and toughness ' + size + (kw ? ' and gains ' + kw : '') + '.' + (more ? ' ~ becomes ' + (/^[aeiou]/i.test(more) ? 'an ' : 'a ') + more + ' in addition to its other types.' : '') + (colors.length > 0 ? ' ~ becomes ' + colors.join(' and ') + '.' : '');
  });
}

const NAMED = /^As (?:~|it) enters, look at an opponent's hand, then choose any card name\.?$/i;

/** What the words are in the trigger's own: the modes as well when it is a choice of forms. */
export function asWhenItEnters(whole: string): { text: string; modes: string[]; orTurnedUp: boolean; named?: true; at?: 'transforms' | 'turnedUp'; /** The text says "other" itself. */ others?: true } | null {
  // "..., then choose any card name" (CR 201.4): asked after the rest, and the permanent keeps it.
  const named = NAMED.exec(whole);
  if (named) return { text: 'When ~ enters, choose an opponent. Look at that player\'s hand.', modes: [], orTurnedUp: false, named: true };
  const text = whole;
  const w = WITH.exec(text);
  // "~ enters with two -1/-1 counters on it unless you've cast another red spell": the same, when the number is not one the printed card tells.
  if (w) return { text: 'When ~ enters, put ' + (w[1] as string).replace(/\b(an?|X) additional /i, '$1 ').replace(/^an (?=[^aeiou])/i, 'a ') + ' on ~' + (w[2] as string).replace(/\bit enters with an additional X (\S+ counters) on it/, 'put X $1 on ~').replace(/\bit enters tapped\b/, 'tap ~'), modes: [], orTurnedUp: false };
  const m = AS.exec(text);
  if (!m) return null;
  const orTurnedUp = (m[1] ?? '').length > 1;
  // "As ~ transforms into ~", "as ~ is turned face up" (CR 614.1c-e, 708.11): then, and not as it enters.
  const at = m[2] === undefined ? {} : { at: m[2].startsWith('is') ? 'turnedUp' as const : 'transforms' as const };
  const said = m[3] as string;
  const forms = formsOf(said);
  if (forms) return { text: 'When ~ enters, choose one —', modes: forms, orTurnedUp, ...at };
  // What is given up for it is never the permanent itself, which is not there yet (CR 614.12). One that transforms or is turned face up is.
  const told = (m[2] !== undefined ? said : said
    .replace(/\b(choose any number of )(?=(?:(?:artifacts|creatures|enchantments|lands|permanents)\b(?:, and |, | and )?)+\. Remove\b)/gi, '$1other ')
    .replace(/\b(sacrifice (?:any number of|all|an?)|return an?|exile an?) (?=(?:non[a-z]+ )?(?:permanents?|creatures?|lands?|artifacts?|enchantments?)\b(?! cards?\b))/g, '$1 other ').replace(/\ban? other /g, 'another '))
    .replace(/(?<![\w~])(?:~|it) enters with (that many|an?|two|three|four|X) (\S+ counters?) on it\b/gi, 'put $1 $2 on ~')
    .replace(/(?<![\w~])(?:~|it) enters with a number of (\S+ counters) on it equal to\b/gi, 'put a number of $1 on ~ equal to')
    .replace(/(?<=\bIf you don't, )(?:~|it) enters tapped\b/gi, 'tap ~')
    .replace(/(^|\. )([a-z])/g, (_all: string, dot: string, ch: string) => dot + (dot === '' ? ch : ch.toUpperCase()));
  return { text: 'When ~ enters, ' + told, modes: [], orTurnedUp, ...at, ...(/\b(?:an)?other\b/i.test(said) ? { others: true as const } : {}) };
}

/** What a player gives up or chooses among the permanents is never the one that is entering (CR 614.13a). */
function besidesItself<T>(x: T): T {
  if (Array.isArray(x)) return x.map(besidesItself) as T;
  if (typeof x !== 'object' || x === null) return x;
  const out = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'abilities' ? v : besidesItself(v)])) as Record<string, unknown>;
  const f = out.filter as ObjectFilter | undefined;
  const ours = (out.op === 'playerSacrifices' || out.op === 'chooses') && (out.who === 'you' || out.who === 'eachPlayer');
  if (ours && f && (f.zone ?? 'battlefield') === 'battlefield' && !f.nameIsSelf && !f.other && f.controller !== 'opponent') out.filter = { ...f, other: true };
  return out as T;
}

/** The replacement the trigger's instructions stand for; null for what only an ability on the stack could do. */
export function deedOf(read: readonly AbilityIR[], span: AbilityIR['span'], orTurnedUp: boolean, named?: true, at?: 'transforms' | 'turnedUp', others?: true): AbilityIR | null {
  const [said] = read;
  const a = named && said?.kind === 'triggered' ? { ...said, effect: { steps: [...said.effect.steps, { op: 'chooseValue' as const, of: 'cardName' as const, kept: true as const }] } } : said;
  if (read.length !== 1 || a?.kind !== 'triggered' || a.conf !== 'understood' || !isAutomatic(a) || (a.optional && a.effect.steps[0]?.op !== 'may') || a.when.ev !== 'enters' || a.when.filter?.nameIsSelf !== true || a.when.or) return null;
  if (/"t":"target"|"op":"(?:delayed|whenYouDo)"|"whenYouDo":\{/.test(JSON.stringify(a.effect, (k, v: unknown) => (k === 'abilities' ? undefined : v)))) return null;
  const effect = at ? a.effect : besidesItself(a.effect);
  const besides = orTurnedUp && !others && JSON.stringify(effect, (k, v: unknown) => (k === 'abilities' ? undefined : v)).includes('"other":true');
  return { kind: 'replacement', conf: 'understood', span, rep: { event: 'enter', match: { what: 'self' }, apply: { k: 'asEnters', effect: a.ifCond ? { steps: [{ op: 'if', cond: a.ifCond, then: effect }] } : effect, ...(orTurnedUp ? { orTurnedUp: true as const } : {}), ...(at ? { at } : {}), ...(besides ? { besides: true as const } : {}) } } };
}
