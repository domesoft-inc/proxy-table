// Readings of the card-text reader that said more, or less, than the card: each is pinned as it is read now, next to the wordings beside it.
import { describe, expect, it } from 'vitest';
import type { AbilityIR, StepIR } from './ir.js';
import { explainAbility } from './text/explain.js';
import { written } from './testing/play.js';

const one = (text: string, type = 'Sorcery', cost = '{2}{G}'): AbilityIR => written('Test Words', type, cost, text, type.startsWith('Creature') ? { pt: '2/2' } : {}).extra[0] as AbilityIR;
const conf = (text: string, type?: string, cost?: string) => one(text, type, cost).conf;
const steps = (text: string, type?: string, cost?: string): StepIR[] => { const a = one(text, type, cost); return 'effect' in a && a.effect ? a.effect.steps : []; };

describe('said and read again', () => {
  it('"Copy target spell X times"', () => {
    const a = one('Copy target spell X times.', 'Instant', '{X}{U}');
    expect(a.conf).toBe('understood');
    expect(explainAbility(a)).toBe('Copy target spell X times.');
    expect(steps(explainAbility(a), 'Instant', '{X}{U}')).toStrictEqual(steps('Copy target spell X times.', 'Instant', '{X}{U}'));
  });
});

describe('optional digs', () => {
  const dig = (take: string) => steps(`Look at the top five cards of your library. ${take} into your hand. Put the rest on the bottom of your library.`)[0];
  it('"you may put all of them": all or none (CR 608.2d)', () => {
    expect(dig('You may put all of them')).toMatchObject({ op: 'dig', take: 5, filter: {}, whole: true });
    expect(dig('You may put any number of them')).not.toHaveProperty('whole');
    expect(dig('You may put up to two of them')).not.toHaveProperty('whole');
    expect(dig('Put all of them')).not.toHaveProperty('filter');
  });
});

describe('filters', () => {
  it('an adjective that names alternatives is not lost beside "creature with flying"', () => {
    expect(conf('Destroy target modified artifact or creature with flying.')).not.toBe('understood');
    expect(conf('Destroy target artifact or creature with flying.')).toBe('understood');
    expect(conf('Destroy target tapped artifact or creature with flying.')).toBe('understood');
    expect(conf('Destroy target modified creature with flying.')).toBe('understood');
  });
  it('"controlled by an opponent who was dealt combat damage": an opponent', () => {
    const f = (who: string) => JSON.stringify(steps(`Gain control of target creature controlled by ${who} who was dealt combat damage by three or more Pirates this turn.`));
    expect(f('an opponent')).toContain('"controller":"opponent"');
    expect(f('a player')).not.toContain('"controller":"opponent"');
    expect(f('a player')).toContain('controllerHitBy');
  });
});

describe('friend or foe', () => {
  const vote = (more: string) => conf(`For each player, choose friend or foe. Each friend draws a card${more}. Each foe discards a card.`);
  it('"each player" beside "each friend" is every player, which a side cannot say', () => {
    expect(vote(' and each player gains 1 life')).not.toBe('understood');
    expect(vote('')).toBe('understood');
    expect(vote(' and gains 1 life')).toBe('understood');
  });
});
