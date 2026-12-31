// "You may choose new targets for target spell" (CR 115.7d), copies of an ability from a kind of source
// (CR 113.7a, 707.10), and spells another player may copy in turn, played through the engine.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const no: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined);
/** Answers a question about targets with this title only. */
const titled = (title: string, ...to: (string | number)[]): Chooser => (p, t) => (p.title === title ? aimAt([...to] as (string | 0 | 1)[])(p, t) : undefined);
const NEW = 'choosing new targets';
const COPY = 'choosing new targets for a copy';
/** Aims at an ability or a spell on the stack by its id. */
const on = (id: string): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined);
/** Activates without resolving; the id of the ability on the stack. */
const begin = (t: PlayTable, seat: 0 | 1, name: string, choose: Chooser): string => {
  t.d.act(seat, { t: 'activate', obj: t.sc.id(name), ability: 0 });
  for (let i = 0; t.sc.state.pending && i < 9; i++) {
    const p = t.sc.state.pending.prompts[0]!;
    t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: choose(p, t) ?? p.default });
  }
  return t.sc.state.zones.stack.at(-1) as string;
};
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as { extra: Parameters<typeof isAutomatic>[0][] }).extra.every(isAutomatic);

describe('new targets for a spell or ability', () => {
  const swerve = readCard('Test Swerve', 'Instant', '{U}', 'You may choose new targets for target spell or ability.');
  const jab = readCard('Test Jab', 'Instant', '{R}', 'Test Jab deals 3 damage to target player.');
  const table = (): PlayTable => playTable({ hands: [[swerve], [jab]], battlefield: [[], [placed(readCard('Test Rod', 'Artifact', '{1}', '{0}: Test Rod deals 2 damage to target player.'), {})]] });

  it('whoever cast it chooses, for a spell of another player', () => {
    const t = table();
    t.d.pass(0);
    t.put(1, 'Test Jab', aimAt([0]));
    t.d.pass(1);
    t.put(0, 'Test Swerve', aimAt(['Test Jab']));
    t.settle(titled(NEW, 1));
    const asked = t.asked.find((p) => p.title === NEW);
    expect(asked?.seat).toBe(0);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 37]);
  });
  it('left alone it keeps its target, and becomes the target of nothing again', () => {
    const t = table();
    t.d.pass(0);
    t.put(1, 'Test Jab', aimAt([0]));
    t.d.pass(1);
    t.put(0, 'Test Swerve', aimAt(['Test Jab']));
    const before = t.sc.state.events.filter((e) => e.e.k === 'target').length;
    t.settle(titled(NEW, 0));
    expect(t.sc.state.events.filter((e) => e.e.k === 'target').length).toBe(before);
    expect([t.life(0), t.life(1)]).toStrictEqual([37, 40]);
  });
  it('an ability too', () => {
    const t = table();
    t.d.pass(0);
    const id = begin(t, 1, 'Test Rod', aimAt([0]));
    t.d.pass(1);
    t.put(0, 'Test Swerve', on(id));
    t.settle(titled(NEW, 1));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });
  it('after control of the spell is gained, "it" is that spell (CR 608.2c)', () => {
    const take = readCard('Test Take', 'Instant', '{U}', 'Gain control of target spell. You may choose new targets for it.');
    const t = playTable({ hands: [[take], [readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target opponent.')]] });
    t.d.pass(0);
    t.put(1, 'Test Bolt', aimAt([0]));
    t.d.pass(1);
    t.put(0, 'Test Take', aimAt(['Test Bolt']));
    // The old target is no opponent of its new controller: only legal ones are offered besides it.
    t.settle(both(yes, titled(NEW, 1)));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 37]);
  });
  it('a creature spell taken so enters under its new controller', () => {
    const take = readCard('Test Take', 'Instant', '{U}', 'Gain control of target spell. You may choose new targets for it.');
    const t = playTable({ hands: [[creature('Test Ox', '{1}', 2, 2)], [take]] });
    t.put(0, 'Test Ox');
    t.d.pass(0);
    t.put(1, 'Test Take', aimAt(['Test Ox']));
    t.settle();
    const ox = t.sc.find('Test Ox');
    expect([ox.zone, ox.controller, ox.owner]).toStrictEqual(['battlefield', 1, 0]);
    expect(t.asked.some((p) => p.title === NEW)).toBe(false);
  });
  it('one target is changed and another that is gone stays: each on its own (CR 115.7d)', () => {
    const t = playTable({ hands: [[swerve, readCard('Test Zap', 'Instant', '{R}', 'Destroy target creature.')], [readCard('Test Fork', 'Instant', '{R}', 'Test Fork deals 2 damage to target creature and 1 damage to target player.')]],
      battlefield: [[placed(creature('Test Ox', '{1}', 3, 3), {}), placed(creature('Test Yak', '{1}', 3, 3), {})], []] });
    t.d.pass(0);
    t.put(1, 'Test Fork', aimAt(['Test Ox'], [0]));
    t.d.pass(1);
    t.put(0, 'Test Swerve', aimAt(['Test Fork']));
    t.put(0, 'Test Zap', aimAt(['Test Ox']));
    const ox = t.sc.id('Test Ox');
    t.settle((p) => (p.title === NEW ? { k: 'targets', chosen: [[{ obj: ox }], [{ player: 1 }]] } : undefined));
    expect([t.life(0), t.life(1), t.sc.find('Test Yak').damage]).toStrictEqual([40, 39, 0]);
  });
  it('is said in words, and other wordings are not taken for it', () => {
    expect(explainAbility((swerve as { extra: Parameters<typeof explainAbility>[0][] }).extra[0]!)).toMatch(/You may choose new targets for target spell or ability/);
    expect(reads('Instant', 'You may choose new targets for target creature.')).toBe(false);
    expect(reads('Instant', 'You may choose new targets for two target spells.')).toBe(false);
    expect(reads('Instant', 'Draw a card. They may choose new targets for the copy.')).toBe(false);
  });
});

