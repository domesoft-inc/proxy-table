// What a permanent enters with once its controller has answered (enterReveal.ts, keywordEnters.ts; CR 614.12, 701.20a).
import { describe, expect, it } from 'vitest';
import { both, countersOf, option, pick, playTable, readCard, say } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const being = (name: string, kind: string, text = '') => readCard(name, 'Creature — ' + kind, '{1}', text, '2/2');
const AMPLIFY = 'Amplify 1 (As this creature enters, put a +1/+1 counter on it for each Beast card you reveal in your hand.)';
const double = being('Test Double', 'Druid', 'If one or more counters would be put on a permanent you control, twice that many of each of those kinds of counters are put on that permanent instead.');
const all = readCard('Test Rise', 'Sorcery', '{B}', 'Return all creature cards from your graveyard to the battlefield.');

describe('counters it enters with after a question', () => {
  it.each<[string, CardSpec, Chooser, string]>([
    ['shown cards', being('Test Alpha', 'Beast', AMPLIFY), pick('Test Ox'), '+1/+1'],
    ['"you may have"', being('Test Loner', 'Beast', "You may have Test Loner enter with a +1/+1 counter on it. It can't block as long as it has a +1/+1 counter on it."), say(true), '+1/+1'],
    ['a choice of counters', being('Test Picker', 'Beast', '~ enters with your choice of a trample counter or a +1/+1 counter on it.'), option(1), '+1/+1'],
    ['riot', being('Test Rioter', 'Beast', 'Riot'), say(true), '+1/+1'],
  ])('%s: doubled by what was there, not by what enters with it', (_what, card, choose, kind) => {
    const ox = being('Test Ox', 'Beast');
    const t = playTable({ hands: [[all, ox]], graveyards: [[card, double]] });
    t.cast(0, 'Test Rise', both(choose));
    expect(countersOf(t, card.card.name, kind)).toBe(1);
    const u = playTable({ hands: [[card, ox]], battlefield: [[double]] });
    u.cast(0, card.card.name, both(choose));
    expect(countersOf(u, card.card.name, kind)).toBe(2);
  });
  it('the cards shown are hidden again once that is done', () => {
    const t = playTable({ hands: [[being('Test Alpha', 'Beast', AMPLIFY), being('Test Ox', 'Beast')]] });
    t.cast(0, 'Test Alpha', pick('Test Ox'));
    t.d.passAll((s) => s.turn.step === 'main2');
    expect([countersOf(t, 'Test Alpha'), t.sc.find('Test Ox').revealedTo]).toStrictEqual([1, []]);
  });
});
