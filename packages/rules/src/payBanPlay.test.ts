// "Players can't pay life or sacrifice creatures to cast spells or activate abilities" (CR 101.2, 118.3, 601.2h,
// 602.2b): costs of casting and activating alone, mana abilities among them; what an effect asks for, a special
// action and a cost to attack are paid as ever.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, fight, pick, playedWhole, readCard, say } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const TEXT = "Players can't pay life or sacrifice creatures to cast spells or activate abilities.";
const angel = readCard('Test Warden', 'Enchantment', '{W}', TEXT);
const boar = readCard('Test Tusker', 'Enchantment', '{W}', "Players can't pay life or sacrifice nonland permanents to cast spells or activate abilities.");
const bull = readCard('Test Bull', 'Creature — Ox', '{1}', '', '2/2');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const field = readCard('Test Field', 'Land', '', '');
const card = (type: string, cost: string, text: string, pt?: string) => readCard('Test Card', type, cost, text, pt);

const inHand = (c: CardSpec, ban: CardSpec | null = angel, more: CardSpec[] = [], pools?: string[]): PlayTable =>
  playedWhole({ hands: [[c], []], battlefield: [[bull, relic, field, ...more], ban ? [ban] : []], libraries: [Array.from({ length: 5 }, () => field), []], ...(pools ? { pools } : {}) });
const onTable = (c: CardSpec, ban: CardSpec | null = angel, pools?: string[]): PlayTable =>
  playedWhole({ battlefield: [[c, bull, relic, field], ban ? [ban] : []], libraries: [Array.from({ length: 5 }, () => field), []], ...(pools ? { pools } : {}) });
const casts = (t: PlayTable): boolean => { try { t.cast(0, 'Test Card', pick('Test Bull')); } catch { return false; } return t.names(t.sc.state.zones.graveyard[0]!).includes('Test Card'); };
const may = (t: PlayTable, k: 'cast' | 'activate', name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === k && h.obj !== null && t.names([h.obj])[0] === name);
/** Whether the ability is among what the player may do, and whether doing it is refused. */
const offered = (t: PlayTable, k: 'cast' | 'activate'): boolean => may(t, k, 'Test Card');

describe('reading', () => {
  it('says whom and what it bars', () => {
    expect(compileText(TEXT, { isSpell: false }).map(explainAbility)).toEqual([TEXT]);
    expect(compileText("Players can't pay life or sacrifice creatures you control to cast spells or activate abilities.", { isSpell: false }).map((a) => a.conf)).not.toContain('understood');
  });
});

