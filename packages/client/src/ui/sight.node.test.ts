// Every look of a keyword that never stops moving stops while the app is hidden (sight.ts). One that
// gets its animation on the card itself, not inside the card's .kwfx, has to be named in fx.css.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const looks = new URL('./fx/looks/', import.meta.url);
const read = (file: URL): string => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

it('the looks that move the card itself are all paused while the app is hidden', () => {
  const sheets = readdirSync(looks).filter((f) => f.endsWith('.css')).map((f) => read(new URL(f, looks)));
  const fx = read(new URL('./fx/fx.css', import.meta.url));
  const onCard = [...sheets, fx].flatMap((css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]).filter((m) => /animation:(?!\s*none)/.test(m[2]!)).flatMap((m) => [...m[1]!.matchAll(/^\s*\.card\.(has-fx-\w+)/gm)].map((found) => found[1]!));
  expect([...new Set(onCard)].sort()).toEqual(['has-fx-flying', 'has-fx-haste']);
  const paused = [...fx.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[2]!.includes('animation-play-state: paused !important')).map((m) => m[1]!);
  expect(paused).toHaveLength(1);
  for (const part of ['.kwfx *', '.kwfx *::before', '.kwfx *::after', ...onCard.map((c) => '.' + c)]) expect(paused[0]).toContain(part);
});
