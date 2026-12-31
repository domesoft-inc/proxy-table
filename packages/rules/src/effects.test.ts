// The executor (effects.ts): one case per instruction of the ability IR, driven through
// engine.apply with every module real. The cards are invented; their effects are given as IR
// here (the text-to-result pipeline is proven in text/pipeline.test.ts).
import { describe as logLine } from './log.js';
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import type { GameEvent } from './events.js';
import type { StepIR, TargetReq } from './ir.js';
import { keywordAbility } from './ir.js';
import { getObject, stackTop } from './state.js';
import { aimAt, both, pick, playTable, say, spellOf } from './testing/play.js';
import { artifact, asCommander, basic, commander, creature, instant, placed, sorcery, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const aCreature: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' };
const anyTarget: TargetReq = { what: 'any', min: 1, max: 1, text: 'any target' };
const aPlayer: TargetReq = { what: 'player', min: 1, max: 1, text: 'target player' };
const target = (i = 0, req: TargetReq = aCreature) => ({ t: 'target' as const, i, req });

const bear = creature('Test Bear', '{1}{G}', 2, 2, { subtypes: ['Bear'] });
const ogre = creature('Test Ogre', '{2}{R}', 4, 4);
const wall = creature('Test Wall', '{W}', 0, 5, { keywords: ['indestructible'] });
const a = creature('Card A', '{1}', 1, 1);
const b = creature('Card B', '{1}', 1, 1);
const c = creature('Card C', '{1}', 1, 1);
const forest = basic('Forest');

/** A sorcery that does these instructions. */
const rite = (steps: StepIR[], opts: { keywords?: Parameters<typeof keywordAbility>[0][]; conf?: 'understood' | 'partial' } = {}): CardSpec =>
  sorcery('Test Rite', '{1}', { abilities: [spellOf('Test Rite does things.', steps, opts.conf ?? 'understood'), ...(opts.keywords ?? []).map((k) => keywordAbility(k))] });

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);

