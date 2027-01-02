import { describe, expect, it } from 'vitest';
import { applyAction, freshProfile, normalizeProfile, type Profile, type ProfileAction } from './profile.js';
import type { AdvancedStats } from './advanced.js';
import { MARKETS } from './markets.js';
import { NAMED } from './overlap.js';
import { draftsWaiting, grantXp, pickDraft } from './state.js';
import { noForm, normalizeScout, scoutDeck, scoutForm, type PlayedGame, type Scout, type ScoutCard } from './scout.js';
import { chance, clash, describeWager, legOf, quoteParlay, rangesFor, sayTimes, specials, timesFor, unhinged, wagerPays, won, type GameFacts, type OddsAsk, type Pick, type TableAsk, type Wager } from './wagers.js';

const random = () => 0.5;
const ask: OddsAsk = { kind: 'winner', seat: 0, pick: 0, names: ['Ann', 'Bo'], mine: 0, startingLife: 20 };
const place = { k: 'wagerPlace', room: 'r1', kind: 'winner', seat: 1, pick: 0, amount: 50, names: ['Ann', 'Bo'], mine: 0, startingLife: 20 } as const;

const settle = (facts: Partial<GameFacts>, final = true): ProfileAction => ({ k: 'wagerSettle', room: 'r1', final, facts: { winner: null, life: [20, 20], turns: null, seconds: null, stats: [null, null], ...facts } });

