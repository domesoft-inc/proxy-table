// What a permanent exiled, spoken of by its other abilities (CR 607.2a): counted, paid with, targeted,
// returned, cast; cards exiled from every graveyard at once; and a card that never reaches a graveyard
// (CR 614.1a, 614.6). Read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { candidatesFor } from './costs.js';
import { aimAt, both, pick, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const read = (text: string, type = 'Artifact'): string[] => readings(written('Test Words', type, '{1}', text));
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const spell = (name: string, text = 'You gain 1 life.', cost = '{1}'): CardSpec => readCard(name, 'Instant', cost, text);

describe('cards exiled with it, counted', () => {
  const urn = readCard('Test Urn', 'Artifact', '{1}', "{0}: Exile target card from a graveyard.\nAt the beginning of the end step, if two or more cards have been exiled with ~, sacrifice it. If you do, return those cards to the battlefield under their owner's control.");
  it('gives them back when there are enough, and nothing before', () => {
    const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[urn], []], graveyards: [[creature('Test Elf', '{1}', 1, 1)], [creature('Test Orc', '{1}', 2, 2)]] });
    t.activate(0, 'Test Urn', 0, aimAt(['Test Elf']));
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect([zoneOf(t, 'Test Urn'), zoneOf(t, 'Test Elf')]).toStrictEqual(['battlefield', 'exile']);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    t.activate(0, 'Test Urn', 0, aimAt(['Test Orc']));
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect([zoneOf(t, 'Test Urn'), zoneOf(t, 'Test Elf'), zoneOf(t, 'Test Orc')]).toStrictEqual(['graveyard', 'battlefield', 'battlefield']);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Orc')).controller).toBe(1);
  });
  it('returns one at random to its owner', () => {
    const portal = readCard('Test Portal', 'Artifact', '{1}', "{0}: Exile target card from a graveyard.\n{0}: Return a card exiled with ~ at random to its owner's hand.");
    const t = playTable({ battlefield: [[portal], []], graveyards: [[], [creature('Test Elf', '{1}', 1, 1), creature('Test Orc', '{1}', 2, 2)]] });
    t.activate(0, 'Test Portal', 0, aimAt(['Test Elf']));
    t.activate(0, 'Test Portal', 0, aimAt(['Test Orc']));
    t.activate(0, 'Test Portal', 1);
    expect([zoneOf(t, 'Test Elf'), zoneOf(t, 'Test Orc')].sort()).toStrictEqual(['exile', 'hand']);
  });
  it('reads no condition that says something else', () => {
    expect(read('Exile target card from a graveyard.\nAt the beginning of the end step, if two or more cards were exiled face up with ~, sacrifice it.').join(' ')).toContain('none');
  });
});

describe('cards exiled with it, used', () => {
  const weaver = readCard('Test Weaver', 'Creature — Spider', '{1}', "{0}: Exile target card from a graveyard.\n{0}, Put a creature card exiled with ~ into its owner's graveyard: Put two +1/+1 counters on ~.\n{X}: Put target creature card with mana value X exiled with ~ onto the battlefield tapped under your control.", '1/1');
  const table = (): PlayTable => {
    const t = playTable({ battlefield: [[weaver, ...lands(3)], []], graveyards: [[], [creature('Test Elf', '{1}', 1, 1), creature('Test Orc', '{1}{R}', 2, 2), spell('Test Hymn')]] });
    t.activate(0, 'Test Weaver', 0, aimAt(['Test Orc']));
    t.activate(0, 'Test Weaver', 0, aimAt(['Test Hymn']));
    return t;
  };
  it("pays with another player's card, and never with a card it did not exile", () => {
    const t = table();
    t.activate(0, 'Test Weaver', 1);
    expect([zoneOf(t, 'Test Orc'), zoneOf(t, 'Test Hymn'), t.sc.find('Test Weaver').counters['+1/+1']]).toStrictEqual(['graveyard', 'exile', 2]);
    expect(t.sc.find('Test Orc').owner).toBe(1);
    // Only the instant is left there: nothing to pay with.
    const part = { k: 'toGraveyard' as const, what: { t: 'choose' as const, filter: { types: ['creature' as const], zone: 'exile' as const, linkedTo: 'exiled' as const } }, n: 1 };
    expect(candidatesFor(t.sc.state, t.sc.lib, 0, part, t.sc.id('Test Weaver'))).toStrictEqual([]);
  });
  it('puts one of mana value X onto the battlefield under your control', () => {
    const t = table();
    const orc = t.sc.id('Test Orc');
    t.activate(0, 'Test Weaver', 2, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : aimAt(['Test Orc'])(p, t)));
    expect(t.sc.state.objects[orc]).toBeUndefined();
    const there = chars(t.sc.state, t.sc.lib, t.sc.id('Test Orc'));
    expect([zoneOf(t, 'Test Orc'), there.controller, t.sc.find('Test Orc').status.tapped]).toStrictEqual(['battlefield', 0, true]);
  });
});

