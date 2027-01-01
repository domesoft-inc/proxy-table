// Lines of planeswalkers and modal spells: one that calls itself by the first word of its name, a type of it too (CR 201.5); "You may cast that card. If you
// don't, ..." (CR 601.2, 608.2g); a card looked at, shown and taken (CR 701.20a); a copy until your next turn (CR 611.2a, 707.2); "up to one creature" and
// "one of them" with no target (CR 608.2d); a total mana value (CR 608.2d); base power alone (CR 613.4b); "its controller incubates" (CR 701.53a).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countersOf, pick, playedWhole, readCard, say, written } from './testing/play.js';
import { basic, creature, placed, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { chars } from './characteristics.js';

const walker = (text: string, name = 'Orrin Wrathful', type = 'Ajani') => placed(written(name, 'Legendary Planeswalker — ' + type, '{3}', text, { loyalty: '4' }), { counters: { loyalty: 4 } });
const word = (text: string) => readCard('Test Word', 'Sorcery', '{0}', text);
const conf = (text: string): string[] => written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf);
const ox = (name: string, cost = '{1}') => creature(name, cost, 2, 2);
const sizeOf = (t: ReturnType<typeof playedWhole>, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };

describe('a walker that is named as its type', () => {
  it('deals the damage itself', () => {
    const t = playedWhole({ battlefield: [[walker('[−2]: Ajani deals 3 damage to any target and you gain 3 life.', 'Ajani Wrathful')], []] });
    t.activate(0, 'Ajani Wrathful', 0, aimAt([1]));
    expect([t.life(0), t.life(1)]).toStrictEqual([43, 37]);
  });
  it('but a type with a word before it is the type', () => {
    const a = written('Goblin Shouter', 'Creature — Goblin', '{1}', 'Whenever another Goblin enters, you gain 1 life.', { pt: '1/1' }).extra[0];
    expect(a && explainAbility(a)).toContain('another Goblin');
  });
});

describe('the top card, cast now or never', () => {
  const TEXT = "[+1]: Exile the top card of your library. You may cast that card. If you don't, Orrin deals 2 damage to each opponent.";
  const play = (top: ReturnType<typeof ox>, yes: boolean) => {
    const t = playedWhole({ battlefield: [[walker(TEXT)], []], libraries: [[top, sorcery('Page', '{1}')], []] });
    t.activate(0, 'Orrin Wrathful', 0, say(yes));
    return t;
  };
  it('cast, and paid for', () => {
    const t = play(ox('Top Ox', '{2}{G}'), true);
    expect([t.sc.find('Top Ox').zone, t.life(1), t.sc.state.players[0]?.pool.length]).toStrictEqual(['battlefield', 40, 12]);
  });
  it.each([[ox('Top Ox'), false], [basic('Forest', 'Top Forest'), true]] as const)('not cast: damage, and it stays exiled', (card, yes) => {
    const t = play(card as ReturnType<typeof ox>, yes);
    expect([t.sc.state.zones.exile.length, t.life(1)]).toStrictEqual([1, 38]);
  });
  it('alone it may be a leave for later, and is not read', () => { expect(conf('Exile the top card of your library. You may cast that card.')).toStrictEqual(['none']); });
});

describe('a card looked at, shown and taken', () => {
  it.each([[true, 'hand', 37], [false, 'library', 40]] as const)('%s', (yes, zone, life) => {
    const t = playedWhole({ battlefield: [[walker('[+1]: Look at the top card of your library. You may reveal that card and put it into your hand. If you do, you lose life equal to its mana value.')], []], libraries: [[ox('Top Ox', '{2}{G}'), sorcery('Page', '{1}')], []] });
    const events = t.activate(0, 'Orrin Wrathful', 0, say(yes));
    expect([t.sc.find('Top Ox').zone, t.life(0), events.some((e) => e.e.k === 'reveal' && e.e.to === 'all')]).toStrictEqual([zone, life, yes]);
  });
});

describe('a copy until your next turn', () => {
  it('lasts through the other turn and ends as yours begins', () => {
    const t = playedWhole({ hands: [[word('Target creature you control becomes a copy of target creature until your next turn.')], []], battlefield: [[ox('My Ox')], [creature('Far Giant', '{5}', 7, 8)]], libraries: [[sorcery('P1', '{1}'), sorcery('P2', '{1}')], [sorcery('P3', '{1}'), sorcery('P4', '{1}')]] });
    const ids = [t.sc.id('My Ox'), t.sc.id('Far Giant')] as const;
    t.cast(0, 'Test Word', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.reqs.map((_r, i) => [{ obj: ids[i] as string }]) } : undefined));
    const size = () => chars(t.sc.state, t.sc.lib, ids[0]).power;
    const seen = [size()];
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 600);
    seen.push(size());
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'upkeep', 1200);
    expect([...seen, size()]).toStrictEqual([7, 7, 2]);
  });
});

