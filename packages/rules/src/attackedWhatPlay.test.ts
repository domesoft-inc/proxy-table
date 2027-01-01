// What is being attacked (a battle, whoever has the initiative), two coins at once, who voted as you did, lands of a new type (CR 310.5, 508.1b, 701.38, 705.2, 727.1).
import { expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, countNamed, fight, pick, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { beast, charm, gained, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';

const at = (name: string, target: (t: PlayTable) => { player: 0 | 1 } | { obj: string }): Chooser => (p, t) =>
  (p.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: t.sc.id(name), target: target(t) }] } : undefined);
const fought = (s: { turn: { step: string } }): boolean => s.turn.step === 'main2';

it('a creature attacking a battle gets the counter instead, one attacking a player does not', () => {
  const storm = beast('Test Storm', 'Whenever you attack, target attacking creature gets +1/+1 until end of turn. If it\'s attacking a battle, put a +1/+1 counter on it instead.');
  const siege = written('Test Siege', 'Battle — Siege', '{2}{R}', '', { loyalty: '9' });
  for (const battle of [true, false]) {
    const t = tableOf([[storm, charm('Test Echoes', 'Whenever you gain life, Test Echoes deals 1 damage to each opponent and each battle they protect.')], []], { hands: [[siege, written('Test Draught', 'Sorcery', '{0}', 'You gain 1 life.')], []] });
    t.cast(0, 'Test Siege');
    expect(gained(t, 1, () => t.cast(0, 'Test Draught'))).toBe(-1);
    expect(countersOf(t, 'Test Siege', 'defense')).toBe(8);
    advance(t, fought, both(at('Test Storm', (x) => (battle ? { obj: x.sc.id('Test Siege') } : { player: 1 })), aimAt(['Test Storm'])));
    expect([countersOf(t, 'Test Storm'), now(t, 'Test Storm').power]).toEqual([battle ? 1 : 0, 3]);
  }
});

it('the initiative: yours, or that of a player you attack, and of nobody else', () => {
  const sweep = charm('Test Sweep', "Whenever you attack, if you or a player you're attacking has the initiative, you gain 5 life.");
  const made = (holder: 0 | 1 | undefined, seats = 2) => {
    const t = tableOf([[sweep, ox('Test Ox')], ...Array.from({ length: seats - 1 }, () => [])], { players: seats });
    if (holder !== undefined) t.sc.state.initiative = holder;
    return gained(t, 0, () => fight(t, [['Test Ox', seats === 2 ? 1 : 2]]));
  };
  expect([made(undefined), made(0), made(1), made(1, 3)]).toEqual([0, 5, 5, 0]);
});

it('two coins: both heads, both tails, or one of each', () => {
  const giant = beast('Test Twins', 'Whenever Test Twins attacks, flip two coins. If both coins come up heads, Test Twins gains double strike until end of turn. If both coins come up tails, Test Twins gains menace until end of turn.');
  const seen = new Set<string>();
  for (let seed = 1; seed <= 24 && seen.size < 3; seed++) {
    const t = tableOf([[giant], []], { seed });
    const events = advance(t, (s) => s.turn.step === 'declareBlockers' || s.turn.step === 'main2', at('Test Twins', () => ({ player: 1 })));
    const won = events.flatMap(({ e }) => (e.k === 'coin' ? [e] : [])).map((e) => JSON.stringify(e).includes('"won":true'));
    expect(won).toHaveLength(2);
    const has = now(t, 'Test Twins').keywords.map((k) => JSON.stringify(k)).join();
    expect([has.includes('doubleStrike'), has.includes('menace')]).toEqual([won.every(Boolean), !won.some(Boolean)]);
    seen.add(won.slice().sort().join());
  }
  expect(seen.size).toBe(3);
});

