// Well-played cards once more, one construct each, read from invented text and played.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countersOf, countNamed, pick, playedWhole, readCard, type Chooser, type PlayTable } from './testing/play.js';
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
