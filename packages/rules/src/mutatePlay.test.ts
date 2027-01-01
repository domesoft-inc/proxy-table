// Mutate and merged permanents (CR 702.140, 731), from card text to the table.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { ObjId, Seat } from './state.js';
import { invariants } from './state.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { applyFix } from './fix.js';
import { viewFor } from './view.js';
import { aimAt, both, countersOf, fight, playTable, readCard, readings, say, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { asCommander, basic } from './testing/scenario.js';

const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: 2 }, () => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i))), ...opts });
const mana = (t: PlayTable, letters: string, seat: Seat = 0): void => { t.d.act(seat, { t: 'fix', op: { op: 'addMana', seat, mana: [...letters] as never } }); };
/** Casts it for its mutate cost onto that creature, on top or underneath. */
const onto = (host: string, over: boolean): Chooser => both(
  (p) => (p.body.k === 'modes' && p.title === 'choosing how to cast a spell' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /mutate cost/.test(x))] } : undefined),
  (p, t) => (p.body.k === 'targets' && p.body.reqs[0]?.sameOwner && t.names(t.sc.state.zones.battlefield).includes(host) ? { k: 'targets', chosen: [[{ obj: t.sc.find(host).id }]] } : undefined),
  say(over),
);
const whole = (t: PlayTable, id: ObjId) => { const d = chars(t.sc.state, t.sc.lib, id); return [d.name, d.power, d.toughness, d.keywords.filter((k) => k !== 'mutate').sort().join(' ')]; };
const cardsIn = (t: PlayTable, zone: 'graveyard' | 'hand' | 'exile' | 'library' | 'command' | 'battlefield', seat: Seat = 0): string[] =>
  Object.values(t.sc.state.objects).filter((o) => o.zone === zone && o.owner === seat).map((o) => t.names([o.id])[0] as string).filter((n) => !/^Spare Wood/.test(n)).sort();
const sound = (t: PlayTable): void => expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);

const drake = readCard('Test Drake', 'Creature — Drake', '{4}{U}', 'Mutate {1}{U} (If you cast this spell for its mutate cost, put it over or under target non-Human creature you own. They mutate into the creature on top plus all abilities from under it.)\nFlying\nWhenever this creature mutates, you gain 3 life.', '2/5');
const cat = readCard('Test Cat', 'Creature — Cat', '{G}', 'Trample\nWhenever this creature mutates, put a +1/+1 counter on it.', '3/1');
const clerk = readCard('Test Clerk', 'Creature — Human', '{G}', '', '1/1');
const boar = readCard('Test Boar', 'Creature — Boar', '{G}', 'Mutate {G}\nVigilance', '1/1');
const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
const bounce = readCard('Test Bounce', 'Instant', '{U}', "Return target creature to its owner's hand.");
const blink = readCard('Test Blink', 'Instant', '{W}', "Exile target creature, then return it to the battlefield under its owner's control.");
const offered = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));

