// Face-down permanents as cards speak of them, turning them over, and looking at them (CR 708), from card text to the table.
import { describe, expect, it } from 'vitest';
import { aimOf } from './bot/words.js';
import { explainAbility } from './text/explain.js';
import { countNamed, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { Seat } from './state.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 9 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const shade = readCard('Test Shade', 'Creature — Spirit', '{4}{U}', 'Morph {U}\nWhen this creature is turned face up, draw a card.', '4/4');
const turnDown = readCard('Test Veil', 'Instant', '{0}', 'Turn target creature face down.');
const turnUp = readCard('Test Unveil', 'Instant', '{0}', 'Turn target face-down creature face up.');
const down = (t: PlayTable, ...names: string[]): void => { for (const n of names) t.sc.find(n).status.faceDown = true; };
const seen = (t: PlayTable, seat: Seat, name: string) => { const o = viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((x) => x.id === t.sc.id(name)); return [o?.def?.name ?? null, ...(o?.rules?.pt ?? [])]; };
const aim = (t: PlayTable, name: string) => (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id(name) }]] } : undefined);

describe('reading of face-down permanents', () => {
  it.each([
    'Face-down creatures you control have menace.',
    'Whenever a face-down creature you control dies, draw a card.',
    'Face-down creature spells you cast cost {1} less to cast.',
    'The first face-down creature spell you cast each turn costs {3} less to cast.',
    "You may look at face-down creatures you don't control any time.",
    'This creature gets +2/+2 for each face-down creature on the battlefield.',
  ])('reads %s', (text) => {
    const [a] = readCard('Test Warden', 'Creature — Ox', '{2}', text, '1/1').extra;
    expect(explainAbility(a!)).toContain('ace-down creature');
  });
  it.each(['When this creature dies, turn the exiled card face up.', 'Turn a card in your graveyard face down.', 'Look at target creature.'])('leaves %s to the players', (text) => {
    expect(readings(written('Test Warden', 'Creature — Ox', '{2}', text, { pt: '1/1' })).every((c) => c === 'understood')).toBe(false);
  });
});

describe('the computer player', () => {
  it('turns what others have face down, and its own face up', () => {
    expect([aimOf('Turn target creature face down.', 'target creature'), aimOf('Turn target face-down creature face up.', 'target face-down creature')]).toStrictEqual(['harm', 'help']);
  });
});

describe('turning permanents over (CR 708.2a, 708.8)', () => {
  it('face down it is a 2/2 that only its controller may look at, and its own abilities are gone', () => {
    const t = playTable({ hands: [[turnDown]], battlefield: [[], [creature('Test Whale', '{5}', 6, 6)]], libraries: [woods, woods] });
    t.cast(0, 'Test Veil', aim(t, 'Test Whale'));
    expect(seen(t, 1, 'Test Whale')).toStrictEqual(['Test Whale', 2, 2]);
    expect(seen(t, 0, 'Test Whale')).toStrictEqual([null]);
  });
  it('face up it is itself again and what waits for that triggers', () => {
    const t = playTable({ hands: [[turnUp]], battlefield: [[shade]], libraries: [woods, woods] });
    down(t, 'Test Shade');
    t.cast(0, 'Test Unveil');
    expect([seen(t, 1, 'Test Shade'), t.hand(0).length]).toStrictEqual([['Test Shade', 4, 4], 1]);
  });
  it('a double-faced permanent stays as it is (CR 712.13), and an instant card is shown and stays face down (CR 701.40g)', () => {
    const two = written('Test Page', 'Creature — Elf', '{1}', '', { pt: '3/3', back: written('Test Page Turned', 'Creature — Elf', '', '', { pt: '5/5' }) });
    const t = playTable({ hands: [[turnDown]], battlefield: [[two]], libraries: [woods, woods] });
    t.cast(0, 'Test Veil');
    expect(t.sc.find('Test Page').status.faceDown).toBe(false);
    const hoax = readCard('Test Hoax', 'Sorcery', '{0}', 'Manifest the top card of your library.');
    const u = playTable({ hands: [[hoax, turnUp]], libraries: [[readCard('Test Song', 'Instant', '{0}', 'You gain 1 life.'), ...woods], woods] });
    u.cast(0, 'Test Hoax');
    const events = u.cast(0, 'Test Unveil');
    expect([u.sc.find('Test Song').status.faceDown, events.some(({ e }) => e.k === 'note' && e.text.includes('Test Song'))]).toStrictEqual([true, true]);
  });
});

