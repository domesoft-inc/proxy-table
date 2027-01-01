// "You may play lands and cast spells from among cards ..." as a static ability: those a permanent exiled,
// whoever owns them (CR 607.2a, 601.2a, 305.1), those with a kind of counter on them, and those put into your
// graveyard this turn in some way (CR 404.1); for nothing, for life, or with mana of any color (CR 118.9, 609.4b).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { compileText } from './text/compile.js';
import { advance, mainOf } from './testing/advance.js';
import { pick, playedWhole, readCard, readings } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const relic = (text: string, name = 'Test Relic') => readCard(name, 'Artifact', '{1}', text);
const rock = readCard('Test Rock', 'Artifact', '{0}', '');
const red = readCard('Test Imp', 'Creature — Imp', '{R}', '', '1/1');
const elf = readCard('Test Elf', 'Creature — Elf', '{0}', '', '1/1');
const field = readCard('Test Field', 'Land', '', '{T}: Add {C}.');
const TOP = '{0}: Exile the top card of each player\'s library.\n';
/** The names of what the seat may cast or play from outside its hand now. */
const offered = (t: PlayTable, seat = 0): string[] => [...new Set(playableActions(t.sc.state, t.sc.lib, seat).flatMap((h) => (h.action.t !== 'activate' && h.obj && t.sc.state.objects[h.obj]?.zone !== 'hand' && t.sc.state.objects[h.obj]?.zone !== 'battlefield' ? t.names([h.obj]) : [])))].sort();

it('reads whole or not at all', () => {
  const exiles = 'When ~ enters, exile target card from a graveyard.\n';
  for (const [text, whole] of [
    [exiles + 'During your turn, if an opponent lost life this turn, you may play lands and cast spells from among cards exiled with ~.', true],
    ['You may play lands and cast noncreature spells from among cards you exiled that have fetch counters on them, and you may spend mana as though it were mana of any color to cast those spells.', true],
    ['Once during each of your turns, you may cast a spell from among cards in your graveyard that were milled this turn.', true],
    ['Once during each of your turns, you may cast a spell from among cards in your graveyard that were turned over this turn.', false],
    [exiles + 'You may cast spells from among cards an opponent owns exiled with ~.', false],
    ['You may play lands and cast spells from among cards exiled with ~.', false],
    [exiles + 'You may play lands and cast spells from among cards exiled with ~. If you cast a spell this way, that creature enters with a finality counter on it.', false],
  ] as const) expect(compileText(text).every((a) => a.conf === 'understood'), text).toBe(whole);
});

