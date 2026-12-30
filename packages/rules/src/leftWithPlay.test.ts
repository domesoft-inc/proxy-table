// What a permanent left the battlefield with (CR 603.10a, 608.2h): the Auras and Equipment attached to it,
// also those that left with it; and a target the game chooses at random (CR 603.3d). Played from invented card text.
import { describe as suite, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './index.js';
import { aimAt, fight, playTable, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec, type Placed } from './testing/scenario.js';

const deck = (tag: string, n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const ghost = written('Test Mourner', 'Enchantment Creature \u{2014} Spirit', '{B}', 'Whenever an enchanted creature dies, draw a card for each Aura you controlled that was attached to it.', { pt: '1/2' });
const tally = written('Test Ink Class', 'Enchantment', '{B}', 'At the beginning of each end step, if a modified creature died under your control this turn, you gain 3 life.');
const smith = written('Test Smith Widow', 'Creature \u{2014} Human', '{B}', 'Whenever a modified creature you control dies, you gain 2 life.', { pt: '1/1' });
const aura = (name: string): CardSpec => written(name, 'Enchantment \u{2014} Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.');
const blade = written('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature gets +1/+0.\nEquip {1}');
const kill = written('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
const wrath = written('Test Sweep', 'Sorcery', '{B}', 'Destroy all creatures and enchantments.');
const on = (card: CardSpec, host: string): Placed => placed(card, { attachedTo: host });

/** Everybody takes the default (or what choose says) until this is so. */
function until(t: PlayTable, done: () => boolean, choose: Chooser = () => undefined): void {
  for (let i = 0; i < 600 && !done(); i++) {
    const state = t.sc.state;
    const seat = waitingOn(state)[0]?.seat;
    if (seat === undefined) return;
    const act = defaultAnswer(state, t.sc.lib, seat);
    if (!act) throw new Error('nothing to do for seat ' + seat);
    const prompt = act.t === 'answer' ? state.pending?.prompts.find((p) => p.id === act.prompt) : undefined;
    if (prompt) t.asked.push(prompt);
    const said = prompt ? choose(prompt, t) : undefined;
    t.d.act(seat, act.t === 'answer' && said ? { ...act, answer: said } : act);
  }
}

suite('what a creature left with', () => {
  it('is asked only of an ability that saw it leave', () => {
    for (const c of [ghost, tally, smith]) expect(new Set(readings(c))).toStrictEqual(new Set(['understood']));
    const no = (text: string): void => { expect(readings(written('Test Odd', 'Creature \u{2014} Bird', '{1}', text, { pt: '1/1' }))).not.toContain('understood'); };
    no('When Test Odd enters, draw a card for each Aura you controlled that was attached to it.');
    no('Whenever a creature dies, you gain 1 life, then draw a card for each Aura you controlled that was attached to it.');
    expect(readings(written('Test Odd', 'Sorcery', '{1}', 'Exile target card from your graveyard chosen at random.'))).not.toContain('understood');
  });

  it('counts your Auras on it, not theirs and not the Equipment', () => {
    const t = playTable({ hands: [[kill], []], libraries: [deck('A'), deck('B')], battlefield: [[ghost, creature('Test Bear', '{1}', 2, 2), on(aura('Test Ribbon'), 'Test Bear'), on(aura('Test Bow'), 'Test Bear'), on(blade, 'Test Bear')], [on(aura('Test Their Lace'), 'Test Bear')]] });
    t.cast(0, 'Test Kill', aimAt(['Test Bear']));
    expect(t.hand(0)).toHaveLength(2);
    expect(t.sc.find('Test Ribbon').zone).toBe('graveyard');
  });

  it('does not see a creature with nothing on it, and sees Auras that leave at the same time', () => {
    const bare = playTable({ hands: [[kill], []], libraries: [deck('A'), deck('B')], battlefield: [[ghost, creature('Test Bear', '{1}', 2, 2), on(blade, 'Test Bear')], []] });
    bare.cast(0, 'Test Kill', aimAt(['Test Bear']));
    expect(bare.hand(0)).toHaveLength(0);
    const all = playTable({ hands: [[wrath], []], libraries: [deck('A'), deck('B')], battlefield: [[ghost, on(aura('Test Ribbon'), 'Test Their Bear')], [creature('Test Their Bear', '{1}', 2, 2)]] });
    all.cast(0, 'Test Sweep');
    expect(all.hand(0)).toHaveLength(1);
  });

  it('"modified" of one that died: by an Equipment, a counter or an Aura of its controller, not another player\'s Aura', () => {
    const gained = (host: CardSpec | Placed, mine: Placed[], theirs: Placed[]): number[] => {
      const t = playTable({ hands: [[kill], []], libraries: [deck('A'), deck('B')], battlefield: [[tally, smith, host, ...mine], theirs] });
      t.cast(0, 'Test Kill', aimAt(['Test Bear']));
      const now = t.life(0);
      until(t, () => t.sc.state.turn.active === 1);
      return [now, t.life(0)];
    };
    const bear = creature('Test Bear', '{1}', 2, 2);
    expect(gained(bear, [on(blade, 'Test Bear')], [])).toStrictEqual([42, 45]);
    expect(gained(bear, [on(aura('Test Ribbon'), 'Test Bear')], [])).toStrictEqual([42, 45]);
    expect(gained(placed(bear, { counters: { '-1/-1': 1 } }), [], [])).toStrictEqual([42, 45]);
    expect(gained(bear, [], [on(aura('Test Ribbon'), 'Test Bear')])).toStrictEqual([40, 40]);
    expect(gained(bear, [], [])).toStrictEqual([40, 40]);
  });
});

suite('a target chosen at random, cast at the next upkeep', () => {
  const pack = written('Test Kid Team', 'Creature \u{2014} Human Hero', '{4}', 'Whenever Test Kid Team deals combat damage to a player, exile target instant or sorcery card from your graveyard chosen at random. At the beginning of your next upkeep, you may cast that card without paying its mana cost. If that spell would be put into your graveyard, exile it instead.', { pt: '3/3' });
  const gain = (name: string, n: number): CardSpec => written(name, 'Sorcery', '{6}', 'You gain ' + n + ' life.');
  it('nobody is asked which; it is cast then, and exiled afterwards', () => {
    expect(new Set(readings(pack))).toStrictEqual(new Set(['understood']));
    const seen = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const t = playTable({ seed, libraries: [deck('A'), deck('B')], battlefield: [[pack], []], graveyards: [[gain('Test Psalm', 5), gain('Test Hymn', 7), creature('Test Dead Ox', '{1}', 1, 1)], []] });
      fight(t, [['Test Kid Team', 1]]);
      expect(t.asked.some((p) => p.body.k === 'targets')).toBe(false);
      const [name] = t.names(t.sc.state.zones.exile);
      expect(['Test Psalm', 'Test Hymn']).toContain(name);
      seen.add(name as string);
      until(t, () => t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'draw', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      expect(t.life(0)).toBe(name === 'Test Psalm' ? 45 : 47);
      expect(t.sc.find(name as string).zone).toBe('exile');
    }
    expect(seen.size).toBe(2);
  });
});
