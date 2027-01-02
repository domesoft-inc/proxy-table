// "Add one mana of any of the exiled card's colors" (CR 105.2, 106.5, 607.2a), and "among legendary creature cards in your graveyard".
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playTable, readCard, say, written } from './testing/play.js';
import { artifact, basic, creature } from './testing/scenario.js';

const TAP = "{T}: Add one mana of any of the exiled card's colors.";
const mox = () => readCard('Test Mox', 'Artifact', '{0}', 'Imprint — When this artifact enters, you may exile a nonartifact, nonland card from your hand.\n' + TAP);
const pool = (t: PlayTable) => (t.sc.state.players[0]?.pool ?? []).map((u) => u.type).join('');
const tap = (t: PlayTable, name: string, choose?: Parameters<PlayTable['settle']>[0]) => { t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability: name === 'Test Haven' ? 0 : 1, choice: null }); t.settle(choose); return pool(t); };

describe('the exiled card\'s colors', () => {
  const table = (...hand: ReturnType<typeof creature>[]) => playTable({ pools: ['', ''], hands: [[mox(), ...hand], []] });
  it('of a card of one color, and only a nonartifact, nonland card may be exiled', () => {
    const t = table(creature('Red Elk', '{R}', 1, 1), artifact('Test Urn', '{1}'), basic('Forest', 'Wood'));
    t.cast(0, 'Test Mox', both(say(true), pick('Red Elk')));
    expect(t.sc.find('Red Elk').zone).toBe('exile');
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' && p.body.from.length > 1 ? [p.body.from.length] : []))).toStrictEqual([]);
    expect(tap(t, 'Test Mox')).toBe('R');
  });
  it('one of two colors, and it pays for a spell', () => {
    const t = table(creature('Two Elk', '{R}{G}', 1, 1), creature('Green Elk', '{G}', 1, 1));
    t.cast(0, 'Test Mox', both(say(true), pick('Two Elk')));
    t.cast(0, 'Green Elk');
    expect(t.sc.find('Green Elk').zone).toBe('battlefield');
  });
  it('none when nothing was exiled', () => {
    const t = table(creature('Red Elk', '{R}', 1, 1));
    t.cast(0, 'Test Mox', say(false));
    expect(t.sc.find('Red Elk').zone).toBe('hand');
    expect(tap(t, 'Test Mox')).toBe('');
  });
  it('of several exiled from graveyards', () => {
    const t = playTable({ pools: ['', ''], hands: [[readCard('Test Pit', 'Artifact', '{0}', "When ~ enters, exile up to three target cards from graveyards.\n{T}: Add one mana of any of the exiled cards' colors.")], []], graveyards: [[creature('Dead Elk', '{W}', 1, 1)], [creature('Far Dead', '{B}', 1, 1), creature('Left Dead', '{U}', 1, 1)]] });
    t.cast(0, 'Test Pit', aimAt(['Dead Elk', 'Far Dead']));
    const act = (choice: number | null) => ({ t: 'manaAbility' as const, obj: t.sc.id('Test Pit'), ability: 1, choice });
    expect([t.d.refuse(0, act(null)), t.d.refuse(0, act(2))].every((why) => why.length > 0)).toBe(true);
    t.d.act(0, act(1));
    expect(pool(t)).toBe('B');
  });
  it('is by hand where nothing exiles, or where the source is gone by then', () => {
    expect(written('Test Mox', 'Artifact', '{0}', TAP).extra[0]?.conf).toBe('none');
    const gone = written('Test Mox', 'Artifact', '{0}', "When ~ enters, exile target creature.\n{T}, Sacrifice ~: Add one mana of any of the exiled card's colors.").extra;
    expect(gone.map((a) => a.conf)).toStrictEqual(['understood', 'none']);
  });
});

it('any color among legendary creature cards in your graveyard', () => {
  const haven = readCard('Test Haven', 'Land', '', '{T}: Add one mana of any color among legendary creature cards in your graveyard.');
  const king = (name: string, cost: string) => written(name, 'Legendary Creature — Orc', cost, '', { pt: '1/1' });
  const t = playTable({ pools: ['', ''], battlefield: [[haven, king('Live King', '{U}')], []], graveyards: [[king('Dead King', '{B}'), creature('Dead Elk', '{G}', 1, 1)], [king('Far King', '{W}')]] });
  expect(tap(t, 'Test Haven')).toBe('B');
});
