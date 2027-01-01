// Named mechanics from card text to the table: a card is written, read by the compiler, and played through
// the engine. Each block names its rule. Near-miss wordings that must stay by hand are tried beside them.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { GameState, Seat } from './state.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { asCommander, basic, creature } from './testing/scenario.js';

const deck = (n = 12) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
/** A table whose players have cards to draw. */
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: opts.players ?? 2 }, () => deck()), ...opts });
/** Goes on, everybody passing, to that seat's main phase in that turn or a later one. */
const mainOf = (t: PlayTable, seat: Seat, turn: number): void => void t.d.run((s: GameState) => s.turn.active === seat && s.turn.number >= turn && s.turn.step === 'main1' && s.turn.priority === seat && s.zones.stack.length === 0 && !s.pending, 600);
const offers = (t: PlayTable, seat: Seat, name: string, what: 'cast' | 'activate' = 'cast'): boolean => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === what && h.obj === t.sc.id(name));
/** Activates the first activated ability of the card and carries it to the end. */
const use = (t: PlayTable, seat: Seat, name: string, choose?: Parameters<PlayTable['activate']>[3]) =>
  t.activate(seat, name, chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated'), choose);

describe('Plot (CR 702.170)', () => {
  const rustler = readCard('Test Rustler', 'Creature — Rogue', '{4}{R}', 'Haste\nPlot {1}{R} (You may pay {1}{R} and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost. Plot only as a sorcery.)', '4/2');
  const quick = readCard('Test Interjection', 'Instant', '{3}{R}', 'You gain 2 life.\nPlot {R}');

  it('exiles the card face up without the stack; it is cast for nothing on a later turn of its owner', () => {
    const t = table({ hands: [[rustler]] });
    use(t, 0, 'Test Rustler');
    expect(t.sc.find('Test Rustler')).toMatchObject({ zone: 'exile', revealedTo: 'all' });
    expect([t.sc.state.zones.stack.length, t.sc.state.turn.priority]).toStrictEqual([0, 0]);
    expect(offers(t, 0, 'Test Rustler')).toBe(false);
    mainOf(t, 1, 4);
    expect(offers(t, 0, 'Test Rustler')).toBe(false);
    mainOf(t, 0, 5);
    expect(t.sc.state.players[0]?.pool).toStrictEqual([]);
    t.cast(0, 'Test Rustler');
    expect(countNamed(t, 'Test Rustler')).toBe(1);
  });
  it('a plotted instant is still cast only as a sorcery (CR 702.170d)', () => {
    const t = table({ hands: [[quick]] });
    use(t, 0, 'Test Interjection');
    t.d.run((s) => s.turn.number === 5 && s.turn.step === 'upkeep' && s.turn.priority === 0, 600);
    expect(offers(t, 0, 'Test Interjection')).toBe(false);
    mainOf(t, 0, 5);
    t.cast(0, 'Test Interjection');
    expect(t.life(0)).toBe(42);
  });
  it('is not done on another player\'s turn', () => {
    const t = table({ hands: [[rustler]], turn: { active: 1, number: 4, priority: 0 } });
    expect(offers(t, 0, 'Test Rustler', 'activate')).toBe(false);
  });
  it('"When ~ becomes plotted" triggers from exile, also when an effect plots it (CR 702.170c)', () => {
    const herb = readCard('Test Herbalist', 'Creature — Plant', '{3}{G}', 'When this card becomes plotted, you gain 3 life.\nPlot {1}{G}', '3/2');
    const t = table({ hands: [[herb]] });
    use(t, 0, 'Test Herbalist');
    expect(t.life(0)).toBe(43);
    const hoarder = readCard('Test Hoarder', 'Enchantment', '{2}{U}', 'When this enchantment enters, exile target creature card from your graveyard. It becomes plotted.');
    const u = table({ hands: [[hoarder]], graveyards: [[herb]] });
    u.cast(0, 'Test Hoarder', aimAt(['Test Herbalist']));
    expect([u.life(0), u.sc.find('Test Herbalist').zone]).toStrictEqual([43, 'exile']);
    mainOf(u, 0, 5);
    u.cast(0, 'Test Herbalist');
    expect(countNamed(u, 'Test Herbalist')).toBe(1);
  });
});

describe('Madness (CR 702.35)', () => {
  const imp = readCard('Test Raving Imp', 'Creature — Imp', '{5}{B}', 'Flying\nMadness {1}{B} (If you discard this card, discard it into exile. When you do, cast it for its madness cost or put it into your graveyard.)', '3/3');
  const loot = readCard('Test Rummage', 'Sorcery', '{1}{R}', 'Discard a card. You draw a card.');
  const watcher = readCard('Test Watcher', 'Creature — Shade', '{B}', 'Whenever you discard a card, you gain 1 life.', '1/1');
  const blast = readCard('Test Fever', 'Sorcery', '{X}{R}{R}{R}', 'You gain X life.\nMadness {X}{R}');
  const choose = (name: string, yes: boolean) => both(pick(name), say(yes));

  it('is discarded into exile, and cast for its madness cost as the trigger resolves', () => {
    const t = table({ hands: [[imp, loot]], battlefield: [[watcher]] });
    t.cast(0, 'Test Rummage', choose('Test Raving Imp', true));
    expect(countNamed(t, 'Test Raving Imp')).toBe(1);
    expect(t.life(0)).toBe(41);
    expect(t.sc.state.players[0]?.pool.length).toBe(15 - 2 - 2);
  });
  it('goes to the graveyard when its owner does not cast it', () => {
    const t = table({ hands: [[imp, loot]] });
    t.cast(0, 'Test Rummage', choose('Test Raving Imp', false));
    expect(t.sc.find('Test Raving Imp').zone).toBe('graveyard');
  });
  it('asks for X, and any other card is simply discarded', () => {
    const t = table({ hands: [[blast, loot, creature('Test Plain Bear', '{G}', 2, 2)]] });
    t.cast(0, 'Test Rummage', (p, x) => (p.body.k === 'x' ? { k: 'x', x: 3 } : choose('Test Fever', true)(p, x)));
    expect([t.life(0), t.sc.find('Test Fever').zone]).toStrictEqual([43, 'graveyard']);
    const u = table({ hands: [[loot, creature('Test Plain Bear', '{G}', 2, 2)]] });
    u.cast(0, 'Test Rummage');
    expect(u.sc.find('Test Plain Bear').zone).toBe('graveyard');
  });
  it('on a land it stays by hand', () => {
    expect(readings(written('Test Mad Moor', 'Land', '', '{T}: Add {B}.\nMadness {0}'))).toStrictEqual(['understood', 'none']);
  });
  it('a card put into the graveyard from hand without being discarded is not exiled', () => {
    const t = table({ libraries: [[imp, ...deck()], deck()], hands: [[readCard('Test Milling', 'Sorcery', '{U}', 'You mill a card.')]] });
    t.cast(0, 'Test Milling');
    expect(t.sc.find('Test Raving Imp').zone).toBe('graveyard');
  });
});

describe('Entwine (CR 702.42)', () => {
  const both2 = readCard('Test Weaving', 'Sorcery', '{1}{G}', 'Choose one —\n• You gain 3 life.\n• Draw a card.\nEntwine {2} (Choose both if you pay the entwine cost.)');
  const modes = (...m: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: m } : undefined);
  it('one mode for its mana cost, or both for the entwine cost as well', () => {
    for (const [m, life, paid] of [[[0], 43, 2], [[1], 40, 2], [[1, 0], 43, 4]] as const) {
      const t = table({ hands: [[both2]] });
      t.cast(0, 'Test Weaving', modes(...m));
      expect([t.life(0), t.hand(0).length, 15 - (t.sc.state.players[0]?.pool.length ?? 0)]).toStrictEqual([life, m.includes(1 as never) ? 1 : 0, paid]);
    }
  });
  it('a number of modes between the one said and all is never offered: such a card stays by hand', () => {
    expect(readings(written('Test Guile', 'Instant', '{1}{W}', 'Choose two —\n• You gain 3 life.\n• Draw a card.\n• Create a 1/1 white Spirit creature token.\n• You lose 1 life.\nEntwine {3}'))).toContain('none');
  });
});