it('who voted as you did scries or not as they like; the others are counted', () => {
  const unity = charm('Test Unity', 'Whenever players finish voting, you and each opponent who voted for a choice you voted for may scry 2.');
  const tally = charm('Test Tally', "Whenever players finish voting, each opponent who voted for a choice you voted for creates a Treasure token. You scry X, where X is the number of opponents who voted for a choice you didn't vote for.");
  const t = tableOf([[unity, tally], [], []], { players: 3, hands: [[sorcery('Test Council', 'Starting with you, each player votes for tide or ember. Draw a card for each tide vote. You gain 1 life for each ember vote.')], [], []], libraries: [wood('A'), wood('B'), wood('C')] });
  const votes = ['tide', 'ember', 'tide'];
  const events = t.cast(0, 'Test Council', both((p) => (p.title === 'voting' ? { k: 'chooseType', type: votes.shift()! } : undefined), say(true)));
  const scried = events.flatMap(({ e }) => (e.k === 'scried' ? [JSON.stringify(e)] : []));
  expect(scried).toHaveLength(3);
  expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Treasure').map((id) => t.sc.state.objects[id]?.controller)).toEqual([2]);
});

it('a basic land of a type none of your lands has', () => {
  const shaman = beast('Test Hive', "Whenever Test Hive attacks, you may search your library for a basic land card that doesn't share a land type with a land you control, put that card onto the battlefield, then shuffle.");
  const t = tableOf([[shaman, basic('Forest', 'Grove')], [basic('Island', 'Far Isle')]], { libraries: [[basic('Forest', 'Wood'), basic('Island', 'Lake'), ...wood('D')], wood('E')] });
  let found: string[] = [];
  fight(t, [['Test Hive', 1]], [], both(say(true), (p, x) => { if (p.body.k === 'chooseObjects' || p.body.k === 'search') found = x.names((p.body as { from: string[] }).from); return pick('Lake')(p, x); }));
  expect(found).toEqual(['Lake']);
  expect(countNamed(t, 'Lake')).toBe(1);
});

it('the color chosen after it is paid for, and as many players as are attacked', () => {
  const drake = beast('Test Drake', 'Whenever Test Drake deals combat damage to a player, you may pay {0}. If you do, choose a color, then that player reveals their hand and Test Drake deals damage to the player equal to the number of cards of that color revealed this way.');
  const t = tableOf([[drake], []], { hands: [[], [written('Test Ember', 'Instant', '{R}', ''), written('Test Flame', 'Instant', '{R}', ''), written('Test Leaf', 'Instant', '{G}', '')]] });
  expect(gained(t, 1, () => fight(t, [['Test Drake', 1]], [], both(say(true), (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined))))).toBe(-4);
  const soul = beast('Test Soul', 'Whenever Test Soul attacks, return target creature card with mana value X or less from your graveyard to the battlefield, where X is the number of players you attacked this combat.');
  const u = tableOf([[soul], []], { graveyards: [[ox('Old Ox'), written('Big Ox', 'Creature — Ox', '{2}', '', { pt: '2/2' })], []] });
  fight(u, [['Test Soul', 1]]);
  expect(u.sc.find('Big Ox').zone).toBe('graveyard');
  expect(countNamed(u, 'Old Ox')).toBe(1);
});

it('so many cards off the top: one artifact card kept, the rest buried', () => {
  const raker = beast('Test Raker', 'Whenever Test Raker deals combat damage to a player, you may reveal that many cards from the top of your library. Put an artifact card revealed this way into your hand and the rest into your graveyard.');
  const t = tableOf([[raker], []], { libraries: [[written('Test Cog', 'Artifact', '{1}', ''), basic('Forest', 'Wood'), basic('Forest', 'Glen'), ...wood('F')], wood('G')] });
  fight(t, [['Test Raker', 1]], [], both(say(true), pick('Test Cog')));
  expect([t.sc.find('Test Cog').zone, t.sc.find('Wood').zone, t.sc.find('Glen').zone]).toEqual(['hand', 'graveyard', 'library']);
  advance(t, mainOf(1, t.sc.state.turn.number));
});
