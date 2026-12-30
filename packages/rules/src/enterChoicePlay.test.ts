// Choices made as a permanent enters (CR 614.12, 607.2d), from invented card text to what happens
// at the table: a colour, a creature type (and two), a card name, a player, an opponent and anchor
// words, each played in both directions; the choice on the card in everyone's view, gone when the
// permanent leaves, made anew by a copy, and set or changed with the fix tool.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { chosenOf } from './chosen.js';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import { describe as logLine } from './log.js';
import { spellCostChanges } from './playerRules.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameState, Seat } from './state.js';
import { aimAt, both, playTable, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';

/** A written card every ability of which the engine carries out by itself. */
const creature = (name: string, type: string, pt: string, cost = '{1}{G}'): CardSpec => written(name, 'Creature — ' + type, cost, '', { pt });
const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const pt = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return d.power + '/' + d.toughness; };
const keywords = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const chosen = (t: PlayTable, name: string) => chosenOf(t.sc.find(name));
const deck = (n = 14): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const until = (t: PlayTable, done: (s: GameState) => boolean): GameEvent[] => {
  const events = t.d.run(done, 6000);
  expect(done(t.sc.state), 'the game did not get there').toBe(true);
  return events;
};
const mainOf = (seat: Seat, after: number) => (s: GameState): boolean =>
  s.turn.active === seat && s.turn.number > after && s.turn.step === 'main1' && s.turn.priority === seat && !s.pending && s.zones.stack.length === 0;
