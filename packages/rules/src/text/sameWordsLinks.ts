// A second ability that speaks of the token the first one made (CR 607.2), said as "tokens created with ~", which the
// engine keeps (GameObject.madeBy). Only where one ability of the card makes tokens, and only once; anything else is left unread.
type Pair = readonly [RegExp, string | ((...found: string[]) => string)];

/** Whether the one ability of this text that makes tokens does it as ~ enters. */
function madeOnce(text: string): boolean {
  const makers = text.replace(/\([^)]*\)/g, '').split('\n').filter((l) => /\bcreates? [^.\n]*\btokens?\b/i.test(l));
  return makers.length === 1 && /^When ~ enters, /.test(makers[0] as string);
}
const textOf = (found: readonly unknown[]): string => found[found.length - 1] as string;

export const SAME_LINKS: readonly Pair[] = [
  [/(?<=^|\. )When ~ leaves the battlefield, (exile|destroy) (?:that token|the token|those tokens|the tokens)(?=\.)/gm, (...found) =>
    (madeOnce(textOf(found)) ? 'When ~ leaves the battlefield, ' + found[1] + ' all tokens created with ~' : 'When ~ leaves the battlefield, ' + found[1] + ' the token')],
  [/^When the token leaves the battlefield, (?=sacrifice ~\.$)/gm, (...found) => (madeOnce(textOf(found)) ? 'When a token created with ~ leaves the battlefield, ' : found[0] as string)],
  // "When ~ enters, target player loses 3 life. / When ~ leaves the battlefield, that player gains 3 life": the player the first ability aimed at (CR 607.2).
  [/^(When ~ enters, target (?:player|opponent) loses \w+ life)\.\nWhen ~ leaves the battlefield, that player (?=gains \w+ life\.$)/gm, '$1. They become the chosen player.\nWhen ~ leaves the battlefield, the chosen player '],
];
