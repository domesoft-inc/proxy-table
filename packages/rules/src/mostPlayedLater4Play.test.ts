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


it('a pump by the difference between power and toughness (CR 608.2h)', () => {
  const text = 'Whenever a creature you control attacks or blocks, it gets +X/+X until end of turn, where X is the difference between its power and toughness.';
  byHand(false, text.replace('its power and toughness', 'its power and its name'));
  const t = playedWhole({ battlefield: [[thing('Siege', text, 'Enchantment'), being('Wall', '1/4')], []], libraries: [deck(4, 'A'), deck(4, 'B')] });
  until(t, (s) => s.turn.step === 'declareBlockers' || s.turn.step === 'main2', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Wall'), target: { player: 1 } }] } : undefined));
  until(t, (s) => s.turn.step === 'main2');
  expect([of(t, 'Wall').power, of(t, 'Wall').toughness, t.sc.state.players[1]?.life]).toEqual([4, 7, 36]);
});

it('an instant or sorcery exiled as it resolves comes back to the hand at the end step (CR 614.1a, 603.7)', () => {
  const text = 'Whenever you cast an instant or sorcery spell that targets a creature you control, exile that card instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the beginning of the next end step.';
  byHand(false, text.replace('the next end step', 'combat on your next turn'));
  const make = () => playedWhole({ battlefield: [[thing('Shrine', text, 'Enchantment'), being('Ox')], [being('Elk')]], hands: [[spell('Target creature gets +1/+1 until end of turn.', 'Growth')], [spell('Counter target spell.', 'No', '{0}', 'Instant')]], libraries: [deck(4, 'A'), deck(4, 'B')] });
  const t = make();
  t.cast(0, 'Growth', aimAt(['Ox']));
  expect([t.sc.find('Growth').zone, of(t, 'Ox').power]).toEqual(['exile', 3]);
  until(t, (s) => s.turn.step === 'end');
  expect(t.sc.find('Growth').zone).toBe('hand');
  // Aimed at somebody else's, it is an ordinary spell; countered, it did not resolve.
  const other = make();
  other.cast(0, 'Growth', aimAt(['Elk']));
  expect(other.sc.find('Growth').zone).toBe('graveyard');
  const met = make();
  met.put(0, 'Growth', aimAt(['Ox']));
  met.d.act(0, { t: 'pass' });
  met.cast(1, 'No', aimAt(['Growth']));
  expect(met.sc.find('Growth').zone).toBe('graveyard');
});

it('a token copy of one of the other permanents a spell targets (CR 115.1, 707.2)', () => {
  const text = "Whenever you cast an instant or sorcery spell, if it targets one or more other permanents you control, create a token that's a copy of one of those permanents.";
  byHand(false, text.replace('one of those permanents', 'one of those players'));
  const t = playedWhole({ battlefield: [[being('Mime', '3/3', text), being('Ox'), being('Elk')], [being('Foe')]], hands: [[spell('Up to three target creatures get +1/+1 until end of turn.', 'Rally')], []] });
  t.cast(0, 'Rally', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Elk')] } : aimAt(['Mime', 'Elk', 'Foe'])(p, x)));
  expect(['Mime', 'Ox', 'Elk', 'Foe'].map((n) => named(t, n).length)).toEqual([1, 1, 2, 1]);
  const alone = playedWhole({ battlefield: [[being('Mime', '3/3', text), being('Ox')], [being('Foe')]], hands: [[spell('Up to three target creatures get +1/+1 until end of turn.', 'Rally')], []] });
  alone.cast(0, 'Rally', aimAt(['Mime', 'Foe']));
  expect(['Mime', 'Ox', 'Foe'].map((n) => named(alone, n).length)).toEqual([1, 1, 1]);
});

it('+1/+1 for each of a list of abilities a creature has', () => {
  const text = 'At the beginning of each combat, until end of turn, each other creature you control gets +1/+1 if it has flying, +1/+1 if it has first strike, and so on for haste, vigilance, and partner.';
  byHand(false, text.replace('and so on for', 'and +2/+2 for each of'));
  const t = playedWhole({ battlefield: [[being('Queen', '6/6', text + '\nFlying'), being('Ox', '2/2', 'Flying, vigilance'), being('Elk'), being('Yak', '2/2', 'First strike, haste, trample\nPartner')], [being('Foe', '2/2', 'Flying')]], libraries: [deck(4, 'A'), deck(4, 'B')] });
  until(t, (s) => s.turn.step === 'main2');
  expect(['Queen', 'Ox', 'Elk', 'Yak', 'Foe'].map((n) => of(t, n).power)).toEqual([6, 4, 2, 5, 2]);
});

it('a creature comes back as a Treasure that is nothing else (CR 205.1a)', () => {
  const text = `Whenever a nontoken creature an opponent controls dies, you may pay {1}. If you do, return that card to the battlefield tapped under your control. It's a Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color," and it loses all other card types.`;
  const t = playedWhole({ battlefield: [[thing('Gaze', text, 'Enchantment')], [being('Ox', '2/2', 'Flying')]], hands: [[spell('Destroy target creature.', 'Doom')], []] });
  t.cast(0, 'Doom', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt(['Ox'])(p, x)));
  const ox = of(t, 'Ox');
  expect([ox.zone, ox.controller, ox.types, ox.subtypes, t.sc.find('Ox').status.tapped, ox.keywords]).toEqual(['battlefield', 0, ['artifact'], ['Treasure'], true, ['flying']]);
});

it('all creatures phase out while an enchantment is there, one counter for each (CR 702.26, 610.3)', () => {
  const text = 'When ~ enters, untap all creatures, then those creatures phase out until ~ leaves the battlefield. Put a time counter on ~ for each creature that phased out this way.';
  byHand(false, text.replace('for each creature that phased out this way', 'for each creature that phased in this way'));
  const t = playedWhole({ battlefield: [[being('Ox')], [being('Elk'), being('Yak')]], hands: [[thing('Halt', text, 'Enchantment'), spell('Destroy target enchantment.', 'Break')], []], libraries: [deck(6, 'A'), deck(6, 'B')] });
  t.sc.find('Elk').status.tapped = true;
  t.cast(0, 'Halt');
  expect([named(t, 'Ox').length + named(t, 'Elk').length + named(t, 'Yak').length, t.sc.find('Halt').counters.time]).toEqual([0, 3]);
  // They stay away through the untap step of their player.
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  expect(named(t, 'Elk').length).toBe(0);
  until(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  t.cast(0, 'Break', aimAt(['Halt']));
  expect([named(t, 'Ox').length, named(t, 'Elk').length, named(t, 'Yak').length, t.sc.find('Elk').status.tapped]).toEqual([1, 1, 1, false]);
});

it('a spell gains lifelink, or a creature is destroyed only if none is stronger (CR 608.2h)', () => {
  const gains = 'Whenever you cast an instant or sorcery spell, that spell gains deathtouch and lifelink.';
  const t = playedWhole({ battlefield: [[being('Judge', '3/4', gains)], [being('Ox', '5/5'), being('Elk', '6/6')]], hands: [[spell('~ deals 2 damage to target creature.', 'Spark'), spell('Destroy target creature if no other creature has greater power.', 'Fall'), spell('Destroy target creature if no other creature has greater power.', 'Fall2')], []] });
  byHand(true, 'Destroy target creature if no other creature has greater toughness.');
  t.cast(0, 'Fall', aimAt(['Ox']));
  expect(t.sc.find('Ox').zone).toBe('battlefield');
  t.cast(0, 'Fall2', aimAt(['Elk']));
  expect(t.sc.find('Elk').zone).toBe('graveyard');
  t.cast(0, 'Spark', aimAt(['Ox']));
  expect([t.sc.find('Ox').zone, t.sc.state.players[0]?.life]).toEqual(['graveyard', 42]);
});

it('the strongest creature, or one as strong, draws a card as it attacks', () => {
  const text = 'Whenever equipped creature attacks, that creature gets +1/+0 until end of turn. Then if it has the greatest power or is tied for greatest power among creatures on the battlefield, draw a card.\nEquip {0}';
  byHand(false, text.replace('among creatures on the battlefield', 'among creatures in your graveyard'));
  for (const [foe, n] of [['3/3', 1], ['4/4', 0]] as const) {
    const t = playedWhole({ battlefield: [[thing('Mallet', text, 'Artifact — Equipment'), being('Ox')], [being('Elk', foe)]], libraries: [deck(4, 'A'), deck(4, 'B')] });
    t.activate(0, 'Mallet', of(t, 'Mallet').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Ox']));
    until(t, (s) => s.turn.step === 'main2', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Ox'), target: { player: 1 } }] } : undefined));
    expect(t.hand(0).length).toBe(n === 1 && foe === '3/3' ? 1 : 0);
  }
});

it('an ability is countered, and its permanent destroyed or silenced (CR 701.6a, 608.2c)', () => {
  const slay = "Counter target activated or triggered ability from an artifact or enchantment source. If a permanent's ability is countered this way, destroy that permanent.";
  const hush = "Counter target activated or triggered ability. If a permanent's ability is countered this way, activated abilities of that permanent can't be activated this turn.";
  byHand(true, slay.replace('destroy that permanent', 'destroy target permanent'), hush.replace('ability. If', 'ability or spell. If'));
  for (const [text, where] of [[slay, 'graveyard'], [hush, 'battlefield']] as const) {
    const t = playedWhole({ battlefield: [[thing('Orb', '{0}: You gain 1 life.')], []], hands: [[], [spell(text, 'Stop', '{0}', 'Instant')]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Orb'), ability: 0 });
    t.d.act(0, { t: 'pass' });
    const ability = t.sc.state.zones.stack.at(-1) as string;
    t.cast(1, 'Stop', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: ability }]] } : undefined));
    expect([t.sc.state.players[0]?.life, t.sc.find('Orb').zone]).toEqual([40, where]);
    if (where === 'battlefield') expect(() => t.activate(0, 'Orb', 0)).toThrow();
  }
});

it('an opponent at random or a planeswalker of theirs is dealt the damage (CR 608.2d)', () => {
  const text = "Whenever you cast your first spell each turn, choose an opponent at random. ~ deals damage equal to that spell's mana value to that player or a planeswalker that player controls.";
  byHand(false, text.replace('an opponent at random', 'an opponent'));
  for (const walker of [false, true]) {
    const t = playedWhole({ battlefield: [[being('Imp', '2/3', text)], [readCard('Sage', 'Legendary Planeswalker — Sage', '{3}', '[+1]: You gain 1 life.', undefined)]], hands: [[being('Giant', '3/3', '', 'Creature — Giant', '{3}')], []] });
    t.sc.find('Sage').counters.loyalty = 5;
    t.cast(0, 'Giant', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: walker ? [t.sc.id('Sage')] : [] } : undefined));
    expect([t.sc.state.players[1]?.life, t.sc.find('Sage').counters.loyalty]).toEqual(walker ? [40, 2] : [37, 5]);
  }
});

