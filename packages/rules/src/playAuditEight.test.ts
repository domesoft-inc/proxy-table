// What the last audit by play found wrong in wordings that read as understood: one game for each, with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, fight, playedWhole, readCard, written } from './testing/play.js';
import type { Card } from '@proxytable/shared';
import { compileCard } from './text/compile.js';
import { chars } from './characteristics.js';
import { basic, creature } from './testing/scenario.js';

const wood = (n: number) => Array.from({ length: n }, () => basic('Forest'));
const bear = (name: string, p = 2, t = 2) => creature(name, '{1}{G}', p, t);

describe('who does it, and with what', () => {
  it('each opponent chooses a different card: not one chosen before them (CR 101.4)', () => {
    const t = playedWhole({ players: 3, hands: [[readCard('Test Counsel', 'Sorcery', '{U}', 'Reveal the top four cards of your library. Starting with the next opponent in turn order, each opponent chooses a different nonland card from among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order.')], [], []], battlefield: [[], [], []], libraries: [[bear('Test Ox'), bear('Test Elk'), bear('Test Hen'), ...wood(5)], wood(5), wood(5)] });
    const asked: [number, number][] = [];
    t.cast(0, 'Test Counsel', (p) => { if (p.body.k === 'chooseObjects' && p.body.max === 1) asked.push([p.seat, p.body.from.length]); return undefined; });
    expect([asked, t.names(t.sc.state.zones.hand[0] ?? [])]).toStrictEqual([[[1, 3], [2, 2]], ['Test Ox', 'Test Elk']]);
  });
});

describe('what a cost is paid with', () => {
  const captain = (cost: string) => readCard('Test Captain', 'Creature — Human Knight', '{W}', cost + ': Draw a card.', '2/2');
  const knight = (name: string) => readCard(name, 'Creature — Human Knight', '{W}', '', '2/2');
  const table = (cost: string, others: number) => playedWhole({ hands: [[], []], battlefield: [[captain(cost), ...Array.from({ length: others }, (_, i) => knight('Test Squire ' + (i + 1)))], []], libraries: [wood(5), wood(5)] });
  const tapped = (t: ReturnType<typeof table>) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.tapped).length;
  it.each([['{T}, Tap two untapped Knights you control', 2], ['{T}, Tap X untapped Knights you control', 2]])('%s: what is tapped for {T} is not one of them (CR 118.3)', (cost, n) => {
    const t = table(cost, 2);
    const most: unknown[] = [];
    t.activate(0, 'Test Captain', 0, (p) => { if (p.body.k !== 'x') return undefined; most.push(p.body.max); return { k: 'x', x: n }; });
    expect([tapped(t), t.hand(0).length, most]).toStrictEqual([3, 1, cost.includes('X') ? [2] : []]);
  });
  it('and one too few cannot pay', () => {
    const t = table('{T}, Tap two untapped Knights you control', 1);
    expect(() => t.activate(0, 'Test Captain', 0)).toThrow();
  });
});

describe('a keyword given to spells', () => {
  it('said of creatures and of spells in one breath: both have it, and no other spell (CR 611.3a, 702.15b)', () => {
    const bolt = (name: string, kind: string) => readCard(name, 'Sorcery' + kind, '{R}', name + ' deals 2 damage to any target.');
    const t = playedWhole({ battlefield: [[readCard('Test Tutor', 'Enchantment', '{W}', 'Noble creatures you control and Lesson spells you control have lifelink.'), readCard('Test Duke', 'Creature — Noble', '{W}', '', '2/2'), bear('Test Ox')], []], hands: [[bolt('Test Lesson', ' — Lesson'), bolt('Test Spark', '')], []], libraries: [wood(5), wood(5)] });
    const life: number[] = [];
    for (const name of ['Test Lesson', 'Test Spark']) { t.cast(0, name, aimAt([1])); life.push(t.life(0)); }
    fight(t, [['Test Duke', 1], ['Test Ox', 1]]);
    expect([...life, t.life(0)]).toStrictEqual([42, 42, 44]);
  });
});

