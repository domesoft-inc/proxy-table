// Wordings several cards share: what a trigger's event says besides (targets, "while", where it was
// cast from), what enters "this way", a creature type shared, one card to each place, an offer to one
// opponent, two sacrifices in one cost. Invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const C = 'Creature — Beast';
const beast = (name: string, text = '', pt = '2/2', type = C, cost = '{0}') => readCard(name, type, cost, text, pt);
const reading = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));
const zone = (t: PlayTable, name: string) => t.sc.find(name).zone;
const power = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const lib = (n = 8) => Array.from({ length: n }, () => basic('Forest'));
const yes = say(true);
const no = say(false);

describe('what the event says besides', () => {
  const bolt = readCard('Test Bolt', 'Instant', '{0}', 'Test Bolt deals 1 damage to any target.');
  const twin = readCard('Test Twins', 'Instant', '{0}', 'Two target creatures each get +1/+1 until end of turn.');
  const calm = readCard('Test Calm', 'Instant', '{0}', 'You gain 1 life.');
  it('"a spell with one or more targets, draw that many cards" (CR 115.1)', () => {
    const t = playTable({ battlefield: [[beast('Test Reader Drake', 'Whenever you cast a spell with one or more targets, draw that many cards.'), beast('Test Bear')], []], hands: [[bolt, twin, calm], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Calm');
    expect(t.hand(0).length).toBe(2);
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect(t.hand(0).length).toBe(2);
    t.cast(0, 'Test Twins', aimAt(['Test Reader Drake', 'Test Bear']));
    expect(t.hand(0).length).toBe(3);
  });
  it('"while ..." is asked as it happens (CR 603.2)', () => {
    const club = () => beast('Test Club', "Whenever this creature attacks while you don't control another Dinosaur, put a stun counter on it.", '3/3', 'Creature — Dinosaur');
    for (const [more, n] of [[[], 1], [[beast('Test Raptor', '', '1/1', 'Creature — Dinosaur')], 0]] as const) {
      const t = playTable({ battlefield: [[club(), ...more], [beast('Test Raptor Foe', '', '1/1', 'Creature — Dinosaur')]] });
      fight(t, [['Test Club', 1]]);
      expect(t.sc.find('Test Club').counters.stun ?? 0).toBe(n);
    }
    expect(reading('Whenever this creature attacks while it is raining, draw a card.')).not.toStrictEqual(['understood']);
  });
  it('"cast from your hand", and not from anywhere else', () => {
    const mage = beast('Test Mage', 'Whenever you cast an instant or sorcery spell with mana value 2 or greater from your hand, put a +1/+1 counter on this creature.');
    const rite = (name: string, more = '') => readCard(name, 'Sorcery', '{2}', 'You gain 1 life.' + more);
    const t = playTable({ battlefield: [[mage], []], hands: [[rite('Test Rite'), calm], []], graveyards: [[rite('Test Echo', '\nFlashback {0}')], []], pools: ['CC', ''] });
    t.cast(0, 'Test Calm');
    t.cast(0, 'Test Echo');
    expect(countersOf(t, 'Test Mage')).toBe(0);
    t.cast(0, 'Test Rite');
    expect(countersOf(t, 'Test Mage')).toBe(1);
  });
  it('cycling is discarding: "cycle or discard another card" is one event (CR 702.29a)', () => {
    const fiend = beast('Test Fiend', 'Whenever you cycle or discard another card, put a +1/+1 counter on this creature.\nCycling {0}');
    const t = playTable({ battlefield: [[fiend], []], hands: [[readCard('Test Wheel', 'Artifact', '{5}', 'Cycling {0}'), readCard('Test Toss', 'Sorcery', '{0}', 'Discard a card.'), calm], []], libraries: [lib(), lib()] });
    t.activate(0, 'Test Wheel', chars(t.sc.state, t.sc.lib, t.sc.id('Test Wheel')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect(countersOf(t, 'Test Fiend')).toBe(1);
    t.cast(0, 'Test Toss', pick('Test Calm'));
    expect(countersOf(t, 'Test Fiend')).toBe(2);
  });
  it('"put into exile from your library and/or your graveyard" (CR 603.2c)', () => {
    const blade = beast('Test Blade', 'Whenever one or more cards are put into exile from your library and/or your graveyard, put a +1/+1 counter on this creature.');
    const t = playTable({ battlefield: [[blade], []], hands: [[readCard('Test Dig', 'Sorcery', '{0}', 'Exile the top two cards of your library. You may play those cards this turn.'), readCard('Test Wipe', 'Sorcery', '{0}', "Exile target player's graveyard.")], []], libraries: [lib(), lib()], graveyards: [[beast('Test Dead')], [beast('Test Gone')]] });
    t.cast(0, 'Test Dig');
    expect(countersOf(t, 'Test Blade')).toBe(1);
    t.cast(0, 'Test Wipe', aimAt([1]));
    expect(countersOf(t, 'Test Blade')).toBe(1);
  });
  it('"creatures deal combat damage to you while you\'re the monarch, tap those creatures": every one of them (CR 603.2c, 725.2)', () => {
    const queen = () => beast('Test Queen', "Whenever one or more creatures deal combat damage to you while you're the monarch, tap those creatures and put a stun counter on each of them.");
    for (const [monarch, n] of [[1, 1], [undefined, 0]] as const) {
      const t = playTable({ battlefield: [[beast('Test Bear', 'Vigilance'), beast('Test Wolf', 'Vigilance'), beast('Test Idler')], [queen()]], libraries: [lib(), lib()] });
      if (monarch !== undefined) t.sc.state.monarch = monarch;
      fight(t, [['Test Bear', 1], ['Test Wolf', 1]]);
      expect(['Test Bear', 'Test Wolf', 'Test Idler'].map((name) => t.sc.find(name).counters.stun ?? 0)).toStrictEqual([n, n, 0]);
      expect(t.sc.find('Test Wolf').status.tapped).toBe(n === 1);
    }
  });
  it('a spell that shares a creature type with it, once each turn', () => {
    const hero = beast('Test Hero', 'Whenever you cast a spell that shares a creature type with this creature, draw a card. This ability triggers only once each turn.', '2/2', 'Creature — Human Hero');
    const t = playTable({ battlefield: [[hero], []], hands: [[beast('Test Ogre', '', '1/1', 'Creature — Ogre'), beast('Test Smith', '', '1/1', 'Creature — Human Smith'), beast('Test Squire', '', '1/1', 'Creature — Human')], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Ogre');
    expect(t.hand(0).length).toBe(2);
    t.cast(0, 'Test Smith');
    expect(t.hand(0).length).toBe(2);
    t.cast(0, 'Test Squire');
    expect(t.hand(0).length).toBe(1);
  });
  it('an opponent activates an ability of an artifact they control', () => {
    const watch = beast('Test Watch', 'Whenever an opponent activates an ability of an artifact they control, this creature deals 1 damage to that player.');
    const horn = readCard('Test Horn', 'Artifact', '{1}', '{0}: You gain 1 life.');
    const t = playTable({ battlefield: [[horn, beast('Test Imp', '{0}: You gain 1 life.')], [watch, readCard('Test Harp', 'Artifact', '{1}', '{0}: You gain 1 life.')]] });
    t.activate(0, 'Test Imp', 0);
    expect(t.life(0)).toBe(41);
    t.activate(0, 'Test Horn', 0);
    expect(t.life(0)).toBe(41);
    t.d.pass(0);
    t.activate(1, 'Test Harp', 0);
    expect(t.life(1)).toBe(41);
  });
  it('"you casting or copying an instant or sorcery spell causes ..." (CR 603.2d)', () => {
    const voice = beast('Test Voice', 'If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
    const mage = beast('Test Mage', 'Whenever you cast a spell, put a +1/+1 counter on this creature.');
    const t = playTable({ battlefield: [[voice, mage], []], hands: [[calm, beast('Test Bear')], []] });
    t.cast(0, 'Test Calm');
    expect(countersOf(t, 'Test Mage')).toBe(2);
    t.cast(0, 'Test Bear');
    expect(countersOf(t, 'Test Mage')).toBe(3);
  });
});

describe('what enters "this way" (CR 614.1c)', () => {
  it('an additional counter only when it is what the card says', () => {
    const call = readCard('Test Call', 'Sorcery', '{0}', 'Return target creature card from your graveyard to the battlefield. If a Hero enters this way, it enters with two additional +1/+1 counters on it.');
    for (const [type, n] of [['Creature — Hero', 2], [C, 0]] as const) {
      const t = playTable({ hands: [[call], []], graveyards: [[beast('Test Dead', '', '1/1', type)], []] });
      t.cast(0, 'Test Call', aimAt(['Test Dead']));
      expect([zone(t, 'Test Dead'), countersOf(t, 'Test Dead')]).toStrictEqual(['battlefield', n]);
    }
    expect(reading('Draw a card. If a Hero enters this way, it enters with two additional +1/+1 counters on it.', 'Sorcery')).not.toStrictEqual(['understood']);
  });
  it('"each of them enters with an additional -1/-1 counter"', () => {
    const t = playTable({ hands: [[readCard('Test Return', 'Sorcery', '{0}', 'Put one, two, or three target creature cards from graveyards onto the battlefield under your control. Each of them enters with an additional -1/-1 counter on it.')], []], graveyards: [[beast('Test Dead')], [beast('Test Gone')]] });
    t.cast(0, 'Test Return', aimAt(['Test Dead', 'Test Gone']));
    expect([power(t, 'Test Dead'), power(t, 'Test Gone')]).toStrictEqual([1, 1]);
  });
});

describe('amounts and recipients', () => {
  it('"each other attacking creature that shares a creature type with it" (CR 205.3m, 702.73a)', () => {
    const rage = readCard('Test Rage', 'Enchantment', '{1}', 'Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it.');
    const t = playTable({ battlefield: [[rage, beast('Elf A', '', '1/1', 'Creature — Elf'), beast('Elf B', '', '1/1', 'Creature — Elf Scout'), beast('Ogre', '', '1/1', 'Creature — Ogre'), beast('Shifter', 'Changeling', '1/1', 'Creature — Shapeshifter')], []] });
    fight(t, [['Elf A', 1], ['Elf B', 1], ['Ogre', 1], ['Shifter', 1]]);
    expect(t.life(1)).toBe(40 - (3 + 3 + 2 + 4));
  });
  it('one creature deals damage to each other creature and each opponent (CR 120.1)', () => {
    const blaze = readCard('Test Blaze', 'Sorcery', '{0}', 'Target creature you control deals damage equal to its power to each other creature and each opponent.');
    const t = playTable({ players: 3, battlefield: [[beast('Test Big', '', '3/3'), beast('Test Small')], [beast('Test Foe', '', '3/4')], []], hands: [[blaze], [], []] });
    t.cast(0, 'Test Blaze', aimAt(['Test Big']));
    expect([zone(t, 'Test Big'), zone(t, 'Test Small'), t.sc.find('Test Foe').damage, t.sc.find('Test Big').damage, t.life(0), t.life(1), t.life(2)]).toStrictEqual(['battlefield', 'graveyard', 3, 0, 40, 37, 37]);
  });
  it('a number of counters equal to a power, on another creature', () => {
    const herd = beast('Test Herder', "When this creature enters, put a number of +1/+1 counters equal to this creature's power on up to one other target creature.", '3/3');
    const t = playTable({ battlefield: [[beast('Test Bear')], []], hands: [[herd], []] });
    t.cast(0, 'Test Herder', aimAt(['Test Bear']));
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Herder')]).toStrictEqual([3, 0]);
  });
  it('"that much mana of any one color", kept until end of turn; a counter for each token', () => {
    const star = beast('Test Star', "Whenever this creature deals combat damage to a player, add that much mana of any one color. Until end of turn, you don't lose this mana as steps and phases end.", '3/3');
    const t = playTable({ battlefield: [[star], []], hands: [[readCard('Test Feast', 'Sorcery', '{R}{R}{R}', 'You gain 5 life.')], []] });
    fight(t, [['Test Star', 1]], [], (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined));
    expect(t.sc.state.players[0]?.pool.length).toBe(3);
    const nest = beast('Test Nest', 'When this creature dies, for each +1/+1 counter on it, create a 1/1 black Insect creature token with flying.');
    const u = playTable({ battlefield: [[nest], []], hands: [[readCard('Test Doom', 'Sorcery', '{0}', 'Destroy target creature.')], []] });
    u.sc.find('Test Nest').counters['+1/+1'] = 2;
    u.cast(0, 'Test Doom', aimAt(['Test Nest']));
    expect(countNamed(u, 'Insect')).toBe(2);
  });
  it('a land card with a basic land type, whether it is basic or not (CR 305.6)', () => {
    const scout = readCard('Test Atlas', 'Sorcery', '{0}', 'Search your library for a land card with a basic land type, reveal it, put it into your hand, then shuffle.');
    const from: number[] = [];
    const see: Chooser = (p) => { if (p.body.k === 'chooseObjects') from.push(p.body.from.length); return undefined; };
    const t = playTable({ hands: [[scout], []], libraries: [[readCard('Test Dual', 'Land — Forest Island', '', ''), basic('Swamp'), readCard('Test Waste', 'Land', '', '{T}: Add {C}.'), beast('Test Bear')], []] });
    t.cast(0, 'Test Atlas', both(see, pick('Test Dual')));
    expect(from[0]).toBe(2);
    expect(zone(t, 'Test Dual')).toBe('hand');
  });
});

describe('offers and costs', () => {
  it('a targeted opponent may draw: that player is asked (CR 608.2d)', () => {
    const host = readCard('Test Host', 'Sorcery', '{0}', 'You draw a card and target opponent may draw a card.');
    for (const [say1, n] of [[yes, 1], [no, 0]] as const) {
      const t = playTable({ hands: [[host], []], libraries: [lib(), lib()] });
      t.cast(0, 'Test Host', both(aimAt([1]), say1));
      expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([1, n]);
    }
  });
  it('each player may discard their hand and draw', () => {
    const wheel = readCard('Test Storm', 'Sorcery', '{0}', 'Each player may discard their hand and draw three cards.');
    const t = playTable({ hands: [[wheel, beast('Mine A')], [beast('Yours A'), beast('Yours B')]], libraries: [lib(), lib()] });
    t.cast(0, 'Test Storm', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 0 } : undefined));
    expect([t.hand(0).length, t.names(t.hand(1)), zone(t, 'Mine A')]).toStrictEqual([3, ['Yours A', 'Yours B'], 'graveyard']);
  });
  it('"sacrifice a Swamp and a Forest" takes two permanents (CR 118.3)', () => {
    const rite = readCard('Test Pit', 'Artifact', '{1}', 'Sacrifice a Swamp and a Forest: You gain 3 life.');
    const dual = readCard('Test Dual', 'Land — Swamp Forest', '', '');
    expect(() => playTable({ battlefield: [[rite, dual], []] }).activate(0, 'Test Pit', 0)).toThrow();   // it can be begun, never paid
    const t = playTable({ battlefield: [[rite, dual, basic('Forest', 'Test Wood')], []] });
    const asked: number[] = [];
    t.activate(0, 'Test Pit', 0, (p, u) => { if (p.body.k !== 'chooseObjects') return undefined; asked.push(p.body.from.length); return { k: 'chooseObjects', objs: [u.sc.id(asked.length === 1 ? 'Test Dual' : 'Test Wood')] }; });
    expect([t.life(0), zone(t, 'Test Dual'), zone(t, 'Test Wood')]).toStrictEqual([43, 'graveyard', 'graveyard']);
  });
});

describe('one of the top cards to each place (CR 608.2c, 701.20)', () => {
  const turn = readCard('Test Turn', 'Sorcery', '{0}', 'Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them. You may play the exiled card this turn.');
  it('hand, bottom, exile; the exiled one may be played', () => {
    const t = playTable({ hands: [[turn], []], libraries: [[beast('Top A'), beast('Top B'), beast('Top C'), ...lib(2)], lib()] });
    let k = 0;
    t.cast(0, 'Test Turn', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(['Top B', 'Top A'][k++] as string)] } : undefined));
    expect([zone(t, 'Top A'), zone(t, 'Top B'), zone(t, 'Top C')]).toStrictEqual(['library', 'hand', 'exile']);
    t.cast(0, 'Top C');
    expect(zone(t, 'Top C')).toBe('battlefield');
  });
  it('with one card in the library it goes to the first place, and nothing is exiled', () => {
    const t = playTable({ hands: [[turn], []], libraries: [[beast('Top A')], lib()] });
    t.cast(0, 'Test Turn');
    expect([zone(t, 'Top A'), t.sc.state.zones.exile.length]).toStrictEqual(['hand', 0]);
  });
  it('the numbers must agree', () => {
    expect(reading('Look at the top four cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them.', 'Sorcery')).not.toStrictEqual(['understood']);
  });
});

describe('a card exiled with a permanent, put into its owner\'s graveyard (CR 607.2a)', () => {
  const purse = readCard('Test Purse', 'Artifact', '{1}', "{0}: Exile target card from your graveyard.\n{T}: Put a card exiled with this artifact into its owner's graveyard. If it's a land card, create a Treasure token. If it's a nonland card, create a 2/2 black Rogue creature token.");
  it('and what follows looks at that card', () => {
    for (const [card, treasure, rogue] of [[basic('Forest', 'Test Wood'), 1, 0], [beast('Test Dead'), 0, 1]] as const) {
      const t = playTable({ battlefield: [[purse], []], graveyards: [[card], []] });
      t.activate(0, 'Test Purse', 0, aimAt([card.card.name]));
      expect(zone(t, card.card.name)).toBe('exile');
      t.activate(0, 'Test Purse', 1);
      expect([zone(t, card.card.name), countNamed(t, 'Treasure'), countNamed(t, 'Rogue')]).toStrictEqual(['graveyard', treasure, rogue]);
    }
  });
});