describe('casting', () => {
  it.each([
    ['an additional cost in life', card('Sorcery', '{B}', 'As an additional cost to cast this spell, pay 2 life.\nYou draw a card.')],
    ['a creature sacrificed', card('Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice a creature.\nYou draw a card.')],
    ['a choice of two that are both barred', card('Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice a creature or pay 2 life.\nYou draw a card.')],
  ])('%s: not castable, and castable without the rule', (_what, c) => {
    const t = inHand(c);
    expect(offered(t, 'cast')).toBe(false);
    expect(casts(t)).toBe(false);
    expect([t.life(0), countNamed(t, 'Test Bull')]).toEqual([40, 1]);
    const free = inHand(c, null);
    expect(offered(free, 'cast')).toBe(true);
    expect(casts(free)).toBe(true);
  });

  it('an alternative cost in life is lost; the mana cost stays', () => {
    const c = card('Sorcery', '{6}{B}', "You may pay 3 life rather than pay this spell's mana cost.\nYou draw a card.");
    expect(offered(inHand(c, null, [], ['', '']), 'cast')).toBe(true);
    expect(offered(inHand(c, angel, [], ['', '']), 'cast')).toBe(false);
    const t = inHand(c);
    t.cast(0, 'Test Card');
    expect([t.life(0), t.sc.state.players[0]!.pool.length]).toEqual([40, 8]);
  });

  it('a choice between costs loses the barred one, without a question', () => {
    const c = card('Sorcery', '{B}', 'As an additional cost to cast this spell, pay 3 life or discard a card.\nYou gain 1 life.');
    const t = playedWhole({ hands: [[c, field], []], battlefield: [[bull], [angel]] });
    t.cast(0, 'Test Card');
    expect([t.life(0), t.hand(0).length, t.asked.some((p) => p.title === 'choosing which additional cost to pay')]).toEqual([41, 0, false]);
    const three = playedWhole({ hands: [[card('Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice a creature, discard a card, or pay 4 life.\nYou gain 1 life.'), field], []], battlefield: [[bull], [angel]] });
    three.cast(0, 'Test Card');
    expect([three.life(0), three.hand(0).length, countNamed(three, 'Test Bull')]).toEqual([41, 0, 1]);
  });

  it('what may be left unpaid is left unpaid, and no life is no payment (CR 119.4b)', () => {
    const kicked = card('Sorcery', '{B}', 'Kicker—Pay 3 life.\nYou gain 1 life. If this spell was kicked, you gain 5 life instead.');
    const t = inHand(kicked);
    t.cast(0, 'Test Card', both(say(true), (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined)));
    expect(t.life(0)).toBe(41);
    const x = inHand(card('Sorcery', '{B}', 'As an additional cost to cast this spell, pay X life.\nYou gain X life. You gain 1 life.'));
    x.cast(0, 'Test Card', (p) => (p.body.k === 'x' ? { k: 'x', x: 0 } : undefined));
    expect(x.asked.flatMap((p) => (p.body.k === 'x' ? [p.body.max] : []))).toEqual([0]);
    expect(x.life(0)).toBe(41);
  });

  it('a Phyrexian symbol takes its mana (CR 107.4f)', () => {
    const c = card('Sorcery', '{1}{B/P}', 'You draw a card.');
    expect(offered(inHand(c, null, [], ['WW', '']), 'cast')).toBe(true);
    expect(offered(inHand(c, angel, [], ['WW', '']), 'cast')).toBe(false);
    const t = inHand(c, angel, [], ['WB', '']);
    t.cast(0, 'Test Card');
    expect([t.life(0), t.sc.state.players[0]!.pool.length]).toEqual([40, 0]);
  });

  it('other things may still be sacrificed, as each rule says', () => {
    const c = card('Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice an artifact or creature.\nYou gain 1 life.');
    const t = inHand(c);
    t.cast(0, 'Test Card');
    expect([countNamed(t, 'Test Bull'), countNamed(t, 'Test Relic'), t.life(0)]).toEqual([1, 0, 41]);
    expect(offered(inHand(c, boar), 'cast')).toBe(false);
    const land = card('Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice a land.\nYou gain 1 life.');
    const u = inHand(land, boar);
    u.cast(0, 'Test Card');
    expect([countNamed(u, 'Test Field'), u.life(0)]).toEqual([0, 41]);
  });
});

