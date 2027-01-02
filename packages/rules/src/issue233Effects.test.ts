// What effects do with the choices made for them: findings put off from a review of the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameEvent } from './events.js';
import { waitingOn } from './engine.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, countersOf, pick, playTable, playedWhole, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, placed, token } from './testing/scenario.js';

const spell = (text: string, name = 'Test Spell'): CardSpec => readCard(name, 'Sorcery', '{0}', text);
const thing = (name: string, text: string, type = 'Artifact'): CardSpec => readCard(name, type, '{1}', text);

describe('damage that several effects would prevent (CR 615.5, 616.1)', () => {
  const ward = (kind: string): string => 'If damage would be dealt to ~, prevent that damage. Remove a ' + kind + ' counter from ~.';
  const ghost = (text: string): CardSpec => readCard('Test Ghost', 'Creature — Spirit', '{W}', text, '0/4');
  const bolt = spell('Test Spell deals 3 damage to target creature.');
  const hit = (text: string): PlayTable => {
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [placed(ghost(text), { counters: { '+1/+1': 2, charge: 2 } })]] });
    t.cast(0, 'Test Spell', aimAt(['Test Ghost']));
    return t;
  };
  it('only the one that did loses its counter', () => {
    const t = hit(ward('+1/+1') + '\n' + ward('charge'));
    expect([countersOf(t, 'Test Ghost') + countersOf(t, 'Test Ghost', 'charge'), t.sc.find('Test Ghost').damage]).toStrictEqual([3, 0]);
    expect(countersOf(hit(ward('charge')), 'Test Ghost', 'charge')).toBe(1);
  });
  it('one that gives life for the damage it prevents leaves nothing for the other', () => {
    const t = hit(ward('charge') + '\nIf noncombat damage would be dealt to ~, prevent that damage. You gain life equal to the damage prevented this way.');
    expect([t.life(1) - 40 > 0, countersOf(t, 'Test Ghost', 'charge')]).toStrictEqual([true, 2]);
  });
});

describe('the Oubliette: an artifact, a creature and a land are sacrificed together (CR 701.21a)', () => {
  const delve = spell('Venture into the dungeon.', 'Test Delve');
  const table = (mine: CardSpec[]): PlayTable => {
    const t = playTable({ hands: [[delve, creature('Test Waste', '{1}', 1, 1)], []], battlefield: [mine, []], libraries: [[basic('Forest')], []] });
    t.d.act(0, { t: 'fix', op: { op: 'dungeon', seat: 0, name: 'Tomb of Annihilation', room: 1 } });
    return t;
  };
  const go: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [Math.max(0, p.body.texts.findIndex((x) => x.startsWith('Oubliette')))] } : undefined);
  const ox = creature('Test Ox', '{1}', 2, 2);
  it('so each sees the others go', () => {
    const t = table([thing('Test Bell', 'Whenever a creature you control dies, you gain 1 life.'), ox, basic('Swamp')]);
    t.cast(0, 'Test Delve', go);
    expect([t.sc.state.zones.battlefield.length, t.hand(0).length, t.life(0)]).toStrictEqual([0, 0, 41]);
  });
  it('a different one for each: an artifact creature is not taken for the artifact where it is the only creature', () => {
    const t = table([thing('Test Cup', ''), thing('Test Golem', '', 'Artifact Creature — Golem'), basic('Swamp'), basic('Forest')]);
    t.cast(0, 'Test Delve', both(go, (p) => (p.body.k === 'chooseObjects' && t.names(p.body.from).includes('Swamp') ? pick('Swamp')(p, t) : undefined)));
    expect([countNamed(t, 'Test Cup'), countNamed(t, 'Test Golem'), t.sc.find('Swamp').zone, t.sc.find('Forest', { zone: 'battlefield' }).zone]).toStrictEqual([0, 0, 'graveyard', 'battlefield']);
  });
  it('what is not there is not missed', () => {
    const t = table([ox]);
    t.cast(0, 'Test Delve', go);
    expect(t.sc.state.zones.battlefield).toHaveLength(0);
  });
  it('one out of a stack for each kind it is', () => {
    const t = table([token('Test Servo', 1, 1)]);
    const servo = t.sc.find('Test Servo');
    servo.many = 9;
    servo.tokenDef!.values.types = ['artifact', 'creature'];
    t.cast(0, 'Test Delve', go);
    expect(t.sc.state.zones.battlefield.reduce((n, id) => n + (t.sc.state.objects[id]!.many ?? 1), 0)).toBe(7);
  });
});

it('an Aura found and put onto the battlefield under another player\'s control enters for that player (CR 303.4g)', () => {
  const veil = readCard('Test Veil', 'Enchantment — Aura', '{1}', 'Enchant creature you control\nEnchanted creature gets +1/+1.');
  const t = playTable({ hands: [[spell("Search your library for an Aura card, put it onto the battlefield under target player's control, then shuffle.")], []], battlefield: [[], [creature('Test Ox', '{1}', 2, 2)]], libraries: [[veil, basic('Forest')], []] });
  t.cast(0, 'Test Spell', both(aimAt([1]), pick('Test Veil')));
  expect([t.sc.find('Test Veil').zone, t.sc.find('Test Veil').attachedTo]).toStrictEqual(['battlefield', { obj: t.sc.id('Test Ox') }]);
});

