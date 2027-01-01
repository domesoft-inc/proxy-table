// More replacement effects read from invented card text and played (grammar/replacementMore.ts, enterInstead.ts):
// counters of any kind, tokens with one more, abilities that trigger again, where what would die goes,
// life totals that stop at a number, prevention from described sources, and what enters only at a price.
import { compileText } from './text/compile.js';
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, countNamed, fight, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const conf = (text: string, type = 'Creature — Bird'): string[] => readings(written('Test A', type, '{2}', text, { pt: '2/2' }));
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const shock = readCard('Test Shock', 'Instant', '{R}', 'Test Shock deals 2 damage to any target.');
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 5 damage to any target.');
const slay = readCard('Test Slay', 'Instant', '{B}', 'Destroy target creature.');
const zone = (t: PlayTable, z: 'graveyard' | 'exile' | 'hand' | 'library', seat = 0): string[] => t.names(z === 'exile' ? t.sc.state.zones.exile : (t.sc.state.zones[z] as string[][])[seat] ?? []);

describe('counters of any kind (CR 122.6, 614.1a)', () => {
  const effectOnly = readCard('Test Season', 'Enchantment', '{G}', 'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.');
  const always = readCard('Test Zone', 'Artifact', '{4}', 'If one or more counters would be put on a creature, Spacecraft, or Artifact you control, twice that many of each of those kinds of counters are put on it instead.');
  const drip = readCard('Test Drip', 'Instant', '{G}', 'Put a charge counter on target creature.');
  const engine = readCard('Test Engine', 'Artifact Creature — Construct', '{2}', 'Put a -1/-1 counter on Test Engine: Draw a card.', '5/5');
  const play = (by: typeof always) => playTable({ battlefield: [[by, bear, engine], []], hands: [[drip], []], libraries: [[basic('Island')], []] });
  it('doubles what an effect puts, whatever the kind', () => {
    for (const by of [effectOnly, always]) { const t = play(by); t.cast(0, 'Test Drip', aimAt(['Test Bear'])); expect(countersOf(t, 'Test Bear', 'charge')).toBe(2); }
  });
  it('a cost is no effect: only the wording without "an effect" is about it', () => {
    const got = [effectOnly, always].map((by) => { const t = play(by); t.activate(0, 'Test Engine', 0); return countersOf(t, 'Test Engine', '-1/-1'); });
    expect(got).toStrictEqual([1, 2]);
  });
  it('leaves other players\' permanents alone; without teams, your team is you (CR 102.4)', () => {
    const t = playTable({ battlefield: [[always], [bear]], hands: [[drip], []] });
    t.cast(0, 'Test Drip', aimAt(['Test Bear']));
    expect(countersOf(t, 'Test Bear', 'charge')).toBe(1);
    const said = (whose: string) => compileText('If one or more counters would be put on a permanent ' + whose + ', that many plus one of each of those kinds of counters are put on that permanent instead.');
    expect(said('your team controls')).toStrictEqual(said('you control'));
    expect(said('your team controls').map((a) => a.conf)).toStrictEqual(['understood']);
  });
  it('one fewer (CR 614.1a): never less than none', () => {
    const vizier = readCard('Test Vizier', 'Creature — Cleric', '{W}', 'If one or more -1/-1 counters would be put on a creature you control, that many -1/-1 counters minus one are put on it instead.', '1/1');
    const t = playTable({ battlefield: [[vizier, engine], []], libraries: [[basic('Island')], []] });
    t.activate(0, 'Test Engine', 0);
    expect(countersOf(t, 'Test Engine', '-1/-1')).toBe(0);
  });
  it('under a Class only from its level on (CR 717.2a)', () => {
    const cls = readCard('Test School', 'Enchantment — Class', '{G}', '(Gain the next level as a sorcery to add its ability.)\nWhenever you gain life, draw a card.\n{G}: Level 2\nIf you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.');
    const t = playTable({ battlefield: [[cls, bear], []], hands: [[drip, { ...drip, card: { ...drip.card, name: 'Test Drop' } }], []] });
    t.cast(0, 'Test Drip', aimAt(['Test Bear']));
    expect(countersOf(t, 'Test Bear', 'charge')).toBe(1);
    t.activate(0, 'Test School', 1);
    t.cast(0, 'Test Drop', aimAt(['Test Bear']));
    expect(countersOf(t, 'Test Bear', 'charge')).toBe(3);
  });
});

