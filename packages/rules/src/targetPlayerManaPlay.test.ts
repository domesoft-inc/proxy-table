// "Target player adds one mana of any color": no mana ability, as it has a target (CR 605.1a), so it uses the stack; the target gets the mana
// and says its color (CR 106.4). And "If you put an artifact onto the battlefield this way" when nothing was put.
import { expect, it } from 'vitest';
import { aimAt, playTable, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const manaOf = (p: object): string => JSON.stringify((p as { pool?: unknown; mana?: unknown }).pool ?? (p as { mana?: unknown }).mana);

it('the targeted player gets the mana and is asked for its color', () => {
  const t = playTable({ battlefield: [[readCard('Test Fount', 'Artifact', '{1}', '{T}: Target player adds one mana of any color.')], []] });
  const before = t.sc.state.players.map(manaOf);
  t.d.act(0, { t: 'activate', obj: t.sc.state.zones.battlefield[0]!, ability: 0 });
  let asked: number[] = [];
  let stacked = false;
  let red = '';
  for (let i = 0; i < 30; i++) {
    const s = t.sc.state;
    if (s.zones.stack.length > 0) stacked = true;
    const p = s.pending?.prompts[0];
    if (!p && s.zones.stack.length === 0) break;
    if (!p) { t.d.pass(s.turn.priority!); red = manaOf(t.sc.state.players[1]!); continue; }
    expect(p.body.k).not.toBe('resolveByHand');
    if (p.body.k !== 'targets') asked = [...asked, p.seat];
    const answer = aimAt([1])(p, t) ?? (p.body.k === 'modes' ? { k: 'modes' as const, modes: [3] } : undefined);
    if (!answer) throw new Error('asked ' + JSON.stringify(p.body));
    t.d.act(p.seat, { t: 'answer', prompt: p.id, answer });
    red = manaOf(t.sc.state.players[1]!);
  }
  expect([stacked, asked]).toEqual([true, [1]]);
  expect(manaOf(t.sc.state.players[0]!)).toBe(before[0]);
  expect(red).not.toBe(before[1]);
});

it.each([[true, 2], [false, 0]])('an artifact put this way, taken: %s', (yes, n) => {
  // The source is an artifact itself: with nothing put, it is not "it".
  const maker = readCard('Test Maker', 'Artifact Creature — Human', '{1}', '{0}: You may put a creature or Vehicle card from your hand onto the battlefield. If you put an artifact onto the battlefield this way, put two +1/+1 counters on it.', '1/1');
  const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{3}', '', '3/3');
  const t = playTable({ hands: [[golem], []], battlefield: [[maker], []] });
  t.activate(0, 'Test Maker', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
  const on = (name: string) => t.sc.state.zones.battlefield.filter((x) => t.names([x])[0] === name).map((x) => t.sc.state.objects[x]!.counters?.['+1/+1'] ?? 0);
  expect([on('Test Maker'), on('Test Golem')]).toEqual([[0], yes ? [n] : []]);
});

it.each([[true, 44], [false, 40]])('a land put this way, taken: %s; the card just drawn is never "it"', (yes, life) => {
  const cave = readCard('Test Hollow', 'Land — Cave', '', '{T}: Add {C}.');
  const digging = readCard('Test Digging', 'Enchantment', '{U}', "When this enchantment enters, draw a card, then you may put a land card from your hand onto the battlefield. If you put a Cave onto the battlefield this way, you gain 4 life.");
  const t = playTable({ pools: ['U', ''], hands: [[digging], []], libraries: [[cave, creature('Test Cub', '{1}', 1, 1)], []] });
  t.cast(0, 'Test Digging', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
  expect([t.life(0), t.names(t.hand(0))]).toEqual([life, yes ? [] : ['Test Hollow']]);
});

it.each([['Legendary Creature — Human', 43], ['Creature — Human', 40]])('"if it was a legendary spell", of a countered %s', (type, life) => {
  const gale = readCard('Test Gale', 'Instant', '{U}', 'Counter target creature spell. If it was a legendary spell, you gain 3 life.');
  const t = playTable({ pools: ['W', 'U'], hands: [[readCard('Test Queen', type, '{W}', '', '2/2')], [gale]] });
  t.put(0, 'Test Queen');
  t.d.pass(0);
  t.cast(1, 'Test Gale');
  expect([t.sc.find('Test Queen').zone, t.life(1)]).toEqual(['graveyard', life]);
});
