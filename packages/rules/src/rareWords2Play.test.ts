// More words one or two cards print: two targets of one controller, two groups at one moment, as many as were returned or discarded, cards shuffled away from a hand or a graveyard, an ability that works in exile
// (CR 109.4, 113.6m, 120.1, 601.2c, 608.2b-d, 614.1c, 700.5, 701.24).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { charsOnBoard } from './rules.js';
import { explainAbility } from './text/explain.js';

const thing = (text: string, type = 'Creature', pt: string | undefined = type === 'Creature' ? '2/2' : undefined) => readCard('Test Word', type, '{0}', text, pt);
const spell = (text: string, name = 'Test Word') => readCard(name, 'Sorcery', '{0}', text);
const table = (mine: CardSpec[], theirs: CardSpec[] = [], hand: CardSpec[] = [], their: CardSpec[] = []): PlayTable =>
  playedWhole({ hands: [hand, their], battlefield: [mine, theirs], libraries: [0, 1].map(() => Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1))) });
const all: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined);
const land = (name: string): CardSpec => readCard(name, 'Land', '', '');

describe('read', () => {
  it.each([
    ['Target creature an opponent controls deals damage equal to its power to another target creature that player controls.', 'with the same controller'], ['Move any number of +1/+1 counters from target creature onto another target creature with the same controller.', 'with the same controller'],
    ['Destroy all blocking creatures and all blocked creatures.', 'blocked creature'], ['Destroy all creatures and all permanents attached to creatures.', 'each permanent attached to a creature'],
    ['Create an 8/8 Beast creature token that\'s red, green, and white.', 'red, green, and white Beast'], ['~ deals 2 damage to each opponent. Those players each discard two cards at random.', 'at random'],
    ["~ deals 6 damage to target creature. When that creature dies this turn, exile its controller's graveyard.", "its controller's graveyard"], ["Choose target spell or permanent that's red or green. Its owner puts it on their choice of the top or bottom of their library.", 'top or bottom'],
    ['Target player mills four cards. You shuffle up to four cards from your graveyard into your library.', 'up to 4 cards in your graveyard'], ['Choose up to three target cards in graveyards. The owners of those cards shuffle them into their libraries. You gain 2 life.', 'up to three target cards'],
    ['Put X +1/+1 counters on each creature you control, where X is the number of creature cards in your graveyard.', 'for each creature'], ['Prevent the next 3 damage that would be dealt to any target this turn by a source of your choice. You gain 3 life.', 'a source of your choice'],
    ['Mill four cards, then return a creature card and a land card from your graveyard to your hand.', 'Choose a land'], ['Return a Goblin card from your graveyard to your hand, then do the same for Elf, Ogre, and Wall.', 'Choose a Wall'],
    ['Discard any number of cards. Search your library for up to that many basic land cards, reveal them, put them into your hand, then shuffle.', 'discarded this way'], ['Discard any number of cards, then investigate twice for each card discarded this way.', '2 Clue tokens for each card discarded'],
    ['Return up to three target creature cards of the creature type of your choice from your graveyard to your hand.', 'share a creature type'], 
    ['Target player reveals three cards from their hand. You choose two of them. That player discards those cards.', 'Choose 2 cards'], ['Draw cards equal to the number of cards target opponent discarded this turn.', 'that player discarded this turn'],
    ['Each player other than target player creates a 5/5 red Dragon creature token with flying.', 'other than that player'], ['~ deals damage equal to the number of creatures you control to each creature without flying and each player.', 'to each player'],
  ])('a spell: %s', (text, said) => { expect(spell(text).extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([
    ['{U}: ~ loses defender and gains "~ can\'t be blocked."', "can't be blocked"], ["{6}: ~'s owner shuffles him into their library and draws three cards.", 'draws three cards'], ['{3}{B}: Put this card from exile onto the battlefield tapped. Activate only as a sorcery.', 'battlefield tapped'],
    ['{B}: Destroy target creature this creature is blocking.', '~ is block'], ['{1}: Shuffle any number of cards from your hand into your library, then draw that many cards.', 'put into your library this way'], ['{1}: ~ deals damage equal to the number of time counters on it to each creature and each player.', 'to each player'],
    ['{1}: Choose a basic land type. Each land you control becomes that type until end of turn.', 'basic land type of your choice'], ['{T}: ~ deals 2 damage to any target and doesn\'t untap during your next untap step.', "doesn't untap"], ['Face-down creatures you control enter with a flying counter on them.', 'flying counter'],
    ['When ~ enters, create a 0/1 white Goat creature token for each white mana symbol in the mana costs of permanents you control.', 'devotion to white'],
  ])('an ability: %s', (text, said) => { expect(thing(text).extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([
    ['Return target creature to its owner\'s hand. Create that many Treasure tokens.'], ['Destroy all creatures and all opponents.'], ['Shuffle up to four cards from a graveyard into your library.'], ['Destroy target creature with the same controller.'],
  ])('stays with the players: %s', (text) => { expect(() => spell(text)).toThrow('read as'); });
});

describe('play', () => {
  it('two targets of one controller', () => {
    const mutiny = (): CardSpec => spell('Target creature an opponent controls deals damage equal to its power to another target creature that player controls.');
    const t = table([creature('Ox', '{1}', 3, 3)], [creature('Cow', '{1}', 3, 3), creature('Elk', '{1}', 3, 3)], [mutiny()]);
    expect(() => t.cast(0, 'Test Word', aimAt(['Cow'], ['Ox']))).toThrow('same controller');
    const u = table([creature('Ox', '{1}', 3, 3)], [creature('Cow', '{1}', 3, 3), creature('Elk', '{1}', 3, 3)], [mutiny()]);
    u.cast(0, 'Test Word', aimAt(['Cow'], ['Elk']));
    expect(u.names(u.sc.state.zones.graveyard[1] ?? [])).toEqual(['Elk']);
  });
  it('creatures and what is attached to them, at one moment', () => {
    const veil = readCard('Test Veil', 'Enchantment \u{2014} Aura', '{0}', 'Enchant creature\nEnchanted creature gets +1/+1.');
    const t = table([creature('Ox', '{1}', 3, 3), readCard('Test Lamp', 'Artifact', '{1}', '')], [], [veil, spell('Destroy all creatures and all permanents attached to creatures.')]);
    t.cast(0, 'Test Veil', aimAt(['Ox']));
    t.cast(0, 'Test Word');
    expect(t.names(t.sc.state.zones.graveyard[0] ?? []).sort()).toEqual(['Ox', 'Test Veil', 'Test Word']);
    expect(t.names(t.sc.state.zones.battlefield)).toEqual(['Test Lamp']);
  });
  it('a token for each land that came back', () => {
    const t = table([], [], [spell('Discard two cards.', 'Test Loss'), land('Test Field'), land('Test Hill'), spell('Return up to three target land cards from your graveyard to the battlefield tapped. Create that many 4/2 green Plant creature tokens with reach.')]);
    t.cast(0, 'Test Loss', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => /Field|Hill/.test(x.names([id])[0] ?? '')) } : undefined));
    t.cast(0, 'Test Word', aimAt(['Test Field', 'Test Hill']));
    expect(t.sc.all('Plant').length).toBe(2);
  });
  it('shuffles cards of the hand away and draws as many', () => {
    const t = table([thing('{0}: Shuffle any number of cards from your hand into your library, then draw that many cards.')], [], [creature('Ox', '{1}', 3, 3), creature('Cow', '{1}', 3, 3)]);
    t.activate(0, 'Test Word', 0, all);
    expect([t.hand(0).length, t.sc.state.zones.library[0]?.length]).toEqual([2, 8]);
  });
  it('comes back from exile', () => {
    const t = table([], [], [thing('{0}: Put this card from exile onto the battlefield tapped.'), spell('Discard a card.', 'Test Loss'), spell('Exile target card from a graveyard.', 'Test Void')]);
    t.cast(0, 'Test Loss', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'Test Word') } : undefined));
    t.cast(0, 'Test Void', aimAt(['Test Word']));
    t.activate(0, 'Test Word', 0);
    expect(t.sc.find('Test Word').zone).toBe('battlefield');
    expect(t.sc.find('Test Word').status.tapped).toBe(true);
  });
  it('an enemy dies, and only its controller\'s graveyard goes', () => {
    const t = table([], [creature('Ox', '{1}', 3, 3)], [spell('Discard a card.', 'Test Loss'), creature('Cow', '{1}', 3, 3), spell("~ deals 6 damage to target creature. When that creature dies this turn, exile its controller's graveyard.".replace('~', 'Test Word'))]);
    t.cast(0, 'Test Loss', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'Cow') } : undefined));
    t.cast(0, 'Test Word', aimAt(['Ox']));
    expect([t.sc.state.zones.graveyard[1]?.length, t.names(t.sc.state.zones.graveyard[0] ?? []).includes('Cow')]).toEqual([0, true]);
  });
  it('others enter with a flying counter', () => {
    const t = table([thing('Each other creature you control enters with a flying counter on it.')], [], [creature('Ox', '{0}', 1, 1)]);
    t.cast(0, 'Ox');
    expect(charsOnBoard(t.sc.state, t.sc.lib, t.sc.find('Ox').id).keywords).toContain('flying');
  });
});