/** The question asked as a permanent enters. */
const entering = (p: Prompt): boolean => /^making a choice as /.test(p.title);
const color = (c: 'W' | 'U' | 'B' | 'R' | 'G'): Chooser => (p) => (entering(p) && p.body.k === 'chooseColor' ? { k: 'chooseColor', color: c } : undefined);
/** Answers the questions for a word, a type or a name with these, in order. */
const typing = (...answers: string[]): Chooser => {
  let i = 0;
  return (p) => (entering(p) && p.body.k === 'chooseType' ? { k: 'chooseType', type: answers[Math.min(i++, answers.length - 1)] as string } : undefined);
};
const player = (seat: Seat): Chooser => (p) => (entering(p) && p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
const fix = (t: PlayTable, seat: Seat, op: object) => t.d.act(seat, { t: 'fix', op } as never);
const manaOptions = (t: PlayTable, seat: Seat, name: string): (number | null)[] =>
  legalActions(t.sc.state, t.sc.lib, seat).map((h) => h.action).filter((a) => a.t === 'manaAbility' && a.obj === t.sc.id(name)).map((a) => (a.t === 'manaAbility' ? a.choice : null));

const bear = creature('Test Bear', 'Beast', '2/2');
const elf = creature('Test Elf', 'Elf', '1/1', '{G}');
const redOgre = creature('Test Ogre', 'Ogre', '3/3', '{2}{R}');

describe('the reader (text/enterChoice.ts)', () => {
  it('reads each choice as a replacement of the permanent\'s own entering, and says it back', () => {
    for (const [text, of] of [
      ['As ~ enters, choose a color.', 'color'], ['As ~ enters the battlefield, choose a creature type.', 'creatureType'], ['As ~ enters, choose a card name.', 'cardName'],
      ['As ~ enters, choose a player.', 'player'], ['As ~ enters, choose an opponent.', 'opponent'],
    ] as const) {
      const [a] = compileText(text);
      expect(a, text).toMatchObject({ kind: 'replacement', conf: 'understood', rep: { event: 'enter', match: { what: 'self' }, apply: { k: 'chooseAsEnters', of } } });
      expect(isAutomatic(a!), text).toBe(true);
      expect(compileText(explainAbility(a!) + '.')[0], text).toMatchObject({ rep: { apply: { of } } });
    }
    expect(compileText('As ~ enters, choose two creatures types:')[0]).toMatchObject({ rep: { apply: { of: 'creatureType', n: 2 } } });
  });

  it('a line that speaks of a choice the card does not make as it enters is not applied by itself', () => {
    for (const text of ['Creatures you control of the chosen type get +1/+1.', '{T}: Add one mana of the chosen color.', 'Spells you cast that target the chosen player cost {1} less to cast.',
      'At the beginning of your upkeep, the chosen player loses 1 life.', 'Spells with the chosen name cost {2} more to cast.']) {
      const [a] = compileText(text);
      expect(a?.conf, text).not.toBe('understood');
    }
    // The wrong kind of choice is no choice: a colour was chosen, the line asks about a type.
    expect(compileText('As ~ enters, choose a color.\nCreatures you control of the chosen type get +1/+1.').map((a) => a.conf)).toStrictEqual(['understood', 'partial']);
  });

  it('a mention where the engine does not look the choice up stays with the players', () => {
    const abilities = compileText('As ~ enters, choose a creature type.\nAs long as you control a creature of the chosen type, ~ gets +1/+1.');
    expect(abilities[0]?.conf).toBe('understood');
    expect(abilities[1]?.conf).not.toBe('understood');
  });

  it('anchor words: on lines of their own or as bullets, each line is an ability under its word (CR 614.12b)', () => {
    const lines = compileText('As ~ enters, choose Dawn or Dusk.\nDawn — Creatures you control get +1/+1.\nDusk — Whenever a creature you control dies, draw a card.');
    expect(lines.map((a) => [a.kind, a.conf, a.onlyIfWord])).toStrictEqual([['replacement', 'understood', undefined], ['static', 'understood', 'Dawn'], ['triggered', 'understood', 'Dusk']]);
    expect(lines[0]).toMatchObject({ rep: { apply: { k: 'chooseAsEnters', of: 'word', options: ['Dawn', 'Dusk'] } } });
    const bullets = compileText('As ~ enters the battlefield, choose Dawn or Dusk:\n• Dawn — Creatures you control get +1/+1.\n• Dusk: Whenever a creature you control dies, draw a card.');
    expect(bullets.map((a) => [a.kind, a.conf, a.onlyIfWord])).toStrictEqual(lines.map((a) => [a.kind, a.conf, a.onlyIfWord]));
    expect(explainAbility(bullets[1]!)).toBe('Dawn — Creatures you control get +1/+1.');
  });

  it('anchor words the reader cannot follow are never abilities that simply apply', () => {
    // A word with no line of its own: the header is not read, and the line under the other word stays partial.
    const missing = compileText('As ~ enters, choose Dawn or Dusk.\nDawn — Creatures you control get +1/+1.');
    expect(missing.map((a) => a.conf)).toStrictEqual(['none', 'partial']);
    expect(missing.every((a) => a.onlyIfWord === undefined)).toBe(true);
    // How the permanent itself enters is settled before a word is chosen.
    const early = compileText('As ~ enters, choose Dawn or Dusk.\nDawn — ~ enters tapped.\nDusk — Creatures you control get +1/+1.');
    expect(early.map((a) => [a.conf, a.onlyIfWord])).toStrictEqual([['understood', undefined], ['partial', undefined], ['understood', 'Dusk']]);
  });

  it('the words are read as the card writes them, also when its own name holds one of them or the word "choose"', () => {
    const card = written('Choose a Dawn', 'Enchantment', '{W}', 'When Choose a Dawn enters, choose Dawn or Dusk.\nDawn — Creatures you control get +1/+1.\nDusk — Creatures you control have flying.');
    expect(card.extra[0]).toMatchObject({ kind: 'triggered', conf: 'understood', effect: { steps: [{ op: 'chooseValue', options: ['Dawn', 'Dusk'], remember: true }] } });
    expect(card.extra.slice(1).map((a) => [a.conf, a.onlyIfWord])).toStrictEqual([['understood', 'Dawn'], ['understood', 'Dusk']]);
  });

  it('"When ~ enters, choose Dawn or Dusk." is a triggered ability that remembers the word', () => {
    const abilities = compileText('When ~ enters, choose Dusk or Dawn.\nDusk — Creatures you control get +1/+1.\nDawn — Creatures you control have flying.');
    expect(abilities[0]).toMatchObject({ kind: 'triggered', conf: 'understood', when: { ev: 'enters' }, effect: { steps: [{ op: 'chooseValue', of: 'word', options: ['Dusk', 'Dawn'], remember: true }] } });
    expect(abilities.slice(1).map((a) => a.onlyIfWord)).toStrictEqual(['Dusk', 'Dawn']);
  });
});

describe('a colour (CR 614.12)', () => {
  const vein = readCard('Tinted Vein', 'Artifact', '{2}', 'As Tinted Vein enters, choose a color.\n{T}: Add one mana of the chosen color.');
  const lens = readCard('Hue Lens', 'Artifact', '{2}', 'As Hue Lens enters, choose a color.\nCreatures of the chosen color get +1/+1.');
  const hollow = readCard('Tinted Hollow', 'Land', '', 'This land enters tapped.\nAs this land enters, choose a color.\n{T}: Add one mana of the chosen color.');

  it('its controller chooses as it enters; the mana is of that colour and no other', () => {
    const t = playTable({ hands: [[vein], []] });
    const events = t.cast(0, 'Tinted Vein', color('U'));
    expect(t.asked.filter(entering).map((p) => [p.seat, p.body.k])).toStrictEqual([[0, 'chooseColor']]);
    expect(chosen(t, 'Tinted Vein')).toStrictEqual({ color: 'U' });
    expect(kinds(events, 'choice')).toMatchObject([{ seat: 0, text: 'blue for Tinted Vein' }]);
    // One thing to make: blue.
    expect(manaOptions(t, 0, 'Tinted Vein')).toHaveLength(1);
    const before = t.sc.state.players[0]!.pool.filter((u) => u.type === 'U').length;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Tinted Vein'), ability: 1, choice: 0 } as never);
    expect(t.sc.state.players[0]!.pool.filter((u) => u.type === 'U').length).toBe(before + 1);
  });

  it('the other way: red, on a land that also enters tapped; nothing is asked before it has entered', () => {
    const t = playTable({ hands: [[hollow], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Tinted Hollow') } as never);
    // The question is the next thing: nobody has priority in between (CR 614.12).
    expect(t.sc.state.pending?.prompts.map((p) => p.body.k)).toStrictEqual(['chooseColor']);
    t.settle(color('R'));
    expect(t.sc.find('Tinted Hollow')).toMatchObject({ zone: 'battlefield', status: { tapped: true } });
    expect(chosen(t, 'Tinted Hollow')).toStrictEqual({ color: 'R' });
  });

  it('"creatures of the chosen color": those and no others', () => {
    for (const [c, ogre, bearPt] of [['R', '4/4', '2/2'], ['G', '3/3', '3/3']] as const) {
      const t = playTable({ hands: [[lens], []], battlefield: [[bear], [redOgre]] });
      t.cast(0, 'Hue Lens', color(c));
      expect([pt(t, 'Test Ogre'), pt(t, 'Test Bear')], c).toStrictEqual([ogre, bearPt]);
    }
  });

  it('a permanent put there with no choice made makes no mana (CR 106.5), until the fix tool sets the colour', () => {
    const t = playTable({ battlefield: [[vein], []] });
    expect(chosen(t, 'Tinted Vein')).toStrictEqual({});
    const before = t.sc.state.players[0]!.pool.length;
    const first = manaOptions(t, 0, 'Tinted Vein');
    if (first.length > 0) t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Tinted Vein'), ability: 1, choice: 0 } as never);
    expect(t.sc.state.players[0]!.pool.length).toBe(before);
    fix(t, 0, { op: 'tap', obj: t.sc.id('Tinted Vein'), tapped: false });
    const events = fix(t, 1, { op: 'choice', obj: t.sc.id('Tinted Vein'), chosen: { color: 'G' } }).events;
    expect(chosen(t, 'Tinted Vein')).toStrictEqual({ color: 'G' });
    expect(events.map((ev) => logLine(t.sc.state, t.sc.lib, ev, ['Ann', 'Bo'])).join(' ')).toMatch(/fixes the game: sets what was chosen for Tinted Vein to green/);
    const green = t.sc.state.players[0]!.pool.filter((u) => u.type === 'G').length;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Tinted Vein'), ability: 1, choice: 0 } as never);
    expect(t.sc.state.players[0]!.pool.filter((u) => u.type === 'G').length).toBe(green + 1);
  });
});

describe('a creature type, and two (CR 614.12, 205.3m)', () => {
  const stone = readCard('Kin Stone', 'Artifact', '{2}', 'As Kin Stone enters, choose a creature type.\nCreatures you control of the chosen type get +1/+1.');
  const banner = readCard('Brass Banner', 'Legendary Artifact', '{3}',
    'As Brass Banner enters, choose two creatures types:\nCreatures you control of the chosen types get +1/+1 and trample. Creatures your opponents control of the chosen types get -1/-1.\n'
    + 'Whenever you cast a spell of the chosen types, draw a card.\nWhenever an opponent cast a spell of the chosen types, that player discards a card.');

  it('the types on the table are offered, any other can be typed; creatures of that type and no others', () => {
    const t = playTable({ hands: [[stone], []], battlefield: [[bear, elf], [creature('Their Bear', 'Beast', '2/2')]] });
    t.cast(0, 'Kin Stone', typing('Beast'));
    const asked = t.asked.find(entering)!;
    expect(asked.body).toMatchObject({ k: 'chooseType', free: true, options: ['Beast', 'Elf'] });
    expect(chosen(t, 'Kin Stone')).toStrictEqual({ types: ['Beast'] });
    expect([pt(t, 'Test Bear'), pt(t, 'Test Elf'), pt(t, 'Their Bear')]).toStrictEqual(['3/3', '1/1', '2/2']);
  });

  it('the other way: a type typed in small letters, of which only the Elf is', () => {
    const t = playTable({ hands: [[stone], []], battlefield: [[bear, elf], []] });
    t.cast(0, 'Kin Stone', typing(' elf '));
    expect(chosen(t, 'Kin Stone')).toStrictEqual({ types: ['Elf'] });
    expect([pt(t, 'Test Bear'), pt(t, 'Test Elf')]).toStrictEqual(['2/2', '2/2']);
  });

  it('two types: both are asked for, creatures of either fit, yours up and theirs down', () => {
    const t = playTable({ hands: [[banner], []], battlefield: [[bear, elf, redOgre], [creature('Their Elf', 'Elf', '2/2')]] });
    t.cast(0, 'Brass Banner', typing('Beast', 'Elf'));
    expect(t.asked.filter(entering)).toHaveLength(2);
    // The second question no longer offers the first answer.
    expect(t.asked.filter(entering)[1]!.body).toMatchObject({ options: ['Elf', 'Ogre'] });
    expect(chosen(t, 'Brass Banner')).toStrictEqual({ types: ['Beast', 'Elf'] });
    expect([pt(t, 'Test Bear'), pt(t, 'Test Elf'), pt(t, 'Test Ogre'), pt(t, 'Their Elf')]).toStrictEqual(['3/3', '2/2', '3/3', '1/1']);
    expect(keywords(t, 'Test Bear')).toContain('trample');
    expect(keywords(t, 'Test Ogre')).not.toContain('trample');
  });

  it('"a spell of the chosen types": yours draws, an opponent\'s makes them discard, any other spell does neither', () => {
    const mine = playTable({ hands: [[banner, creature('Cast Bear', 'Beast', '2/2'), creature('Cast Ogre', 'Ogre', '3/3')], []], libraries: [deck(), deck()] });
    mine.cast(0, 'Brass Banner', typing('Beast', 'Elf'));
    const hand = mine.hand(0).length;
    mine.cast(0, 'Cast Ogre');
    expect(mine.hand(0).length).toBe(hand - 1);
    mine.cast(0, 'Cast Bear');
    // One card left the hand, one was drawn.
    expect(mine.hand(0).length).toBe(hand - 2 + 1);
    const theirs = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[], []], hands: [[banner], [creature('Their Cast Elf', 'Elf', '1/1'), creature('Their Cast Ogre', 'Ogre', '3/3'), bear]], libraries: [deck(), deck()] });
    fix(theirs, 0, { op: 'move', obj: theirs.sc.id('Brass Banner'), to: 'battlefield', pos: 'top', controller: 0, tapped: false });
    theirs.settle();
    // Put there by a fix: nothing was chosen, so nothing fits and nobody discards.
    theirs.cast(1, 'Their Cast Elf');
    expect(theirs.hand(1).length).toBe(2);
    fix(theirs, 0, { op: 'choice', obj: theirs.sc.id('Brass Banner'), chosen: { types: ['Ogre', 'Wizard'] } });
    theirs.cast(1, 'Their Cast Ogre');
    // The Ogre left the hand, and the Bear was discarded for it.
    expect(theirs.hand(1).length).toBe(0);
    expect(theirs.sc.find('Test Bear').zone).toBe('graveyard');
  });
});

describe('a card name (CR 614.12, 201.3)', () => {
  const ward = readCard('Name Ward', 'Artifact', '{2}', 'As Name Ward enters, choose a card name.\nSpells with the chosen name cost {2} more to cast.');
  const changes = (t: PlayTable, seat: Seat, name: string): string[] => spellCostChanges(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id(name)), seat, 0).notes;

  it('the names everyone can see are offered, never a card in a hand; spells of that name cost more, others do not', () => {
    const t = playTable({ hands: [[ward, bear, elf], []], battlefield: [[redOgre], []] });
    t.cast(0, 'Name Ward', typing('Test Bear'));
    const asked = t.asked.find(entering)!;
    expect(asked.body).toMatchObject({ k: 'chooseType', free: true });
    expect(asked.body.k === 'chooseType' && asked.body.options).toStrictEqual(['Name Ward', 'Test Ogre']);
    expect(chosen(t, 'Name Ward')).toStrictEqual({ name: 'Test Bear' });
    expect(changes(t, 0, 'Test Bear')).toStrictEqual(['{2} more (Name Ward)']);
    expect(changes(t, 0, 'Test Elf')).toStrictEqual([]);
  });

  it('the other way: the other name', () => {
    const t = playTable({ hands: [[ward, bear, elf], []] });
    t.cast(0, 'Name Ward', typing('test elf'));
    expect(changes(t, 0, 'Test Bear')).toStrictEqual([]);
    expect(changes(t, 0, 'Test Elf')).toStrictEqual(['{2} more (Name Ward)']);
  });
});

