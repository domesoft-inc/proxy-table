// Sizes counted as something enters, who is "other", and small rules several cards say alike.
// Invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, blockChoices, both, countersOf, fight, pick, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { waitingOn } from './engine.js';
import { basic } from './testing/scenario.js';

const C = 'Creature — Beast';
const beast = (name: string, text = '', pt = '2/2', type = C, cost = '{0}') => readCard(name, type, cost, text, pt);
const reading = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));
const zone = (t: PlayTable, name: string) => t.sc.find(name).zone;
const power = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const equipWays = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.map((a, i) => ({ a, i })).filter(({ a }) => a.ir.kind === 'activated').map(({ i }) => i);

describe('"enters with X counters, where X is ..." (CR 614.12)', () => {
  it('the total toughness of the others, as the battlefield is then', () => {
    const titan = beast('Test Titan', 'This creature enters with X +1/+1 counters on it, where X is the total toughness of other creatures you control.', '0/0');
    const t = playTable({ battlefield: [[beast('Mine A', '', '1/2'), beast('Mine B', 'Other creatures you control get +0/+1.', '1/2')], [beast('Yours', '', '1/5')]], hands: [[titan], []] });
    t.cast(0, 'Test Titan');
    expect(countersOf(t, 'Test Titan')).toBe(5);
    const alone = playTable({ hands: [[titan], []] });
    alone.cast(0, 'Test Titan');
    expect(zone(alone, 'Test Titan')).toBe('graveyard');
  });
  it('a size that changes with the board is still no static amount', () => {
    expect(reading('Creatures you control get +X/+X, where X is the total power of creatures you control.')).not.toStrictEqual(['understood']);
  });
});

