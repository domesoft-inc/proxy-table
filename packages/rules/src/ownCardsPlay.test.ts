// What one player does with cards or permanents of their own (CR 608.2d): a hand put away for as many
// cards (CR 401.4, 701.24), a permanent untapped or exiled, a card back from the graveyard; damage unless its
// target gives something up (CR 118.12); and the amounts and conditions that come with them.
import { describe, expect, it } from 'vitest';
import { both, countNamed, countersOf, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import type { Chooser } from './testing/play.js';

const bear = (name: string, text = '', pt = '2/2'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, pt);
const witness = (text: string, name = 'Test Witness'): ReturnType<typeof readCard> => readCard(name, 'Enchantment', '{1}', text);
const spell = (text: string, name = 'Test Spell'): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{R}', text);
const at = (seat: number): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: seat }]] } : undefined);
const named = (t: ReturnType<typeof playTable>, zone: 'library' | 'graveyard', seat: number): string[] => t.names([...(t.sc.state.zones[zone][seat] ?? [])].reverse());
const upkeep = (t: ReturnType<typeof playTable>, seat: number): void => { t.d.run((s) => s.turn.active === seat && s.turn.step === 'draw'); };

describe('a hand put away for as many cards', () => {
  const lib = [bear('Test A'), bear('Test B'), bear('Test C')];
  it('shuffled into the library', () => {
    const t = playTable({ hands: [[spell('Shuffle the cards from your hand into your library, then draw that many cards.'), bear('Test X'), bear('Test Y')], []], libraries: [lib, []] });
    t.cast(0, 'Test Spell');
    expect([t.hand(0).length, named(t, 'library', 0).length, named(t, 'graveyard', 0)]).toStrictEqual([2, 3, ['Test Spell']]);
  });
  it('under the library, in the order its owner chooses', () => {
    const t = playTable({ hands: [[spell('Put the cards in your hand on the bottom of your library in any order, then draw that many cards.'), bear('Test X'), bear('Test Y')], []], libraries: [lib, []] });
    const seen: (boolean | undefined)[] = [];
    t.cast(0, 'Test Spell', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      seen.push(p.private);
      const of = p.body.from;
      return { k: 'chooseObjects', objs: ['Test Y', 'Test X'].map((n) => of.find((id) => t.names([id])[0] === n) as string) };
    });
    expect([named(t, 'library', 0).slice(-2), t.hand(0).length, seen]).toStrictEqual([['Test Y', 'Test X'], 2, [true]]);
  });
  it('an empty hand draws nothing; each player their own number', () => {
    const t = playTable({ hands: [[spell('Each player shuffles their hand into their library, then draws that many cards.')], [bear('Test X'), bear('Test Y')]], libraries: [lib, lib] });
    t.cast(0, 'Test Spell');
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 2]);
  });
  it('discarded by the player who was dealt damage', () => {
    const t = playTable({ hands: [[bear('Test K')], [bear('Test X'), bear('Test Y')]], battlefield: [[bear('Test Imp', 'Whenever Test Imp deals combat damage to a player, that player discards all the cards in their hand, then draws that many cards.')], []], libraries: [[], lib] });
    fight(t, [['Test Imp', 1]]);
    expect([t.hand(0).length, t.hand(1).length, named(t, 'graveyard', 1).sort()]).toStrictEqual([1, 2, ['Test X', 'Test Y']]);
  });
});

describe('with what is theirs', () => {
  it('the defending player exiles two of their own', () => {
    const t = playTable({ battlefield: [[bear('Test Eater', 'Whenever Test Eater attacks, defending player exiles two permanents they control.')], [bear('Test X'), bear('Test Y'), basic('Forest')]] });
    const asked: number[] = [];
    fight(t, [['Test Eater', 1]], [], (p) => { if (p.body.k !== 'chooseObjects') return undefined; asked.push(p.seat); return { k: 'chooseObjects', objs: p.body.from.slice(0, 2) }; });
    expect([asked, t.sc.state.zones.battlefield.length, countNamed(t, 'Test Eater')]).toStrictEqual([[1], 2, 1]);
  });
  it('a target player puts a card from their hand on top; each returns a creature card', () => {
    const t = playTable({ hands: [[spell('Target opponent puts a card from their hand on top of their library.'), spell('Each player returns a creature card from their graveyard to their hand.', 'Test Rise')], [bear('Test X')]], libraries: [[], [bear('Test A')]], graveyards: [[bear('Test Old')], [basic('Forest'), bear('Test Dead')]] });
    t.cast(0, 'Test Spell', both(at(1), pick()));
    expect(named(t, 'library', 1)).toStrictEqual(['Test X', 'Test A']);
    t.cast(0, 'Test Rise', pick());
    expect([t.names(t.hand(0)), t.names(t.hand(1)), named(t, 'graveyard', 1)]).toStrictEqual([['Test Old'], ['Test Dead'], ['Forest']]);
  });
  it.each([[1, 1], [0, 0]])('a target opponent may put a land onto the battlefield, under their own control: %i', (n, there) => {
    const t = playTable({ hands: [[spell('Target opponent may put a land card from their hand onto the battlefield.')], [basic('Forest'), bear('Test X')]] });
    t.cast(0, 'Test Spell', both(at(1), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, n) } : undefined)));
    expect([countNamed(t, 'Forest'), t.hand(1).length, ...(there ? [t.sc.find('Forest').controller] : [])]).toStrictEqual([there, 2 - there, ...(there ? [1] : [])]);
  });
});

