// Stage 4 keywords, targets and protection, from invented card text to what happens at the
// table: each card is written as rules text, compiled, and played through engine.apply.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { checkDeck } from './commander.js';
import { newGame } from './engine.js';
import type { GameEvent } from './events.js';
import { KEYWORD_IDS } from './ir.js';
import { KEYWORDS, keywordByName } from './keywords.js';
import { defKey } from './library.js';
import { seedFrom } from './rng.js';
import { aimAt, blockChoices, fight, playTable, readings, say, written } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { setupOf } from './testing/table.js';
import { compileText } from './text/compile.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const vanilla = (name: string, pt: string, cost = '{1}{G}', type = 'Creature — Beast'): CardSpec => written(name, type, cost, '', { pt });
const withText = (name: string, pt: string, text: string, cost = '{1}{G}', type = 'Creature — Beast'): CardSpec => {
  const card = written(name, type, cost, text, { pt });
  // The whole pipeline: nothing on these cards is left to the table.
  expect(readings(card), name + ': ' + text).toStrictEqual(readings(card).map(() => 'understood'));
  expect(card.extra.length, name).toBeGreaterThan(0);
  return card;
};
const bolt = written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const grow = written('Test Growth', 'Instant', '{G}', 'Target creature gets +3/+3 until end of turn.');
const bear = vanilla('Test Bear', '2/2');
const ogre = vanilla('Test Ogre', '4/4', '{3}{R}');

describe('the keyword table', () => {
  it('every keyword the engine knows is read from text by its name', () => {
    for (const id of KEYWORD_IDS) expect(keywordByName(KEYWORDS[id].name)).toBe(id);
    for (const name of ['Fear', 'Intimidate', 'Skulk', 'Shadow', 'Horsemanship', 'Infect', 'Wither', 'Devoid', 'Exalted', 'Flash', 'Hexproof', 'Shroud', 'Prowess', 'Undying', 'Persist']) {
      expect(compileText(name), name).toMatchObject([{ kind: 'keyword', kw: keywordByName(name), conf: 'understood' }]);
    }
    expect(compileText('Toxic 2')).toMatchObject([{ kw: 'toxic', n: 2 }]);
    expect(compileText('Cycling {2}')).toMatchObject([{ kw: 'cycling', cost: { mana: [{ kind: 'generic', n: 2 }] } }]);
    expect(compileText('Flashback {1}{R}')).toMatchObject([{ kw: 'flashback', conf: 'understood' }]);
  });
});

