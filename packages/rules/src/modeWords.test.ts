// The modes prompt says what each mode does (CR 700.2): the words of the card where the compiler
// read them, and the engine's own description of the instructions where the modes came as data.
import { describe, expect, it } from 'vitest';
import type { Prompt } from './prompts.js';
import { playTable, spellOf, written, type PlayTable } from './testing/play.js';
import { basic, creature, instant } from './testing/scenario.js';

const modes = (t: PlayTable): Extract<Prompt['body'], { k: 'modes' }> => {
  const body = t.sc.state.pending?.prompts[0]?.body;
  if (!body || body.k !== 'modes') throw new Error('no modes prompt is open');
  return body;
};

describe('the modes prompt carries each mode in words', () => {
  it('a modal spell, as it is cast (CR 601.2b)', () => {
    const charm = written('Test Charm', 'Instant', '{1}{G}', 'Choose one —\n• Draw a card.\n• Target creature gets +2/+2 until end of turn.\n• Create a Treasure token.');
    const t = playTable({ hands: [[charm], []], libraries: [[basic('Forest')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Charm'), face: 'front' });
    expect(modes(t).texts).toStrictEqual(['Draw a card.', 'Target creature gets +2/+2 until end of turn. (nothing to target)', 'Create a Treasure token.']);
  });

  it('a mode with a flavour name is shown without it, and a mode with an additional cost says so', () => {
    const shout = written('Test Shout', 'Sorcery', '{G}', 'Choose one and pay the additional cost.\n• Hush — {1} — Draw a card.\n• {2} — Test Shout deals 2 damage to any target.');
    const t = playTable({ hands: [[shout], []], libraries: [[basic('Forest')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Shout'), face: 'front' });
    expect(modes(t).texts).toStrictEqual(['Draw a card. (with its additional cost)', 'Test Shout deals 2 damage to any target. (with its additional cost)']);
  });

  it('a modal triggered ability, as it resolves', () => {
    const sage = written('Test Sage', 'Creature — Wizard', '{1}{U}', 'When Test Sage enters, choose one —\n• You gain 3 life.\n• Each opponent loses 1 life.', { pt: '1/1' });
    const t = playTable({ hands: [[sage], []] });
    let seen: string[] = [];
    t.cast(0, 'Test Sage', (p) => {
      if (p.body.k !== 'modes') return undefined;
      seen = p.body.texts;
      return { k: 'modes', modes: [1] };
    });
    expect(seen).toStrictEqual(['You gain 3 life.', 'Each opponent loses 1 life.']);
    expect(t.life(1)).toBe(39);
  });

  it('modes given as data are described from their instructions', () => {
    const data = instant('Test Fork', '{G}', { abilities: [spellOf('Choose one.', [{ op: 'modal', min: 1, max: 1, modes: [
      { steps: [{ op: 'draw', who: 'you', n: 2 }] },
      { steps: [{ op: 'destroy', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' } } }] },
    ] }])] });
    const t = playTable({ hands: [[data], []], battlefield: [[], [creature('Test Bear', '{1}{G}', 2, 2)]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Fork'), face: 'front' });
    expect(modes(t).texts).toStrictEqual(['Draw two cards.', 'Destroy target creature.']);
  });
});
