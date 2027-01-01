// "It" of an instruction of several steps: the thing spoken of before, whatever was chosen, discarded or made since (CR 608.2c).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, pick, playTable, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const spell = (text: string, type = 'Instant') => readCard('Test Spell', type, '{0}', text);
const deck = () => Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const ox = creature('Ox', '{1}', 2, 9);
const elk = creature('Elk', '{1}', 2, 9);
const unread = (text: string, type = 'Instant'): boolean => !readings(written('Test Spell', type, '{1}', text, type === 'Creature' ? { pt: '2/2' } : {})).every((c) => c === 'understood');

describe('counters gathered onto "it" (CR 122.5)', () => {
  it('go to the creature spoken of before', () => {
    const t = playedWhole({ battlefield: [[ox, placed(elk, { counters: { '+1/+1': 3 } })], []], hands: [[spell('Put a +1/+1 counter on target creature. Move all +1/+1 counters from all creatures onto it.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect([countersOf(t, 'Ox'), countersOf(t, 'Elk')]).toStrictEqual([4, 0]);
  });
  it('go to what entered, also from the permanent that says so', () => {
    const hub = readCard('Hub', 'Artifact Creature — Test', '{1}', 'Whenever another creature enters, move all +1/+1 counters from other creatures onto it.', '1/1');
    const t = playedWhole({ battlefield: [[placed(hub, { counters: { '+1/+1': 2 } })], []], hands: [[ox], []] });
    t.cast(0, 'Ox');
    expect([countersOf(t, 'Ox'), countersOf(t, 'Hub')]).toStrictEqual([2, 0]);
  });
  it('are left to the players where nothing was spoken of', () => { expect(unread('{1}: Move all +1/+1 counters from all creatures onto it.', 'Creature')).toBe(true); });
});

describe('"you may have it deal 2 damage to another creature you control"', () => {
  const words = 'you may have it deal 2 damage to another creature you control.';
  const pyre = readCard('Pyre', 'Artifact Creature — Test', '{1}', 'Whenever a creature enters, ' + words, '1/9');
  it('is dealt by the creature that entered, and not to it', () => {
    const t = playedWhole({ battlefield: [[pyre, elk], [creature('Foe', '{1}', 1, 1)]], hands: [[readCard('Ox', 'Creature — Test', '{1}', 'Deathtouch', '2/9')], []] });
    let offered: string[] = [];
    t.cast(0, 'Ox', both(say(true), (p) => { if (p.body.k === 'chooseObjects') offered = t.names(p.body.from).sort(); return undefined; }, pick('Pyre')));
    expect([t.sc.find('Pyre').zone, offered]).toStrictEqual(['graveyard', ['Elk', 'Pyre']]);
  });
  it('is dealt by a target spoken of before', () => {
    const t = playedWhole({ battlefield: [[readCard('Ox', 'Creature — Test', '{1}', 'Deathtouch', '2/9'), elk], []], hands: [[spell('Untap target creature. You may have it deal 2 damage to another creature you control.')], []] });
    t.cast(0, 'Test Spell', both(aimAt(['Ox']), say(true), pick('Elk')));
    expect([t.sc.find('Ox').zone, t.sc.find('Elk').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('is dealt by what has left since, as it last was (CR 608.2h)', () => {
    const imp = readCard('Imp', 'Creature — Test', '{1}', 'Deathtouch\nWhen Imp enters, ' + words, '1/1');
    const t = playedWhole({ battlefield: [[elk, ox], []], hands: [[imp, spell('Destroy target creature.')], []] });
    t.put(0, 'Imp');
    t.d.pass(0); t.d.pass(1);
    t.cast(0, 'Test Spell', both(aimAt(['Imp']), say(true), pick('Elk')));
    expect([t.sc.find('Imp').zone, t.sc.find('Elk').zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
  it('is not read where nobody was spoken of', () => { expect(unread('You may have it deal 2 damage to another creature you control.')).toBe(true); });
});

describe('"for each card discarded this way, put two +1/+1 counters on it"', () => {
  const words = 'iscard any number of cards. For each card discarded this way, put two +1/+1 counters on it.';
  const all = (p: Parameters<ReturnType<typeof pick>>[0]) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects' as const, objs: p.body.from } : undefined);
  it.each([1, 0])('is the target, with %i cards in hand', (n) => {
    const t = playedWhole({ battlefield: [[ox], []], hands: [[spell('Target creature gains trample until end of turn. D' + words), ...Array.from({ length: n }, () => basic('Forest'))], []] });
    t.cast(0, 'Test Spell', both(aimAt(['Ox']), all));
    expect([countersOf(t, 'Ox'), t.hand(0).length]).toStrictEqual([2 * n, 0]);
  });
  it('is the creature that entered', () => {
    const den = readCard('Den', 'Enchantment', '{1}', 'Whenever a creature enters, d' + words);
    const t = playedWhole({ battlefield: [[den], []], hands: [[ox, elk, elk], []] });
    t.cast(0, 'Ox', all);
    expect([countersOf(t, 'Ox'), t.hand(0).length]).toStrictEqual([4, 0]);
  });
});

it('incubating twice for "its mana value" is the same number both times (CR 608.2h)', () => {
  const t = playedWhole({ battlefield: [[], [creature('Bear', '{3}{G}', 4, 4)]], hands: [[spell('Exile target creature. Incubate X twice, where X is its mana value.')], []] });
  t.cast(0, 'Test Spell', aimAt(['Bear']));
  expect(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]?.counters['+1/+1'] ?? 0)).toStrictEqual([4, 4]);
});

describe('"each of them" of several', () => {
  it('is not read where each fights: the instruction has one creature (CR 701.14a)', () => {
    expect(unread('Choose any number of target creatures you control. Each of them fights target creature an opponent controls.', 'Sorcery')).toBe(true);
  });
  it('still is all of them where one thing is done to all', () => {
    const t = playTable({ battlefield: [[ox, elk], []], libraries: [deck(), deck()], hands: [[spell('Choose any number of target creatures you control. Put a +1/+1 counter on each of them.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox', 'Elk']));
    expect([countersOf(t, 'Ox'), countersOf(t, 'Elk')]).toStrictEqual([1, 1]);
  });
});