describe('Mutate (CR 702.140)', () => {
  it('on top it is the new creature with the abilities of both, and the same permanent as before', () => {
    const t = table({ battlefield: [[cat]], hands: [[drake]] });
    const id = t.sc.id('Test Cat');
    t.sc.state.objects[id]!.counters['+1/+1'] = 1;
    mana(t, 'UU');
    const events = t.cast(0, 'Test Drake', onto('Test Cat', true));
    // Both abilities see it mutate (CR 702.140d): a counter more, and 3 life.
    expect([whole(t, id), countersOf(t, 'Test Drake'), t.life(0)]).toStrictEqual([['Test Drake', 4, 7, 'flying trample'], 2, 43]);
    expect(cardsIn(t, 'battlefield')).toStrictEqual(['Test Drake']);
    expect(events.some((e) => e.e.k === 'zone' && e.e.to === 'battlefield')).toBe(false);
    sound(t);
  });
  it('underneath it leaves the creature as it was, with its abilities besides', () => {
    const t = table({ battlefield: [[cat]], hands: [[drake]] });
    mana(t, 'UU');
    t.cast(0, 'Test Drake', onto('Test Cat', false));
    expect([whole(t, t.sc.id('Test Cat')), t.life(0)]).toStrictEqual([['Test Cat', 4, 2, 'flying trample'], 43]);
    sound(t);
  });
  it('is offered for the mutate cost only with a non-Human creature of its owner to merge with', () => {
    const dear = readCard('Test Dear', 'Creature — Beast', '{40}', 'Mutate {G}', '9/9');
    for (const [mine, theirs, there] of [[[clerk], [cat], false], [[cat], [], true]] as const) {
      const t = table({ battlefield: [[...mine], [...theirs]], hands: [[dear]] });
      mana(t, 'G');
      expect(offered(t, 'Test Dear')).toBe(there);
    }
  });
  it('with its target gone it is a creature spell and enters (CR 702.140b)', () => {
    const t = table({ battlefield: [[cat]], hands: [[drake], [kill]] });
    mana(t, 'UU'); mana(t, 'B', 1);
    t.put(0, 'Test Drake', onto('Test Cat', true));
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Kill', aimAt(['Test Cat']));
    expect([cardsIn(t, 'battlefield'), cardsIn(t, 'graveyard'), t.life(0)]).toStrictEqual([['Test Drake'], ['Test Cat'], 40]);
    sound(t);
  });
  it('dies as one creature, and every card goes to the graveyard (CR 731.3)', () => {
    const mourner = readCard('Test Mourner', 'Creature — Human', '{G}', 'Whenever another creature dies, you gain 1 life.', '1/1');
    const t = table({ battlefield: [[cat, mourner]], hands: [[drake, boar, kill]] });
    mana(t, 'UUGB');
    t.cast(0, 'Test Drake', onto('Test Cat', true));
    t.cast(0, 'Test Boar', onto('Test Drake', false));
    expect([whole(t, t.sc.id('Test Drake')), t.life(0)]).toStrictEqual([['Test Drake', 4, 7, 'flying trample vigilance'], 46]);
    sound(t);
    t.cast(0, 'Test Kill', aimAt(['Test Drake']));
    expect([cardsIn(t, 'graveyard'), t.life(0)]).toStrictEqual([['Test Boar', 'Test Cat', 'Test Drake', 'Test Kill'], 47]);
    sound(t);
  });
  it('all cards go to the hand, or come back as creatures of their own', () => {
    const t = table({ battlefield: [[cat]], hands: [[drake, bounce, blink]] });
    mana(t, 'UUWU');
    t.cast(0, 'Test Drake', onto('Test Cat', true));
    t.cast(0, 'Test Blink', aimAt(['Test Drake']));
    expect([cardsIn(t, 'battlefield'), cardsIn(t, 'exile')]).toStrictEqual([['Test Cat', 'Test Drake'], []]);
    expect(whole(t, t.sc.id('Test Cat'))).toStrictEqual(['Test Cat', 3, 1, 'trample']);
    sound(t);
    const u = table({ battlefield: [[cat]], hands: [[drake, bounce]] });
    mana(u, 'UUU');
    u.cast(0, 'Test Drake', onto('Test Cat', false));
    u.cast(0, 'Test Bounce', aimAt(['Test Cat']));
    expect(cardsIn(u, 'hand')).toStrictEqual(['Test Cat', 'Test Drake']);
    sound(u);
  });
  it('what returns itself as it dies finds every card (CR 731.3c)', () => {
    const phoenix = readCard('Test Phoenix', 'Creature — Phoenix', '{R}', "When this creature dies, return it to its owner's hand.", '2/2');
    const t = table({ battlefield: [[phoenix]], hands: [[drake, kill]] });
    mana(t, 'UUB');
    t.cast(0, 'Test Drake', onto('Test Phoenix', true));
    t.cast(0, 'Test Kill', aimAt(['Test Drake']));
    expect([cardsIn(t, 'hand'), cardsIn(t, 'graveyard')]).toStrictEqual([['Test Drake', 'Test Phoenix'], ['Test Kill']]);
    sound(t);
  });
  it('a copy of it has the abilities of both, and a copy of the spell is part of it as a token', () => {
    const twin = readCard('Test Twin', 'Sorcery', '{U}', "Create a token that's a copy of target creature.");
    const echo = readCard('Test Echo', 'Instant', '{U}', 'Copy target spell. You may choose new targets for the copy.');
    const t = table({ battlefield: [[cat]], hands: [[drake, twin, echo, kill]] });
    mana(t, 'UUUUB');
    t.put(0, 'Test Drake', onto('Test Cat', true));
    const spell = t.sc.state.zones.stack[0] as ObjId;
    t.cast(0, 'Test Echo', both((p) => (p.body.k === 'targets' && p.for === t.sc.state.casting?.obj ? { k: 'targets', chosen: [[{ obj: spell }]] } : undefined), say(true)));
    const id = t.sc.state.zones.battlefield[0] as ObjId;
    expect([t.sc.state.zones.battlefield.length, t.sc.state.objects[id]?.pile?.length, t.life(0)]).toStrictEqual([1, 2, 49]);
    sound(t);
    t.cast(0, 'Test Twin', aimAt(['Test Drake']));
    const token = t.sc.state.zones.battlefield.find((x) => x !== id) as ObjId;
    expect([whole(t, token), t.sc.state.objects[token]?.pile]).toStrictEqual([['Test Drake', 2, 5, 'flying trample'], undefined]);
    t.cast(0, 'Test Kill', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    expect(cardsIn(t, 'graveyard')).toStrictEqual(['Test Cat', 'Test Drake', 'Test Echo', 'Test Kill', 'Test Twin']);
    sound(t);
  });
  it('a creature that attacked goes on attacking and is not summoning sick', () => {
    const t = table({ battlefield: [[cat]], hands: [[boar]] });
    mana(t, 'G');
    t.cast(0, 'Test Boar', onto('Test Cat', true));
    fight(t, [['Test Boar', 1]]);
    expect(t.life(1)).toBe(38);
  });
  it('the size a card gives itself does not reach the card on top', () => {
    const swarm = readCard('Test Swarm', 'Creature — Insect', '{G}', "Test Swarm's power and toughness are each equal to the number of cards in your hand.\nTrample", '*/*');
    const t = table({ battlefield: [[swarm]], hands: [[drake, kill, bounce]] });
    mana(t, 'UU');
    t.cast(0, 'Test Drake', onto('Test Swarm', true));
    expect(whole(t, t.sc.id('Test Drake'))).toStrictEqual(['Test Drake', 2, 5, 'flying trample']);
  });
});

describe('where the cards of a merged permanent go', () => {
  it('under a token the card goes to the graveyard, and the token ceases to exist', () => {
    const horn = readCard('Test Horn', 'Sorcery', '{G}', 'Create a 3/3 green Beast creature token.');
    const t = table({ hands: [[horn, boar, kill]] });
    mana(t, 'GGB');
    t.cast(0, 'Test Horn');
    const id = t.sc.state.zones.battlefield[0] as ObjId;
    const name = t.names([id])[0] as string;
    t.cast(0, 'Test Boar', onto(name, false));
    expect([whole(t, id), t.sc.state.objects[id]?.kind]).toStrictEqual([[name, 3, 3, 'vigilance'], 'token']);
    t.cast(0, 'Test Kill', aimAt([name]));
    expect([cardsIn(t, 'graveyard'), cardsIn(t, 'battlefield')]).toStrictEqual([['Test Boar', 'Test Horn', 'Test Kill'], []]);
    sound(t);
  });
  it('exiled until something leaves, all of them come back', () => {
    const jail = readCard('Test Jail', 'Enchantment', '{W}', 'When this enchantment enters, exile target creature an opponent controls until this enchantment leaves the battlefield.');
    const t = table({ battlefield: [[cat]], hands: [[drake], [jail]] });
    mana(t, 'UU');
    t.cast(0, 'Test Drake', onto('Test Cat', true));
    t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'main1', active: 1 } });
    mana(t, 'W', 1);
    t.cast(1, 'Test Jail', aimAt(['Test Drake']));
    expect([cardsIn(t, 'battlefield'), cardsIn(t, 'exile')]).toStrictEqual([[], ['Test Cat', 'Test Drake']]);
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Jail'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect([cardsIn(t, 'battlefield'), cardsIn(t, 'exile')]).toStrictEqual([['Test Cat', 'Test Drake'], []]);
    sound(t);
  });
  it('what sends a creature elsewhere instead sends every card there (CR 731.3d)', () => {
    const voided = readCard('Test Void', 'Enchantment', '{W}', 'If a creature would die, exile it instead.');
    const t = table({ battlefield: [[cat, voided]], hands: [[drake, kill]] });
    mana(t, 'UUB');
    t.cast(0, 'Test Drake', onto('Test Cat', true));
    t.cast(0, 'Test Kill', aimAt(['Test Drake']));
    expect(cardsIn(t, 'exile')).toStrictEqual(['Test Cat', 'Test Drake']);
    sound(t);
  });
  it('phased out it stays one permanent, and all leave the game with their owner', () => {
    const fade = readCard('Test Fade', 'Instant', '{U}', 'Target creature phases out.');
    const t = table({ players: 3, libraries: [[], [], []], battlefield: [[cat]], hands: [[drake, fade]] });
    mana(t, 'UUU');
    t.cast(0, 'Test Drake', onto('Test Cat', true));
    t.cast(0, 'Test Fade', aimAt(['Test Drake']));
    sound(t);
    t.d.act(0, { t: 'concede' });
    sound(t);
    expect(Object.values(t.sc.state.cards).filter((c) => c.owner === 0 && c.obj !== null)).toStrictEqual([]);
  });
});