describe('what several players do by one instruction', () => {
  const census = (name: string, text: string) => readCard(name, 'Enchantment', '{W}', text + ', put a charge counter on this enchantment.');
  const counted = (t: ReturnType<typeof playedWhole>, name: string) => t.sc.find(name).counters.charge ?? 0;
  const COMES = census('Test Census', 'Whenever one or more creatures enter');
  const yes = (said: (seat: number) => boolean = () => true) => (p: Parameters<NonNullable<Parameters<ReturnType<typeof playedWhole>['cast']>[2]>>[0]) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: said(p.seat) } : undefined);
  const one = (text: string, hands: [number, number, number] = [0, 0, 0]) => playedWhole({
    players: 3, battlefield: [[COMES], [], []], graveyards: [[bear('Test Ox'), bear('Test Elk'), bear('Test Hen')], [bear('Test Cow')], [bear('Test Sow')]],
    hands: [[readCard('Test Call', 'Sorcery', '{B}', text), ...wood(hands[0])], wood(hands[1]), wood(hands[2])], libraries: [wood(5), wood(5), wood(5)],
  });
  const back = 'Tempting offer — Return a creature card from your graveyard to the battlefield. Each opponent may return a creature card from their graveyard to the battlefield. For each opponent who does, return a creature card from your graveyard to the battlefield.';
  it.each([[() => true, 5, 3], [(seat: number) => seat === 1, 3, 3], [() => false, 1, 1]])('who put a card onto the battlefield is known, and nobody is asked about it (CR 608.2c)', (said, creatures, times) => {
    const t = one(back);
    t.cast(0, 'Test Call', yes(said));
    expect([t.sc.state.zones.battlefield.length - 1, counted(t, 'Test Census'), t.asked.filter((p) => p.body.k === 'yesNo').length]).toStrictEqual([creatures, times, 2]);
  });
  const TAKES = census('Test Ledger', 'Whenever one or more players discard one or more cards');
  const GIVES = census('Test Tally', 'Whenever one or more nontoken creatures die');
  const offered = (text: string) => playedWhole({
    players: 3, battlefield: [[COMES, TAKES, GIVES], [bear('Test Elk'), bear('Test Hen')], [bear('Test Cow'), bear('Test Sow')]], hands: [[readCard('Test Call', 'Sorcery', '{X}{B}', text)], [basic('Forest'), basic('Island')], [basic('Forest'), basic('Island')]], libraries: [wood(5), wood(5), wood(5)],
  });
  /** Yes, and the last of what may be chosen: never what would be taken with nobody asked. */
  const last = (p: Parameters<ReturnType<typeof yes>>[0]) => (p.body.k === 'chooseObjects' && p.body.min === 1 ? { k: 'chooseObjects' as const, objs: p.body.from.slice(-1) } : p.body.k === 'x' ? { k: 'x' as const, x: 2 } : yes()(p));
  it('"unless they discard a card": each chooses which, and they go together (CR 101.4, 601.2b, 608.2f)', () => {
    const t = offered('Each opponent loses 3 life unless they discard a card.');
    t.cast(0, 'Test Call', last);
    expect([1, 2].map((seat) => t.names(t.sc.state.zones.graveyard[seat] ?? []))).toStrictEqual([['Island'], ['Island']]);
    expect([t.life(1), t.life(2), counted(t, 'Test Ledger')]).toStrictEqual([40, 40, 1]);
  });
  it('"unless they sacrifice a creature": which one is theirs to say', () => {
    const t = offered('Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.');
    t.cast(0, 'Test Call', last);
    expect([...['Test Elk', 'Test Hen', 'Test Cow', 'Test Sow'].map((name) => t.sc.find(name).zone), counted(t, 'Test Tally')]).toStrictEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard', 1]);
  });
  it('those who do not pay sacrifice together', () => {
    const t = offered('Each opponent sacrifices a creature of their choice unless they pay 2 life.');
    t.cast(0, 'Test Call', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : last(p)));
    expect([...['Test Elk', 'Test Hen', 'Test Cow', 'Test Sow'].map((name) => t.sc.find(name).zone), counted(t, 'Test Tally')]).toStrictEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard', 1]);
  });
  it('a tempting offer of tokens: yours, theirs, and yours again are three times (CR 608.2c, 608.2f)', () => {
    const offer = 'reate X 1/1 red Elemental creature tokens with haste. ';
    const t = offered('Tempting offer — C' + offer + 'Each opponent may c' + offer + 'For each opponent who does, c' + offer.trim());
    t.cast(0, 'Test Call', last);
    const made = [0, 1, 2].map((seat) => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === 'Elemental' && t.sc.state.objects[id]?.controller === seat).length);
    expect([made, counted(t, 'Test Census')]).toStrictEqual([[6, 2, 2], 3]);
  });
  it('"for each vote an opponent received, ~ deals 2 damage to that player and each creature": one event (CR 120.3, 608.2f)', () => {
    const t = playedWhole({
      players: 3, battlefield: [[readCard('Test Font', 'Enchantment', '{W}', 'Instant and sorcery spells you control have lifelink.'), census('Test Ledger', 'Whenever you gain life')], [bear('Test Elk', 3, 9)], [bear('Test Cow', 3, 9)]],
      hands: [[readCard('Test Ballot', 'Sorcery', '{R}', 'Secret council — Each player secretly votes for another player, then those votes are revealed. For each vote an opponent received, Test Ballot deals 2 damage to that player and each creature that player controls. For each vote you received, draw a card.')], [], []], libraries: [wood(5), wood(5), wood(5)],
    });
    t.cast(0, 'Test Ballot', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.seat === 2 ? 1 : p.body.texts.length - 1] } : p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: p.seat === 2 ? 1 : 2 } : undefined));
    expect([t.life(0), t.life(1), t.life(2), t.sc.find('Test Elk').damage, t.sc.find('Test Cow').damage, counted(t, 'Test Ledger')]).toStrictEqual([52, 38, 36, 2, 4, 1]);
  });
});

