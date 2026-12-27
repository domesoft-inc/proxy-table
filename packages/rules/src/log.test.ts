// Public log lines: one per public event, naming a card only when everyone can see it.
import { describe as group, expect, it, vi } from 'vitest';
import type { EventBody, GameEvent } from './events.js';
import { emit } from './events.js';
import { describe } from './log.js';
import type { ObjId } from './state.js';
import { makeMoveRequest } from './state.js';
import { commander, creature, scenario, token } from './testing/scenario.js';
import type { Scenario } from './testing/scenario.js';
import { draw, moveObject, shuffleLibrary } from './zones.js';


const NAMES = ['Ann', 'Ben', 'Cy'];
const bear = creature('Bear', '{1}{G}', 2, 2);

function table(): Scenario {
  return scenario({
    players: 3,
    hands: [[bear, creature('Hidden', '{1}', 1, 1)], [creature('Theirs', '{1}', 1, 1)]],
    libraries: [[creature('Deep', '{1}', 1, 1), creature('Deeper', '{1}', 1, 1)]],
    battlefield: [[creature('Wolf', '{2}', 3, 3), token('Soldier', 1, 1)], [creature('Mask', '{3}', 2, 2)]],
    command: [[commander('Chief', '{W}', 2, 2)]],
  });
}

/** The log lines of every event since seq, public ones only. */
function linesSince(sc: Scenario, seq: number): string[] {
  return sc.state.events.filter((ev) => ev.seq >= seq).map((ev) => describe(sc.state, sc.lib, ev, NAMES)).filter((l): l is string => l !== null);
}
function say(sc: Scenario, body: EventBody, vis: GameEvent['vis'] = 'public'): string | null {
  const ev = emit(sc.state, vis, body);
  return describe(sc.state, sc.lib, ev, NAMES);
}
const moved = (sc: Scenario, name: string, to: Parameters<typeof makeMoveRequest>[1], cause: Parameters<typeof makeMoveRequest>[2]): ObjId | null => {
  const r = moveObject(sc.state, sc.lib, makeMoveRequest(sc.id(name), to, cause));
  return r.k === 'moved' ? r.obj : null;
};

group('describe: zone changes', () => {
  it.each<[string, Parameters<typeof makeMoveRequest>[1], Parameters<typeof makeMoveRequest>[2], string[]]>([
    ['Bear', 'graveyard', 'discard', ["Ann discards Bear (from Ann's hand to Ann's graveyard)."]],
    ['Wolf', 'graveyard', 'destroy', ["Ann's Wolf is destroyed (from the battlefield to Ann's graveyard)."]],
    ['Wolf', 'graveyard', 'sacrifice', ["Ann sacrifices Wolf (from the battlefield to Ann's graveyard)."]],
    ['Wolf', 'graveyard', 'sba', ["Ann's Wolf is put into Ann's graveyard from the battlefield."]],
    ['Wolf', 'hand', 'effect', ["Ann's Wolf moves from the battlefield to Ann's hand."]],
    ['Soldier', 'exile', 'effect', ["Ann's Soldier moves from the battlefield to exile and ceases to exist."]],
    ['Bear', 'battlefield', 'effect', ["Bear moves from Ann's hand to the battlefield."]],
    ['Bear', 'exile', 'fix', ["Bear moves from Ann's hand to exile."]],
    ['Chief', 'battlefield', 'effect', ['Chief moves from the command zone to the battlefield.']],
    // Hidden at both ends: no line at all.
    ['Hidden', 'library', 'effect', []],
    ['Deep', 'hand', 'draw', []],
    // Their own lines say these (cast, play, resolve).
    ['Bear', 'stack', 'cast', []],
  ])('%s to %s (%s)', (name, to, cause, lines) => {
    const sc = table();
    const seq = sc.state.eventSeq;
    moved(sc, name, to, cause);
    expect(linesSince(sc, seq)).toStrictEqual(lines);
  });

  it('mills name the card, since it is public once in the graveyard', () => {
    const sc = table();
    const seq = sc.state.eventSeq;
    moved(sc, 'Deeper', 'graveyard', 'mill');
    expect(linesSince(sc, seq)).toStrictEqual(["Ann mills Deeper (from Ann's library to Ann's graveyard)."]);
  });

  it('a card revealed to everyone is named as it moves between hidden zones', () => {
    const sc = table();
    sc.find('Hidden').revealedTo = 'all';
    const seq = sc.state.eventSeq;
    moved(sc, 'Hidden', 'library', 'effect');
    expect(linesSince(sc, seq)).toStrictEqual(["Hidden moves from Ann's hand to Ann's library."]);
  });

  it('a face-down permanent turned up in the graveyard is named; going to a hand it is not logged', () => {
    const sc = table();
    sc.find('Mask').status.faceDown = true;
    const seq = sc.state.eventSeq;
    moved(sc, 'Mask', 'graveyard', 'destroy');
    expect(linesSince(sc, seq)).toStrictEqual(["Ben's Mask is destroyed (from the battlefield to Ben's graveyard)."]);
    const sc2 = table();
    sc2.find('Mask').status.faceDown = true;
    const seq2 = sc2.state.eventSeq;
    moved(sc2, 'Mask', 'hand', 'effect');
    expect(linesSince(sc2, seq2)).toStrictEqual([]);
  });

  it('draws and shuffles are counted, never named', () => {
    const sc = table();
    const seq = sc.state.eventSeq;
    draw(sc.state, sc.lib, 0, 2);
    draw(sc.state, sc.lib, 0, 1);
    shuffleLibrary(sc.state, sc.lib, 1);
    expect(linesSince(sc, seq)).toStrictEqual(['Ann draws two cards (hand: 4, library: 0).', 'Ben shuffles their library.']);
    expect(sc.state.players[0]!.drewFromEmpty).toBe(true);
  });
});

