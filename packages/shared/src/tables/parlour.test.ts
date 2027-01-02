import { describe, expect, it } from 'vitest';
import { ENGINE, GOALS, LIVES, PARTIES, RAIL_MAPS, STONES, SUBJECTS, TABLE_GAMES, cannotLay, cleanOptions, bestWalk, cornerScore, isWord, layings, questionsOf, runesOf, sow, ticketsDone, understand, weigh, type CornersState, type GizmoState, type GuestsState, type Options, type LifeState, type RailsState, type TableGame, type WordsState } from './index.js';

const seeded = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
function out(game: TableGame, players: number, options: Options, seed: number): any {
  const random = seeded(seed);
  const s = game.deal(players, cleanOptions(game, options)!, random);
  game.bots?.(s, Array.from({ length: players }, (_, i) => i));
  for (let n = 0; n < 6000 && !game.over(s); n++) {
    if ((game.auto?.(s) ?? null) !== null) game.step!(s, random);
    else expect(game.play(s, game.turn(s)[0]!, game.bot(s, game.turn(s)[0]!, random), random)).toBeUndefined();
  }
  expect(game.over(s), `${game.kind} ${JSON.stringify(options)}`).not.toBeNull();
  return s;
}

describe('Mancala', () => {
  const start = [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0];
  it('sows past the other store, goes again from its own, and takes what is opposite', () => {
    expect(sow(start, 2, 'kalah')).toMatchObject({ again: true, path: [3, 4, 5, 6] });
    expect(sow([0, 0, 0, 0, 0, 8, 0, 1, 1, 1, 1, 1, 1, 0], 5, 'kalah')).toMatchObject({ pits: [0, 0, 0, 0, 0, 0, 4, 2, 2, 2, 2, 2, 0, 0], took: 3 });
  });
  it('reaps twos and threes in Oware, but never all there is', () => {
    expect(sow([0, 0, 0, 0, 0, 2, 0, 1, 2, 4, 0, 0, 0, 0], 5, 'oware')).toMatchObject({ took: 5 });
    expect(sow([0, 0, 0, 0, 0, 2, 0, 1, 2, 0, 0, 0, 0, 0], 5, 'oware')).toMatchObject({ took: 0 });
  });
  for (const rule of ['kalah', 'oware', 'avalanche']) it(`loses no seed: ${rule}`, () => {
    for (const seeds of [3, 4, 5, 6]) expect(out(TABLE_GAMES.mancala, 2, { rule, seeds }, 7 + seeds).pits.reduce((a: number, b: number) => a + b)).toBe(seeds * 12);
  }, 60_000);
});

describe('Cornerstones', () => {
  it('has twenty-one stones of eighty-nine squares', () => {
    expect(STONES).toHaveLength(21);
    expect(STONES.reduce((n, [w]) => n + w!.length, 0)).toBe(89);
  });
  it('wants corners to touch and sides not to', () => {
    const s = TABLE_GAMES.corners.deal(4, { extra: 'none', level: 2 }, seeded(4)) as CornersState;
    s.turn = 3;
    expect(cannotLay(s, 3, { stone: 0, way: 0, x: 5, y: 5 })).toMatch(/starting/);
    expect(TABLE_GAMES.corners.play(s, 3, { stone: 0, way: 0, x: 0, y: 0 }, seeded(1))).toBeUndefined();
    expect(cannotLay(s, 3, { stone: 1, way: 0, x: 1, y: 0 })).toMatch(/side/);
    expect(cannotLay(s, 3, { stone: 1, way: 0, x: 1, y: 1 })).toBeNull();
    expect(cannotLay(s, 3, { stone: 1, way: 0, x: 4, y: 4 })).toMatch(/corner/);
  });
  it('is played out with every add-on', () => {
    for (const extra of ['none', 'gems', 'ruins', 'leaps', 'all']) for (const players of [2, 3, 4]) {
      const s = out(TABLE_GAMES.corners, players, { extra }, 31) as CornersState;
      for (let i = 0; i < players; i++) expect(cornerScore(s, i)).toBeGreaterThan(30);
    }
  }, 60_000);
});

