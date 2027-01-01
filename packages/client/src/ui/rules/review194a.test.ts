// Findings of a review of the rules screens: what a question and a card say to who looks at them.
import { describe, expect, it } from 'vitest';
import { fakeRulesLink, obj, objRules, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { rulesBadges } from './cardRules.js';
import { RulesController } from './controller.js';
import { withNames, type Names } from './words.js';

useFakeDom();

describe('the "phased out" badge', () => {
  const badges = (o: ReturnType<typeof obj>) => rulesBadges(new RulesController(fakeRulesLink(seatView({ battlefield: [o] })).link, { card: () => undefined }), { iid: o.id, ref: null, owner: o.owner, tapped: false, faceDown: o.faceDown, counters: {}, token: false, commander: false }, 'battlefield')
    .filter((b) => b.className.includes('r-phased'));
  it('is on a face-down permanent of another player too, whose facts are not sent', () => {
    expect(badges(obj('a', null, { zone: 'phased', owner: 1, faceDown: true })).map((b) => b.textContent)).toEqual(['phased out']);
  });
  it('promises no moment at which it is back', () => {
    const [badge] = badges(obj('a', 'Dawn Recruit', { zone: 'phased', rules: objRules('Dawn Recruit') }));
    expect(badge?.title).toBe('Phased out: it is treated as though it does not exist until it phases in');
    expect(badges(obj('b', 'Dawn Recruit', { rules: objRules('Dawn Recruit') }))).toEqual([]);
  });
});

describe('the players by name in a question', () => {
  const names: Names = { players: ['Alice', 'Bob'], objects: new Map(), stack: [] };
  it('a word that is itself the answer stays as it is', () => {
    expect(withNames(names, { k: 'chooseType', text: 'Seat 2 chooses a card name', options: ['Test Relic', 'Seat 2'] })).toEqual({ k: 'chooseType', text: 'Bob chooses a card name', options: ['Test Relic', 'Seat 2'] });
  });
  it('an option answered by its place says the name', () => {
    expect(withNames(names, { k: 'replacement', options: ['Seat 2 draws'] })).toEqual({ k: 'replacement', options: ['Bob draws'] });
  });
});
