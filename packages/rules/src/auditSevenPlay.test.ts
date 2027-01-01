// Faults found by a seventh round of reading what the reader calls automatic against the card's words, and of
// playing it. One play for each, with invented cards, on a table that throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, pick, playedWhole, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2', kind = 'Bear'): CardSpec => readCard(name, 'Creature — ' + kind, '{G}', '', pt);

it('"if a creature dealt damage by enchanted creature this turn would die, exile it instead": also when both die at once (CR 614.4, 704.3)', () => {
  for (const [host, left] of [['3/3', ['Test Host']], ['3/2', []]] as const) {
    const t = playedWhole({
      libraries: libraries(),
      battlefield: [[bear('Test Host', host), readCard('Test Brand', 'Enchantment — Aura', '{R}', 'Enchant creature\nIf a creature dealt damage by enchanted creature this turn would die, exile it instead.')], [bear('Test Prey', '2/2')]],
    });
    t.sc.find('Test Brand').attachedTo = { obj: t.sc.id('Test Host') };
    fight(t, [['Test Host', 1]], [['Test Prey', 'Test Host']]);
    expect([t.names(t.sc.state.zones.exile), t.names(t.sc.state.zones.graveyard[1] ?? []), t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Test Host')]).toStrictEqual([['Test Prey'], [], left]);
  }
});

it('"for each card type, you may put a card of that type from among the revealed cards into your hand": kindred is a card type (CR 205.2a, 308)', () => {
  const t = playedWhole({
    libraries: [[readCard('Test Lore', 'Kindred Instant — Elf', '{1}', 'Draw a card.'), readCard('Test Spark', 'Instant', '{1}', 'Draw a card.'), ...woods()], woods()],
    hands: [[readCard('Test Caller', 'Sorcery', '{G}', 'Reveal the top four cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order.')], []],
  });
  t.cast(0, 'Test Caller', pick('Test Lore', 'Test Spark'));
  expect(t.names(t.sc.state.zones.hand[0] ?? [])).toStrictEqual(['Test Lore', 'Test Spark']);
});

it('"choose a color. Whenever ~ becomes blocked by a creature of that color this turn, destroy that creature": the blocker (CR 603.7c)', () => {
  for (const [color, left] of [['U', []], ['G', ['Test Guard']]] as const) {
    const t = playedWhole({
      libraries: libraries(),
      battlefield: [[readCard('Test Viper', 'Creature — Snake', '{B}', 'Haste\n{0}: Choose a color. Whenever this creature becomes blocked by a creature of that color this turn, destroy that creature. Activate only as a sorcery.', '1/1')], [readCard('Test Guard', 'Creature — Wall', '{U}', '', '0/4')]],
    });
    t.activate(0, 'Test Viper', 1, (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color } : undefined));
    fight(t, [['Test Viper', 1]], [['Test Guard', 'Test Viper']]);
    expect(t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Test Guard')).toStrictEqual(left);
  }
});

it('"target player loses 2 life. At the beginning of the next end step, that player loses 2 life": the one targeted, whoever\'s turn it is (CR 603.7c)', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Toll', 'Sorcery', '{B}', 'Target player loses 2 life. At the beginning of the next end step, that player loses 2 life.'), readCard('Test Debt', 'Sorcery', '{B}', 'Choose an opponent. At the beginning of your next upkeep, that player loses 3 life.')], []] });
  t.cast(0, 'Test Toll', aimAt([1]));
  t.cast(0, 'Test Debt');
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
  expect([t.life(0), t.life(1)]).toStrictEqual([40, 36]);
  advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  expect([t.life(0), t.life(1)]).toStrictEqual([40, 33]);
});

it('"whenever a player casts a spell, that player draws a card at the beginning of the next end step": who cast it, also in another\'s turn (CR 603.7c)', () => {
  const t = playedWhole({
    libraries: libraries(), hands: [[], [readCard('Test Drop', 'Instant', '{W}', 'You gain 1 life.')]],
    battlefield: [[readCard('Test Horn', 'Artifact', '{4}', 'Whenever a player casts a spell, that player draws a card at the beginning of the next end step.')], []],
  });
  t.d.pass(0);
  t.cast(1, 'Test Drop');
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
  expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 1]);
});

