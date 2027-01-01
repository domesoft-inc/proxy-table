// A target and what is attached to it, players who have to be a certain one, cards just drawn, how often an ability was used, and effects of a combat or a turn
// (CR 106.4, 115.1, 301.5, 303.4, 511.2, 602.2, 608.2b-d, 611.2, 614.1c, 701.3, 701.9).
import { describe, expect, it } from 'vitest';
import { aimAt, fight, playedWhole, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { charsOnBoard } from './rules.js';
import { explainAbility } from './text/explain.js';

const thing = (text: string, type = 'Creature', pt: string | undefined = type === 'Creature' ? '2/2' : undefined) => readCard('Test Word', type, '{0}', text, pt);
const spell = (text: string, name = 'Test Word', cost = '{0}') => readCard(name, 'Sorcery', cost, text);
const table = (mine: CardSpec[], theirs: CardSpec[] = [], hand: CardSpec[] = [], their: CardSpec[] = [], mineLibrary?: CardSpec[]): PlayTable =>
  playedWhole({ hands: [hand, their], battlefield: [mine, theirs], libraries: [0, 1].map((s) => (s === 0 && mineLibrary ? mineLibrary : Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1)))) });
const look = (t: PlayTable, n: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(n).id);
const aura = (name = 'Test Veil') => readCard(name, 'Enchantment \u{2014} Aura', '{0}', 'Enchant creature\nEnchanted creature gets +1/+1.');