describe('cards between zones (CR 121, 701.9, 701.13, 701.22, 701.25)', () => {
  it('draw: each named player draws that many', () => {
    const t = playTable({ hands: [[rite([{ op: 'draw', who: 'you', n: 2 }, { op: 'draw', who: 'eachOpponent', n: 1 }])], []], libraries: [[a, b, c], [a, b]] });
    t.cast(0, 'Test Rite');
    expect(t.names(t.hand(0))).toStrictEqual(['Card A', 'Card B']);
    expect(t.names(t.hand(1))).toStrictEqual(['Card A']);
    expect(t.asked.map((p) => p.body.k)).toStrictEqual(['pay']);
  });

  it('discard: the player chooses in private; a hand that is too small goes whole', () => {
    const t = playTable({ hands: [[rite([{ op: 'discard', who: 'eachPlayer', n: 2 }]), a, b, c], [a]] });
    t.cast(0, 'Test Rite', pick('Card C', 'Card A'));
    const discard = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(discard).toMatchObject({ seat: 0, private: true, body: { min: 2, max: 2 } });
    expect(t.names(t.hand(0))).toStrictEqual(['Card B']);
    expect(t.hand(1)).toStrictEqual([]);
    expect(t.sc.all('Card A').map((o) => o.zone)).toStrictEqual(['graveyard', 'graveyard']);
    expect(t.sc.find('Card C').zone).toBe('graveyard');
  });

  it('mill: from the top of the library to the graveyard', () => {
    const t = playTable({ hands: [[rite([{ op: 'mill', who: 'eachOpponent', n: 2 }])], []], libraries: [[], [a, b, c]] });
    const events = t.cast(0, 'Test Rite');
    expect(t.sc.find('Card A').zone).toBe('graveyard');
    expect(t.sc.find('Card B').zone).toBe('graveyard');
    expect(t.sc.find('Card C').zone).toBe('library');
    expect(kinds(events, 'zone').filter((e) => e.k === 'zone' && e.cause === 'mill')).toHaveLength(2);
  });

  it('scry: the chosen cards go to the bottom, the rest stay; only the player sees them', () => {
    const t = playTable({ hands: [[rite([{ op: 'scry', who: 'you', n: 2 }])], []], libraries: [[a, b, c], []] });
    const events = t.cast(0, 'Test Rite', pick('Card A'));
    const lib = t.sc.state.zones.library[0] ?? [];
    // The top is the last element.
    expect(t.names(lib)).toStrictEqual(['Card A', 'Card C', 'Card B']);
    const prompt = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(prompt).toMatchObject({ seat: 0, private: true });
    const reveal = events.find((ev) => ev.e.k === 'reveal');
    expect(reveal?.vis).toStrictEqual([0]);
    // The opponent's view names neither card.
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toMatch(/Card [ABC]/);
  });

  it('surveil: the chosen cards go to the graveyard', () => {
    const t = playTable({ hands: [[rite([{ op: 'surveil', who: 'you', n: 2 }])], []], libraries: [[a, b, c], []] });
    t.cast(0, 'Test Rite', pick('Card B'));
    expect(t.sc.find('Card B').zone).toBe('graveyard');
    expect(t.names(t.sc.state.zones.library[0] ?? [])).toStrictEqual(['Card C', 'Card A']);
  });

  it('search: only the searcher is shown the library; the card found is revealed, the library shuffled', () => {
    const t = playTable({
      hands: [[rite([{ op: 'search', who: 'you', filter: { types: ['land'] }, n: 1, to: 'hand', reveal: true }, { op: 'shuffle', who: 'you' }])], []],
      libraries: [[a, forest, b, c], []],
    });
    const events = t.cast(0, 'Test Rite', pick('Forest'));
    const prompt = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(prompt).toMatchObject({ seat: 0, private: true, body: { min: 0, max: 1 } });
    // Only the cards that fit are offered.
    expect(prompt?.body.k === 'chooseObjects' && prompt.body.from).toHaveLength(1);
    expect(t.names(t.hand(0))).toStrictEqual(['Forest']);
    expect(kinds(events, 'shuffle')).toHaveLength(1);
    expect(t.sc.state.zones.library[0]).toHaveLength(3);
    // Everyone learns the Forest as it is revealed; nobody but the searcher learned anything else, and the hand hides it again (CR 701.20a).
    const told = events.filter((ev) => ev.vis === 'public').map((ev) => logLine(t.sc.state, t.sc.lib, ev, ['A', 'B'])).join('\n');
    expect(told).toContain('Revealed to everyone: Forest.');
    expect(told).not.toMatch(/Card [ABC]/);
    const theirs = JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1));
    expect(theirs).not.toMatch(/Forest|Card [ABC]/);
    const looked = events.filter((ev) => ev.e.k === 'reveal' && ev.e.to !== 'all');
    expect(looked.map((ev) => ev.vis)).toStrictEqual([[0]]);
    // After the shuffle the library cards are new objects nobody has seen.
    for (const id of t.sc.state.zones.library[0] ?? []) expect(getObject(t.sc.state, id).revealedTo).toStrictEqual([]);
  });

  it('search onto the battlefield tapped; finding nothing still shuffles', () => {
    const t = playTable({ hands: [[rite([{ op: 'search', who: 'you', filter: { types: ['land'] }, n: 1, to: 'battlefield', tapped: true }])], []], libraries: [[a, forest], []] });
    const events = t.cast(0, 'Test Rite', pick('Forest'));
    expect(t.sc.find('Forest')).toMatchObject({ zone: 'battlefield', controller: 0, status: { tapped: true } });
    expect(kinds(events, 'shuffle')).toHaveLength(1);
    const none = playTable({ hands: [[rite([{ op: 'search', who: 'you', filter: { types: ['land'] }, n: 1, to: 'hand' }])], []], libraries: [[a, b], []] });
    expect(kinds(none.cast(0, 'Test Rite'), 'shuffle')).toHaveLength(1);
    expect(none.hand(0)).toStrictEqual([]);
  });

  it('look at the top cards and take one (dig); the rest go to the bottom', () => {
    const t = playTable({ hands: [[rite([{ op: 'dig', who: 'you', n: 3, take: 1, to: 'hand', rest: 'bottom' }])], []], libraries: [[a, b, c, forest], []] });
    // Then in which order the others go under (CR 401.4): as they are.
    t.cast(0, 'Test Rite', (p, x) => (p.body.k === 'chooseObjects' && p.body.min === 0 ? undefined : pick('Card B')(p, x)));
    expect(t.names(t.hand(0))).toStrictEqual(['Card B']);
    expect(t.names(t.sc.state.zones.library[0] ?? []).at(-1)).toBe('Forest');
    expect(t.sc.state.zones.library[0]).toHaveLength(3);
  });

  it('exile the top card and play it this turn (impulse)', () => {
    const t = playTable({ hands: [[rite([{ op: 'impulse', who: 'you', n: 1, dur: 'untilEOT' }])], []], libraries: [[bear], []] });
    t.cast(0, 'Test Rite');
    expect(t.sc.find('Test Bear').zone).toBe('exile');
    expect(t.sc.state.ruleEffects).toMatchObject([{ rule: 'mayPlay', controller: 0, duration: 'untilEOT' }]);
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
  });

  it('return to hand, to the battlefield, to the library', () => {
    const inYard: TargetReq = { what: 'object', filter: { types: ['creature'], zone: 'graveyard' }, min: 1, max: 1, text: 'target creature card in a graveyard' };
    const t = playTable({
      hands: [[rite([{ op: 'returnToHand', what: target(0) }, { op: 'move', what: target(1, inYard), to: 'battlefield', under: 'you', tapped: true }, { op: 'move', what: target(2), to: 'library', pos: 'top' }])], []],
      battlefield: [[bear], [ogre]], graveyards: [[], [wall]],
    });
    t.cast(0, 'Test Rite', aimAt(['Test Bear'], ['Test Wall'], ['Test Ogre']));
    expect(t.sc.find('Test Bear').zone).toBe('hand');
    expect(t.sc.find('Test Wall')).toMatchObject({ zone: 'battlefield', controller: 0, owner: 1, status: { tapped: true } });
    expect(t.names(t.sc.state.zones.library[1] ?? []).at(-1)).toBe('Test Ogre');
  });
});

