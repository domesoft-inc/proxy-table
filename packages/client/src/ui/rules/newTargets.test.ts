// New targets for a spell that has some (CR 115.7d): the panel offers its present target too, also one that is no longer legal.
import { describe, expect, it } from 'vitest';
import type { Prompt } from '@proxytable/rules';
import { PromptDraft, targetsOffered } from './draft.js';

const prompt = {
  id: 'p1', seat: 0, for: 's1', title: 'choosing new targets',
  body: { k: 'targets', reqs: [{ what: 'object', min: 1, max: 1, text: 'target creature' }], legal: [[{ obj: 'ox' }]], now: [[{ obj: 'gone' }]] },
  default: { k: 'targets', chosen: [[{ obj: 'gone' }]] },
} as unknown as Prompt;

describe('a present target that may stay', () => {
  it('is offered beside the legal ones, and can be taken back after another was chosen', () => {
    const body = prompt.body as Extract<Prompt['body'], { k: 'targets' }>;
    expect(targetsOffered(body, 0)).toStrictEqual([{ obj: 'ox' }, { obj: 'gone' }]);
    const draft = new PromptDraft(prompt);
    expect(draft.chosen).toStrictEqual([[{ obj: 'gone' }]]);
    draft.toggleFor(0, { obj: 'ox' });
    expect(draft.chosen).toStrictEqual([[{ obj: 'ox' }]]);
    draft.toggleFor(0, { obj: 'gone' });
    expect(draft.chosen).toStrictEqual([[{ obj: 'gone' }]]);
    expect(draft.toggleFor(0, { obj: 'yak' })).toBe(false);
  });
});