it('what a spell chose holds in the emblem, the token, the delayed trigger and the ability it makes (CR 607.2d, 608.2d)', () => {
  const t = playedWhole({
    libraries: libraries(),
    hands: [[
      readCard('Test Oath', 'Sorcery', '{G}', 'Choose a creature type. You get an emblem with "Whenever you cast a creature spell of the chosen type, draw a card."'),
      readCard('Test Banner', 'Sorcery', '{W}', 'Choose a creature type. Create a 1/1 green Elf creature token with "Creatures you control of the chosen type get +1/+1."'),
      readCard('Test Well', 'Sorcery', '{B}', 'Choose a color. Target creature gains "{T}: Add one mana of the chosen color" until end of turn.'),
      bear('Test Cub'),
    ], []],
    battlefield: [[readCard('Test Runner', 'Creature — Bear', '{G}', 'Haste', '2/2')], []],
  });
  const bears = (p: Prompt) => (p.body.k === 'chooseType' ? { k: 'chooseType' as const, type: 'Bear' } : undefined);
  t.cast(0, 'Test Oath', bears);
  t.cast(0, 'Test Banner', bears);
  t.cast(0, 'Test Cub');
  const runner = chars(t.sc.state, t.sc.lib, t.sc.id('Test Runner'));
  expect([t.names(t.hand(0)).filter((n) => n.startsWith('Spare')).length, runner.power, chars(t.sc.state, t.sc.lib, t.sc.id('Elf')).power]).toStrictEqual([1, 3, 1]);
  t.cast(0, 'Test Well', both((p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'U' } : undefined), aimAt(['Test Runner'])));
  const blue = (): number => (t.sc.state.players[0]?.pool ?? []).filter((m) => m.type === 'U').length;
  const before = blue();
  const ability = chars(t.sc.state, t.sc.lib, t.sc.id('Test Runner')).abilities.findIndex((a) => a.ir.kind === 'activated');
  t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Runner'), ability, choice: null });
  expect(blue() - before).toBe(1);
});

it('"exile target creature. Create a token with "When this token dies, return the exiled card to the battlefield"": the card the spell exiled (CR 607.2a)', () => {
  const t = playedWhole({
    libraries: libraries(),
    hands: [[readCard('Test Swap', 'Sorcery', '{W}', 'Exile target creature. Create a 1/1 green Elf creature token with "When this token dies, return the exiled card to the battlefield under its owner\'s control."'), readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.')], []],
    battlefield: [[], [bear('Test Prey')]],
  });
  t.cast(0, 'Test Swap', aimAt(['Test Prey']));
  expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Prey']);
  t.cast(0, 'Test Kill', aimAt(['Elf']));
  expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Prey']);
});

const turner = (): CardSpec => readCard('Test Lever', 'Artifact', '{1}', '{0}: Transform target permanent.');
const shown = (t: ReturnType<typeof playedWhole>, kind: 'card' | 'token'): [string, number, string | null][] => t.sc.state.zones.battlefield
  .filter((id) => t.sc.state.objects[id]?.kind === kind).map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.types.includes('creature')).map((d) => [d.name, d.manaValue, d.power + '/' + d.toughness]);
const moth = (): CardSpec => written('Test Grub', 'Creature — Insect', '{2}{G}', 'Vigilance', { pt: '1/1', back: written('Test Moth', 'Creature — Insect', '', 'Flying', { pt: '4/4' }) });

it('a token that is a copy of a double-faced permanent has both faces, the same one up, and transforms (CR 707.8a, 202.3b)', () => {
  const copy = readCard('Test Mirror', 'Sorcery', '{U}', "Create a token that's a copy of target creature.");
  for (const turned of [false, true]) {
    const t = playedWhole({ libraries: libraries(), hands: [[copy], []], battlefield: [[moth(), turner()], []] });
    if (turned) t.activate(0, 'Test Lever', 0, aimAt(['Test Grub']));
    const grub: [string, number, string] = ['Test Grub', 3, '1/1'];
    const wings: [string, number, string] = ['Test Moth', 3, '4/4'];
    t.cast(0, 'Test Mirror');
    expect([shown(t, 'card'), shown(t, 'token')]).toStrictEqual(turned ? [[wings], [wings]] : [[grub], [grub]]);
    const token = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.kind === 'token') ?? '';
    t.activate(0, 'Test Lever', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: token }]] } : undefined));
    expect([shown(t, 'card'), shown(t, 'token')]).toStrictEqual(turned ? [[wings], [grub]] : [[grub], [wings]]);
  }
});

