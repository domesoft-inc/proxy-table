import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { coverage, featuresOf, formatCoverage, shapeOf } from './coverage.js';
import { compileText } from './compile.js';

const card = (name: string, text: string, typeLine = 'Creature — Fox'): Card => ({
  name, text, typeLine, mainType: typeLine.split(' ')[0] as string, manaCost: '', cmc: 0, colors: [], colorIdentity: [],
  layout: 'normal', side: 'front', isToken: false, related: [], printings: [],
});

describe('shapeOf: wordings with their particulars replaced', () => {
  it.each<[string, string]>([
    ['Look at the top 3 cards of your library', 'Look at the top N cards of your library'],
    ['Pay {2}{G}', 'Pay {M}'],
    ['~ gains "{T}: Draw a card." until end of turn', '~ gains "Q" until end of turn'],
    ['Whenever you cast Grand Old Thing, put a +1/+1 counter on ~', 'Whenever you cast NAME, put a P/T counter on ~'],
    ['If it is a Dragon, draw two cards', 'If it is a Dragon, draw N cards'],
    ['Create X tokens', 'Create X tokens'],
  ])('%s', (text, shape) => expect(shapeOf(text)).toBe(shape));
});

describe('coverage', () => {
  const cards = [
    { set: 'A', card: card('One', 'Flying\nWhen ~ enters, draw a card.') },
    { set: 'A', card: card('Two', 'Whenever ~ attacks, draw a card and wibble 3 widgets.') },
    { set: 'B', card: card('Three', 'Hum a tune 2 times.\nHum a tune 5 times.') },
    { set: 'B', card: card('Four', '') },
    { set: 'B', card: card('Five', 'Gloomstep (Whenever ~ attacks, you gain 1 life.)') },
  ];
  const r = coverage(cards);

  it('counts abilities by confidence, per set and overall', () => {
    expect([r.cards, r.abilities, r.byConf]).toStrictEqual([5, 6, { understood: 3, partial: 0, none: 3 }]);
    expect(r.perSet.A?.abilities).toBe(3);
    expect(r.perSet.B?.byConf.none).toBe(2);
    expect([r.cardsFull, r.cardsWithText, r.cardsWithTextFull]).toStrictEqual([3, 4, 2]);
    expect(r.errors).toBe(0);
  });

  it('ranks unread shapes and counts grammar features', () => {
    expect(r.unread[0]).toStrictEqual({ shape: 'Hum a tune N times.', n: 2 });
    expect(r.unread).toContainEqual({ shape: '[triggered part] wibble N widgets', n: 1 });
    expect(r.features['trig:attacks (self)']).toBe(1);
    expect(r.keywordsLearned).toStrictEqual(['gloomstep']);
  });

  it('formats as text', () => {
    const text = formatCoverage(r);
    expect(text).toContain('all: 5 cards, 6 abilities; understood 50.0%, partial 0.0%, none 50.0%');
    expect(text).toContain('set A:');
  });

  it('names features of an ability', () => {
    const [a] = compileText('{T}: Add one mana of any color.');
    expect(a && featuresOf(a)).toContain('mana:anyColor');
  });
});
