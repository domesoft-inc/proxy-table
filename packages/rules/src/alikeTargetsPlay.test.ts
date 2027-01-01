// "Target ... and all other ... with the same name as that ...": cards of your graveyard, those the same player controls,
// a target "not named ~" and the cards it exiles coming back; and with the same mana value (CR 201.2a, 202.3, 115.1).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const thing = (name: string, cost = '{1}', type = 'Creature — Elk'): CardSpec => readCard(name, type, cost, '', type.startsWith('Creature') ? '2/2' : undefined);
/** The names of what a seat controls on the battlefield, sorted. */
const board = (t: PlayTable, seat: number): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === seat).map((id) => t.names([id])[0]!).sort();
const firstNamed = (name: string) => (p: { body: { k: string } }, t: PlayTable) => {
  if (p.body.k !== 'targets') return undefined;
  const id = [...t.sc.state.zones.battlefield, ...t.sc.state.zones.graveyard.flat()].find((x) => t.names([x])[0] === name && (t.sc.state.objects[x]!.controller === 1 || t.sc.state.objects[x]!.zone === 'graveyard'));
  return { k: 'targets' as const, chosen: [[{ obj: id! }]] };
};

describe('all other cards with the same name in your graveyard', () => {
  const yard = (): CardSpec[] => [thing('Test Elk'), thing('Test Elk'), thing('Test Ox')];
  it('to your hand, the others and those of an opponent staying', () => {
    const t = playedWhole({ hands: [[readCard('Test Return', 'Sorcery', '{0}', 'Return target creature card and all other cards with the same name as that card from your graveyard to your hand.')], []], graveyards: [yard(), [thing('Test Elk')]] });
    t.cast(0, 'Test Return', firstNamed('Test Elk'));
    expect([t.names(t.hand(0)).sort(), t.sc.state.zones.graveyard[1]!.length]).toEqual([['Test Elk', 'Test Elk'], 1]);
  });
  it('to the battlefield tapped', () => {
    const t = playedWhole({ hands: [[readCard('Test King', 'Sorcery', '{0}', 'Return target creature card and all other cards with the same name as that card from your graveyard to the battlefield tapped.')], []], graveyards: [yard(), []] });
    t.cast(0, 'Test King', firstNamed('Test Elk'));
    expect([board(t, 0), t.sc.all('Test Elk').every((o) => o.status.tapped)]).toEqual([['Test Elk', 'Test Elk'], true]);
  });
});

describe('all others its controller controls', () => {
  it('not those of another player, and back as the source leaves', () => {
    const deputy = readCard('Test Deputy', 'Creature — Wizard', '{0}', 'When this creature enters, exile target nonland permanent an opponent controls and all other nonland permanents that player controls with the same name as that permanent until this creature leaves the battlefield.', '1/3');
    const end = readCard('Test End', 'Instant', '{0}', 'Destroy target creature.');
    const t = playedWhole({ hands: [[deputy, end], []], battlefield: [[thing('Test Elk')], [thing('Test Elk'), thing('Test Elk'), thing('Test Ox')]] });
    t.cast(0, 'Test Deputy', firstNamed('Test Elk'));
    expect([board(t, 0), board(t, 1)]).toEqual([['Test Deputy', 'Test Elk'], ['Test Ox']]);
    t.cast(0, 'Test End', aimAt(['Test Deputy']));
    expect(board(t, 1)).toEqual(['Test Elk', 'Test Elk', 'Test Ox']);
  });
});

describe('a target not named as the source', () => {
  const sphere = (): CardSpec => readCard('Test Sphere', 'Enchantment', '{0}', "When this enchantment enters, you may exile target nonland permanent not named Test Sphere and all other permanents with the same name as that permanent.\nWhen this enchantment leaves the battlefield, return the exiled cards to the battlefield under their owner's control.");
  it('takes all of that name, whoever controls them, and gives them all back', () => {
    const wipe = readCard('Test Wipe', 'Instant', '{0}', 'Destroy target enchantment.');
    const t = playedWhole({ hands: [[sphere(), wipe], []], battlefield: [[thing('Test Elk')], [thing('Test Elk'), thing('Test Ox')]] });
    t.cast(0, 'Test Sphere', both(say(true), firstNamed('Test Elk')));
    expect([board(t, 0), board(t, 1)]).toEqual([['Test Sphere'], ['Test Ox']]);
    t.cast(0, 'Test Wipe', aimAt(['Test Sphere']));
    expect([board(t, 0), board(t, 1)]).toEqual([['Test Elk'], ['Test Elk', 'Test Ox']]);
  });
  it('another of its own name is no legal target', () => {
    const t = playedWhole({ hands: [[sphere()], []], battlefield: [[], [sphere()]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Sphere', { zone: 'hand' }), face: 'front' });
    t.settle(say(true));
    expect([board(t, 0), board(t, 1), t.asked.some((p) => p.body.k === 'targets')]).toEqual([['Test Sphere'], ['Test Sphere'], false]);
  });
});

it('the same mana value: every other nonland permanent with it, tokens of 0 left alone', () => {
  const mist = readCard('Test Mist', 'Sorcery', '{0}', "Return target nonland permanent and each other nonland permanent with the same mana value as that permanent to their owners' hands.");
  const t = playedWhole({ hands: [[mist], []], battlefield: [[thing('Test Elk', '{2}'), thing('Test Bull', '{3}')], [thing('Test Ox', '{1}{G}'), thing('Test Rock', '{2}', 'Artifact'), thing('Test Grove', '', 'Land')]] });
  t.cast(0, 'Test Mist', aimAt(['Test Ox']));
  expect([board(t, 0), board(t, 1), t.names(t.hand(0)), t.names(t.hand(1)).sort()]).toEqual([['Test Bull'], ['Test Grove'], ['Test Elk'], ['Test Ox', 'Test Rock']]);
});

it.each(['Destroy target creature and all other creatures that player controls.', 'Destroy target creature and all other creatures with the same power as that creature.', 'Return target creature card and all other cards with the same name as that card from all graveyards to your hand.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toContain('understood');
});