it('the copy of a double-faced permanent spell becomes a double-faced token (CR 707.10g)', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[moth(), readCard('Test Twin', 'Instant', '{U}', 'Copy target creature spell you control.')], []], battlefield: [[turner()], []] });
  t.put(0, 'Test Grub');
  t.cast(0, 'Test Twin');
  expect([shown(t, 'card'), shown(t, 'token')]).toStrictEqual([[['Test Grub', 3, '1/1']], [['Test Grub', 3, '1/1']]]);
  const token = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.kind === 'token') ?? '';
  t.activate(0, 'Test Lever', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: token }]] } : undefined));
  expect(shown(t, 'token')).toStrictEqual([['Test Moth', 3, '4/4']]);
});

it('a permanent whose other face is a sorcery does not transform (CR 701.27e)', () => {
  const t = playedWhole({ libraries: libraries(), battlefield: [[written('Test Sage', 'Creature — Elf', '{G}', 'Vigilance', { pt: '1/1', back: written('Test Lesson', 'Sorcery', '{2}{G}', 'Draw two cards.') }), turner()], []] });
  t.activate(0, 'Test Lever', 0, aimAt(['Test Sage']));
  expect(shown(t, 'card')).toStrictEqual([['Test Sage', 1, '1/1']]);
});

const plain = (t: ReturnType<typeof playedWhole>): string[] => t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).flatMap((o) => (o ? [chars(t.sc.state, t.sc.lib, o.id).name + (o.status.tapped ? ' tapped' : '') + Object.entries(o.counters).map(([k, n]) => ' ' + String(n) + ' ' + k).join('')] : []));

it('a land on the back of a card enters as that face says, and as nothing the front says (CR 614.12, 712.8a)', () => {
  const bird = written('Test Wader', 'Creature — Bird', '{2}{G}', 'Test Wader enters with two +1/+1 counters on it.', { pt: '1/1', back: written('Test Marsh', 'Land', '', 'This land enters tapped.\n{T}: Add {G}.') });
  const t = playedWhole({ libraries: libraries(), hands: [[{ ...bird, card: { ...bird.card, layout: 'modal_dfc' } }], []] });
  t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Wader'), face: 'back' });
  t.settle();
  expect(plain(t)).toStrictEqual(['Test Marsh tapped']);
});

it('a permanent returned transformed enters with its back face up: a Saga there gets its lore counter and tells its first chapter, one in front none; nothing transforms (CR 712.14a, 714.3a)', () => {
  const toSaga = written('Test Scribe', 'Creature — Human', '{1}', '{0}: Exile this creature, then return it to the battlefield transformed under its owner\'s control.', { pt: '1/1', back: written('Test Epic', 'Enchantment — Saga', '', '(As this Saga enters and after your draw step, add a lore counter.)\nI — You gain 3 life.\nII — Draw a card.\nIII — Draw a card.') });
  const t = playedWhole({ libraries: libraries(), battlefield: [[toSaga], []] });
  t.activate(0, 'Test Scribe', 0);
  expect([plain(t), t.sc.state.players[0]?.life]).toStrictEqual([['Test Epic 1 lore'], 43]);
  const turned = written('Test Poet', 'Creature — Human', '{1}', 'Test Poet enters tapped.\n{0}: Exile this creature, then return it to the battlefield transformed under its owner\'s control.', { pt: '1/1', back: written('Test Bard', 'Creature — Human', '', 'This creature enters with a +1/+1 counter on it.\nWhenever this creature transforms into Test Bard, you gain 3 life.', { pt: '2/2' }) });
  const u = playedWhole({ libraries: libraries(), battlefield: [[turned], []] });
  u.activate(0, 'Test Poet', 1);
  expect([plain(u), u.sc.state.players[0]?.life]).toStrictEqual([['Test Bard 1 +1/+1'], 40]);
});