describe('ends of a library and a graveyard, what regenerates itself, and other words (CR 401.1, 404.2, 701.19b)', () => {
  it.each([
    ['{2}: Put the top card of your graveyard on the bottom of your library.', 'the top card of your graveyard'], ["{T}: Exile the bottom card of target player's graveyard.", 'bottom card of that player\'s graveyard'], ["{3}: Exile all but the bottom card of each opponent's library.", 'For each opponent, exile the top'],
    ['{3}: Target player puts the bottom card of their library into their graveyard. If it\'s a creature card, you create a 2/2 black Zombie creature token.', 'the bottom card of that player\'s library'], ['If ~ would be destroyed, regenerate it.', 'regenerate it'],
    ['{T}: Target creature attacks target opponent this turn if able.', 'attacks that player this turn'], ['{T}: ~ deals 4 damage to target attacking, blocking, or tapped creature.', 'attacking, blocking, or tapped'], ['{T}: Target blocking or blocked creature you control gets +2/+2 until end of turn.', 'blocking or blocked'],
    ['{T}: ~ deals X damage to any target, where X is 2 plus the number of creatures and/or Spacecraft you control.', 'Spacecraft'], ['Ward\u2014Sacrifice a legendary artifact or legendary creature.', 'legendary'],
    // Who activates it and who draws may be two players (CR 602.2): its controller does both, whoever asked.
    ["{7}: ~'s controller sacrifices it and draws a card.", 'Its controller draws a card'],
  ])('%s', (text, said) => { expect(thing(text).extra.map((a) => explainAbility(a)).join(' ')).toContain(said); });
  it.each([['{1}: Put the top card of your library on the bottom of your library.'], ['{1}: Put all but the bottom card of your library into your graveyard.'], ['If another creature would be destroyed, regenerate it.']])('stays with the players: %s', (text) => { expect(() => thing(text)).toThrow('read as'); });
  it('the last card into the graveyard is the top one', () => {
    const t = table([thing('{0}: Put the top card of your graveyard on the bottom of your library.')], [], [spell('You gain 1 life.', 'Test First'), spell('You gain 1 life.', 'Test Last')]);
    t.cast(0, 'Test First'); t.cast(0, 'Test Last'); t.activate(0, 'Test Word', 0);
    expect([t.names(t.sc.state.zones.graveyard[0] ?? []), t.names(t.sc.state.zones.library[0]?.slice(0, 1) ?? [])]).toEqual([['Test First'], ['Test Last']]);
  });
  it('all but one card of a library', () => {
    const t = table([thing("{0}: Exile all but the bottom card of target player's library.")]);
    const bottom = t.sc.state.zones.library[1]?.[0];
    t.activate(0, 'Test Word', 0, aimAt([1]));
    expect(t.sc.state.zones.library.map((l) => l.length)).toEqual([8, 1]);
    expect(t.sc.state.zones.library[1]).toEqual([bottom]);
  });
  it('regenerates itself each time, unless it can\'t be regenerated this turn or the spell says so', () => {
    const t = table([thing("If ~ would be destroyed, regenerate it.\n{0}: ~ can't be regenerated this turn. Only your opponents may activate this ability.")], [], ['Test One', 'Test Two', 'Test Three'].map((n) => spell('Destroy target creature.', n)));
    t.cast(0, 'Test One', aimAt(['Test Word'])); t.cast(0, 'Test Two', aimAt(['Test Word']));
    expect([t.sc.find('Test Word').zone, t.sc.find('Test Word').status.tapped]).toEqual(['battlefield', true]);
    const u = table([thing('If ~ would be destroyed, regenerate it.')], [], [spell("Destroy target creature. It can't be regenerated.", 'Test One')]);
    u.cast(0, 'Test One', aimAt(['Test Word']));
    expect(u.names(u.sc.state.zones.graveyard[0] ?? []).sort()).toEqual(['Test One', 'Test Word']);
    t.sc.find('Test Word').regeneration = { turn: t.sc.state.turn.number, n: 0, cant: true };
    t.cast(0, 'Test Three', aimAt(['Test Word']));
    expect(t.names(t.sc.state.zones.graveyard[0] ?? [])).toContain('Test Word');
  });
  it('damage is regenerated too', () => {
    const t = table([thing('If ~ would be destroyed, regenerate it.')], [], [spell('Test One deals 5 damage to target creature.', 'Test One')]);
    t.cast(0, 'Test One', aimAt(['Test Word']));
    expect([t.sc.find('Test Word').zone, t.sc.find('Test Word').damage]).toEqual(['battlefield', 0]);
  });
});

describe('a cost of X to attack or block this turn (CR 107.3a, 509.1d, 611.2c)', () => {
  it('reads', () => {
    for (const w of ['block', 'attack']) expect(thing(`{X}: This turn, creatures can't ${w} unless their controller pays {X} for each ${w}ing creature they control.`).extra.map((a) => explainAbility(a)).join(' ')).toContain("can't " + w);
    expect(() => thing("Whenever ~ attacks, creatures can't block this turn unless their controller pays {X} for each of those creatures.")).toThrow('read as');
  });
  it('is the X paid, also for a creature that comes later', () => {
    const t = table([land('Plains'), land('Plains'), land('Plains'), thing("{X}: This turn, creatures can't block unless their controller pays {X} for each blocking creature they control.")], [creature('Cow', '{1}', 3, 3)], []);
    t.activate(0, 'Test Word', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    const rules = t.sc.state.combatRules ?? [];
    expect(rules.map((r) => [r.rule.k, 'cost' in r.rule ? r.rule.cost.mana : null, r.objs.length, r.match !== undefined])).toEqual([['blockCost', [{ kind: 'generic', n: 2 }], 0, true]]);
  });
});