describe('a player, an opponent (CR 614.12)', () => {
  const rival = readCard('Marked Rival', 'Artifact', '{2}', 'As Marked Rival enters the battlefield, choose a player.\nSpells you cast that target the chosen player cost {1} less to cast.');
  const idol = readCard('Grudge Idol', 'Artifact', '{2}', 'As Grudge Idol enters, choose an opponent.\nAt the beginning of your upkeep, the chosen player loses 1 life.');
  const jab = written('Test Jab', 'Instant', '{1}{R}', 'Test Jab deals 2 damage to target player.');
  /** Casts Test Jab at a player and returns what the payment said changed its cost. */
  const jabAt = (t: PlayTable, seat: Seat): string[] => {
    let said: string[] = [];
    t.cast(0, 'Test Jab', both(aimAt([seat]), (p): Answer | undefined => { if (p.body.k === 'pay') said = p.body.changes ?? []; return undefined; }));
    return said;
  };

  it('a player: any of them, yourself included; spells that target that player cost less, others do not', () => {
    const t = playTable({ hands: [[rival, jab], []] });
    const events = t.cast(0, 'Marked Rival', player(1));
    expect(kinds(events, 'chosen')).toMatchObject([{ seat: 0, player: 1 }]);
    expect(t.asked.find(entering)!.body).toMatchObject({ k: 'choosePlayer', options: [0, 1] });
    expect(chosen(t, 'Marked Rival')).toStrictEqual({ player: 1 });
    expect(jabAt(t, 1)).toStrictEqual(['{1} less (Marked Rival)']);
  });

  it('the other way: the spell is aimed at the player who was not chosen', () => {
    const t = playTable({ hands: [[rival, jab], []] });
    t.cast(0, 'Marked Rival', player(1));
    expect(jabAt(t, 0)).toStrictEqual([]);
    const self = playTable({ hands: [[rival, jab], []] });
    self.cast(0, 'Marked Rival', player(0));
    expect(jabAt(self, 0)).toStrictEqual(['{1} less (Marked Rival)']);
  });

  it('an opponent: never yourself; that player loses the life each upkeep, the other opponent does not', () => {
    for (const [pick, lives] of [[2, [40, 40, 39]], [1, [40, 39, 40]]] as const) {
      const t = playTable({ players: 3, hands: [[idol], [], []], libraries: [deck(), deck(), deck()] });
      t.cast(0, 'Grudge Idol', player(pick));
      expect(t.asked.find(entering)!.body).toMatchObject({ k: 'choosePlayer', options: [1, 2] });
      until(t, mainOf(0, t.sc.state.turn.number));
      expect([t.life(0), t.life(1), t.life(2)], 'chose ' + pick).toStrictEqual(lives);
    }
  });

  it('with one opponent nobody is asked; a permanent that left and came back by a fix has no chosen player', () => {
    const t = playTable({ hands: [[idol], []], libraries: [deck(), deck()] });
    t.cast(0, 'Grudge Idol');
    expect(t.asked.filter(entering)).toHaveLength(0);
    expect(chosen(t, 'Grudge Idol')).toStrictEqual({ player: 1 });
    // It leaves (CR 400.7: a new object) and is put back by hand: nothing is chosen for the new permanent.
    fix(t, 0, { op: 'move', obj: t.sc.id('Grudge Idol'), to: 'hand', pos: 'top', controller: null, tapped: false });
    expect(chosen(t, 'Grudge Idol')).toStrictEqual({});
    fix(t, 0, { op: 'move', obj: t.sc.id('Grudge Idol'), to: 'battlefield', pos: 'top', controller: 0, tapped: false });
    t.settle();
    expect(chosen(t, 'Grudge Idol')).toStrictEqual({});
    until(t, mainOf(0, t.sc.state.turn.number));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 40]);
  });
});

