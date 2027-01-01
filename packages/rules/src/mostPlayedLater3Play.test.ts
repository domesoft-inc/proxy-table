// Well-played cards once more, one construct each, read from invented text and played.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countersOf, countNamed, pick, playedWhole, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import type { GameState } from './state.js';
import { compileText } from './text/compile.js';
import { isAutomatic } from './effects.js';

const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{0}') => readCard(name, type, cost, text, pt);
const spell = (text: string, name = 'Test Spell', cost = '{0}', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{0}') => readCard(name, type, cost, text);
const auto = (text: string, isSpell: boolean): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const byHand = (isSpell: boolean, ...texts: string[]): void => { for (const text of texts) expect(auto(text, isSpell), text).toBe(false); };
const until = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 600 && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const named = (t: PlayTable, name: string) => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === name);
const deck = (n: number, tag: string) => Array.from({ length: n }, (_, i) => being(tag + i));

it('a token comes in blocking the creature that was blocked, and fights it (CR 509.4)', () => {
  const text = "Whenever ~ blocks a creature, create a 1/1 white Cat Soldier creature token with vigilance that's blocking that creature.";
  byHand(false, text.replace('that creature.', 'a creature.'), text.replace("that's blocking that creature", "that's blocking it and another creature"));
  const t = playedWhole({ battlefield: [[being('King', '1/4', text)], [being('Ox', '3/2'), being('Elk', '3/3')]], libraries: [deck(4, 'A'), deck(4, 'B')], turn: { active: 1 } });
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main2', (p) => p.body.k === 'attackers' ? { k: 'attackers', attacks: ['Ox', 'Elk'].map((n) => ({ id: t.sc.id(n), target: { player: 0 } })) }
    : p.body.k === 'blockers' ? { k: 'blockers', blocks: [{ id: t.sc.id('King'), attackers: [t.sc.id('Ox')] }] } : undefined);
  // 1 and 1 kill the Ox; the Elk came through.
  expect([t.sc.find('Ox').zone, t.sc.find('Elk').zone, t.sc.state.players[0]?.life]).toEqual(['graveyard', 'battlefield', 37]);
});

it('a counter chosen on a permanent or a suspended card comes off or gets another (CR 122.1)', () => {
  const text = 'Choose a counter on target permanent or suspended card. Remove that counter from that permanent or card or put another of those counters on it.';
  byHand(true, text.replace('target permanent or suspended card', 'two target permanents'), text.replace('Remove that counter', 'Move that counter'));
  for (const [k, n] of [[0, 1], [1, 3], [2, 0], [3, 2]] as const) {
    const t = playedWhole({ battlefield: [[being('Ox')], []], hands: [[spell(text, 'Clock')], []] });
    Object.assign(t.sc.find('Ox').counters, { '+1/+1': 2, charge: 1 });
    t.cast(0, 'Clock', (p, x) => (p.body.k === 'modes' ? { k: 'modes', modes: [k] } : aimAt(['Ox'])(p, x)));
    expect(t.sc.find('Ox').counters[k < 2 ? '+1/+1' : 'charge'] ?? 0).toBe(n);
  }
});

it('the spell that was cast is exiled with time counters and its copy stays (CR 702.62, 707.10)', () => {
  const text = "Whenever you cast your second spell each turn, copy it, then exile the spell you cast with four time counters on it. If it doesn't have suspend, it gains suspend.";
  const t = playedWhole({ battlefield: [[being('Monk', '2/2', text)], []], hands: [[being('First'), spell('You gain 3 life.', 'Balm'), being('Third'), being('Fourth')], []] });
  t.cast(0, 'First');
  t.cast(0, 'Balm');
  expect([t.sc.state.players[0]?.life, t.sc.find('Balm').zone, t.sc.find('Balm').counters.time, of(t, 'Balm').keywords]).toEqual([43, 'exile', 4, ['suspend']]);
  t.cast(0, 'Third');
  expect(t.sc.find('Third').zone).toBe('battlefield');
});

