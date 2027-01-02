// The view adapter: what the manual table's renderers get from an engine view.
import { describe, expect, it } from 'vitest';
import type { ObjectView } from '@proxytable/rules';
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';
import { imageUrl } from '../../data/imageResolver.js';
import { obj, objRules, roomOf, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { abilityKey, adaptView, cardOf, deckRefs, isCopy, ownName, shownName, tokenEntries, withAttachmentsAfterHosts, withEngineCards } from './adapter.js';

const room = roomOf('Ann', 'Bob');

it('gives the cards looked at from the top down, though the engine lists a library from the bottom up', () => {
  const lib = (id: string) => obj(id, 'Plains', { zone: 'library' });
  expect(adaptView(room, seatView({ revealed: [lib('deep'), lib('top')] })).looking.map((c) => c.iid)).toEqual(['top', 'deep']);
});

describe('cards the player\'s database does not have', () => {
  it('are drawn from what the engine reads, so a token made from card text is not "missing"', () => {
    const spirit = obj('t1', 'Dawn Spirit', {
      kind: 'token',
      rules: objRules('Dawn Spirit', { token: true, types: ['creature'], subtypes: ['spirit'], colors: ['W'], pt: [1, 1], basePt: [1, 1], abilities: [{ i: 0, text: 'Flying', conf: 'understood', usable: false }] }),
    });
    const base = { findCard: (ref: { name: string }) => (ref.name === 'Plains' ? ({ name: 'Plains' } as never) : undefined), byName: new Map() } as unknown as CardIndex;
    const index = withEngineCards(base, () => seatView({ battlefield: [spirit] }));
    expect(index.findCard({ name: 'Plains', set: '', num: '' })).toEqual({ name: 'Plains' });
    expect(index.findCard({ name: 'Dawn Spirit', set: '', num: '' })).toMatchObject({ name: 'Dawn Spirit', typeLine: 'Token Creature — Spirit', mainType: 'Creature', pt: '1/1', text: 'Flying', colors: ['W'], isToken: true });
    expect(index.findCard({ name: 'Nowhere Card', set: '', num: '' })).toBeUndefined();
    expect(index.byName).toBe(base.byName);
  });
});

describe('a token and the card database', () => {
  const card = (name: string, typeLine: string, pt: string | undefined, colors: string[], text = '', isToken = true): IndexCard => ({
    name, text, typeLine, mainType: '', manaCost: '', cmc: 0, colors, colorIdentity: colors, layout: 'normal', side: 'front', isToken, related: [],
    printings: [{ set: 'TST', num: '1' }], isCustom: false, ...(pt === undefined ? {} : { pt }),
  });
  // A tokens file tells tokens of one name apart by the spaces after it.
  const entries = [
    card('Beast Token', 'Token Creature \u{2014} Beast', '3/3', ['G']),
    card('Beast Token ', 'Token Creature \u{2014} Beast', '4/4', ['G']),
    card('Beast Token  ', 'Token Creature \u{2014} Beast', '3/3', ['B'], 'Deathtouch'),
    card('Bird Token', 'Token Creature \u{2014} Bird', '1/1', ['W'], 'Flying (This creature can\'t be blocked except by creatures with flying or reach.)'),
    card('Ooze Token', 'Token Creature \u{2014} Ooze', '*/*', ['G']),
    card('Treasure Token', 'Token Artifact \u{2014} Treasure', undefined, [], '{T}, Sacrifice this token: Add one mana of any color.'),
    card('Elf Druid', 'Token Creature \u{2014} Elf Druid', '1/1', ['G'], '{T}: Add {G}.'),
    card('Beast', 'Creature \u{2014} Beast', '3/3', ['G'], '', false),
  ];
  const index = { byName: new Map(entries.map((c) => [c.name, c])) };
  const made = (pt: string | null, colors: string[], subtypes: string[], text: string[] = [], types = ['creature']) => ({ supertypes: [], types, subtypes, colors: colors as never[], pt, text });
  const token = (name: string, def: Partial<NonNullable<ObjectView['def']>>): ObjectView => obj('t1', name, { kind: 'token', def: { key: '', name, face: 'front', ...def } });

  it.each([
    ['a 3/3 green Beast is the entry "Beast Token"', token('Beast', { made: made('3/3', ['G'], ['Beast']) }), 'Beast Token'],
    ['a 4/4 green Beast is the one with a space after it', token('Beast', { made: made('4/4', ['G'], ['Beast']) }), 'Beast Token '],
    ['a 3/3 black Beast with deathtouch is the third', token('Beast', { made: made('3/3', ['B'], ['Beast'], ['deathtouch']) }), 'Beast Token  '],
    ['a Beast no entry describes is drawn', token('Beast', { made: made('3/3', ['G'], ['Beast'], ['trample']) }), null],
    ['a 2/2 Beast is drawn', token('Beast', { made: made('2/2', ['G'], ['Beast']) }), null],
    ['reminder text does not count', token('Bird', { made: made('1/1', ['W'], ['Bird'], ['flying']) }), 'Bird Token'],
    ['an X/X token is the star entry', token('Ooze', { made: made('*/*', ['G'], ['Ooze']) }), 'Ooze Token'],
    ['"this artifact" and "this token" are the same words', token('Treasure', { made: made(null, [], ['Treasure'], ['{T}, Sacrifice this artifact: Add one mana of any color.'], ['artifact']) }), 'Treasure Token'],
    ['an entry without "Token" in its name', token('Elf Druid', { made: made('1/1', ['G'], ['Elf', 'Druid'], ['{T}: Add {G}.']) }), 'Elf Druid'],
    ['the entry the room names, when this database has it', token('Beast', { key: '1/beast token', entry: 'Beast Token ', made: made('4/4', ['G'], ['Beast']) }), 'Beast Token '],
    ['the room names an entry this database lacks: its own match', token('Beast', { key: '1/woodland beast', entry: 'Woodland Beast', made: made('3/3', ['G'], ['Beast']) }), 'Beast Token'],
    ['the room names an entry that is another token here: its own match', token('Beast', { key: '1/beast token', entry: 'Beast Token', made: made('4/4', ['G'], ['Beast']) }), 'Beast Token '],
    ['a card that is no token is never an entry', obj('c1', 'Beast'), null],
    ['an older room that says nothing about the token', token('Beast', {}), null],
  ])('%s', (_what, o, expected) => {
    expect(tokenEntries(index)(o)).toBe(expected);
  });

  it('with no token entries at all every token is drawn', () => {
    expect(tokenEntries({ byName: new Map() })(token('Beast', { made: made('3/3', ['G'], ['Beast']) }))).toBeNull();
  });

  it('the token is shown as that entry: its picture is looked up by the entry\'s name, its own name stays', async () => {
    const beast = token('Beast', { made: made('3/3', ['G'], ['Beast']) });
    const shown = cardOf(beast, { tokenEntry: tokenEntries(index) });
    expect(shown).toMatchObject({ token: true, ref: { name: 'Beast Token', set: '', num: '' } });
    expect(cardOf(beast).ref).toEqual({ name: 'Beast', set: '', num: '' });
    // The image lookup (data/imageResolver.ts) then asks for the entry's own printing, in the token set.
    const asked: string[] = [];
    const full = { ...index, bySetNum: new Map(), customSets: new Set<string>(), findCard: (ref: { name: string }) => index.byName.get(ref.name), images: { remote: async (url: string) => { asked.push(url); return url; } } } as unknown as CardIndex;
    await imageUrl(full, shown.ref!);
    expect(asked).toEqual(['https://api.scryfall.com/cards/ttst/1?format=image&version=normal']);
  });

  it('a token that became a copy of a token is the entry of what it is now, never of what it was made as', () => {
    // Made as the 3/3 green Beast, whatever it copies.
    const copying = (name: string, rules: Parameters<typeof objRules>[1]): ObjectView => ({ ...token('Beast', { made: made('3/3', ['G'], ['Beast']) }), rules: objRules(name, { token: true, copy: true, ...rules }) });
    const shown = (o: ObjectView): string | undefined => cardOf(o, { tokenEntry: tokenEntries(index) }).ref?.name;
    const beast = (pt: [number, number]) => ({ subtypes: ['Beast'], colors: ['G' as const], pt, basePt: pt });
    // Another Beast just like it: the same entry as before.
    expect(shown(copying('Beast', beast([3, 3])))).toBe('Beast Token');
    // The 4/4 Beast, and a Bird: their entries.
    expect(shown(copying('Beast', beast([4, 4])))).toBe('Beast Token ');
    expect(shown(copying('Bird', { subtypes: ['Bird'], colors: ['W'], pt: [1, 1], basePt: [1, 1], abilities: [{ i: 0, text: 'Flying', conf: 'understood', usable: false }] }))).toBe('Bird Token');
    // A Beast no entry describes: drawn from what the engine reads, under its name.
    expect(shown(copying('Beast', beast([2, 2])))).toBe('Beast');
  });

  it('abilities compare as lists, whatever the layout', () => {
    expect(abilityKey(['Flying, haste'])).toEqual(abilityKey(['haste', 'Flying']));
    expect(abilityKey(['Flying\nHaste'])).toEqual(['flying', 'haste']);
    expect(abilityKey(['{2}, {T}, Sacrifice this token: You gain 3 life.'])).toEqual(['{2}, {t}, sacrifice this: you gain 3 life']);
    expect(abilityKey(['When this creature dies, draw a card.'])).toEqual(['when this dies, draw a card']);
    expect(abilityKey([''])).toEqual([]);
  });
});

describe('cardOf', () => {
  it.each([
    ['a known card', obj('o1', 'Dawn Recruit'), { iid: 'o1', ref: { name: 'Dawn Recruit', set: '', num: '' }, faceDown: false, tapped: false, token: false, commander: false }],
    ['a tapped card', obj('o2', 'Plains', { tapped: true }), { tapped: true }],
    ['a face-down card', obj('o3', 'Dawn Recruit', { faceDown: true }), { faceDown: true }],
    ['a card the viewer may not know', obj('o4', null), { ref: null, faceDown: true }],
    ['a token', obj('o5', 'Spirit', { kind: 'token' }), { token: true }],
    ['counters', obj('o6', 'Amber Idol', { counters: { charge: 2 } }), { counters: { charge: 2 } }],
    ['a commander', obj('o7', 'Captain Ilsa Vane', { rules: { commander: true } as never }), { commander: true }],
  ])('%s', (_what, o, expected) => {
    expect(cardOf(o)).toMatchObject(expected);
  });

  it('shows the commander tax as a counter in the command zone', () => {
    expect(cardOf(obj('c1', 'Captain Ilsa Vane', { zone: 'command', card: '0/captain ilsa vane' }), { tax: new Map([['0/captain ilsa vane', 4]]) }).counters).toEqual({ tax: 4 });
  });

  describe('a permanent that became a copy of another card', () => {
    const copying = (extra: Parameters<typeof obj>[2] = {}) => obj('o1', 'Dawn Recruit', { rules: objRules('Copper Warden', { copy: true }), ...extra });

    it('is shown as the card it copies, in the viewer\'s own printing when their deck has that card', () => {
      expect(cardOf(copying()).ref).toEqual({ name: 'Copper Warden', set: '', num: '' });
      const refs = deckRefs(0, [{ name: 'Copper Warden', set: 'DMO', num: '12' }, { name: 'Dawn Recruit', set: 'DMO', num: '3' }]);
      expect(cardOf(copying(), { refs }).ref).toEqual({ name: 'Copper Warden', set: 'DMO', num: '12' });
      expect(cardOf(copying({ owner: 1 }), { refs }).ref).toEqual({ name: 'Copper Warden', set: '', num: '' });
      expect([shownName(copying()), ownName(copying())]).toEqual(['Copper Warden', 'Dawn Recruit']);
    });

    it('also from a server that sends the copied name without saying it is a copy', () => {
      const older = obj('o1', 'Dawn Recruit', { rules: objRules('Copper Warden') });
      expect([cardOf(older).ref?.name, isCopy(older)]).toEqual(['Copper Warden', true]);
    });

    it('a token that became a copy is not shown as its own token entry', () => {
      const token = copying({ kind: 'token' });
      expect(cardOf(token, { tokenEntry: (o) => (o.def?.name === 'Dawn Recruit' ? 'Spirit Token' : null) })).toMatchObject({ token: true, ref: { name: 'Copper Warden' } });
    });

    it('is not a copy when nothing says so: an ordinary card, one in another zone, one face down, one the viewer may not know', () => {
      const plain = obj('o2', 'Dawn Recruit', { rules: objRules('Dawn Recruit') });
      const inYard = obj('o3', 'Dawn Recruit', { zone: 'graveyard', rules: objRules('Other Name') });
      const down = copying({ faceDown: true });
      expect([plain, inYard, down, obj('o4', null)].map(isCopy)).toEqual([false, false, false, false]);
      expect([plain, inYard, down].map((o) => cardOf(o).ref?.name)).toEqual(['Dawn Recruit', 'Dawn Recruit', 'Dawn Recruit']);
      expect([shownName(obj('o4', null)), ownName(plain)]).toEqual([null, null]);
    });

    it('that keeps its own name is still that name, and still a copy', () => {
      const kept = obj('o1', 'Dawn Recruit', { rules: objRules('Dawn Recruit', { copy: true }) });
      expect([cardOf(kept).ref?.name, isCopy(kept), ownName(kept)]).toEqual(['Dawn Recruit', true, null]);
    });

    it('a card that entered as a copy is named by the card it is, which the readings know', () => {
      // Its def already names what it copies; the key is its own card's.
      const clone = obj('o1', 'Copper Warden', { def: { key: '0/mirror shape', name: 'Copper Warden', face: 'front' }, rules: objRules('Copper Warden', { copy: true }) });
      expect(ownName(clone, { '0/mirror shape': { name: 'Mirror Shape' } })).toBe('Mirror Shape');
    });
  });

  it('uses the printing of the viewer\'s own deck, and the name alone for others', () => {
    const refs = deckRefs(0, [{ name: 'Plains', set: 'DMO', num: '7' }]);
    // The server's word on a printing goes before the viewer's own guess by name, whoever owns the card.
    const theirs = { ...seatView().hand[0], id: 'far', kind: 'card', zone: 'battlefield', owner: 1, controller: 1, def: { key: '1:plains', name: 'Plains', face: 'front' }, card: 'k', counters: {}, rules: null } as never;
    expect(cardOf(theirs, { refs }).ref).toEqual({ name: 'Plains', set: '', num: '' });
    expect(cardOf(theirs, { refs, prints: { far: { set: 'OTH', num: '3' } } }).ref).toEqual({ name: 'Plains', set: 'OTH', num: '3' });
    // A printing the viewer's database does not have may be somebody's own art: it is not asked for anywhere.
    expect(cardOf(theirs, { refs, prints: { far: { set: 'OTH', num: '3' } }, knows: () => false }).ref).toEqual({ name: 'Plains', set: '', num: '' });
    expect(cardOf(obj('o1', 'Plains'), { refs }).ref).toEqual({ name: 'Plains', set: 'DMO', num: '7' });
    expect(cardOf(obj('o2', 'Plains', { owner: 1 }), { refs }).ref).toEqual({ name: 'Plains', set: '', num: '' });
  });
});

describe('adaptView', () => {
  const view = seatView({
    turn: { number: 0, active: 1, step: 'declareBlockers', priority: 0 },
    players: [
      rulesPlayer(0, { life: 37, poison: 2, handCount: 2, libraryCount: 80, commanderDamage: { '1/old rootmother': 5 } }),
      rulesPlayer(1, { life: 40, counters: { energy: 3 }, mulligans: 1 }),
    ],
    battlefield: [
      obj('aura', 'Spirit', { rules: { attachedTo: { obj: 'b1' } } as never }),
      obj('a1', 'Plains'),
      obj('b1', 'Grave Whisperer', { owner: 1 }),
      // A creature Ann controls that Bob owns: drawn on Ann's side.
      obj('stolen', 'Dawn Recruit', { owner: 1, controller: 0 }),
    ],
    graveyards: [[obj('g0', 'Island', { zone: 'graveyard' })], []],
    exile: [obj('x1', 'Ember Volley', { zone: 'exile', owner: 1 })],
    command: [obj('c1', 'Old Rootmother', { zone: 'command', owner: 1, card: '1/old rootmother' })],
    hand: [obj('h1', 'Forest', { zone: 'hand' }), obj('h2', 'Swamp', { zone: 'hand' })],
    revealed: [obj('top', 'Amber Idol', { zone: 'library' }), obj('rv', 'Gloom Tithe', { zone: 'hand', owner: 1 })],
  });
  const out = adaptView(room, view);
  const ann = out.players[0]!;
  const bob = out.players[1]!;

  it.each([
    ['seat', out.seat, 0],
    ['turn', out.turn, { activeSeat: 1, phase: 'Combat', number: 1 }],
    ['life', [ann.life, bob.life], [37, 40]],
    ['counters, poison and commander damage', [ann.counters, bob.counters], [{ poison: 2, 'cmdr:1': 5 }, { energy: 3 }]],
    ['hand and library counts', [ann.handCount, ann.libraryCount], [2, 80]],
    ['battlefield by controller, attachments after hosts', [ann.zones.battlefield.map((c) => c.iid), bob.zones.battlefield.map((c) => c.iid)], [['aura', 'a1', 'stolen'], ['b1']]],
    ['graveyard, exile and command by owner', [ann.zones.graveyard.map((c) => c.iid), bob.zones.exile.map((c) => c.iid), bob.zones.command.map((c) => c.iid)], [['g0'], ['x1'], ['c1']]],
    ['own hand', out.hand.map((c) => c.iid), ['h1', 'h2']],
    ['own library cards looked at', out.looking.map((c) => c.iid), ['top']],
    ['revealed cards', out.revealed.map((r) => [r.owner, r.card.iid]), [[1, 'rv']]],
    ['names and log from the room', [ann.name, out.log], ['Ann', room.log]],
    ['mulligans', bob.mulligans, 1],
  ])('%s', (_what, actual, expected) => {
    expect(actual).toEqual(expected);
  });

  it('draws a spectator\'s table from the first seat', () => {
    expect(adaptView(room, seatView({ viewer: null, hand: [] })).seat).toBe(0);
  });

  it('keeps every object when attachments loop (only a fix can make that)', () => {
    const loop = [obj('p', 'A', { rules: { attachedTo: { obj: 'q' } } as never }), obj('q', 'B', { rules: { attachedTo: { obj: 'p' } } as never })];
    expect(withAttachmentsAfterHosts(loop).map((o) => o.id).sort()).toEqual(['p', 'q']);
  });
});

describe('each player\'s chosen printing', () => {
  const sol = (set: string, num: string) => ({ name: 'Copper Warden', set, num });

  it('is drawn for any player\'s card, over the viewer\'s own deck', () => {
    const refs = deckRefs(0, [sol('MINE', '1')]);
    const theirs = obj('o2', 'Copper Warden', { owner: 1 });
    expect(cardOf(theirs, { refs, prints: { o2: sol('HERS', '9') } }).ref).toEqual(sol('HERS', '9'));
  });

  it('keeps two copies of one name apart', () => {
    const prints = { a: sol('ONE', '1'), b: sol('TWO', '2') };
    expect(['a', 'b'].map((id) => cardOf(obj(id, 'Copper Warden'), { prints }).ref?.set)).toEqual(['ONE', 'TWO']);
  });

});
