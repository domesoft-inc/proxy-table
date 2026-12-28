// Wordings that go round the opponents: a token attacking each, a target of each's, and life lost
// for the creatures attacking them.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, fight, pick, playTable, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';

const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const attacksOf = (t: PlayTable) => (t.sc.state.turn.combat?.attackers ?? []).map((a) => [t.names([a.id])[0], a.defender]).filter(([n]) => n !== 'Attacker');

describe('a token for each opponent, attacking that player', () => {
  const caller = (tail: string) => read(written('Test Caller', 'Enchantment', '{W}', 'Whenever you attack, for each opponent, create a 1/1 white Human creature token that\'s tapped and attacking that player' + tail + '.'));
  it.each([' or a planeswalker they control', ''])('one for each, "%s"', (tail) => {
    const t = playTable({ players: 4, battlefield: [[caller(tail), placed(creature('Attacker'), {})], [], [], []] });
    let seen: unknown[][] = [];
    fight(t, [['Attacker', 1]], [], (_p, table) => { if (attacksOf(table).length > seen.length) seen = attacksOf(table); return undefined; });
    const tokens = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith('Human'));
    expect(tokens).toHaveLength(3);
    expect([t.life(1), t.life(2), t.life(3)]).toStrictEqual([37, 39, 39]);
  });
});

describe('up to one target for each opponent, that player controls', () => {
  const art = (name: string) => written(name, 'Artifact', '{1}', '');
  const enchantment = (text: string) => read(written('Test Binding', 'Enchantment', '{W}', text));
  const table = (text: string) => playTable({ players: 3, hands: [[enchantment(text)], [], []], battlefield: [[creature('Mine')], [creature('A1'), creature('A2')], [art('B1')]] });
  const where = (t: PlayTable) => ['Mine', 'A1', 'A2', 'B1'].map((n) => t.sc.find(n).zone);
  it.each([
    'When Test Binding enters, for each opponent, exile up to one target nonland permanent that player controls until Test Binding leaves the battlefield.',
    'When Test Binding enters, for any number of opponents, exile target nonland permanent that player controls.',
  ])('%s', (text) => {
    const t = table(text);
    t.cast(0, 'Test Binding', aimAt(['A1', 'B1']));
    expect(where(t)).toStrictEqual(['battlefield', 'exile', 'battlefield', 'exile']);
  });
  it('not two of one player', () => {
    const t = table('When Test Binding enters, for each opponent, exile up to one target nonland permanent that player controls.');
    expect(() => t.cast(0, 'Test Binding', aimAt(['A1', 'A2']))).toThrow(/at most one/);
  });
  it('none at all', () => {
    const t = table('When Test Binding enters, for each opponent, destroy up to one target creature that player controls.');
    t.cast(0, 'Test Binding', aimAt([]));
    expect(where(t)).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'battlefield']);
  });
  it('for each player, yourself included', () => {
    const t = table('When Test Binding enters, for each player, exile up to one target nonland permanent that player controls.');
    t.cast(0, 'Test Binding', aimAt(['Mine', 'A2']));
    expect(where(t)).toStrictEqual(['exile', 'battlefield', 'exile', 'battlefield']);
  });
});

describe('gaining control of one of each opponent\'s', () => {
  it('takes one from each', () => {
    const t = playTable({ players: 3, hands: [[read(written('Test Theft', 'Sorcery', '{0}', 'For each opponent, gain control of up to one target creature that player controls.'))], [], []], battlefield: [[], [creature('A')], [creature('B')]] });
    t.cast(0, 'Test Theft', aimAt(['A', 'B']));
    expect(['A', 'B'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.find(n).id).controller)).toStrictEqual([0, 0]);
  });
});
