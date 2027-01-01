// "Those creatures", "those tokens", "those cards": things the same ability spoke of before (CR 608.2c). The engine keeps
// one "it" for one thing and for several, and starts with the ability's own source, so words with
// nothing behind them ("Draw a card. Those tokens gain haste") would fall on whatever that is.
import type { AbilityBody } from './templates/table.js';

type Said = 'tokens' | 'cards' | 'creatures' | 'permanents' | 'lands' | 'artifacts' | 'enchantments';
const THOSE = /\b(?:those|these) (?:[\w-]+ )?(tokens|cards|creatures|permanents|lands|artifacts|enchantments)\b/i;
const THING = 'creatures?|permanents?|tokens?|targets?|vehicles?|armys?|amass(?:es)?|manifests?|cloaks?|equipped|enchanted|attackers?|blockers?';
/** What must have been said before each of them: a word for such things, or for what brings them. */
const BEFORE: Record<Said, RegExp> = {
  tokens: /\b(?:tokens?|cop(?:y|ies)|populates?|amass(?:es)?|incubates?|investigates?|fabricate|creates?)\b/i,
  cards: /\b(?:cards?|librar(?:y|ies)|hands?|graveyards?|exiles?|exiled|mills?|discards?|scry|surveil)\b/i,
  creatures: new RegExp('\\b(?:' + THING + ')\\b', 'i'),
  permanents: new RegExp('\\b(?:' + THING + '|lands?|artifacts?|enchantments?|planeswalkers?|equipment|auras?)\\b', 'i'),
  lands: /\b(?:lands?|permanents?|forests?|islands?|mountains?|plains|swamps?|targets?|cards?)\b/i,
  artifacts: /\b(?:artifacts?|permanents?|equipment|tokens?|targets?|vehicles?)\b/i,
  enchantments: /\b(?:enchantments?|permanents?|auras?|tokens?|targets?|attached)\b/i,
};
/** Of the card itself, not of others ("Exile this creature: ..."). */
const OF_ITSELF = /\bthis (?:creature|permanent|token|land|artifact|enchantment|card|vehicle|equipment|aura)\b/gi;

/** The words that mean nothing in this ability, or null: "those tokens" with no token before it. */
export function thoseOfNothing(body: AbilityBody, text: string): string | null {
  if (body.kind !== 'triggered' && body.kind !== 'activated' && body.kind !== 'spell') return null;
  const plain = text.replace(/\([^)]*\)/g, '');
  const m = THOSE.exec(plain);
  if (!m) return null;
  const said = (m[1] as string).toLowerCase() as Said;
  // "Whenever one or more Goblins you control attack, those creatures ...": the event is about them, whatever it calls them.
  if (body.kind === 'triggered' && said !== 'tokens' && [body.when, ...(body.when.or ?? [])].some((w) => (w.filter && w.filter.nameIsSelf !== true) || (w.opposing && w.opposing.nameIsSelf !== true))) return null;
  return BEFORE[said].test(plain.slice(0, m.index).replace(OF_ITSELF, '')) ? null : m[0].toLowerCase();
}
