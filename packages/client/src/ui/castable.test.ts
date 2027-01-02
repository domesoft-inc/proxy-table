// Castable highlights and the source lists behind them. Invented cards only.
import type { CardView, PlayerSummary } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { cardView as cv, indexCard as card, lookup, makeView, playerSummary } from '../testing/tableKit.js';
import { analyzeCasts, castableMap, manaBank, manaSummary, splitCosts, unknownSources } from './castable.js';
import { Overrides } from './overrides.js';

const index = lookup([
  card('Plains', 'Basic Land — Plains'),
  card('Island', 'Basic Land — Island'),
  card('Red Land', 'Basic Land — Mountain'),
  card('Gate Of Two Uses', 'Land', '', '{T}: Add {C}.\n{W/U}, {T}: Add {W}{W}, {U}{U}, or {W}{U}.'),
  card('Odd Land', 'Land', '', '{T}: Add {C}.'),
  card('Mystery Land', 'Land', '', 'Whenever a spell is cast, add {G}.'),
  card('Tree Dryad', 'Land Creature — Forest Dryad'),
  card('Gear Den', 'Artifact Land'),
  card('Study // Cave', 'Sorcery // Land', '{1}{W}', '', { mainType: 'Sorcery' }),
  card('Odd Rock', 'Artifact', '{2}', 'If you control a Wizard, {T}: Add one mana of any color.'),
  card('Two Rock', 'Artifact', '{2}', '{T}: Add {C}{C}.'),
  card('Mana Elf', 'Creature — Elf', '{G}', '{T}: Add {G}.'),
  card('Maker', 'Creature', '', '', { related: [{ name: 'Spirit' }] }),
  card('Grizzly Recruit', 'Creature — Bear', '{1}{W}'),
  card('Blue Thing', 'Creature — Fish', '{U}'),
  card('Bear Commander', 'Legendary Creature — Bear', '{1}{W}'),
  card('Blade Mage', 'Creature — Human', '{W/P}'),
  card('Pay Life', 'Creature — Imp', '{B/P}{B/P}'),
  card('Fire // Ice', 'Instant', '{1}{R} // {1}{U}'),
  card('Adventure Half', 'Instant', '{1}{R} // '),
  card('Broken Cost', 'Sorcery', '{W}{Q}'),
  card('Costless Idol', 'Artifact'),
  card('Free Gem', 'Artifact', '{0}'),
  card('One Mana', 'Sorcery', '{1}'),
  card('Two White', 'Sorcery', '{W}{W}'),
  card('Expensive', 'Sorcery', '{5}{W}'),
  card('X Spell', 'Sorcery', '{X}{R}'),
]);
const none = new Overrides(null);
const tapped = (name: string) => cv(name, { tapped: true });
type Opts = { life?: number; command?: CardView[]; others?: PlayerSummary[]; overrides?: Overrides };

/** Seat 0 with `hand` and the named (or given) permanents. */
function table(hand: string[], battlefield: (string | CardView)[], { life = 40, command = [], others = [] }: Opts = {}) {
  const hand_ = hand.map((n) => cv(n));
  const mine = playerSummary(0, { battlefield: battlefield.map((c) => (typeof c === 'string' ? cv(c) : c)), command }, { life });
  return { hand: hand_, view: makeView({ hand: hand_, players: [mine, ...others] }) };
}
const verdictOf = (card: string, battlefield: (string | CardView)[], o: Opts = {}) => {
  const t = table([card], battlefield, o);
  return analyzeCasts(t.view, index, o.overrides ?? none).get(t.hand[0]!.iid);
};

