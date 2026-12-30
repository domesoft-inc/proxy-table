// A split or adventure card is one card with two halves, written as one: `A // B` for the name, cost
// and type, and a line of `---` between the two texts.

export interface Half {
  name: string;
  manaCost: string;
  typeLine: string;
  text: string;
}

const BREAK = { name: /\s*\/\/\s*/, manaCost: /\s*\/\/\s*/, typeLine: /\s*\/\/\s*/, text: /(?:^|\n)\s*---[ \t]*(?:\n\s*|$)/ };
const JOIN = { name: ' // ', manaCost: ' // ', typeLine: ' // ', text: '\n\n---\n\n' };

export function splitHalves(card: Half): [Half, Half] {
  const halves: [Half, Half] = [{ ...card }, { name: '', manaCost: '', typeLine: '', text: '' }];
  for (const key of Object.keys(BREAK) as (keyof Half)[]) {
    const found = BREAK[key].exec(card[key]);
    if (!found) continue;
    halves[0][key] = card[key].slice(0, found.index);
    halves[1][key] = card[key].slice(found.index + found[0].length);
  }
  return halves;
}

export function joinHalves(key: keyof Half, first: string, second: string): string {
  return second === '' ? first : `${first}${JOIN[key]}${second}`;
}