const HOW = 'choosing how to cast a spell';
/** Which way a spell is cast, by the words of the option. */
const way = (re: RegExp): Chooser => (p) => (p.title === HOW && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);
const waysAsked = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.title === HOW && p.body.k === 'modes' ? p.body.texts : []));
const spent = (t: PlayTable, seat: Seat): number => 15 - (t.sc.state.players[seat]?.pool.length ?? 0);

describe('Disturb (CR 702.146)', () => {
  const back = written('Test Kindly Ghost', 'Creature — Spirit', '', 'Flying\nIf this creature would be put into a graveyard from anywhere, exile it instead.', { pt: '2/2' });
  const pilgrim = written('Test Pilgrim', 'Creature — Human', '{4}{W}', 'Lifelink\nDisturb {1}{W} (You may cast this card from your graveyard transformed for its disturb cost.)', { pt: '1/3', back });
  const shroud = written('Test Shroud', 'Enchantment — Aura', '', 'Enchant creature\nEnchanted creature gets +2/+2.\nIf this Aura would be put into a graveyard from anywhere, exile it instead.');
  const geist = written('Test Geist', 'Creature — Spirit', '{2}{U}', 'Disturb {U}', { pt: '2/2', back: shroud });

  it('is cast from the graveyard as its back face for the disturb cost, and is exiled when it dies', () => {
    expect([...readings(pilgrim), ...back.extra.map((a) => a.conf)]).not.toContain('none');
    const t = table({ graveyards: [[pilgrim]], hands: [[readCard('Test Doom', 'Sorcery', '{B}', 'Destroy target creature.')]] });
    t.cast(0, 'Test Pilgrim', undefined, 'back');
    const ghost = t.sc.state.zones.battlefield[0]!;
    expect(chars(t.sc.state, t.sc.lib, ghost)).toMatchObject({ name: 'Test Kindly Ghost', power: 2, manaValue: 5 });
    expect(spent(t, 0)).toBe(2);
    t.cast(0, 'Test Doom', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: ghost }]] } : undefined));
    expect(t.sc.state.zones.exile.length).toBe(1);
  });
  it('is not cast as its front face from there, nor as its back face from hand', () => {
    const t = table({ graveyards: [[pilgrim]], hands: [[geist]] });
    const casts = playableActions(t.sc.state, t.sc.lib, 0).flatMap((h) => (h.action.t === 'cast' ? [[t.names([h.action.obj])[0], h.action.face]] : []));
    expect(casts).toStrictEqual([['Test Geist', 'front'], ['Test Pilgrim', 'back']]);
  });
  it('a back face that is an Aura is cast with a target, and not offered without one', () => {
    const none = table({ graveyards: [[geist]] });
    expect(offers(none, 0, 'Test Geist')).toBe(false);
    const t = table({ graveyards: [[geist]], battlefield: [[creature('Test Plain Bear', '{G}', 2, 2)]] });
    t.cast(0, 'Test Geist', aimAt(['Test Plain Bear']), 'back');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Plain Bear')).power).toBe(4);
  });
});