describe('small choices with no target', () => {
  it.each([[['Far Ox'], 2], [[], 0]] as const)('counters on up to one creature: %j', (who, n) => {
    const t = playedWhole({ hands: [[word('Put two +1/+1 counters on up to one creature. It gains lifelink until end of turn.')], []], battlefield: [[ox('My Ox')], [ox('Far Ox')]] });
    t.cast(0, 'Test Word', pick(...who));
    expect([countersOf(t, 'Far Ox'), countersOf(t, 'My Ox')]).toStrictEqual([n, 0]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Far Ox')).keywords.includes('lifelink')).toBe(n > 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('My Ox')).keywords).not.toContain('lifelink');
  });
  it('a counter on one of those tapped', () => {
    const t = playedWhole({ hands: [[word('Tap up to three target creatures. Put a stun counter on one of them.')], []], battlefield: [[], [ox('Ox A'), ox('Ox B'), ox('Ox C')]] });
    t.cast(0, 'Test Word', both(aimAt(['Ox A', 'Ox B']), pick('Ox B')));
    expect(['Ox A', 'Ox B', 'Ox C'].map((n) => [t.sc.find(n).status.tapped, countersOf(t, n, 'stun')])).toStrictEqual([[true, 0], [true, 1], [false, 0]]);
    expect(conf('Draw a card. Put a stun counter on one of them.')).toStrictEqual(['none']);
  });
  it('cards with a total mana value', () => {
    const TEXT = 'Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield.';
    const t = playedWhole({ hands: [[word(TEXT)], []], graveyards: [[ox('Ox One', '{1}'), ox('Ox Three', '{3}'), ox('Ox Four', '{4}')], []] });
    t.cast(0, 'Test Word', pick('Ox One', 'Ox Three'));
    expect(['Ox One', 'Ox Three', 'Ox Four'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'battlefield', 'graveyard']);
    const u = playedWhole({ hands: [[word(TEXT)], []], graveyards: [[ox('Ox One', '{1}'), ox('Ox Four', '{4}')], []] });
    expect(() => u.cast(0, 'Test Word', pick('Ox One', 'Ox Four'))).toThrow();
    const a = word(TEXT).extra[0];
    expect(a && explainAbility(a)).toContain('with total mana value 4 or less');
  });
});

describe('sizes, tokens and two verbs', () => {
  it('base power alone', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Dish', 'Artifact Creature — Alien', '{2}', "{3}: Until end of turn, this creature's base power becomes equal to the number of lands you control.", '0/4'), basic('Forest', 'F1'), basic('Forest', 'F2')], []] });
    t.activate(0, 'Test Dish', 0);
    expect(sizeOf(t, 'Test Dish')).toStrictEqual([2, 4]);
    const a = written('Test Dish', 'Artifact Creature — Alien', '{2}', "{3}: Until end of turn, this creature's base power becomes equal to the number of lands you control.", { pt: '0/4' }).extra[0];
    expect(a && explainAbility(a)).toContain(' has base power equal to the number of lands you control');
  });
  it('its controller incubates its mana value', () => {
    const t = playedWhole({ hands: [[word('Exile target nonland permanent. Its controller incubates X, where X is its mana value.')], []], battlefield: [[], [ox('Far Ox', '{2}{G}')]] });
    t.cast(0, 'Test Word', aimAt(['Far Ox']));
    expect([t.sc.find('Incubator').controller, countersOf(t, 'Incubator'), t.sc.find('Far Ox').zone]).toStrictEqual([1, 3, 'exile']);
  });
  it('deals damage and gains a keyword', () => {
    const t = playedWhole({ battlefield: [[readCard('Elda Vengeful', 'Legendary Creature — Human', '{2}', '{1}: Elda deals 2 damage to target player and gains indestructible until end of turn.', '2/2')], []] });
    t.activate(0, 'Elda Vengeful', 0, aimAt([1]) as Chooser);
    expect([t.life(1), chars(t.sc.state, t.sc.lib, t.sc.id('Elda Vengeful')).keywords.includes('indestructible')]).toStrictEqual([38, true]);
  });
});
