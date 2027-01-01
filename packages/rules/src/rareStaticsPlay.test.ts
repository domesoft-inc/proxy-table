// Static abilities one or two cards print (grammar/staticRare.ts) and their other words (sameWordsRare.ts): CR 502.3, 506.2, 508.1, 602.5, 605.1, 702.14, 702.29.
import { describe, expect, it } from 'vitest';
import { aimAt, blockChoices, fight, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { advance } from './testing/advance.js';
import { charsOnBoard } from './rules.js';
import { explainAbility } from './text/explain.js';

const thing = (text: string, type = 'Creature', pt: string | undefined = type === 'Creature' ? '2/2' : undefined, name = 'Test Word') => readCard(name, type, '{0}', text, pt);
const spell = (text: string, name = 'Test Word') => readCard(name, 'Instant', '{0}', text);
const table = (mine: CardSpec[], theirs: CardSpec[] = [], hand: CardSpec[] = []) => playedWhole({ hands: [hand, []], battlefield: [mine, theirs], libraries: [0, 1].map(() => Array.from({ length: 6 }, (_, i) => creature('Card ' + i, '{9}', 1, 1))) });
const look = (t: PlayTable, n: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(n).id);
const nextTurn = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.step === 'main1'); };

describe('read', () => {
  it.each([
    ["~ can't attack if it attacked during your last turn.", "can't attack"], ["Creatures that attacked during their controller's last turn can't attack.", 'last turn'],
    ["~ doesn't untap during your untap step if it attacked during your last turn.", 'last turn'], ["Players can't cycle cards.", "can't cycle cards"],
    ["Creatures with flying can't attack or block, and their activated abilities with {T} in their costs can't be activated.", '{T} in their costs'],
    ["As long as ~ is attacking, defending player can't cast spells.", "can't cast"], ["~ can't attack alone unless ~ has a +1/+1 counter on ~.", '+1/+1 counter'],
    ['All lands lose all abilities except mana abilities.', 'except mana abilities'], ["~'s power and toughness are each equal to the number of creatures named ~ on the battlefield.", 'named'],
    ["~ can't be the target of spells unless it attacked or blocked this turn.", 'target of'], ['Spacecraft you control have hexproof.', 'Spacecraft'], ['First strike; legendary landwalk', ''],
    ['Creatures attacking the last chosen player get +1/+0.', 'last chosen player'], ['Creatures that share a color with equipped creature get +1/+1.', 'share a color'],
    ['Each creature with the greatest mana value has protection from each color.', 'greatest mana value'], ['Protection from snow', 'snow'],
    ["As long as it's your turn and you control four or more Mountains, ~ gets +X/+0, where X is the number of Mountains you control.", 'Mountain'],
  ])('%s', (text, said) => { const c = thing(text); expect(c.extra.every((a) => a.conf === 'understood')).toBe(true); expect(c.extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each(['Creatures enter tapped this turn.', 'Permanents enter tapped this turn.\nDraw a card.', '~ deals 3 damage to each creature without flying if {R} was spent to cast ~ and 3 damage to each creature with flying if {G} was spent to cast ~.'])('%s', (text) => { expect(spell(text).extra[0]?.conf).toBe('understood'); });
});

describe('play', () => {
  it('rests for a turn after an attack, and no longer', () => {
    const t = table([thing("~ can't attack if it attacked during your last turn."), creature('Ox', '{1}', 1, 1)], [creature('Cow', '{1}', 1, 9)]);
    expect(t.sc.state.turn.active).toBe(0);
    fight(t, [['Test Word', 1]]);
    nextTurn(t); nextTurn(t);
    expect(t.sc.state.turn.active).toBe(0);
    expect(() => fight(t, [['Test Word', 1]])).toThrow();
  });
  it('abilities with {T} rest, others do not', () => {
    const bird = thing('Flying\n{T}: Draw a card.\n{0}: Draw a card.', 'Creature', '1/1', 'Bird');
    const t = table([thing("Creatures with flying can't attack or block, and their activated abilities with {T} in their costs can't be activated.", 'Enchantment'), bird]);
    expect(() => t.activate(0, 'Bird', 1)).toThrow();
    t.activate(0, 'Bird', 2);
  });
  it('lands keep only their mana', () => {
    const land = readCard('Mill', 'Land', '', '{T}: Add {C}.\n{2}, {T}: Draw a card.');
    const t = table([thing('All lands lose all abilities except mana abilities.', 'Enchantment'), land]);
    expect(look(t, 'Mill').abilities).toHaveLength(1);
  });
  it('as big as how many share its name', () => {
    const rats = thing("~'s power and toughness are each equal to the number of creatures named ~ on the battlefield.", 'Creature', '*/*');
    const t = table([rats], [rats, creature('Ox', '{1}', 1, 1)]);
    expect(t.sc.state.zones.battlefield.map((id) => charsOnBoard(t.sc.state, t.sc.lib, id).power)).toStrictEqual([2, 2, 1]);
  });
  it('the last chosen player', () => {
    const t = table([thing('{0}: Choose an opponent.\nCreatures attacking the last chosen player get +3/+0.', 'Enchantment'), creature('Ox', '{1}', 1, 1)]);
    t.activate(0, 'Test Word', 0);
    const before = t.life(1);
    fight(t, [['Ox', 1]]);
    expect(t.life(1)).toBe(before - 4);
  });
  it('colors it shares with what it is attached to', () => {
    const t = table([thing('Creatures that share a color with equipped creature get +1/+1.', 'Artifact — Equipment'), creature('Red Ox', '{R}', 1, 1), creature('Red Cow', '{R}', 1, 1), creature('Blue Cow', '{U}', 1, 1)], [], [spell('Attach target Equipment you control to target creature you control.', 'Tie')]);
    t.cast(0, 'Tie', aimAt(['Test Word'], ['Red Ox']));
    expect(['Red Ox', 'Red Cow', 'Blue Cow'].map((n) => look(t, n).power)).toStrictEqual([2, 2, 1]);
  });
  it('walks where a legendary land is', () => {
    const t = table([thing('Legendary landwalk')], [creature('Cow', '{1}', 1, 9), readCard('Hall', 'Legendary Land', '', '{T}: Add {C}.')]);
    expect(blockChoices(t, [['Test Word', 1]])).toStrictEqual({});
    const u = table([thing('Legendary landwalk')], [creature('Cow', '{1}', 1, 9), readCard('Hut', 'Land', '', '{T}: Add {C}.')]);
    expect(Object.keys(blockChoices(u, [['Test Word', 1]]))).toStrictEqual(['Cow']);
  });
});
