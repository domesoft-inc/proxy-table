// The Motion setting (ui/motion.ts) is the one place that asks the device whether it wants less
// motion, and only for the default. Everything else reads the setting: `motionLevel()` in code, the
// class on <body> in a stylesheet.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = new URL('../', import.meta.url);
const files = (readdirSync(src, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/'));
const read = (f: string): string => readFileSync(new URL(f, src), 'utf8');
const asking = (f: string): boolean => read(f).includes('prefers-reduced-motion');

describe('the Motion setting is the only thing that decides what moves', () => {
  it('no code but ui/motion.ts asks the device', () => {
    const code = files.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    expect(code.filter(asking)).toEqual(['ui/motion.ts']);
  });

  it('no stylesheet but theme.css asks the device, and there only while no level is on <body>', () => {
    const sheets = files.filter((f) => f.endsWith('.css'));
    expect(sheets.filter(asking)).toEqual(['ui/theme.css']);
    const rules = [...read('ui/theme.css').matchAll(/@media \(prefers-reduced-motion: reduce\) \{\s*([^{]+)\{/g)].map((m) => m[1]!);
    expect(rules).toHaveLength(1);
    for (const selector of rules[0]!.split(',')) expect(selector.trim()).toMatch(/^body:not\(\.pt-motion-full\):not\(\.pt-motion-minimal\) /);
  });

  it('the bell and the lobby are stilled by the level on <body>', () => {
    expect(read('ui/bell.css')).toMatch(/body\.pt-motion-off \.seat-plate\.dinged/);
    expect(read('ui/lobby.css')).toMatch(/body\.pt-motion-off \.ptl \*/);
  });
});