describe('wagers', () => {
  it('gives two unknown players even odds, paying a little under double', () => {
    expect(chance(ask, [])).toBeCloseTo(0.5);
    expect(timesFor(0.5)).toBe(1.8);
  });
  it('makes a narrower guess pay more', () => {
    const range = chance({ ...ask, kind: 'life', pick: 2 }, []);
    const exact = chance({ ...ask, kind: 'exact', pick: 12 }, []);
    expect(exact).toBeLessThan(range);
    expect(timesFor(exact)).toBeGreaterThan(timesFor(range));
    expect(chance({ ...ask, kind: 'exact', pick: 0 }, [])).toBe(0);
    let all = 0;
    for (let pick = 0; pick < 4; pick++) all += chance({ ...ask, kind: 'life', pick }, []);
    expect(all).toBeCloseTo(1);
  });
  it('takes the stake, keeps it over a reload and settles once', () => {
    let p = freshProfile();
    p.rolls = 60;
    expect(applyAction(p, place, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(10);
    expect(applyAction(p, place, 0, random).ok).toBe(false);
    p = normalizeProfile(JSON.parse(JSON.stringify(p)));
    applyAction(p, settle({ winner: 1, life: [0, 9] }), 0, random);
    expect(p.rolls).toBe(100);
    expect(p.wagers).toBeUndefined();
  });
  it('takes any whole stake, up to everything', () => {
    const p = freshProfile();
    p.rolls = 1234;
    for (const amount of [0, -5, 2.5, 1235]) expect(applyAction(p, { ...place, amount }, 0, random).ok).toBe(false);
    expect(applyAction(p, { ...place, amount: 1234 }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(0);
  });
  it('lets a bet be taken back until the game starts, and never after', () => {
    let p = freshProfile();
    p.rolls = 150;
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerCancel', id: p.wagers![0]!.id }, 0, random);
    expect(p.rolls).toBe(150);
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerLock', room: 'r1' }, 5, random);
    p = normalizeProfile(JSON.parse(JSON.stringify(p)));
    expect(applyAction(p, { k: 'wagerCancel', id: p.wagers![0]!.id }, 0, random).ok).toBe(false);
    expect(applyAction(p, place, 0, random).ok).toBe(false);
    expect(p.rolls).toBe(100);
  });
  it('loses a locked bet on a game that was walked away from, and gives an open one back', () => {
    const p = freshProfile();
    p.rolls = 150;
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerSweep', room: 'r2' }, 0, random);
    expect(p.rolls).toBe(150);
    applyAction(p, place, 0, random);
    applyAction(p, { k: 'wagerLock', room: 'r1' }, 5, random);
    applyAction(p, { k: 'wagerSweep', room: 'r1' }, 0, random);
    expect(p.rolls).toBe(100);
    expect(p.wagers).toBeUndefined();
  });
  it('pays each of several bets on what it was about, and waits for what nobody has said yet', () => {
    const p = freshProfile();
    p.rolls = 500;
    for (const more of [{}, { kind: 'rounds', seat: 0, pick: 1 }, { kind: 'spells', seat: 1, pick: 2 }] as const) applyAction(p, { ...place, ...more }, 0, random);
    expect(p.rolls).toBe(350);
    applyAction(p, settle({ winner: 1, life: [0, 9], turns: 15 }, false), 0, random);
    expect(p.wagers!.map((w) => w.kind)).toEqual(['spells']);
    const after = p.rolls;
    applyAction(p, settle({ winner: 1, life: [0, 9], stats: [null, { spells: 12 }] }), 0, random);
    expect(p.rolls).toBeGreaterThan(after + 50);
    expect(p.wagers).toBeUndefined();
  });
  it('has outcomes whose chances add up, so that betting on all of them never pays', () => {
    for (const kind of ['rounds', 'clock', 'life', 'draws', 'tokens'] as const) {
      const odds = rangesFor(kind, 20).map((_, pick) => chance({ ...ask, kind, pick }, []));
      expect(odds.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
      for (const p of odds) expect(p * timesFor(p)).toBeLessThan(1);
    }
  });
});

it('never gives a new wager the number of an old one', () => {
  const p = { ...freshProfile(), rolls: 1000 };
  const act = (action: ProfileAction) => applyAction(p, action, 0, random);
  act(place);
  const first = p.wagers![0]!.id;
  act({ k: 'wagerCancel', id: first });
  act({ ...place, room: 'r2' });
  act({ k: 'wagerCancel', id: first });
  expect(p.wagers).toHaveLength(1);
  expect(normalizeProfile(p).wagerNo).toBe(p.wagerNo);
});

it('pays odds such as 1.15 in full', () => {
  expect(wagerPays({ amount: 100, times: 1.15 })).toBe(115);
});

it('drops a saved wager with odds no bet is ever given', () => {
  const wager = { id: 1, room: 'r', kind: 'winner', seat: 0, pick: 0, amount: 1, times: 1e308, startingLife: 20 };
  expect(normalizeProfile({ ...freshProfile(), wagers: [{ ...wager, times: 2 }] }).wagers).toHaveLength(1);
  expect(normalizeProfile({ ...freshProfile(), wagers: [wager] }).wagers).toBeUndefined();
});

it('honors a one in a million parlay in full, with every chest its levels bring', () => {
  const times = timesFor(1e-6);
  expect(times).toBe(900_000);
  let p: Profile = { ...freshProfile(), level: 10, wagers: [{ id: 1, room: 'r', kind: 'winner', seat: 0, name: 'Ann', pick: 0, startingLife: 20, players: 2, amount: 1_200_000, times }] };
  p = normalizeProfile(JSON.parse(JSON.stringify(p)));
  applyAction(p, { k: 'wagerSettle', room: 'r', final: true, facts: { winner: 0, life: [20, 0], turns: 9, seconds: 60, stats: [null, null] } }, 0, random);
  expect(p.rolls).toBe(1_080_000_000_000);
  expect(p.level).toBeGreaterThan(40_000);
  const waiting = draftsWaiting(p);
  expect(waiting).toBe(Math.floor(p.level / 2) - 5);
  expect(JSON.stringify(p).length).toBeLessThan(200_000);
  p = normalizeProfile(JSON.parse(JSON.stringify(p)));
  expect(pickDraft(p, 0, p.drafts[0]![0]!)).toBe(true);
  expect([draftsWaiting(p), p.drafts.length, new Set(p.draftIds).size]).toEqual([waiting - 1, 500, 500]);
});
it('gives only the stake back on a winning bet when a fix decided the game, and a lost one stays lost', () => {
  const bet = (id: number, seat: number) => ({ id, room: 'r', kind: 'winner' as const, seat, name: 'Ann', pick: 0, startingLife: 20, players: 2, amount: 100, times: 50 });
  const p: Profile = { ...freshProfile(), level: 10, rolls: 0, wagers: [bet(1, 0), bet(2, 1)] };
  applyAction(p, { k: 'wagerSettle', room: 'r', final: true, facts: { winner: 0, life: [20, 0], turns: 9, seconds: 60, stats: [null, null], byHand: true } }, 0, random);
  expect([p.rolls, p.xp, p.wagers]).toEqual([100, 0, undefined]);
});
it('pays no more than a purse can count', () => {
  expect(wagerPays({ amount: 1e9, times: 1e20 })).toBe(Number.MAX_SAFE_INTEGER);
  expect([1.8, 5143.2, 3_200_000].map(sayTimes)).toEqual(['1.8×', '5,143×', '3.2M×']);
});

/* ------------------------------------------------------------------ every market, parlays, scouting */

const four: TableAsk = { names: ['Ann', 'Bo', 'Cy', 'Di'], mine: 0, startingLife: 40 };
const facts = (more: Partial<GameFacts>): GameFacts => ({ winner: 0, life: [20, 0, 0, 0], turns: 40, seconds: 2400, stats: [null, null, null, null], names: [...four.names], ...more });
const single = (pick: Pick): Wager => ({ id: 1, room: 'r', amount: 10, times: 2, ...legOf(pick, four) });

describe('the board', () => {
  it('has fair chances in every market, for two players and for four', () => {
    for (const names of [['Ann', 'Bo'], four.names]) {
      const table = { ...four, names };
      for (const [kind, market] of MARKETS) {
        if (kind === 'exact') continue;
        const outcomes = market.subject === 'who' ? names.map((_, seat) => ({ kind, seat, pick: 0 })) : rangesFor(kind, 40, names.length).map((_, pick) => ({ kind, seat: 0, foe: 1, pick }));
        const odds = outcomes.map((o) => chance({ ...o, ...table }, []));
        const all = odds.reduce((a, b) => a + b, 0);
        expect(all, kind).toBeLessThan(1.001);
        expect(all, kind).toBeGreaterThan(0.9);
        expect(outcomes.length, kind).toBeGreaterThan(1);
      }
    }
  });
  it('has ranges with no gap and no overlap between them', () => {
    for (const [kind, market] of MARKETS) {
      if (market.subject === 'who' || kind === 'exact' || kind.startsWith('opp') || kind === 'knockedOut' || kind === 'outHow' || kind === 'turnOrder') continue;
      const ranges = rangesFor(kind, 40, 4);
      expect(new Set(ranges.map((r) => r.label)).size, kind).toBe(ranges.length);
      const values = market.yes !== undefined || kind === 'vs:favorite' ? [0, 1] : [...(market.kind === 'turn' ? [Infinity] : [0]), 1, 2, 3, 7, 19, 50, 95, 400];
      for (const x of values) expect(ranges.filter((r) => r.holds(x)).length, `${kind} at ${x}`).toBe(kind === 'lowestLife' && x > 40 ? 0 : 1);
    }
  });
  it('offers no life total that cannot be, whatever life a table starts with', () => {
    for (const startingLife of [1, 2, 5, 10, 15, 20, 21, 30, 40, 1000]) {
      for (const kind of ['life', 'highestLife', 'lowestLife']) {
        const ranges = rangesFor(kind, startingLife, 2);
        for (const [pick, r] of ranges.entries()) {
          const can = Array.from({ length: 3002 }, (_, x) => x - 1).some((x) => r.holds(x));
          expect(chance({ ...ask, kind, pick, startingLife }, []) > 0, `${kind} ${r.label} from ${startingLife}`).toBe(can);
        }
        for (const x of [0, 1, 11, 16, 25, 31, 2500]) expect(ranges.filter((r) => r.holds(x)).length, `${kind} at ${x} from ${startingLife}`).toBe(kind === 'lowestLife' && x > startingLife ? 0 : 1);
      }
    }
  });
  it('covers well over a hundred and fifty bets', () => {
    expect(MARKETS.size).toBeGreaterThan(150);
  });
});

describe('scouting', () => {
  const card = (typeLine: string, text = '', cmc = 2): ScoutCard => ({ typeLine, text, cmc, manaCost: '', colors: ['G'] });
  const scouted = (cards: ScoutCard[]): Scout => ({ deck: scoutDeck('Deck', cards, 1), form: noForm() });
  const many = (n: number, c: ScoutCard): ScoutCard[] => Array.from({ length: n }, () => c);

  it('counts a deck, and gives away no card of it', () => {
    const { deck } = scouted([...many(4, card('Basic Land — Forest', '', 0)), ...many(5, card('Creature — Elf', 'Create a 1/1 token.', 3)), card('Sorcery', 'Draw two cards.', 9)]);
    expect(deck).toMatchObject({ cards: 10, lands: 4, creatures: 5, average: 4, curve: [0, 0, 0, 5, 0, 0, 1], colors: ['G'], traits: { tokens: 5, draw: 1 } });
    expect(JSON.stringify(deck)).not.toContain('Elf');
  });
  it('makes tokens likelier for a deck that makes them', () => {
    const scouts = [scouted([...many(30, card('Creature', 'Create a 1/1 token.'))]), scouted(many(30, card('Instant'))), null, null];
    const many20 = (seat: number): number => chance({ kind: 'tokens', seat, pick: 4, ...four, scouts }, []);
    expect(many20(0)).toBeGreaterThan(many20(2));
    expect(many20(1)).toBeLessThan(many20(2));
  });
  it('learns from earlier games, and more from those with the same deck', () => {
    const game = (sameDeck: boolean): PlayedGame => ({ won: true, draw: false, sameDeck, life: 30, rounds: 7, seconds: 1800, players: 4, stats: { draws: 35 } });
    const form = scoutForm([game(true), game(false), game(false)]);
    expect(form).toMatchObject({ games: 3, wins: 3, deckGames: 1, last: ['W', 'W', 'W'], seen: { draws: [0, 0, 0, 0, 4] } });
    const scouts = [{ deck: null, form }, null, null, null];
    expect(chance({ kind: 'winner', seat: 0, pick: 0, ...four, scouts }, [])).toBeGreaterThan(0.3);
    expect(chance({ kind: 'draws', seat: 0, pick: 4, ...four, scouts }, [])).toBeGreaterThan(chance({ kind: 'draws', seat: 0, pick: 4, ...four }, []));
  });
  it('learns from games at tables of every size, whichever came first', () => {
    const game = (players: number, knockedOut: number): PlayedGame => ({ won: true, draw: false, sameDeck: false, life: 30, rounds: 7, seconds: 1800, players, advanced: { values: { knockedOut } } as unknown as AdvancedStats });
    const games = [game(4, 1), game(8, 6), game(2, 1)];
    for (const order of [games, [...games].reverse()]) {
      const { form } = normalizeScout(JSON.parse(JSON.stringify({ deck: null, form: scoutForm(order) })));
      expect(form.seen.knockedOut).toEqual([0, 2, 0, 0, 0, 0, 1, 0]);
    }
    const tooLong = { games: 1, seen: { knockedOut: Array(9).fill(1), draws: Array(6).fill(1) } };
    expect(normalizeScout({ form: tooLong }).form.seen).toEqual({});
  });
  it('offers every place in the turn order, and every number of opponents', () => {
    for (const players of [2, 4, 5, 8]) {
      for (const kind of ['turnOrder', 'knockedOut', 'opponentsHit']) expect(rangesFor(kind, 40, players).reduce((sum, r) => sum + r.guess, 0), kind + players).toBeCloseTo(1);
    }
    expect(rangesFor('turnOrder', 40, 8).map((r) => r.label).at(-1)).toBe('goes eighth');
    expect(rangesFor('turnOrder', 40, 2)).toHaveLength(4);
  });
  it('keeps the odds numbers whatever counts a report holds', () => {
    const huge = Number.MAX_VALUE;
    const scout = normalizeScout({ deck: { name: 'D', average: huge }, form: { games: huge, wins: huge, deckGames: huge, deckWins: huge, sums: { draws: [huge, huge] }, seen: { draws: [huge, huge, huge, huge, huge] } } });
    for (const kind of ['winner', 'mostlife', 'firstOut', 'firstBlood', 'top:draws', 'draws']) for (const seat of [0, 1]) {
      const p = chance({ kind, seat, pick: 0, ...four, scouts: [scout, scout, null, null] }, []);
      expect(p, kind).toBeGreaterThan(0);
      expect(p, kind).toBeLessThan(1);
    }
  });
  it('takes nothing out of shape from another player', () => {
    expect(normalizeScout('x')).toEqual({ deck: null, form: noForm() });
    const odd = normalizeScout({ deck: { name: 'D', lands: -4, curve: 'no', colors: ['G', 'Q'], traits: { tokens: 3, evil: 9 } }, form: { games: 2, wins: 99, seen: { draws: [1, 2], nothing: [1] }, sums: { draws: ['x'] } } });
    expect(odd).toMatchObject({ deck: { lands: 0, colors: ['G'], traits: { tokens: 3 } }, form: { games: 2, wins: 2, seen: {}, sums: {} } });
  });
});

describe('parlays', () => {
  const win: Pick = { kind: 'winner', seat: 0, pick: 0 };
  it('pays more than either pick, and less when the two go together', () => {
    const apart = quoteParlay([win, { kind: 'tokens', seat: 2, pick: 3 }], four, []);
    expect(apart.p).toBeLessThan(0.1);
    expect(apart.linked).toBe(false);
    const same = quoteParlay([{ kind: 'damage', seat: 1, pick: 4 }, { kind: 'attacks', seat: 1, pick: 4 }], four, []);
    expect(same.linked).toBe(true);
    expect(same.p).toBeGreaterThan(chance({ kind: 'attacks', seat: 1, pick: 4, ...four }, []) * 0.5);
  });
  it('refuses picks that cannot both come in, too few and too many', () => {
    expect(clash(win, { kind: 'winner', seat: 1, pick: 0 }, 40, 4)).toBeTruthy();
    expect(clash(win, { kind: 'firstOut', seat: 0, pick: 0 }, 40, 4)).toBeTruthy();
    expect(clash(win, { kind: 'outHow', seat: 1, pick: 0 }, 40, 4)).toBeTruthy();
    const ten: Pick = { kind: 'exact', seat: 1, pick: 10 };
    expect(clash({ kind: 'life', seat: 2, pick: 3 }, ten, 40, 4)).toBeNull();
    expect(quoteParlay([ten, { kind: 'life', seat: 1, pick: 3 }], four, []).reason).toBeTruthy();
    expect(quoteParlay([win], four, []).reason).toBeTruthy();
    expect(quoteParlay([...MARKETS.keys()].filter((k) => k !== 'exact' && !k.startsWith('vs:')).slice(8, 19).map((kind) => ({ kind, seat: 0, pick: 0 })), four, []).reason).toBeTruthy();
  });
  it('refuses two picks when one settles the other, whichever comes first, and no others', () => {
    const p = (kind: string, seat = 0, pick = 0, foe?: number): Pick => ({ kind, seat, pick, ...(foe === undefined ? {} : { foe }) });
    const apart = (a: Pick, b: Pick, players = 4): boolean => {
      expect(!clash(a, b, 40, players), `${a.kind} and ${b.kind}`).toBe(!clash(b, a, 40, players));
      return !clash(a, b, 40, players);
    };
    // One number and every range of it, its own included.
    expect([0, 1, 2, 3].some((pick) => apart(p('exact', 1, 10), p('life', 1, pick)))).toBe(false);
    const label = (kind: string, words: string): number => rangesFor(kind, 40, 4).findIndex((r) => r.label === words);
    const tokens = p('tokens', 0, label('tokens', '10 to 19'));
    for (const [a, b] of [
      [tokens, p('twentyTokens')], [tokens, p('twentyTokens', 0, 1)], [tokens, p('firstToken', 0, label('firstToken', 'never'))], [p('tokens'), p('copiedTokens')],
      [p('damage', 0, 2), p('dealt50')], [p('draws', 0, 3), p('drew20')], [p('spells'), p('creature', 0, label('creature', '7 to 12'))],
      [win, p('mostlife')], [win, p('life', 1, 0)], [win, p('mostlife', 1)], [win, p('exact', 0, 24)], [p('vs:dealt', 0, 2, 1), p('vs:taken', 1, 2, 0)], [p('exact', 0, 1), p('fellTo1')],
      [p('turnOrder', 0, 0), p('turnOrder', 1, 1)], [p('turnOrder', 0, 0), p('turnOrder', 1, 0)],
      [p('everyType'), p('planeswalker')], [p('fiveColors'), p('white')], [p('hitEveryone'), p('opponentsHit')], [p('firstBlood'), p('firstDealt', 0, label('firstDealt', 'never'))],
      [p('top:tokens'), p('tokens')], [p('fellTo1'), p('lowestLife', 0, 2)], [p('vs:lifeGap', 0, 0, 1), p('vs:lifeGap', 1, 1, 0)],
      [p('life', 0, 2), p('lowestLife', 0, 2)], [p('life', 0, 2), p('lowestLife', 0, 0)], [p('life', 0, 2), p('outHow', 0, 1)], [p('life', 0, 2), p('outHow', 0, 0)],
    ] as const) expect(apart(a, b), `${a.kind} and ${b.kind}`).toBe(false);
    for (const [a, b] of [
      [tokens, p('mostTokens', 0, 2)], [tokens, p('firstToken', 0, 1)], [tokens, p('copiedTokens', 0, 1)], [tokens, p('top:tokens')], [tokens, p('twentyTokens', 1)],
      [p('spells', 0, 3), p('creature', 0, 1)], [p('spells', 0, 3), p('mostSpellsTurn', 0, 2)], [p('spells', 0, 3), p('firstSpell', 0, 1)], [p('draws', 0, 3), p('drawsPerTurn', 0, 2)], [p('draws', 0, 3), p('mostDrawnTurn', 0, 2)],
      [p('attacks', 0, 3), p('attackTurns', 0, 2)], [p('lands', 0, 3), p('finalLands', 0, 2)], [p('damage', 0, 2), p('biggestHit', 0, 1)], [p('rounds', 0, 1), p('clock', 0, 1)], [p('vs:dealt', 0, 2, 1), p('vs:dealt', 0, 2, 2)],
      [win, p('rounds', 0, 1)], [win, p('damage', 0, 2)], [win, p('outHow', 1, 1)], [win, p('highestLife', 0, 1)], [p('outHow', 1, 1), p('outTurn', 1, 1)],
      [p('life', 0, 2), p('lowestLife', 0, 1)], [p('life', 0, 2), p('outHow', 0, 5)], [p('life', 0, 2), p('outTurn', 0, 1)],
      [p('everyType'), p('planeswalker', 0, 1)], [p('everyType', 0, 1), p('planeswalker')], [p('firstBlood'), p('firstDealt', 0, 0)], [p('firstBlood'), p('firstDealt', 1, label('firstDealt', 'never'))],
      [p('top:tokens'), p('tokens', 1)], [p('fellTo1', 0, 1), p('lowestLife', 0, 2)], [p('fellTo1'), p('lowestLife', 0, 1)], [p('vs:lifeGap', 0, 0, 1), p('vs:lifeGap', 0, 0, 2)],
    ] as const) expect(apart(a, b), `${a.kind} and ${b.kind}`).toBe(true);
    // With only two playing, one going out is the other winning.
    expect(apart(win, p('outHow', 1, 1), 2)).toBe(false);
  });
  it('refuses three picks that go two by two but not all together', () => {
    const p = (kind: string, seat: number, words: string): Pick => ({ kind, seat, pick: rangesFor(kind, 40, 4).findIndex((r) => r.label === words) });
    const few = p('tableSpells', 0, 'under 30');
    const [ann, bo] = [p('spells', 0, '15 to 24'), p('spells', 1, '15 to 24')];
    expect(quoteParlay([few, ann, bo], four, []).reason).toContain('cannot all come in');
    expect(quoteParlay([few, ann], four, []).reason).toBeUndefined();
    expect(quoteParlay([few, ann, p('spells', 1, '10 to 14')], four, []).reason).toBeUndefined();
  });
  it('knows every bet the rule names', () => {
    expect(NAMED.filter((kind) => !MARKETS.has(kind))).toEqual([]);
  });
  it('pays once every pick is in, loses on the first that is not, and waits for the rest', () => {
    const legs = [win, { kind: 'draws', seat: 1, pick: 3 }].map((p) => legOf(p, four));
    const parlay: Wager = { ...single(win), kind: 'parlay', legs };
    expect(won(parlay, facts({}))).toBeNull();
    expect(won(parlay, facts({ winner: 2 }))).toBe(false);
    expect(won(parlay, facts({ stats: [null, { draws: 25 }, null, null] }))).toBe(true);
    expect(describeWager(parlay)).toContain('Parlay of 2');
  });
  it('is staked, saved and paid like any other bet', () => {
    let p = { ...freshProfile(), rolls: 100 };
    expect(applyAction(p, { k: 'parlayPlace', room: 'r', amount: 40, picks: [win, { kind: 'rounds', seat: 0, pick: 2 }], table: four }, 0, random).ok).toBe(true);
    p = normalizeProfile(JSON.parse(JSON.stringify(p))) as typeof p;
    const { times } = p.wagers![0]!;
    applyAction(p, { k: 'wagerSettle', room: 'r', final: true, facts: facts({}) }, 0, random);
    expect(p.rolls).toBe(60 + wagerPays({ amount: 40, times }));
  });
  it('is called off when the game ends before one whole turn: the stake comes back and there is no XP', () => {
    for (const turns of [0, 1]) {
      const p = { ...freshProfile(), rolls: 100 };
      applyAction(p, { k: 'wagerPlace', room: 'r', kind: 'winner', seat: 0, pick: 0, amount: 100, ...four }, 0, random);
      applyAction(p, { k: 'wagerSettle', room: 'r', final: false, facts: facts({ turns }) }, 0, random);
      expect([p.rolls, p.xp, p.wagers]).toEqual([100, 0, undefined]);
    }
  });
  it('gives a tenth of all it pays as XP, however much that is', () => {
    const p = { ...freshProfile(), rolls: 100_000, level: 50 };
    const bet = (kind: string): void => void applyAction(p, { k: 'wagerPlace', room: 'r', kind, seat: 0, pick: 0, amount: 5000, ...four }, 0, random);
    bet('winner');
    bet('mostlife');
    applyAction(p, { k: 'wagerSettle', room: 'r', final: true, facts: facts({}) }, 0, random);
    const paid = p.rolls - 90_000;
    expect(paid).toBeGreaterThan(10_000);
    const all = { ...freshProfile(), level: 50 };
    grantXp(all, Math.floor(paid / 10), random);
    expect([p.level, p.xp]).toEqual([all.level, all.xp]);
  });
  it('offers ready-made ones that can all be bet on', () => {
    for (const s of specials(four, [], true)) expect(quoteParlay(s.picks, four, []).reason, s.name).toBeUndefined();
    expect(specials(four, [], true).length).toBeGreaterThan(5);
    expect(specials(four, [], false).every((s) => s.picks.every((p) => !MARKETS.get(p.kind)!.rulesOnly))).toBe(true);
    const wild = unhinged(four, [], true);
    expect(wild).toHaveLength(24);
    expect(chance({ ...wild[0]!, ...four }, [])).toBeLessThan(0.05);
  });
});

describe('judging by the advanced statistics', () => {
  const versus = (attacks: number): AdvancedStats['versus'][number] => ({ name: '', dealt: 0, taken: 0, attacksOn: attacks, attacksFrom: 0, bestHit: 0, worstHit: 0, targetedThem: 0, targetedYou: 0, turnsAhead: 0, lifeGap: 0 });
  const values = { firstBlood: 'Cy', firstOut: 'Bo', hitEveryone: true, favoriteTarget: 'Di' };
  const told = facts({ advanced: [0, 1, 2, 3].map((seat) => ({ values: { ...values, highestPower: seat === 2 ? 12 : 4, ...(seat === 1 ? { outHow: 'Poison' } : {}) }, versus: [versus(0), versus(4), versus(9)] })) });
  const came = (kind: string, seat: number, pick = 0, foe?: number): boolean | null => won(single({ kind, seat, pick, ...(foe === undefined ? {} : { foe }) }), told);
  it('knows who was first, who had the most and how someone went', () => {
    expect([came('firstBlood', 2), came('firstBlood', 1), came('firstOut', 1)]).toEqual([true, false, true]);
    expect([came('top:highestPower', 2), came('top:highestPower', 0)]).toEqual([true, false]);
    expect([came('hitEveryone', 3, 0), came('hitEveryone', 3, 1)]).toEqual([true, false]);
    expect([came('outHow', 1, 3), came('outHow', 0, 0)]).toEqual([true, true]);
  });
  it('reads a grudge off the line about that opponent', () => {
    const at = (x: number): number => rangesFor('vs:attacksOn', 40, 4).findIndex((r) => r.holds(x));
    expect(came('vs:attacksOn', 0, at(9), 3)).toBe(true);
    expect(came('vs:attacksOn', 3, at(0), 0)).toBe(true);
    expect([came('vs:favorite', 0, 0, 3), came('vs:favorite', 0, 0, 1)]).toEqual([true, false]);
  });
  it('gives the stake back where nobody knows', () => {
    expect(won(single({ kind: 'hitEveryone', seat: 0, pick: 0 }), facts({}))).toBeNull();
  });
});