it('a card with one face that would return transformed stays where it is (CR 712.14a)', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Bolt', 'Instant', '{U}', 'Destroy target creature.')], []], battlefield: [[readCard('Test Husk', 'Creature — Zombie', '{1}', 'When this creature dies, return it to the battlefield transformed under its owner\'s control.', '1/1')], []] });
  t.cast(0, 'Test Bolt');
  expect([plain(t), t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([[], 2]);
});

it('an ability of a permanent does not transform it when it has transformed since the ability was put on the stack or the delayed trigger was made (CR 701.27f)', () => {
  const back = written('Test Fury', 'Creature — Angel', '', 'Flying', { pt: '6/5' });
  const quick = playedWhole({ libraries: libraries(), battlefield: [[written('Test Calm', 'Creature — Angel', '{3}{W}', '{0}: Transform this creature.', { pt: '4/4', back })], []] });
  const act = (): void => { quick.d.act(0, { t: 'activate', obj: quick.sc.id('Test Calm'), ability: 0 }); };
  act();
  act();
  quick.settle();
  expect(shown(quick, 'card')).toStrictEqual([['Test Fury', 4, '6/5']]);
  const kill = (name: string): CardSpec => readCard(name, 'Instant', '{U}', 'Destroy target creature.');
  const t = playedWhole({ libraries: libraries(), hands: [[kill('Test Bolt'), kill('Test Axe')], []], battlefield: [[written('Test Calm', 'Creature — Angel', '{3}{W}', 'When another creature you control dies, transform Test Calm at the beginning of the next upkeep.', { pt: '4/4', back }), readCard('Test Hare', 'Creature — Rabbit', '{W}', 'Vigilance', '1/1'), readCard('Test Newt', 'Creature — Salamander', '{W}', 'Vigilance', '1/1')], []] });
  t.cast(0, 'Test Bolt', aimAt(['Test Hare']));
  t.cast(0, 'Test Axe', aimAt(['Test Newt']));
  expect(t.sc.state.delayed).toHaveLength(2);
  advance(t, (s) => s.turn.step === 'draw');
  expect(shown(t, 'card')).toStrictEqual([['Test Fury', 4, '6/5']]);
});

it('an ability with a target that an emblem or a permanent is given is aimed when it is used, not when it is given (CR 115.1, 603.3d)', () => {
  const walker = written('Test Warden', 'Planeswalker — Test', '{3}{U}', '−1: You get an emblem with "Whenever you draw a card, exile target permanent an opponent controls."', { loyalty: '5' });
  const t = playedWhole({ libraries: libraries(), battlefield: [[walker], []] });
  t.sc.find('Test Warden').counters.loyalty = 5;
  t.activate(0, 'Test Warden', 0);
  expect([t.asked.filter((p) => p.body.k === 'targets'), t.sc.find('Test Warden').counters.loyalty]).toStrictEqual([[], 4]);
  const u = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Den', 'Land', '', '{1}: Until end of turn, this land becomes a 3/3 black Beholder creature with "Whenever this creature attacks, exile target card from defending player\'s graveyard." It\'s still a land.')], []] });
  u.activate(0, 'Test Den', 0);
  expect(shown(u, 'card')).toStrictEqual([['Test Den', 0, '3/3']]);
});

it('the player who gets counters is the one who goes on ("target opponent loses 2 life, gets a poison counter, then mills"), and one target (CR 115.1, 608.2c)', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Blight', 'Sorcery', '{B}', 'Target opponent loses 2 life, gets a poison counter, then mills two cards.')], []], battlefield: [[], []] });
  t.cast(0, 'Test Blight');
  const [me, them] = t.sc.state.players;
  expect([t.asked.filter((p) => p.body.k === 'targets' && p.body.reqs.length > 1), me?.life, them?.life, them?.poison, t.sc.state.zones.graveyard.map((z) => z.length)]).toStrictEqual([[], 40, 38, 1, [1, 2]]);
});