describe('play', () => {
  const table = (text: string, libs: NonNullable<Parameters<typeof playedWhole>[0]>['libraries'], more: Partial<Parameters<typeof playedWhole>[0]> = {}): PlayTable => {
    expect(readings(relic(text)).every((r) => r === 'understood'), text).toBe(true);
    return playedWhole({ players: 2, hands: [[], []], battlefield: [[relic(text)], []], libraries: libs, ...more });
  };
  it("cards exiled with it, whoever owns them, lands too; nobody else may, nor may you those another thing exiled", () => {
    const t = table(TOP + 'You may play lands and cast spells from among cards exiled with ~.', [[rock], [field]]);
    expect(offered(t)).toEqual([]);
    t.activate(0, 'Test Relic', 0);
    expect(offered(t)).toEqual(['Test Field', 'Test Rock']);
    // In their own main phase, where they may cast what is in their hand.
    const turned = table(TOP + 'You may play lands and cast spells from among cards exiled with ~.', [[rock, elf], [field, elf]]);
    turned.activate(0, 'Test Relic', 0);
    advance(turned, mainOf(1, turned.sc.state.turn.number));
    expect(turned.names(turned.sc.state.zones.exile).sort()).toEqual(['Test Field', 'Test Rock']);
    expect(playableActions(turned.sc.state, turned.sc.lib, 1).flatMap((h) => (h.action.t === 'cast' && h.obj ? turned.names([h.obj]) : []))).toEqual(['Test Elf']);
    expect(offered(turned, 1)).toEqual([]);
    t.cast(0, 'Test Rock');
    expect([t.sc.find('Test Rock').zone, t.sc.find('Test Rock').controller]).toEqual(['battlefield', 0]);
    const own = table(TOP + 'You may play lands and cast spells from among cards you own exiled with ~.', [[rock], [field]]);
    own.activate(0, 'Test Relic', 0);
    expect(offered(own)).toEqual(['Test Rock']);
    const other = playedWhole({ players: 2, hands: [[], []], battlefield: [[relic(TOP.trim()), relic('{5}: Exile target card from a graveyard.\nYou may play lands and cast spells from among cards exiled with ~.', 'Test Chest')], []], libraries: [[rock], [field]] });
    other.activate(0, 'Test Relic', 0);
    expect(offered(other)).toEqual([]);
  });
  it('an opponent’s spell cast this way is yours, its card goes to its owner', () => {
    const jolt = readCard('Test Jolt', 'Instant', '{0}', 'You gain 3 life.');
    const t = table(TOP + 'You may cast spells from among cards exiled with ~.', [[field], [jolt]]);
    t.activate(0, 'Test Relic', 0);
    expect(offered(t)).toEqual(['Test Jolt']);
    t.cast(0, 'Test Jolt');
    expect([t.life(0), t.names(t.sc.state.zones.graveyard[1]!)]).toEqual([43, ['Test Jolt']]);
  });
  it('only while its condition holds', () => {
    const bolt = readCard('Test Bolt', 'Instant', '{0}', 'Test Bolt deals 2 damage to any target.');
    const t = table(TOP + 'During your turn, if an opponent lost life this turn, you may play lands and cast spells from among cards exiled with ~.', [[rock], [field]], { hands: [[bolt], []] });
    t.activate(0, 'Test Relic', 0);
    expect(offered(t)).toEqual([]);
    t.cast(0, 'Test Bolt', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect(offered(t)).toEqual(['Test Field', 'Test Rock']);
  });
  it('one spell a turn, for nothing, of those exiled this turn and no dearer than the Elves you control', () => {
    const t = table(TOP + 'Once each turn, you may cast a spell with mana value less than or equal to the number of Elves and Faeries you control from among cards exiled with ~ this turn without paying its mana cost.', [[rock, red, red], [red, red]], { battlefield: [[relic(TOP + 'Once each turn, you may cast a spell with mana value less than or equal to the number of Elves and Faeries you control from among cards exiled with ~ this turn without paying its mana cost.')], []] });
    t.activate(0, 'Test Relic', 0);
    expect(offered(t)).toEqual(['Test Rock']);
    t.cast(0, 'Test Rock');
    t.activate(0, 'Test Relic', 0);
    expect(offered(t)).toEqual([]);
    const two = playedWhole({ players: 2, hands: [[], []], battlefield: [[relic(TOP + 'Once each turn, you may cast a spell with mana value less than or equal to the number of Elves and Faeries you control from among cards exiled with ~ this turn without paying its mana cost.'), elf], []], libraries: [[rock], [red]] });
    two.activate(0, 'Test Relic', 0);
    expect(offered(two)).toEqual(['Test Imp', 'Test Rock']);
    two.cast(0, 'Test Imp');
    expect([two.sc.find('Test Imp').zone, offered(two)]).toEqual(['battlefield', []]);
  });
  it('mana of any color; lands and noncreature spells of those you exiled with that counter', () => {
    const dog = relic("{0}: Exile the top card of each player's library and put a fetch counter on each of them.", 'Test Dog');
    const text = 'You may play lands and cast noncreature spells from among cards you exiled that have fetch counters on them, and you may spend mana as though it were mana of any color to cast those spells.';
    const wisp = readCard('Test Wisp', 'Enchantment', '{R}', '');
    // No red mana: what pays for the red card is colorless.
    const t = playedWhole({ players: 3, pools: ['C', '', ''], hands: [[], [], []], battlefield: [[relic(text), dog, field], [], []], libraries: [[elf], [wisp], [field]] });
    t.activate(0, 'Test Dog', 0);
    expect(offered(t)).toEqual(['Test Field', 'Test Wisp']);
    t.cast(0, 'Test Wisp');
    expect([t.sc.find('Test Wisp').zone, t.sc.find('Test Wisp').controller]).toEqual(['battlefield', 0]);
  });
  it('cards milled this turn, one spell a turn; not one put there otherwise', () => {
    const text = '{0}: Mill a card.\nOnce during each of your turns, you may cast a spell from among cards in your graveyard that were milled this turn.';
    const t = table(text, [[rock, readCard('Test Stone', 'Artifact', '{0}', ''), elf], []], { graveyards: [[readCard('Test Ape', 'Creature — Ape', '{0}', '', '2/2')], []] });
    expect(offered(t)).toEqual([]);
    t.activate(0, 'Test Relic', 0);
    t.activate(0, 'Test Relic', 0);
    expect(offered(t)).toEqual(['Test Rock', 'Test Stone']);
    t.cast(0, 'Test Rock');
    expect(offered(t)).toEqual([]);
  });
  it('cards surveilled this turn, for life equal to their mana value', () => {
    const text = '{0}: Surveil 1.\n{0}: Mill a card.\nYou may play lands and cast spells from among cards in your graveyard you\'ve surveilled this turn. If you cast a spell this way, you pay life equal to its mana value rather than paying its mana cost.';
    const giant = readCard('Test Giant', 'Creature — Giant', '{4}{R}', '', '5/5');
    const t = table(text, [[giant, rock], []]);
    t.activate(0, 'Test Relic', 0, pick('Test Giant'));
    t.activate(0, 'Test Relic', 1);
    expect(offered(t)).toEqual(['Test Giant']);
    t.cast(0, 'Test Giant');
    expect([t.sc.find('Test Giant').zone, t.life(0)]).toEqual(['battlefield', 35]);
  });
  it('put there from the library however, or from anywhere but the battlefield', () => {
    const lib = table('{0}: Mill a card.\n{0}, Discard a card: You gain 1 life.\n{0}, Sacrifice a creature: You gain 1 life.\nOnce during each of your turns, you may play a land or cast a permanent spell from among cards in your graveyard that were put there from your library this turn.', [[field], []], { hands: [[rock], []], battlefield: [[relic('{0}: Mill a card.\n{0}, Discard a card: You gain 1 life.\n{0}, Sacrifice a creature: You gain 1 life.\nOnce during each of your turns, you may play a land or cast a permanent spell from among cards in your graveyard that were put there from your library this turn.'), elf], []] });
    lib.activate(0, 'Test Relic', 0);
    lib.activate(0, 'Test Relic', 1);
    lib.activate(0, 'Test Relic', 2);
    expect(offered(lib)).toEqual(['Test Field']);
    const any = table('{0}, Discard a card: You gain 1 life.\n{0}, Sacrifice a creature: You gain 1 life.\nOnce during each of your turns, you may cast a creature spell from among cards in your graveyard that were put there from anywhere other than the battlefield this turn.', [[], []], { hands: [[readCard('Test Ape', 'Creature — Ape', '{0}', '', '2/2')], []], battlefield: [[relic('{0}, Discard a card: You gain 1 life.\n{0}, Sacrifice a creature: You gain 1 life.\nOnce during each of your turns, you may cast a creature spell from among cards in your graveyard that were put there from anywhere other than the battlefield this turn.'), elf], []] });
    any.activate(0, 'Test Relic', 0);
    any.activate(0, 'Test Relic', 1);
    expect(offered(any)).toEqual(['Test Ape']);
  });
});