describe('a merged commander (CR 903.3c, 903.9c)', () => {
  const lord = asCommander(readCard('Test Lord', 'Legendary Creature — Beast', '{G}', '', '4/4'));
  it('deals commander damage from underneath, and only its card goes to the command zone', () => {
    const t = table({ battlefield: [[lord]], hands: [[drake, bounce]] });
    const card = t.sc.find('Test Lord').card as string;
    mana(t, 'UUU');
    t.cast(0, 'Test Drake', onto('Test Lord', true));
    fight(t, [['Test Drake', 1]]);
    expect(t.sc.state.players[1]?.commanderDamage[card]).toBe(2);
    mana(t, 'U');
    t.cast(0, 'Test Bounce', both(aimAt(['Test Drake']), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: true } : undefined)));
    expect([cardsIn(t, 'hand'), cardsIn(t, 'command')]).toStrictEqual([['Test Drake'], ['Test Lord']]);
    sound(t);
  });
  it('on top it goes there alone too, and the other card where the permanent was going', () => {
    const t = table({ battlefield: [[lord]], hands: [[drake, bounce, kill]] });
    mana(t, 'UUU');
    t.cast(0, 'Test Drake', onto('Test Lord', false));
    t.cast(0, 'Test Bounce', both(aimAt(['Test Lord']), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: true } : undefined)));
    expect([cardsIn(t, 'hand'), cardsIn(t, 'command')]).toStrictEqual([['Test Drake', 'Test Kill'], ['Test Lord']]);
    sound(t);
  });
});