describe('Mystery Guest', () => {
  it('has guests no two alike, and keeps the secrets', () => {
    for (const party of Object.keys(PARTIES)) for (let seed = 1; seed < 30; seed++) {
      const s = TABLE_GAMES.guests.deal(2, cleanOptions(TABLE_GAMES.guests, { party })!, seeded(seed)) as GuestsState;
      expect(new Set(s.guests.map((g) => g.looks.join())).size).toBe(24);
      expect((TABLE_GAMES.guests.see(s, 0) as GuestsState).secret).toEqual([s.secret[0], null]);
      expect((TABLE_GAMES.guests.see(s, null) as GuestsState).secret).toEqual([null, null]);
    }
  });
  it('understands a question in one’s own words', () => {
    const asks = (party: keyof typeof PARTIES, words: string): string | null => {
      const q = understand(party, words);
      return q && PARTIES[party].traits[q.trait]!.values[q.value]!.id;
    };
    expect(asks('ball', 'do they wear glasses')).toBe('glasses');
    expect(asks('ball', 'Does your person have red hair?')).toBe('red');
    expect(asks('lagoon', 'three eyes?')).toBe('three');
    expect(asks('tinker', 'a propeller')).toBe('propeller');
    expect(asks('ball', 'zzz')).toBeNull();
  });
  it('is found out by the computer in a handful of questions', () => {
    for (const party of Object.keys(PARTIES)) for (const help of ['yes', 'no']) for (const level of [1, 2, 3]) expect(out(TABLE_GAMES.guests, 2, { party, help, level }, 77).asked.length).toBeLessThan(40);
  });
});

describe('The Gizmo', () => {
  it('is played out in every way', () => {
    for (const mode of ['pass', 'all', 'tune']) for (const parts of [4, 6, 8]) for (const players of [1, 2, 6]) for (const level of [1, 3]) out(TABLE_GAMES.gizmo, players, { mode, parts, level }, 13);
  }, 60_000);
  it('starts its clock anew with each call, and not when another has answered', () => {
    const game = TABLE_GAMES.gizmo;
    const s = game.deal(3, cleanOptions(game, { mode: 'all' })!, seeded(2)) as GizmoState;
    game.step!(s, seeded(3));
    const ms = game.auto!(s);
    expect(game.play(s, 0, { part: s.want[0] }, seeded(3))).toBeUndefined();
    expect(game.auto!(s)).toBe(ms);
    expect(game.turn(s)).toEqual([1, 2]);
    game.step!(s, seeded(3));
    expect(game.over(s)).toEqual([0]);
  });
  it('puts out who works the wrong part', () => {
    const game = TABLE_GAMES.gizmo;
    const s = game.deal(2, cleanOptions(game, {})!, seeded(2)) as GizmoState;
    game.step!(s, seeded(3));
    const at = s.turn;
    game.play(s, at, { part: (s.want[0]! + 1) % 4 }, seeded(3));
    expect(game.over(s)).toEqual([1 - at]);
  });
});

