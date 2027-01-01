// What an audit by play found wrong in wordings that read as understood: one game for each, with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, fight, pick, playedWhole, readCard } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, creature } from './testing/scenario.js';

const wood = (n: number) => Array.from({ length: n }, () => basic('Forest'));
const bear = (name: string, p = 2, t = 2) => creature(name, '{1}{G}', p, t);

describe('who does it, and to what', () => {
  it("target permanent's controller sacrifices it: an opponent's, by that opponent", () => {
    const t = playedWhole({ hands: [[readCard('Test Weft', 'Instant', '{U}', "Target permanent's controller sacrifices it. If the player does, they reveal cards from the top of their library until they reveal a permanent card that shares a card type with the sacrificed permanent, put that card onto the battlefield, then shuffle.")], []], battlefield: [[], [bear('Test Ox')]], libraries: [wood(5), [basic('Island'), bear('Test Elk'), ...wood(5)]] });
    t.cast(0, 'Test Weft', aimAt(['Test Ox']));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Elk').zone, t.sc.find('Test Elk').controller]).toStrictEqual(['graveyard', 'battlefield', 1]);
  });
  it.each([
    ['exile the top card of your library. You may play that card this turn.', ['Forest']],
    ['exile a number of cards from the top of your library equal to its power, then choose a card exiled this way. Until the end of your next turn, you may play that card.', ['Forest', 'Forest', 'Forest']],
  ])('a card exiled as the creature dies may be played, not the creature: %s', (then, exiled) => {
    const t = playedWhole({ hands: [[readCard('Test Spark', 'Sorcery', '{R}', 'Test Spark deals 3 damage to target creature. When that creature dies this turn, ' + then)], []], battlefield: [[], [bear('Test Ox', 3, 3)]], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Spark', both(aimAt(['Test Ox'])));
    const gone = t.sc.state.zones.exile;
    expect(t.names(gone)).toStrictEqual(exiled);
    const plays = gone.filter((id) => { try { t.d.act(0, { t: 'playLand', obj: id, face: 'front' }); return true; } catch { return false; } });
    expect(plays).toHaveLength(1);
  });
});

describe('the player an instruction goes on about', () => {
  const both4 = (text: string) => playedWhole({ hands: [[readCard('Test Edict', 'Sorcery', '{B}', text)], [bear('Test Hen')]], battlefield: [[bear('Test Ox')], [bear('Test Elk'), bear('Test Cow')]], libraries: [wood(5), wood(5)] });
  it.each([
    ['Target opponent creates a Treasure token and loses 1 life.', [40, 39], [0, 1]],
    ['Each opponent creates a Treasure token and loses 1 life.', [40, 39], [0, 1]],
    ['Each player creates a Treasure token and gains 1 life.', [41, 41], [1, 1]],
    ['Destroy target creature. Its controller creates a Treasure token and loses 3 life.', [40, 37], [0, 1]],
    ['Destroy all creatures. For each creature destroyed this way, its controller creates a Treasure token and loses 1 life.', [39, 38], [1, 2]],
    ['Destroy all creatures. For each creature destroyed this way, its controller loses 2 life and creates a Treasure token.', [38, 36], [1, 2]],
  ])('%s', (text, life, tokens) => {
    const t = both4(text);
    t.cast(0, 'Test Edict', aimAt(text.includes('creature') ? ['Test Elk'] : [1]));
    const made = (seat: number) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Treasure' && t.sc.state.objects[id]?.controller === seat).length;
    expect([[t.life(0), t.life(1)], [made(0), made(1)]]).toStrictEqual([life, tokens]);
  });
  it('"then discards a card" after a token', () => {
    const t = both4('Target opponent creates a Treasure token, then discards a card.');
    t.cast(0, 'Test Edict', aimAt([1]));
    expect(t.sc.find('Test Hen').zone).toBe('graveyard');
  });
});

describe('what happens at one time', () => {
  const COUNTS = readCard('Test Census', 'Enchantment', '{1}{W}', 'Whenever one or more creatures enter, put a charge counter on this enchantment.');
  const GREETS = readCard('Test Herald', 'Enchantment', '{1}{W}', 'Whenever one or more artifacts you control enter, each opponent loses that much life and you draw a card.');
  const counters = (t: ReturnType<typeof playedWhole>) => t.sc.find('Test Census').counters.charge ?? 0;
  it.each([
    ['Create a 1/1 white Soldier creature token. Draw a card. Create a 1/1 white Soldier creature token.', 2],
    ['Create two 1/1 white Soldier creature tokens.', 1],
    ['Each player creates a 1/1 white Soldier creature token.', 1],
    ['You and target opponent each create a 1/1 white Soldier creature token.', 1],
    ['Create a 1/1 white Soldier creature token and a 2/2 black Zombie creature token.', 1],
    ["For each creature you control, create a token that's a copy of that creature.", 1],
  ])('"one or more enter" triggers once for each time tokens are made (CR 603.2c): %s', (text, n) => {
    const t = playedWhole({ battlefield: [[COUNTS, bear('Test Ox'), bear('Test Elk')], []], hands: [[readCard('Test Muster', 'Sorcery', '{W}', text)], []], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Muster');
    expect(counters(t)).toBe(n);
  });
  it('the number of each time is its own', () => {
    const t = playedWhole({ battlefield: [[GREETS], []], hands: [[readCard('Test Muster', 'Sorcery', '{W}', 'Create two Treasure tokens. Draw a card. Create a Treasure token.')], []], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Muster');
    expect([t.life(1), t.hand(0).length]).toStrictEqual([37, 3]); // 2 and 1, each with its card, and the spell's own card
  });
  it('pay X life, of a spell with an X in its cost: what it was cast with (CR 107.3i)', () => {
    const t = playedWhole({ battlefield: [[bear('Test Ox')], [bear('Test Elk'), bear('Test Cow')]], hands: [[readCard('Test Toll', 'Sorcery', '{X}{B}', "For each creature, its controller sacrifices it unless they pay X life.")], []], pools: ['BBB', ''], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Toll', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Elk').zone, t.sc.find('Test Cow').zone, t.life(0), t.life(1)]).toStrictEqual(['graveyard', 'battlefield', 'battlefield', 40, 36]);
  });
  it('a part of each hand is discarded by all at the same time, each choosing first (CR 101.4)', () => {
    const notes = readCard('Test Ledger', 'Enchantment', '{1}{B}', 'Whenever one or more players discard one or more cards, put a charge counter on this enchantment.');
    const t = playedWhole({ battlefield: [[notes], []], hands: [[readCard('Test Blight', 'Sorcery', '{B}', 'Each player discards half the cards in their hand, rounded up.'), ...wood(3)], wood(5)], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Blight');
    expect([t.hand(0).length, t.hand(1).length, t.sc.find('Test Ledger').counters.charge]).toStrictEqual([1, 2, 1]);
  });
  it('the copies encore makes, one for each opponent, are made together (CR 702.141a)', () => {
    const t = playedWhole({ players: 3, battlefield: [[COUNTS], [], []], graveyards: [[readCard('Test Ghoul', 'Creature — Zombie', '{B}', 'Encore {1}{B}', '2/2')], [], []], hands: [[], [], []], libraries: [wood(5), wood(5), wood(5)], pools: ['BBB', '', ''] });
    t.activate(0, 'Test Ghoul', chars(t.sc.state, t.sc.lib, t.sc.id('Test Ghoul')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect([countNamed(t, 'Test Ghoul'), counters(t)]).toStrictEqual([2, 1]);
  });
  it('the copies myriad makes too (CR 702.116a)', () => {
    const t = playedWhole({ players: 4, battlefield: [[COUNTS, readCard('Test Banner', 'Creature — Human', '{W}', 'Myriad', '2/2')], [], [], []], hands: [[], [], [], []], libraries: [wood(5), wood(5), wood(5), wood(5)] });
    fight(t, [['Test Banner', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(counters(t)).toBe(1);
  });
  it('to another and to itself: one event (CR 120.4)', () => {
    const t = playedWhole({ battlefield: [[bear('Test Ox', 3, 5), readCard('Test Font', 'Enchantment', '{W}', 'Creatures you control have lifelink.'), readCard('Test Ledger', 'Enchantment', '{W}', 'Whenever you gain life, put a charge counter on this enchantment.')], []], hands: [[readCard('Test Burst', 'Sorcery', '{R}', 'Target creature you control deals X damage to any other target and X damage to itself, where X is its power.')], []], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Burst', aimAt(['Test Ox'], [1]));
    expect([t.life(0), t.life(1), t.sc.find('Test Ox').damage, t.sc.find('Test Ledger').counters.charge]).toStrictEqual([46, 37, 3, 1]);
  });
  it.each([
    ['Whenever an opponent discards one or more cards, you gain 1 life.', 'Each player discards two cards.', 42],
    ['Whenever a player discards one or more cards, you gain 1 life.', 'Each player discards two cards.', 43],
    ['Whenever one or more players discard one or more cards, you gain 1 life.', 'Each player discards two cards.', 41],
    ['Whenever a player mills one or more lands, you gain that much life.', 'Each player mills two cards.', 46],
    ['Whenever a player mills one or more lands, you gain 1 life.', 'Each player mills two cards.', 43],
    ["Whenever one or more cards are put into an opponent's graveyard from anywhere, you gain 1 life.", 'Each player mills two cards.', 42],
    ['Whenever one or more land cards are milled, you gain 1 life.', 'Each player mills two cards.', 41],
    ["Whenever one or more cards are put into an opponent's graveyard from anywhere, you gain that much life.", 'Each player mills two cards.', 44],
    ['Whenever an opponent sacrifices one or more creatures, you gain 1 life.', 'Each player sacrifices a creature.', 42],
  ])('once for each player who did it, or once for all (CR 603.2c): %s', (text, done, life) => {
    const t = playedWhole({ players: 3, battlefield: [[readCard('Test Ledger', 'Enchantment', '{W}', text), bear('Test Ox')], [bear('Test Elk')], [bear('Test Cow')]], hands: [[readCard('Test Call', 'Sorcery', '{W}', done), ...wood(3)], wood(3), wood(3)], libraries: [wood(5), wood(5), wood(5)] });
    t.cast(0, 'Test Call');
    expect(t.life(0)).toBe(life);
  });
  it('"that player", of each of several: their own number', () => {
    const t = playedWhole({ players: 3, battlefield: [[readCard('Test Ledger', 'Enchantment', '{W}', "Whenever one or more cards are put into an opponent's graveyard from anywhere, that player loses that much life.")], [], []], hands: [[readCard('Test Call', 'Sorcery', '{W}', 'Each opponent mills two cards.')], [], []], libraries: [wood(5), wood(5), wood(5)] });
    t.cast(0, 'Test Call');
    expect([t.life(1), t.life(2)]).toStrictEqual([38, 38]);
  });
  it.each([
    ['Return any number of cards with different mana values from your graveyard to your hand.', 'each with a different mana value'],
    ['You may tap any number of untapped creatures you control. Draw a card for each creature tapped this way.', 'You may: tap any number'],
  ])('the question says what is asked: %s', (text, asked) => {
    const t = playedWhole({ battlefield: [[bear('Test Ox')], []], graveyards: [[bear('Test Elk'), basic('Forest')], []], hands: [[readCard('Test Call', 'Sorcery', '{W}', text)], []], libraries: [wood(5), wood(5)] });
    const questions: string[] = [];
    t.cast(0, 'Test Call', (p) => { questions.push(JSON.stringify(p.body)); return undefined; });
    expect(questions.join(' ')).toContain(asked);
  });
  it('each player creates as many as they discarded: at the same time (CR 608.2f)', () => {
    const t = playedWhole({ battlefield: [[COUNTS], []], hands: [[readCard('Test Call', 'Sorcery', '{B}', 'Each player discards all the cards in their hand, then creates that many 2/2 black Zombie creature tokens.'), ...wood(1)], wood(2)], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Call');
    expect([countNamed(t, 'Zombie'), counters(t)]).toStrictEqual([3, 1]);
  });
  it('"target opponent ... gets a poison counter, then mills": one target, and that player all along (CR 115.1, 608.2c)', () => {
    const t = playedWhole({ players: 3, battlefield: [[], [], []], hands: [[readCard('Test Web', 'Sorcery', '{B}', 'Target opponent loses 2 life, gets a poison counter, then mills three cards.')], [], []], libraries: [wood(5), wood(5), wood(5)] });
    const asked: number[] = [];
    t.cast(0, 'Test Web', (p) => { if (p.body.k !== 'targets') return undefined; asked.push(p.body.reqs.length); return { k: 'targets', chosen: [[{ player: 2 }]] }; });
    expect([asked, t.life(2), t.sc.state.players[2]?.poison, ...[2, 0].map((seat) => t.sc.state.zones.graveyard[seat as 0]?.length ?? 0)]).toStrictEqual([[1], 38, 1, 3, 1]);
  });
  it('"the owner of target permanent shuffles it into their library, then draws": the owner draws (CR 608.2c)', () => {
    const t = playedWhole({ battlefield: [[], [bear('Test Elk')]], hands: [[readCard('Test Gift', 'Instant', '{W}', 'The owner of target nonland permanent shuffles it into their library, then draws two cards.')], []], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Gift', aimAt(['Test Elk']));
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 2]);
  });
  it('"as an additional cost to cast this spell, waterbend {X}": X is asked for, and tapped creatures help (CR 601.2b, 701.67a)', () => {
    const wave = readCard('Test Swell', 'Sorcery', '{U}', 'As an additional cost to cast this spell, waterbend {X}.\nTap up to X target creatures.');
    const t = playedWhole({ battlefield: [[bear('Test Ox')], [bear('Test Elk'), bear('Test Cow')]], hands: [[wave], []], libraries: [wood(5), wood(5)], pools: ['UU', ''] });
    const most: unknown[] = [];
    t.cast(0, 'Test Swell', (p, table) => {
      if (p.body.k === 'x') { most.push(p.body.max); return { k: 'x', x: 2 }; }
      if (p.body.k === 'chooseObjects') return pick('Test Ox')(p, table);
      return aimAt(['Test Elk', 'Test Cow'])(p, table);
    });
    expect([most, ...['Test Ox', 'Test Elk', 'Test Cow'].map((n) => t.sc.find(n).status.tapped)]).toStrictEqual([[2], true, true, true]);
  });
});
