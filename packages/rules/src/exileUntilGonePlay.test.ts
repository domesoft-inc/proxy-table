// "Until ~ leaves the battlefield" of several permanents, of any number chosen, and of a card out of a hand
// (CR 610.3): each comes back to where it was.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Artifact', '{3}', text);
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const bear = (name: string, cost = '{1}', pt = '2/2'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', cost, '', pt);
const end = readCard('Test End', 'Instant', '{B}', 'Destroy target permanent.');
const cage = (text: string): ReturnType<typeof readCard> => readCard('Test Cage', 'Artifact', '{3}', text);

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this artifact enters, exile all artifacts and creatures with mana value 2 or less until this artifact leaves the battlefield.', 'When ~ enters, exile each artifact or creature with mana value 2 or less until ~ leaves the battlefield.'],
    ['When this artifact enters, exile all creatures with power 5 or greater until this artifact leaves the battlefield.', 'When ~ enters, exile each creature with power 5 or greater until ~ leaves the battlefield.'],
    ["When this artifact enters, look at target opponent's hand. You may exile a nonland card from it until this artifact leaves the battlefield.", "When ~ enters, look at target opponent's hand. You may exile a nonland card from it until ~ leaves the battlefield."],
    ['When this artifact enters, target opponent reveals their hand. You choose a noncreature, nonland card from it. Exile that card until this artifact leaves the battlefield.', 'When ~ enters, target opponent reveals their hand. Exile a noncreature nonland card from it until ~ leaves the battlefield.'],
    // No bound, so whether the card itself goes too is the group's to say; and an end nobody knows.
    ['When this artifact enters, exile all artifacts until this artifact leaves the battlefield.', 'by hand'],
    ["When this artifact enters, look at target opponent's hand. You may exile a nonland card from it until that player sneezes.", 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
  it('all with mana value 2 or less, and back again under their owners', () => {
    const t = playTable({ hands: [[cage('When this artifact enters, exile all artifacts and creatures with mana value 2 or less until this artifact leaves the battlefield.'), end]], battlefield: [[bear('Test Cub')], [bear('Test Foe'), bear('Test Big', '{3}')]] });
    t.cast(0, 'Test Cage');
    expect(zones(t, 'Test Cub', 'Test Foe', 'Test Big', 'Test Cage')).toStrictEqual(['exile', 'exile', 'battlefield', 'battlefield']);
    t.cast(0, 'Test End', aimAt(['Test Cage']));
    expect([zones(t, 'Test Cub', 'Test Foe'), t.sc.find('Test Cub').controller, t.sc.find('Test Foe').controller]).toStrictEqual([['battlefield', 'battlefield'], 0, 1]);
  });
  it('any number chosen, counted, and only of yours', () => {
    const t = playTable({ hands: [[cage('When this artifact enters, exile any number of other nonland permanents you control until this artifact leaves the battlefield. Create a 1/1 white Soldier creature token for each permanent exiled this way.'), end]], battlefield: [[bear('Test A'), bear('Test B'), bear('Test C')], [bear('Test Foe')]] });
    t.cast(0, 'Test Cage', pick('Test A', 'Test B'));
    expect([zones(t, 'Test A', 'Test B', 'Test C', 'Test Foe'), countNamed(t, 'Soldier')]).toStrictEqual([['exile', 'exile', 'battlefield', 'battlefield'], 2]);
    const asked = t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.from.length] : []));
    expect(asked).toStrictEqual([3]);   // not the other player's, not the Cage
    t.cast(0, 'Test End', aimAt(['Test Cage']));
    expect(zones(t, 'Test A', 'Test B')).toStrictEqual(['battlefield', 'battlefield']);
  });
  it("a card of a hand goes back to that hand, hidden from the others again", () => {
    const t = playTable({ hands: [[cage("When this artifact enters, look at target opponent's hand. You may exile a nonland card from it until this artifact leaves the battlefield."), end], [bear('Test Secret'), basic('Forest')]], battlefield: [[], []] });
    t.cast(0, 'Test Cage', both(say(true), pick('Test Secret'), aimAt([1])));
    expect(zones(t, 'Test Secret')).toStrictEqual(['exile']);
    t.cast(0, 'Test End', aimAt(['Test Cage']));
    expect(t.names(t.hand(1)).sort()).toStrictEqual(['Forest', 'Test Secret']);
    // Whoever looked, and everyone who saw it in exile, sees a hand of two cards and no more.
    for (const seat of [0, null] as const) expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat))).not.toContain('Test Secret');
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).toContain('Test Secret');
  });
  it('gone before the ability resolved: nothing is exiled', () => {
    const t = playTable({ hands: [[cage('When this artifact enters, exile all creatures with power 2 or greater until this artifact leaves the battlefield.'), end]], battlefield: [[bear('Test Cub')], []] });
    t.put(0, 'Test Cage');
    t.d.run((s) => s.zones.battlefield.length === 2 && s.zones.stack.length === 1, 50);
    t.cast(0, 'Test End', aimAt(['Test Cage']));
    expect(zones(t, 'Test Cub', 'Test Cage')).toStrictEqual(['battlefield', 'graveyard']);
  });
});