it('one of the Equipment just put onto the battlefield is attached (CR 603.12)', () => {
  const text = 'When ~ enters, look at the top four cards of your library. You may put any number of Equipment cards from among them onto the battlefield. Put the rest on the bottom of your library in a random order. When you put one or more Equipment onto the battlefield this way, you may attach one of them to a Samurai you control.';
  byHand(false, text.replace('When you put one or more Equipment', 'When you put one or more artifacts'), text.replace('attach one of them', 'attach two of them'));
  const sword = (n: string) => thing(n, 'Equipped creature gets +2/+0.\nEquip {3}', 'Artifact — Equipment');
  const play = (take: string[]) => {
    const t = playedWhole({ battlefield: [[being('Ronin', '1/1', '', 'Creature — Human Samurai'), being('Ox')], []], hands: [[being('Master', '6/6', text, 'Creature — Human Samurai')], []], libraries: [[sword('Axe'), sword('Bow'), being('A'), being('B'), being('C')], []] });
    const asked: string[] = [];
    t.cast(0, 'Master', (p) => {
      asked.push(p.body.k);
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.body.k !== 'chooseObjects') return undefined;
      const names = take.length > 0 && p.body.max > 1 ? take : ['Bow', 'Ronin'];
      return { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)).slice(0, p.body.max) };
    });
    return { t, asked };
  };
  const { t } = play(['Axe', 'Bow']);
  expect([countNamed(t, 'Axe'), countNamed(t, 'Bow'), of(t, 'Ronin').power, t.sc.find('Bow').attachedTo]).toEqual([1, 1, 3, { obj: t.sc.id('Ronin') }]);
});

it('for each color a Dragon of it gets a counter, and five different ones win (CR 105.1)', () => {
  const text = 'When ~ enters, for each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1 counters on five Dragons this way, you win the game.';
  expect(auto(text.replace(/ If you put.*/, ''), false)).toBe(true);
  byHand(false, text.replace('on five Dragons', 'on five creatures'), text.replace(' of that color', ''));
  const dragon = (n: string, cost: string) => readCard(n, 'Creature — Dragon', cost, '', '4/4');
  const two = playedWhole({ battlefield: [[dragon('Gold', '{W}{U}'), dragon('Coal', '{B}'), dragon('Ash', '{B}'), being('Ox', '2/2', '', 'Creature — Ox', '{G}')], [dragon('Theirs', '{R}')]], hands: [[thing('Call', text, 'Enchantment')], []] });
  two.cast(0, 'Call', pick('Ash'));
  expect(['Gold', 'Coal', 'Ash', 'Ox', 'Theirs'].map((n) => two.sc.find(n).counters['+1/+1'] ?? 0)).toEqual([2, 0, 1, 0, 0]);
  const five = playedWhole({ battlefield: [['W', 'U', 'B', 'R', 'G'].map((c) => dragon(c + 'drake', '{' + c + '}')), []], hands: [[thing('Call', text, 'Enchantment')], []] });
  five.cast(0, 'Call', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect(five.sc.state.stage).not.toBe('playing');
});

it('an Equipment for planeswalkers makes one a creature that is no planeswalker (CR 205.1b, 306.4)', () => {
  const text = "Equipped creature gets +1/+1 for each counter on it.\nEquipped permanent isn't a planeswalker and is a creature in addition to its other types.\nEquip planeswalker {0}\nEquip {3}";
  byHand(false, "Equipped permanent isn't a land and is a creature in addition to its other types.");
  const t = playedWhole({ battlefield: [[thing('Gift', text, 'Legendary Artifact — Equipment'), readCard('Sage', 'Legendary Planeswalker — Sage', '{3}', '[+1]: You gain 1 life.', undefined)], [being('Bear')]] });
  const sage = t.sc.find('Sage');
  sage.counters.loyalty = 4;
  const equip = of(t, 'Gift').abilities.findIndex((a) => a.ir.kind === 'activated');
  t.activate(0, 'Gift', equip, aimAt(['Sage']));
  expect([of(t, 'Sage').types, of(t, 'Sage').power, sage.attachedTo ?? null, t.sc.find('Gift').attachedTo]).toEqual([['creature'], 4, null, { obj: t.sc.id('Sage') }]);
  // Without loyalty it stays: it is no planeswalker. A loyalty ability still works.
  t.sc.find('Sage').counters.loyalty = 1;
  t.activate(0, 'Sage', 0);
  expect([of(t, 'Sage').power, t.sc.state.players[0]?.life]).toEqual([2, 41]);
});

it('a copy of one of the chosen creatures as big as all of them together (CR 707.9)', () => {
  const text = "When ~ enters, for each opponent, choose a creature that player controls. Create a token that's a copy of one of those creatures, except its power is equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures, and it's a colorless Eldrazi creature.";
  byHand(false, text.replace('total toughness', 'greatest toughness'));
  const t = playedWhole({ players: 3, battlefield: [[], [being('Ox', '2/3', 'Trample', 'Creature — Ox', '{R}')], [being('Elk', '4/1', 'Flying', 'Artifact Creature — Elk', '{G}')]], hands: [[being('Maw', '1/1', text)], [], []] });
  t.cast(0, 'Maw', (p) => (p.body.k === 'chooseObjects' && p.body.from.length === 2 ? { k: 'chooseObjects', objs: [t.sc.id('Elk')] } : undefined));
  const made = named(t, 'Elk').map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.controller === 0);
  expect([made?.power, made?.toughness, made?.types, made?.subtypes, made?.colors, made?.keywords]).toEqual([6, 4, ['creature'], ['Eldrazi'], [], ['flying']]);
});

