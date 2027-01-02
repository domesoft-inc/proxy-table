// Findings of old scripted games (issue 182), each played again with the words that went wrong then.
import { describe, expect, it } from 'vitest';
import { describe as say } from './log.js';
import { aimAt, countNamed, playedWhole, playTable, readCard, written, type Chooser } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const lib = () => Array.from({ length: 5 }, () => basic('Forest'));
const deny = readCard('Test Deny', 'Instant', '{U}', 'Counter target spell.');
const yesNo = (yes: boolean): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);

describe('a spell that can\'t be countered under a condition (CR 101.2, 113.6)', () => {
  it.each([
    "This spell can't be countered if you control a Bear.\nYou gain 3 life.",
    "This spell can't be countered as long as you control a Bear.\nYou gain 3 life.",
    "If you control a Bear, this spell can't be countered.\nYou gain 3 life.",
    "You gain 3 life. If you control a Bear, this spell can't be countered.",
    "You gain 3 life. This spell can't be countered if you control a Bear.",
  ])('%s', (text) => {
    const song = readCard('Test Song', 'Sorcery', '{G}', text);
    for (const [bears, life] of [[true, 23], [false, 20]] as const) {
      const t = playedWhole({ hands: [[song], [deny]], battlefield: [bears ? [creature('Test Cub', '{1}', 2, 2, { subtypes: ['Bear'] })] : [], []], libraries: [lib(), lib()], life: [20, 20] });
      t.put(0, 'Test Song');
      t.d.pass(0);
      t.put(1, 'Test Deny', aimAt(['Test Song']));
      t.settle();
      expect(t.life(0)).toBe(life);
    }
  });

  it('without a condition, after what it does; and nothing more than that rule is split off', () => {
    const song = readCard('Test Song', 'Sorcery', '{G}', "You gain 3 life. This spell can't be countered.");
    expect(song.extra.map((a) => a.kind)).toStrictEqual(['spell', 'static']);
    expect(written('Test Song', 'Sorcery', '{G}', "You gain 3 life. If you do, this spell can't be countered.").extra.at(-1)?.conf).not.toBe('understood');
    expect(written('Test Cub', 'Creature — Bear', '{G}', "When Test Cub enters, you gain 3 life. This spell can't be countered.", { pt: '2/2' }).extra).toHaveLength(1);
  });
});

describe('a card file with line breaks in the middle of a sentence', () => {
  it.each([
    ['Whenever a creature you control\ndies, you gain 1 life.'],
    ['Whenever a creature you control dies, you gain\n1 life.'],
    ['Whenever a creature you control dies, create a 1/1 white\nSoldier creature token. You gain 1 life.'],
    ['Whenever a creature you control dies, you gain 1 life and\nTest Shrine deals 1 damage to each opponent.'],
  ])('%j', (text) => {
    const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
    const t = playedWhole({ hands: [[kill], []], battlefield: [[readCard('Test Shrine', 'Artifact', '{2}', text), creature('Test Ox', '{1}', 2, 2)], []], libraries: [lib(), lib()], life: [20, 20] });
    t.cast(0, 'Test Kill', aimAt(['Test Ox']));
    expect(t.life(0)).toBe(21);
    expect([t.life(1), countNamed(t, 'Soldier')]).toStrictEqual([text.includes('damage') ? 19 : 20, text.includes('Soldier') ? 1 : 0]);
  });

  it('a line that only lacks its full stop stays one of its own', () => {
    const read = (text: string): string[] => written('Test Blade', 'Artifact — Equipment', '{1}', text).extra.map((a) => a.kind);
    expect(read('Equipped creature gets +2/+2\nEquip {1}')).toStrictEqual(['static', 'keyword']);
    expect(read('When Test Blade enters, draw a card\nEquip {1}')).toStrictEqual(['triggered', 'keyword']);
  });
});