describe('anchor words (CR 614.12b)', () => {
  const road = readCard('Split Road', 'Enchantment', '{2}',
    'As Split Road enters, choose Dawn or Dusk:\n• Dawn — At the beginning of your upkeep, create a 1/1 white Human Soldier creature token.\n• Dusk — Creatures you control get +1/+0 and gain trample.');
  const path = readCard('Pick a Path', 'Legendary Enchantment', '{2}',
    'When Pick a Path enters, choose Dusk or Dawn.\nDusk — Creatures you control get +1/+1.\nDawn — If one or more creature tokens would be created under your control, twice that many of those tokens are created instead.');
  const muster = written('Test Muster', 'Sorcery', '{W}', 'Create a 1/1 white Soldier creature token.');
  const tokens = (t: PlayTable): number => Object.values(t.sc.state.objects).filter((o) => o.kind === 'token' && o.zone === 'battlefield').length;

  it('Dusk: only the line under Dusk is an ability of the permanent', () => {
    const t = playTable({ hands: [[road], []], battlefield: [[bear], []], libraries: [deck(), deck()] });
    t.cast(0, 'Split Road', typing('Dusk'));
    expect(t.asked.find(entering)!.body).toMatchObject({ k: 'chooseType', free: false, options: ['Dawn', 'Dusk'] });
    expect(chosen(t, 'Split Road')).toStrictEqual({ word: 'Dusk' });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Split Road')).abilities.map((a) => a.ir.onlyIfWord)).toStrictEqual([undefined, 'Dusk']);
    expect(pt(t, 'Test Bear')).toBe('3/2');
    expect(keywords(t, 'Test Bear')).toContain('trample');
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(tokens(t)).toBe(0);
  });

  it('Dawn: the token each upkeep, and no pump', () => {
    const t = playTable({ hands: [[road], []], battlefield: [[bear], []], libraries: [deck(), deck()] });
    t.cast(0, 'Split Road', typing('Dawn'));
    expect(pt(t, 'Test Bear')).toBe('2/2');
    expect(keywords(t, 'Test Bear')).not.toContain('trample');
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(tokens(t)).toBe(1);
  });

  it('with no word chosen neither line applies; the fix tool sets the word, changes it and clears it', () => {
    const t = playTable({ battlefield: [[road, bear], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Split Road')).abilities).toHaveLength(1);
    expect(pt(t, 'Test Bear')).toBe('2/2');
    fix(t, 0, { op: 'choice', obj: t.sc.id('Split Road'), chosen: { word: 'Dusk' } });
    expect(pt(t, 'Test Bear')).toBe('3/2');
    fix(t, 0, { op: 'choice', obj: t.sc.id('Split Road'), chosen: { word: 'Dawn' } });
    expect(pt(t, 'Test Bear')).toBe('2/2');
    fix(t, 0, { op: 'choice', obj: t.sc.id('Split Road'), chosen: { word: 'dusk' } });
    expect(pt(t, 'Test Bear')).toBe('3/2');
    fix(t, 0, { op: 'choice', obj: t.sc.id('Split Road'), chosen: {} });
    expect(chosen(t, 'Split Road')).toStrictEqual({});
    expect(pt(t, 'Test Bear')).toBe('2/2');
  });

  it('a fix that is not a choice is refused, and one for a card that is not a permanent', () => {
    const t = playTable({ battlefield: [[road], []], hands: [[bear], []] });
    const id = t.sc.id('Split Road');
    expect(t.d.refuse(0, { t: 'fix', op: { op: 'choice', obj: id, chosen: { color: 'purple' } } } as never)).toMatch(/not a choice/);
    expect(t.d.refuse(0, { t: 'fix', op: { op: 'choice', obj: id, chosen: { player: 7 } } } as never)).toMatch(/no such player/);
    expect(t.d.refuse(0, { t: 'fix', op: { op: 'choice', obj: id, chosen: { other: 1 } } } as never)).toMatch(/not a choice/);
    expect(t.d.refuse(0, { t: 'fix', op: { op: 'choice', obj: t.sc.id('Test Bear'), chosen: { word: 'Dawn' } } } as never)).toMatch(/not a permanent/);
  });

  it('"When ~ enters, choose ...": a trigger; until it resolves neither word holds, then Dawn doubles the tokens', () => {
    const t = playTable({ hands: [[path, muster], []], battlefield: [[bear], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Pick a Path'), face: 'front' });
    while (t.sc.find('Pick a Path').zone !== 'battlefield') {
      const s = t.sc.state;
      if (s.pending) { const seat = s.pending.prompts[0]!.seat; t.d.act(seat, { t: 'answer', prompt: s.pending.prompts[0]!.id, answer: s.pending.prompts[0]!.default }); } else t.d.pass(s.turn.priority!);
    }
    // On the battlefield with its trigger still to resolve: nothing chosen, neither line applies.
    expect(chosen(t, 'Pick a Path')).toStrictEqual({});
    expect(pt(t, 'Test Bear')).toBe('2/2');
    t.settle((p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Dawn' } : undefined));
    expect(chosen(t, 'Pick a Path')).toStrictEqual({ word: 'Dawn' });
    expect(pt(t, 'Test Bear')).toBe('2/2');
    t.cast(0, 'Test Muster');
    expect(tokens(t)).toBe(2);
  });

  it('the other way: Dusk pumps, and one token is one token', () => {
    const t = playTable({ hands: [[path, muster], []], battlefield: [[bear], []] });
    t.cast(0, 'Pick a Path', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Dusk' } : undefined));
    expect(chosen(t, 'Pick a Path')).toStrictEqual({ word: 'Dusk' });
    expect(pt(t, 'Test Bear')).toBe('3/3');
    t.cast(0, 'Test Muster');
    expect(tokens(t)).toBe(1);
  });
});

describe('the choice belongs to the permanent (CR 607.2d, 400.7, 707.2)', () => {
  const lens = readCard('Hue Lens', 'Artifact', '{2}', 'As Hue Lens enters, choose a color.\nCreatures of the chosen color get +1/+1.');

  it('it is public: every seat and a spectator see it on the card; it is gone when the permanent leaves', () => {
    const t = playTable({ hands: [[lens], []], battlefield: [[], [redOgre]] });
    t.cast(0, 'Hue Lens', color('R'));
    const id = t.sc.id('Hue Lens');
    for (const seat of [0, 1, null]) {
      expect(viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((o) => o.id === id)?.chosen, 'seat ' + seat).toStrictEqual({ color: 'R' });
    }
    // A permanent with no choice has no such field at all.
    expect('chosen' in viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.id === t.sc.id('Test Ogre'))!).toBe(false);
    expect(pt(t, 'Test Ogre')).toBe('4/4');
    fix(t, 0, { op: 'move', obj: id, to: 'hand', pos: 'top', controller: null, tapped: false });
    expect(chosen(t, 'Hue Lens')).toStrictEqual({});
    expect(viewFor(t.sc.state, t.sc.lib, 0).hand.find((o) => o.def?.name === 'Hue Lens')?.chosen).toBeUndefined();
    expect(pt(t, 'Test Ogre')).toBe('3/3');
    // Cast again: asked again, and the new answer is the one that counts.
    t.cast(0, 'Hue Lens', color('G'));
    expect(chosen(t, 'Hue Lens')).toStrictEqual({ color: 'G' });
    expect(pt(t, 'Test Ogre')).toBe('3/3');
  });

  it('a token copy makes its own choice as it enters', () => {
    const mirror = written('Test Mirror', 'Sorcery', '{2}{U}', "Create a token that's a copy of target artifact.");
    const t = playTable({ hands: [[lens, mirror], []], battlefield: [[bear], [redOgre]] });
    t.cast(0, 'Hue Lens', color('R'));
    let asked = 0;
    t.cast(0, 'Test Mirror', both(aimAt(['Hue Lens']), (p) => { if (entering(p)) asked++; return entering(p) && p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'G' } : undefined; }));
    expect(asked).toBe(1);
    const copy = Object.values(t.sc.state.objects).find((o) => o.kind === 'token' && o.zone === 'battlefield')!;
    expect(chosenOf(copy)).toStrictEqual({ color: 'G' });
    expect(chosenOf(t.sc.all('Hue Lens').find((o) => o.kind === 'card'))).toStrictEqual({ color: 'R' });
    expect([pt(t, 'Test Ogre'), pt(t, 'Test Bear')]).toStrictEqual(['4/4', '3/3']);
  });
});
