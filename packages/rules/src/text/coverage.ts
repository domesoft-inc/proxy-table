// Coverage of the compiler over a list of cards (docs/RULES-ENGINE.md section 3.2, step 8):
// per-ability confidence, cards fully understood, hit counts per grammar feature and the top unread
// shapes (numbers, mana and names replaced by placeholders, so a report names no card). The
// report is returned, never printed: the package has no console (purity.node.test.ts).
import type { Card } from '@proxytable/shared';
import { isAutomatic } from '../effects.js';
import type { AbilityIR, Confidence, EffectIR, StepIR } from '../ir.js';
import type { OverrideFile } from '../overrides.js';
import type { CompileOptions } from './compile.js';
import { compileCard, learnKeywords, manualTexts } from './compile.js';
import { KNOWN_SUBTYPES, RULES_WORDS, singular, titleCase } from './grammar/vocab.js';
import { parseTypeLine } from '../typeLine.js';

export interface CoverageCounts {
  cards: number; abilities: number; byConf: Record<Confidence, number>; cardsFull: number; cardsWithText: number; cardsWithTextFull: number;
  /** Abilities the engine carries out entirely by itself (effects.isAutomatic), and cards made only of those. */
  automatic: number; cardsAutomatic: number; cardsWithTextAutomatic: number;
}

export interface CoverageReport extends CoverageCounts {
  perSet: Record<string, CoverageCounts>;
  /** How many abilities (understood or partial) use each grammar feature. */
  features: Record<string, number>;
  /** The commonest unread wordings: whole unread abilities and manual parts of partial ones. */
  unread: { shape: string; n: number }[];
  /** Invented keywords learned from reminder text. */
  keywordsLearned: string[];
  /** Cards the compiler failed on (it should never; each is read by hand). */
  errors: number;
}

const zero = (): CoverageCounts => ({ cards: 0, abilities: 0, byConf: { understood: 0, partial: 0, none: 0 }, cardsFull: 0, cardsWithText: 0, cardsWithTextFull: 0, automatic: 0, cardsAutomatic: 0, cardsWithTextAutomatic: 0 });

/** A wording with its particulars replaced: numbers N, mana {M}, quoted text "Q", names NAME. */
export function shapeOf(text: string): string {
  return text
    .replace(/"[^"]*"?/g, '"Q"')
    .replace(/\{T\}/gi, '{T}')
    .replace(/\{(?!T\})[^}]*\}/gi, '{M}')
    .replace(/(?:\{M\})+/g, '{M}')
    .replace(/(?<=\S\s)([A-Z][a-zA-Z'-]*)/g, (w) => (w === 'N' || w === 'X' || w === 'NAME' ? w
      : RULES_WORDS.has(w.toLowerCase()) ? w.toLowerCase() : KNOWN_SUBTYPES.includes(titleCase(singular(w).w)) ? w : 'NAME'))
    .replace(/[+-]?\b\d+\/[+-]?\d+\b|[+-]\d+\/[+-]\d+/g, 'P/T')
    .replace(/[+-]?\b\d+\b/g, 'N')
    .replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/gi, 'N')
    .replace(/NAME(?:\s+NAME)+/g, 'NAME')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The grammar features an ability uses, for the hit counts. */
export function featuresOf(a: AbilityIR): string[] {
  const out = new Set<string>(['kind:' + a.kind]);
  const steps = (e: EffectIR): void => { for (const s of e.steps) step(s); };
  const step = (s: StepIR): void => {
    out.add('eff:' + s.op);
    if (s.op === 'may') { steps(s.body); if (s.ifYouDo) steps(s.ifYouDo); if (s.whenYouDo) steps(s.whenYouDo); if (s.ifYouDont) steps(s.ifYouDont); }
    if (s.op === 'flip') { if (s.win) steps(s.win); if (s.lose) steps(s.lose); }
    if (s.op === 'eachDoes' || s.op === 'eachOne') steps(s.body);
    if (s.op === 'modal') s.modes.forEach(steps);
    if (s.op === 'token') out.add(s.spec.predefined ? 'token:' + s.spec.predefined : 'token:described');
    if (s.op === 'addMana') out.add(typeof s.choices === 'string' ? 'mana:' + s.choices : 'mana:symbols');
    if (s.op === 'grant') for (const n of s.abilities) if (n.kind === 'keyword') out.add('grant:' + n.kw);
  };
  if (JSON.stringify(a).includes('"t":"target"')) out.add('target');
  switch (a.kind) {
    case 'keyword': out.add('kw:' + a.kw); break;
    case 'spell': steps(a.effect); break;
    case 'activated':
      if (a.mana) out.add('mana ability');
      if (a.loyalty !== undefined) out.add('cost:loyalty');
      if (a.cost.tap) out.add('cost:{T}');
      if (a.cost.mana && a.cost.mana.length > 0) out.add('cost:mana');
      for (const p of a.cost.parts) out.add('cost:' + p.k + ('what' in p ? (p.what.t === 'self' ? ' self' : ' other') : ''));
      steps(a.effect);
      break;
    case 'triggered':
      out.add('trig:' + a.when.ev + (a.when.filter?.nameIsSelf ? ' (self)' : a.when.step ? ' ' + a.when.step : ''));
      if (a.ifCond) out.add('cond:' + a.ifCond.c);
      steps(a.effect);
      break;
    case 'static':
      if (a.cond) out.add('cond:' + a.cond.c);
      for (const m of a.mods) out.add('rule' in m ? 'rule:' + m.rule.k : 'layer ' + m.layer + ':' + m.modify.k);
      break;
    case 'replacement': out.add('rep:' + a.rep.apply.k); break;
    default: break;
  }
  return [...out];
}

