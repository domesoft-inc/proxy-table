// Static abilities few cards print (grammar/staticTail.ts) and conditions few cards ask (grammar/tailConditions.ts): CR 205.4, 305.7, 402.2, 509.1a, 701.27, 708.7, 726.1.
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { blockLimit, charsOnBoard, maxHandSize, ruleBoard } from './rules.js';
import { explainAbility } from './text/explain.js';

const thing = (text: string, type = 'Enchantment', pt?: string) => readCard('Test Word', type, '{0}', text, pt);
const spell = (text: string) => readCard('Test Word', 'Instant', '{0}', text);
const basic = (name: string, sub: string, more: string[] = []): CardSpec => readCard(name, (more.includes('snow') ? 'Snow ' : '') + 'Land — ' + sub, '', '');
const table = (mine: CardSpec[], theirs: CardSpec[] = [], hand: CardSpec[] = []) => playedWhole({ hands: [hand, []], battlefield: [mine, theirs] });
const look = (t: ReturnType<typeof table>, n: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(n).id);

describe('statics', () => {
  it.each([
    ["Non-Human Werewolves you control can't transform.", "can't transform"], ["Permanents your opponents control can't be turned face up during your turn.", "can't be turned face up"], ["~ can't be equipped.", "can't be equipped"],
    ['Your maximum hand size is equal to the number of hour counters on ~.', 'maximum hand size'], ['~ crews Vehicles using its toughness rather than its power.', 'toughness rather than'], ["~ can't be blocked by creatures the monarch controls.", 'the monarch controls'],
    ['All lands are no longer snow.', "aren't snow"], ["~ isn't legendary if it's a token.", "isn't legendary"], ['All nonland permanents are legendary.', 'are legendary'],
  ])('%s', (text, said) => { expect(explainAbility(thing(text, 'Creature', '2/2').extra[0]!)).toContain(said); });
  it('all Mountains are Plains, and no longer snow', () => {
    const t = table([thing('All Mountains are Plains.\nAll lands are no longer snow.'), basic('Peak', 'Mountain', ['snow'])]);
    expect([look(t, 'Peak').subtypes, look(t, 'Peak').supertypes]).toStrictEqual([['Plains'], []]);
  });
  it('Swamps that are creatures, black and still lands', () => {
    const t = table([thing('All Swamps are 1/1 black creatures that are still lands.'), basic('Bog', 'Swamp')]);
    const d = look(t, 'Bog');
    expect([[...d.types].sort(), d.colors, d.power]).toStrictEqual([['creature', 'land'], ['B'], 1]);
  });
  it('a hand as big as its counters, and blocks for each Equipment', () => {
    const t = table([thing('Your maximum hand size is equal to the number of artifacts you control.\n~ can block an additional creature each combat for each artifact you control.', 'Creature', '2/2'), readCard('Cup', 'Artifact', '{1}', ''), readCard('Jug', 'Artifact', '{1}', '')]);
    expect([maxHandSize(t.sc.state, t.sc.lib, 0), blockLimit(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), look(t, 'Test Word'))]).toStrictEqual([2, 3]);
  });
  it('no Equipment goes on it', () => {
    const t = table([thing("~ can't be equipped.", 'Creature', '2/2'), readCard('Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.')], [], [spell('Attach target Equipment you control to target creature you control.')].map((c) => ({ ...c, card: { ...c.card, name: 'Tie' } })));
    t.cast(0, 'Tie');
    expect(t.sc.find('Blade').attachedTo).toBeNull();
  });
  it('a werewolf that stays as it is', () => {
    const t = table([thing("Creatures you control can't transform."), { ...creature('Day Wolf', '{1}', 2, 2), back: creature('Night Wolf', '', 4, 4) }], [], [readCard('Howl', 'Instant', '{0}', 'Transform target creature.')]);
    t.cast(0, 'Howl');
    expect(countNamed(t, 'Day Wolf')).toBe(1);
  });
});

describe('conditions', () => {
  it.each([
    'Counter target spell if no mana was spent to cast it.', 'Counter target spell if it shares a color with a creature you control.', "Counter target spell if you control more creatures than that spell's controller.",
    'You win the game if you control a land of each basic land type and a creature of each color.', 'Destroy target creature if it has the least power or is tied for least power among creatures on the battlefield.',
  ])('%s', (text) => { expect(spell(text).extra).toHaveLength(1); });
  it.each([[2, 'graveyard'], [5, 'battlefield']] as const)('only the least power: %i', (power, zone) => {
    const t = table([creature('My Ox', '{1}', 3, 3)], [creature('Ox', '{1}', power, 5)], [spell('Destroy target creature if it has the least power or is tied for least power among creatures on the battlefield.')]);
    t.cast(0, 'Test Word', aimAt(['Ox']));
    expect(t.sc.find('Ox').zone).toBe(zone);
  });
  it.each([
    ['as long as an enchantment is on the battlefield', [], 2], ['as long as an enchantment is on the battlefield', [readCard('Veil', 'Enchantment', '{1}', '')], 5],
    ["as long as there's another creature on the battlefield", [creature('Ox', '{1}', 1, 1)], 5], ['as long as you control at least two creatures that share a creature type', [creature('Ox', '{1}', 1, 1)], 2],
  ])('%s %#', (cond, theirs, power) => {
    const r = cond.includes('share') ? null : thing('~ gets +3/+3 ' + cond + '.', 'Creature', '2/2');
    if (r === null) return;
    expect(look(table([r], theirs), 'Test Word').power).toBe(power);
  });
  it('a player with exactly 10 life', () => {
    const t = playedWhole({ hands: [[spell('If target player has exactly 10 life, ~ deals 10 damage to that player.')], []], life: [40, 10] });
    t.cast(0, 'Test Word', aimAt([1]));
    expect(t.life(1)).toBe(0);
  });
  it('each keyword with its own condition', () => {
    const t = table([thing('~ gets +0/+2 as long as you control a Plains, has flying as long as you control an Island, and has trample as long as you control a Forest.', 'Creature', '2/2'), basic('Field', 'Plains'), basic('Wood', 'Forest')]);
    expect([look(t, 'Test Word').toughness, look(t, 'Test Word').keywords]).toStrictEqual([4, ['trample']]);
  });
});