describe('life, damage and counters (CR 119, 120, 122)', () => {
  it('gain and lose life', () => {
    const t = playTable({ players: 3, hands: [[rite([{ op: 'gainLife', who: 'you', n: 3 }, { op: 'loseLife', who: 'eachOpponent', n: 2 }])], [], []] });
    t.cast(0, 'Test Rite');
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([43, 38, 38]);
  });

  it('damage to any target, to each opponent, to each creature', () => {
    const t = playTable({
      players: 3, battlefield: [[bear], [ogre], []],
      hands: [[rite([{ op: 'damage', n: 3, to: target(0, anyTarget) }, { op: 'damage', n: 1, to: { t: 'player', p: 'eachOpponent' } }, { op: 'damage', n: 1, to: { t: 'each', filter: { types: ['creature'] } } }])], [], []],
    });
    t.cast(0, 'Test Rite', aimAt(['Test Ogre']));
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 39, 39]);
    // 3 + 1 on a 4/4: destroyed by state-based actions (CR 704.5g). 1 on the 2/2.
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect(t.sc.find('Test Bear')).toMatchObject({ zone: 'battlefield', damage: 1 });
  });

  it('lifelink and deathtouch count for damage from an effect (CR 702.15b, 702.2b)', () => {
    const t = playTable({ battlefield: [[], [ogre]], hands: [[rite([{ op: 'damage', n: 1, to: target() }, { op: 'damage', n: 2, to: { t: 'player', p: 'eachOpponent' } }], { keywords: ['lifelink', 'deathtouch'] })], []] });
    t.cast(0, 'Test Rite');
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect([t.life(0), t.life(1)]).toStrictEqual([43, 38]);
  });

  it('infect gives poison and -1/-1 counters instead (CR 702.90)', () => {
    const t = playTable({ battlefield: [[], [ogre]], hands: [[rite([{ op: 'damage', n: 1, to: target() }, { op: 'damage', n: 2, to: { t: 'player', p: 'eachOpponent' } }], { keywords: ['infect'] })], []] });
    t.cast(0, 'Test Rite');
    expect(t.sc.find('Test Ogre')).toMatchObject({ damage: 0, counters: { '-1/-1': 1 } });
    expect(t.sc.state.players[1]).toMatchObject({ life: 40, poison: 2 });
  });

  it('damage equal to a number worked out on resolution', () => {
    const t = playTable({ battlefield: [[bear, a, b], []], hands: [[rite([{ op: 'damage', n: { count: { types: ['creature'], controller: 'you' } }, to: { t: 'player', p: 'eachOpponent' } }])], []] });
    t.cast(0, 'Test Rite');
    expect(t.life(1)).toBe(37);
  });

  it('counters are put on and removed', () => {
    const t = playTable({ battlefield: [[placed(bear, { counters: { charge: 2 } })], []], hands: [[rite([{ op: 'counters', kind: '+1/+1', n: 2, on: target() }, { op: 'counters', kind: 'charge', n: 5, on: { t: 'it' }, remove: true }])], []] });
    t.cast(0, 'Test Rite');
    expect(t.sc.find('Test Bear').counters).toStrictEqual({ '+1/+1': 2 });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear'))).toMatchObject({ power: 4, toughness: 4 });
  });

  it('fight: each deals damage equal to its power to the other (CR 701.14a)', () => {
    const t = playTable({ battlefield: [[bear], [ogre]], hands: [[rite([{ op: 'fight', a: target(0), b: target(1) }])], []] });
    t.cast(0, 'Test Rite', aimAt(['Test Bear'], ['Test Ogre']));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Ogre')).toMatchObject({ zone: 'battlefield', damage: 2 });
  });
});