describe('cards of every graveyard', () => {
  const saga = readCard('Test Saga', 'Artifact', '{1}', '{0}: Exile an instant or sorcery card from each graveyard.\n{0}: You may cast an instant or sorcery card exiled with ~, and mana of any type can be spent to cast that spell.');
  it('exiles one of each, which its controller chooses, and casts one for any mana', () => {
    const t = playTable({ battlefield: [[saga, basic('Plains')], []], graveyards: [[spell('Test Hymn'), creature('Test Elf', '{1}', 1, 1)], [spell('Test Bolt', 'You gain 3 life.', '{R}'), spell('Test Shout')]] });
    const asked: number[] = [];
    t.activate(0, 'Test Saga', 0, (p, tt) => { asked.push(p.seat); return pick('Test Bolt')(p, tt); });
    expect([zoneOf(t, 'Test Hymn'), zoneOf(t, 'Test Bolt'), zoneOf(t, 'Test Shout'), zoneOf(t, 'Test Elf')]).toStrictEqual(['exile', 'exile', 'graveyard', 'graveyard']);
    expect(asked.every((s) => s === 0)).toBe(true);
    const life = t.sc.state.players[0]!.life;
    t.activate(0, 'Test Saga', 1, pick('Test Bolt'));
    expect([t.sc.state.players[0]!.life - life, zoneOf(t, 'Test Bolt'), t.sc.find('Test Bolt').owner]).toStrictEqual([3, 'graveyard', 1]);
  });
  it('takes one at random from each opponent, casts it free, and its owner loses life', () => {
    const jester = readCard('Test Jester', 'Artifact', '{1}', "{0}: Exile a card at random from each opponent's graveyard. You may cast any number of spells from among cards exiled this way without paying their mana costs. Then each player who owns a spell you cast this way loses life equal to its mana value.");
    const table = (): PlayTable => playTable({ battlefield: [[jester], []], graveyards: [[spell('Test Hymn')], [spell('Test Bolt', 'You gain 3 life.', '{3}{R}')]] });
    const t = table();
    const [a, b] = t.sc.state.players.map((p) => p.life) as [number, number];
    t.activate(0, 'Test Jester', 0, both(pick('Test Bolt'), say(true)));
    expect([zoneOf(t, 'Test Hymn'), t.sc.state.players[0]!.life - a, t.sc.state.players[1]!.life - b]).toStrictEqual(['graveyard', 3, -4]);
    const no = table();
    no.activate(0, 'Test Jester', 0, both(pick(), say(false)));
    expect([zoneOf(no, 'Test Bolt'), no.sc.state.players[1]!.life]).toStrictEqual(['exile', b]);
  });
});

