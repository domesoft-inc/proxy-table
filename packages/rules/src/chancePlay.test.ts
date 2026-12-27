// Dice, coins flipped several times, random picks, values chosen on resolution, divided amounts
// and keyword counters (CR 705, 706, 701.9b, 700.2, 608.2d, 601.2d, 122.1b), played from invented
// card text. Every random number comes from the generator in the state (the same seed plays the
// same game), and every roll, flip and random pick is an event everyone gets.
import { describe as suite, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { defaultAnswer } from './engine.js';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { visibleTo } from './events.js';
import { describe as line } from './log.js';
import type { Answer, Prompt } from './prompts.js';
import { setKeywords } from './testing/harness.js';
import { aimAt, both, fight, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.length, name).toBeGreaterThan(0);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const deck = (tag: string, n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const rolls = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
const lines = (t: PlayTable, events: readonly GameEvent[]): string[] =>
  events.map((e) => line(t.sc.state, t.sc.lib, e, [])).filter((l): l is string => l !== null);
const keywords = (t: PlayTable, name: string): string[] => [...chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords].sort();
const number = (n: number): Chooser => (prompt) => (prompt.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
const word = (w: string): Chooser => (prompt) => (prompt.body.k === 'chooseType' ? { k: 'chooseType', type: w } : undefined);
const shares = (...amounts: number[]): Chooser => (prompt) => (prompt.body.k === 'divide' ? { k: 'divide', amounts } : undefined);
const x = (n: number): Chooser => (prompt) => (prompt.body.k === 'x' ? { k: 'x', x: n } : undefined);
const SEEDS = Array.from({ length: 24 }, (_x, i) => i + 1);
const bear = (name: string, toughness = 2): CardSpec => creature(name, '{1}{G}', 2, toughness);

suite('rolling a die (CR 706)', () => {
  const judge = read('Test Dice Judge', 'Creature \u{2014} Human', '{2}{W}', '{1}, {T}: Roll a d6: Destroy target nonland permanent with mana value less than or equal to the result.', '2/2');
  const relic = creature('Test Relic Beast', '{3}', 3, 3);

  it('the target is chosen first; the roll is logged for everyone and decides whether it is destroyed', () => {
    const seen = new Set<boolean>();
    for (const seed of SEEDS) {
      const t = playTable({ seed, battlefield: [[judge], [relic]] });
      const events = t.activate(0, 'Test Dice Judge', 0, aimAt(['Test Relic Beast']));
      const [result, ...more] = rolls(events);
      expect(more).toStrictEqual([]);
      expect(result).toBeGreaterThanOrEqual(1);
      expect(result).toBeLessThanOrEqual(6);
      const roll = events.find((e) => e.e.k === 'roll') as GameEvent;
      expect([0, 1, null].map((seat) => visibleTo(roll, seat))).toStrictEqual([true, true, true]);
      expect(lines(t, events)).toContain('Seat 1 rolls a d6: ' + result + '.');
      const destroyed = t.sc.find('Test Relic Beast').zone === 'graveyard';
      expect(destroyed).toBe((result as number) >= 3);
      seen.add(destroyed);
    }
    expect([...seen].sort()).toStrictEqual([false, true]);
  });

  it('the same seed rolls the same number', () => {
    const once = (): number[] => {
      const t = playTable({ seed: 7, battlefield: [[judge], [relic]] });
      return rolls(t.activate(0, 'Test Dice Judge', 0, aimAt(['Test Relic Beast'])));
    };
    expect(once()).toStrictEqual(once());
  });

  const blade = read('Test Gambler Blade', 'Artifact \u{2014} Equipment', '{2}',
    'Equipped creature gets +1/+1.\nWhenever equipped creature attacks, roll a d20:\n1-9 | Equipped creature gets +1/+0 until end of turn.\n10-19 | Equipped creature gets +2/+0 and gains trample until end of turn.\n20 | You draw three cards.\nEquip {1}');

  it('a results table is part of the ability that rolls: one row applies (CR 706.3)', () => {
    expect(blade.extra.map((a) => a.kind)).toStrictEqual(['static', 'triggered', 'keyword']);
    const seen = new Set<number>();
    for (const seed of [...SEEDS, ...SEEDS.map((s) => s + 100), ...SEEDS.map((s) => s + 200)]) {
      const t = playTable({ seed, battlefield: [[bear('Test Duelist'), placed(blade, { attachedTo: 'Test Duelist' })], []], libraries: [deck('A'), deck('B')] });
      const before = t.hand(0).length;
      const events = fight(t, [['Test Duelist', 1]]);
      const [result] = rolls(events);
      expect(result).toBeGreaterThanOrEqual(1);
      expect(result).toBeLessThanOrEqual(20);
      const row = (result as number) <= 9 ? 0 : (result as number) <= 19 ? 1 : 2;
      seen.add(row);
      // 2 printed + 1 from the Equipment, + the row; the damage was dealt in this combat.
      expect(40 - t.life(1)).toBe([4, 5, 3][row]);
      expect(t.hand(0).length - before).toBe(row === 2 ? 3 : 0);
      expect(keywords(t, 'Test Duelist').includes('trample')).toBe(row === 1);
    }
    expect([...seen].sort()).toStrictEqual([0, 1, 2]);
  });

  it('rows that leave the die or meet another row are not read', () => {
    for (const rowsText of ['1-9 | Draw a card.\n9-20 | You gain 1 life.', '1-9 | Draw a card.\n10-21 | You gain 1 life.', '1-9 | Draw a card.\n10-20 | Do the thing nobody can read.']) {
      const card = written('Test Bad Table', 'Artifact', '{2}', '{T}: Roll a d20:\n' + rowsText);
      expect(card.extra.every((a) => a.conf === 'understood' && isAutomatic(a)), rowsText).toBe(false);
    }
  });

  it('"the result" with no roll before it in the same effect stays unread', () => {
    const card = written('Test Echo', 'Sorcery', '{B}', 'You lose life equal to the result.');
    expect(card.extra.map((a) => a.kind)).toStrictEqual(['unread']);
  });
});

suite('a number chosen on resolution, then a roll (CR 608.2d, 706)', () => {
  const wheel = read('Test Wheel Master', 'Legendary Planeswalker \u{2014} Wheel', '{3}{R}', '+1: You gain 1 life.\n\u{2212}2: Choose a number from 1 to 6, then roll a d6. If the result equals the chosen number, you draw three cards. Otherwise, you lose life equal to the result.');

  it('the number is asked for in its range and announced; the roll decides', () => {
    const seen = new Set<boolean>();
    for (const seed of [...SEEDS, ...SEEDS.map((s) => s + 50)]) {
      const t = playTable({ seed, battlefield: [[placed(wheel, { counters: { loyalty: 4 } })], []], libraries: [deck('A'), deck('B')] });
      const before = t.hand(0).length;
      const events = t.activate(0, 'Test Wheel Master', 1, number(4));
      const asked = t.asked.find((p) => p.body.k === 'chooseNumber') as Prompt;
      expect(asked.body).toMatchObject({ k: 'chooseNumber', min: 1, max: 6 });
      expect(lines(t, events)).toContain('Seat 1 chooses 4.');
      const [result] = rolls(events) as [number];
      // The choice comes before the roll.
      expect(events.findIndex((e) => e.e.k === 'choice')).toBeLessThan(events.findIndex((e) => e.e.k === 'roll'));
      if (result === 4) { expect(t.hand(0).length - before).toBe(3); expect(t.life(0)).toBe(40); }
      else { expect(t.hand(0).length).toBe(before); expect(t.life(0)).toBe(40 - result); }
      seen.add(result === 4);
    }
    expect([...seen].sort()).toStrictEqual([false, true]);
  });

  it('a number outside the range is refused', () => {
    const t = playTable({ battlefield: [[placed(wheel, { counters: { loyalty: 4 } })], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Wheel Master'), ability: 1 });
    for (let i = 0; i < 10 && t.sc.state.pending?.prompts[0]?.body.k !== 'chooseNumber'; i++) t.d.pass(t.sc.state.turn.priority ?? 0);
    const prompt = t.sc.state.pending?.prompts[0] as Prompt;
    expect(prompt.body.k).toBe('chooseNumber');
    expect(typeof t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseNumber', n: 7 } })).toBe('string');
  });
});

suite('"that much" after a roll or a chosen number is that number', () => {
  it('the number said last', () => {
    const cannon = read('Test Loose Cannon', 'Sorcery', '{R}', 'Roll a d6. If the result is 4 or less, Test Loose Cannon deals that much damage to you.');
    for (const seed of SEEDS.slice(0, 8)) {
      const t = playTable({ seed, hands: [[cannon], []] });
      const [result] = rolls(t.cast(0, 'Test Loose Cannon')) as [number];
      expect(t.life(0)).toBe(result <= 4 ? 40 - result : 40);
    }
    const seven = read('Test About Seven', 'Sorcery', '{R}', 'Choose a number between 6 and 8. Test About Seven deals that much damage to target player.');
    const t = playTable({ hands: [[seven], []] });
    t.cast(0, 'Test About Seven', both(aimAt([1]), number(7)));
    expect(t.life(1)).toBe(33);
  });
});

suite('flipping a coin several times (CR 705)', () => {
  const bounce = read('Test Double Toss', 'Instant', '{R}', 'Flip a coin 2 times. Test Double Toss deals 2 damage to any target for each flip you won.');

  it('each flip is its own event, and the damage counts the flips won', () => {
    const seen = new Set<number>();
    for (const seed of SEEDS) {
      const t = playTable({ seed, hands: [[bounce], []] });
      const events = t.cast(0, 'Test Double Toss', aimAt([1]));
      const coins = events.flatMap((e) => (e.e.k === 'coin' ? [e.e] : []));
      expect(coins).toHaveLength(2);
      const won = coins.filter((c) => c.won).length;
      expect(t.life(1)).toBe(40 - 2 * won);
      seen.add(won);
    }
    expect([...seen].sort()).toStrictEqual([0, 1, 2]);
  });
});

suite('a mode chosen at random (CR 700.2)', () => {
  const table = read('Test Mixing Table', 'Artifact', '{2}',
    'Whenever you cast an instant or sorcery spell, choose one at random \u{2014}\n\u{2022} You gain 2 life.\n\u{2022} Test Mixing Table deals 2 damage to each opponent.\n\u{2022} Target creature gets -1/-1 until end of turn.');
  const spark = read('Test Spark', 'Instant', '{R}', 'You draw a card.');

  it('nobody is asked which; the pick is logged with its words before the trigger resolves', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const t = playTable({ seed, battlefield: [[table], [bear('Test Target Bear')]], hands: [[spark], []], libraries: [deck('A'), deck('B')] });
      const events = t.cast(0, 'Test Spark');
      expect(t.asked.filter((p) => p.body.k === 'modes')).toStrictEqual([]);
      const picks = events.flatMap((e) => (e.e.k === 'random' && e.e.what === 'mode' ? [e.e] : []));
      expect(picks).toHaveLength(1);
      const text = picks[0]?.text ?? '';
      seen.add(text);
      expect(lines(t, events).some((l) => l.includes('at random') && l.includes(text))).toBe(true);
      expect(t.life(0)).toBe(text.startsWith('You gain') ? 42 : 40);
      expect(t.life(1)).toBe(text.includes('deals 2 damage') ? 38 : 40);
      expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Target Bear')).power).toBe(text.startsWith('Target creature') ? 1 : 2);
    }
    expect(seen.size).toBe(3);
  });

  it('a mode whose target does not exist is not among the picks (CR 700.2a)', () => {
    for (const seed of SEEDS) {
      const t = playTable({ seed, battlefield: [[table], []], hands: [[spark], []], libraries: [deck('A'), deck('B')] });
      const events = t.cast(0, 'Test Spark');
      const picks = events.flatMap((e) => (e.e.k === 'random' && e.e.what === 'mode' ? [e.e.text ?? ''] : []));
      expect(picks).toHaveLength(1);
      expect(picks[0]?.startsWith('Target creature')).toBe(false);
    }
  });
});

suite('discarding at random (CR 701.9b)', () => {
  const imp = read('Test Pickpocket Imp', 'Creature \u{2014} Imp', '{1}{B}', '{T}: Target player discards a card at random.', '1/1');
  const cards = ['Test Card One', 'Test Card Two', 'Test Card Three', 'Test Card Four'].map((n) => creature(n, '{1}', 1, 1));

  it('the player is not asked; the generator picks, and the pick differs with the seed', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const t = playTable({ seed, battlefield: [[imp], []], hands: [[], cards] });
      const events = t.activate(0, 'Test Pickpocket Imp', 0, aimAt([1]));
      expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toStrictEqual([]);
      expect(t.hand(1)).toHaveLength(3);
      const gone = t.names(t.sc.state.zones.graveyard[1] ?? []);
      expect(gone).toHaveLength(1);
      seen.add(gone[0] as string);
      expect(lines(t, events)).toContain('Seat 2 discards a card at random.');
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('the rest of the hand stays hidden: no event tells another seat what was not discarded', () => {
    const t = playTable({ seed: 3, battlefield: [[imp], []], hands: [[], cards] });
    const events = t.activate(0, 'Test Pickpocket Imp', 0, aimAt([1]));
    const kept = t.names(t.hand(1));
    expect(kept).toHaveLength(3);
    const forOthers = JSON.stringify(events.filter((e) => visibleTo(e, 0)).map((e) => line(t.sc.state, t.sc.lib, e, []))) + JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0));
    for (const name of kept) expect(forOthers).not.toContain(name);
  });

  it('with an empty hand nothing happens', () => {
    const t = playTable({ battlefield: [[imp], []] });
    const events = t.activate(0, 'Test Pickpocket Imp', 0, aimAt([1]));
    expect(events.some((e) => e.e.k === 'random')).toBe(false);
  });
});

suite('a word chosen on resolution (CR 608.2d, 111.10)', () => {
  const forge = read('Test Trinket Forge', 'Artifact', '{2}', '{T}, Sacrifice a Blood, Food, or Treasure token: Choose Blood, Food, or Treasure. Create a token of the chosen type.');
  const maker = read('Test Snack Maker', 'Sorcery', '{G}', 'Create a Food token.');

  it('any of the listed tokens pays the cost, and the token made is the one chosen', () => {
    const t = playTable({ battlefield: [[forge], []], hands: [[maker], []] });
    expect(JSON.stringify(t.sc.state.objects).includes('Food')).toBe(false);
    t.cast(0, 'Test Snack Maker');
    expect(t.sc.all('Food', { zone: 'battlefield' })).toHaveLength(1);
    const events = t.activate(0, 'Test Trinket Forge', 0, word('Treasure'));
    const asked = t.asked.find((p) => p.body.k === 'chooseType') as Prompt;
    expect(asked.body).toMatchObject({ k: 'chooseType', options: ['Blood', 'Food', 'Treasure'], free: false });
    expect(lines(t, events)).toContain('Seat 1 chooses Treasure.');
    expect(t.sc.all('Food', { zone: 'battlefield' })).toHaveLength(0);
    expect(t.sc.all('Treasure', { zone: 'battlefield' })).toHaveLength(1);
    expect(t.sc.all('Blood', { zone: 'battlefield' })).toHaveLength(0);
  });

  it('with none of them to sacrifice the cost cannot be paid', () => {
    const t = playTable({ battlefield: [[forge, bear('Test Bystander')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Trinket Forge'), ability: 0 });
    // Nothing pays the cost (a creature is not one of the tokens): no plan is proposed, and the way on is to take the activation back.
    expect(t.sc.state.pending?.prompts[0]?.body).toMatchObject({ k: 'pay', plan: null });
    const back = defaultAnswer(t.sc.state, t.sc.lib, 0);
    expect(back?.t).not.toBe('answer');
    if (back) t.d.act(0, back);
    expect(t.sc.state.zones.stack).toHaveLength(0);
    expect(t.sc.find('Test Trinket Forge').status.tapped).toBe(false);
    expect(t.sc.find('Test Bystander').zone).toBe('battlefield');
    expect(t.sc.all('Treasure')).toHaveLength(0);
  });
});

suite('"your choice of" a keyword (CR 608.2d)', () => {
  const coach = read('Test Coach', 'Artifact', '{2}', '{2}, {T}: Target creature you control gains your choice of flying, vigilance, or lifelink until end of turn.');

  it('one of the three, chosen as the ability resolves and announced', () => {
    const t = playTable({ battlefield: [[coach, bear('Test Rookie')], []] });
    const events = t.activate(0, 'Test Coach', 0, both(aimAt(['Test Rookie']), word('vigilance')));
    expect(keywords(t, 'Test Rookie')).toStrictEqual(['vigilance']);
    expect(lines(t, events)).toContain('Seat 1 chooses vigilance.');
    expect((t.asked.find((p) => p.body.k === 'chooseType') as Prompt).body).toMatchObject({ options: ['flying', 'vigilance', 'lifelink'], free: false });
  });

  it('the default is the first, and an ability not on the list is refused', () => {
    const t = playTable({ battlefield: [[coach, bear('Test Rookie')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Coach'), ability: 0 });
    for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'chooseType'; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p?.body.k === 'targets') t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Rookie') }]] } });
      else if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default as Answer });
      else t.d.pass(t.sc.state.turn.priority ?? 0);
    }
    const prompt = t.sc.state.pending?.prompts[0] as Prompt;
    expect(typeof t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseType', type: 'trample' } })).toBe('string');
    t.settle();
    expect(keywords(t, 'Test Rookie')).toStrictEqual(['flying']);
  });
});

suite('keyword counters (CR 122.1b, 613.1f)', () => {
  const giant = read('Test Tall Prospect', 'Creature \u{2014} Giant', '{2}{W}', '{2}: Put a +1/+1 counter and your choice of a flying, lifelink, or indestructible counter on Test Tall Prospect.', '2/2');
  const mark = read('Test Swift Mark', 'Sorcery', '{W}', 'Put a first strike counter on target creature.');

  it('the counter chosen is put on it with the +1/+1 counter, and gives its keyword', () => {
    const t = playTable({ battlefield: [[giant], []] });
    const events = t.activate(0, 'Test Tall Prospect', 0, word('lifelink'));
    expect(t.sc.find('Test Tall Prospect').counters).toStrictEqual({ '+1/+1': 1, lifelink: 1 });
    expect(keywords(t, 'Test Tall Prospect')).toStrictEqual(['lifelink']);
    expect(lines(t, events)).toContain('Seat 1 chooses a lifelink counter.');
    t.activate(0, 'Test Tall Prospect', 0, word('flying'));
    t.activate(0, 'Test Tall Prospect', 0, word('lifelink'));
    expect(t.sc.find('Test Tall Prospect').counters).toStrictEqual({ '+1/+1': 3, lifelink: 2, flying: 1 });
    // Two lifelink counters are still one lifelink.
    expect(keywords(t, 'Test Tall Prospect')).toStrictEqual(['flying', 'lifelink']);
  });

  it('a first strike counter gives first strike; an ordinary counter by another name gives nothing', () => {
    const t = playTable({ battlefield: [[placed(bear('Test Recruit'), { counters: { charge: 2 } })], []], hands: [[mark], []] });
    expect(keywords(t, 'Test Recruit')).toStrictEqual([]);
    t.cast(0, 'Test Swift Mark', aimAt(['Test Recruit']));
    expect(t.sc.find('Test Recruit').counters).toMatchObject({ 'first strike': 1 });
    expect(keywords(t, 'Test Recruit')).toStrictEqual(['firstStrike']);
  });

  it('an effect that removes all abilities takes the keyword away; the counter stays', () => {
    const t = playTable({ battlefield: [[placed(bear('Test Recruit'), { counters: { flying: 1 } })], []] });
    expect(keywords(t, 'Test Recruit')).toStrictEqual(['flying']);
    // An effect that removes all abilities (given as data: the reader has no wording for it).
    setKeywords(t.sc.state, t.sc.id('Test Recruit'), []);
    expect(keywords(t, 'Test Recruit')).toStrictEqual([]);
    expect(t.sc.find('Test Recruit').counters).toStrictEqual({ flying: 1 });
  });
});

suite('divided damage (CR 601.2d)', () => {
  const volley = read('Test Split Volley', 'Sorcery', '{X}{R}', 'Test Split Volley deals X damage divided as you choose among up to two targets.');
  const rain = read('Test Ember Rain', 'Instant', '{2}{R}', 'Test Ember Rain deals 5 damage divided as you choose among any number of targets.');
  const three = () => [bear('Test Bear One', 3), bear('Test Bear Two', 3), bear('Test Bear Three', 3)];

  it('the division is asked for as the spell is cast, each target at least 1, and is announced', () => {
    const t = playTable({ hands: [[volley], []], battlefield: [[], three()] });
    const id = t.put(0, 'Test Split Volley', both(x(5), aimAt(['Test Bear One', 1]), shares(3, 2)));
    const asked = t.sc.state.objects[id]?.stack?.division;
    expect(asked).toStrictEqual([3, 2]);
    const divided = t.sc.state.events.filter((e) => e.e.k === 'divided');
    expect(divided).toHaveLength(1);
    expect(line(t.sc.state, t.sc.lib, divided[0] as GameEvent, [])).toBe('Test Split Volley is divided: 3 to Seat 2\'s Test Bear One, 2 to Seat 2.');
    t.settle();
    expect(t.sc.find('Test Bear One').zone).toBe('graveyard');
    expect(t.life(1)).toBe(38);
  });

  it('the prompt asks for at least 1 each, and an answer that gives a target nothing or does not add up is refused', () => {
    const t = playTable({ hands: [[rain], []], battlefield: [[], three()] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Ember Rain'), face: 'front' });
    let prompt = t.sc.state.pending?.prompts[0] as Prompt;
    for (let i = 0; i < 10 && prompt.body.k !== 'divide'; i++) {
      const answer: Answer = prompt.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear One') }, { obj: t.sc.id('Test Bear Two') }, { player: 1 }]] } : (prompt.default as Answer);
      t.d.act(0, { t: 'answer', prompt: prompt.id, answer });
      prompt = t.sc.state.pending?.prompts[0] as Prompt;
    }
    expect(prompt.body).toMatchObject({ k: 'divide', total: 5, min: 1 });
    expect(typeof t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'divide', amounts: [5, 0, 0] } })).toBe('string');
    expect(typeof t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'divide', amounts: [2, 2, 2] } })).toBe('string');
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'divide', amounts: [3, 1, 1] } });
    t.settle();
    expect(t.sc.find('Test Bear One').zone).toBe('graveyard');
    expect(t.sc.find('Test Bear Two').damage).toBe(1);
    expect(t.life(1)).toBe(39);
  });

  it('no more targets than there is damage to give each 1 (CR 601.2d)', () => {
    const t = playTable({ hands: [[volley], []], battlefield: [[], three()] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Split Volley'), face: 'front' });
    let prompt = t.sc.state.pending?.prompts[0] as Prompt;
    for (let i = 0; i < 10 && prompt.body.k !== 'targets'; i++) {
      t.d.act(0, { t: 'answer', prompt: prompt.id, answer: prompt.body.k === 'x' ? { k: 'x', x: 1 } : (prompt.default as Answer) });
      prompt = t.sc.state.pending?.prompts[0] as Prompt;
    }
    expect(prompt.body.k).toBe('targets');
    expect(typeof t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear One') }, { player: 1 }]] } })).toBe('string');
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ player: 1 }]] } });
    // One target: it takes all of it and nobody is asked to divide.
    t.settle();
    expect(t.asked.filter((p) => p.body.k === 'divide')).toStrictEqual([]);
    expect(t.life(1)).toBe(39);
  });

  it('a target that became illegal gets nothing, and its share is not given to the others (CR 608.2b)', () => {
    const away = read('Test Step Away', 'Instant', '{U}', "Return target creature to its owner's hand.");
    const t = playTable({ hands: [[rain], [away]], battlefield: [[], three()] });
    t.put(0, 'Test Ember Rain', both(aimAt(['Test Bear One', 'Test Bear Two']), shares(3, 2)));
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Step Away'), face: 'front' });
    for (let i = 0; i < 10 && t.sc.state.pending; i++) {
      const p = t.sc.state.pending.prompts[0] as Prompt;
      t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear One') }]] } : (p.default as Answer) });
    }
    t.settle();
    expect(t.sc.find('Test Bear One').zone).toBe('hand');
    expect(t.sc.find('Test Bear Two').damage).toBe(2);
    expect(t.life(1)).toBe(40);
  });

  const archer = read('Test Twin Archer', 'Creature \u{2014} Elf Archer', '{2}{G}', 'When Test Twin Archer enters, it deals 3 damage divided as you choose among one or two targets.', '2/2');
  it('a triggered ability is divided as it is put on the stack', () => {
    const t = playTable({ hands: [[archer], []], battlefield: [[], three()] });
    const events = t.cast(0, 'Test Twin Archer', both(aimAt(['Test Bear One', 1]), shares(1, 2)));
    expect(t.asked.filter((p) => p.body.k === 'divide')).toHaveLength(1);
    expect(events.filter((e) => e.e.k === 'divided')).toHaveLength(1);
    // Asked before the ability resolved: the division is announced before anyone could respond.
    expect(events.findIndex((e) => e.e.k === 'divided')).toBeLessThan(events.findIndex((e) => e.e.k === 'damage'));
    expect(t.sc.find('Test Bear One').damage).toBe(1);
    expect(t.life(1)).toBe(38);
  });

  const pair = read('Test Even Archer', 'Creature \u{2014} Elf Archer', '{2}{G}', 'When Test Even Archer enters, it deals 2 damage divided as you choose among one or two targets.', '2/2');
  it('as many targets as damage: 1 each, with nothing to ask', () => {
    const t = playTable({ hands: [[pair], []], battlefield: [[], three()] });
    const events = t.cast(0, 'Test Even Archer', aimAt(['Test Bear One', 1]));
    expect(t.asked.filter((p) => p.body.k === 'divide')).toStrictEqual([]);
    expect(events.filter((e) => e.e.k === 'divided')).toHaveLength(1);
    expect(t.sc.find('Test Bear One').damage).toBe(1);
    expect(t.life(1)).toBe(39);
  });

  const gift = read('Test Shared Growth', 'Sorcery', '{1}{G}', 'Distribute three +1/+1 counters among one, two, or three target creatures.');
  it('counters are distributed the same way', () => {
    const t = playTable({ hands: [[gift], []], battlefield: [three(), []] });
    t.cast(0, 'Test Shared Growth', both(aimAt(['Test Bear One', 'Test Bear Three']), shares(1, 2)));
    expect(t.sc.find('Test Bear One').counters).toStrictEqual({ '+1/+1': 1 });
    expect(t.sc.find('Test Bear Two').counters).toStrictEqual({});
    expect(t.sc.find('Test Bear Three').counters).toStrictEqual({ '+1/+1': 2 });
  });

  it('beside another target, in either order, each instruction keeps its own (CR 601.2c-d)', () => {
    const justice = read('Test Stern Verdict', 'Instant', '{2}{R}{W}', 'Test Stern Verdict deals 4 damage divided as you choose among any number of target creatures. Target opponent gains 4 life.');
    const a = playTable({ hands: [[justice], []], battlefield: [[], three()] });
    a.cast(0, 'Test Stern Verdict', both(aimAt(['Test Bear Two', 'Test Bear Three'], [1]), shares(1, 3)));
    expect([a.sc.find('Test Bear Two').damage, a.sc.find('Test Bear Three').zone, a.life(1)]).toStrictEqual([1, 'graveyard', 44]);
    const mercy = read('Test Stern Mercy', 'Instant', '{2}{R}{W}', 'Target opponent gains 4 life. Test Stern Mercy deals 4 damage divided as you choose among any number of target creatures.');
    const b = playTable({ hands: [[mercy], []], battlefield: [[], three()] });
    b.cast(0, 'Test Stern Mercy', both(aimAt([1], ['Test Bear Two', 'Test Bear Three']), shares(1, 3)));
    expect([b.sc.find('Test Bear Two').damage, b.sc.find('Test Bear Three').zone, b.life(1)]).toStrictEqual([1, 'graveyard', 44]);
  });

  it('as one mode of several: asked only when that mode is chosen', () => {
    const charm = read('Test Split Charm', 'Instant', '{1}{G}', 'Choose one \u{2014}\n\u{2022} You gain 3 life.\n\u{2022} Distribute two +1/+1 counters among one or two target creatures.');
    const modes = (...chosen: number[]): Chooser => (prompt) => (prompt.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);
    const a = playTable({ hands: [[charm], []], battlefield: [three(), []] });
    a.cast(0, 'Test Split Charm', both(modes(1), aimAt(['Test Bear One', 'Test Bear Two'])));
    expect([a.sc.find('Test Bear One').counters, a.sc.find('Test Bear Two').counters, a.life(0)]).toStrictEqual([{ '+1/+1': 1 }, { '+1/+1': 1 }, 40]);
    const b = playTable({ hands: [[charm], []], battlefield: [three(), []] });
    const events = b.cast(0, 'Test Split Charm', modes(0));
    expect(events.some((e) => e.e.k === 'divided')).toBe(false);
    expect(b.life(0)).toBe(43);
  });

  it('an amount that is not known as the targets are chosen stays unread', () => {
    const card = written('Test Late Count', 'Sorcery', '{R}', 'Test Late Count deals damage equal to the number of cards in your hand divided as you choose among any number of targets.');
    expect(card.extra.every((a) => a.conf === 'understood' && isAutomatic(a))).toBe(false);
  });
});