it('an opponent gives you one of two cards, and the other is kept in exile with a counter', () => {
  const text = '[+1]: Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a silver counter on it.\n[−1]: Put a card you own with a silver counter on it from exile into your hand.';
  byHand(false, text.replace('exile the other with', 'exile the others with'));
  const t = playedWhole({ battlefield: [[readCard('Smith', 'Legendary Planeswalker — Smith', '{4}', text, undefined)], []], libraries: [[being('Ant'), being('Bee'), being('Cow')], deck(4, 'B')] });
  t.sc.find('Smith').counters.loyalty = 5;
  t.activate(0, 'Smith', 0, (p) => (p.body.k === 'chooseObjects' && p.body.max === 1 && p.body.from.includes(t.sc.id('Bee')) ? { k: 'chooseObjects', objs: [t.sc.id('Bee')] } : undefined));
  expect([t.sc.find('Bee').zone, t.sc.find('Ant').zone, t.sc.find('Ant').counters.silver]).toEqual(['hand', 'exile', 1]);
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  until(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  t.activate(0, 'Smith', 1);
  expect(t.sc.find('Ant').zone).toBe('hand');
});

it('as many dice as were paid for, and a counter for each spot (CR 706.2)', () => {
  const text = 'As ~ enters, roll X d6. It enters with a number of +1/+1 counters on it equal to the total of those results.';
  byHand(false, text.replace('the total of those results', 'the highest of those results'));
  const t = playedWhole({ battlefield: [[], []], hands: [[readCard('Hydra', 'Creature — Hydra', '{X}', text, '0/0')], []] });
  t.cast(0, 'Hydra', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
  const n = t.sc.find('Hydra').counters['+1/+1'] ?? 0;
  expect(n >= 3 && n <= 18).toBe(true);
});

it('a planeswalker called by the first word of its name gets the counter (CR 201.5)', () => {
  const t = playedWhole({ battlefield: [[readCard('Orrin Wrathful', 'Legendary Planeswalker — Orrin', '{4}', 'Whenever you gain life, put a loyalty counter on Orrin.', undefined)], []], hands: [[spell('You gain 3 life.', 'Balm')], []] });
  t.sc.find('Orrin Wrathful').counters.loyalty = 2;
  t.cast(0, 'Balm');
  expect(t.sc.find('Orrin Wrathful').counters.loyalty).toBe(3);
});

it('all but one counter comes off, one life for each (CR 122.1)', () => {
  const text = 'At the beginning of your upkeep, double the number of +1/+1 counters on ~ if its power is 16 or less. Otherwise, remove all but one +1/+1 counter from it, then you gain 1 life for each +1/+1 counter removed this way.';
  byHand(false, text.replace('all but one +1/+1 counter', 'all but two +1/+1 counters'));
  for (const [had, now, life] of [[14, 28, 40], [15, 1, 54]] as const) {
    const t = playedWhole({ battlefield: [[], [being('Gran', '2/2', text)]], libraries: [deck(4, 'A'), deck(4, 'B')] });
    t.sc.find('Gran').counters['+1/+1'] = had;
    until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect([t.sc.find('Gran').counters['+1/+1'], t.sc.state.players[1]?.life]).toEqual([now, life]);
  }
});

it('the land that is found comes with a stun counter', () => {
  const text = 'When ~ enters, destroy target nonbasic land an opponent controls. Its controller searches their library for a basic land card, puts it onto the battlefield tapped with a stun counter on it, then shuffles.';
  byHand(false, text.replace('with a stun counter on it', 'with two stun counters on it'));
  const plain = readCard('Meadow', 'Basic Land — Forest', '', '');
  const t = playedWhole({ battlefield: [[], [readCard('Keep', 'Land', '', '{T}: Add {C}.')]], hands: [[being('Wyrm', '4/4', text)], []], libraries: [[], [being('A'), plain, being('B')]] });
  t.cast(0, 'Wyrm', (p, x) => (p.body.k === 'chooseObjects' ? pick('Meadow')(p, x) : aimAt(['Keep'])(p, x)));
  const land = t.sc.find('Meadow');
  expect([t.sc.find('Keep').zone, land.zone, land.controller, land.status.tapped, land.counters.stun]).toEqual(['graveyard', 'battlefield', 1, true, 1]);
});

it('a power that becomes a number this way does its damage once (CR 603.12)', () => {
  const text = '{R}: ~ gets +1/+0 until end of turn. When its power becomes 20 this way, it deals 20 damage to any target.';
  byHand(false, text.replace('this way, ', ', '));
  const t = playedWhole({ battlefield: [[being('Blaze', '18/6', text)], []] });
  const life = [];
  for (let i = 0; i < 3; i++) { t.activate(0, 'Blaze', 0, aimAt([1])); life.push(t.sc.state.players[1]?.life); }
  expect([life, of(t, 'Blaze').power]).toEqual([[40, 20, 20], 21]);
});

it('a counter of a kind at random that is not there yet, until all are', () => {
  const text = "At the beginning of combat on your turn, choose a kind of counter at random that ~ doesn't have on it from among flying, first strike, and +1/+1. Put a counter of that kind on ~.";
  byHand(false, text.replace('at random ', ''));
  const t = playedWhole({ battlefield: [[being('Crystal', '3/3', text)], []], libraries: [deck(4, 'A'), deck(4, 'B')] });
  t.sc.find('Crystal').counters.flying = 1;
  const kinds = (): number[] => ['flying', 'first strike', '+1/+1'].map((k) => t.sc.find('Crystal').counters[k] ?? 0);
  until(t, (s) => s.turn.step === 'main2');
  expect([kinds()[0], kinds().reduce((a, b) => a + b)]).toEqual([1, 2]);
  for (let i = 0; i < 2; i++) { until(t, (s) => s.turn.active === 1 && s.turn.step === 'main2'); until(t, (s) => s.turn.active === 0 && s.turn.step === 'main2'); }
  expect(kinds()).toEqual([1, 1, 1]);
});

it('a coin for each creature, and those with tails are destroyed together (CR 705.1)', () => {
  const text = "When ~ enters, flip a coin for each creature that isn't a Demon, Devil, or Imp. Destroy each creature whose coin comes up tails.";
  byHand(false, text.replace('whose coin comes up tails', "whose coin comes up heads or doesn't"));
  const t = playedWhole({ battlefield: [deck(8, 'O'), [...deck(8, 'E'), being('Imp', '1/1', '', 'Creature — Imp')]], hands: [[being('Star', '6/6', text, 'Legendary Creature — Demon')], []] });
  t.cast(0, 'Star');
  const left = t.sc.state.zones.battlefield.map((id) => of(t, t.names([id])[0] as string).name);
  expect([left.includes('Star'), left.includes('Imp'), left.length > 2 && left.length < 18]).toEqual([true, true, true]);
});

it('the life lost falls on the opponents once it is saddled (CR 702.171b)', () => {
  const text = "Whenever ~ attacks, reveal the top card of your library and put it into your hand. You lose life equal to that card's mana value if ~ isn't saddled. Otherwise, each opponent loses that much life.\nSaddle 1";
  for (const saddle of [false, true]) {
    const t = playedWhole({ battlefield: [[being('Bronco', '0/2', text, 'Creature — Horse Mount'), being('Rider')], []], libraries: [[being('Top', '3/3', '', 'Creature — Ox', '{3}'), ...deck(3, 'A')], deck(4, 'B')] });
    if (saddle) t.sc.find('Bronco').designations = ['saddled'];
    until(t, (s) => s.turn.step === 'main2', (p) => (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id('Bronco'), target: { player: 1 } }] } : undefined));
    expect([t.sc.find('Top').zone, t.sc.state.players.map((p) => p.life)]).toEqual(['hand', saddle ? [40, 37] : [37, 40]]);
  }
});