describe('Spellwright', () => {
  const board = (rows: Record<number, string>): WordsState => ({ wide: 11, board: 'star', cells: Array.from({ length: 11 }, (_, y) => (rows[y] ?? '').padEnd(11, '.')).join('') }) as WordsState;
  const lay = (at: number, word: string, step = 1): { at: number; letter: string }[] => [...word].map((letter, i) => ({ at: at + i * step, letter }));
  it('knows words from nonsense', () => {
    for (const w of ['za', 'qi', 'wizard', 'abandoning', 'quiz', 'zoo', 'aa', 'cwm', 'ew', 'oxyphenbutazone', 'emoji', 'smartwatches']) expect([w, isWord(w)]).toEqual([w, true]);
    for (const w of ['', 'zzz', 'wizar', 'aaa', 'xqj', 'smartwatchs']) expect([w, isWord(w)]).toEqual([w, false]);
  });
  it('wants the first word over the middle, then words that join', () => {
    const s = board({});
    expect(weigh(s, lay(0, 'cat'))).toMatch(/middle/);
    expect(weigh(s, lay(59, 'xqj'))).toMatch(/word list/);
    expect(weigh(s, lay(59, 'cat'))).toMatchObject({ words: ['cat'] });
    const t = board({ 5: '....cat' });
    expect(weigh(t, lay(0, 'dog'))).toMatch(/join/);
    expect(weigh(t, lay(62, 's'))).toMatchObject({ words: ['cats'] });
    expect(weigh(t, [{ at: 70, letter: 'a' }, { at: 72, letter: 'e' }])).toMatch(/gap/);
  });
  it('counts a rune once, and a blank for nothing', () => {
    const s = board({ 5: '....cat' });
    const runes = runesOf('star', 11);
    expect(weigh(s, [{ at: 62, letter: 's', wild: true }])).toMatchObject({ points: 5 * (runes[62]! > 3 ? runes[62]! - 2 : 1) });
  });
  it('finds only what may be laid, and finds it with blanks too', () => {
    const s = board({ 3: '.......q', 4: '.......u', 5: '....cabin', 6: '.......z' });
    let n = 0;
    layings(s, ['s', 'e', 'r', '?', 't', 'a', 'o'], (tiles) => {
      if (n++ % 37 === 0) expect(typeof weigh(s, tiles), JSON.stringify(tiles)).toBe('object');
    });
    expect(n).toBeGreaterThan(1000);
  });
  it('is played out on every board and hides the racks', () => {
    for (const size of [11, 15, 21]) for (const [board1, spells, players] of [['star', 'yes', 4], ['ring', 'no', 2], ['paths', 'yes', 1]] as const) {
      const s = out(TABLE_GAMES.words, players, { size, board: board1, spells }, 19 + size) as WordsState;
      expect(s.count).toBeGreaterThan(4);
    }
    const s = TABLE_GAMES.words.deal(3, cleanOptions(TABLE_GAMES.words, {})!, seeded(8)) as WordsState;
    const seen = JSON.stringify(TABLE_GAMES.words.see(s, 1));
    expect(seen).toContain(JSON.stringify(s.racks[1]));
    for (const i of [0, 2]) expect(seen).not.toContain(JSON.stringify(s.racks[i]));
  }, 60_000);
});

