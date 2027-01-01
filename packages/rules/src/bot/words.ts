// Reading a card the way a hurried player does: is this good for whoever it points at, and how good?
// The engine carries cards out from its own careful reading; these are only the rough judgements a
// choice needs, so a wrong one costs a poor play and never a wrong rule.
import { plain } from './table.js';

const BAD = new RegExp([
  "destroy (?:up to \\w+ )?(?:another )?target", "exile (?:up to \\w+ )?(?:another )?target", 'deals? (?:x|\\d+|that much|damage)[^.]*damage[^.]*to (?:any |up to \\w+ |each of |another )?(?:other )?target',
  'deals? (?:x|\\d+|that much) damage divided', "target [^.]*gets? -", "return (?:up to \\w+ )?(?:another )?target [^.]*to (?:its|their) owner", 'counter target', '(?<!un)tap (?:up to \\w+ )?(?:another )?target', 'gain control of (?:up to \\w+ )?target',
  "target (?:opponent|player|creature's controller)[^.]*(?:discards?|loses?|mills?|sacrifices?|exiles?)", 'goad', "target [^.]*(?:can't (?:attack|block)|doesn't untap|loses all|becomes a [01]\\/1)", '-\\d+\\/-\\d+ counters? on',
  'turn (?:up to \\w+ )?(?:another )?target [^.]*face down', "put target [^.]*(?:into its owner's library|on (?:top|the bottom))",
].join('|'));
const GOOD = new RegExp([
  'target [^.]*gets? \\+', 'target [^.]*gains? (?!control)', '(?:\\+1\\/\\+1|shield|loyalty) counters? on', 'untap (?:up to \\w+ )?(?:another )?target', 'attach', 'equip', 'copy target', 'regenerate target', 'prevent',
  'return (?:up to \\w+ )?target [^.]*(?:to your hand|to the battlefield)', 'target player (?:draws|gains)', 'target creature you control', 'phases? out', 'turn (?:up to \\w+ )?(?:another )?target [^.]*face up',
].join('|'));

export type Aim = 'harm' | 'help' | 'either';

/** Whether being chosen by these words is bad news. phrase: the target as the card names it. */
export function aimOf(text: string, phrase = ''): Aim {
  const p = plain(phrase);
  if (/you don't control|an opponent controls|opponents? control|target opponent|defending player controls|attacking you/.test(p)) return 'harm';
  if (/you control|you own|from your graveyard|in your graveyard/.test(p)) return 'help';
  const words = plain(text);
  // The sentences that name this target decide first; a card may help one and harm another.
  const own = p ? words.split(/(?<=[.\n])/).filter((s) => s.includes(p)).join(' ') : '';
  for (const s of own ? [own, words] : [words]) {
    const aura = /enchanted (?:creature|permanent|player)([^.]*)/.exec(s)?.[1];
    if (aura !== undefined && /^\s*enchant /m.test(words)) return /can't|gets? -|loses|doesn't untap|you control enchanted|sacrifice/.test(aura) ? 'harm' : 'help';
    const bad = BAD.test(s);
    const good = GOOD.test(s);
    if (bad !== good) return bad ? 'harm' : 'help';
  }
  return 'either';
}

const NUMBER: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, x: 3, 'that many': 2 };
const amount = (s: string | undefined): number => (s === undefined ? 1 : /^\d+$/.test(s) ? Number(s) : NUMBER[s] ?? 1);

/** Damage these words deal to a target; null when they deal none, Infinity when they simply kill it. */
export function damageIn(text: string): number | null {
  const s = plain(text);
  if (/(?:destroy|exile) (?:up to \w+ )?(?:another )?target|return (?:up to \w+ )?target [^.]*owner's hand|gain control of target|enchanted (?:creature|permanent) can't/.test(s)) return Infinity;
  const hit = /deals? (x|\d+) damage/.exec(s)?.[1] ?? /gets? -(?:x|\d+)\/-(x|\d+)/.exec(s)?.[1];
  return hit === undefined ? null : amount(hit);
}

/** Somebody else these words may have draw: the controller or owner of something, or a player spoken of or targeted. */
export type Drawer = 'holder' | 'player';

/**
 * How many cards these words have whoever says them draw: "draw two cards", "each player draws a card",
 * a bare "draw" (as a question is sometimes put). What an opponent draws is never counted; what the
 * controller or owner of something, or a player spoken of, draws only when that is he too (also).
 */
export function drawsIn(text: string, also: readonly Drawer[] = []): number {
  const s = plain(text);
  let n = 0;
  for (const m of s.matchAll(/\bdraws?\b(?! step)(?: (x|\d+|an?|one|two|three|four|five|six|seven) (?:more |additional )?cards?)?/g)) {
    const who = /\b(opponents?|target player|that player|other player|they|controller|owner)(?: may)? $/.exec(s.slice(0, m.index))?.[1];
    const drawer: Drawer | null = who === 'controller' || who === 'owner' ? 'holder' : who === 'target player' || who === 'that player' || who === 'they' ? 'player' : null;
    if (who === undefined || (drawer !== null && also.includes(drawer))) n += amount(m[1]);
  }
  return n;
}