describe('what cards say of mutate', () => {
  it('reads the keyword with its cost, and leaves what it does not know', () => {
    expect(readings(boar)).toStrictEqual(['understood', 'understood']);
    for (const text of ['Mutate', 'Mutate {G} from your graveyard', 'Whenever this creature mutates onto a Cat, draw a card.', 'You may cast this card from your hand using its mutate ability.', 'Each creature spell you cast costs {1} less to cast if it mutates.']) {
      expect([text, readings(written('Test Unread', 'Creature — Beast', '{G}', text, { pt: '1/1' })).every((c) => c === 'understood')]).toStrictEqual([text, false]);
    }
  });
  const tally = readCard('Test Tally', 'Creature — Beast', '{4}{G}', 'Mutate {G}\nWhenever this creature mutates, tap up to X target creatures, where X is the number of times this creature has mutated.\nSacrifice this creature: It deals X damage to any target, where X is the number of times this creature has mutated.', '3/3');
  it('the number of times it has mutated counts every card that merged with it, also once it has left (CR 608.2h)', () => {
    const t = table({ battlefield: [[cat], [clerk, readCard('Test Ape', 'Creature — Ape', '{G}', '', '1/1')]], hands: [[tally, boar, kill]] });
    mana(t, 'GGB');
    t.cast(0, 'Test Tally', onto('Test Cat', true));
    const most: number[] = [];
    t.cast(0, 'Test Boar', both((p) => { if (p.body.k === 'targets' && !p.body.reqs[0]?.sameOwner) most.push(p.body.reqs[0]!.max); return undefined; }, onto('Test Tally', false)));
    expect([t.sc.find('Test Tally').mutated, most]).toStrictEqual([2, [2]]);
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Test Tally')).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Tally', at, aimAt([1]));
    expect(t.life(1)).toBe(38);
  });
  it('a card may be cast from the graveyard for its mutate cost and no other', () => {
    const lurker = readCard('Test Lurker', 'Creature — Beast', '{G}', 'Mutate {G}\nYou may cast this card from your graveyard using its mutate ability.', '6/6');
    const bare = table({ graveyards: [[lurker]] });
    mana(bare, 'GG');
    expect(offered(bare, 'Test Lurker')).toBe(false);
    const t = table({ battlefield: [[cat]], graveyards: [[lurker]] });
    mana(t, 'G');
    t.cast(0, 'Test Lurker', onto('Test Cat', true));
    expect([whole(t, t.sc.id('Test Lurker')), cardsIn(t, 'graveyard')]).toStrictEqual([['Test Lurker', 7, 7, 'trample'], []]);
  });
  it('spells with mutate cost less, whichever cost is paid', () => {
    const guide = readCard('Test Guide', 'Creature — Frog', '{G}', 'Each creature spell you cast costs {1} less to cast if it has mutate.', '1/1');
    const dear = readCard('Test Dear', 'Creature — Beast', '{40}', 'Mutate {1}{G}', '9/9');
    const t = table({ battlefield: [[guide]], hands: [[dear]] });
    mana(t, 'G');
    expect(offered(t, 'Test Dear')).toBe(true);
  });
});

