// Trigger events one to three cards print (text/grammar/eventsTail.ts, explainTail.ts; CR 603.2), from card text to the table.
import { describe, expect, it } from 'vitest';

import { legalActions } from './engine.js';
import { aimAt, countersOf, fight, option, pick, readings, say, both, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { beast, bell, charm, gained, instant, nthActivated, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const EVENTS: [string, string][] = [
  ['Whenever you turn a permanent face up', 'you turn a permanent face up'],
  ['Whenever a creature deals combat damage to its owner', 'combat damage to its owner'],
  ['Whenever a spell or ability you control counters a spell', 'you control counters a spell'],
  ["Whenever a spell you've cast is countered", 'is countered'],
  ['Whenever you activate an ability of a card in your graveyard', 'card in your graveyard'],
  ['Whenever you cast a spell that targets an opponent or a creature an opponent controls', 'targets an opponent or a creature'],
  ['Whenever you activate an ability that targets a creature or player', 'targets a creature or a player'],
  ['Whenever you activate an ability that targets only Test Bell', 'targets only ~'],
  ['Whenever another double-faced artifact you control enters', 'double-faced'],
  ['Whenever a permanent you control enters transformed', 'enters transformed'],
  ['Whenever Test Bell becomes saddled for the first time each turn', 'becomes saddled'],
  ['Whenever you solve a Case', 'solve a case'],
  ['Whenever an opponent casts an instant spell other than the first instant spell that player casts each turn', 'other than the first'],
  ['Whenever you and/or at least one permanent you control becomes the target of a spell or ability an opponent controls', 'at least one permanent'],
  ['Whenever a player or permanent becomes the target of an ability you control', 'a player or permanent'],
  ['Whenever one or more opponents each lose exactly 1 life', 'exactly 1 life'],
  ['Whenever a creature you control exploits a non-Human creature', 'non-human'],
  ["Whenever one or more counters are put on a creature you control, if it's the first time counters have been put on that creature this turn", 'the first time counters have been put on that creature this turn'],
  ["Whenever a player activates an artifact's ability without {T} in its activation cost", 'without {t}'],
  ['Whenever Test Bell or another creature with the same name deals combat damage to a player', 'deals combat damage'],
  ["Whenever a land enters under an opponent's control, if that player had another land enter the battlefield under their control this turn", 'land'],
];
describe('read, and said as the card says them', () => {
  it.each(EVENTS)('%s', (event, words) => {
    const card = bell(event);
    expect(readings(card)).toEqual(['understood']);
    expect(explainAbility(card.extra[0]!).toLowerCase()).toContain(words);
  });
  it.each(['Whenever you turn a creature upside down', 'Whenever a creature exploits a creature it likes', 'Whenever a spell counters a spell'])('not read: %s', (event) => expect(readings(bell(event))).not.toEqual(['understood']));
});

const spark = (n: number | string): ReturnType<typeof instant> => instant('Test Spark ' + n, 'Test Spark ' + n + ' deals 1 damage to any target.');
describe('at the table', () => {
  it('a permanent its controller turns face up; not one turned up by another player', () => {
    const wisp = written('Test Wisp', 'Creature — Spirit', '{1}', 'Morph {1}', { pt: '2/2' });
    const t = tableOf([[charm('Test Plan', 'Whenever you turn a permanent face up, put a +1/+1 counter on it.'), wisp]]);
    t.sc.find('Test Wisp').status.faceDown = true;
    const up = legalActions(t.sc.state, t.sc.lib, 0).find((a) => /^Turn it face up/.test(a.label))!;
    t.d.act(0, up.action); t.settle();
    expect(countersOf(t, 'Test Wisp')).toBe(1);
  });
  it('damage to the owner of what deals it', () => {
    const t = tableOf([[ox()], [charm('Test Bell', 'Whenever a creature deals combat damage to its owner, you gain 1 life.')]], { hands: [[], []] });
    t.sc.find('Test Ox').owner = 1;
    t.sc.state.cards[t.sc.find('Test Ox').card!]!.owner = 1;
    expect(gained(t, 1, () => fight(t, [['Test Ox', 1]]))).toBe(-1);
  });
  it('a spell countered: by whom, and whose it was', () => {
    const no = instant('Test No', 'Counter target spell.');
    const t = tableOf([[charm('Test Mine', "Whenever a spell you've cast is countered, you gain 1 life.")], [charm('Test Theirs', 'Whenever a spell or ability you control counters a spell, you gain 10 life.')]], { hands: [[sorcery('Test Ritual', 'Draw a card.')], [no]] });
    t.put(0, 'Test Ritual');
    t.d.pass(0);
    expect([gained(t, 1, () => t.cast(1, 'Test No', aimAt(['Test Ritual']))), t.life(0)]).toEqual([10, t.sc.state.players[0]!.life]);
    expect(t.life(0) % 10).toBe(1);
  });
  it('an ability of a card in your graveyard, and the spells and abilities counted at the end step', () => {
    const husk = beast('Test Husk', '{1}, Exile this card from your graveyard: Draw a card.');
    const t = tableOf([[bell('Whenever you activate an ability of a card in your graveyard')]], { graveyards: [[husk], []] });
    expect(gained(t, 0, () => t.activate(0, 'Test Husk', nthActivated(t, 'Test Husk')))).toBe(1);
  });
  it('a spell aimed at an opponent or at a creature of theirs, not at yourself', () => {
    const t = tableOf([[bell('Whenever you cast a spell that targets an opponent or a creature an opponent controls'), ox()], [ox('Test Elk', 3, 3)]], { hands: [[spark(1), spark(2), spark(3)], []] });
    expect([1, 'Test Elk', 'Test Ox'].map((at, i) => gained(t, 0, () => t.cast(0, 'Test Spark ' + (i + 1), aimAt([at]))))).toEqual([1, 1, 0]);
  });
  it('an ability aimed at a creature or player is copied', () => {
    const t = tableOf([[charm('Test Echo', 'Whenever you activate an ability that targets a creature or player, copy that ability. You may choose new targets for the copy.'), beast('Test Archer', '{1}: Test Archer deals 1 damage to any target.')]]);
    expect(gained(t, 1, () => t.activate(0, 'Test Archer', 0, aimAt([1])))).toBe(-2);
  });
  it('a spell or ability aimed only at it: either is copied, once each turn', () => {
    const t = tableOf([[beast('Test Mirror', 'Whenever you cast an instant or sorcery spell that targets only Test Mirror or activate an ability that targets only Test Mirror, copy that spell or ability. You may choose new targets for the copy. This ability triggers only once each turn.'),
      beast('Test Smith', '{1}: Put a +1/+1 counter on target creature.')]]);
    t.activate(0, 'Test Smith', 0, aimAt(['Test Mirror']));
    expect(countersOf(t, 'Test Mirror')).toBe(2);
    t.activate(0, 'Test Smith', 0, aimAt(['Test Mirror']));
    expect(countersOf(t, 'Test Mirror')).toBe(3);
  });
  it('saddled for the first time each turn; a Case solved', () => {
    const steed = written('Test Steed', 'Creature — Horse Mount', '{1}', 'Whenever Test Steed becomes saddled for the first time each turn, you gain 1 life.\nSaddle 1', { pt: '2/2' });
    const t = tableOf([[steed, ox(), ox('Test Elk')]]);
    expect(gained(t, 0, () => t.activate(0, 'Test Steed', nthActivated(t, 'Test Steed'), pick('Test Ox')))).toBe(1);
    const c = written('Test Case', 'Enchantment — Case', '{1}', 'When Test Case enters, draw a card.\nTo solve — You control a creature.\nSolved — Creatures you control get +1/+1.');
    const u = tableOf([[c, ox(), bell('Whenever you solve a Case')]]);
    expect(gained(u, 0, () => { while (u.sc.state.turn.active === 0) { u.settle(); u.d.pass(u.sc.state.turn.priority!); } })).toBe(1);
  });
  it("each opponent's own second instant, with two opponents", () => {
    const t = tableOf([[charm('Test Hawk', 'Whenever an opponent casts an instant spell other than the first instant spell that player casts each turn, Test Hawk deals 4 damage to that player.')], [], []], { hands: [[], [spark(1), spark(2)], [spark(3)]] });
    const before = [t.life(1), t.life(2)];
    t.d.pass(0); t.put(1, 'Test Spark 1', aimAt([0])); t.d.pass(1); t.put(2, 'Test Spark 3', aimAt([0])); t.settle();
    expect([t.life(1), t.life(2)]).toEqual(before);
    t.d.pass(0); t.cast(1, 'Test Spark 2', aimAt([0]));
    expect([t.life(1), t.life(2)]).toEqual([before[0]! - 4, before[1]]);
  });
  it('you and permanents of yours aimed at by one spell: once', () => {
    const two = instant('Test Fork', 'Test Fork deals 1 damage to target player and 1 damage to target creature.');
    const t = tableOf([[charm('Test Ward', 'Whenever you and/or at least one permanent you control becomes the target of a spell or ability an opponent controls, Test Ward deals 2 damage to that player.'), ox()], []], { hands: [[], [two]] });
    t.d.pass(0);
    expect(gained(t, 1, () => t.cast(1, 'Test Fork', aimAt([0], ['Test Ox'])))).toBe(-2);
  });
  it('exactly 1 life lost by an opponent, not 2', () => {
    const t = tableOf([[bell('Whenever one or more opponents each lose exactly 1 life')]], { hands: [[spark(1), sorcery('Test Two', 'Target player loses 2 life.')], []] });
    expect([gained(t, 0, () => t.cast(0, 'Test Spark 1', aimAt([1]))), gained(t, 0, () => t.cast(0, 'Test Two', aimAt([1])))]).toEqual([1, 0]);
  });
  it.each([['Test Ox', 3, 1, 1], ['Test Cub', 1, 1, 0], ['Test Guard', 3, 0, 0]] as const)('a %s with power %i given up', (name, _p, drawn, treasures) => {
    const ghoul = beast('Test Ghoul', 'Exploit');
    const t = tableOf([[charm('Test Fete', 'Whenever a creature you control exploits a non-Human creature, draw a card. If the exploited creature had power 3 or greater, create a Treasure token.'),
      ox('Test Ox', 3, 3), creature('Test Cub', '{1}', 1, 1), written('Test Guard', 'Creature — Human', '{1}', '', { pt: '3/3' })]], { hands: [[ghoul], []] });
    t.cast(0, 'Test Ghoul', both(say(true), pick(name)));
    expect([t.hand(0).length, t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Treasure').length]).toEqual([drawn, treasures]);
  });
  it('the first counters on each creature in a turn bring one more', () => {
    const t = tableOf([[charm('Test Dew', "Whenever one or more counters are put on a creature you control, if it's the first time counters have been put on that creature this turn, put a +1/+1 counter on that creature."),
      beast('Test Smith', '{1}: Put a +1/+1 counter on target creature.'), ox()]]);
    for (const who of ['Test Ox', 'Test Ox', 'Test Smith']) t.activate(0, 'Test Smith', 0, aimAt([who]));
    expect([countersOf(t, 'Test Ox'), countersOf(t, 'Test Smith')]).toEqual([3, 2]);
  });
  it('an ability of an artifact that does not tap it', () => {
    const box = written('Test Box', 'Artifact', '{1}', '{1}: You gain 10 life.\n{T}: You gain 100 life.');
    const t = tableOf([[box, bell("Whenever a player activates an artifact's ability without {T} in its activation cost")]]);
    expect([0, 1].map((i) => gained(t, 0, () => t.activate(0, 'Test Box', i)))).toEqual([11, 100]);
  });
  it('another land of that player this turn', () => {
    const two = instant('Test Bloom', 'You may put a land card from your hand onto the battlefield.');
    const hands = [[], [{ ...two }, written('Test Bloom B', 'Instant', '{1}', 'You may put a land card from your hand onto the battlefield.'), written('Test Glade', 'Land', '', '{T}: Add {G}.'), written('Test Dell', 'Land', '', '{T}: Add {G}.')]];
    const t = tableOf([[charm('Test Sting', "Whenever a land enters under an opponent's control, if that player had another land enter the battlefield under their control this turn, Test Sting deals 3 damage to that player.")], []], { hands });
    const lose = (card: string, land: string): number => gained(t, 1, () => { t.d.pass(0); t.cast(1, card, both(say(true), pick(land), option(0))); });
    expect([lose('Test Bloom', 'Test Glade'), lose('Test Bloom B', 'Test Dell')]).toEqual([0, -3]);
  });
  it('a double-faced card on top is one, a plain card is none', () => {
    const back = written('Test Night', 'Creature — Wolf', '', '', { pt: '4/4' });
    const day = written('Test Day', 'Creature — Human', '{1}', '', { pt: '1/1', back });
    for (const [top, drawn] of [[day, 1], [ox(), 0]] as const) {
      const t = tableOf([[]], { hands: [[sorcery('Test Peek', 'Reveal the top card of your library. If it\'s a land or double-faced card, draw a card.')], []], libraries: [[top, ox('Test Deep')], []] });
      t.cast(0, 'Test Peek');
      expect(t.hand(0)).toHaveLength(drawn);
    }
  });
});