describe('Prowl, surge and freerunning (CR 702.76, 702.117, 702.173)', () => {
  const thief = readCard('Test Sneak Thief', 'Creature — Faerie Rogue', '{4}{U}', 'Prowl {U}\nWhen this creature enters, if its prowl cost was paid, draw a card.', '3/1');
  const rogue = creature('Test Lookout', '{U}', 1, 1, { subtypes: ['Rogue'] });
  const storm = readCard('Test Wave Rider', 'Creature — Ally', '{4}{R}', "Surge {R} (You may cast this spell for its surge cost if you or a teammate has cast another spell this turn.)\nWhen this creature enters, if its surge cost was paid, you gain 5 life.", '3/3');
  const runner = readCard('Test Roof Runner', 'Creature — Human', '{4}{B}', 'Freerunning {B}', '3/3');
  const cheap = readCard('Test Cantrip', 'Sorcery', '{G}', 'You gain 1 life.');

  it('surge: only once another spell was cast this turn, and the permanent knows it was paid', () => {
    const t = table({ hands: [[storm, cheap]] });
    t.cast(0, 'Test Cantrip');
    t.cast(0, 'Test Wave Rider', way(/surge/));
    expect([t.life(0), spent(t, 0)]).toStrictEqual([46, 2]);
    const u = table({ hands: [[storm, cheap]] });
    u.cast(0, 'Test Wave Rider');
    expect([waysAsked(u), u.life(0), spent(u, 0)]).toStrictEqual([[], 40, 5]);
  });
  it('extort of the card itself gains all the life its opponents lost (CR 702.101a)', () => {
    for (const text of ['Extort (Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life.)', 'Whenever you cast a spell, each opponent loses 1 life and you gain that much life.']) {
      const t = table({ players: 3, hands: [[readCard('Test Cub', 'Creature — Bear', '{G}', '', '2/2')], [], []], battlefield: [[readCard('Test Priest', 'Creature — Cleric', '{1}', text, '1/1')], [], []] });
      t.cast(0, 'Test Cub', say(true));
      expect([t.life(0), t.life(1), t.life(2)], text).toStrictEqual([42, 39, 39]);
    }
  });
  it('prowl: after a creature of one of its types dealt combat damage to a player', () => {
    for (const [attacker, asked] of [[rogue, true], [creature('Test Plain Bear', '{G}', 2, 2), false]] as const) {
      const t = table({ hands: [[thief]], battlefield: [[attacker]] });
      fight(t, [[attacker.card.name, 1]]);
      t.d.run((s) => s.turn.step === 'main2' && s.turn.priority === 0, 100);
      t.sc.state.players[0]!.pool = table({}).sc.state.players[0]!.pool;
      t.cast(0, 'Test Sneak Thief', way(/prowl/));
      expect([waysAsked(t).some((x) => /prowl/.test(x)), t.hand(0).length]).toStrictEqual([asked, asked ? 1 : 0]);
    }
  });
  it('freerunning: after a commander or an Assassin did', () => {
    const lead = asCommander(creature('Test Lead', '{B}', 2, 2));
    for (const [attacker, asked] of [[lead, true], [creature('Test Plain Bear', '{G}', 2, 2), false], [readCard('Test Blade', 'Creature — Human Assassin', '{B}', '', '1/1'), true]] as const) {
      const t = table({ hands: [[runner]], battlefield: [[attacker]] });
      fight(t, [[attacker.card.name, 1]]);
      t.d.run((s) => s.turn.step === 'main2' && s.turn.priority === 0, 100);
      t.sc.state.players[0]!.pool = table({}).sc.state.players[0]!.pool;
      t.cast(0, 'Test Roof Runner', way(/freerunning/));
      expect(waysAsked(t).some((x) => /freerunning/.test(x))).toBe(asked);
    }
  });
});