describe('a merged permanent face down (CR 731.2e-g)', () => {
  const morph = readCard('Test Morph', 'Creature — Beast', '{G}', 'Morph {G}\nTrample', '5/5');
  const veil = readCard('Test Veil', 'Sorcery', '{G}', 'Turn target creature face down.');
  it('with a new card on top it is face up, and what lies face down under it is its controller\'s to know', () => {
    const t = table({ battlefield: [[morph]], hands: [[boar]] });
    mana(t, 'G');
    const id = t.sc.state.zones.battlefield[0] as ObjId;
    t.sc.state.objects[id]!.status.faceDown = true;
    t.cast(0, 'Test Boar', both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined), onto('Test Boar', true)));
    expect(whole(t, id)).toStrictEqual(['Test Boar', 1, 1, 'vigilance']);
    const under = (seat: Seat) => viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((o) => o.id === id)?.under?.map((u) => u?.name ?? null);
    expect([under(0), under(1)]).toStrictEqual([['Test Morph'], [null]]);
    // Its controller is told that it is face down: it gives the permanent nothing.
    expect(viewFor(t.sc.state, t.sc.lib, 0).battlefield.find((o) => o.id === id)?.under?.[0]).toMatchObject({ faceDown: true });
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Morph');
    sound(t);
  });
  it('turned face down it hides every card, and turned up it has all of them again', () => {
    expect(readings(veil)).toStrictEqual(['understood']);
    const t = table({ battlefield: [[morph]], hands: [[boar, veil]] });
    mana(t, 'GGG');
    t.cast(0, 'Test Boar', onto('Test Morph', true));
    const id = t.sc.id('Test Boar');
    t.cast(0, 'Test Veil', aimAt(['Test Boar']));
    expect(whole(t, id)).toStrictEqual(['', 2, 2, '']);
    expect(viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.id === id)).toMatchObject({ def: null, under: [null] });
    t.activate(0, 'Test Boar', chars(t.sc.state, t.sc.lib, id).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect(whole(t, id)).toStrictEqual(['Test Boar', 1, 1, 'morph trample vigilance']);
  });
});

describe('merging and taking apart by hand', () => {
  it('puts a card of the same owner on a permanent, and beside it again', () => {
    const t = table({ battlefield: [[cat], [clerk]], hands: [[drake]] });
    const id = t.sc.id('Test Cat');
    t.d.act(0, { t: 'fix', op: { op: 'merge', obj: t.sc.id('Test Drake'), onto: id, over: true } });
    expect([whole(t, id), cardsIn(t, 'hand')]).toStrictEqual([['Test Drake', 2, 5, 'flying trample'], []]);
    expect(viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.id === id)?.under?.map((u) => u?.name)).toStrictEqual(['Test Cat']);
    sound(t);
    t.d.act(1, { t: 'fix', op: { op: 'split', obj: id } });
    expect(cardsIn(t, 'battlefield')).toStrictEqual(['Test Cat', 'Test Drake']);
    expect(whole(t, id)).toStrictEqual(['Test Drake', 2, 5, 'flying']);
    sound(t);
    const refused = applyFix(t.sc.state, t.sc.lib, 0, { op: 'merge', obj: t.sc.id('Test Clerk'), onto: id, over: true });
    expect(refused).toMatchObject({ ok: false });
  });
});
