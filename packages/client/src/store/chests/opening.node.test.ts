// The Inventory loads the opening by itself, so the opening has to bring its own styles.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('loads the styles of the chest opening with the opening', () => {
  expect(readFileSync(new URL('./opening.ts', import.meta.url), 'utf8')).toContain("import './chests.css';");
});