describe('permanents (CR 701.8, 701.21, 701.26, 111)', () => {
  it('destroy, with indestructible ignored (CR 702.12b); exile; sacrifice', () => {
    const t = playTable({
      battlefield: [[a], [bear, wall, ogre]],
      hands: [[rite([{ op: 'destroy', what: { t: 'each', filter: { types: ['creature'], controller: 'opponent', toughness: ['>=', 4] } } }, { op: 'exile', what: target(0) }, { op: 'sacrifice', what: { t: 'each', filter: { types: ['creature'], controller: 'you' } } }])], []],
    });
    t.cast(0, 'Test Rite', aimAt(['Test Bear']));
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect(t.sc.find('Test Wall').zone).toBe('battlefield');
    expect(t.sc.find('Test Bear').zone).toBe('exile');
    expect(t.sc.find('Card A').zone).toBe('graveyard');
  });

  it('each opponent sacrifices a creature of their choice; one with a single creature is not asked', () => {
    const t = playTable({ players: 3, battlefield: [[a], [bear, ogre], [b]], hands: [[rite([{ op: 'playerSacrifices', who: 'eachOpponent', filter: { types: ['creature'] }, n: 1 }])], [], []] });
    t.cast(0, 'Test Rite', pick('Test Ogre'));
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat)).toStrictEqual([1]);
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    expect(t.sc.find('Card B').zone).toBe('graveyard');
    expect(t.sc.find('Card A').zone).toBe('battlefield');
  });

  it('tap and untap', () => {
    const t = playTable({ battlefield: [[placed(bear, { tapped: true })], [ogre]], hands: [[rite([{ op: 'tap', what: target(0) }, { op: 'untap', what: target(1) }])], []] });
    t.cast(0, 'Test Rite', aimAt(['Test Ogre'], ['Test Bear']));
    expect(t.sc.find('Test Ogre').status.tapped).toBe(true);
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
  });

  it.each(['Treasure', 'Food', 'Clue', 'Blood', 'Map'])('creates the predefined %s token with its ability (CR 111.10)', (name) => {
    const t = playTable({ hands: [[rite([{ op: 'token', n: 2, spec: { predefined: name, colors: [], supertypes: [], types: [], subtypes: [], abilities: [] } }])], []] });
    t.cast(0, 'Test Rite');
    const made = t.sc.all(name);
    expect(made).toHaveLength(2);
    const d = chars(t.sc.state, t.sc.lib, made[0]!.id);
    expect(d).toMatchObject({ kind: 'token', types: ['artifact'], subtypes: [name], controller: 0 });
    expect(d.abilities.map((x) => x.ir.kind)).toStrictEqual(['activated']);
  });

  it('a Treasure is sacrificed for mana of any colour; a Clue draws a card', () => {
    const t = playTable({
      pools: ['WWWW', ''], libraries: [[a], []],
      hands: [[rite([{ op: 'token', n: 1, spec: { predefined: 'Treasure', colors: [], supertypes: [], types: [], subtypes: [], abilities: [] } }, { op: 'token', n: 1, spec: { predefined: 'Clue', colors: [], supertypes: [], types: [], subtypes: [], abilities: [] } }])], []],
    });
    t.cast(0, 'Test Rite');
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Treasure'), ability: 0, choice: 3 });
    expect(t.sc.all('Treasure')).toHaveLength(0);
    expect(t.sc.state.players[0]?.pool.map((m) => m.type)).toContain('R');
    t.activate(0, 'Clue', 0);
    expect(t.sc.all('Clue')).toHaveLength(0);
    expect(t.names(t.hand(0))).toStrictEqual(['Card A']);
  });

  it('creates tokens described by the effect, named after their subtypes (CR 111.4)', () => {
    const spec = { colors: ['W' as const], supertypes: [], types: ['creature' as const], subtypes: ['Soldier'], power: 1, toughness: 1, abilities: [keywordAbility('vigilance')] };
    const t = playTable({ hands: [[rite([{ op: 'token', n: 3, spec, tapped: true }])], []] });
    t.cast(0, 'Test Rite');
    const made = t.sc.all('Soldier');
    expect(made).toHaveLength(3);
    expect(chars(t.sc.state, t.sc.lib, made[0]!.id)).toMatchObject({ name: 'Soldier', colors: ['W'], power: 1, toughness: 1, keywords: ['vigilance'], tapped: true });
  });

  it('a token that is a copy of a permanent has its copiable values (CR 707.2)', () => {
    const spec = { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: target() };
    const t = playTable({ battlefield: [[], [placed(ogre, { counters: { '+1/+1': 1 } })]], hands: [[rite([{ op: 'token', n: 1, spec }])], []] });
    t.cast(0, 'Test Rite');
    const copy = t.sc.all('Test Ogre').find((o) => o.kind === 'token');
    expect(copy && chars(t.sc.state, t.sc.lib, copy.id)).toMatchObject({ name: 'Test Ogre', power: 4, toughness: 4, controller: 0, counters: {} });
  });

  it('transform turns a two-faced permanent over; a one-faced one stays', () => {
    const wolf: CardSpec = { ...creature('Test Wolf', '', 5, 5), card: { ...creature('Test Wolf', '', 5, 5).card, side: 'back' } };
    const man: CardSpec = { ...creature('Test Man', '{1}{G}', 2, 2), back: wolf };
    const t = playTable({ battlefield: [[man, bear], []], hands: [[rite([{ op: 'transform', what: { t: 'each', filter: { types: ['creature'], controller: 'you' } } }])], []] });
    const events = t.cast(0, 'Test Rite');
    expect(kinds(events, 'transform')).toHaveLength(1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Wolf'))).toMatchObject({ name: 'Test Wolf', power: 5, face: 'back' });
  });
});

