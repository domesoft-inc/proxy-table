import { describe, expect, it } from 'vitest';
import { rulesPlayer } from '../../testing/rulesKit.js';
import { designationTags, stackKindWord } from './words.js';

describe("what a seat plate says of a player's designations", () => {
  it('nothing for a player with none', () => {
    expect(designationTags(rulesPlayer(0))).toStrictEqual([]);
    expect(designationTags(undefined)).toStrictEqual([]);
  });

  it("the monarch, the city's blessing and each emblem's words", () => {
    const tags = designationTags(rulesPlayer(1, { monarch: true, blessing: true, story: true, emblems: [{ id: 'e1', text: ['Creatures you control get +1/+1.'] }, { id: 'e2', text: ['Whenever you cast a spell, you gain 1 life.'] }] }));
    expect(tags.map((t) => [t.kind, t.text])).toStrictEqual([['monarch', '♛ monarch'], ['blessing', "city's blessing"], ['story', 'enduring story'], ['emblem', '2 emblems']]);
    expect(tags[3]?.title).toBe('Emblem: Creatures you control get +1/+1.\nEmblem: Whenever you cast a spell, you gain 1 life.');
    expect(designationTags(rulesPlayer(0, { emblems: [{ id: 'e1', text: ['You have no maximum hand size.'] }] })).map((t) => t.text)).toStrictEqual(['emblem']);
  });
});

describe('what a thing on the stack is called', () => {
  it('a spell, a trigger, an ability', () => {
    expect([stackKindWord({ kind: 'spell' }), stackKindWord({ kind: 'triggered' }), stackKindWord({ kind: 'activated' }), stackKindWord({ kind: 'manual' })])
      .toStrictEqual(['Spell', 'Trigger', 'Ability', 'By hand']);
  });

  it('a copy of a spell says it is a copy', () => {
    expect(stackKindWord({ kind: 'spell', copy: true })).toBe('Copy');
  });
});