it('"the owner of target permanent shuffles it into their library, then draws two cards": that player draws, not you (CR 608.2c)', () => {
  const wash = readCard('Test Wash', 'Instant', '{W}', 'The owner of target nonland permanent shuffles it into their library, then draws two cards.');
  const t = playedWhole({ libraries: libraries(), hands: [[wash], []], battlefield: [[], [readCard('Test Ox', 'Creature — Ox', '{W}', 'Vigilance', '4/4')]] });
  t.cast(0, 'Test Wash');
  expect(t.sc.state.zones.hand.map((h) => h.length)).toStrictEqual([0, 2]);
});

it('"as long as this is in your graveyard, creatures enter with a counter" counts for a creature that returns together with it (CR 614.4)', () => {
  const ghost = readCard('Test Ghost', 'Creature — Spirit', '{W}', 'As long as Test Ghost is in your graveyard, each Human creature you control enters with an additional +1/+1 counter on it.', '5/5');
  const human = readCard('Test Farmer', 'Creature — Human', '{W}', 'Vigilance', '1/1');
  for (const graveyard of [[ghost, human], [human, ghost]]) {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Dawn', 'Sorcery', '{W}', 'Return all creature cards from your graveyard to the battlefield.')], []], graveyards: [graveyard, []] });
    t.cast(0, 'Test Dawn');
    expect(shown(t, 'card').map((x) => x[2]).sort()).toStrictEqual(['2/2', '5/5']);
  }
});

it('one X of "it" for two instructions is worked out once: each creature and each player; the creature gets +X/+X and you lose X life (CR 608.2h)', () => {
  const beast = (name: string, pt: string): CardSpec => readCard(name, 'Creature — Beast', '{W}', 'Vigilance', pt);
  const crack = readCard('Test Crack', 'Sorcery', '{R}', 'Sacrifice a creature. Test Crack deals damage equal to that creature\'s power to each creature without flying and each player.');
  const t = playedWhole({ libraries: libraries(), hands: [[crack], []], battlefield: [[beast('Test Ox', '3/3')], [beast('Test Wall', '1/9')]] });
  t.cast(0, 'Test Crack');
  expect([t.sc.state.players.map((p) => p.life), t.sc.find('Test Wall').damage]).toStrictEqual([[37, 37], 3]);
  const pact = readCard('Test Pact', 'Artifact — Equipment', '{1}', 'Whenever equipped creature attacks, draw a card and reveal it. The creature gets +X/+X until end of turn and you lose X life, where X is that card\'s mana value.\nEquip {0}');
  const u = playedWhole({ libraries: libraries(), battlefield: [[pact, beast('Test Ox', '3/3')], []] });
  u.activate(0, 'Test Pact', 2, aimAt(['Test Ox']));
  fight(u, [['Test Ox', 1]]);
  // The card drawn is a land: nothing of the creature's own mana value is lost.
  expect(u.sc.state.players[0]?.life).toBe(40);
});

it('"target creature deals damage equal to its power" at the beginning of a step: the power of the target, not of the card that says so; the same for +X/+X (CR 608.2c)', () => {
  const ox = readCard('Test Ox', 'Creature — Beast', '{W}', 'Vigilance', '3/3');
  const run = (text: string, ...at: (string | 0 | 1)[][]) => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Herald', 'Creature — Bird', '{R}', text, '1/1'), ox], []] });
    advance(t, (s) => s.turn.step === 'end' && (s.pending !== null || s.zones.stack.length > 0));
    t.settle(aimAt(...at));
    return t;
  };
  const shot = run('At the beginning of your end step, target creature you control deals damage equal to its power to any target.', ['Test Ox'], [1]);
  expect(shot.sc.state.players[1]?.life).toBe(37);
  const grown = run('At the beginning of your end step, target creature gets +X/+X until end of turn, where X is its power.', ['Test Ox']);
  expect(chars(grown.sc.state, grown.sc.lib, grown.sc.id('Test Ox')).power).toBe(6);
});