describe('continuous effects from resolution (CR 611.2, 613)', () => {
  it('pump and grant until end of turn are layer effects with timestamps, locked to what they affected', () => {
    const t = playTable({
      battlefield: [[bear, a], []],
      hands: [[rite([{ op: 'pump', what: { t: 'each', filter: { types: ['creature'], controller: 'you' } }, p: 2, t: 1, dur: 'untilEOT' }, { op: 'grant', what: target(), abilities: [keywordAbility('flying')], dur: 'untilEOT' }]), ogre], []],
    });
    t.cast(0, 'Test Rite', aimAt(['Test Bear']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear'))).toMatchObject({ power: 4, toughness: 3, keywords: ['flying'] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Card A'))).toMatchObject({ power: 3, toughness: 2, keywords: [] });
    const [pump, grant] = t.sc.state.effects;
    expect(pump).toMatchObject({ layer: '7c', duration: 'untilEOT', origin: 'resolved', affected: { locked: [t.sc.id('Test Bear'), t.sc.id('Card A')] } });
    expect(grant).toMatchObject({ layer: '6', duration: 'untilEOT' });
    expect(grant!.timestamp).toBeGreaterThan(pump!.timestamp);
    // CR 611.2c: a creature that arrives later is not affected.
    t.cast(0, 'Test Ogre');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ogre')).power).toBe(4);
    // CR 514.2: gone at cleanup.
    t.d.run((s) => s.turn.active === 1);
    expect(t.sc.state.effects).toStrictEqual([]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear'))).toMatchObject({ power: 2, toughness: 2, keywords: [] });
  });

  it('gain control until end of turn: the controller changes and changes back (CR 613.1b)', () => {
    const t = playTable({ battlefield: [[], [ogre]], hands: [[rite([{ op: 'control', what: target(), dur: 'untilEOT' }])], []] });
    const events = t.cast(0, 'Test Rite');
    const id = t.sc.id('Test Ogre');
    expect(controllerOf(t.sc.state, t.sc.lib, getObject(t.sc.state, id))).toBe(0);
    expect(kinds(events, 'control')).toStrictEqual([{ k: 'control', obj: id, from: 1, to: 0 }]);
    t.d.run((s) => s.turn.active === 1);
    expect(controllerOf(t.sc.state, t.sc.lib, getObject(t.sc.state, id))).toBe(1);
  });

  it("one-shot rules: can't block this turn; doesn't untap during its controller's next untap step", () => {
    const t = playTable({
      battlefield: [[bear], [ogre, a]],
      hands: [[rite([{ op: 'rule', what: target(0), rule: 'cantBlock', dur: 'untilEOT' }, { op: 'tap', what: target(1) }, { op: 'rule', what: { t: 'it' }, rule: 'doesntUntap', dur: 'nextUntap' }])], []],
    });
    t.cast(0, 'Test Rite', aimAt(['Test Ogre'], ['Card A']));
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, e.duration])).toStrictEqual([['cantBlock', 'untilEOT'], ['doesntUntap', 'nextUntap']]);
    // Attack with the Bear: only Card A could block, and it is tapped; the Ogre can't.
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Bear'), target: { player: 1 } }] } });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect(t.life(1)).toBe(38);
    // The opponent's untap step has passed: Card A stayed tapped, and the effect is used up.
    expect(t.sc.find('Card A').status.tapped).toBe(true);
    expect(t.sc.state.ruleEffects).toStrictEqual([]);
  });
});

