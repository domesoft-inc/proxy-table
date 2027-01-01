// Choosing again what a creature attacks (CR 508.7), the Ring (CR 701.54), villainous choices
// (CR 701.55), incubate and its double-faced token (CR 701.53, 111.10i), with invented cards.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { viewFor } from './view.js';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const C = 'Creature — Beast';
const beast = (name: string, text = '', pt = '2/2', type = C) => readCard(name, type, '{1}', text, pt);
const reading = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));
const mode = (n: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [n] } : undefined);
const texts = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []));

describe('choosing again what a creature attacks (CR 508.7)', () => {
  const post = readCard('Test Signal', 'Artifact', '{0}', 'Flash\nWhen this artifact enters during the declare attackers step, you may reselect which player or permanent target attacking creature is attacking.');
  const inAttack = (n: number, who = post, name = 'Test Signal', aim = ['Test Raider']) => {
    const t = playTable({ players: 3, battlefield: [[beast('Test Raider', 'Whenever this creature attacks, you gain 1 life.'), beast('Test Other')], [], []], hands: [[], [who], []] });
    advance(t, (s) => s.turn.step === 'declareAttackers' && s.turn.priority === 1 && !s.pending && s.zones.stack.length === 0,
      (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: ['Test Raider', 'Test Other'].map((x) => ({ id: t.sc.id(x), target: { player: 1 } })) } : undefined));
    t.cast(1, name, both(aimAt(aim), mode(n)));
    advance(t, (s) => s.turn.step === 'main2');
    return t;
  };
  it('sends it to another opponent of its controller, and it has not attacked again', () => {
    const t = inAttack(1);
    expect(texts(t)).toHaveLength(2);
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([41, 38, 38]);
  });
  it('the first answer leaves it as it is', () => {
    const t = inAttack(0);
    expect([t.life(1), t.life(2)]).toStrictEqual([36, 40]);
  });
  it('asks for each of two creatures', () => {
    const t = inAttack(1, readCard('Test Marshal', C, '{0}', 'Flash\nWhen this creature enters during the declare attackers step, choose up to two target attacking creatures. For each of them, you may reselect which player or permanent that creature is attacking.', '2/2'), 'Test Marshal', ['Test Raider', 'Test Other']);
    expect([t.life(1), t.life(2)]).toStrictEqual([40, 36]);
  });
  it('does nothing when it enters at another time', () => {
    const t = playTable({ hands: [[post], []] });
    t.cast(0, 'Test Signal');
    expect(t.asked.filter((p) => p.body.k === 'targets' || p.body.k === 'modes')).toHaveLength(0);
  });
  it('is not read of what does not attack, nor of another step', () => {
    expect(reading('When this creature enters, you may reselect which player or permanent target creature is attacking.')).not.toStrictEqual(['understood']);
    expect(reading('When this creature enters during the end step, draw a card.')).not.toStrictEqual(['understood']);
  });
});

describe('the Ring tempts you (CR 701.54)', () => {
  const lure = (n: number) => readCard('Test Lure ' + n, 'Sorcery', '{1}', 'The Ring tempts you.');
  const lures = [1, 2, 3, 4].map(lure);
  const table = (times: number, more: Parameters<typeof playTable>[0] = {}, bearer = 'Test Bearer') => {
    const t = playTable({ battlefield: [[beast('Test Bearer'), beast('Test Spare')], [beast('Test Wall', '', '3/3'), beast('Test Guard', '', '1/5')]], hands: [lures, []], libraries: [[basic('Forest', 'Top Card'), basic('Forest', 'Under Card')], []], ...more });
    for (let i = 1; i <= times; i++) t.cast(0, 'Test Lure ' + i, pick(bearer));
    return t;
  };
  const marked = (t: PlayTable) => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.designations?.includes('ringBearer')));
  it('once: the chosen creature is legendary and nothing with greater power blocks it', () => {
    const t = table(1);
    expect(marked(t)).toStrictEqual(['Test Bearer']);
    fight(t, [['Test Bearer', 1]], [['Test Guard', 'Test Bearer']]);
    expect(t.life(1)).toBe(40);
    const wall = table(1);
    expect(() => fight(wall, [['Test Bearer', 1]], [['Test Wall', 'Test Bearer']])).toThrow();
  });
  it('another choice moves the mark, and there is one emblem', () => {
    const t = table(1);
    t.cast(0, 'Test Lure 2', pick('Test Spare'));
    expect(marked(t)).toStrictEqual(['Test Spare']);
    expect(Object.values(t.sc.state.objects).filter((o) => o.kind === 'emblem')).toHaveLength(1);
  });
  it('twice: attacking draws, then discards', () => {
    const t = table(2);
    const before = t.hand(0).length;
    fight(t, [['Test Bearer', 1]]);
    expect([t.hand(0).length - before, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([0, 3]);
  });
  it('three times: what blocks it is sacrificed at end of combat by its controller', () => {
    const t = table(3);
    fight(t, [['Test Bearer', 1]], [['Test Guard', 'Test Bearer']]);
    expect([t.sc.find('Test Guard').zone, t.sc.find('Test Wall').zone]).toStrictEqual(['graveyard', 'battlefield']);
    const two = table(2);
    fight(two, [['Test Bearer', 1]], [['Test Guard', 'Test Bearer']]);
    expect(two.sc.find('Test Guard').zone).toBe('battlefield');
  });
  it('four times: combat damage to a player costs each opponent 3 life', () => {
    const t = table(4);
    fight(t, [['Test Bearer', 1]]);
    expect(t.life(1)).toBe(35);
    const three = table(3);
    fight(three, [['Test Bearer', 1]]);
    expect(three.life(1)).toBe(38);
  });
  it('ends when another player gains control of the bearer', () => {
    const t = table(1, { hands: [lures, [readCard('Test Theft', 'Instant', '{1}', 'Gain control of target creature.')]] });
    t.d.pass(0);
    t.cast(1, 'Test Theft', aimAt(['Test Bearer']));
    expect(marked(t)).toStrictEqual([]);
  });
  it('tempts a player with no creature, and is an event of its own', () => {
    const t = playTable({ battlefield: [[readCard('Test Diary', 'Artifact', '{1}', 'Whenever the Ring tempts you, you gain 2 life.')], []], hands: [[lure(1)], []] });
    t.cast(0, 'Test Lure 1');
    expect([t.life(0), t.sc.state.players[0]?.ring]).toStrictEqual([42, 1]);
  });
});