describe('what cards say of face-down creatures', () => {
  it('counts them, strengthens them and sees one die', () => {
    const chief = readCard('Test Chief', 'Creature — Ox', '{2}', 'This creature gets +2/+2 for each face-down creature on the battlefield.\nWhenever a face-down creature you control dies, create a 1/1 white Soldier creature token.', '1/1');
    const zap = readCard('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap]], battlefield: [[chief, shade, creature('Test Elf', '{G}', 1, 1)]], libraries: [woods, woods] });
    expect(seen(t, 0, 'Test Chief')).toStrictEqual(['Test Chief', 1, 1]);
    down(t, 'Test Shade');
    expect(seen(t, 0, 'Test Chief')).toStrictEqual(['Test Chief', 3, 3]);
    t.cast(0, 'Test Zap', aim(t, 'Test Shade'));
    expect([countNamed(t, 'Soldier'), t.sc.find('Test Shade').zone]).toStrictEqual([1, 'graveyard']);
  });
  it('makes casting them cost less, and only them', () => {
    const guide = readCard('Test Guide', 'Creature — Ox', '{2}', 'Face-down creature spells you cast cost {1} less to cast.', '1/1');
    const ways = (pool: string) => { const t = playTable({ pools: [pool, ''], hands: [[shade]], battlefield: [[guide]], libraries: [woods, woods] }); return viewFor(t.sc.state, t.sc.lib, 0).myActions.some((a) => a.action.t === 'cast'); };
    expect([ways('C'), ways('CC')]).toStrictEqual([false, true]);
  });
  it('lets their player look at them any time, and nobody else', () => {
    const owl = readCard('Test Owl', 'Creature — Bird', '{2}', "You may look at face-down creatures you don't control any time.", '1/1');
    const t = playTable({ players: 3, battlefield: [[owl], [shade], []], libraries: [woods, woods, woods] });
    down(t, 'Test Shade');
    expect([0, 1, 2].map((s) => seen(t, s as Seat, 'Test Shade')[0])).toStrictEqual(['Test Shade', 'Test Shade', null]);
    down(t, 'Test Owl');
    expect(seen(t, 0, 'Test Shade')[0]).toBe(null);
  });
  it('a look at one is for its player alone, and lasts as that player knows it', () => {
    const peek = readCard('Test Peek', 'Instant', '{0}', 'Look at target face-down creature.');
    const t = playTable({ players: 3, hands: [[peek], [], []], battlefield: [[], [shade], []], libraries: [woods, woods, woods] });
    down(t, 'Test Shade');
    t.cast(0, 'Test Peek');
    expect([0, 2].map((s) => seen(t, s as Seat, 'Test Shade')[0])).toStrictEqual(['Test Shade', null]);
    expect(t.asked.at(-1)?.private).toBe(true);
  });
  it('another player manifests dread: that player looks and chooses', () => {
    const bane = readCard('Test Bane', 'Sorcery', '{0}', 'Destroy target creature. Its controller manifests dread.');
    const t = playTable({ hands: [[bane]], battlefield: [[], [creature('Test Elf', '{G}', 1, 1)]], libraries: [woods, [creature('Test A', '{G}', 1, 1), creature('Test B', '{G}', 1, 1), ...woods]] });
    t.cast(0, 'Test Bane', (p) => (p.title === 'manifesting dread' ? { k: 'chooseObjects', objs: [t.sc.id('Test B')] } : undefined));
    expect(t.asked.filter((p) => p.title === 'manifesting dread').map((p) => p.seat)).toStrictEqual([1]);
    expect([t.sc.find('Test B').zone, t.sc.find('Test B').controller, t.sc.find('Test A').zone]).toStrictEqual(['battlefield', 1, 'graveyard']);
    fight(t, []);
  });
});
