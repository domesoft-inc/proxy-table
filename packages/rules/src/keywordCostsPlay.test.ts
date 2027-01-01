// What a rule makes the cost of a keyword (CR 118.7, 601.2f), {0} in its place (CR 118.9), and equipping or
// foretelling at other times, from card text to the table.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { asCommander, basic } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, playTable, readCard, readings, say, written } from './testing/play.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: [woods, woods], ...opts });
const rule = (text: string, name = 'Test Ledger'): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const pool = (t: PlayTable, seat = 0): number => t.sc.state.players[seat]?.pool.length ?? 0;
const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {3}');
const cub = (name: string): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', '2/2');
const abilityAt = (t: PlayTable, name: string, words: RegExp): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && words.test(a.ir.span.text));
/** Activates what the words name and settles; what it took from the pool. */
const pays = (t: PlayTable, name: string, words: RegExp, choose = aimAt([]), seat = 0): number => {
  const before = pool(t, seat);
  t.d.act(seat, { t: 'activate', obj: t.sc.id(name), ability: abilityAt(t, name, words) });
  t.settle(choose);
  return before - pool(t, seat);
};

describe('Costs of a keyword made less or more (CR 118.7a, 601.2f)', () => {
  const dasher = readCard('Test Dasher', 'Creature — Orc', '{4}{R}', 'Dash {2}{R}', '3/3');
  it('dash costs less, and only the generic part of it', () => {
    for (const [n, cost] of [[1, 2], [2, 1], [5, 1]] as const) {
      const t = table({ hands: [[dasher], []], battlefield: [[rule('Dash costs you pay cost {' + n + '} less.')], []] });
      const before = pool(t);
      t.cast(0, 'Test Dasher', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
      expect([before - pool(t), t.sc.find('Test Dasher').zone]).toStrictEqual([cost, 'battlefield']);
    }
  });
  it('of a commander the discount comes off the dash cost and the tax together, never off coloured mana (CR 903.8, ruling 7b)', () => {
    const dash = (p: { body: { k: string } }) => (p.body.k === 'modes' ? { k: 'modes' as const, modes: [1] } : undefined);
    const play = (less: number, casts: number, mana: string): number | string => {
      const t = playedWhole({ libraries: [woods, woods], command: [[asCommander(dasher)], []], battlefield: [[rule('Dash costs you pay cost {' + less + '} less.')], []], pools: [mana, ''] });
      const card = t.sc.find('Test Dasher').card as string;
      (t.sc.state.cards[card] as { castsFromCommand: number }).castsFromCommand = casts;
      try { t.cast(0, 'Test Dasher', dash); } catch { return 'refused'; }
      return t.sc.find('Test Dasher').zone === 'battlefield' ? mana.length - pool(t) : 'not cast';
    };
    // Dash {2}{R} and {4} of tax: {6}{R} in all.
    expect([play(2, 2, 'RCCCCCC'), play(5, 2, 'RCCCCCC'), play(9, 2, 'RCCCCCC')]).toStrictEqual([5, 2, 1]);
    // What is just enough, and one short of it.
    expect([play(5, 2, 'RC'), play(5, 2, 'R'), play(9, 2, 'C')]).toStrictEqual([2, 'refused', 'refused']);
    // Without tax nothing but the dash cost is there to take it from.
    expect(play(5, 0, 'RCC')).toBe(1);
  });
  it('flashback costs less for you and more for your opponents', () => {
    const song = readCard('Test Song', 'Sorcery', '{G}', 'You gain 1 life.\nFlashback {2}{G}');
    const stone = rule('Flashback costs you pay cost {2} less.\nFlashback costs your opponents pay cost {2} more.');
    for (const [field, cost] of [[[[stone], []], 1], [[[], [stone]], 5], [[[], []], 3]] as const) {
      const t = table({ graveyards: [[song], []], battlefield: field.map((x) => [...x]) });
      const before = pool(t);
      t.cast(0, 'Test Song');
      expect([before - pool(t), t.life(0), t.sc.find('Test Song').zone]).toStrictEqual([cost, 41, 'exile']);
    }
  });
  it('buyback costs less, whoever pays, and nothing comes off the rest of the spell', () => {
    const chant = readCard('Test Chant', 'Sorcery', '{3}{G}', 'Buyback {1}\nYou gain 1 life.');
    const t = table({ hands: [[chant], []], battlefield: [[], [rule('Buyback costs cost {2} less.')]] });
    const before = pool(t);
    t.cast(0, 'Test Chant', say(true));
    expect([before - pool(t), t.sc.find('Test Chant').zone]).toStrictEqual([4, 'hand']);
  });
  it('equip costs, plotting and foretelling', () => {
    const t = table({ battlefield: [[blade, cub('Test Bear'), rule('Equip costs you pay cost {1} less.')], []] });
    expect(pays(t, 'Test Blade', /^Equip/, aimAt(['Test Bear']))).toBe(2);
    const plotted = readCard('Test Scheme', 'Sorcery', '{4}{G}', 'You gain 3 life.\nPlot {3}{G}');
    const u = table({ hands: [[plotted], []], battlefield: [[rule('Plotting cards from your hand costs {2} less.')], []] });
    expect([pays(u, 'Test Scheme', /^Plot/), u.sc.find('Test Scheme').zone]).toStrictEqual([2, 'exile']);
    // A change for the abilities you activate says nothing of a special action, which is none (CR 116.2).
    const v = table({ hands: [[plotted], []], battlefield: [[rule("Abilities you activate that aren't mana abilities cost {2} less to activate.")], []] });
    expect(pays(v, 'Test Scheme', /^Plot/)).toBe(4);
  });
  it('morph costs more for everyone', () => {
    const lurker = readCard('Test Lurker', 'Creature — Beast', '{4}{G}', 'Morph {1}{G}', '4/4');
    const sneak = readCard('Test Sneak', 'Creature — Beast', '{4}{G}', 'Disguise {1}{G}', '4/4');
    const t = table({ battlefield: [[lurker, sneak], [rule('All morph costs cost {2} more.')]] });
    for (const name of ['Test Lurker', 'Test Sneak']) t.sc.find(name).status.faceDown = true;
    // A disguise cost is no morph cost.
    expect([pays(t, 'Test Lurker', /^Turn it face up/), pays(t, 'Test Sneak', /^Turn it face up/)]).toStrictEqual([4, 2]);
  });
});

describe('{0} in place of a cost (CR 118.9)', () => {
  it('the first equip ability each turn, and the next one costs what it says', () => {
    const t = table({ battlefield: [[blade, cub('Test Bear'), cub('Test Cub'), rule('You may pay {0} rather than pay the equip cost of the first equip ability you activate each turn.')], []] });
    expect(pays(t, 'Test Blade', /^Equip/, aimAt(['Test Bear']))).toBe(0);
    expect(pays(t, 'Test Blade', /^Equip/, aimAt(['Test Cub']))).toBe(3);
  });
  it('an equip cost that is no mana is a choice', () => {
    const cruel = readCard('Test Cruel Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip—Pay 3 life.');
    for (const yes of [true, false]) {
      const t = table({ battlefield: [[cruel, cub('Test Bear'), rule('You may pay {0} rather than pay the equip cost of the first equip ability you activate during each of your turns.')], []] });
      pays(t, 'Test Cruel Blade', /^Equip/, both(say(yes), aimAt(['Test Bear'])));
      expect([t.life(0), t.sc.find('Test Cruel Blade').attachedTo]).toStrictEqual([yes ? 40 : 37, { obj: t.sc.id('Test Bear') }]);
    }
  });
  it('cycling: the first card each turn, or every one while the hand is large; the card is discarded all the same', () => {
    const wheel = (name: string): CardSpec => readCard(name, 'Creature — Snake', '{5}{G}', 'Cycling {2}', '5/5');
    const t = table({ hands: [[wheel('Test Snake'), wheel('Test Adder')], []], battlefield: [[rule('You may pay {0} rather than pay the cycling cost of the first card you cycle each turn.')], []] });
    expect([pays(t, 'Test Snake', /^Cycling/), pays(t, 'Test Adder', /^Cycling/), t.sc.find('Test Snake').zone, t.hand(0).length]).toStrictEqual([0, 2, 'graveyard', 2]);
    const seven = Array.from({ length: 5 }, (_x, i) => basic('Forest', 'Hand Wood ' + i));
    const u = table({ hands: [[wheel('Test Snake'), wheel('Test Adder'), ...seven], []], battlefield: [[rule('As long as you have seven or more cards in hand, you may pay {0} rather than pay cycling costs.')], []] });
    expect([pays(u, 'Test Snake', /^Cycling/), pays(u, 'Test Adder', /^Cycling/)]).toStrictEqual([0, 0]);
  });
  it('with an {X} in the cycling cost it is a choice, and X is 0 when {0} is paid', () => {
    const decree = readCard('Test Decree', 'Sorcery', '{X}{X}{G}', 'You gain X life.\nCycling {X}{1}\nWhen you cycle ~, you gain X life.');
    for (const [yes, life] of [[true, 40], [false, 43]] as const) {
      const t = table({ hands: [[decree], []], battlefield: [[rule('You may pay {0} rather than pay the cycling cost of the first card you cycle each turn.')], []] });
      pays(t, 'Test Decree', /^Cycling/, both(say(yes), (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined)));
      expect(t.life(0)).toBe(life);
    }
  });
});

describe('Foretelling (CR 702.143)', () => {
  const omen = (name: string): CardSpec => readCard(name, 'Sorcery', '{5}{U}', 'You gain 3 life.\nForetell {1}{U}');
  it('the first card each turn costs {0}, and a trigger sees it done but nobody sees the card', () => {
    const seer = readCard('Test Seer', 'Creature — Giant', '{U}', 'Whenever you foretell a card, you gain 1 life.', '1/1');
    const t = table({ hands: [[omen('Test Omen'), omen('Test Portent')], []], battlefield: [[seer, rule('The first card you foretell each turn costs {0} to foretell.')], []] });
    expect([pays(t, 'Test Omen', /^Foretell/), pays(t, 'Test Portent', /^Foretell/), t.life(0)]).toStrictEqual([0, 2, 42]);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toMatch(/Test (Omen|Portent)/);
  });
  it("costs less and can be done on another player's turn", () => {
    const early = "Foretelling cards from your hand costs {1} less and can be done on any player's turn.";
    for (const [field, can] of [[[rule(early)], true], [[], false]] as const) {
      const t = table({ hands: [[], [omen('Test Omen')]], battlefield: [[], [...field]] });
      t.d.act(0, { t: 'fix', op: { op: 'setPriority', seat: 1 } });
      const run = (): number => pays(t, 'Test Omen', /^Foretell/, undefined, 1);
      if (can) expect([run(), t.sc.find('Test Omen').zone]).toStrictEqual([1, 'exile']);
      else expect(run).toThrow();
    }
  });
});

describe('Equipping at any time (CR 602.5d)', () => {
  it("on another player's turn, or only in one's own", () => {
    for (const [text, can] of [['You may activate equip abilities any time you could cast an instant.', true], ['During your turn, you may activate equip abilities any time you could cast an instant.', false]] as const) {
      const t = table({ battlefield: [[], [blade, cub('Test Bear'), rule(text)]] });
      t.d.act(0, { t: 'fix', op: { op: 'setPriority', seat: 1 } });
      const run = (): number => pays(t, 'Test Blade', /^Equip/, aimAt(['Test Bear']), 1);
      if (can) expect([run(), t.sc.find('Test Blade').attachedTo]).toStrictEqual([3, { obj: t.sc.id('Test Bear') }]);
      else expect(run).toThrow();
    }
  });
});

describe('What stays by hand', () => {
  it('other costs, other times and amounts that are not one', () => {
    for (const text of ['Echo costs you pay cost {2} less.', 'Dash costs you pay cost {R} less.', 'You may pay {0} rather than pay the equip cost of the second equip ability you activate each turn.', 'You may activate equip abilities any time you could cast a sorcery and a half.', 'Plotting cards from your graveyard costs {2} less.', 'Flashback costs you pay cost {2} less for each card in your hand.'])
      expect(readings(written('Test Odd', 'Enchantment', '{1}', text)), text).not.toContain('understood');
  });
});