describe('a villainous choice (CR 701.55)', () => {
  const plot = readCard('Test Plot', 'Sorcery', '{1}', 'Each opponent faces a villainous choice — They sacrifice a creature of their choice, or they lose 2 life and you draw a card.');
  const table = () => playTable({ players: 3, battlefield: [[], [beast('First Pawn')], [beast('Second Pawn')]], hands: [[plot], [], []], libraries: [[basic('Forest'), basic('Forest'), basic('Forest')], [], []] });
  it('each of them answers for themself, in turn order', () => {
    const t = table();
    t.cast(0, 'Test Plot', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.seat === 1 ? 0 : 1] } : undefined));
    expect(t.asked.filter((p) => p.body.k === 'modes').map((p) => p.seat)).toStrictEqual([1, 2]);
    expect([countNamed(t, 'First Pawn'), countNamed(t, 'Second Pawn'), t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([0, 1, 40, 38, 1]);
  });
  it('is faced by the player a creature hit', () => {
    const t = playTable({ battlefield: [[beast('Test Schemer', 'Whenever this creature deals combat damage to a player, that player faces a villainous choice — They sacrifice a nontoken creature of their choice, or they lose 2 life and you draw two cards.')], []], libraries: [[basic('Forest'), basic('Forest'), basic('Forest')], []] });
    fight(t, [['Test Schemer', 1]], [], mode(1));
    expect([t.life(1), t.hand(0).length]).toStrictEqual([36, 2]);
  });
  it('the computer player with nothing to lose takes the option that costs nothing', () => {
    const t = playTable({ hands: [[plot], []], libraries: [[basic('Forest')], []] });
    t.put(0, 'Test Plot');
    t.d.pass(0); t.d.pass(1);
    const prompt = t.sc.state.pending?.prompts[0];
    expect([prompt?.seat, prompt?.body.k]).toStrictEqual([1, 'modes']);
    const said = decide(viewFor(t.sc.state, t.sc.lib, 1), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 });
    expect(said).toMatchObject({ t: 'answer', answer: { k: 'modes', modes: [0] } });
  });
  it('is not read when an option is not', () => {
    expect(reading('That player faces a villainous choice — They juggle, or they lose 2 life.', 'Sorcery')).not.toStrictEqual(['understood']);
    expect(reading('Each opponent faces a villainous choice — They lose 2 life.', 'Sorcery')).not.toStrictEqual(['understood']);
  });
});

describe('incubate (CR 701.53)', () => {
  const shark = beast('Test Hatcher', 'Whenever you cast a noncreature spell, incubate X, where X is that spell\'s mana value.');
  const spell = readCard('Test Note', 'Sorcery', '{3}', 'You gain 1 life.');
  it('makes an Incubator with that many counters, which turns into a 0/0 creature that keeps them', () => {
    const t = playTable({ battlefield: [[shark], []], hands: [[spell], []] });
    t.cast(0, 'Test Note');
    const id = t.sc.id('Incubator');
    expect([countersOf(t, 'Incubator'), chars(t.sc.state, t.sc.lib, id).types]).toStrictEqual([3, ['artifact']]);
    t.activate(0, 'Incubator', 0);
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.name, d.types, d.power, d.toughness, d.abilities.length]).toStrictEqual(['Phyrexian Token', ['artifact', 'creature'], 3, 3, 0]);
  });
  it('a copy of the token has both faces (CR 707.8a)', () => {
    const twin = readCard('Test Twin', 'Sorcery', '{1}', 'Create a token that\'s a copy of target artifact you control.');
    const t = playTable({ battlefield: [[shark], []], hands: [[spell, twin], []] });
    t.cast(0, 'Test Note');
    t.cast(0, 'Test Twin', aimAt(['Incubator']));
    const made = t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.tokenDef?.back);
    expect(made).toHaveLength(3);   // the copy's own spell was noncreature too
  });
});