describe('read', () => {
  it.each([
    ["Return target creature and all Auras attached to it to their owners' hands.", 'each Aura attached to'], ['Destroy target creature with flying and all Equipment attached to that creature.', 'each Equipment attached to'],
    ['Exile any number of target creatures and all Auras attached to them.', 'each Aura attached to'], ["Return all Auras attached to target permanent you own to their owners' hands.", 'each Aura attached to target permanent you own'],
    ['~ deals 4 damage to target player who attacked this turn and 4 damage to you.', 'who attacked this turn'], ['Target player who lost life this turn loses 1 life.', 'who lost life this turn'],
    ['Draw two cards, then shuffle a card from your hand into your library.', 'Shuffle'], ['Tap all lands target player controls and that player loses all unspent mana.', 'loses all unspent mana'],
    ['Prevent all combat damage that would be dealt this turn by blue creatures and black creatures.', 'blue or black'], ['Target nonattacking creature gets +1/+3 until end of turn. Untap it.', 'nonattacking'],
    ['Destroy target tapped or blocking creature.', 'tapped or blocking'], ["Destroy target black or red creature that's attacking or blocking.", 'attacking or blocking black or red'],
    ["Target creature that isn't attacking or blocking gets +0/+2 until end of turn.", 'nonblocking'], ['Destroy target Aura attached to a land.', 'attached to a land'],
    ['Attach target Aura attached to a creature to another creature.', 'another creature'], ['Draw three cards, then discard one of them.', 'Discard it'],
    ['Target blocking Wall you control gets +10/+0 until end of combat.', 'until end of combat'], ['Switch the power and toughness of each of up to two target creatures until end of turn.', 'Switch'],
  ])('a spell: %s', (text, said) => { expect(spell(text).extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([
    ['{R}: Choose target opponent who has more life than you do as you activate this ability. ~ deals 2 damage to that player.', 'more life than you'],
    ['{U}: Choose target opponent who has at least two more cards in hand than you do as you activate this ability. Draw a card.', 'two more cards'],
    ['{B}: Choose target opponent who has at least two fewer creature cards in their graveyard than you do as you activate this ability. Destroy target nonblack creature that player controls.', 'two fewer creature cards'],
    ['{G}: Choose target opponent who controls more creatures than you do as you activate this ability. Draw a card.', 'more creatures than you'],
    ['{B}: Target player dealt damage by ~ this turn loses 1 life.', 'dealt damage by ~ this turn'], ["Sacrifice ~: Until your next turn, target player who was dealt combat damage by ~ this turn can't cast noncreature spells.", 'until your next turn'],
    ['{2}{G}: Put this card from your graveyard into your library third from the top.', 'third from the top'], ['{2}{G}: Put this card from your graveyard on top of your library.', 'on top of'],
    ['{R}: Red creatures and white creatures you control gain first strike until end of turn.', 'red or white'], ['{1}: ~ becomes the creature type of your choice in addition to its other types until end of turn.', 'in addition to its other types'],
    ['{0}: Target permanent becomes blue in addition to its other colors until end of turn.', 'in addition to its other colors'], ['{1}: Counter target spell that targets ~.', 'that targets ~'], ['{1}: Counter target spell that targets only ~.', 'targets only ~'],
  ])('an ability: %s', (text, said) => { expect(thing(text).extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([
    ["Return target creature and all Auras attached to ~ to their owners' hands."], ['Target player who guessed wrong this turn loses 1 life.'], ['Draw three cards, then discard one of those opponents.'], ['Put this card from your graveyard into an opponent\'s library third from the top.'],
  ])('stays with the players: %s', (text) => { expect(() => spell(text)).toThrow('read as'); });
});

describe('play', () => {
  it('a creature and its Auras', () => {
    const t = table([creature('Ox', '{1}', 3, 3), creature('Cow', '{1}', 3, 3)], [], [aura(), aura('Test Shawl'), spell("Return target creature and all Auras attached to it to their owners' hands.")]);
    t.cast(0, 'Test Veil', aimAt(['Ox']));
    t.cast(0, 'Test Shawl', aimAt(['Cow']));
    t.cast(0, 'Test Word', aimAt(['Ox']));
    expect(t.names(t.hand(0)).sort()).toEqual(['Ox', 'Test Veil']);
  });
  it('only an opponent with more life, asked as it is activated', () => {
    const keeper = thing('{0}: Choose target opponent who has more life than you do as you activate this ability. ~ deals 2 damage to that player.');
    const t = table([keeper]);
    expect(() => t.activate(0, 'Test Word', 0)).toThrow();
    t.sc.state.players[0]!.life = 39;
    t.activate(0, 'Test Word', 0);
    expect(t.life(1)).toBe(38);
  });
  it('a player dealt damage by it this turn', () => {
    const t = table([thing('{0}: Target player dealt damage by ~ this turn loses 1 life.')]);
    expect(() => t.activate(0, 'Test Word', 0)).toThrow();
    fight(t, [['Test Word', 1]]);
    t.activate(0, 'Test Word', 0);
    expect(t.life(1)).toBe(37);
  });
  it('a card drawn and shown, kept when it is a land', () => {
    const seer = thing("{0}: Draw a card and reveal it. If it isn't a land card, discard it.");
    const land = readCard('Test Field', 'Land', '', '');
    const t = table([seer], [], [], [], [creature('Cow', '{1}', 1, 1), land]);
    t.activate(0, 'Test Word', 0);
    t.activate(0, 'Test Word', 0);
    expect([t.names(t.hand(0)), t.names(t.sc.state.zones.graveyard[0] ?? [])]).toEqual([['Test Field'], ['Cow']]);
  });
  it('one of the cards drawn, not of the rest of the hand', () => {
    const t = table([], [], [spell('Draw three cards, then discard one of them.'), creature('Ox', '{1}', 1, 1)]);
    t.cast(0, 'Test Word');
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(asked?.body.k === 'chooseObjects' ? asked.body.from.length : 0).toBe(3);
    expect([t.hand(0).length, t.names(t.hand(0)).includes('Ox')]).toEqual([3, true]);
  });
  it('the fourth activation costs it its life', () => {
    const whelp = thing('{0}: ~ gets +1/+0 until end of turn. If this ability has been activated four or more times this turn, sacrifice ~ at the beginning of the next end step.');
    const after = (n: number): number => {
      const t = table([whelp]);
      for (let i = 0; i < n; i++) t.activate(0, 'Test Word', 0);
      for (let i = 0; i < 200 && t.sc.state.turn.step !== 'cleanup' && t.sc.state.turn.active === 0; i++) { if (t.sc.state.pending) t.settle(); else t.d.pass(t.sc.state.turn.priority ?? 0); }
      return t.sc.all('Test Word').filter((o) => o.zone === 'battlefield').length;
    };
    expect([after(3), after(4)]).toEqual([1, 0]);
  });
  it('creatures that enter later this turn have one more counter', () => {
    const t = table([thing('{0}: This turn, each creature you control enters with an additional +1/+1 counter on it.')], [], [creature('Ox', '{0}', 1, 1)]);
    t.activate(0, 'Test Word', 0);
    t.cast(0, 'Ox');
    expect([look(t, 'Ox').power, look(t, 'Test Word').power]).toEqual([2, 2]);
  });
  it('an Aura moves to another creature, not to the one it is on', () => {
    const t = table([creature('Ox', '{1}', 3, 3), creature('Cow', '{1}', 3, 3)], [], [aura(), spell('Attach target Aura attached to a creature to another creature.')]);
    t.cast(0, 'Test Veil', aimAt(['Ox']));
    t.cast(0, 'Test Word', aimAt(['Test Veil']));
    expect([look(t, 'Ox').power, look(t, 'Cow').power]).toEqual([3, 4]);
  });
  it('a statue until the combat ends', () => {
    const t = table([thing('{0}: ~ becomes a 3/6 Golem artifact creature until end of combat. Activate only during combat.', 'Artifact')]);
    expect(() => t.activate(0, 'Test Word', 0)).toThrow();
    while (t.sc.state.turn.step !== 'beginCombat') t.d.pass(t.sc.state.turn.priority ?? 0);
    t.activate(0, 'Test Word', 0);
    expect(look(t, 'Test Word').types).toContain('creature');
    fight(t, []);
    expect(t.sc.state.turn.step).toBe('main2');
    expect(look(t, 'Test Word').types).not.toContain('creature');
  });
  it('mana that is lost', () => {
    const t = table([], [], [spell('Tap all lands target player controls and that player loses all unspent mana.')]);
    const before = t.sc.state.players[1]!.pool.length;
    const at: Chooser = aimAt([1]);
    t.cast(0, 'Test Word', at);
    expect([before > 0, t.sc.state.players[1]!.pool.length]).toEqual([true, 0]);
  });
  it('a card in the graveyard goes third from the top', () => {
    const t = table([], [], [thing('{0}: Put this card from your graveyard into your library third from the top.'), spell('Discard a card.', 'Test Loss')]);
    t.cast(0, 'Test Loss');
    t.activate(0, 'Test Word', 0);
    expect(t.names([...(t.sc.state.zones.library[0] ?? [])]).reverse().indexOf('Test Word')).toBe(2);
  });
  it('counters what aims at it alone', () => {
    const hit = readCard('Test Bolt', 'Instant', '{0}', 'Test Bolt deals 3 damage to target creature.');
    const u = table([thing('{0}: Counter target spell that targets only ~.'), creature('Ox', '{1}', 3, 3)], [], [hit]);
    u.put(0, 'Test Bolt', aimAt(['Test Word']));
    u.activate(0, 'Test Word', 0);
    expect(u.sc.find('Test Word').zone).toBe('battlefield');
    const v = table([thing('{0}: Counter target spell that targets only ~.'), creature('Ox', '{1}', 3, 3)], [], [hit]);
    v.put(0, 'Test Bolt', aimAt(['Ox']));
    expect(() => v.activate(0, 'Test Word', 0)).toThrow();
  });
});
