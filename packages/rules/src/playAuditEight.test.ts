// What the last audit by play found wrong in wordings that read as understood: one game for each, with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, fight, playedWhole, readCard } from './testing/play.js';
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
});
