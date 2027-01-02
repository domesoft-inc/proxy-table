// What a player does on their own turn with what is theirs: creatures chosen and paid for one by one, a card put onto the battlefield or
// cast, hands exiled until the end step, and the mana cost of a permanent as the price of keeping it (CR 118.12, 202.1, 406.3, 601.2d).
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const fish = creature('Test Fish', '{U}', 1, 1);
const gift = readCard('Test Gift', 'Sorcery', '{5}', 'You gain 4 life.');
const box = (text: string, type = 'Artifact', size = '3/3') => readCard('Test Box', type, '{1}', text, type.includes('Creature') ? size : undefined);
const TAX = "Blue creatures don't untap during their controllers' untap steps.\nAt the beginning of each player's upkeep, that player may choose any number of tapped blue creatures they control and pay {1} for each creature chosen this way. If the player does, untap those creatures.";
const JAR = '{T}, Sacrifice this artifact: Each player exiles all cards from their hand face down and draws seven cards. At the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way.';
const GATE = "At the beginning of each player's upkeep, that player reveals the top card of their library. If it's an artifact, creature, enchantment, or land card, the player may put it onto the battlefield.";
const MACHINE = "At the beginning of each player's draw step, that player exiles the top card of their library. If it's a land card, the player puts it onto the battlefield. Otherwise, the player casts it without paying its mana cost if able.";
const WILD = "At the beginning of each player's upkeep, that player reveals a card at random from their hand. If it's a land card, the player puts it onto the battlefield. Otherwise, the player casts it without paying its mana cost if able.";
const HAULER = 'When this creature enters, for each kind of counter on target permanent, put another counter of that kind on it or remove one from it.';
const DEMON = 'When this creature dies, it deals damage equal to its power divided as you choose among any number of targets.';
const FLUX = 'Enchant creature\nEnchanted creature has "At the beginning of your upkeep, sacrifice this creature unless you pay its mana cost."';

describe('read', () => {
  it.each([
    ['Enchantment', TAX], ['Artifact', JAR], ['Artifact', GATE], ['Artifact', MACHINE], ['Enchantment', WILD], ['Creature — Test', HAULER], ['Creature — Test', DEMON], ['Enchantment — Aura', FLUX],
    ['Enchantment', TAX.replace('blue creatures', 'creatures without flying').replace('{1}', '{U}')],
    ['Creature — Test', '{T}: This creature deals damage equal to its power divided as you choose among any number of target creatures.'],
    ['Enchantment — Aura', 'Enchant permanent\nAs long as enchanted permanent is red or green, it has "At the beginning of your upkeep, sacrifice this permanent unless you pay its mana cost."'],
  ])('%s: %s', (type, text) => expect(readings(written('Test Box', type, '{1}', text, type.includes('Creature') ? { pt: '3/3' } : {})).every((c) => c === 'understood')).toBe(true));
});

const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const until = (t: PlayTable, seat: number, step: string): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.active === seat && s.turn.step === step); };