describe('The Quizzard’s Tower', () => {
  it('has full lists, with four different answers to everything and no question twice', () => {
    const asked: string[] = [];
    for (const id of Object.keys(SUBJECTS)) {
      const levels = questionsOf(id).slice(1);
      expect(levels.map((l) => l.length), id).toEqual([40, 40, 40]);
      for (const q of levels.flat()) {
        expect(new Set([q.right, ...q.wrong]).size, q.ask).toBe(4);
        asked.push(q.ask);
      }
    }
    expect(new Set(asked).size).toBe(asked.length);
  });
  it('is climbed with every pack, and tells no answer before its time', () => {
    for (const pack of ['four', 'magic', 'all']) for (const top of [20, 30, 100]) for (const players of [1, 3, 6]) out(TABLE_GAMES.quiz, players, { pack, top }, 23 + top);
    const game = TABLE_GAMES.quiz;
    const s = game.deal(2, cleanOptions(game, {})!, seeded(4));
    game.play(s, s.turn, { subject: s.offer[0], level: 2 }, seeded(5));
    expect((game.see(s, 0) as any).q.right).toBe(-1);
    game.play(s, s.turn, { answer: s.q.right }, seeded(5));
    expect(s.at[s.turn]).toBe(2);
    expect((game.see(s, 0) as any).q.right).toBe(s.q.right);
  });
  it('asks only of the pack that was picked, and nothing twice before all of it was asked', () => {
    const game = TABLE_GAMES.quiz;
    for (const pack of Object.keys(SUBJECTS)) {
      const own = new Set(questionsOf(pack).flat().map((q) => q.ask));
      expect(own.size).toBe(120);
      const random = seeded(31);
      const s = game.deal(6, cleanOptions(game, { pack, top: 100 })!, random);
      const asked: string[] = [];
      while (!game.over(s)) {
        if (s.q && s.n > asked.length) asked.push(s.q.ask);
        if (game.auto!(s) !== null) game.step!(s, random);
        else expect(game.play(s, game.turn(s)[0]!, game.bot(s, game.turn(s)[0]!, random), random)).toBeUndefined();
      }
      expect(asked.length, pack).toBeGreaterThan(40);
      expect(asked.filter((a) => !own.has(a)), pack).toEqual([]);
      expect(new Set(asked.slice(0, 120)).size, pack).toBe(Math.min(120, asked.length));
    }
  });
  it('is 30 floors unless you pick more, and its doors stop everyone', () => {
    const game = TABLE_GAMES.quiz;
    expect(cleanOptions(game, {})).toMatchObject({ top: 30, pack: 'all' });
    const s = game.deal(1, cleanOptions(game, { top: 100, pack: 'nineties' })!, seeded(4));
    expect(s.doors).toEqual(Array(10).fill('nineties'));
    const answer = (right: boolean, level = 3): void => {
      game.play(s, 0, { subject: s.offer[0], level }, seeded(5));
      game.play(s, 0, { answer: right ? s.q.right : (s.q.right + 1) % 4 }, seeded(5));
      if (s.phase === 'show') game.step!(s, seeded(6));
    };
    answer(true);
    expect(s.at[0]).toBe(9);
    answer(false, 1);
    expect(s.at[0]).toBe(9);
    answer(true, 1);
    expect([s.at[0], s.safe[0]]).toEqual([12, 10]);
    answer(false);
    expect(s.at[0]).toBe(10);
    for (let i = 0; i < 40 && s.won === null; i++) answer(true);
    expect([s.at[0], s.won]).toEqual([100, 0]);
  });
});