describe('Emerge (CR 702.119)', () => {
  const deep = readCard('Test Deep One', 'Creature — Eldrazi', '{9}', 'Emerge {6}{U} (You may cast this spell by sacrificing a creature and paying the emerge cost reduced by that creature\'s mana value.)', '5/6');
  const crab = readCard('Test Scrap Crab', 'Creature — Crab', '{9}', 'Emerge from artifact {5}{B}', '5/6');
  it('the creature is chosen with the cost, sacrificed, and its mana value comes off', () => {
    const t = table({ hands: [[deep]], battlefield: [[creature('Test Plain Bear', '{1}{G}', 2, 2), creature('Test Ox', '{4}{G}', 4, 4)]] });
    t.cast(0, 'Test Deep One', way(/sacrificing Test Ox/));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Plain Bear').zone, spent(t, 0), countNamed(t, 'Test Deep One')]).toStrictEqual(['graveyard', 'battlefield', 2, 1]);
  });
  it('with nothing to sacrifice only its mana cost is left; "from artifact" asks for an artifact', () => {
    const t = table({ hands: [[deep]] });
    t.cast(0, 'Test Deep One');
    expect([waysAsked(t), spent(t, 0)]).toStrictEqual([[], 9]);
    const u = table({ hands: [[crab]], battlefield: [[creature('Test Plain Bear', '{1}{G}', 2, 2), readCard('Test Relic', 'Artifact', '{3}', '{T}: Add {C}.')]] });
    u.cast(0, 'Test Scrap Crab', way(/emerge/));
    expect([waysAsked(u).filter((x) => /emerge/.test(x)).length, u.sc.find('Test Relic').zone, spent(u, 0)]).toStrictEqual([1, 'graveyard', 3]);
  });
});

describe('"would be put into a graveyard from anywhere, exile it instead" (CR 614.6, 113.6)', () => {
  const shade = readCard('Test Fading Shade', 'Creature — Shade', '{B}', 'If this creature would be put into a graveyard from anywhere, exile it instead.', '1/1');
  const mill = readCard('Test Milling', 'Sorcery', '{U}', 'Each player mills a card.');
  it('works from the library and as it dies, for that card alone', () => {
    const t = table({ hands: [[mill, readCard('Test Doom', 'Sorcery', '{B}', 'Destroy target creature.')]], libraries: [[shade, ...deck()], deck()], battlefield: [[], [{ ...shade, card: { ...shade.card, name: 'Test Second Shade' } }]] });
    t.cast(0, 'Test Milling');
    expect([t.sc.find('Test Fading Shade').zone, t.sc.state.zones.graveyard[1]?.length]).toStrictEqual(['exile', 1]);
    t.cast(0, 'Test Doom', aimAt(['Test Second Shade']));
    expect(t.sc.find('Test Second Shade').zone).toBe('exile');
  });
  it('"a card would be put into your graveyard": its controller\'s cards only', () => {
    const lantern = readCard('Test Lantern', 'Enchantment', '{W}', 'If a card would be put into your graveyard from anywhere, exile it instead.');
    const t = table({ hands: [[mill]], battlefield: [[lantern]] });
    t.cast(0, 'Test Milling');
    expect([t.sc.state.zones.graveyard[0]?.length, t.sc.state.zones.graveyard[1]?.length]).toStrictEqual([0, 1]);
  });
});

