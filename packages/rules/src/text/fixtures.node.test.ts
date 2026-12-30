// The compiler over the shared XML fixtures (invented cards): it never throws, the invented test set
// reads as expected, and an oracle property against the shared mana-source reader.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Card, Color, ManaChoice } from '@proxytable/shared';
import { parseCardDatabase, parseManaSource } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { canonicalJson, hashString } from '../clone.js';
import { COMPILER_VERSION, compileCards, compileText } from './compile.js';
import { EXAMPLES } from './examples.js';

const DIR = fileURLToPath(new URL('../../../shared/fixtures/', import.meta.url));
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.xml')).sort();
const CARDS: { file: string; card: Card }[] = FILES.flatMap((file) => parseCardDatabase(readFileSync(DIR + file, 'utf8')).map((card) => ({ file, card })));
const COLORS: Color[] = ['W', 'U', 'B', 'R', 'G'];

const key = (c: ManaChoice): string => [...c].sort().join('');

/**
 * What one activation of a plain mana ability makes, as choices, or null when the ability is not
 * plain (it costs mana, sacrifices another permanent, restricts the mana or makes a counted amount):
 * parseManaSource leaves those out on purpose, so they are not compared.
 */
function plainChoices(a: AbilityIR, identity: readonly Color[]): ManaChoice[] | null {
  if (a.kind !== 'activated' || !a.mana || a.conf !== 'understood') return null;
  if (!a.cost.tap || a.cost.untap || (a.cost.mana && a.cost.mana.length > 0)) return null;
  if (a.cost.parts.some((p) => !(p.k === 'sacrifice' && p.what.t === 'self'))) return null;
  const [s] = a.effect.steps;
  if (a.effect.steps.length !== 1 || s?.op !== 'addMana' || s.restriction || typeof s.n !== 'number') return null;
  const n = s.n;
  const times = (c: ManaChoice): ManaChoice => Array.from({ length: n }, () => c).flat();
  if (s.choices === 'chosenColor') return null;
  if (s.choices === 'anyColor') return COLORS.map((c) => times([c]));
  if (s.choices === 'commanderIdentity') return identity.map((c) => times([c]));
  return Array.isArray(s.choices) ? s.choices.map(times) : null;
}

/**
 * COMPILER_VERSION and what the fixtures and the example lines compiled to when it was last raised.
 * When a change makes any of them compile differently this fails: raise COMPILER_VERSION
 * (compile.ts) and write the new number and the new hash here, in the same commit.
 */
const READINGS = { version: 25, hash: '1523f08a4efa066e' };

describe('COMPILER_VERSION is raised when readings change', () => {
  it('the fixtures and the example lines compile as they did at this version', () => {
    const cards = compileCards(CARDS.map((c) => c.card)).map(({ compilerVersion: _v, ...rest }) => rest);
    const lines = EXAMPLES.map((e) => compileText(e.text, { isSpell: e.spell === true }));
    const hash = hashString(canonicalJson({ cards, lines }));
    if (hash !== READINGS.hash && COMPILER_VERSION === READINGS.version) {
      expect.fail('Readings changed (hash ' + hash + ') but COMPILER_VERSION is still ' + COMPILER_VERSION + ': raise it in compile.ts, then write the new version and hash into READINGS.');
    }
    expect({ version: COMPILER_VERSION, hash }).toStrictEqual(READINGS);
  });
});

describe('the compiler over the shared fixtures', () => {
  const compiled = compileCards(CARDS.map((c) => c.card));

  it('reads every fixture without a compiler error', () => {
    expect(CARDS.length).toBeGreaterThan(20);
    const errors = compiled.flatMap((c) => c.faces.flatMap((f) => f.abilities)).filter((a) => (a.why ?? '').startsWith('compiler error'));
    expect(errors).toStrictEqual([]);
  });

  it('never claims more mana than parseManaSource knows (oracle)', () => {
    let compared = 0;
    CARDS.forEach(({ card }, i) => {
      // The commander's identity, not the card's: a pretend commander for every card.
      const identity: Color[] = ['W', 'G'];
      const shared = parseManaSource(card, identity);
      for (const a of compiled[i]?.faces[0]?.abilities ?? []) {
        const mine = plainChoices(a, identity);
        if (mine === null || mine.length === 0) continue;
        compared++;
        expect(shared.kind, card.name).toBe('known');
        const known = new Set(shared.kind === 'known' ? shared.choices.map(key) : []);
        for (const c of mine) expect(known.has(key(c)), card.name + ': ' + key(c)).toBe(true);
      }
    });
    expect(compared).toBeGreaterThan(5);
  });

  it('reads the invented rules-text set as expected', () => {
    const summary: Record<string, string> = {};
    CARDS.forEach(({ file, card }, i) => { if (file === 'rules-text.xml') summary[card.name] = compiled[i]?.faces[0]?.summary ?? '?'; });
    expect(summary).toStrictEqual({
      'Mossgate Grove': 'understood', 'Cinderfork Ridge': 'understood', 'Tidewatch Crossing': 'understood', 'Hollow Barrow': 'understood',
      'Saltmarsh Ford': 'understood', 'Prism Vault': 'understood', 'Banner of the Hearth': 'understood', 'Twin Spire Ruins': 'understood',
      'Wayfarer Lantern': 'understood', 'Gilded Ember': 'understood', 'Ledger Stone': 'understood', 'Thicket Caller': 'understood',
      'Rootweave Elder': 'understood', 'Copperwing Courier': 'understood', 'Brindle Fox, Hedge Warden': 'understood', 'Gloom Hound': 'understood',
      'Gloom Cat': 'understood', 'Vintner of Ashes': 'understood', 'Stormcrow Banner': 'understood', 'Shackles of Brine': 'understood',
      'Old Mossback 2': 'understood', 'Quiet Reckoning': 'understood', 'Spark Lash': 'understood', 'Sloppy Scribe': 'understood',
      'Moonlit Feast Keeper': 'understood', 'Wanderer of Odd Paths': 'none',
    });
  });
});