describe('tokens (CR 111.1, 614.1a)', () => {
  const dig = readCard('Test Dig', 'Sorcery', '{R}', 'Create two Treasure tokens.');
  it('one more of a kind, and three times as many', () => {
    const one = playTable({ battlefield: [[readCard('Test Digger', 'Creature — Elemental', '{R}', 'If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token.', '1/1')], []], hands: [[dig], []] });
    one.cast(0, 'Test Dig');
    expect(countNamed(one, 'Treasure')).toBe(3);
    const three = playTable({ battlefield: [[readCard('Test Foundation', 'Enchantment', '{W}', 'If one or more artifact tokens would be created under your control, three times that many of those tokens are created instead.')], []], hands: [[dig], []] });
    three.cast(0, 'Test Dig');
    expect(countNamed(three, 'Treasure')).toBe(6);
  });
});

describe('an ability triggers an additional time (CR 603.2d)', () => {
  const lifer = readCard('Test Watcher', 'Creature — Human', '{W}', 'Whenever Test Watcher deals combat damage to a player, draw a card.\nWhenever you gain life, put a +1/+1 counter on Test Watcher.\nWhenever another creature leaves the battlefield, you gain 1 life.', '2/2');
  const lib = Array.from({ length: 8 }, (_x, i) => basic('Island', 'Isle ' + i));
  it('by combat damage to a player', () => {
    const five = readCard('Test Boots', 'Creature — Human', '{U}', 'If a creature you control dealing combat damage to a player causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.', '1/1');
    const t = playTable({ battlefield: [[five, lifer], []], libraries: [lib, lib] });
    fight(t, [['Test Watcher', 1]]);
    expect(t.hand(0).length).toBe(2);
  });
  it('by you gaining life, not another player', () => {
    const samson = readCard('Test Doctor', 'Creature — Human', '{U}', 'If you gaining life causes a triggered ability of a creature you control to trigger, that ability triggers an additional time.', '1/1');
    const t = playTable({ battlefield: [[samson, lifer], []], hands: [[readCard('Test Sip', 'Instant', '{W}', 'Target player gains 2 life.')], []] });
    t.cast(0, 'Test Sip', aimAt([0]));
    expect(countersOf(t, 'Test Watcher')).toBe(2);
  });
  it('by leaving the battlefield too', () => {
    const phial = readCard('Test Gate', 'Creature — Human', '{U}', 'If a creature entering or leaving the battlefield causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.', '1/1');
    const t = playTable({ battlefield: [[phial, lifer], [bear]], hands: [[slay], []] });
    t.cast(0, 'Test Slay', aimAt(['Test Bear']));
    expect(t.life(0)).toBe((t.sc.state.settings.startingLife ?? 20) + 2);
  });
  it('of the chosen type only (CR 614.12)', () => {
    const throne = readCard('Test Throne', 'Artifact Creature — Golem', '{0}', 'As Test Throne enters, choose a creature type.\nIf a triggered ability of another creature you control of the chosen type triggers, it triggers an additional time.', '4/4');
    const drew = (type: string) => {
      const t = playTable({ battlefield: [[lifer], []], hands: [[throne, readCard('Test Sip', 'Instant', '{W}', 'You gain 2 life.')], []] });
      t.cast(0, 'Test Throne', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined));
      t.cast(0, 'Test Sip');
      return countersOf(t, 'Test Watcher');
    };
    expect([drew('Human'), drew('Elf')]).toStrictEqual([2, 1]);
  });
});