/** Compiles the cards and counts. set names the group each card came from (a file, a player). */
export function coverage(cards: readonly { set: string; card: Card }[], overrides?: OverrideFile | null, opts: CompileOptions & { top?: number } = {}): CoverageReport {
  const book = learnKeywords(cards.map((c) => c.card), opts.keywords ?? {});
  const report: CoverageReport = { ...zero(), perSet: {}, features: {}, unread: [], keywordsLearned: Object.keys(book).sort(), errors: 0 };
  const shapes: Record<string, number> = {};
  for (const { set, card } of cards) {
    const per = (report.perSet[set] ??= zero());
    let compiled;
    try {
      compiled = compileCard(card, overrides, { ...opts, keywords: book });
    } catch {
      report.errors++;
      continue;
    }
    const abilities = compiled.faces.flatMap((f) => f.abilities);
    if (abilities.some((a) => (a.why ?? '').startsWith('compiler error'))) report.errors++;
    for (const target of [report, per] as CoverageCounts[]) {
      target.cards++;
      target.abilities += abilities.length;
      for (const a of abilities) target.byConf[a.conf]++;
      const full = abilities.every((a) => a.conf === 'understood');
      if (full) target.cardsFull++;
      if (abilities.length > 0) { target.cardsWithText++; if (full) target.cardsWithTextFull++; }
      const auto = abilities.filter(isAutomatic).length;
      target.automatic += auto;
      if (auto === abilities.length && parseTypeLine(card.typeLine, card.mainType).types.length > 0) { target.cardsAutomatic++; if (abilities.length > 0) target.cardsWithTextAutomatic++; }
    }
    for (const a of abilities) {
      if (a.conf !== 'none') for (const f of featuresOf(a)) report.features[f] = (report.features[f] ?? 0) + 1;
      if (a.conf === 'understood') continue;
      // A line left to the players whole says in its why which words were not read: those are the shapes worth ranking.
      const said = (a.why ?? '').split('; ').flatMap((w) => (w.startsWith('not read: ') ? [w.slice(10)] : w.startsWith('target not understood: ') ? [w.slice(23)] : []));
      const parts = said.length > 0 ? said : a.kind === 'unread' ? [a.text] : manualTexts(a);
      const tag = a.kind === 'unread' ? '' : '[' + a.kind + ' part] ';
      for (const p of parts) {
        const s = tag + shapeOf(p);
        shapes[s] = (shapes[s] ?? 0) + 1;
      }
      if (a.kind !== 'unread' && parts.length === 0 && a.conf === 'none') {
        const s = '[' + a.kind + '] ' + shapeOf(a.span.text);
        shapes[s] = (shapes[s] ?? 0) + 1;
      }
    }
  }
  report.unread = Object.entries(shapes).map(([shape, n]) => ({ shape, n })).sort((x, y) => y.n - x.n || (x.shape < y.shape ? -1 : 1)).slice(0, opts.top ?? 30);
  return report;
}

const pct = (n: number, d: number): string => (d === 0 ? '-' : ((100 * n) / d).toFixed(1) + '%');

function countsLine(name: string, c: CoverageCounts): string {
  return name + ': ' + c.cards + ' cards, ' + c.abilities + ' abilities; understood ' + pct(c.byConf.understood, c.abilities)
    + ', partial ' + pct(c.byConf.partial, c.abilities) + ', none ' + pct(c.byConf.none, c.abilities)
    + '; cards fully understood ' + pct(c.cardsFull, c.cards) + ' (with text: ' + pct(c.cardsWithTextFull, c.cardsWithText) + ')'
    + '; automatic at the table: abilities ' + pct(c.automatic, c.abilities) + ', cards ' + pct(c.cardsAutomatic, c.cards) + ' (with text: ' + pct(c.cardsWithTextAutomatic, c.cardsWithText) + ')';
}

/** The report as text, for a test to print. */
export function formatCoverage(r: CoverageReport): string {
  const lines = [countsLine('all', r), ...Object.entries(r.perSet).map(([k, c]) => countsLine('  set ' + k, c))];
  if (r.errors > 0) lines.push('compiler errors: ' + r.errors);
  lines.push('keywords learned from reminder text: ' + (r.keywordsLearned.length === 0 ? 'none' : r.keywordsLearned.length));
  lines.push('top unread shapes:');
  for (const u of r.unread) lines.push('  ' + String(u.n).padStart(4) + '  ' + u.shape);
  lines.push('feature hits:');
  for (const [f, n] of Object.entries(r.features).sort((a, b) => b[1] - a[1])) lines.push('  ' + String(n).padStart(4) + '  ' + f);
  return lines.join('\n');
}