/** The modes of words that ask to choose among some (CR 700.2), how many must be chosen, whether chance picks them, and the words around them; null when they ask for no such choice. */
export function modesIn(text: string): { least: number; random: boolean; modes: string[]; rest: string } | null {
  const m = /\bchoose (one or both|one or more|any number|up to (?:one|two|three)(?=(?: of them)?\s*[—:.-]?\s*(?:\n|•|$))|one|two|three)\b([^\n•]*)\n?/.exec(plain(text));
  if (!m) return null;
  const lines = plain(text).slice(m.index + m[0].length).split(/\n|(?=•)/).map((l) => l.trim()).filter((l) => l !== '');
  const bulleted = lines.some((l) => l.startsWith('•'));
  // Modes without bullets: the lines under a header that ends with a dash (text/split.ts).
  if (!bulleted && !/[—-]\s*$/.test(m[2] ?? '')) return null;
  const modes = bulleted ? lines.filter((l) => l.startsWith('•')) : lines;
  if (modes.length === 0) return null;
  const least = m[1] === 'any number' || m[1]?.startsWith('up to') ? 0 : m[1] === 'two' ? 2 : m[1] === 'three' ? 3 : 1;
  return { least, random: /\bat random\b/.test(m[2] ?? ''), modes, rest: [plain(text).slice(0, m.index), ...lines.filter((l) => !modes.includes(l))].join('\n') };
}

export const sweeps = (text: string): boolean => /(?:destroy|exile) (?:all|each)|all creatures get -|damage to each creature|return all [^.]*owners?' hands?/.test(plain(text));
/** One-sided sweeps spare me: "you don't control", "your opponents control". */
export const sparesMe = (text: string): boolean => /you don't control|your opponents control|each opponent/.test(plain(text));
export const counters = (text: string): boolean => /counter target [^.]*(?:spell|ability)/.test(plain(text));
export const ramps = (text: string): boolean => /search your library for [^.]*(?:land|forest|island|swamp|plains|mountain)[^.]*(?:onto the battlefield|put them)|\{t\}[^.]*: add|create [^.]*treasure|additional land/.test(plain(text));
/** A trick that belongs in combat: it only makes a creature bigger or safer for the turn. */
export const isTrick = (text: string): boolean => {
  const s = plain(text);
  return /until end of turn/.test(s) && /gets? \+|gains? (?:indestructible|hexproof|first strike|double strike|trample|protection)/.test(s) && !/draw|creatures you control/.test(s);
};
/** Words that would end the game for whoever says yes to them. */
export const endsGame = (text: string): boolean => /(?:wins?|loses?) the game/.test(plain(text));

/**
 * A question without what it quotes: the ability a token or a permanent is given is nothing he pays
 * now ('create a Goblin creature token with "Sacrifice this creature: Add {R}."'). A quoted ability
 * that quotes another goes from the inside out.
 */
export function askedOf(question: string): string {
  let s = question;
  for (let was = ''; was !== s;) {
    was = s;
    s = s.replace(/(^|\s)"[^"]*[^"\s]"/, '$1');
  }
  return s;
}

/** What happens, apart from targets, in rough points: a card is worth about three. */
export function gainIn(text: string): number {
  const s = plain(text);
  let n = 0;
  const draw = /(?<!opponent )(?<!player )draws? (\w+) cards?/.exec(s);
  if (draw && !/(?:target opponent|each opponent) draws/.test(s)) n += 2.4 * Math.min(6, amount(draw[1]));
  const token = /create (\w+)(?: tapped)? ([^.]*?)tokens?/.exec(s);
  if (token) {
    const size = /(\d+)\/(\d+)/.exec(token[2] ?? '');
    n += Math.min(5, amount(token[1])) * (size ? 0.7 * Number(size[1]) + 0.4 * Number(size[2]) + 0.4 : 1.3);
  }
  if (ramps(s)) n += 3;
  else if (/search your library/.test(s)) n += 2.6;
  if (/return [^.]*from your graveyard to the battlefield/.test(s)) n += 4;
  else if (/return [^.]*from your graveyard to your hand/.test(s)) n += 2.2;
  const each = /each (?:opponent|other player) (?:loses|discards|sacrifices|mills) (\w+)/.exec(s);
  if (each) n += 0.8 + 0.5 * amount(each[1]);
  const life = /you gain (\w+) life/.exec(s);
  if (life) n += Math.min(3, 0.25 * amount(life[1]));
  if (/\+1\/\+1 counters? on each|creatures you control get \+/.test(s)) n += 3;
  else if (/\+1\/\+1 counters?/.test(s)) n += 1.4;
  if (/exile the top [^.]*card[^.]*\. you may (?:play|cast)/.test(s)) n += 2.2;
  if (/scry|surveil|look at the top/.test(s)) n += 0.7;
  if (/proliferate|investigate|explore|amass|connive/.test(s)) n += 1.2;
  if (/extra turn/.test(s)) n += 8;
  if (/you lose (\w+) life/.test(s)) n -= 0.25 * amount(/you lose (\w+) life/.exec(s)?.[1]);
  if (/discard (?:a|one|two) cards?/.test(s) && !/(?:opponent|player) discards|each opponent/.test(s)) n -= 1;
  if (/you lose the game/.test(s)) n -= 50;
  return n;
}