describe('where it goes instead (CR 614.6)', () => {
  it('on top of or to the bottom of its owner\'s library, or to the hand', () => {
    const go = (words: string) => {
      const t = playTable({ battlefield: [[], [readCard('Test Zombie', 'Creature — Zombie', '{B}', 'If Test Zombie would die, ' + words, '2/2')]], hands: [[slay], []], libraries: [[], [basic('Island'), basic('Swamp')]] });
      t.cast(0, 'Test Slay', aimAt(['Test Zombie']));
      return [zone(t, 'library', 1).reverse(), zone(t, 'hand', 1), zone(t, 'graveyard', 1)];
    };
    expect(go("put it on top of its owner's library instead.")).toStrictEqual([['Test Zombie', 'Island', 'Swamp'], [], []]);
    expect(go("put it on the bottom of its owner's library instead.")).toStrictEqual([['Island', 'Swamp', 'Test Zombie'], [], []]);
    expect(go("return it to its owner's hand instead.")).toStrictEqual([['Island', 'Swamp'], ['Test Zombie'], []]);
  });
  it('exiles what this source damaged this turn, by damage that kills it at once too', () => {
    const oaf = readCard('Test Oaf', 'Creature — Ogre', '{R}', '{T}: Test Oaf deals 2 damage to target creature.\nIf a creature dealt damage by Test Oaf this turn would die, exile it instead.', '3/3');
    const t = playTable({ battlefield: [[oaf], [bear, creature('Test Boar', '{G}', 3, 3)]], hands: [[slay], []] });
    t.activate(0, 'Test Oaf', 0, aimAt(['Test Bear']));
    t.cast(0, 'Test Slay', aimAt(['Test Boar']));
    expect([zone(t, 'exile'), zone(t, 'graveyard', 1)]).toStrictEqual([['Test Bear'], ['Test Boar']]);
  });
  it('and "When you do" is an ability of its own (CR 603.12)', () => {
    const warden = readCard('Test Warden', 'Creature — Treefolk', '{G}', 'If a creature an opponent controls would die, exile it instead. When you do, create a 1/1 green Saproling creature token.', '3/3');
    const t = playTable({ battlefield: [[warden], [bear]], hands: [[slay], []] });
    t.cast(0, 'Test Slay', aimAt(['Test Bear']));
    expect([zone(t, 'exile'), countNamed(t, 'Saproling')]).toStrictEqual([['Test Bear'], 1]);
    expect(conf('If a creature an opponent controls would die, exile it instead. When you do, put that card onto the battlefield.')).not.toContain('understood');
  });
  it('only instants and sorceries, from anywhere', () => {
    const militant = readCard('Test Militant', 'Creature — Soldier', '{G}', 'If an instant or sorcery card would be put into a graveyard from anywhere, exile it instead.', '2/1');
    const t = playTable({ battlefield: [[militant], [bear]], hands: [[slay], []] });
    t.cast(0, 'Test Slay', aimAt(['Test Bear']));
    expect([zone(t, 'exile'), zone(t, 'graveyard', 1), zone(t, 'graveyard', 0)]).toStrictEqual([['Test Slay'], ['Test Bear'], []]);
  });
});

