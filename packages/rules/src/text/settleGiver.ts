// An ability a permanent gives to another names the permanent that gives it by its card name: "Equipped creature has '{T},
// Sacrifice Ember Rod: Ember Rod deals 2 damage to any target.'" The name means the Equipment, never the creature that has
// the ability (CR 201.5a); "this creature" in it means the creature. The reader calls both "~", so what the card printed
// decides. What cannot be told apart stays with the players.
import type { AbilityIR, CostPart, Ref, StepIR } from '../ir.js';

const GIVER: Ref = { t: 'giver' };
const GIVEN = /"([^"]*)"/g;
const OWN = /\bthis (?:creature|permanent|land|artifact|enchantment|planeswalker|card|vehicle)\b/i;

/** The words of the quoted abilities of a line that name the card itself, or null when none does. */
function namedIn(raw: string, name: string): string | null {
  const short = name.split(',')[0] as string;
  // ("The number of permanents named Ember Rod": a name, never the one card, CR 201.2.)
  const said = [...raw.matchAll(GIVEN)].map((m) => (m[1] as string).split('permanents named ' + name).join('permanents of that name')).filter((q) => q.includes(name) || (short.length > 2 && q.includes(short)));
  return said.length === 0 ? null : said.map((q) => q.split(name).join('≈').split(short).join('≈')).join('\n');
}

type Given = Extract<AbilityIR, { kind: 'activated' }>;

/** A cost whose parts about "~" are about the giver; null when a part has no way to say so. */
function costOf(parts: readonly CostPart[], all: boolean): CostPart[] | null {
  const out: CostPart[] = [];
  for (const p of parts) {
    if (p.k === 'unattach') out.push({ ...p, giver: true });
    else if ('what' in p && p.what?.t === 'self') {
      if (!all || p.k !== 'sacrifice') return null;
      out.push({ ...p, what: { t: 'giver' } });
    } else if (p.k === 'removeCounters' || p.k === 'putCounters' || p.k === 'exert') return null;
    else out.push(p);
  }
  return out;
}

/** The instructions with "~" as the giver throughout; damage it says "~" or "it" deals is the giver's. */
function stepsOf(steps: readonly StepIR[]): StepIR[] | null {
  const out = steps.map((s): StepIR => (s.op === 'damage' && (s.from === undefined || s.from.t === 'it' || s.from.t === 'self') ? { ...s, from: GIVER } : s));
  const text = JSON.stringify(out).split('{"t":"self"}').join('{"t":"giver"}');
  // "Its power" after the giver, a description by its name, an ability it has for itself: whose that is is not told here.
  return /"nameIsSelf"|"t":"it"|"other":true|"attachedTo":"self"/.test(text) ? null : JSON.parse(text) as StepIR[];
}

/**
 * Words that take "≈" and have a place of their own in what is read: counters on it, attaching it. Where the same words never
 * stand before "this creature" in the same ability, that place is the giver's and every other "~" is the creature's.
 */
const PLACES: readonly (readonly [RegExp, RegExp, string, string])[] = [
  [/\bcounters? on ≈/gi, /\bcounters? on this\b/i, '{"countersOn":{"t":"self"}', '{"countersOn":{"t":"giver"}'],
  [/\battach ≈/gi, /\battach this\b/i, '{"op":"attach","what":{"t":"self"}', '{"op":"attach","what":{"t":"giver"}'],
  [/\bother than ≈/gi, /\bother than this\b|\banother\b|\bother (?!than)/i, '"other":true', '"notRef":{"t":"giver"}'],
];

/** An ability that speaks of both, with each place of the giver told apart; null when a mention of it has no such place. */
function placed<A extends Given | Extract<AbilityIR, { kind: 'triggered' }>>(a: A, said: string): A | null {
  let left = said;
  let steps = JSON.stringify(a.effect.steps);
  for (const [words, same, from, to] of PLACES) {
    const found = left.match(words)?.length ?? 0;
    if (found === 0) continue;
    if (same.test(said) || steps.split(from).length - 1 !== found) { return null; }
    steps = steps.split(from).join(to);
    left = left.replace(words, '');
  }
  return left.includes('≈') ? null : { ...a, effect: { ...a.effect, steps: JSON.parse(steps) as StepIR[] } };
}