describe('a token that says its own size (CR 604.3, 111.3)', () => {
  it('is as big as it says, and changes', () => {
    const herd = beast('Test Herd', 'When this creature enters, create a green and white Elemental creature token with "This token\'s power and toughness are each equal to the number of creatures you control."');
    const t = playTable({ battlefield: [[beast('Test Bear')], []], hands: [[herd, readCard('Test Doom', 'Sorcery', '{0}', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Herd');
    expect(power(t, 'Elemental')).toBe(3);
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(power(t, 'Elemental')).toBe(2);
  });
  it('without a size of its own it is not read', () => {
    expect(reading('When this creature enters, create a green Elemental creature token with "{T}: Add {G}."')).not.toStrictEqual(['understood']);
  });
});

describe('"other" in a trigger about the creature something is attached to', () => {
  const horn = readCard('Test Horn', 'Artifact — Equipment', '{1}', 'Whenever equipped creature attacks, each other attacking creature gets +1/+0 until end of turn.\nEquip {0}');
  it('is other than that creature (CR 608.2c)', () => {
    const t = playTable({ battlefield: [[horn, beast('Test Bear'), beast('Test Wolf')], []] });
    t.activate(0, 'Test Horn', equipWays(t, 'Test Horn')[0] as number, aimAt(['Test Bear']));
    fight(t, [['Test Bear', 1], ['Test Wolf', 1]]);
    expect(t.life(1)).toBe(40 - 2 - 3);
  });
  it('"attacking one of your opponents": not the ones that attack you (CR 506.2)', () => {
    const urge = readCard('Test Urge', 'Enchantment — Aura', '{0}', "Enchant creature\nWhenever enchanted creature attacks, each other creature that's attacking one of your opponents gets +1/+0 until end of turn.");
    const t = playTable({ players: 3, battlefield: [[beast('Test Bear'), beast('Test Wolf'), beast('Test Idler')], [], []], hands: [[urge], [], []] });
    t.cast(0, 'Test Urge', aimAt(['Test Bear']));
    fight(t, [['Test Bear', 1], ['Test Wolf', 2]]);
    expect([t.life(1), t.life(2), power(t, 'Test Idler')]).toStrictEqual([38, 37, 2]);
    const foe = playTable({ battlefield: [[beast('Test Bear'), beast('Test Wolf')], [urge]] });
    expect(chars(foe.sc.state, foe.sc.lib, foe.sc.id('Test Bear')).power).toBe(2);
  });
});

describe('small rules', () => {
  it('Equipment with one more equip ability, while a condition holds (CR 702.6e)', () => {
    const smith = beast('Test Smith', 'Equipment you control have equip {0} as long as you control three or more artifacts.');
    const ring = (name: string) => readCard(name, 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {5}');
    const two = playTable({ battlefield: [[smith, ring('Ring A'), ring('Ring B')], []] });
    expect(equipWays(two, 'Ring A').length).toBe(1);
    const t = playTable({ battlefield: [[smith, ring('Ring A'), ring('Ring B'), ring('Ring C')], []] });
    const ways = equipWays(t, 'Ring A');
    expect(ways.length).toBe(2);
    t.activate(0, 'Ring A', ways[1] as number, aimAt(['Test Smith']));
    expect(power(t, 'Test Smith')).toBe(3);
  });
  it('"can block only creatures with flying" (CR 509.1b)', () => {
    const moth = beast('Test Moth', 'This creature can block only creatures with flying.', '1/4');
    const t = playTable({ battlefield: [[beast('Test Hawk', 'Flying')], [beast('Test Kite', 'Flying\nThis creature can block only creatures with flying.', '1/4')]] });
    fight(t, [['Test Hawk', 1]], [['Test Kite', 'Test Hawk']]);
    expect(t.life(1)).toBe(40);
    const u = playTable({ battlefield: [[beast('Test Bear')], [moth]] });
    expect(blockChoices(u, [['Test Bear', 1]])['Test Moth'] ?? []).toStrictEqual([]);
    const other = playTable({ battlefield: [[beast('Test Bear')], [moth, beast('Test Wall', '', '0/4')]] });
    fight(other, [['Test Bear', 1]], [['Test Wall', 'Test Bear']]);
    expect(other.life(1)).toBe(40);
  });
  it('"discards two cards unless they discard a land card": that player chooses (CR 118.12a)', () => {
    const study = readCard('Test Study', 'Sorcery', '{0}', 'Target player draws three cards. Then that player discards two cards unless they discard a land card.');
    const play = (yes: boolean) => {
      const t = playTable({ hands: [[study], [basic('Forest', 'Test Wood'), beast('Kept A'), beast('Kept B')]], libraries: [[], [beast('Top A'), beast('Top B'), beast('Top C')]] });
      t.cast(0, 'Test Study', both(aimAt([1]), say(yes), pick(...(yes ? ['Test Wood'] : ['Kept A', 'Kept B']))));
      return [t.hand(1).length, zone(t, 'Test Wood'), zone(t, 'Kept A')];
    };
    expect(play(true)).toStrictEqual([5, 'graveyard', 'hand']);
    expect(play(false)).toStrictEqual([4, 'hand', 'graveyard']);
  });
  it('"if you don\'t put the card onto the battlefield, put it into your hand": a land left, or no land', () => {
    const reef = beast('Test Reef', "When this creature enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand.");
    for (const [top, yes, where] of [[basic('Forest', 'Top'), true, 'battlefield'], [basic('Forest', 'Top'), false, 'hand'], [beast('Top'), true, 'hand']] as const) {
      const t = playTable({ hands: [[reef], []], libraries: [[top, basic('Swamp')], []] });
      t.cast(0, 'Test Reef', say(yes));
      expect(zone(t, 'Top')).toBe(where);
    }
  });
  it('"costs {2} less to cast if a creature is attacking you" (CR 601.2f)', () => {
    expect(reading('This spell costs {2} less to cast if a creature is attacking you.\nDraw a card.', 'Instant')).toStrictEqual(['understood', 'understood']);
    const t = playTable({ battlefield: [[beast('Test Bear')], []], hands: [[], [readCard('Test Rescue', 'Instant', '{2}', 'This spell costs {2} less to cast if a creature is attacking you.\nYou gain 5 life.')]], pools: ['', ''] });
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Rescue')).toThrow(/no default/);   // nobody attacks and there is no mana: the payment has no answer
    const u = playTable({ battlefield: [[beast('Test Bear')], []], hands: [[], [readCard('Test Rescue', 'Instant', '{2}', 'This spell costs {2} less to cast if a creature is attacking you.\nYou gain 5 life.')]], pools: ['', ''] });
    for (let i = 0; i < 40 && (u.sc.state.pending || u.sc.state.turn.step !== 'declareAttackers'); i++) {
      const w = u.sc.state.pending?.prompts[0];
      if (w?.body.k === 'attackers') u.d.act(0, { t: 'answer', prompt: w.id, answer: { k: 'attackers', attacks: [{ id: u.sc.id('Test Bear'), target: { player: 1 } }] } });
      else u.d.pass(waitingOn(u.sc.state)[0]?.seat ?? 0);
    }
    u.d.pass(0);
    u.cast(1, 'Test Rescue');
    expect(u.life(1)).toBe(45);
  });
});

describe('names in the text (CR 201.5, 111.4)', () => {
  it('a card of two is one object: "Ash and Ember deal combat damage"', () => {
    const t = playTable({ battlefield: [[beast('Ash and Ember', 'Whenever Ash and Ember deal combat damage to a player, put a +1/+1 counter on Ash and Ember.')], []] });
    fight(t, [['Ash and Ember', 1]]);
    expect(countersOf(t, 'Ash and Ember')).toBe(1);
  });
  it('a token that shares a word of its maker\'s name keeps its own name', () => {
    const t = playTable({ hands: [[beast('Varro Brightwing', 'When Varro Brightwing enters, create Selka Brightwing, a legendary 4/4 red Dragon creature token with flying.', '2/2', 'Legendary Creature — Dragon')], []] });
    t.cast(0, 'Varro Brightwing');
    expect([power(t, 'Selka Brightwing'), power(t, 'Varro Brightwing')]).toStrictEqual([4, 2]);
  });
});
