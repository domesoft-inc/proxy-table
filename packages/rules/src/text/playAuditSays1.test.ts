// What the engine says and compiles for wordings that played wrongly (playAudit1.test.ts).
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const EXILES = 'Whenever you discard a card, you may exile that card from your graveyard.\n';
const says = (rest: string): string => compileText(EXILES + "{T}: Put a card exiled with this artifact into its owner's graveyard. " + rest).slice(1).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf)).join(' / ');

describe('"If it\'s a land card, ... If it\'s a nonland card, ..." (CR 608.2c)', () => {
  it('the second is asked too: with no card there neither happens', () => {
    expect(says("If it's a land card, create a Treasure token. If it's a nonland card, draw a card.")).toBe("{T}: Put the exiled card into its owner's graveyard. If it's a land, create a Treasure token. Otherwise, if it's a nonland card, draw a card.");
    expect(says("If it's a nonland card, draw a card. If it's a land card, create a Treasure token.")).toContain("Otherwise, if it's a land");
  });
  it('a printed "Otherwise" stays the one word', () => {
    const e = says("If it's a land card, create a Treasure token. Otherwise, draw a card.");
    expect(e).toContain('Otherwise, draw a card.');
  });
});