it('damage is prevented as an opponent gets the creature, and whoever lost it draws (CR 615.5)', () => {
  const text = 'Berzerker — ~ attacks or blocks each combat if able.\nSigil of Corruption — When you lose control of ~, draw two cards.\nThe Betrayer — If damage would be dealt to ~, prevent that damage and an opponent of your choice gains control of it.';
  const bolt = (n: string, d = 5) => spell('~ deals ' + d + ' damage to target creature.', n, '{0}', 'Instant');
  const t = playedWhole({ battlefield: [[being('Brute', '5/1', text, 'Creature — Astartes Berzerker')], []], hands: [[bolt('Bolt'), spell('Destroy target creature.', 'Kill', '{0}', 'Instant')], []], libraries: [deck(6, 'A'), deck(6, 'B')] });
  t.cast(0, 'Bolt', aimAt(['Brute']));
  expect([of(t, 'Brute').controller, t.sc.find('Brute').damage, t.sc.state.zones.hand.map((h) => h.length)]).toEqual([1, 0, [3, 0]]);
  t.cast(0, 'Kill', aimAt(['Brute']));
  expect([t.sc.find('Brute').zone, t.sc.state.zones.hand.map((h) => h.length)]).toEqual(['graveyard', [2, 2]]);
});

it('what stops combat damage has both players draw half of it (CR 615.5)', () => {
  const text = '{T}: Until end of turn, target creature gains "If this creature would deal combat damage to a player, prevent that damage. This creature\'s controller and that player each draw half that many cards, rounded down."';
  const t = playedWhole({ battlefield: [[being('Sage', '0/4', text), being('Ox', '5/5')], []], libraries: [deck(6, 'A'), deck(6, 'B')] });
  t.activate(0, 'Sage', 0, aimAt(['Ox']));
  until(t, (s) => s.turn.step === 'main2', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Ox'), target: { player: 1 } }] } : undefined));
  expect([t.sc.state.players[1]?.life, t.sc.state.zones.hand.map((h) => h.length)]).toEqual([40, [2, 2]]);
});

it('your own exiled card and the cheaper ones may be played for nothing (CR 118.9)', () => {
  const text = 'At the beginning of your upkeep, each player exiles the top card of their library. Until end of turn, you may play the card you own exiled this way and each other card exiled this way with lesser mana value than it without paying their mana costs.';
  byHand(false, text.replace('with lesser mana value than it ', 'with lesser mana value '));
  const c = (n: string, mv: number) => being(n, '1/1', '', 'Creature — Bear', '{' + mv + '}');
  const t = playedWhole({ players: 4, battlefield: [[thing('Triad', text, 'Enchantment')], [], [], []], libraries: [[c('A', 3), c('A2', 1)], [c('B', 2), c('B2', 1), c('B3', 1)], [c('C', 3), c('C2', 1), c('C3', 1)], [c('D', 4), c('D2', 1), c('D3', 1)]], turn: { active: 3 } });
  until(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  for (const n of ['A', 'B']) { t.cast(0, n); expect(t.sc.find(n).zone).toBe('battlefield'); }
  for (const n of ['C', 'D']) expect(() => t.cast(0, n)).toThrow();
});

it('mana that copies the spell or ability it pays for (CR 106.6a, 707.10)', () => {
  const text = '{1}, {T}: Add {U}. When you spend this mana to cast a spell or activate an ability, copy that spell or ability. You may choose new targets for the copy.';
  const land = () => readCard('Palace', 'Land — Cave', '', '{T}: Add {U}. When you spend this mana to cast a spell or activate an ability, copy that spell or ability. You may choose new targets for the copy.');
  byHand(false, text.replace('copy that spell or ability.', 'copy target spell or ability.'));
  const tap = (t: PlayTable): void => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Palace'), ability: 0, choice: null }); };
  const t = playedWhole({ pools: ['', ''], battlefield: [[land()], []], hands: [[spell('You gain 3 life.', 'Balm', '{U}')], []] });
  tap(t); t.cast(0, 'Balm');
  expect(t.sc.state.players[0]?.life).toBe(46);
  const u = playedWhole({ pools: ['', ''], battlefield: [[land(), thing('Fount', '{U}: You gain 2 life.')], []] });
  tap(u); u.activate(0, 'Fount', 0);
  expect(u.sc.state.players[0]?.life).toBe(44);
});

it('creatures of a kind with one that convoked stay, artifacts and enchantments go (CR 205.3m, 702.51c)', () => {
  const text = 'Convoke\nExile all creatures except those that share a creature type with a creature that convoked this spell, all artifacts, and all enchantments.';
  const t = playedWhole({ pools: ['', ''], battlefield: [[being('Elf', '1/1', '', 'Creature — Elf')], [being('Druid', '1/1', '', 'Creature — Elf Druid'), being('Golem', '1/1', '', 'Artifact Creature — Elf'), thing('Veil', '', 'Enchantment'), being('Bear'), being('Ox', '2/2', '', 'Creature — Ox')]], hands: [[spell(text, 'Dust', '{1}')], []] });
  t.cast(0, 'Dust');
  const there = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
  expect(there).toEqual(['Druid', 'Elf']);
});

it('opponents who copy the spell give you one more copy each (CR 707.10)', () => {
  const text = 'Tempting offer — Choose target instant or sorcery spell. Each opponent may copy that spell and may choose new targets for the copy they control. You copy that spell once plus an additional time for each opponent who copied the spell this way. You may choose new targets for the copies you control.';
  byHand(true, text.replace('once plus an additional time', 'an additional time'));
  const t = playedWhole({ players: 3, battlefield: [[], [], []], hands: [[spell('You gain 3 life.', 'Balm', '{0}', 'Instant'), spell(text, 'Tempt', '{0}', 'Instant')], [], []] });
  t.put(0, 'Balm');
  t.cast(0, 'Tempt', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 2 } : aimAt(['Balm'])(p, x)));
  t.settle();
  expect(t.sc.state.players.map((p) => p.life)).toEqual([49, 40, 43]);
});