describe('mana, choices and structure (CR 106, 603.7, 608.2, 700.2)', () => {
  it('add mana: fixed, and one of any colour by choice', () => {
    const t = playTable({ pools: ['C', ''], hands: [[rite([{ op: 'addMana', choices: [['G', 'G']], n: 1 }, { op: 'addMana', choices: 'anyColor', n: 2 }])], []] });
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.sc.state.players[0]?.pool.map((m) => m.type).sort()).toStrictEqual(['G', 'G', 'U', 'U']);
  });

  it.each([[true, 43, 1], [false, 40, 0]])('may: asked, and "if you do" follows only a yes (%s)', (yes, life, cards) => {
    const t = playTable({ libraries: [[a], []], hands: [[rite([{ op: 'may', who: 'you', body: { steps: [{ op: 'gainLife', who: 'you', n: 3 }] }, ifYouDo: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }])], []] });
    t.cast(0, 'Test Rite', say(yes));
    expect(t.asked.map((p) => p.body.k)).toStrictEqual(['pay', 'yesNo']);
    expect(t.life(0)).toBe(life);
    expect(t.hand(0)).toHaveLength(cards);
  });

  it('modal: the modes chosen while casting are the ones carried out, with their targets', () => {
    const modal: StepIR = { op: 'modal', min: 1, max: 1, modes: [{ steps: [{ op: 'gainLife', who: 'you', n: 5 }] }, { steps: [{ op: 'destroy', what: target() }] }] };
    const t = playTable({ battlefield: [[], [bear]], hands: [[rite([modal])], []] });
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.life(0)).toBe(40);
  });

  it('a delayed trigger: at the beginning of the next end step (CR 603.7)', () => {
    const t = playTable({ libraries: [[a, b], [c]], hands: [[rite([{ op: 'delayed', when: { ev: 'step', step: 'end' }, body: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }])], []] });
    t.cast(0, 'Test Rite');
    expect(t.sc.state.delayed).toHaveLength(1);
    expect(t.hand(0)).toHaveLength(0);
    t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length > 0);
    t.settle();
    expect(t.names(t.hand(0))).toStrictEqual(['Card A']);
    expect(t.sc.state.delayed).toStrictEqual([]);
  });

  it('partly read: what was read is carried out, and only the unread part is asked by hand, in its place', () => {
    const steps: StepIR[] = [{ op: 'draw', who: 'you', n: 1 }, { op: 'manual', text: 'Do the odd thing.' }, { op: 'gainLife', who: 'you', n: 2 }];
    const t = playTable({ libraries: [[a], []], hands: [[rite(steps, { conf: 'partial' })], []] });
    let seen: { hand: number; life: number } | null = null;
    t.cast(0, 'Test Rite', (p, tt) => {
      if (p.body.k === 'resolveByHand') seen = { hand: tt.hand(0).length, life: tt.life(0) };
      return undefined;
    });
    const byHand = t.asked.filter((p) => p.body.k === 'resolveByHand');
    expect(byHand.map((p) => p.body.k === 'resolveByHand' && p.body.text)).toStrictEqual(['Do the odd thing.']);
    expect(t.asked.some((p) => p.body.k === 'confirmReading')).toBe(false);
    // Asked after the draw and before the life gain.
    expect(seen).toStrictEqual({ hand: 1, life: 40 });
    expect(t.life(0)).toBe(42);
    expect(t.sc.find('Test Rite').zone).toBe('graveyard');
  });

  it('if: a condition read on resolution chooses the branch', () => {
    const cond = { c: 'controls' as const, filter: { types: ['creature' as const] } };
    const steps: StepIR[] = [{ op: 'if', cond, then: { steps: [{ op: 'gainLife', who: 'you', n: 4 }] }, otherwise: { steps: [{ op: 'loseLife', who: 'you', n: 4 }] } }];
    const yes = playTable({ battlefield: [[bear], []], hands: [[rite(steps)], []] });
    yes.cast(0, 'Test Rite');
    expect(yes.life(0)).toBe(44);
    const no = playTable({ hands: [[rite(steps)], []] });
    no.cast(0, 'Test Rite');
    expect(no.life(0)).toBe(36);
  });

  it.each([[true, 'UUU', 0], [false, 'UUU', 1], [true, '', 1]])('pay inside an effect: asked only when it can be paid (says %s, pool "%s")', (yes, pool, drawn) => {
    const cost = { mana: [{ kind: 'generic' as const, n: 2 }], parts: [] };
    const steps: StepIR[] = [{ op: 'pay', who: 'eachOpponent', cost, otherwise: { steps: [{ op: 'draw', who: 'you', n: 1 }] } }];
    const t = playTable({ pools: ['WW', pool], libraries: [[a], []], hands: [[rite(steps)], []] });
    t.cast(0, 'Test Rite', say(yes));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual(pool === '' ? [] : [1]);
    expect(t.hand(0)).toHaveLength(drawn);
    expect(t.sc.state.players[1]?.pool).toHaveLength(pool === '' ? 0 : yes ? 1 : 3);
  });
});

