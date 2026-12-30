// The pieces of the workshop screen that hold no state of their own: mana symbols, the live card
// and the mana cost picker.
import type { CardFields } from '../../workshop/fields.js';
import { formatCost, parseCost } from '../../workshop/cost.js';
import { shapeText, type Shaped } from '../../workshop/shape.js';
import { h } from '../dom.js';

const PALETTE = ['W', 'U', 'B', 'R', 'G', 'C', 'X'];
const PAIRS = ['W/U', 'U/B', 'B/R', 'R/G', 'G/W', 'W/B', 'U/R', 'B/G', 'R/W', 'G/U', '2/W', '2/U', '2/B', '2/R', '2/G', 'W/P', 'U/P', 'B/P', 'R/P', 'G/P', 'C/W', 'C/U', 'C/B', 'C/R', 'C/G', 'S', 'Y', 'Z', 'HW', 'HU', 'HB', 'HR', 'HG', '½', '∞'];
const NAMES: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless', X: 'X', S: 'snow' };

export function pip(symbol: string): HTMLElement {
  const parts = symbol.toUpperCase().split('/');
  const el = h('span.ws-pip', { title: `{${symbol}}` });
  if (parts.length === 1 && /^H[WUBRG]$/.test(parts[0]!)) {
    el.dataset.c = parts[0]![1]!;
    el.textContent = '½';
  } else if (parts.length === 1) {
    el.dataset.c = /^[WUBRGC]$/.test(parts[0]!) ? parts[0]! : parts[0] === 'T' || parts[0] === 'Q' ? 'T' : 'N';
    el.textContent = parts[0] === 'T' ? '↷' : parts[0] === 'Q' ? '↶' : parts[0]!;
  } else {
    el.classList.add('split');
    el.dataset.c = parts[0] === '2' ? 'N' : parts[0]!;
    el.dataset.d = parts[1] === 'P' ? parts[0]! : parts[1]!;
    el.textContent = parts[1] === 'P' ? 'Φ' : parts.join('');
  }
  return el;
}

/** The symbols of a cost, or the cost as typed when it is not a plain one. */
export function costPips(raw: string): (HTMLElement | string)[] {
  if (raw.includes('//')) return raw.split('//').flatMap((half, i) => [...(i === 0 ? [] : ['//']), ...costPips(half.trim())]);
  const cost = parseCost(raw);
  if (!cost) return [raw];
  const before = cost.symbols.filter((s) => /^[XYZ]$/.test(s));
  const after = cost.symbols.filter((s) => !/^[XYZ]$/.test(s));
  return [...before, ...(cost.generic === '' ? [] : [cost.generic]), ...after].map(pip);
}

/** Rules text with its symbols drawn and its reminder text slanted. */
function ruled(line: string): (HTMLElement | string)[] {
  return line.split(/(\{[^{}]{1,5}\}|\([^()]*\))/).map((part) => {
    if (/^\{.*\}$/.test(part)) return pip(part.slice(1, -1));
    if (/^\([^()]*\)$/.test(part)) return h('em', null, ...ruled(part.slice(1, -1)).flatMap((p, i, all) => [...(i === 0 ? ['('] : []), p, ...(i === all.length - 1 ? [')'] : [])]));
    return part;
  });
}

/** Plain text nodes, so that dom.ts does not draw its own symbols a second time. */
const plain = (parts: (HTMLElement | string)[]): Node[] => parts.map((p) => (typeof p === 'string' ? document.createTextNode(p) : p));

export function frameOf(colors: string, typeLine: string): string {
  if (colors.length > 1) return 'gold';
  if (colors.length === 1) return colors;
  return /\bland\b/i.test(typeLine) ? 'land' : 'grey';
}

const paragraph = (line: string, lead: HTMLElement | null = null): HTMLElement => h('p', null, lead, ...plain(ruled(line)));

/** One piece of the text box: a line, a saga's chapter, a class's level or a leveler's tier. */
function block(piece: Shaped): HTMLElement {
  if (piece.kind === 'break') return h('hr.ws-face-break');
  if (piece.kind === 'line') return paragraph(piece.text);
  if (piece.kind === 'chapter') return h('div.ws-chapter', null, h('span.ws-chapter-marks', null, ...piece.numbers.map((n) => h('b', null, n))), paragraph(piece.text));
  if (piece.kind === 'level') {
    const bar = h('div.ws-level-bar', null, h('span', null, ...plain(costPips(piece.cost)), document.createTextNode(':')), h('b', null, `Level ${piece.level}`));
    return h('div.ws-level', null, bar, ...piece.lines.map((l) => paragraph(l)));
  }
  const range = h('span.ws-tier-range', null, h('small', null, 'LEVEL'), h('b', null, piece.range));
  return h('div.ws-tier', null, range, h('div', null, ...piece.lines.map((l) => paragraph(l))), h('span.ws-tier-pt', null, piece.pt));
}