it('everything of yours on the stack is copied, spells first (CR 707.10)', () => {
  const text = 'Whenever you cast an Eldrazi spell, you may pay {0}. If you do, copy all spells you control, then copy all other activated and triggered abilities you control. You may choose new targets for the copies.';
  byHand(false, text.replace('copy all spells you control, then ', 'copy all spells, then '));
  const t = playedWhole({ battlefield: [[thing('Bell', 'Whenever you cast an Eldrazi spell, you gain 1 life.'), being('Fused', '2/5', text)], []], hands: [[being('Spawn', '1/1', '', 'Creature — Eldrazi')], []] });
  t.cast(0, 'Spawn', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  t.settle();
  expect([countNamed(t, 'Spawn'), t.sc.state.players[0]?.life]).toEqual([2, 42]);
});

it('a creature cast from the graveyard has a counter and one more type (CR 614.1c)', () => {
  const text = '{T}: You may cast a creature spell from your graveyard this turn. If you do, it enters with a finality counter on it and is a Vampire in addition to its other types.';
  byHand(false, text.replace('is a Vampire in addition to its other types', 'is a Vampire'));
  const t = playedWhole({ battlefield: [[thing('Tomb', text, 'Land')], []], graveyards: [[being('Ox', '2/2', '', 'Creature — Ox'), being('Elk')], []] });
  t.activate(0, 'Tomb', 0);
  t.cast(0, 'Ox');
  expect([of(t, 'Ox').subtypes, t.sc.find('Ox').counters.finality]).toEqual([['Ox', 'Vampire'], 1]);
  expect(() => t.cast(0, 'Elk')).toThrow();
});

it('an opponent is watched for a turn: a card if they left you alone, else soldiers (CR 603.7)', () => {
  const text = "At the beginning of your end step, choose an opponent. At the beginning of that player's next end step, you draw a card if they didn't attack you that turn. Otherwise, create three 1/1 white Human Soldier creature tokens.";
  for (const attacks of [false, true]) {
    const t = playedWhole({ battlefield: [[being('Prince', '3/3', text)], [being('Ox')]], libraries: [deck(6, 'A'), deck(6, 'B')] });
    until(t, (s) => s.turn.active === 1 && s.turn.step === 'end', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: attacks && p.seat === 1 ? [{ id: t.sc.id('Ox'), target: { player: 0 } }] : [] } : undefined));
    expect([t.sc.state.zones.hand[0]?.length, countNamed(t, 'Human Soldier')]).toEqual(attacks ? [0, 3] : [1, 0]);
  }
});