group('describe: other events', () => {
  it('returns null for an event that is not public', () => {
    const sc = table();
    expect(say(sc, { k: 'reveal', to: [1], objs: [sc.id('Hidden')] }, [1])).toBeNull();
  });

  it.each<[string, (sc: Scenario) => EventBody, string | null]>([
    ['cast', (sc) => ({ k: 'cast', obj: sc.id('Wolf'), controller: 0 }), 'Ann casts Wolf.'],
    ['tap', (sc) => ({ k: 'tap', obj: sc.id('Wolf') }), "Ann's Wolf becomes tapped."],
    ['tap face down', (sc) => { sc.find('Mask').status.faceDown = true; return { k: 'tap', obj: sc.id('Mask') }; }, 'A face-down card becomes tapped.'],
    ['untap', (sc) => ({ k: 'untap', obj: sc.id('Wolf') }), "Ann's Wolf becomes untapped."],
    ['damage', (sc) => ({ k: 'damage', src: sc.id('Wolf'), to: { player: 1 }, n: 3, combat: true, commander: null }), "Ann's Wolf deals 3 combat damage to Ben."],
    ['damage to a creature', (sc) => ({ k: 'damage', src: sc.id('Wolf'), to: { obj: sc.id('Mask') }, n: 1, combat: false, commander: null }), "Ann's Wolf deals 1 damage to Ben's Mask."],
    ['life loss', () => ({ k: 'life', seat: 1, delta: -3, cause: 'damage' }), 'Ben loses 3 life (now 40).'],
    ['life gain', () => ({ k: 'life', seat: 2, delta: 2, cause: 'gain' }), 'Cy gains 2 life (now 40).'],
    ['life payment', () => ({ k: 'life', seat: 0, delta: -2, cause: 'payment' }), 'Ann pays 2 life (now 40).'],
    ['life fix', () => ({ k: 'life', seat: 0, delta: -2, cause: 'fix' }), "Ann's life is set to 40."],
    ['counters on', (sc) => ({ k: 'counters', on: { obj: sc.id('Wolf') }, kind: '+1/+1', delta: 2 }), "Ann's Wolf gets two +1/+1 counters (now 0)."],
    ['counters off', (sc) => ({ k: 'counters', on: { obj: sc.id('Wolf') }, kind: '+1/+1', delta: -1 }), "A +1/+1 counter is removed from Ann's Wolf (now 0)."],
    ['poison', () => ({ k: 'counters', on: { player: 2 }, kind: 'poison', delta: 1 }), 'Cy gets a poison counter (now 0).'],
    ['mana', (sc) => ({ k: 'mana', seat: 0, source: sc.id('Wolf'), added: ['G', 'G'] }), 'Ann adds {G}{G} (green) from Wolf.'],
    ['attack', (sc) => ({ k: 'attack', obj: sc.id('Wolf'), target: { player: 2 } }), "Ann's Wolf attacks Cy."],
    ['block', (sc) => ({ k: 'block', obj: sc.id('Mask'), attacker: sc.id('Wolf') }), "Ben's Mask blocks Ann's Wolf."],
    ['attach', (sc) => ({ k: 'attach', obj: sc.id('Soldier'), to: { obj: sc.id('Wolf') } }), "Soldier is attached to Ann's Wolf."],
    ['detach', (sc) => ({ k: 'attach', obj: sc.id('Soldier'), to: null }), 'Soldier becomes unattached.'],
    ['control', (sc) => ({ k: 'control', obj: sc.id('Wolf'), from: 0, to: 1 }), 'Ben gains control of Wolf from Ann.'],
    ['created', (sc) => ({ k: 'created', obj: sc.id('Soldier'), zone: 'battlefield', controller: 0 }), 'Ann creates Soldier.'],
    ['step', () => ({ k: 'step', step: 'upkeep', turn: 4, active: 2 }), 'Turn 4 (Cy): upkeep.'],
    ['priority', () => ({ k: 'priority', seat: 0 }), null],
    ['pass', () => ({ k: 'pass', seat: 0 }), null],
    ['landPlayed', (sc) => ({ k: 'landPlayed', obj: sc.id('Wolf'), seat: 0 }), 'Ann plays Wolf.'],
    ['keep', () => ({ k: 'mulligan', seat: 1, keep: true, handSize: 6 }), 'Ben keeps six cards.'],
    ['mulligan', () => ({ k: 'mulligan', seat: 1, keep: false, handSize: 7 }), 'Ben takes a mulligan.'],
    ['lost', () => ({ k: 'lost', seat: 1, why: 'commanderDamage' }), 'Ben loses the game to commander damage.'],
    ['left', () => ({ k: 'left', seat: 2, why: 'conceded' }), 'Cy leaves the game.'],
    ['win', () => ({ k: 'gameOver', winners: [0], draw: false }), 'Ann wins the game.'],
    ['draw game', () => ({ k: 'gameOver', winners: [], draw: true }), 'The game is a draw.'],
    ['reveal to all', (sc) => ({ k: 'reveal', to: 'all', objs: [sc.id('Bear')] }), 'Revealed to everyone: a card.'],
    ['reveal to some', (sc) => ({ k: 'reveal', to: [1, 2], objs: [sc.id('Bear'), sc.id('Hidden')] }), 'Revealed to Ben and Cy: two cards.'],
    ['loop', () => ({ k: 'loop' }), 'The engine stopped a loop: fix the board by hand, or end the game.'],
    ['fix: move a hidden card', (sc) => ({ k: 'fix', seat: 0, op: { op: 'move', obj: sc.id('Hidden'), to: 'library', pos: 'top', controller: null, tapped: false } }), "Ann fixes the game: moves a card to its owner's library."],
    ['fix: life', () => ({ k: 'fix', seat: 1, op: { op: 'life', seat: 2, set: 12 } }), "Ben fixes the game: sets Cy's life to 12."],
    ['fix: commander casts', (sc) => ({ k: 'fix', seat: 0, op: { op: 'commanderCasts', card: sc.card('Chief').key, set: 2 } }), 'Ann fixes the game: sets the times Chief was cast from the command zone to 2.'],
    ['fix: pump', (sc) => ({ k: 'fix', seat: 0, op: { op: 'pt', obj: sc.id('Wolf'), mode: 'add', power: 2, toughness: -1, until: 'endOfTurn' } }), 'Ann fixes the game: gives Wolf +2/-1 until end of turn.'],
  ])('%s', (_label, body, line) => {
    const sc = table();
    expect(say(sc, body(sc))).toBe(line);
  });

  it('a revealed card is named once it is revealed to everyone', () => {
    const sc = table();
    sc.find('Bear').revealedTo = 'all';
    expect(say(sc, { k: 'reveal', to: 'all', objs: [sc.id('Bear')] })).toBe('Revealed to everyone: Bear.');
  });

  it('names an object that has since moved by its public zone change, and not otherwise', () => {
    const sc = table();
    const wolf = sc.id('Wolf');
    moved(sc, 'Wolf', 'hand', 'effect');
    expect(say(sc, { k: 'tap', obj: wolf })).toBe("Ann's Wolf becomes tapped.");
    const hidden = sc.id('Hidden');
    moved(sc, 'Hidden', 'library', 'effect');
    expect(say(sc, { k: 'tap', obj: hidden })).toBe('A card becomes tapped.');
  });

  it('falls back to seat numbers for missing names', () => {
    const sc = table();
    const ev = emit(sc.state, 'public', { k: 'shuffle', seat: 2 });
    expect(describe(sc.state, sc.lib, ev, [])).toBe('Seat 3 shuffles their library.');
  });

  it('never names a card in a hand or a library', () => {
    const sc = table();
    const bodies: EventBody[] = [
      { k: 'tap', obj: sc.id('Hidden') }, { k: 'cast', obj: sc.id('Theirs'), controller: 1 }, { k: 'created', obj: sc.id('Deep'), zone: 'library', controller: 0 },
      { k: 'reveal', to: [1], objs: [sc.id('Hidden')] }, { k: 'fix', seat: 0, op: { op: 'reveal', objs: [sc.id('Hidden')], to: [1] } },
    ];
    for (const body of bodies) expect(say(sc, body) ?? '').not.toMatch(/Hidden|Theirs|Deep/);
  });
});

