// Cards at random from a graveyard, "if you do, when you next cast ... this turn", two tapped copies.
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import { playTable, read, readings, written } from './testing/play.js';

const idol = (text: string): CardSpec => read(written('Test Idol', 'Creature — Golem', '{1}', text, { pt: '2/2' }));
const coin = written('Test Coin', 'Artifact', '{0}', '');
const beast = (name: string): CardSpec => written(name, 'Creature — Bear', '{1}', '', { pt: '1/1' });
const zap = (name: string): CardSpec => written(name, 'Instant', '{0}', 'You gain 1 life.');
type Table = ReturnType<typeof playTable>;
const field = (t: Table): string[] => t.names(t.sc.state.zones.battlefield).sort();
const yard = (t: Table): string[] => t.names(t.sc.state.zones.graveyard[0] ?? []).sort();

describe('at random from your graveyard', () => {
  it('nobody is asked, only what fits is taken, and it differs from game to game', () => {
    const got = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const t = playTable({ seed, battlefield: [[idol('Whenever you cast an artifact spell, exile an instant or sorcery card at random from your graveyard.')], []], hands: [[coin], []], graveyards: [[zap('One'), zap('Two'), beast('Bear')], []] });
      t.cast(0, 'Test Coin', (p) => { if (p.body.k === 'chooseObjects') throw new Error('asked'); return undefined; });
      const gone = t.names(t.sc.state.zones.exile);
      expect(gone).toHaveLength(1);
      expect(yard(t)).toContain('Bear');
      got.add(gone[0] ?? '');
    }
    expect([...got].sort()).toStrictEqual(['One', 'Two']);
  });
  it.each([[3, 2], [1, 1], [0, 0]])('two creature cards, of %i there are: %i (CR 609.3)', (there, come) => {
    const t = playTable({ battlefield: [[idol('Whenever you cast an artifact spell, return two creature cards at random from your graveyard to the battlefield.')], []], hands: [[coin], []],
      graveyards: [[...Array.from({ length: there }, (_, n) => beast('Bear ' + n)), zap('One')], []] });
    t.cast(0, 'Test Coin');
    expect(field(t).filter((n) => n.startsWith('Bear'))).toHaveLength(come);
    expect(yard(t)).toContain('One');
  });
  it('a card so exiled may be played this turn', () => {
    const t = playTable({ battlefield: [[idol('Whenever you cast an artifact spell, exile a card at random from your graveyard. You may play that card this turn.')], []], hands: [[coin], []], graveyards: [[zap('One')], []] });
    t.cast(0, 'Test Coin');
    t.d.act(0, { t: 'cast', obj: t.sc.id('One'), face: 'front' });
    t.settle();
    expect(t.life(0)).toBe(41);
  });
  it('is not read with a place that makes no sense, or of a graveyard not named', () => {
    for (const text of ['exile a card at random from your graveyard to the battlefield', 'return a card at random from your graveyard']) {
      expect(readings(written('Test Idol', 'Creature — Golem', '{1}', 'Whenever you gain life, ' + text + '.', { pt: '2/2' }))).toStrictEqual(['none']);
    }
  });
});

describe('"you may pay {0}. If you do, when you next cast an instant or sorcery spell this turn, copy it"', () => {
  const text = 'Whenever you cast an artifact spell, you may pay {0}. If you do, when you next cast an instant or sorcery spell this turn, copy it. You may choose new targets for the copy.';
  it.each([[true, 43], [false, 42]])('paid %s: the next such spell only (CR 603.7b)', (yes, life) => {
    const t = playTable({ battlefield: [[idol(text)], []], hands: [[coin, zap('One'), zap('Two')], []] });
    t.cast(0, 'Test Coin', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
    t.cast(0, 'One');
    t.cast(0, 'Two');
    expect(t.life(0)).toBe(life);
  });
});

it('"create two tapped tokens that are copies of ~" (CR 707.2)', () => {
  const t = playTable({ battlefield: [[idol('Whenever you cast an artifact spell, create two tapped tokens that are copies of Test Idol.')], []], hands: [[coin], []] });
  t.cast(0, 'Test Coin');
  const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).filter((o) => o?.kind === 'token');
  expect(made.map((o) => o?.status.tapped)).toStrictEqual([true, true]);
  expect(field(t).filter((n) => n === 'Test Idol')).toHaveLength(3);
});

it('"When ~ is put into a graveyard from the battlefield, its owner shuffles it into their library" (CR 701.24)', () => {
  const t = playTable({ battlefield: [[idol('When this creature is put into a graveyard from the battlefield, its owner shuffles it into their library.')], []], hands: [[written('Test Doom', 'Instant', '{0}', 'Destroy target Golem.')], []] });
  t.cast(0, 'Test Doom');
  expect(yard(t)).toStrictEqual(['Test Doom']);
  expect(t.names(t.sc.state.zones.library[0] ?? [])).toContain('Test Idol');
});
