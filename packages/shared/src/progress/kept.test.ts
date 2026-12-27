import { describe, expect, it } from 'vitest';
import { ITEM_ENTRIES } from './catalog.js';
import { BOARD_SIZE, deal, type Challenge } from './challenges.js';
import { PROFILE_VERSION, freshProfile, normalizeProfile, setSlot, toggleItem, wear, type Profile } from './profile.js';

const of = (category: string): string[] => ITEM_ENTRIES.filter((i) => i.category === category).map((i) => i.id);
const [emoteA, emoteB, emoteC] = of('emote') as [string, string, string];
const [border] = of('border') as [string];
const [theme] = of('theme') as [string];
const reload = (p: Profile): Profile => normalizeProfile(JSON.parse(JSON.stringify(p)));

/** As the app saved it before there was a version, with things of a catalogue this one does not know. */
const saved = () => ({
  level: 3, xp: 5, rolls: 70,
  owned: [border, emoteA, emoteB, emoteC, 'emote-later', 'border-later', 'theme-later', 'pet-later'],
  copies: { 'border-later': 2 },
  worn: { Ann: { border: 'border-later' }, Bo: { border, pet: 'pet-later' } },
  equipped: { emote: [emoteA, 'emote-later', emoteB], theme: ['theme-later'], pet: ['pet-later'] },
  chests: ['chest-magic', 'chest-later'],
  drafts: [['chest-magic', 'chest-usa'], ['chest-later', 'chest-later-2']],
  board: [{ key: 'k', template: 'later', progress: 4 }],
  pets: { fed: true },
});

describe('a saved profile with things this version does not know', () => {
  it('loads an old file with no version whole, and gives it one', () => {
    const p = normalizeProfile({ level: 3, rolls: 70, owned: [border] });
    expect(p).toMatchObject({ version: PROFILE_VERSION, level: 3, rolls: 70, owned: [border] });
    expect(p.kept).toBeUndefined();
    expect(freshProfile().version).toBe(PROFILE_VERSION);
    expect(normalizeProfile({ version: PROFILE_VERSION + 1 }).version).toBe(PROFILE_VERSION + 1);
  });

  it('does not show them, and holds on to every one through any number of saves', () => {
    const p = reload(reload(normalizeProfile(saved())));
    expect(p).toMatchObject({ chests: ['chest-magic'], drafts: [['chest-magic', 'chest-usa']], board: [], copies: {}, worn: { Bo: { border } } });
    // The positions on a wheel do not move up into the gap.
    expect(p.equipped).toEqual({ emote: [emoteA, '', emoteB], theme: [] });
    expect(p.kept).toEqual({
      chests: ['chest-later'],
      drafts: [['chest-later', 'chest-later-2']],
      board: [{ key: 'k', template: 'later', progress: 4 }],
      copies: { 'border-later': 2 },
      worn: { Ann: { border: 'border-later' }, Bo: { pet: 'pet-later' } },
      equipped: { emote: ['', 'emote-later', ''], theme: ['theme-later'], pet: ['pet-later'] },
      fields: { pets: { fed: true } },
    });
    expect(p.owned).toEqual(saved().owned);
  });

  it('puts them back where they were once they are known', () => {
    const { kept: _none, ...known } = normalizeProfile({
      owned: [border, emoteA, emoteB, theme], copies: { [border]: 1 }, worn: { Ann: { border } }, chests: ['chest-usa'], equipped: { emote: [emoteA, emoteB], theme: [theme] },
    });
    const p = normalizeProfile({
      owned: [border, emoteA, emoteB, theme],
      equipped: { emote: [emoteA, ''], theme: [] },
      kept: { chests: ['chest-usa'], copies: { [border]: 1 }, worn: { Ann: { border } }, equipped: { emote: ['', emoteB], theme: [theme] } },
    });
    expect(p).toEqual(known);
  });

  it('holds on to a challenge that has become known while the board is full, until there is room for it', () => {
    let n = 0;
    const random = () => ((n += 0.37) % 1);
    const dealt: Challenge[] = [];
    for (let slot = 0; slot <= BOARD_SIZE; slot++) dealt.push(deal(slot, dealt, null, random, 3));
    const board = dealt.slice(0, BOARD_SIZE);
    // Set aside by a version that did not know it, with progress made; the board was filled meanwhile.
    const waiting = { ...dealt[BOARD_SIZE]!, progress: 2 };
    const full = reload(reload(normalizeProfile({ level: 3, board, kept: { board: [waiting, { key: 'k', template: 'later', progress: 4 }] } })));
    expect(full.board).toEqual(board);
    expect(full.kept).toEqual({ board: [{ key: 'k', template: 'later', progress: 4 }, waiting] });
    // A place has come free.
    const roomy = reload(normalizeProfile({ ...JSON.parse(JSON.stringify(full)), board: board.slice(1) }));
    expect(roomy.board).toEqual([...board.slice(1), waiting]);
    expect(roomy.kept).toEqual({ board: [{ key: 'k', template: 'later', progress: 4 }] });
  });

  it('gives way to what the player has put there since', () => {
    const p = normalizeProfile(saved());
    p.owned.push(theme);
    toggleItem(p, theme);
    setSlot(p, 'emote', 1, emoteC);
    wear(p, 'Bo', 'border', null);
    wear(p, 'Ann', 'border', border);
    const next = reload(p);
    expect(next.equipped).toEqual({ emote: [emoteA, emoteC, emoteB, '', '', ''], theme: [theme] });
    expect(next.worn).toEqual({ Ann: { border } });
    expect(next.kept!.equipped).toEqual({ pet: ['pet-later'] });
    expect(next.kept!.worn).toEqual({ Bo: { pet: 'pet-later' } });
    expect(next.owned).toEqual(expect.arrayContaining(['emote-later', 'border-later', 'theme-later']));
  });
});