it('counter target spell, and its controller loses life equal to its mana value (CR 608.2h)', () => {
  const grip = readCard('Test Grip', 'Instant', '{U}', 'Counter target spell. Its controller loses life equal to its mana value.');
  const t = playedWhole({ hands: [[creature('Test Whale', '{3}{G}', 5, 5)], [grip]], libraries: [lib(), lib()], life: [20, 20] });
  t.put(0, 'Test Whale');
  t.d.pass(0);
  t.put(1, 'Test Grip', aimAt(['Test Whale']));
  t.settle();
  expect([t.life(0), t.life(1), t.sc.find('Test Whale').zone]).toStrictEqual([16, 20, 'graveyard']);
});

it('"you may pay {1}. If you do, ..." does the rest for the payment alone (CR 118.12)', () => {
  const clerk = readCard('Test Clerk', 'Creature — Bear', '{G}', 'When Test Clerk enters, you may pay {1}. If you do, draw a card.', '1/1');
  const drawn = (pool: string, choose: Chooser): number => {
    const t = playTable({ hands: [[clerk], []], libraries: [lib(), lib()], pools: [pool, ''] });
    t.cast(0, 'Test Clerk', choose);
    return t.hand(0).length;
  };
  expect([drawn('GC', yesNo(true)), drawn('GC', yesNo(false)), drawn('G', yesNo(true))]).toStrictEqual([1, 0, 0]);
});

it('a land that asks for a color as it enters makes that color at once, with no use of the stack (CR 605.3b, 614.12)', () => {
  const well = readCard('Test Well', 'Land', '', 'As this land enters, choose a color.\n{T}: Add one mana of the chosen color.');
  const t = playedWhole({ hands: [[well], []], libraries: [lib(), lib()], pools: ['', ''] });
  t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Well'), face: 'front' });
  t.settle((p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : undefined));
  const { state } = t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Well'), ability: 1, choice: 0 });
  expect(state.zones.stack).toStrictEqual([]);
  expect(state.players[0]!.pool.map((m) => m.type)).toStrictEqual(['R']);
});

it('"as this enters, choose an opponent. It enters under their control" (CR 614.12)', () => {
  const t = playedWhole({ players: 3, hands: [[readCard('Test Gift', 'Creature — Bear', '{G}', 'As this creature enters, choose an opponent. It enters under their control.', '2/2')], [], []], libraries: [lib(), lib(), lib()] });
  t.cast(0, 'Test Gift', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } as never : undefined));
  expect(t.sc.find('Test Gift').controller).toBe(2);
});

it('an exile whose return the reader does not understand is not carried out alone: the whole ability is by hand', () => {
  const [ability] = written('Test Veil', 'Instant', '{W}', 'Exile target creature. Return it to the battlefield once the moon is full.').extra;
  expect(ability?.conf).toBe('none');
});

describe('what the log says', () => {
  const lines = (t: ReturnType<typeof playTable>, from: number): string[] => t.sc.state.events.filter((e) => e.seq >= from).flatMap((e) => say(t.sc.state, t.sc.lib, e, ['Ann', 'Ben']) ?? []);
  it('a trigger with no target names its source', () => {
    const t = playTable({ hands: [[readCard('Test Imp', 'Creature — Imp', '{G}', 'When Test Imp enters, destroy target artifact.', '1/1')], []], libraries: [lib(), lib()] });
    const from = t.sc.state.eventSeq;
    t.cast(0, 'Test Imp');
    expect(lines(t, from).filter((l) => l.includes('triggers'))).toStrictEqual(['Test Imp triggers: “When Test Imp enters, destroy target artifact.”']);
  });
  it('a delayed return names its source', () => {
    const t = playTable({ hands: [[readCard('Test Blink', 'Instant', '{G}', "Exile target creature you control. Return that card to the battlefield under its owner's control at the beginning of the next end step.")], []], battlefield: [[creature('Test Ox', '{1}', 2, 2)], []], libraries: [lib(), lib()] });
    const from = t.sc.state.eventSeq;
    t.cast(0, 'Test Blink', aimAt(['Test Ox']));
    for (let i = 0; i < 40 && t.sc.find('Test Ox').zone !== 'battlefield'; i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    expect(lines(t, from)).toContain('Test Ox moves from exile to the battlefield (Test Blink).');
    expect(lines(t, from).join(' ')).not.toContain('?');
  });
});