describe('damage unless its target gives something up (CR 118.12)', () => {
  const text = 'Test Spell deals 5 damage to target opponent unless that player sacrifices a creature of their choice.';
  it.each([[true, 40, 0], [false, 35, 1]])('sacrificed: %s', (yes, life, left) => {
    const t = playTable({ players: 3, hands: [[spell(text)], [], []], battlefield: [[], [], [bear('Test X')]] });
    t.cast(0, 'Test Spell', both(at(2), say(yes), pick()));
    expect([t.life(1), t.life(2), countNamed(t, 'Test X')]).toStrictEqual([40, life, left]);
  });
});

describe('amounts and conditions', () => {
  it('the life you gained, of the event', () => {
    const t = playTable({ hands: [[spell('You gain 3 life.')], []], battlefield: [[bear('Test Cat', 'Whenever you gain life, put X +1/+1 counters on Test Cat, where X is the amount of life you gained.')], []] });
    t.cast(0, 'Test Spell');
    expect(countersOf(t, 'Test Cat')).toBe(3);
  });
  it('spells that player has cast', () => {
    const t = playTable({ hands: [[spell('You gain 10 life.'), bear('Test X')], []], battlefield: [[], [witness("Whenever a player casts a spell, they lose 1 life for each spell they've cast this turn."), witness("Whenever a player casts a spell, Test Other deals damage to that player equal to the number of noncreature spells they've cast this turn.", 'Test Other')]] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test X');
    // 1 + 1 for the first, 2 + 1 for the second.
    expect([t.life(0), t.life(1)]).toStrictEqual([45, 40]);
  });
  it("cards fewer than three in that player's hand, never less than nothing", () => {
    expect(readings(written('Test Rack', 'Artifact', '{1}', "At the beginning of each player's upkeep, that player loses 1 life for each card fewer than three in their hand."))).toStrictEqual(['understood']);
    for (const [hand, life] of [[1, 38], [5, 40]] as const) {
      const t = playTable({ hands: [[], Array.from({ length: hand }, (_, k) => bear('Test ' + k))], libraries: [[], [bear('Test A')]], battlefield: [[witness("At the beginning of each player's upkeep, that player loses 1 life for each card fewer than three in their hand.")], []] });
      upkeep(t, 1);
      expect(t.life(1)).toBe(life);
    }
  });
  it("any target that isn't a Dragon: players, and what any target may be", () => {
    const dragon = readCard('Test Drake', 'Creature — Dragon', '{R}', '', '4/4');
    const t = playTable({ hands: [[spell("Test Spell deals 2 damage to any target that isn't a Dragon.")], []], battlefield: [[basic('Forest'), bear('Test X')], [dragon]] });
    let legal: string[] = [];
    t.cast(0, 'Test Spell', (p) => {
      if (p.body.k !== 'targets') return undefined;
      legal = (p.body.legal[0] ?? []).map((x) => ('player' in x ? 'player' : t.names([x.obj])[0] as string));
      return { k: 'targets', chosen: [[{ player: 1 }]] };
    });
    expect([legal.sort(), t.life(1)]).toStrictEqual([['Test X', 'player', 'player'], 38]);
  });
  it('a full party, a Food sacrificed, a card exiled, a face-down creature: each asked at your end step', () => {
    const conds = 'you have a full party|you sacrificed a Food this turn|one or more cards were put into exile this turn|an opponent is the monarch|a face-down creature entered the battlefield under your control this turn'.split('|');
    const life = (cond: string, extra: Partial<Parameters<typeof playTable>[0]>, cast = false): number => {
      const t = playTable({ hands: [cast ? [spell(String((extra as { say?: string }).say))] : [], []], ...extra, battlefield: [[witness('At the beginning of your end step, if ' + cond + ', you gain 5 life.'), ...(extra?.battlefield?.[0] ?? [])], []] });
      if (cast) t.cast(0, 'Test Spell', pick());
      t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1);
      return t.life(0);
    };
    const party = ['Cleric', 'Rogue', 'Warrior', 'Wizard'].map((s) => readCard('Test ' + s, 'Creature — ' + s, '{1}', '', '1/1'));
    expect([life(conds[0] as string, { battlefield: [party, []] }), life(conds[0] as string, { battlefield: [party.slice(1), []] })]).toStrictEqual([45, 40]);
    const with_ = (say: string): object => ({ say, battlefield: [[], []] });
    expect([life(conds[1] as string, with_('Create a Food token. Then sacrifice an artifact.'), true), life(conds[1] as string, with_('Create a Treasure token. Then sacrifice an artifact.'), true)]).toStrictEqual([45, 40]);
    expect([life(conds[2] as string, { ...with_('Exile the top card of your library.'), libraries: [[bear('Test A')], []] }, true), life(conds[2] as string, with_('You gain 0 life.'), true)]).toStrictEqual([45, 40]);
    expect([life(conds[3] as string, with_('Target opponent becomes the monarch.'), true), life(conds[3] as string, with_('You become the monarch.'), true)]).toStrictEqual([45, 40]);
    expect([life(conds[4] as string, { ...with_('Manifest the top card of your library.'), libraries: [[bear('Test A')], []] }, true), life(conds[4] as string, with_('Create a 1/1 white Cat creature token.'), true)]).toStrictEqual([45, 40]);
  });
  it('near misses stay by hand', () => {
    for (const text of [
      'When Test Card enters, put X +1/+1 counters on Test Card, where X is the amount of life you gained.',
      'When Test Card enters, that player reveals a card at random from their hand.',
      'At the beginning of your end step, if you sacrificed a legendary Food this turn, draw a card.',
    ]) expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' }))).not.toContain('understood');
  });
});
