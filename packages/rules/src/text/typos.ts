// The typo dictionary, as data (docs/RULES-ENGINE.md section 3.2, step 1). It is seeded from the
// survey of the group's cards: misspelled keywords and nouns, old templating ("converted mana
// cost", "mana pool"), cost lines missing their colon and triggers missing their comma. A group
// adds its own through the override file ("typos"); those are whole-word replacements.
//
// word: a whole word or phrase, matched without regard to case.
// pattern: a regular expression source (flags gi) and its replacement, for punctuation slips.

export type TypoRule =
  | { kind: 'word'; find: string; replace: string; why: string }
  | { kind: 'pattern'; find: string; replace: string; why: string };

const w = (find: string, replace: string, why = 'spelling'): TypoRule => ({ kind: 'word', find, replace, why });
const re = (find: string, replace: string, why: string): TypoRule => ({ kind: 'pattern', find, replace, why });

export const TYPOS: readonly TypoRule[] = [
  // Misspelled keywords (CR 702).
  w('indestructable', 'indestructible'), w('indesdructable', 'indestructible'), w('indestuctable', 'indestructible'),
  w('indesctructible', 'indestructible'), w('indestructibe', 'indestructible'), w('meance', 'menace'), w('menance', 'menace'),
  w('vigilan e', 'vigilance'), w('vigilence', 'vigilance'), w('deathtouc', 'deathtouch'),
  w('death touch', 'deathtouch'), w('life link', 'lifelink'), w('firststrike', 'first strike'), w('first-strike', 'first strike'),
  w('doublestrike', 'double strike'), w('double-strike', 'double strike'), w('hexproff', 'hexproof'), w('trampel', 'trample'),
  w('flyng', 'flying'), w('flyinng', 'flying'),
  // Misspelled nouns and verbs.
  w('battlefeild', 'battlefield'), w('battle field', 'battlefield'), w('creautre', 'creature'), w('creatre', 'creature'),
  w('cretaure', 'creature'), w('trasure', 'treasure'), w('treausre', 'treasure'), w('permanant', 'permanent'),
  w('permanants', 'permanents'), w('untill', 'until'), w('opponet', 'opponent'), w('opponets', 'opponents'),
  w('oppenent', 'opponent'), w('graveyeard', 'graveyard'), w('libary', 'library'), w('sacrafice', 'sacrifice'),
  w('sacrifce', 'sacrifice'), w('equiped', 'equipped'), w('enchanment', 'enchantment'),
  w('artifcat', 'artifact'), w('controll', 'control'), w('dammage', 'damage'), w('beggining', 'beginning'),
  w('begining', 'beginning'), w('cannot', "can't"), w('can´t', "can't"), w('cant', "can't"), w('doesnt', "doesn't"),
  w('dont', "don't"), w('doeant', "doesn't"), w('its controllers', "its controller's"), w('whenver', 'whenever'), w('wheneve', 'whenever'), w('ypu', 'you'), w('controler', 'controller'),
  w('an an additional cost', 'as an additional cost'), w('creautre', 'creature'), w('creatue', 'creature'), w('equiped', 'equipped'), w('abilites', 'abilities'),
  w('all-abilities', 'all abilities'),
  re('\\breturn (it|them|that card|those cards) onto the battlefield\\b', 'return $1 to the battlefield', 'wording'),
  // "loose haste" for "lose haste": only before what can be lost, since "loose" is a word of its own (and in card names).
  re('\\bloose(s?)\\s+(?=(?:all abilities|flying|haste|trample|vigilance|reach|defender|hexproof|indestructible|deathtouch|lifelink|menace|first strike|double strike)\\b)', 'lose$1 ', 'spelling'),
  // "Creatures with haste, lose haste.": a comma between the subject and what is said of it.
  re('^((?:other |all )?(?:creatures|permanents)(?: you control| your opponents control)?(?: with [a-z ]{1,25})?),\\s+(?=loses?\\b)', '$1 ', 'stray comma'),
  w('under you control', 'under your control'), w("control's", 'controls'), w('cast and instant', 'cast an instant'),
  w('put it into play', 'put it onto the battlefield', 'old wording'), w('put them into play', 'put them onto the battlefield', 'old wording'),
  re('\\btop (two|three|four|five|six|seven|eight|nine|ten|\\d+) card of\\b', 'top $1 cards of', 'spelling'),
  // "A: Sacrifice ~: effect": two colons for one cost (CR 602.1a).
  re('^((?:\\{[^}]+\\}\\s*,?\\s*)+):\\s*((?:sacrifice|discard|pay|remove|exile) [^:.]{1,60}):', '$1, $2:', 'loose wording'),
  re(',\\s*$', '', 'stray comma'),
  // A quoted ability that ends its sentence, and the next sentence: ...with "~ can't block." Activate only ...
  re('\\.(")\\s+(?=(?:Activate|This ability)\\b)', '.$1. ', 'missing period'),
  re('\\blands cards\\b', 'land cards', 'spelling'),
  // "Draw a card, then discard.": a card (CR 701.9a).
  re('\\bthen discard(?=\\s*[.,)]|\\s*$)', 'then discard a card', 'missing words'),
  // CR 702.111b: this is what menace means.
  re("(?:~|this creature|this token) can't be blocked except by two or more creatures", 'menace', 'CR 702.111b'),
  // Old templating.
  w('converted mana cost', 'mana value', 'old wording'), w('enters the battlefield', 'enters', 'CR 2024 wording'),
  w('enter the battlefield', 'enter', 'CR 2024 wording'), w('comes into play', 'enters', 'old wording'),
  w('come into play', 'enter', 'old wording'), w('until the end of turn', 'until end of turn', 'old wording'),
  w('until the end of the turn', 'until end of turn', 'old wording'), w('non-token', 'nontoken', 'old wording'),
  w('non-creature', 'noncreature', 'old wording'), w('non-land', 'nonland', 'old wording'), w('non-artifact', 'nonartifact', 'old wording'),
  w('at the beginning of the end step', 'at the beginning of each end step', 'old wording'),
  w('at the beginning of end step', 'at the beginning of each end step', 'missing word'),
  w('at the beginning of upkeep', 'at the beginning of each upkeep', 'missing word'),
  w('at the start of', 'at the beginning of', 'loose wording'),
  w('this ability only', 'only', 'old wording'),
  // Mana pool wording (CR 106.4 still has the pool; the text no longer names it).
  re('\\s+(?:to|into) your mana pool\\b', '', 'old wording'),
  re('(\\{[^}]+\\})\\s+mana\\b(?=\\s*(?:[.,]|or\\b|$))', '$1', 'loose wording'),
  // "+1 +1" and "+X+X" for "+1/+1".
  re('([+-](?:\\d+|X))\\s*([+-](?:\\d+|X))(?=\\s+(?:counter|until|for|and|as)\\b|[.,]|$)', '$1/$2', 'missing slash'),
  // "{T}" typed as "oe" by a broken export.
  re('^oe(?=\\s*[,:])', '{T}', 'broken symbol'),
  // Cost lines missing the colon: "{T} Add {G}", "{T}Add {W}", "{T} for {B}".
  re('^((?:\\{[^}]+\\}\\s*,?\\s*)+)(?=add\\b|for\\s*\\{)', '$1: ', 'missing colon'),
  re('^(\\{[^}]+\\}(?:\\s*,\\s*\\{[^}]+\\})*)\\s*:\\s*for\\s*(?=\\{)', '$1: Add ', 'loose wording'),
  re('^tap ~ for\\s*(?=\\{)', '{T}: Add ', 'loose wording'),
  re('^tap\\s*:', '{T}:', 'loose wording'),
  // "You may create a Treasure token every time enchanted player draws a card from their library.": the event last (CR 603.1 puts it first; a card is always drawn from a library, CR 121.1).
  re('^(you may [^.,:"]+?) every time ([^.,:"]+? draws a card)(?: from (?:their|his or her|your) library)?\\.?$', 'Whenever $2, $1.', 'loose wording'),
  // (A trigger's missing comma is not put in here: where the event ends is the grammar's to say, and
  // compile.ts keeps such a line only when every word after the event reads, CR 603.1.)
];