describe('life and cards', () => {
  it('no life is gained', () => {
    const t = playTable({ battlefield: [[readCard('Test Vortex', 'Enchantment', '{R}', 'If a player would gain life, that player gains no life instead.')], []], hands: [[readCard('Test Sip', 'Instant', '{W}', 'You gain 2 life.')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Sip');
    expect(t.life(0)).toBe(before);
  });
  it('a life total stops at a number, for damage only, and only while the condition holds (CR 614.1a)', () => {
    const altar = readCard('Test Altar', 'Enchantment', '{W}', 'If you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead.');
    const t = playTable({ battlefield: [[altar, bear], []], hands: [[], [bolt, slay, { ...bolt, card: { ...bolt.card, name: 'Test Second' } }]], life: [3, 20], turn: { active: 1 } } as never);
    t.cast(1, 'Test Bolt', aimAt([0]));
    expect(t.life(0)).toBe(1);
    t.cast(1, 'Test Slay', aimAt(['Test Bear']));
    t.cast(1, 'Test Second', aimAt([0]));
    expect(t.life(0)).toBe(-4);
    expect(conf('Damage that would reduce your life total to less than 1 reduces it to 2 instead.')).not.toContain('understood');
  });
  it('a life total becomes a number (CR 119.5)', () => {
    const t = playTable({ hands: [[readCard('Test Wind', 'Sorcery', '{W}', "Target player's life total becomes 12.")], []], life: [20, 5] });
    t.cast(0, 'Test Wind', aimAt([1]));
    expect(t.life(1)).toBe(12);
    const r = playTable({ hands: [[readCard('Test Gale', 'Sorcery', '{W}', "Each opponent's life total becomes 12.")], []], life: [20, 15] });
    r.cast(0, 'Test Gale');
    expect([r.life(0), r.life(1)]).toStrictEqual([20, 12]);
    expect(conf("Target player's life total becomes the average life total among all players.", 'Sorcery')).not.toContain('understood');
  });
});

describe('damage from described sources (CR 615.1)', () => {
  it('is prevented from artifact sources and nothing else', () => {
    const fern = readCard('Test Fern', 'Creature — Treefolk', '{G}', 'Prevent all damage that would be dealt to Test Fern by artifact sources.', '3/6');
    const gun = readCard('Test Gun', 'Artifact', '{2}', '{T}: Test Gun deals 2 damage to target creature.');
    const t = playTable({ battlefield: [[gun], [fern]], hands: [[shock], []] });
    t.activate(0, 'Test Gun', 0, aimAt(['Test Fern']));
    expect(t.sc.find('Test Fern').damage).toBe(0);
    t.cast(0, 'Test Shock', aimAt(['Test Fern']));
    expect(t.sc.find('Test Fern').damage).toBe(2);
  });
  it('or cannot be prevented: combat damage, or a source\'s own (CR 615.12)', () => {
    const wall = readCard('Test Wall', 'Creature — Wall', '{W}', 'Prevent all damage that would be dealt to Test Wall.', '0/9');
    const beast = readCard('Test Beast', 'Creature — Beast', '{G}', "Combat damage that would be dealt by creatures you control can't be prevented.", '4/4');
    const t = playTable({ battlefield: [[beast], [wall]], hands: [[shock], []] });
    t.cast(0, 'Test Shock', aimAt(['Test Wall']));
    expect(t.sc.find('Test Wall').damage).toBe(0);
    fight(t, [['Test Beast', 1]], [['Test Wall', 'Test Beast']]);
    expect(t.sc.find('Test Wall').damage).toBe(4);
  });
});

describe('instead of entering (CR 614.12)', () => {
  const vale = readCard('Test Vale', 'Land', '', "If Test Vale would enter, sacrifice two untapped lands instead. If you do, put Test Vale onto the battlefield. If you don't, put it into its owner's graveyard.\n{T}: Add three mana of any one color.");
  const lands = [basic('Forest', 'Wood A'), basic('Forest', 'Wood B'), basic('Forest', 'Wood C')];
  const watcher = readCard('Test Scout', 'Creature — Scout', '{G}', 'Whenever a land you control enters, you gain 1 life.', '1/1');
  it('sacrifices what is asked, and enters; it was a land played either way', () => {
    const t = playTable({ battlefield: [[...lands, watcher], []], hands: [[vale], []] });
    const before = t.life(0);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Vale'), face: 'front' });
    t.settle(pick('Wood A', 'Wood C'));
    expect([countNamed(t, 'Test Vale'), zone(t, 'graveyard').sort(), t.sc.state.players[0]?.landsPlayed, t.life(0) - before]).toStrictEqual([1, ['Wood A', 'Wood C'], 1, 1]);
  });
  it('without enough of them it goes to the graveyard, and nothing sees it enter', () => {
    const t = playTable({ battlefield: [[lands[0]!, placed(lands[1]!, { tapped: true }), watcher], []], hands: [[vale], []] });
    const before = t.life(0);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Vale'), face: 'front' });
    t.settle();
    expect([zone(t, 'graveyard'), t.sc.state.players[0]?.landsPlayed, t.life(0)]).toStrictEqual([['Test Vale'], 1, before]);
  });
  it('a card may be discarded for it, or not', () => {
    const mox = readCard('Test Gem', 'Artifact', '{0}', "If Test Gem would enter, you may discard a land card instead. If you do, put Test Gem onto the battlefield. If you don't, put it into its owner's graveyard.\n{T}: Add one mana of any color.");
    const go = (choose: string[]) => { const t = playTable({ hands: [[mox, basic('Island'), bear], []] }); t.cast(0, 'Test Gem', pick(...choose)); return [countNamed(t, 'Test Gem'), zone(t, 'hand'), zone(t, 'graveyard')]; };
    expect(go(['Island'])).toStrictEqual([1, ['Test Bear'], ['Island']]);
    expect(go([])).toStrictEqual([0, ['Island', 'Test Bear'], ['Test Gem']]);
  });
  it('a creature that was not cast is exiled; one that was cast, and a token, enters (CR 601.2i)', () => {
    const priest = readCard('Test Priest', 'Creature — Cleric', '{W}', "If a nontoken creature would enter and it wasn't cast, exile it instead.", '2/2');
    const raise = readCard('Test Raise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.');
    const make = readCard('Test Make', 'Sorcery', '{W}', 'Create a 1/1 white Soldier creature token.');
    const t = playTable({ battlefield: [[priest], []], hands: [[bear, raise, make], []], graveyards: [[creature('Test Ghoul', '{B}', 2, 2)], []] });
    t.cast(0, 'Test Raise', aimAt(['Test Ghoul']));
    t.cast(0, 'Test Bear');
    t.cast(0, 'Test Make');
    expect([zone(t, 'exile'), countNamed(t, 'Test Ghoul'), countNamed(t, 'Test Bear'), countNamed(t, 'Soldier')]).toStrictEqual([['Test Ghoul'], 0, 1, 1]);
  });
});