describe('castableMap', () => {
  it.each([
    ['two Plains pay {1}{W}', 'Grizzly Recruit', ['Plains', 'Plains'], 'castable'],
    ['a tapped Plains does not count', 'Grizzly Recruit', [tapped('Plains'), 'Plains'], 'short-mana'],
    ['wrong colors', 'Blue Thing', ['Plains'], 'short-colors'],
    ['a cost that does not parse', 'Broken Cost', ['Plains', 'Plains'], 'check'],
    ['a card missing from the index', 'Not In Index', ['Plains'], 'check'],
    ['an unknown source behind a shortfall', 'Blue Thing', ['Odd Rock'], 'check'],
    ['a split card, first half payable', 'Fire // Ice', ['Island', 'Island'], 'castable'],
    ['a split card, neither half payable', 'Fire // Ice', ['Plains', 'Plains'], 'short-colors'],
    ['a summoning-sick creature is a source', 'Mana Elf', ['Mana Elf'], 'castable'],
    ['a face-down permanent is no source', 'Blue Thing', [cv('Island', { faceDown: true })], 'short-mana'],
    ['no mana cost is check, not castable', 'Costless Idol', ['Plains'], 'check'],
    ['{0} is free', 'Free Gem', [], 'castable'],
    ['judged by the half that has a cost', 'Adventure Half', [], 'check'],
    ['a second unreadable ability is not enough', 'Two White', ['Gate Of Two Uses', 'Plains'], 'check'],
    ['the readable ability is enough', 'One Mana', ['Gate Of Two Uses'], 'castable'],
  ] as [string, string, (string | CardView)[], string][])('%s', (_, name, battlefield, status) => {
    expect(verdictOf(name, battlefield)?.verdict.status).toBe(status);
  });

  it('ignores opponents permanents', () => {
    const opp = playerSummary(1, { battlefield: [cv('Island', { owner: 1 })] });
    expect(verdictOf('Blue Thing', [], { others: [opp] })?.verdict.status).toBe('short-mana');
  });

  it('does not turn every card check at 0 or negative life', () => {
    for (const life of [0, -3]) {
      expect(verdictOf('Two White', ['Plains'], { life })?.verdict.status, `life ${life}`).toBe('short-mana');
      expect(verdictOf('One Mana', ['Plains'], { life })?.verdict.status, `life ${life}`).toBe('castable');
      expect(verdictOf('Pay Life', [], { life })?.verdict.status, `life ${life}`).toBe('short-mana');
    }
  });

  it('lets a stored override make a source known, replace a known one, or silence it', async () => {
    const o = new Overrides(null);
    await o.set('Odd Rock', { kind: 'known', choices: [['U']] });
    expect(verdictOf('Blue Thing', ['Odd Rock'], { overrides: o })?.verdict.status).toBe('castable');
    expect(verdictOf('Expensive', ['Odd Rock'], { overrides: o })?.verdict.status).toBe('short-mana');
    await o.set('Plains', { kind: 'none' });
    expect(verdictOf('Grizzly Recruit', ['Plains', 'Plains'], { overrides: o })?.verdict.status).toBe('short-mana');
    const gate = new Overrides(null, { 'Gate Of Two Uses': { kind: 'known', choices: [['C']] } });
    expect(verdictOf('Two White', ['Gate Of Two Uses', 'Plains'], { overrides: gate })?.verdict.status).toBe('short-colors');
  });

  it('adds commander tax to a commander in the command zone', () => {
    const cmdr = cv('Bear Commander', { commander: true, counters: { tax: 2 } });
    const statusWith = (plains: number) => {
      const v = table([], Array(plains).fill('Plains'), { command: [cmdr] }).view;
      return castableMap(v, index, none).get(cmdr.iid)?.status;
    };
    expect([statusWith(2), statusWith(4)]).toEqual(['short-mana', 'castable']);
  });

  it('gives lands no verdict, even those whose main type is not Land', () => {
    const t = table(['Plains', 'Odd Land', 'Tree Dryad', 'Gear Den', 'Study // Cave'], []);
    expect([...castableMap(t.view, index, none).keys()]).toEqual([t.hand[4]!.iid]);
  });

  it('is empty when the viewer has no seat in the view', () => {
    const v = table(['Blue Thing'], []).view;
    v.seat = 3;
    expect(castableMap(v, index, none).size).toBe(0);
  });
});

describe('analyzeCasts reasons', () => {
  it.each([
    ['Phyrexian life', 'Blade Mage', [], { status: 'castable', lifeCost: 2 }, /2 life/],
    ['missing colors', 'Blue Thing', ['Plains'], { status: 'short-colors' }, /needs \{U\}/],
    ['an unknown source', 'Blue Thing', ['Odd Rock'], { status: 'check' }, /1 unknown source/],
    ['an unreadable cost', 'Broken Cost', [], { status: 'check' }, /cost/i],
    ['no mana cost', 'Costless Idol', ['Plains'], { status: 'check' }, /no mana cost/],
    ['a second unreadable ability', 'Two White', ['Gate Of Two Uses', 'Plains'], { status: 'check' }, /unknown source/],
    ['X with every source read', 'X Spell', ['Red Land', 'Red Land', 'Red Land'], { status: 'castable', lifeCost: 0, maxX: 2 }, 'castable, X up to 2'],
    ['X with one source unread', 'X Spell', ['Red Land', 'Red Land', 'Red Land', 'Mystery Land'], undefined, 'castable, X of at least 2'],
  ] as [string, string, string[], object | undefined, RegExp | string][])('says why: %s', (_, name, battlefield, verdict, reason) => {
    const info = verdictOf(name, battlefield);
    if (verdict) expect(info?.verdict).toEqual(verdict);
    expect(info?.reason).toMatch(reason);
  });
});