describe('activating', () => {
  it.each([
    ['life', card('Artifact', '{1}', 'Pay 2 life: You draw a card.')],
    ['a creature sacrificed', card('Artifact', '{1}', 'Sacrifice a creature: You draw a card.')],
    ['a creature that sacrifices itself', card('Creature — Ox', '{1}', 'Sacrifice this creature: You draw a card.', '1/1')],
    ['equip for life', card('Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip—Pay 3 life.')],
  ])('%s: not offered, and refused', (_what, c) => {
    const index = c.extra.findIndex((a) => a.kind === 'activated' || (a.kind === 'keyword' && a.kw === 'equip'));
    expect(offered(onTable(c, null), 'activate')).toBe(true);
    const t = onTable(c);
    expect(offered(t, 'activate')).toBe(false);
    expect(() => t.activate(0, 'Test Card', index, both(aimAt(['Test Bull']), pick('Test Bull')))).toThrow();
    expect([t.life(0), countNamed(t, 'Test Bull'), countNamed(t, 'Test Card')]).toEqual([40, 1, 1]);
  });

  it('cycling for life', () => {
    const c = card('Creature — Ox', '{6}', 'Cycling—Pay 2 life.', '1/1');
    expect(offered(inHand(c, null), 'activate')).toBe(true);
    expect(offered(inHand(c), 'activate')).toBe(false);
  });

  it('mana abilities too: the payment makes no use of them', () => {
    const spell = card('Sorcery', '{B}', 'You gain 1 life.');
    for (const text of ['{T}, Pay 1 life: Add {B}.', '{T}, Sacrifice this creature: Add {B}.']) {
      const rock = readCard('Test Rock', 'Artifact Creature — Ox', '{1}', text, '1/1');
      expect(offered(inHand(spell, null, [rock], ['', '']), 'cast'), text).toBe(true);
      const t = inHand(spell, angel, [rock], ['', '']);
      expect(offered(t, 'cast'), text).toBe(false);
      expect(may(t, 'activate', 'Test Rock'), text).toBe(false);
    }
    const altar = card('Artifact', '{1}', 'Sacrifice a creature: Add {C}{C}.');
    expect(offered(onTable(altar, null), 'activate')).toBe(true);
    expect(offered(onTable(altar), 'activate')).toBe(false);
  });
});

describe('what is no cost of casting or activating', () => {
  it('an effect that offers a payment of life, or of a creature', () => {
    const t = inHand(card('Sorcery', '{B}', 'You may pay 2 life. If you do, draw a card.\nYou may sacrifice a creature. If you do, draw a card.'));
    t.cast(0, 'Test Card', both(say(true), pick('Test Bull')));
    expect([t.life(0), countNamed(t, 'Test Bull')]).toEqual([38, 0]);
  });
  it('a triggered ability, "unless you pay life", and an effect that has them sacrifice', () => {
    const t = inHand(card('Creature — Ox', '{B}', 'When this creature enters, sacrifice it unless you pay 2 life.', '1/1'));
    t.cast(0, 'Test Card', say(true));
    expect([t.life(0), countNamed(t, 'Test Card')]).toEqual([38, 1]);
    const u = inHand(card('Sorcery', '{B}', 'Each player sacrifices a creature of their choice.'));
    u.cast(0, 'Test Card', pick('Test Bull'));
    expect(countNamed(u, 'Test Bull')).toBe(0);
  });
  it('ward, and a cost to attack with a Phyrexian symbol', () => {
    const guard = readCard('Test Guard', 'Creature — Ox', '{1}', 'Ward—Pay 3 life.', '1/1');
    const zap = card('Instant', '{B}', 'Destroy target creature.');
    const t = playedWhole({ hands: [[zap], []], battlefield: [[], [guard, angel]] });
    t.cast(0, 'Test Card', both(aimAt(['Test Guard']), say(true)));
    expect([t.life(0), countNamed(t, 'Test Guard')]).toEqual([37, 0]);
    const moat = readCard('Test Moat', 'Enchantment', '{1}', "Creatures can't attack you unless their controller pays {W/P} for each of those creatures.");
    const u = playedWhole({ battlefield: [[bull], [moat, angel]], pools: ['', ''] });
    fight(u, [['Test Bull', 1]]);
    expect([u.life(0), u.life(1)]).toEqual([38, 38]);
  });
  it('turning a creature face up is a special action (CR 116.2b)', () => {
    const c = card('Creature — Ox', '{6}', 'Morph—Pay 5 life. (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)', '5/5');
    const t = inHand(c);
    t.cast(0, 'Test Card', (p) => (p.body.k === 'modes' && p.body.texts.some((x) => /face down/.test(x)) ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /face down/.test(x))] } : undefined));
    const up = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && /^Turn it face up/.test(h.label));
    t.d.act(0, up?.action as never);
    t.settle();
    expect([t.life(0), countNamed(t, 'Test Card')]).toEqual([35, 1]);
  });
});
