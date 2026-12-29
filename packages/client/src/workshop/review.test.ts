// One test for each thing the pull request review found.
import { describe, expect, it } from 'vitest';
import { card, setFile } from './testKit.js';
import { readFields, writeFields } from './fields.js';

it('reads and replaces single-quoted set attributes', () => {
  const block = "<card><name>A</name><set rarity='common' num='1'>Test</set></card>";
  const was = readFields(block, 'Test');
  expect([was.rarity, was.number]).toEqual(['common', '1']);
  expect(writeFields(block, { ...was, number: '2' }, 'Test')).toContain('<set rarity="common" num="2">Test</set>');
});
