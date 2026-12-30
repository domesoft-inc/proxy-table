// A mana cost as the symbol picker holds it. Written back one way only: X first, then the number,
// then the other symbols in the order they were added.

export interface Cost {
  /** The number of generic mana, as typed; '' for none. */
  generic: string;
  symbols: string[];
}

const SYMBOL = /^(?:[WUBRGCXYZS½∞]|H[WUBRG]|[WUBRGC2]\/[WUBRGP](?:\/P)?)$/;

/** Null when this is not a plain cost (two halves, say), which the picker must leave alone. */
export function parseCost(raw: string): Cost | null {
  const text = raw.replace(/\s+/g, '');
  const parts = text.match(/\{[^{}]*\}|\d+|[A-Za-z½∞]/g) ?? [];
  if (parts.join('') !== text) return null;
  const cost: Cost = { generic: '', symbols: [] };
  for (const part of parts) {
    const symbol = part.replace(/[{}]/g, '').toUpperCase();
    if (/^\d+$/.test(symbol)) {
      if (cost.generic !== '') return null;
      cost.generic = symbol;
    } else if (SYMBOL.test(symbol)) cost.symbols.push(symbol);
    else return null;
  }
  return cost;
}

export function formatCost({ generic, symbols }: Cost): string {
  const written = (s: string): string => (/^[A-Z]$/.test(s) ? s : `{${s}}`);
  return [...symbols.filter((s) => /^[XYZ]$/.test(s)).map(written), generic, ...symbols.filter((s) => !/^[XYZ]$/.test(s)).map(written)].join('');
}