describe('Level up and leveler cards (CR 702.87, 711)', () => {
  const TEXT = 'Level up {1} ({1}: Put a level counter on this. Level up only as a sorcery.)\nLEVEL 2-3\n3/3\nFirst strike\nLEVEL 4+\n5/5\nFlying\n{T}: You gain 2 life.';
  const squire = readCard('Test Squire', 'Creature — Knight', '{W}', TEXT, '1/1');
  const at = (level: number) => {
    const t = table({ battlefield: [[level === 0 ? squire : { spec: squire, counters: { level } }]] });
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Squire'));
    return [d.power, d.toughness, d.keywords.filter((k) => k !== 'levelUp')];
  };
  it('has the size and the abilities of the level its counters say', () => {
    expect([0, 1, 2, 3, 4, 9].map(at)).toStrictEqual([[1, 1, []], [1, 1, []], [3, 3, ['firstStrike']], [3, 3, ['firstStrike']], [5, 5, ['flying']], [5, 5, ['flying']]]);
  });
  it('level up puts one counter on it, and only as a sorcery', () => {
    const t = table({ battlefield: [[squire]] });
    use(t, 0, 'Test Squire');
    use(t, 0, 'Test Squire');
    expect([t.sc.find('Test Squire').counters.level, spent(t, 0)]).toStrictEqual([2, 2]);
    const u = table({ battlefield: [[squire]], turn: { active: 1, number: 4, priority: 0 } });
    expect(offers(u, 0, 'Test Squire', 'activate')).toBe(false);
  });
  it('level lines on a card without level up stay by hand', () => {
    expect(readings(written('Test Odd Squire', 'Creature — Knight', '{W}', 'LEVEL 2-3\n3/3\nFirst strike', { pt: '1/1' }))).toContain('none');
  });
});

describe('Gifts other than a card (CR 702.174d-j)', () => {
  const promise = (yes: boolean): Chooser => (p) => (p.title === 'deciding whether to promise a gift' ? { k: 'yesNo', yes } : undefined);
  it('is given before the rest of the spell, to the opponent it was promised to', () => {
    const spell = readCard('Test Splash', 'Instant', '{U}', "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nYou gain 2 life. If the gift was promised, you gain 5 life instead.");
    const t = table({ hands: [[spell]] });
    t.cast(0, 'Test Splash', promise(true));
    expect(t.life(0)).toBe(45);
    const fish = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id))[0];
    expect(fish).toMatchObject({ controller: 1, name: 'Fish', power: 1, colors: ['U'] });
    expect(t.sc.state.objects[fish!.id]?.status.tapped).toBe(true);
    const u = table({ hands: [[spell]] });
    u.cast(0, 'Test Splash', promise(false));
    expect([u.life(0), u.sc.state.zones.battlefield.length]).toStrictEqual([42, 0]);
  });
  it('a permanent gives it as it enters: a Treasure, an extra turn', () => {
    const rat = readCard('Test Rat', 'Creature — Rat', '{B}', 'Gift a Treasure', '1/1');
    const t = table({ hands: [[rat]] });
    t.cast(0, 'Test Rat', promise(true));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.controller === 1).map((d) => d.name)).toStrictEqual(['Treasure']);
    const hour = readCard('Test Hour', 'Sorcery', '{W}', 'Gift an extra turn\nYou gain 1 life.');
    const u = table({ players: 3, hands: [[hour]] });
    u.cast(0, 'Test Hour', promise(true));
    const whose = [5, 6, 7].map((n) => { u.d.run((s) => s.turn.number === n, 300); return u.sc.state.turn.active; });
    expect(whose).toStrictEqual([1, 1, 2]);
  });
  it('another gift stays by hand', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{W}', 'Gift a pony\nYou gain 1 life.'))[0]).toBe('none');
  });
});