/** The card as it reads now. A drawing of the fields, not the card's picture. */
export function livePreview(fields: CardFields, colors: string): HTMLElement {
  const bold = (text: string): HTMLElement => {
    const el = h('strong');
    el.append(document.createTextNode(text));
    return el;
  };
  const text = h('div.ws-face-text');
  for (const piece of shapeText(fields.text, fields.typeLine)) text.append(block(piece));
  if (fields.flavorText !== '') {
    const flavor = h('p.ws-face-flavor');
    flavor.append(document.createTextNode(fields.flavorText));
    text.append(flavor);
  }
  const length = fields.text.length + fields.flavorText.length;
  if (length > 320) text.classList.add('tiny');
  else if (length > 180) text.classList.add('small');
  const type = h('span');
  type.append(document.createTextNode(fields.typeLine));
  const stats = fields.loyalty !== '' ? fields.loyalty : fields.power !== '' || fields.toughness !== '' ? `${fields.power}/${fields.toughness}` : '';
  const art = h('div.ws-face-art', { 'aria-hidden': 'true' });
  art.append(document.createTextNode((fields.name.match(/\b\p{L}/gu) ?? []).slice(0, 2).join('').toUpperCase()));
  return h(
    `div.ws-face.frame-${frameOf(colors, fields.typeLine)}`,
    null,
    h('div.ws-face-bar', null, bold(fields.name || 'Unnamed'), h('span.ws-face-cost', null, ...plain(costPips(fields.manaCost)))),
    art,
    h('div.ws-face-bar.type', null, type, h(`span.ws-gem.${fields.rarity || 'common'}`, { title: fields.rarity })),
    text,
    h('div.ws-face-foot', null, h('span', null, fields.number ? `#${fields.number}` : ''), stats === '' ? null : h('span.ws-face-stats', null, stats)),
  );
}

export interface ManaBox {
  element: HTMLElement;
  controls: (HTMLButtonElement | HTMLInputElement | HTMLSelectElement)[];
}

/**
 * The cost as two boxes: the symbols, chosen from a palette, and the number. Calls `onChange` with
 * the cost as the set file writes it. A cost it cannot take apart stays a line of text.
 */
export function manaBox(raw: string, readOnly: boolean, onChange: (cost: string) => void): ManaBox {
  const start = parseCost(raw);
  if (!start) {
    const input = h('input.ws-input', { type: 'text', value: raw, readOnly, 'aria-label': 'Mana cost' });
    input.addEventListener('change', () => onChange(input.value));
    return { element: h('div.ws-mana-odd', null, input, h('span.ws-hint', null, 'This cost has two parts or something unusual, so it is edited as text.')), controls: [input] };
  }
  const cost = start;
  const chosen = h('div.ws-mana-chosen');
  const number = h('input.ws-input.ws-mana-number', { type: 'text', inputMode: 'numeric', value: cost.generic, readOnly, placeholder: '–', 'aria-label': 'Generic mana' });
  const controls: ManaBox['controls'] = [number];
  const button = (label: string, child: Node | string, press: () => void): HTMLButtonElement => {
    const b = h('button.ws-mana-key', { type: 'button', disabled: readOnly, title: label, 'aria-label': label }, child);
    b.addEventListener('click', press);
    controls.push(b);
    return b;
  };
  const said = (): void => onChange(formatCost(cost));
  const draw = (): void => {
    chosen.replaceChildren(
      ...(cost.symbols.length === 0 ? [h('span.ws-hint', null, 'No symbols')] : []),
      ...cost.symbols.map((symbol, i) => {
        const b = h('button.ws-mana-picked', { type: 'button', disabled: readOnly, title: `Remove {${symbol}}`, 'aria-label': `Remove {${symbol}}` }, pip(symbol));
        b.addEventListener('click', () => {
          cost.symbols.splice(i, 1);
          draw();
          said();
        });
        controls.push(b);
        return b;
      }),
    );
  };
  const add = (symbol: string): void => {
    cost.symbols.push(symbol);
    draw();
    said();
  };
  const pairs = h('select.ws-input.ws-mana-pairs', { 'aria-label': 'Add a two-part symbol', disabled: readOnly }, h('option', { value: '' }, 'More…'), ...PAIRS.map((p) => h('option', { value: p }, p === 'S' ? 'Snow' : p)));
  // dom.ts would draw symbols inside option text; these are plain letters and need none.
  pairs.addEventListener('change', () => {
    if (pairs.value !== '') add(pairs.value);
    pairs.value = '';
  });
  controls.push(pairs);
  const setNumber = (value: string): void => {
    const digits = value.replace(/\D/g, '');
    cost.generic = digits === '' ? '' : String(Math.min(999, Number(digits)));
    number.value = cost.generic;
    said();
  };
  number.addEventListener('change', () => setNumber(number.value));
  const element = h(
    'div.ws-mana',
    null,
    h('div.ws-mana-box', null, h('span.ws-label', null, 'Symbols'), chosen, h('div.ws-mana-keys', null, ...PALETTE.map((s) => button(`Add ${NAMES[s]} mana`, pip(s), () => add(s))), pairs)),
    h(
      'div.ws-mana-box.number',
      null,
      h('span.ws-label', null, 'Number'),
      h(
        'div.ws-stepper',
        null,
        button('One less', '−', () => setNumber(cost.generic === '' || cost.generic === '0' ? '' : String(Number(cost.generic) - 1))),
        number,
        button('One more', '+', () => setNumber(String(Number(cost.generic || '0') + 1))),
      ),
    ),
  );
  draw();
  return { element, controls };
}
