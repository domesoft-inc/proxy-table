// The places rules text says a card's name: the card's own text, and other cards that say
// "named <it>" or "Partner with <it>". Only <text> is touched.

const escape = (text: string): string => text.replaceAll('&amp;', '&').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const inText = (block: string, edit: (text: string) => string): string =>
  block.replace(/(<text>)([\s\S]*?)(<\/text>)/, (_, open: string, text: string, close: string) => `${open}${edit(text)}${close}`);

/**
 * `before` says what must precede the name. The new name is matched too, and left alone, so that
 * text which already says it does not get it twice.
 */
function swap(text: string, from: string, to: string, before = ''): string {
  if (from === to || from === '') return text;
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])(${before})(?:(${literal(to)})|${literal(from)})(?![\\p{L}\\p{N}])`, 'gu');
  return text.replace(whole, (all: string, lead: string, already: string | undefined) => (already === undefined ? `${lead}${to}` : all));
}

const halves = (name: string): string[] => name.split('//').map((h) => h.trim());

export function renameOwnText(block: string, from: string, to: string): string {
  const typeLine = /<type>([^<]*)<\/type>/.exec(block)?.[1] ?? '';
  const now = halves(to);
  return inText(block, (text) => halves(from).reduce((out, old, i) => {
    const next = now[i];
    // A token called after its creature type says the type, not its name.
    if (next === undefined || next === old || new RegExp(`(?<!\\p{L})${literal(escape(old))}(?!\\p{L})`, 'u').test(typeLine)) return out;
    out = swap(out, escape(old), escape(next));
    const short = old.split(',')[0]!;
    return short !== old && /\blegendary\b/i.test(typeLine) ? swap(out, escape(short), escape(next.split(',')[0]!)) : out;
  }, text));
}

export function renameReferences(block: string, from: string, to: string): string {
  return inText(block, (text) => swap(text, escape(from.trim()), escape(to.trim()), '[Nn]amed |[Pp]artner with '));
}