describe('splitCosts', () => {
  it('splits on " // " and keeps single costs whole', () => {
    expect(splitCosts('{1}{R} // {1}{U}')).toEqual(['{1}{R}', '{1}{U}']);
    expect([splitCosts('2W'), splitCosts('')]).toEqual([['2W'], ['']]);
  });
});

describe('unknownSources and manaSummary', () => {
  const list = (battlefield: (string | CardView)[], o: Overrides = none, being?: string) =>
    unknownSources(table([], battlefield).view, index, o, being);

  it('lists own permanents whose profile is unknown, once per name, tapped or not', () => {
    const found = list(['Odd Rock', tapped('Odd Rock'), 'Plains', 'Nowhere Card']);
    expect(found.map((s) => s.name)).toEqual(['Odd Rock', 'Nowhere Card']);
    expect(found[0]?.count).toBe(2);
  });

  it('offers a source with a second ability, and what the parser reads of it', () => {
    const found = list(['Gate Of Two Uses', 'Plains']);
    expect(found.map((s) => s.name)).toEqual(['Gate Of Two Uses']);
    expect(found[0]?.reads).toMatchObject({ kind: 'known' });
    expect(manaSummary(table([], ['Gate Of Two Uses', 'Plains']).view, index, none)).toMatchObject({ sources: 2, unknown: 1 });
  });

  it('marks overridden sources instead of hiding them', () => {
    const o = new Overrides(null, { 'Odd Rock': { kind: 'known', choices: [['C', 'C']] }, Plains: { kind: 'none' } });
    expect(list(['Odd Rock', 'Plains'], o)).toMatchObject([
      { name: 'Odd Rock', override: { kind: 'known', choices: [['C', 'C']] } },
      { name: 'Plains', count: 1, missing: false, override: { kind: 'none' } },
    ]);
  });

  it('lists a readable source only while it is being set, face-down or not', () => {
    expect(list(['Plains', 'Plains'])).toEqual([]);
    expect(list(['Plains', 'Plains'], none, 'Plains')).toEqual([{ name: 'Plains', count: 2, missing: false, reads: { kind: 'known', choices: [['W']] } }]);
    expect(list([cv('Maker', { faceDown: true })], none, 'Maker').map((s) => s.name)).toEqual(['Maker']);
    expect(list([cv('Maker', { faceDown: true })], none, 'Plains')).toEqual([]);
  });

  it('summarizes untapped sources', () => {
    const v = table([], ['Plains', 'Plains', tapped('Island'), 'Odd Rock', 'Mana Elf']).view;
    expect(manaSummary(v, index, none)).toEqual({ sources: 3, unknown: 1, colors: { W: 2, G: 1 } });
  });
});

describe('manaBank', () => {
  it('counts the mana untapped permanents can make, and how much of each type', () => {
    const t = table([], ['Plains', 'Plains', tapped('Island'), 'Gate Of Two Uses', 'Two Rock']);
    expect(manaBank(t.view, index, none)).toEqual({ total: 5, colors: { W: 2, C: 3 }, unknown: 1 });
  });

  it('is empty with nothing that makes mana', () => {
    expect(manaBank(table([], ['Grizzly Recruit']).view, index, none)).toEqual({ total: 0, colors: {}, unknown: 0 });
  });
});

describe('manaBank and summoning sickness', () => {
  it('keeps the mana that needs no tapping', () => {
    const data = lookup([card('Spawn', 'Creature', '', 'Sacrifice this creature: Add {G}.'), card('Elf', 'Creature', '', '{T}: Add {G}.'), card('Tree', 'Land Creature — Forest')]);
    const t = table([], ['Spawn', 'Elf', 'Tree']);
    expect(manaBank(t.view, data, none, () => true)).toEqual({ total: 1, colors: { G: 1 }, unknown: 0 });
  });
});

describe('manaBank and stacks of tokens', () => {
  it('counts each token a card stands for', () => {
    const t = table([], ['Plains', 'Two Rock']);
    const one = manaBank(t.view, index, none);
    const many = manaBank(t.view, index, none, undefined, () => 50);
    expect(many).toEqual({ total: one.total * 50, colors: Object.fromEntries(Object.entries(one.colors).map(([c, n]) => [c, n * 50])), unknown: 0 });
  });
});