it('a die result less the cards in hand, with a row for nothing and less (CR 706.2, 706.3)', () => {
  const text = '{T}: Roll a d20 and subtract the number of cards in your hand. If the result is 0 or less, discard your hand.\n1—9 | Return a card at random from your graveyard to your hand.\n10—19 | Draw two cards.\n20 | Put a creature card from any graveyard onto the battlefield under your control. When that creature dies, its owner loses the game.';
  byHand(false, text.replace('0 or less', '3 or less'));
  const seen = new Set<string>();
  for (let seed = 1; seed <= 60; seed++) {
    const hand = seed % 3 === 0 ? [] : deck(7, 'H');
    const t = playedWhole({ seed, battlefield: [[thing('Deck', text)], []], hands: [hand, []], graveyards: [[], [being('Ghoul')]], libraries: [deck(6, 'A'), deck(6, 'B')] });
    t.activate(0, 'Deck', 0);
    const roll = t.sc.state.events.flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []))[0] as number;
    const n = t.sc.state.zones.hand[0]?.length;
    const want = roll <= 0 ? 0 : roll < 10 ? hand.length : roll < 20 ? hand.length + 2 : hand.length;
    expect([seed, roll, n, countNamed(t, 'Ghoul')]).toEqual([seed, roll, want, roll === 20 ? 1 : 0]);
    seen.add(roll <= 0 ? 'low' : roll < 10 ? 'one' : roll < 20 ? 'ten' : 'top');
  }
  expect(seen.size).toBeGreaterThan(2);
});

it('an opponent chosen as it turns over is the one whose loss wins (CR 607.2d)', () => {
  const back = written('Rival', 'Legendary Creature — Dragon', '', 'As this creature transforms into Rival, choose an opponent.\nWhen the chosen player loses the game, you win the game.', { pt: '8/8' });
  expect(back.extra.every((a) => a.conf === 'understood')).toBe(true);
  for (const chosen of [1, 2]) {
    const front = written('Warrior', 'Legendary Creature — Human', '{0}', '{T}: Transform ~.', { pt: '4/4', back });
    const t = playedWhole({ players: 4, battlefield: [[front], [], [], []], hands: [[spell('Target player loses the game.', 'Doom', '{0}', 'Instant')], [], [], []] });
    t.activate(0, 'Warrior', 0, (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: chosen } : undefined));
    t.cast(0, 'Doom', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.state.stage === 'playing').toBe(chosen === 2);
  }
});

it('a spell cast from hand is traded for the next card of its kind (CR 608.2g)', () => {
  const text = 'Whenever a player casts a spell from their hand, that player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type with it. That player may cast that card without paying its mana cost. Then they put all cards exiled with ~ on the bottom of their library in a random order.';
  byHand(false, text.replace('shares a card type with it', 'shares a card type with ~'));
  for (const yes of [true, false]) {
    const t = playedWhole({ battlefield: [[], [thing('Storm', text, 'Enchantment')]], hands: [[being('Ox')], []], libraries: [[thing('Rock', ''), spell('You gain 9 life.', 'Balm', '{3}'), being('Elk', '3/3', '', 'Creature — Elk', '{5}'), being('Last')], []] });
    t.cast(0, 'Ox', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
    expect([countNamed(t, 'Elk'), t.sc.find('Ox').zone, t.sc.state.zones.exile.length, t.sc.state.zones.library[0]?.length]).toEqual(yes ? [1, 'library', 0, 4] : [0, 'library', 0, 5]);
    expect(t.sc.find('Last').zone).toBe('library');
  }
});