describe('a token that only the card of its name describes', () => {
  const maker = written('Test Minter', 'Sorcery', '{1}', 'Create a Lucky Coin token.').card as unknown as Card;
  const read = (names: string[]) => compileCard(maker, null, { names }).faces[0]?.abilities.map((a) => a.conf);
  it.each([[['Test Minter', 'Lucky Coin'], 'understood'], [['Lucky Coin Token'], 'understood'], [['Test Minter', 'Lucky Charm'], 'none']])('with %j in the pool: %s', (names, conf) => {
    expect(read(names)).toStrictEqual([conf]);   // (CR 111.4: where nobody knows what it is, the players make it.)
  });
});

describe('what a permanent makes of the spells of its controller', () => {
  it('"nonland permanents you control and permanent spells you control are enchantments": the spell is one as it is cast, an instant is not (CR 611.3a, 613.1d)', () => {
    const arcade = readCard('Test Arcade', 'Enchantment', '{4}{W}', 'Nonland permanents you control and permanent spells you control are enchantments in addition to their other types.');
    const hears = readCard('Test Parlor', 'Artifact', '{2}', 'Whenever you cast an enchantment spell, you gain 1 life.');
    const t = playedWhole({ battlefield: [[arcade, hears], [hears]], hands: [[bear('Test Elk'), readCard('Test Spark', 'Instant', '{R}', 'Draw a card.')], [bear('Test Cow')]], libraries: [wood(5), wood(5)] });
    t.cast(0, 'Test Spark');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Elk');
    expect([t.life(0), chars(t.sc.state, t.sc.lib, t.sc.find('Test Elk').id).types.includes('enchantment'), chars(t.sc.state, t.sc.lib, t.sc.find('Test Cow').id).types.includes('enchantment')]).toStrictEqual([41, true, false]);
  });
});

describe('what the same effect did before counts as done this turn (CR 608.2h)', () => {
  it('"you may discard a card. Then you get an experience counter for each player who discarded a card this turn"', () => {
    const t = playedWhole({ hands: [[readCard('Test Spark', 'Sorcery', '{R}', 'You may discard a card. Then you get an experience counter for each player who discarded a card this turn.'), basic('Forest')], []] });
    t.cast(0, 'Test Spark', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.state.players[0]?.counters).toStrictEqual({ experience: 1 });
  });
});