describe('copy an ability from a kind of source', () => {
  const rod = readCard('Test Rod', 'Artifact', '{1}', '{0}: Test Rod deals 2 damage to target player.');
  const elk = readCard('Test Elk', 'Creature — Elk', '{1}', '{0}: You gain 3 life.', '1/1');
  const smith = (of: string) => readCard('Test Smith', 'Legendary Creature — Human', '{1}', '{0}: Copy target activated or triggered ability you control from ' + of + '. You may choose new targets for the copy.', '1/1');
  const table = (of: string): PlayTable => playTable({ battlefield: [[placed(rod, {}), placed(elk, {}), placed(smith(of), {})], []] });

  it('only an ability of such a source may be the target, and the copy may have a new one', () => {
    const t = table('an artifact source');
    const wrong = begin(t, 0, 'Test Elk', () => undefined);
    const right = begin(t, 0, 'Test Rod', aimAt([1]));
    expect(() => begin(t, 0, 'Test Smith', on(wrong))).toThrow();
    const u = table('an artifact source');
    begin(u, 0, 'Test Elk', () => undefined);
    const rodOn = begin(u, 0, 'Test Rod', aimAt([1]));
    begin(u, 0, 'Test Smith', on(rodOn));
    u.settle(titled(COPY, 0));
    expect([u.life(0), u.life(1)]).toStrictEqual([41, 38]);
    expect(right).toBeDefined();
  });
  it('the source may be gone, and "another" is not the one that copies', () => {
    const t = table('another legendary source');
    const mine = begin(t, 0, 'Test Elk', () => undefined);
    expect(() => begin(t, 0, 'Test Smith', on(mine))).toThrow();
    const gone = playTable({ battlefield: [[placed(readCard('Test Vial', 'Artifact', '{1}', 'Sacrifice Test Vial: You gain 3 life.'), {}), placed(smith('an artifact source'), {})], []] });
    const vial = begin(gone, 0, 'Test Vial', () => undefined);
    begin(gone, 0, 'Test Smith', on(vial));
    gone.settle();
    expect(gone.life(0)).toBe(46);
  });
  it('such an ability is countered too, and one of another source is no target', () => {
    const t = playTable({ hands: [[readCard('Test Hush', 'Instant', '{U}', 'Counter target activated or triggered ability from a creature source.')], []], battlefield: [[], [placed(rod, {}), placed(elk, {})]] });
    t.d.pass(0);
    const fromRod = begin(t, 1, 'Test Rod', aimAt([0]));
    const fromElk = begin(t, 1, 'Test Elk', () => undefined);
    t.d.pass(1);
    expect(() => t.put(0, 'Test Hush', on(fromRod))).toThrow();
    const u = playTable({ hands: [[readCard('Test Hush', 'Instant', '{U}', 'Counter target activated or triggered ability from a creature source.')], []], battlefield: [[], [placed(elk, {})]] });
    u.d.pass(0);
    const id = begin(u, 1, 'Test Elk', () => undefined);
    u.d.pass(1);
    u.put(0, 'Test Hush', on(id));
    u.settle();
    expect(u.life(1)).toBe(40);
    expect(fromElk).toBeDefined();
  });
  it('a source not described so is not read', () => {
    expect(reads('Artifact', '{T}: Copy target activated or triggered ability you control from a shiny source.')).toBe(false);
  });
});