function given(a: Given, said: string): Given | null {
  const own = OWN.test(said);
  // Beside "this creature" the name may stand only where it is unattached, or in a place of its own: everything else is the creature's.
  const costs = /\bsacrifice ≈(?=[^.:]*:)/gi;
  const gone = costs.test(said) && !/\bsacrifice this\b/i.test(said) && a.cost.parts.filter((p) => p.k === 'sacrifice' && p.what.t === 'self').length === 1;
  const rest = gone ? said.replace(costs, '') : said;
  const both = own && /≈/.test(rest.replace(/\bunattach ≈/gi, '')) ? placed(a, rest) : a;
  if (both === null) return null;
  const parts = costOf(a.cost.parts, !own || gone);
  if (parts === null) return null;
  const steps = own ? both.effect.steps : stepsOf(a.effect.steps);
  return steps === null ? null : { ...a, cost: { ...a.cost, parts }, effect: { ...a.effect, steps: [...steps] } };
}

/** "Whenever this creature attacks, you may sacrifice Ember Rod. When you do, this creature deals ...": only what is sacrificed is the giver. */
function sacrificed(a: Extract<AbilityIR, { kind: 'triggered' }>, said: string): AbilityIR | null {
  const may = a.effect.steps[0];
  const body = may?.op === 'may' && may.who === 'you' && may.body.steps.length === 1 ? may.body.steps[0] : undefined;
  if (said.split('≈').length !== 2 || !/, you may sacrifice ≈\. (?:When|If) you do, /.test(said) || may?.op !== 'may' || body?.op !== 'sacrifice' || body.what.t !== 'self') return null;
  return { ...a, effect: { ...a.effect, steps: [{ ...may, body: { steps: [{ ...body, what: GIVER }] } }, ...a.effect.steps.slice(1)] } };
}

const MAKES = /\bcreates?\b[^"]*\btokens?\b[^"]*"/i;
const COUNTERS_ON_SELF = '{"countersOn":{"t":"self"}';
/**
 * "Create a token with 'This token's power and toughness are each equal to the number of slime counters on Ember Rod'": the
 * counters of the permanent that made it, which the token's ability names (CR 201.5a). Nothing else a token says of its maker is carried out.
 */
function ofMaker(a: AbilityIR, raw: string, name: string): AbilityIR | null {
  if ((a.kind !== 'triggered' && a.kind !== 'activated' && a.kind !== 'spell') || !MAKES.test(raw)) return a;
  // An explanation (explain.ts) writes "~" for the token in its own ability.
  if (raw.includes('~')) return a;
  const said = namedIn(raw, name);
  // ("Each Garruk you control" is a description, "named Sound the Call" a name.)
  if (said === null || !/≈/.test(said.replace(/\bnamed ≈|\b(?:each|another|other) ≈/gi, ''))) return a;
  if (!/^this (?:token|creature)'s power and toughness are each equal to the number of [\w+/-]+ counters on ≈\.$/i.test(said)) return null;
  return JSON.parse(JSON.stringify(a).split(COUNTERS_ON_SELF).join('{"countersOn":{"t":"giver"}')) as AbilityIR;
}

/** An ability line of a card as it is meant, null when what a given ability says of the card by its name is not carried out. */
export function ofGiver(a: AbilityIR, raw: string, name: string): AbilityIR | null {
  const made = ofMaker(a, raw, name);
  if (made !== a) return made;
  if (a.kind !== 'static' || !a.mods.some((m) => 'modify' in m && m.modify.k === 'addAbilities')) return a;
  const said = namedIn(raw, name);
  if (said === null) return a;
  let ok = true;
  const mods = a.mods.map((m) => {
    if (!('modify' in m) || m.modify.k !== 'addAbilities' || ('t' in m.affected && m.affected.t === 'self')) return m;
    const abilities = m.modify.abilities.map((x) => {
      if (x.kind === 'keyword') return x;
      const meant = x.kind === 'activated' ? given(x, said) : x.kind === 'triggered' ? sacrificed(x, said) ?? placed(x, said) : null;
      if (meant === null) ok = false;
      return meant ?? x;
    });
    return { ...m, modify: { ...m.modify, abilities } };
  });
  return ok ? { ...a, mods } : null;
}
