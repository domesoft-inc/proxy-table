// "Whenever you cast a spell, put a +1/+1 counter on ~ for each of that spell's colors" (CR 105.2,
// 202.2, 601.2i, 608.2h), and a mana ability paid by removing counters, once each turn (CR 605.1a, 602.5b).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';
import { placed } from './testing/scenario.js';

const engine = () => written('Test Engine', 'Legendary Artifact Creature — Dragon', '{6}',
  "Flying\nWhenever you cast a spell, put a +1/+1 counter on Test Engine for each of that spell's colors.\nRemove five +1/+1 counters from Test Engine: Add {W}{W}{U}{U}{B}{B}{R}{R}{G}{G}. Activate only once each turn.", { pt: '4/4' });
const card = (name: string, cost: string, colors: string[]) => ({ ...written(name, 'Creature — Bear', cost, '', { pt: '2/2' }), card: { ...written(name, 'Creature — Bear', cost, '', { pt: '2/2' }).card, colors } });
const stop = () => written('Test Stop', 'Instant', '{U}{U}', 'Counter target spell.');
const counters = (t: PlayTable): number => t.sc.find('Test Engine').counters['+1/+1'] ?? 0;

describe("a +1/+1 counter for each of that spell's colors", () => {
  it('reads whole and says so', () => {
    const [, a, mana] = engine().extra;
    expect([a!.conf, isAutomatic(a!)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a!)).toBe("Whenever you cast a spell, put a +1/+1 counter on ~ for each of that spell's colors.");
    expect([mana!.conf, isAutomatic(mana!)]).toStrictEqual(['understood', true]);
  });

  it('counts the colours of the spell, not its mana symbols: two for a two-coloured spell, one for {R}{R}, none for a colourless one', () => {
    const t = playTable({ hands: [[card('Test Gold', '{R}{G}', ['R', 'G']), card('Test Red', '{R}{R}', ['R']), card('Test Grey', '{2}', [])], []], battlefield: [[engine()], []] });
    t.cast(0, 'Test Gold');
    expect(counters(t)).toBe(2);
    t.cast(0, 'Test Red');
    expect(counters(t)).toBe(3);
    // A colourless spell triggers it, and no counter comes.
    const events = t.cast(0, 'Test Grey');
    expect(events.some((e) => e.e.k === 'trigger')).toBe(true);
    expect(counters(t)).toBe(3);
  });

  it("an opponent's spell is nothing; a spell that was countered is counted as it last was on the stack (CR 608.2h)", () => {
    const t = playTable({ hands: [[card('Test Gold', '{R}{G}', ['R', 'G'])], [stop(), card('Test Other', '{B}', ['B'])]], battlefield: [[engine()], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Gold'), face: 'front' });
    while (t.sc.state.pending) t.d.answerDefault(0);
    // The ability is on the stack above the spell; the opponent counters the spell in response.
    expect(t.sc.state.zones.stack).toHaveLength(2);
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Stop'), face: 'front' });
    t.settle(aimAt(['Test Gold']));
    expect(t.sc.find('Test Gold').zone).toBe('graveyard');
    expect(counters(t)).toBe(2);
  });
});

describe('"Remove five +1/+1 counters from ~: Add {W}{W}{U}{U}{B}{B}{R}{R}{G}{G}. Activate only once each turn."', () => {
  it('takes five counters, adds the ten mana at once, and not again this turn', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[placed(engine(), { counters: { '+1/+1': 11 } })], []] });
    const use = { t: 'manaAbility' as const, obj: t.sc.id('Test Engine'), ability: 2, choice: null };
    t.d.act(0, use);
    expect(counters(t)).toBe(6);
    expect(t.sc.state.players[0]!.pool.map((m) => m.type).sort().join('')).toBe('BBGGRRUUWW');
    expect(t.sc.state.zones.stack).toStrictEqual([]);
    expect(t.d.refuse(0, use)).toMatch(/once|already/i);
  });

  it('with four counters it cannot be activated', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[placed(engine(), { counters: { '+1/+1': 4 } })], []] });
    t.d.refuse(0, { t: 'manaAbility', obj: t.sc.id('Test Engine'), ability: 2, choice: null });
    expect(counters(t)).toBe(4);
  });
});
