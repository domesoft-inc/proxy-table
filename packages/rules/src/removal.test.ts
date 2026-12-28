// Regeneration (CR 701.19) and removal that names what it takes in other ways.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, playTable, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
const sorcery = (name: string, text: string, cost = '{B}') => written(name, 'Sorcery', cost, text);
const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };

const grove = () => read(written('Test Warren', 'Land', '', '{T}: Regenerate target creature.'));
const murder = () => read(sorcery('Test Murder', 'Destroy target creature.'));
const finality = () => read(sorcery('Test Finality', "Destroy target creature. It can't be regenerated."));

describe('regeneration (CR 701.19)', () => {
  const table = (hand: CardSpec[]) => playTable({ hands: [hand, []], battlefield: [[grove(), bear('A')], []] });
  const save = (t: ReturnType<typeof table>) => { t.activate(0, 'Test Warren', 0, aimAt(['A'])); t.settle(); };

  it('the next destruction taps the creature and heals it instead, once', () => {
    const t = table([murder(), read(sorcery('Test Second Murder', 'Destroy target creature.'))]);
    save(t);
    t.sc.find('A').damage = 1;
    t.cast(0, 'Test Murder', aimAt(['A']));
    expect([t.sc.find('A').zone, t.sc.find('A').status.tapped, t.sc.find('A').damage]).toStrictEqual(['battlefield', true, 0]);
    t.cast(0, 'Test Second Murder', aimAt(['A']));
    expect(t.sc.find('A').zone).toBe('graveyard');
  });

  it('saves from lethal damage as well (CR 704.5g)', () => {
    const t = table([read(written('Test Jolt', 'Instant', '{R}', 'Test Jolt deals 2 damage to target creature.'))]);
    save(t);
    t.cast(0, 'Test Jolt', aimAt(['A']));
    expect([t.sc.find('A').zone, t.sc.find('A').damage]).toStrictEqual(['battlefield', 0]);
  });

  it("does nothing against \"it can't be regenerated\"", () => {
    const t = table([finality()]);
    save(t);
    t.cast(0, 'Test Finality', aimAt(['A']));
    expect(t.sc.find('A').zone).toBe('graveyard');
  });

  it('is over when the turn is', () => {
    const t = table([murder()]);
    save(t);
    t.sc.state.turn.number += 1;
    t.cast(0, 'Test Murder', aimAt(['A']));
    expect(t.sc.find('A').zone).toBe('graveyard');
  });
});

describe('every creature, none regenerated, a card for each destroyed', () => {
  it('destroys all and draws that many', () => {
    const wipe = read(sorcery('Test Decree', "Destroy all creatures. They can't be regenerated. Draw a card for each creature destroyed this way."));
    const t = playTable({ hands: [[wipe], []], battlefield: [[bear('A')], [bear('B')]], libraries: [[bear('C'), bear('D'), bear('E')], []] });
    t.cast(0, 'Test Decree');
    expect([t.sc.find('A').zone, t.sc.find('B').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'graveyard', 2]);
  });
});

describe('destroy X target creatures', () => {
  const cull = () => read(sorcery('Test Cull', 'Destroy X target creatures.', '{X}{B}'));

  it('takes exactly as many targets as X', () => {
    const t = playTable({ hands: [[cull()], []], battlefield: [[], [bear('A'), bear('B'), bear('C')]] });
    t.cast(0, 'Test Cull', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } as never : aimAt(['A', 'B'])(p, t)));
    expect(['A', 'B', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
  });
});

describe('return each creature without a counter', () => {
  it('leaves those with a +1/+1 counter', () => {
    const wave = read(sorcery('Test Wave', "Return each creature without a +1/+1 counter on it to its owner's hand.", '{U}'));
    const t = playTable({ hands: [[wave], []], battlefield: [[bear('A'), bear('B')], [bear('C')]] });
    t.sc.find('A').counters['+1/+1'] = 1;
    t.cast(0, 'Test Wave');
    expect(['A', 'B', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'hand', 'hand']);
  });
});

describe('a permanent and all others with its name', () => {
  const pulse = () => read(sorcery('Test Pulse', 'Destroy target nonland permanent and all other permanents with the same name as that permanent.'));

  it("takes every permanent of that name, on every side", () => {
    const t = playTable({ hands: [[pulse()], []], battlefield: [[bear('Twin'), bear('Other')], [bear('Twin')]] });
    const twins = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Twin');
    t.cast(0, 'Test Pulse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: twins[1]! }]] } : undefined));
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Other']);
  });
});

describe('a noncreature artifact or noncreature enchantment', () => {
  it('cannot name a creature of either kind', () => {
    const mite = read(written('Test Mite', 'Artifact Creature — Insect', '{G}', '{G}, Sacrifice Test Mite: Exile target noncreature artifact or noncreature enchantment.', { pt: '1/1' }));
    const golem = written('Test Golem', 'Artifact Creature — Golem', '{3}', '', { pt: '3/3' });
    const relic = written('Test Relic', 'Artifact', '{1}', '');
    const t = playTable({ battlefield: [[mite], [golem, relic]] });
    t.activate(0, 'Test Mite', 0);
    t.settle();
    expect([t.sc.find('Test Golem').zone, t.sc.find('Test Relic').zone]).toStrictEqual(['battlefield', 'exile']);
  });
});