describe('a spell another player may copy after paying', () => {
  const chain = (rest: string) => readCard('Test Chain', 'Instant', '{R}', rest);
  const COPIES = ' If the player does, they may copy this spell and may choose a new target for that copy.';

  it('the player dealt the damage discards a card and sends it back', () => {
    const t = playTable({ hands: [[chain('Test Chain deals 3 damage to any target. Then that player or that permanent\'s controller may discard a card.' + COPIES)], [basic('Forest', 'Spare Forest')]] });
    t.put(0, 'Test Chain', aimAt([1]));
    t.settle(both(yes, titled(COPY, 0)));
    expect([t.life(0), t.life(1)]).toStrictEqual([37, 37]);
    expect(t.hand(1)).toHaveLength(0);
    // The player with no card left to discard is offered no copy.
    expect(t.asked.filter((p) => p.title === COPY).map((p) => p.seat)).toStrictEqual([1]);
  });
  it('the controller of the creature dealt the damage does, also of one that died of it', () => {
    const t = playTable({ hands: [[chain('Test Chain deals 3 damage to any target. Then that player or that permanent\'s controller may pay {R}{R}.' + COPIES)], []], battlefield: [[], [placed(creature('Test Ox', '{1}', 2, 2), {})]] });
    t.put(0, 'Test Chain', aimAt(['Test Ox']));
    let copies = 0;
    t.settle((p, x) => (p.title === COPY ? aimAt([0])(p, x) : p.body.k === 'yesNo' && p.seat === 1 && copies++ > 9 ? undefined : p.seat === 1 ? yes(p, x) ?? (p.body.k === 'pay' ? undefined : undefined) : no(p, x)));
    expect(t.life(0)).toBe(37);
  });
  it('a land is sacrificed for it, by the controller of what was returned', () => {
    const t = playTable({ hands: [[chain('Return target nonland permanent to its owner\'s hand. Then that permanent\'s controller may sacrifice a land.' + COPIES)], []],
      battlefield: [[placed(creature('Test Yak', '{1}', 2, 2), {})], [placed(creature('Test Ox', '{1}', 2, 2), {}), placed(basic('Forest', 'Test Grove'), {})]] });
    t.put(0, 'Test Chain', aimAt(['Test Ox']));
    t.settle(both((p, x) => (p.seat === 1 ? yes(p, x) : no(p, x)), titled(COPY, 'Test Yak')));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Yak').zone, t.sc.find('Test Grove').zone]).toStrictEqual(['hand', 'hand', 'graveyard']);
  });
  it('declined, there is no copy', () => {
    const t = playTable({ hands: [[chain('Test Chain deals 3 damage to any target. Then that player or that permanent\'s controller may discard a card.' + COPIES)], [basic('Forest', 'Spare Forest')]] });
    t.put(0, 'Test Chain', aimAt([1]));
    t.settle(no);
    expect([t.life(0), t.life(1), t.hand(1).length]).toStrictEqual([40, 37, 1]);
  });
  it('"that player or that permanent\'s controller" is said of such damage only', () => {
    expect(reads('Instant', 'Destroy target creature. Then that player or that permanent\'s controller may discard a card.')).toBe(false);
    expect(reads('Instant', 'Test Words deals 1 damage to any target and 1 damage to another target. That player or that permanent\'s controller may discard a card.')).toBe(false);
  });
});

describe('"copy that spell twice instead", new targets either way', () => {
  it('each of the copies may have its own', () => {
    const more = readCard('Test More', 'Instant', '{R}', 'Copy target instant or sorcery spell you control. If this spell was cast from a graveyard, copy that spell twice instead. You may choose new targets for the copies.\nFlashback {R}');
    const jab = readCard('Test Jab', 'Instant', '{R}', 'Test Jab deals 3 damage to target player.');
    for (const [from, life] of [['hands', [37, 37]], ['graveyards', [34, 37]]] as const) {
      const t = playTable({ hands: [from === 'hands' ? [jab, more] : [jab], []], graveyards: [from === 'graveyards' ? [more] : [], []] });
      t.put(0, 'Test Jab', aimAt([1]));
      t.put(0, 'Test More', aimAt(['Test Jab']));
      t.settle(titled(COPY, 0));
      expect([t.life(0), t.life(1)]).toStrictEqual(life);
    }
  });
});