describe('leave to play that ends', () => {
  it('lasts until the same permanent exiles another card', () => {
    const rise = readCard('Test Rise', 'Enchantment', '{1}', 'At the beginning of your upkeep, exile the top card of your library. You may play that card until you exile another card with ~.');
    const t = playTable({ libraries: [[spell('Test One', 'You gain 1 life.', '{0}'), spell('Test Two', 'You gain 1 life.', '{0}'), spell('Test Three', 'You gain 1 life.', '{0}'), spell('Test Four', 'You gain 1 life.', '{0}'), spell('Test Five', 'You gain 1 life.', '{0}')], lands(5)], battlefield: [[rise], []], turn: { active: 1 } });
    const exiled = (): string[] => t.sc.state.zones.exile.map((id) => chars(t.sc.state, t.sc.lib, id).name);
    const mayPlay = (): string[] => t.sc.state.ruleEffects.filter((e) => e.rule === 'mayPlay').flatMap((e) => (e.objs ?? []).map((id) => chars(t.sc.state, t.sc.lib, id).name));
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    const first = exiled();
    expect([first.length, mayPlay()]).toStrictEqual([1, first]);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(mayPlay()).toStrictEqual(first);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect([exiled().length, mayPlay().length, mayPlay().includes(first[0] as string)]).toStrictEqual([2, 1, false]);
  });
  it('puts the spell on the bottom of its library instead of a graveyard', () => {
    const lore = readCard('Test Lore', 'Artifact', '{1}', "{0}: Exile target card from your graveyard.\n{0}: Choose target card exiled with ~. You may cast that card this turn without paying its mana cost. If that spell would be put into a graveyard, put it on the bottom of its owner's library instead.");
    const t = playTable({ libraries: [lands(3), lands(3)], battlefield: [[lore], []], graveyards: [[spell('Test Hymn', 'You gain 1 life.', '{5}')], []] });
    t.activate(0, 'Test Lore', 0, aimAt(['Test Hymn']));
    t.activate(0, 'Test Lore', 1, aimAt(['Test Hymn']));
    t.cast(0, 'Test Hymn');
    expect([zoneOf(t, 'Test Hymn'), t.sc.state.zones.library[0]![0]]).toStrictEqual(['library', t.sc.id('Test Hymn')]);
  });
});

describe('a card that would be put into a graveyard', () => {
  const shade = readCard('Test Shade', 'Creature — Shade', '{1}', "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it.\n{T}, Sacrifice ~: Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost.", '1/1');
  const mill = readCard('Test Mill', 'Artifact', '{1}', '{0}: Each player mills a card.\n{0}: Destroy target creature.');
  it("exiles an opponent's from the library, the stack and the battlefield, and leaves your own alone", () => {
    const t = playTable({ libraries: [[creature('Test Elf', '{1}', 1, 1)], [creature('Test Orc', '{4}', 2, 2)]], battlefield: [[shade, mill], [creature('Test Ox', '{1}', 3, 3)]], hands: [[], [spell('Test Hymn', 'You gain 1 life.', '{0}')]] });
    t.activate(0, 'Test Mill', 0);
    t.activate(0, 'Test Mill', 1, aimAt(['Test Ox']));
    t.d.pass(0);
    t.cast(1, 'Test Hymn');
    expect(['Test Elf', 'Test Orc', 'Test Ox', 'Test Hymn'].map((n) => zoneOf(t, n))).toStrictEqual(['graveyard', 'exile', 'exile', 'exile']);
    expect(['Test Orc', 'Test Ox', 'Test Hymn'].map((n) => t.sc.find(n).counters['void'])).toStrictEqual([1, 1, 1]);
  });
  it('plays one of them, a spell or a land', () => {
    const run = (card: CardSpec): PlayTable => {
      const t = playTable({ libraries: [[basic('Plains')], [card]], battlefield: [[placed(shade, {}), mill], []] });
      t.activate(0, 'Test Mill', 0);
      t.activate(0, 'Test Shade', 1, pick(card.card.name));
      return t;
    };
    const t = run(creature('Test Orc', '{4}', 2, 2));
    t.cast(0, 'Test Orc');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Orc')).controller).toBe(0);
    const land = run(basic('Island'));
    land.d.act(0, { t: 'playLand', obj: land.sc.id('Island'), face: 'front' });
    expect([zoneOf(land, 'Island'), chars(land.sc.state, land.sc.lib, land.sc.id('Island')).controller]).toStrictEqual(['battlefield', 0]);
  });
});
