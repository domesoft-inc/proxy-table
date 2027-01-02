// The engine's facts on cards: the P/T badge and the other labels the game puts on them.
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { fakeRulesLink, obj, objRules, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { chosenLabel, keywordWords, rulesBadges } from './cardRules.js';
import { RulesController } from './controller.js';
import { PromptDraft } from './draft.js';

useFakeDom();

describe('a card\'s tooltip', () => {
  it('names keywords in words', () => {
    expect(['firstStrike', 'doubleStrike', 'flying'].map(keywordWords)).toEqual(['first strike', 'double strike', 'flying']);
  });
});

describe('the choice made as a permanent entered', () => {
  it('is said on the card in words, a chosen player by name; nothing for a permanent with no choice', () => {
    const who = (seat: number): string => ['Ann', 'Bo'][seat] ?? '?';
    expect(chosenLabel({ chosen: { color: 'R' } }, who)).toBe('chose red');
    expect(chosenLabel({ chosen: { types: ['Elf', 'Goblin'] } }, who)).toBe('chose Elf and Goblin');
    expect(chosenLabel({ chosen: { player: 1 } }, who)).toBe('chose Bo');
    expect(chosenLabel({ chosen: { word: 'Dawn' } }, who)).toBe('chose Dawn');
    expect(chosenLabel({ chosen: { name: 'Amber Idol' } }, who)).toBe('chose "Amber Idol"');
    expect(chosenLabel({}, who)).toBeNull();
    expect(chosenLabel({ chosen: {} }, who)).toBeNull();
  });
});

describe('a card exiled with a permanent', () => {
  it('says which permanent, also when the card is face down, and nothing on any other exiled card', () => {
    const keeper = obj('k', 'Copper Warden', { rules: objRules('Copper Warden') });
    const held = obj('x1', 'Dawn Recruit', { zone: 'exile', owner: 1, rules: objRules('Dawn Recruit'), exiledWith: 'k' });
    const hidden = obj('x2', null, { zone: 'exile', owner: 1, faceDown: true, exiledWith: 'k' });
    const loose = obj('x3', 'Amber Idol', { zone: 'exile', owner: 1, rules: objRules('Amber Idol') });
    const rules = new RulesController(fakeRulesLink(seatView({ battlefield: [keeper], exile: [held, hidden, loose] })).link, { card: () => undefined });
    const badges = (o: typeof held): string[] => rulesBadges(rules, { iid: o.id, ref: null, owner: o.owner, tapped: false, faceDown: o.faceDown, counters: {}, token: false, commander: false }, 'exile')
      .filter((b) => b.className.includes('r-exiled-with')).map((b) => b.textContent ?? '');
    expect([held, hidden, loose].map(badges)).toEqual([['with Copper Warden'], ['with Copper Warden'], []]);
  });
});

describe('a merged permanent', () => {
  it('names the cards under it, and one that lies face down only as that', () => {
    const top = obj('m', 'Copper Warden', { rules: objRules('Copper Warden'), under: [{ key: '0:dawn recruit', name: 'Dawn Recruit', face: 'front' }, null] });
    const rules = new RulesController(fakeRulesLink(seatView({ battlefield: [top] })).link, { card: () => undefined });
    const card = { iid: 'm', ref: null, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false };
    expect(rulesBadges(rules, card, 'battlefield').filter((b) => b.className.includes('r-merged')).map((b) => b.textContent)).toEqual(['+ Dawn Recruit, a face-down card']);
    expect(rules.under('m')).toEqual([{ name: 'Dawn Recruit', gives: true }, { name: null, gives: false }]);
  });
});

describe('the P/T badge on every creature', () => {
  it('is drawn also when the numbers are the printed ones', () => {
    const recruit = obj('a', 'Dawn Recruit', { rules: objRules('Dawn Recruit', { pt: [2, 2], basePt: [2, 2] }) });
    const rules = new RulesController(fakeRulesLink(seatView({ battlefield: [recruit] })).link, { card: () => ({ pt: '2/2' }) as Card });
    const badges = rulesBadges(rules, { iid: 'a', ref: { name: 'Dawn Recruit', set: '', num: '' }, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false }, 'battlefield');
    expect(badges.filter((b) => b.textContent === '2/2')).toHaveLength(1);
  });
});

describe('a permanent that became a copy', () => {
  const badgesOf = (o: ReturnType<typeof obj>, zone: 'battlefield' | 'graveyard' = 'battlefield') => {
    // A graveyard is one of a list by seat; the object must be one the game shows, or nothing is tested.
    const rules = new RulesController(fakeRulesLink(seatView(zone === 'graveyard' ? { graveyards: [[o], []] } : { battlefield: [o] })).link, { card: () => undefined });
    expect(rules.object(o.id)).toBe(o);
    return rulesBadges(rules, { iid: o.id, ref: null, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false }, zone)
      .filter((b) => b.className.includes('r-copy')).map((b) => [b.textContent, b.title]);
  };

  it('wears a small mark that names the card it really is', () => {
    const copying = obj('a', 'Dawn Recruit', { rules: objRules('Copper Warden', { copy: true }) });
    expect(badgesOf(copying)).toEqual([['copy', 'A copy of Copper Warden for now. The card itself is Dawn Recruit.']]);
  });

  it('has no such mark when it is itself, or anywhere but the battlefield', () => {
    expect(badgesOf(obj('a', 'Dawn Recruit', { rules: objRules('Dawn Recruit') }))).toEqual([]);
    // In a graveyard not even one whose reading still says it is a copy.
    expect(badgesOf(obj('a', 'Dawn Recruit', { zone: 'graveyard', rules: objRules('Copper Warden', { copy: true }) }), 'graveyard')).toEqual([]);
  });
});

describe('a battle', () => {
  const siege = obj('s', 'Test Siege', { rules: objRules('Test Siege', { types: ['battle'], subtypes: ['Siege'], pt: null, basePt: null }), counters: { defense: 3 }, protector: 1 });
  const card = { iid: 's', ref: null, owner: 0, tapped: false, faceDown: false, counters: { defense: 3 }, token: false, commander: false };

  it('shows its defense and who protects it', () => {
    const rules = new RulesController(fakeRulesLink(seatView({ battlefield: [siege] })).link, { card: () => undefined });
    const badges = rulesBadges(rules, card, 'battlefield').map((b) => [b.className.match(/r-[a-z]+/)?.[0], b.textContent]);
    expect(badges).toContainEqual(['r-defense', '⛨3']);
    expect(badges).toContainEqual(['r-protector', 'protected by Bob']);
  });

  it('can be aimed at when declaring attackers, also by its own controller', () => {
    const prompt = { id: 1, seat: 0, for: null, private: false, title: 'declaring attackers', body: { k: 'attackers', must: [], options: [{ id: 'a', targets: [{ player: 1 }, { obj: 's' }] }] }, default: { k: 'attackers', attacks: [] } };
    const draft = new PromptDraft(prompt as never);
    expect(draft.clickObj('s')).toBe(true);
    draft.clickObj('a');
    expect(draft.attacks.get('a')).toEqual({ obj: 's' });
  });
});

describe('a number too long for its badge', () => {
  it('is said in full in the tooltip', () => {
    const o = obj('k', 'Copper Warden', { rules: { ...objRules('Copper Warden'), pt: [123456, 234567], damage: 1234567 } as never });
    const rules = new RulesController(fakeRulesLink(seatView({ battlefield: [o] })).link, { card: () => undefined });
    const titles = rulesBadges(rules, { iid: 'k', ref: null, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false }, 'battlefield').map((b) => b.title).join(' | ');
    expect(titles).toContain('123456/234567');
    expect(titles).toContain('1234567');
  });
});