describe('counterspells (CR 701.6, 118.12)', () => {
  const aSpell: TargetReq = { what: 'object', filter: { zone: 'stack' }, min: 1, max: 1, text: 'target spell' };
  const deny = instant('Test Denial', '{U}{U}', { abilities: [spellOf('Counter target spell.', [{ op: 'counter', what: target(0, aSpell) }])] });
  const tax = instant('Test Tax', '{U}', { abilities: [spellOf('Counter target spell unless its controller pays {2}.', [{ op: 'counter', what: target(0, aSpell), unless: { mana: [{ kind: 'generic', n: 2 }], parts: [] } }])] });
  const sure = creature('Test Certain', '{G}', 3, 3, { abilities: [{ kind: 'static', conf: 'understood', span: { line: 0, from: 0, to: 0, text: "This spell can't be countered." }, zone: 'stack', mods: [{ rule: { k: 'cantBeCountered' } }] }] });

  it('counter target spell: it goes to its owner\'s graveyard and never resolves', () => {
    const t = playTable({ hands: [[bear], [deny]] });
    t.put(0, 'Test Bear');
    t.d.pass(0);
    const events = t.cast(1, 'Test Denial');
    expect(kinds(events, 'countered')).toHaveLength(1);
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Denial').zone).toBe('graveyard');
  });

  it.each([[true, 'battlefield'], [false, 'graveyard']])('counter unless its controller pays: paying (%s) decides', (yes, zone) => {
    const t = playTable({ hands: [[bear], [tax]] });
    t.put(0, 'Test Bear');
    t.d.pass(0);
    t.cast(1, 'Test Tax', say(yes));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([0]);
    t.settle();
    expect(t.sc.find('Test Bear').zone).toBe(zone);
  });

  it("a spell that can't be countered resolves anyway (CR 101.2)", () => {
    const t = playTable({ hands: [[sure], [deny]] });
    t.put(0, 'Test Certain');
    t.d.pass(0);
    const events = t.cast(1, 'Test Denial');
    expect(kinds(events, 'countered')).toHaveLength(0);
    expect(t.sc.find('Test Certain').zone).toBe('battlefield');
  });
});

