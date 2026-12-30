// The places rules text says a card's name: the card's own text, and other cards that say
// "named <it>" or "Partner with <it>". Only <text> is touched.
import { escapeXml, unescapeXml } from './xmlText.js';

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const inText = (block: string, edit: (text: string) => string): string =>
  block.replace(/(<text>)([\s\S]*?)(<\/text>)/, (_, open: string, raw: string, close: string) => {
    // Markup inside the text is not text: a comment is left, and what CDATA holds is as written.
    const parts = raw.split(/(<!--[\s\S]*?-->|(?:<!\[CDATA\[[\s\S]*?\]\]>)+)/).map((part) => {
      if (part.startsWith('<!--')) return part;
      if (part.startsWith('<![CDATA[')) // Sections side by side are one piece of text.
      return `<![CDATA[${edit(part.slice(9, -3).replaceAll(']]><![CDATA[', '')).replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
      const text = unescapeXml(part);
      const next = edit(text);
      // Left as spelled unless it changes.
      return next === text ? part : escapeXml(next);
    });
    return `${open}${parts.join('')}${close}`;
  });

/**
 * `before` says what must precede the name. The new name is matched too, and left alone, so that
 * text which already says it does not get it twice.
 */
function swap(text: string, pairs: readonly (readonly [string, string])[], before = '', known: readonly string[] = []): string {
  const wanted = pairs.filter(([from, to]) => from !== to && from !== '');
  if (wanted.length === 0) return text;
  // All at once, so that one new name is not then taken for another old one.
  const becomes = new Map(wanted.map(([, to]) => [to, to]));
  for (const [from, to] of wanted) becomes.set(from, to);
  // A longer card name that starts with an old one is another card: it stays.
  for (const name of known) if (!becomes.has(name) && wanted.some(([from]) => name.startsWith(from))) becomes.set(name, name);
  const any = [...becomes.keys()].sort((a, b) => b.length - a.length).map(literal).join('|');
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])(${before})(${any})(?![\\p{L}\\p{N}])`, 'gu');
  return text.replace(whole, (_, lead: string, name: string) => `${lead}${becomes.get(name)!}`);
}

const halves = (name: string): string[] => name.split('//').map((h) => h.trim());

export function renameOwnText(block: string, from: string, to: string): string {
  const typeLine = unescapeXml(/<type>([^<]*)<\/type>/.exec(block)?.[1] ?? '');
  const now = halves(to);
  const pairs = halves(from).flatMap((old, i): [string, string][] => {
    const next = now[i];
    // A token called after its creature type says the type, not its name.
    if (next === undefined || next === old || new RegExp(`(?<!\\p{L})${literal(old)}(?!\\p{L})`, 'u').test(typeLine)) return [];
    const short = old.split(',')[0]!;
    return short !== old && /\blegendary\b/i.test(typeLine) ? [[old, next], [short, next.split(',')[0]!]] : [[old, next]];
  });
  return inText(block, (text) => swap(text, pairs));
}

export function renameReferences(block: string, from: string, to: string, known: readonly string[] = []): string {
  return inText(block, (text) => swap(text, [[from.trim(), to.trim()]], '[Nn]amed |[Pp]artner with ', known));
}