it('spells of so much mana value together: a card that fits only prototyped is cast only so (CR 719.3a, 202.3)', () => {
  const text = 'You may cast up to two instant and/or sorcery spells with total mana value 6 or less from your graveyard and/or hand without paying their mana costs. If those spells would be put into your graveyard, exile them instead. Exile ~.';
  const card = spell(text);
  const any: CardSpec = { ...card, extra: JSON.parse(JSON.stringify(card.extra).replaceAll('"types":["instant","sorcery"]', '"types":["artifact"]')) as CardSpec['extra'] };
  expect(JSON.stringify(any.extra)).toContain('"types":["artifact"]');
  const golem = written('Test Golem', 'Artifact Creature — Golem', '{9}', 'Prototype {1}{G} — 3/2', { pt: '6/5' });
  const t = playTable({ hands: [[any, golem], []], battlefield: [[], []] });
  const ways: string[] = [];
  t.cast(0, 'Test Spell', (p) => { if (p.body.k === 'modes') ways.push(...p.body.texts); return p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === 'Test Golem').slice(0, 1) } : undefined; });
  expect([ways.filter((x) => !/rototype/.test(x)), chars(t.sc.state, t.sc.lib, t.sc.id('Test Golem')).power]).toStrictEqual([[], 3]);
});

describe('each player chooses (CR 101.4)', () => {
  const call = spell("Each player chooses a color. Then exile each permanent unless it's colorless or it's only the color its controller chose.");
  const being = (name: string, cost: string): CardSpec => creature(name, cost, 2, 2);
  const field = [[being('Test Ruby', '{R}')], [being('Test Leaf', '{G}')], [being('Test Wave', '{U}')]];
  const colors = ['R', 'G', 'U'] as const;
  const begin = (): PlayTable => { const t = playTable({ players: 3, hands: [[call], [], []], battlefield: field }); t.d.act(0, { t: 'cast', obj: t.sc.id('Test Spell'), face: 'front' }); while (!t.sc.state.pending?.prompts.some((p) => p.body.k === 'chooseColor')) t.d.act(waitingOn(t.sc.state)[0]!.seat, t.sc.state.pending ? { t: 'answer', prompt: t.sc.state.pending.prompts[0]!.id, answer: t.sc.state.pending.prompts[0]!.default! } : { t: 'pass' }); return t; };
  const say = (t: PlayTable, seat: number): readonly GameEvent[] => {
    const p = t.sc.state.pending!.prompts.find((x) => x.seat === seat)!;
    return t.d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'chooseColor', color: colors[seat]! } }).events;
  };
  it('the next player is asked once the choice before is told', () => {
    const t = begin();
    expect(t.sc.state.pending!.prompts.map((p) => p.seat)).toStrictEqual([0]);
    expect(say(t, 0).some((e) => e.e.k === 'choice')).toBe(true);
    expect(t.sc.state.pending!.prompts.map((p) => p.seat)).toStrictEqual([1]);
  });
  it('one who leaves does not shift the choices of the others', () => {
    const t = begin();
    say(t, 0); say(t, 1);
    t.d.act(1, { t: 'concede' });
    say(t, 2);
    t.settle();
    expect([countNamed(t, 'Test Ruby'), countNamed(t, 'Test Wave')]).toStrictEqual([1, 1]);
  });
  it('one who leaves while asked chose nothing, and the next is asked', () => {
    const t = begin();
    say(t, 0);
    t.d.act(1, { t: 'concede' });
    say(t, 2);
    t.settle();
    expect([countNamed(t, 'Test Ruby'), countNamed(t, 'Test Wave')]).toStrictEqual([1, 1]);
  });
});

it('dice that were rolled stay as they fell when the question about them is asked again (CR 706.2)', () => {
  for (let seed = 1; seed < 6; seed++) {
    const t = playTable({ seed, hands: [[spell('Roll two d8 and choose one result. You gain life equal to that result.')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Spell'), face: 'front' });
    while (t.sc.state.pending?.prompts[0]?.body.k !== 'modes' && t.sc.state.zones.stack.length > 0) t.d.act(waitingOn(t.sc.state)[0]!.seat, t.sc.state.pending ? { t: 'answer', prompt: t.sc.state.pending.prompts[0]!.id, answer: t.sc.state.pending.prompts[0]!.default! } : { t: 'pass' });
    const texts = (): unknown => { const b = t.sc.state.pending?.prompts[0]?.body; return b?.k === 'modes' ? b.texts : null; };
    const before = texts();
    if (before === null) continue;
    t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } });
    expect(texts()).toStrictEqual(before);
  }
});