describe('targets on resolution (CR 608.2b)', () => {
  it('an illegal target is left out; the rest of the effect happens', () => {
    const t = playTable({ battlefield: [[], [bear, ogre]], hands: [[rite([{ op: 'destroy', what: target(0) }, { op: 'destroy', what: target(1) }, { op: 'gainLife', who: 'you', n: 1 }])], []] });
    t.put(0, 'Test Rite', aimAt(['Test Bear'], ['Test Ogre']));
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Bear'), to: 'exile', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
    expect(t.life(0)).toBe(41);
  });

  it('with every target illegal nothing happens at all, not even the parts without targets', () => {
    const t = playTable({ battlefield: [[], [bear]], hands: [[rite([{ op: 'destroy', what: target(0) }, { op: 'gainLife', who: 'you', n: 1 }])], []] });
    t.put(0, 'Test Rite');
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Bear'), to: 'exile', pos: 'top', controller: null, tapped: false } });
    const events = t.settle();
    expect(kinds(events, 'fizzled')).toHaveLength(1);
    expect(t.life(0)).toBe(40);
  });

  it('a player target: "target player draws"', () => {
    const t = playTable({ libraries: [[a], [b]], hands: [[rite([{ op: 'draw', who: 'targetPlayer', whoRef: target(0, aPlayer), n: 1 }])], []] });
    t.cast(0, 'Test Rite', aimAt([1]));
    expect(t.names(t.hand(1))).toStrictEqual(['Card B']);
    expect(t.hand(0)).toStrictEqual([]);
  });
});

describe('resolution is resumable and correctable (docs 2.1, 5.4)', () => {
  it('a question in the middle can be asked again by a fix, and the effect still finishes once', () => {
    const t = playTable({ hands: [[rite([{ op: 'discard', who: 'you', n: 1 }, { op: 'gainLife', who: 'you', n: 1 }]), a, b], []] });
    t.put(0, 'Test Rite');
    t.d.pass(0);
    t.d.pass(1);
    const first = t.sc.state.pending!.prompts[0]!;
    expect(first.body.k).toBe('chooseObjects');
    t.d.act(1, { t: 'fix', op: { op: 'reaskPrompt' } });
    const again = t.sc.state.pending!.prompts[0]!;
    expect(again.body).toStrictEqual(first.body);
    t.settle(pick('Card B'));
    expect(t.names(t.hand(0))).toStrictEqual(['Card A']);
    expect(t.life(0)).toBe(41);
  });

  it('the spell taken off the stack while it asks: the answer is dropped and the game goes on', () => {
    const t = playTable({ hands: [[rite([{ op: 'discard', who: 'you', n: 1 }, { op: 'gainLife', who: 'you', n: 1 }]), a, b], []] });
    const id = t.put(0, 'Test Rite');
    t.d.pass(0);
    t.d.pass(1);
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: id, to: 'exile', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect(t.life(0)).toBe(40);
    expect(t.hand(0)).toHaveLength(2);
    expect(t.sc.state.turn.priority).toBe(0);
  });

  it("a commander returned to hand: its owner's choice is asked mid-resolution, then the effect carries on (CR 903.9b)", () => {
    const boss = commander('Test Boss', '{2}', 3, 3);
    const t = playTable({ battlefield: [[], [asCommander(boss)]], hands: [[rite([{ op: 'returnToHand', what: target() }, { op: 'gainLife', who: 'you', n: 1 }])], []] });
    t.cast(0, 'Test Rite');
    expect(t.asked.map((p) => p.body.k)).toContain('commanderToCommand');
    expect(t.sc.find('Test Boss').zone).toBe('command');
    expect(t.life(0)).toBe(41);
    expect(stackTop(t.sc.state)).toBeNull();
  });

  it('an artifact with an activated ability whose effect is data is carried out too', () => {
    const idol = artifact('Test Idol', '{2}', { abilities: [{ kind: 'activated', conf: 'understood', span: { line: 0, from: 0, to: 0, text: '{T}: You gain 1 life.' }, cost: { tap: true, parts: [] }, effect: { steps: [{ op: 'gainLife', who: 'you', n: 1 }] }, mana: false, timing: 'instant' }] });
    const t = playTable({ battlefield: [[idol], []] });
    t.activate(0, 'Test Idol', 0);
    expect(t.life(0)).toBe(41);
    expect(both(say(true))).toBeTypeOf('function');
  });
});