describe('played', () => {
  it('each creature chosen is paid for, and only those are untapped', () => {
    const t = playedWhole({ battlefield: [[box(TAX, 'Enchantment')], [fish, creature('Test Crab', '{U}', 1, 1), creature('Test Newt', '{U}', 1, 1), basic('Island'), basic('Island')]], hands: [[], []], libraries: [[ant, ant, ant], [ant, ant, ant]] });
    for (const n of ['Test Fish', 'Test Crab', 'Test Newt']) t.sc.find(n).status.tapped = true;
    const asked: string[] = [];
    const n = t.sc.state.turn.number;
    advance(t, (s) => s.turn.number > n && s.turn.active === 1 && s.turn.step === 'draw', (p, table) => { asked.push(p.body.k); return p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : p.body.k === 'chooseObjects' ? pick('Test Fish', 'Test Crab')(p, table) : undefined; });
    expect(asked).toContain('chooseObjects');
    expect(['Test Fish', 'Test Crab', 'Test Newt'].map((c) => t.sc.find(c).status.tapped)).toStrictEqual([false, false, true]);
  });
  it('the hands come back, and what was drawn meanwhile is discarded', () => {
    const t = playedWhole({ battlefield: [[box(JAR)], []], hands: [[gift], [fish]], libraries: [Array.from({ length: 9 }, () => ant), Array.from({ length: 9 }, () => ant)] });
    t.activate(0, 'Test Box', 0);
    expect([t.hand(0).length, t.hand(1).length, t.sc.state.zones.exile.every((id) => t.sc.state.objects[id]?.status.faceDown)]).toStrictEqual([7, 7, true]);
    const n = t.sc.state.turn.number;
    advance(t, (s) => s.turn.number > n || (s.turn.step === 'end' && s.zones.stack.length === 0 && s.zones.exile.length === 0));
    expect([t.names(t.hand(0)), t.names(t.hand(1)), yard(t, 0).length, yard(t, 1).length, t.sc.state.zones.exile]).toStrictEqual([['Test Gift'], ['Test Fish'], 8, 7, []]);
  });
  it('a card of that player is put onto the battlefield or cast by them', () => {
    const t = playedWhole({ battlefield: [[box(MACHINE)], []], hands: [[], []], libraries: [[ant, ant, ant], [ant, gift, ant, ant]] });
    const life = t.life(1);
    until(t, 1, 'main1');
    expect([t.life(1), yard(t, 1)]).toStrictEqual([life + 4, ['Test Gift']]);
    const u = playedWhole({ battlefield: [[box(WILD, 'Enchantment')], []], hands: [[], [ant]], libraries: [[ant, ant, ant], [gift, ant, ant]] });
    until(u, 1, 'main1');
    expect(u.sc.state.zones.battlefield.filter((id) => u.sc.state.objects[id]?.controller === 1).map((id) => u.names([id])[0])).toStrictEqual(['Test Ant']);
  });
  it('one kind gets one more and another loses one', () => {
    const t = playedWhole({ battlefield: [[ant], []], hands: [[box(HAULER, 'Creature — Test')], []], libraries: [[fish], [fish]] });
    const it_ = t.sc.state.zones.battlefield[0] as string;
    Object.assign(t.sc.state.objects[it_]!.counters, { '+1/+1': 2, shield: 1 });
    t.cast(0, 'Test Box', both(aimAt(['Test Ant']), (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => x.includes('shield'))] } : undefined)));
    expect([t.sc.state.objects[it_]!.counters['+1/+1'], t.sc.state.objects[it_]!.counters.shield ?? 0]).toStrictEqual([3, 0]);
  });
  it('its power is divided as it dies', () => {
    const t = playedWhole({ battlefield: [[box(DEMON, 'Creature — Test')], [fish]], hands: [[readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.')], []], libraries: [[ant], [ant]] });
    const life = t.life(1);
    t.cast(0, 'Test Kill', (p, table) => (p.body.k === 'targets' ? (t.sc.state.zones.battlefield.length === 2 ? aimAt(['Test Box'])(p, table) : aimAt(['Test Fish', 1])(p, table))
      : p.body.k === 'divide' ? { k: 'divide', amounts: [1, 2] } : undefined));
    expect([t.names(t.sc.state.zones.battlefield), life - t.life(1)]).toStrictEqual([[], 2]);
  });
  it('the enchanted creature is kept for its own mana cost', () => {
    for (const pays of [true, false]) {
      const t = playedWhole({ battlefield: [[box(FLUX, 'Enchantment — Aura'), basic('Island')], [fish, basic('Island')]], hands: [[], []], libraries: [[ant, ant, ant], [ant, ant, ant]] });
      const aura = t.sc.find('Test Box');
      aura.attachedTo = { obj: t.sc.id('Test Fish') };
      const turn = t.sc.state.turn.number;
      while (!(t.sc.state.turn.number > turn && t.sc.state.turn.step === 'upkeep')) t.d.pass(t.sc.state.turn.priority ?? 0);
      t.settle(say(pays));
      expect(t.names(t.sc.state.zones.battlefield).includes('Test Fish')).toBe(pays);
    }
  });
});