describe('hexproof, shroud, protection (CR 702.11, 702.18, 702.16)', () => {
  it('hexproof: opponents cannot target it, its controller can', () => {
    const t = playTable({ hands: [[grow], [bolt]], battlefield: [[withText('Test Ghost', '1/1', 'Hexproof')], [bear]] });
    t.cast(0, 'Test Growth', aimAt(['Test Ghost']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ghost')).power).toBe(4);
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(prompt.body.k === 'targets' && prompt.body.legal[0]).not.toContainEqual({ obj: t.sc.id('Test Ghost') });
    expect(t.d.refuse(1, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ghost') }]] } })).toMatch(/not a legal target/);
  });

  it('shroud: nobody can target it; a spell with no other target cannot be cast', () => {
    const t = playTable({ hands: [[grow], []], battlefield: [[withText('Test Mist', '1/1', 'Shroud')], []] });
    // CR 601.2c: no legal target, so it cannot be cast.
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Growth'), face: 'front' })).toBe('There is no legal target for that.');
    expect(t.sc.state.zones.stack).toStrictEqual([]);
  });

  it('protection from red: no red targets, no red damage, no red blockers (the D, the T and the B of CR 702.16)', () => {
    const knight = withText('Test Paladin', '2/2', 'Protection from red', '{W}{W}');
    const sweeper = written('Test Blaze', 'Sorcery', '{2}{R}', 'Test Blaze deals 2 damage to each creature.');
    const t = playTable({ hands: [[bolt, sweeper], []], battlefield: [[knight, bear], [vanilla('Red Guard', '1/1', '{R}'), vanilla('Green Guard', '1/1', '{G}')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(prompt.body.k === 'targets' && prompt.body.legal[0]).not.toContainEqual({ obj: t.sc.id('Test Paladin') });
    t.d.act(0, { t: 'cancel' });
    t.cast(0, 'Test Blaze');
    expect(t.sc.find('Test Paladin')).toMatchObject({ zone: 'battlefield', damage: 0 });
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    const again = playTable({ battlefield: [[knight], [vanilla('Red Guard', '1/1', '{R}'), vanilla('Green Guard', '1/1', '{G}')]] });
    expect(blockChoices(again, [['Test Paladin', 1]])).toStrictEqual({ 'Green Guard': ['Test Paladin'] });
  });

  it('protection: an Aura it has protection from falls off (the E, CR 702.16c, 704.5m)', () => {
    const curse = withText('Test Brand', '', 'Enchant creature\nEnchanted creature gets +1/+1.', '{R}', 'Enchantment — Aura');
    const shield = written('Test Aegis', 'Instant', '{W}', 'Target creature gains protection from red until end of turn.');
    const t = playTable({ hands: [[curse, shield], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Brand');
    expect(t.sc.find('Test Brand')).toMatchObject({ zone: 'battlefield', attachedTo: { obj: t.sc.id('Test Bear') } });
    expect(readings(shield)).toStrictEqual(['understood']);
    t.cast(0, 'Test Aegis');
    expect(t.sc.find('Test Brand').zone).toBe('graveyard');
  });

  it.each([[true, 'graveyard', 0], [false, 'battlefield', 1]])('ward {2}: an opponent who targets it pays (%s) or the spell is countered (CR 702.21a)', (pays, bearZone, countered) => {
    const warded = withText('Test Warden', '2/2', 'Ward {2}');
    const t = playTable({ hands: [[], [bolt]], battlefield: [[warded], []] });
    t.d.pass(0);
    const events = t.cast(1, 'Test Bolt', (p, tt) => aimAt(['Test Warden'])(p, tt) ?? say(pays)(p, tt));
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([1]);
    expect(kinds(events, 'countered')).toHaveLength(countered);
    expect(t.sc.find('Test Warden').zone).toBe(bearZone);
  });

  it('ward does not trigger for its controller', () => {
    const t = playTable({ hands: [[grow], []], battlefield: [[withText('Test Warden', '2/2', 'Ward {2}')], []] });
    const events = t.cast(0, 'Test Growth');
    expect(kinds(events, 'trigger')).toHaveLength(0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Warden')).power).toBe(5);
  });
});

describe('targets of triggered abilities (CR 603.3d)', () => {
  const smith = withText('Test Smasher', '2/2', 'When Test Smasher enters, destroy target artifact.', '{2}{R}');
  const relic = written('Test Relic', 'Artifact', '{1}', '');
  const idol = written('Test Idol', 'Artifact', '{2}', '');

  it('chosen as the trigger is put on the stack, by its controller', () => {
    const t = playTable({ hands: [[smith], []], battlefield: [[], [relic, idol]] });
    const events = t.cast(0, 'Test Smasher', aimAt(['Test Idol']));
    expect(t.asked.filter((p) => p.body.k === 'targets')).toHaveLength(1);
    expect(kinds(events, 'target')).toMatchObject([{ controller: 0 }]);
    expect(t.sc.find('Test Idol').zone).toBe('graveyard');
    expect(t.sc.find('Test Relic').zone).toBe('battlefield');
  });

  it('with one legal target nobody is asked; with none the ability is removed from the stack', () => {
    const one = playTable({ hands: [[smith], []], battlefield: [[], [relic]] });
    one.cast(0, 'Test Smasher');
    expect(one.asked.filter((p) => p.body.k === 'targets')).toHaveLength(0);
    expect(one.sc.find('Test Relic').zone).toBe('graveyard');
    const none = playTable({ hands: [[smith], []] });
    const events = none.cast(0, 'Test Smasher');
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(kinds(events, 'resolve')).toHaveLength(1);   // the creature spell only
    expect(none.sc.state.zones.stack).toStrictEqual([]);
  });

  it('"up to two target creatures": none, one or two may be chosen', () => {
    const volley = written('Test Volley', 'Instant', '{1}{B}', 'Destroy up to two target creatures.');
    expect(readings(volley)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[volley], []], battlefield: [[], [bear, ogre, vanilla('Test Cub', '1/1')]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Volley'), face: 'front' });
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(prompt.body.k === 'targets' && prompt.body.reqs[0]).toMatchObject({ min: 0, max: 2 });
    t.settle(aimAt(['Test Bear', 'Test Ogre']));
    expect(['Test Bear', 'Test Ogre', 'Test Cub'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
    // None at all is a legal choice too, and then nothing fizzles.
    const none = playTable({ hands: [[volley], []], battlefield: [[], [bear]] });
    none.cast(0, 'Test Volley', aimAt([]));
    expect(none.sc.find('Test Bear').zone).toBe('battlefield');
    expect(none.sc.find('Test Volley').zone).toBe('graveyard');
  });
});

describe('keywords in combat (CR 702)', () => {
  const black = (name: string, pt: string, text = '') => written(name, 'Creature — Shade', '{B}', text, { pt });
  it.each<[string, CardSpec, CardSpec[], string[]]>([
    ['fear: only artifact or black creatures block it (CR 702.36b)', black('Test Dread', '2/2', 'Fear'), [bear, black('Dark Guard', '1/1'), written('Tin Guard', 'Artifact Creature — Golem', '{2}', '', { pt: '1/1' })], ['Dark Guard', 'Tin Guard']],
    ['intimidate: only artifact creatures or ones that share a colour (CR 702.13b)', black('Test Menace', '2/2', 'Intimidate'), [bear, black('Dark Guard', '1/1')], ['Dark Guard']],
    ['skulk: not by creatures with greater power (CR 702.118b)', withText('Test Sneak', '2/2', 'Skulk'), [ogre, bear], ['Test Bear']],
    ['shadow: only by creatures with shadow (CR 702.28b)', withText('Test Shade', '2/2', 'Shadow'), [bear, withText('Other Shade', '1/1', 'Shadow')], ['Other Shade']],
    ['horsemanship: only by creatures with horsemanship (CR 702.31b)', withText('Test Rider', '2/2', 'Horsemanship'), [bear, withText('Other Rider', '1/1', 'Horsemanship')], ['Other Rider']],
    ["can't be blocked: by nothing", withText('Test Slip', '2/2', "Test Slip can't be blocked."), [bear], []],
  ])('%s', (_name, attacker, defenders, able) => {
    const t = playTable({ battlefield: [[attacker], defenders] });
    const offered = blockChoices(t, [[attacker.card.name, 1]]);
    expect(Object.keys(offered).sort()).toStrictEqual([...able].sort());
  });

  it('shadow works both ways: a creature with shadow cannot block one without', () => {
    const t = playTable({ battlefield: [[bear], [withText('Other Shade', '1/1', 'Shadow')]] });
    expect(blockChoices(t, [['Test Bear', 1]])).toStrictEqual({});
  });

  it('infect: poison to players, -1/-1 counters to creatures (CR 702.90b-c)', () => {
    const t = playTable({ battlefield: [[withText('Test Blight', '2/2', 'Infect'), withText('Other Blight', '1/1', 'Infect')], [ogre]] });
    fight(t, [['Test Blight', 1], ['Other Blight', 1]], [['Test Ogre', 'Other Blight']]);
    expect(t.sc.state.players[1]).toMatchObject({ life: 40, poison: 2 });
    expect(t.sc.find('Test Ogre')).toMatchObject({ damage: 0, counters: { '-1/-1': 1 } });
  });

  it('wither: -1/-1 counters to creatures, ordinary damage to players (CR 702.80a)', () => {
    const t = playTable({ battlefield: [[withText('Test Rot', '2/2', 'Wither')], [ogre]] });
    fight(t, [['Test Rot', 1]], [['Test Ogre', 'Test Rot']]);
    expect(t.sc.find('Test Ogre')).toMatchObject({ damage: 0, counters: { '-1/-1': 2 } });
  });

  it('toxic 2: combat damage to a player also gives two poison counters (CR 702.164c)', () => {
    const t = playTable({ battlefield: [[withText('Test Viper', '1/1', 'Toxic 2')], []] });
    fight(t, [['Test Viper', 1]]);
    expect(t.sc.state.players[1]).toMatchObject({ life: 39, poison: 2 });
  });

  it('exalted: a creature attacking alone gets +1/+1 for each instance (CR 702.83a)', () => {
    const t = playTable({ battlefield: [[bear, withText('Test Herald', '1/1', 'Exalted'), withText('Other Herald', '1/1', 'Exalted')], []] });
    fight(t, [['Test Bear', 1]]);
    expect(t.life(1)).toBe(36);
    const two = playTable({ battlefield: [[bear, withText('Test Herald', '1/1', 'Exalted')], []] });
    fight(two, [['Test Bear', 1], ['Test Herald', 1]]);
    expect(two.life(1)).toBe(37);
  });

  it("can't block, can't attack and attacks each combat if able are enforced (CR 508.1c-d, 509.1b)", () => {
    const coward = withText('Test Coward', '2/2', "Test Coward can't block.");
    const t = playTable({ battlefield: [[bear], [coward]] });
    expect(blockChoices(t, [['Test Bear', 1]])).toStrictEqual({});
    const rager = withText('Test Rager', '2/2', 'Test Rager attacks each combat if able.');
    const t2 = playTable({ battlefield: [[rager, bear], []] });
    t2.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const prompt = t2.sc.state.pending!.prompts[0]!;
    expect(prompt.body.k === 'attackers' && prompt.body.must).toStrictEqual([t2.sc.id('Test Rager')]);
    expect(t2.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: [] } })).toMatch(/attacks this combat if able/);
    // The default obeys the requirement.
    t2.d.answerDefault(0);
    expect(t2.sc.state.turn.combat?.attackers.map((x) => x.id)).toStrictEqual([t2.sc.id('Test Rager')]);
  });
});

describe('keywords that are abilities (CR 702.108, 702.93, 702.79, 702.29, 702.34, 702.8, 702.114)', () => {
  it('prowess: +1/+1 until end of turn for each noncreature spell its controller casts', () => {
    const t = playTable({ hands: [[grow, bear], []], battlefield: [[withText('Test Monk', '1/1', 'Prowess')], []] });
    t.cast(0, 'Test Bear');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Monk')).power).toBe(1);
    t.cast(0, 'Test Growth', aimAt(['Test Monk']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Monk'))).toMatchObject({ power: 5, toughness: 5 });
  });

  it('undying: it returns with a +1/+1 counter, once (CR 702.93a)', () => {
    const t = playTable({ hands: [[bolt, bolt], []].map((h, i) => (i === 0 ? [bolt, { ...bolt, card: { ...bolt.card, name: 'Other Bolt' } }] : h)) as CardSpec[][], battlefield: [[], [withText('Test Revenant', '2/2', 'Undying')]] });
    t.cast(0, 'Test Bolt');
    expect(t.sc.find('Test Revenant')).toMatchObject({ zone: 'battlefield', controller: 1, counters: { '+1/+1': 1 } });
    t.cast(0, 'Other Bolt');
    expect(t.sc.find('Test Revenant').zone).toBe('graveyard');
  });

  it('persist: it returns with a -1/-1 counter, once (CR 702.79a)', () => {
    const t = playTable({ hands: [[bolt, { ...bolt, card: { ...bolt.card, name: 'Other Bolt' } }], []], battlefield: [[], [withText('Test Lingerer', '3/3', 'Persist')]] });
    t.cast(0, 'Test Bolt');
    expect(t.sc.find('Test Lingerer')).toMatchObject({ zone: 'battlefield', counters: { '-1/-1': 1 } });
    t.cast(0, 'Other Bolt');
    expect(t.sc.find('Test Lingerer').zone).toBe('graveyard');
  });

  it('cycling: pay and discard it from hand to draw a card (CR 702.29a)', () => {
    const cycler = withText('Test Drifter', '3/3', 'Cycling {2}', '{4}{U}');
    const t = playTable({ hands: [[cycler], []], libraries: [[bear], []] });
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Drifter'));
    const index = d.abilities.findIndex((x) => x.ir.kind === 'activated');
    expect(index).toBeGreaterThanOrEqual(0);
    t.activate(0, 'Test Drifter', index);
    expect(t.sc.find('Test Drifter').zone).toBe('graveyard');
    expect(t.names(t.hand(0))).toStrictEqual(['Test Bear']);
  });

  it('flashback: cast from the graveyard for the flashback cost, then exiled (CR 702.34a)', () => {
    const spark = written('Test Spark', 'Sorcery', '{R}', 'Test Spark deals 2 damage to any target.\nFlashback {2}{R}');
    expect(readings(spark)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ graveyards: [[spark], []], pools: ['RRR', ''] });
    t.cast(0, 'Test Spark', aimAt([1]));
    expect(t.life(1)).toBe(38);
    expect(t.sc.find('Test Spark').zone).toBe('exile');
    expect(t.sc.state.players[0]?.pool).toHaveLength(0);
  });

  it('flash: a creature with flash is cast on an opponent\'s turn (CR 702.8a)', () => {
    const t = playTable({ hands: [[], [withText('Test Ambusher', '3/3', 'Flash'), bear]] });
    t.d.pass(0);
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Test Bear'), face: 'front' })).toBeTypeOf('string');
    t.cast(1, 'Test Ambusher');
    expect(t.sc.find('Test Ambusher').zone).toBe('battlefield');
  });

  it('devoid: the card is colourless whatever its cost (CR 702.114a)', () => {
    const t = playTable({ battlefield: [[withText('Test Husk', '2/2', 'Devoid', '{1}{R}')], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Husk')).colors).toStrictEqual([]);
  });
});

describe('partner (CR 702.124)', () => {
  it('two commanders with partner start in the command zone; the deck check accepts them', () => {
    const one = { ...written('Test Captain', 'Legendary Creature — Human', '{1}{W}', 'Partner', { pt: '2/2' }), commander: true };
    const two = { ...written('Test Mate', 'Legendary Creature — Human', '{1}{U}', 'Partner', { pt: '2/2' }), commander: true };
    const solo = { ...written('Test Loner', 'Legendary Creature — Human', '{1}{B}', '', { pt: '2/2' }), commander: true };
    const filler = Array.from({ length: 98 }, () => basic('Plains'));
    const { lib, setup } = setupOf([[one, two, ...filler], [solo, ...filler, basic('Swamp')]]);
    const state = newGame(lib, setup, seedFrom([3]));
    expect(state.zones.command.filter((id) => state.objects[id]?.owner === 0)).toHaveLength(2);
    const warnings = checkDeck(lib, setup.decks[0]!);
    expect(warnings.filter((w) => /partner|commanders/.test(w))).toStrictEqual([]);
    const bad = checkDeck(lib, { ...setup.decks[0]!, commanders: [defKey(0, 'Test Captain'), defKey(0, 'Plains')] });
    expect(bad.some((w) => /cannot be a commander|cannot be commanders together/.test(w))).toBe(true);
    expect(placed(bear, {}).spec).toBe(bear);
  });
});

describe('equip (CR 702.6, 301.5)', () => {
  // Written without the Equipment subtype, as hand-made cards sometimes are.
  it('an Artifact with an equip ability and no Equipment subtype is played as an Equipment, and stays on', () => {
    const shoes = written('Test Boots', 'Artifact', '{2}', 'Equipped creature gets +1/+1.\nEquip {1}');
    expect(readings(shoes)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ battlefield: [[shoes, bear], []] });
    const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Boots')).abilities.findIndex((a) => a.ir.kind === 'activated');
    const events = t.activate(0, 'Test Boots', equip, aimAt(['Test Bear']));
    expect(t.sc.find('Test Boots').attachedTo).toStrictEqual({ obj: t.sc.id('Test Bear') });
    expect(kinds(events, 'attach')).toHaveLength(1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Boots')).subtypes).toContain('Equipment');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear')).power).toBe(3);
  });
});