describe('Steamways', () => {
  const game = TABLE_GAMES.rails;
  it('has sound maps: every city and ticket can be reached, tracks are as long as they look', () => {
    for (const [id, map] of Object.entries(RAIL_MAPS)) {
      const owner = map.tracks.map(() => 0);
      const all = map.tickets.map((_, i) => i);
      expect(ticketsDone({ map: id, owner, built: [] } as never, 0, all).every(Boolean), id).toBe(true);
      const tracks = Array.from({ length: 8 }, (_, c) => map.tracks.filter((t) => t.colour === c).reduce((n, t) => n + t.length, 0));
      expect(Math.max(...tracks) - Math.min(...tracks), `${id} ${tracks}`).toBeLessThanOrEqual(6);
      for (const t of map.tracks) {
        // The five realms are spread 1.3 times as wide, to fill their sky.
        const far = Math.hypot((map.cities[t.a]!.x - map.cities[t.b]!.x) / (id === 'mana' ? 1.3 : 1), map.cities[t.a]!.y - map.cities[t.b]!.y);
        expect(Math.abs((far - 2.7) / 3.05 - t.length), `${id} ${map.cities[t.a]!.name} ${map.cities[t.b]!.name}`).toBeLessThan(0.36);
        if (t.twin !== null) expect(map.tracks[t.twin]!.twin).toBe(map.tracks.indexOf(t));
      }
    }
  });
  it('keeps every carriage and train through whole games on every map', () => {
    for (const map of Object.keys(RAIL_MAPS)) for (const [add, players] of [['none', 2], ['both', 5], ['parcels', 3], ['stations', 4]] as const) {
      const s = out(game, players, { map, add }, 31 + players) as RailsState;
      expect([...s.deck, ...s.thrown, ...s.open].length + s.hands.flat().reduce((a, b) => a + b, 0), map).toBe(110);
      s.trains.forEach((n, i) => expect(n + RAIL_MAPS[s.map].tracks.reduce((t, x, k) => t + (s.owner[k] === i ? x.length : 0), 0)).toBe(RAIL_MAPS[s.map].trains));
    }
  }, 60_000);
  it('asks an engine for a ferry and more for a tunnel, and hides what each holds', () => {
    const s = game.deal(2, cleanOptions(game, { map: 'europe' })!, seeded(3)) as RailsState;
    for (const i of [0, 1]) game.play(s, i, { do: 'keep', keep: s.offer[i]!.slice(0, 2) }, seeded(1));
    const { tracks } = RAIL_MAPS.europe;
    const sea = tracks.findIndex((t) => t.kind === 'sea' && t.length === 2);
    s.hands[s.turn] = [0, 0, 0, 0, 9, 0, 0, 0, 0];
    expect(game.play(s, s.turn, { do: 'lay', track: sea }, seeded(1))).toMatch(/engine/);
    s.hands[s.turn]![ENGINE] = 5;
    const tunnel = tracks.findIndex((t) => t.kind === 'tunnel' && (t.colour === 4 || t.colour === ENGINE));
    s.deck.push(4, ENGINE, 1);
    const seat = s.turn;
    expect(game.play(s, seat, { do: 'lay', track: tunnel, colour: 4 }, seeded(1))).toBeUndefined();
    expect(s.tunnel!.more).toBe(2);
    expect(game.play(s, seat, { do: 'on' }, seeded(1))).toBeUndefined();
    expect(s.owner[tunnel]).toBe(seat);
    expect(bestWalk(s, seat, 'length').worth).toBe(tracks[tunnel]!.length);
    const seen = game.see(s, 1 - seat) as any;
    expect([seen.hands[seat], seen.kept[seat], typeof seen.deck]).toEqual([[], [], 'number']);
  });
  it('is played better by a better computer', () => {
    let won = 0;
    for (let k = 0; k < 16; k++) {
      const random = seeded(k + 1);
      const s = game.deal(2, cleanOptions(game, { map: 'north' })!, random) as RailsState;
      for (let i = 0; !game.over(s) && i < 2000; i++) {
        const seat = game.turn(s)[0]!;
        s.level = seat ? 3 : 1;
        expect(game.play(s, seat, game.bot(s, seat, random), random)).toBeUndefined();
      }
      if (game.over(s)!.includes(1)) won++;
    }
    expect(won).toBeGreaterThan(8);
  }, 30_000);
});

describe('Fortune’s Road', () => {
  const game = TABLE_GAMES.life;
  it('has whole lists for each life', () => {
    for (const [id, l] of Object.entries(LIVES)) {
      expect([l.events.split('\n').length, l.wild.split('\n').length, l.simple.split('|').length, l.learned.split('|').length], id).toEqual([24, 8, 8, 8]);
      for (const line of `${l.events}\n${l.wild}`.split('\n')) expect(line).toMatch(/^[^|]+\|(m|[-+egrkKh]\d+)$/);
    }
  });
  it('is driven to the end in every life with every add-on', () => {
    for (const life of Object.keys(LIVES)) for (const [add, players] of [['none', 2], ['pets', 6], ['fame', 3], ['goals', 4], ['all', 6]] as const) {
      const s = out(game, players, { life, add }, 41 + players) as LifeState;
      expect(s.drivers.map((d) => d.place).sort()).toEqual(s.drivers.map((_, i) => i));
      s.drivers.forEach((d, i) => {
        expect(Number.isFinite(s.ends![i]!.total) && d.cash >= 0 && d.job !== null, `${life} ${add}`).toBe(true);
        expect(d.goals.length).toBe(add === 'goals' || add === 'all' ? 2 : 0);
      });
    }
  });
  it('keeps goals and the worth of memories to itself until the end', () => {
    const s = game.deal(3, cleanOptions(game, { add: 'all' })!, seeded(2)) as LifeState;
    s.drivers[1]!.memories.push(60);
    const seen = game.see(s, 0) as any;
    expect(seen.drivers[1].goals).toEqual([-1, -1]);
    expect(seen.drivers[1].memories).toEqual([0]);
    expect(seen.drivers[0].goals.every((g: number) => GOALS[g])).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('worth');
  });
});
