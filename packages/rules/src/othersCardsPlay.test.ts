import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { defaultAnswer, waitingOn } from './index.js';
import { basic, creature } from './testing/scenario.js';
import { playTable, written, type PlayTable } from './testing/play.js';

// "Until end of turn, you may play cards exiled this way that other players own" (CR 400.3, 601.2a, 611.2):
// another player's card is cast by you, is yours on the battlefield, and goes to its owner's graveyard.

const RAID = 'Each player exiles the top two cards of their library. Until end of turn, you may play cards exiled this way that other players own.';
const reads = (text: string): boolean => written('Test Words', 'Sorcery', '{1}', text).extra.map(isAutomatic).join() === 'true';

describe('reading them', () => {
  it.each([
    RAID,
    'Exile all graveyards. You may cast spells from among cards exiled this way this turn.',
    "Exile all nonland permanents. Until end of turn, you may cast cards exiled this way that you don't own, and mana of any type can be spent to cast them.",
  ])('%s', (text) => { expect(reads(text)).toBe(true); });
  it.each([
    'Destroy all creatures. Until end of turn, you may cast cards exiled this way that other players own.',
    'Each player exiles the top card of their library. Until end of turn, you may play cards exiled this way that a Goblin owns.',
    'Each player exiles the top card of their library. Until end of turn, you may play cards exiled this way that other players own, and you may spend mana as though it were mana of any color to cast those spells.',
  ])('leaves by hand: %s', (text) => { expect(reads(text)).toBe(false); });
});

describe('playing them', () => {
  const Raid = written('Test Raid', 'Sorcery', '{1}', RAID);
  const Bolt = written('Test Bolt', 'Sorcery', '{1}', 'You gain 3 life.');
  const forests = Array.from({ length: 5 }, () => basic('Forest'));
  const table = (theirs = [creature('Test Ox', '{1}', 2, 2), Bolt]) => {
    const t = playTable({ hands: [[Raid]], libraries: [[creature('Test Own', '{1}', 1, 1), basic('Island'), ...forests], [...theirs, ...forests]] });
    t.cast(0, 'Test Raid');
    return t;
  };
  const zone = (t: PlayTable, z: 'graveyard' | 'library', seat: number) => t.names(t.sc.state.zones[z][seat] ?? []);

  it('their creature is under your control and goes to its owner when it dies; their sorcery goes to their graveyard', () => {
    const t = table();
    expect(t.names(t.sc.state.zones.exile).sort()).toStrictEqual(['Island', 'Test Bolt', 'Test Own', 'Test Ox']);
    t.cast(0, 'Test Ox');
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Ox').controller, t.sc.find('Test Ox').owner]).toStrictEqual(['battlefield', 0, 1]);
    t.cast(0, 'Test Bolt');
    expect(t.life(0)).toBe(43);
    expect([zone(t, 'graveyard', 0), zone(t, 'graveyard', 1)]).toStrictEqual([['Test Raid'], ['Test Bolt']]);
  });

  it('your own cards stay exiled, and nobody else may play theirs', () => {
    const t = table();
    expect(() => t.cast(0, 'Test Own')).toThrow();
    // With an instant, so that only the leave is missing once its owner has priority.
    const snap = written('Test Snap', 'Instant', '{1}', 'You gain 3 life.');
    const u = table([snap, Bolt]);
    u.d.pass(0);
    expect(u.d.refuse(1, { t: 'cast', obj: u.sc.id('Test Snap'), face: 'front' })).toBe('You can cast a card only from your hand, or your commander from the command zone.');
    // The one with the leave may cast that same card.
    const w = table([snap, Bolt]);
    w.cast(0, 'Test Snap');
    expect(w.life(0)).toBe(43);
  });

  it('their land is played as yours, as your land for the turn', () => {
    const t = table([basic('Swamp'), basic('Mountain')]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Swamp'), face: 'front' });
    expect([t.sc.find('Swamp').zone, t.sc.find('Swamp').controller]).toStrictEqual(['battlefield', 0]);
    expect(() => t.d.act(0, { t: 'playLand', obj: t.sc.id('Mountain'), face: 'front' })).toThrow();
  });

  it('the leave ends with the turn', () => {
    const t = table();
    const leaves = (u: PlayTable) => u.sc.state.ruleEffects.filter((e) => e.rule === 'mayPlay').length;
    expect(leaves(t)).toBe(1);
    for (let i = 0; i < 300 && t.sc.state.turn.active === 0; i++) {
      const who = waitingOn(t.sc.state)[0]?.seat ?? 0;
      t.d.act(who, defaultAnswer(t.sc.state, t.sc.lib, who)!);
    }
    expect(leaves(t)).toBe(0);
  });
});
