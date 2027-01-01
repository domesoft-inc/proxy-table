// Shields for each of several and against any source of a kind, what a spell aimed at ~ is turned to, counters up to a total, and cards chosen from a shown hand.
import { describe, expect, it } from 'vitest';
import type { Seat } from './state.js';
import { charsOnBoard } from './rules.js';
import { aimAt, both, fight, playedWhole, readCard, say } from './testing/play.js';

const spell = (text: string, name = 'Test Word') => readCard(name, 'Instant', '{0}', text);
const body = (name: string, pt: string, text = '', kind = 'Bear') => readCard(name, 'Creature — ' + kind, '{0}', text, pt);
const cub = body('Cub', '2/2');
const mole = body('Mole', '1/1', '', 'Mole');
const meant = (card: ReturnType<typeof readCard>): unknown => JSON.parse(JSON.stringify(card.extra, (k, v: unknown) => (k === 'span' ? undefined : v)));
const says = (pairs: [string, string][]) => { for (const [said, plain] of pairs) expect(meant(spell(said)), said).toStrictEqual(meant(spell(plain))); };

describe('shields', () => {
  it('one for each of them (CR 615.7)', () => {
    const t = playedWhole({ hands: [[spell('Prevent the next 1 damage that would be dealt to each creature and each player this turn.'), spell('Storm deals 2 damage to each creature and each player.', 'Storm')], []], battlefield: [[body('Ox', '3/5')], [body('Elk', '3/5')]] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Word');
    t.cast(0, 'Storm');
    expect([t.sc.find('Ox').damage, t.sc.find('Elk').damage, before[0]! - t.life(0), before[1]! - t.life(1)]).toStrictEqual([1, 1, 1, 1]);
  });
  it('the next time any Bear would, once, and nothing else (CR 615.8)', () => {
    const t = playedWhole({ hands: [[], [spell('The next time a Bear would deal damage to you this turn, prevent that damage.')]], battlefield: [[cub, mole], []] });
    const before = t.life(1);
    t.d.pass(0);
    t.cast(1, 'Test Word');
    fight(t, [['Cub', 1 as Seat], ['Mole', 1 as Seat]]);
    expect(before - t.life(1)).toBe(1);
  });
  it('the next time this very creature would', () => {
    const guard = body('Guard', '2/2', '{0}: The next time Guard would deal damage to you this turn, prevent that damage. Any player may activate this ability.');
    const t = playedWhole({ battlefield: [[guard, mole], []] });
    const before = t.life(1);
    t.d.pass(0);
    t.activate(1, 'Guard', 0);
    fight(t, [['Guard', 1 as Seat], ['Mole', 1 as Seat]]);
    expect(before - t.life(1)).toBe(1);
  });
});

describe('what is aimed at ~', () => {
  const fairy = body('Fairy', '1/3', '{0}: Change the target of target spell that targets only Fairy. The new target must be a creature.');
  it('goes to another creature, never to a player (CR 115.7)', () => {
    const t = playedWhole({ hands: [[], [spell('Bolt deals 1 damage to any target.', 'Bolt')]], battlefield: [[fairy, body('Ox', '3/5')], []] });
    let offered = -1;
    t.d.pass(0);
    t.put(1, 'Bolt', aimAt(['Fairy']));
    t.d.pass(1);
    t.activate(0, 'Fairy', 0, (p) => { if (p.body.k === 'targets' && p.title.includes('new target')) offered = p.body.legal.flat().filter((x) => 'player' in x).length; return undefined; });
    t.settle();
    expect([offered, t.sc.find('Fairy').damage, t.sc.find('Ox').damage]).toStrictEqual([0, 0, 1]);
  });
});

describe('counters and cards', () => {
  it('no more than the total, and fewer if wanted (CR 122.1)', () => {
    const toy = readCard('Toy', 'Artifact Creature — Beast', '{0}', '{X}: Put up to X +1/+0 counters on Toy. This ability can\'t cause the total number of +1/+0 counters on Toy to be greater than four.', '0/4');
    const t = playedWhole({ battlefield: [[toy], []] });
    t.sc.find('Toy').counters['+1/+0'] = 2;
    let most = -1;
    t.activate(0, 'Toy', 0, (p) => { if (p.body.k === 'x') return { k: 'x', x: 5 }; if (p.body.k !== 'chooseNumber') return undefined; most = p.body.max; return { k: 'chooseNumber', n: 1 }; });
    expect([most, t.sc.find('Toy').counters['+1/+0']]).toStrictEqual([2, 3]);
  });
  it('one more for each creature that comes this turn', () => {
    const t = playedWhole({ hands: [[spell('This turn, each creature you control enters with an additional +1/+1 counter on it.'), cub], []] });
    t.cast(0, 'Test Word');
    t.cast(0, 'Cub');
    expect(t.sc.find('Cub').counters['+1/+1']).toBe(1);
  });
  it('the card chosen from a shown hand goes into the library, third from the top', () => {   // the top is the last of the list
    const t = playedWhole({ hands: [[spell('Target opponent reveals their hand. You choose a creature card from it. That player puts that card into their library third from the top.')], [cub]], libraries: [[], [mole, mole, mole]] });
    t.cast(0, 'Test Word', aimAt([1]));
    expect(t.names(t.sc.state.zones.library[1] ?? []).indexOf('Cub')).toBe(1);
  });
  it('loses the one ability chosen, and keeps the other (CR 613.1f)', () => {
    const bird = body('Bird', '1/1', 'Flying, first strike');
    const t = playedWhole({ hands: [[spell('Target creature loses your choice of flying or first strike until end of turn.')], []], battlefield: [[], [bird]] });
    t.cast(0, 'Test Word', aimAt(['Bird']));
    const has = charsOnBoard(t.sc.state, t.sc.lib, t.sc.id('Bird')).abilities.map((a) => JSON.stringify(a));
    expect([has.some((a) => a.includes('flying')), has.some((a) => a.includes('firstStrike'))]).toStrictEqual([false, true]);
  });
  it('an Aura goes from one creature to another (CR 701.3)', () => {
    const veil = readCard('Veil', 'Enchantment — Aura', '{0}', 'Enchant creature\nEnchanted creature gets +1/+1.');
    const t = playedWhole({ hands: [[veil, spell('Attach target Aura attached to a creature to another creature.')], []], battlefield: [[cub, mole], []] });
    t.cast(0, 'Veil', aimAt(['Cub']));
    t.cast(0, 'Test Word', both(aimAt(['Veil']), say(true)));
    expect(t.sc.find('Veil').attachedTo).toStrictEqual({ obj: t.sc.id('Mole') });
  });
  it('the same in other words', () => says([
    ['Create an 8/8 Beast creature token that\'s red, green, and white.', 'Create an 8/8 red, green, and white Beast creature token.'],
    ['Target player loses 1 life and reveals their hand.', 'Target player loses 1 life. That player reveals their hand.'],
    ['Target land becomes a 2/2 green creature that\'s still a land.', 'Target land becomes a 2/2 green creature. It\'s still a land.'],
  ]));
  it('blue as well as what it was, and until an upkeep', () => {
    const t = playedWhole({ hands: [[spell('Target creature becomes blue in addition to its other colors until end of turn.')], []], battlefield: [[], [readCard('Imp', 'Creature — Imp', '{B}', '', '1/1')]] });
    t.cast(0, 'Test Word', aimAt(['Imp']));
    expect([...charsOnBoard(t.sc.state, t.sc.lib, t.sc.id('Imp')).colors].sort()).toStrictEqual(['B', 'U']);
    expect(JSON.stringify(meant(spell('Exile the top card of your library. Until the beginning of your next upkeep, you may play that card.')))).toContain('"dur":"untilYourNextUpkeep"');
  });
});
