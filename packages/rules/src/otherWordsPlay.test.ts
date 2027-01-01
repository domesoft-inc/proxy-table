// Wordings that say what another wording says ("each of your opponents", "colorless snow artifact token", "if he was
// cast"), "if it had no counters on it", "a token or a Rabbit", and "target attacking creature connives X" (CR 701.50a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { fight, playedWhole, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const wood = (tag: string, n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const host = (text: string): CardSpec => written('Test Host', 'Creature — Dog', '{0}', text, { pt: '3/3' });
const libraries = (): CardSpec[][] => [wood('A'), wood('B')];
const tokens = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token').map((id) => {
  const d = chars(t.sc.state, t.sc.lib, id);
  return [d.controller, d.name, d.power + '/' + d.toughness, d.supertypes.join(' '), d.types.join(' ')].join('|');
});

describe('near misses stay by hand', () => {
  it.each([
    "When ~ enters, create a 1/1 green Saproling creature token. It has flying unless you control a Forest.",
    'Whenever ~ attacks, destroy target creature that\'s a token or a friend.',
    'When ~ enters, if they were cast using web-slinging, draw a card.',
  ])('%s', (text) => expect(readings(host(text))).not.toEqual(['understood']));
});

describe('the same thing in other words', () => {
  it.each([
    ['When ~ enters, if he was cast, draw a card.', 'When ~ enters, if it was cast, draw a card.'],
    ['When ~ enters, ~ deals 2 damage to each of your opponents.', 'When ~ enters, ~ deals 2 damage to each opponent.'],
    ['When ~ enters, create a colorless snow artifact token named Test Ring with "{T}: Add {C}."', 'When ~ enters, create a snow colorless artifact token named Test Ring with "{T}: Add {C}."'],
    ['When ~ enters, create two 3/3 green Centaur creature tokens with protection from black.', 'When ~ enters, create two 3/3 green Centaur creature tokens with "Protection from black."'],
    ['When ~ enters, create a 1/1 blue Faerie creature token named Test Sprite. It has flying and "{T}: Draw a card."', 'When ~ enters, create a 1/1 blue Faerie creature token named Test Sprite with flying and "{T}: Draw a card."'],
  ])('%s', (a, b) => {
    const made = (text: string): string => {
      const t = playedWhole({ hands: [[host(text)], []], libraries: libraries() });
      t.cast(0, 'Test Host');
      return JSON.stringify([t.life(1), t.hand(0).length, tokens(t), t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).abilities.map((x) => ('kw' in x.ir ? x.ir.kw : x.ir.kind)))]);
    };
    expect(made(a)).toBe(made(b));
    expect(readings(host(a))).toEqual(['understood']);
  });
  it('a token as big as the creatures that died together, and every card of a library exiled', () => {
    const t = playedWhole({ hands: [[written('Test Sweep', 'Sorcery', '{0}', 'Destroy all creatures. Exile all cards from your library.')], []], libraries: libraries(),
      battlefield: [[written('Test Nexus', 'Artifact', '{0}', 'Whenever one or more nontoken creatures you control die, create a green Fungus Dinosaur creature token with base power and toughness each equal to the total power of those creatures.'), placed(creature('Test Two', '{2}', 2, 2), { counters: { '+1/+1': 1 } }), creature('Test Three', '{2}', 3, 1)], [creature('Test Theirs', '{2}', 7, 7)]] });
    t.cast(0, 'Test Sweep');
    expect(tokens(t).map((x) => x.split('|')[2])).toEqual(['6/6']);   // (3 of them with its counter: as it last was)
    expect([t.sc.state.zones.library.map((z) => z.length), t.sc.state.zones.exile.length]).toEqual([[0, 8], 8]);
  });
  it('a card returned with a finality counter on it, chosen as the ability resolves', () => {
    const t = playedWhole({ hands: [[host('When ~ enters, return a creature card from your graveyard to the battlefield with a finality counter on it.')], []], graveyards: [[creature('Test Dead', '{2}', 2, 2), basic('Island')], []], libraries: libraries() });
    t.cast(0, 'Test Host', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.sc.find('Test Dead').zone, t.sc.find('Test Dead').counters]).toEqual(['battlefield', { finality: 1 }]);
  });
});

describe('"if it had no counters on it"', () => {
  it.each([[{}, 'battlefield', true, { stun: 2 }], [{ '+1/+1': 1 }, 'graveyard', false, {}], [{ charge: 1 }, 'graveyard', false, {}]] as const)('with %j', (counters, zone, tapped, after) => {
    const t = playedWhole({ hands: [[written('Test Kill', 'Instant', '{0}', 'Destroy target creature.')], []], libraries: libraries(),
      battlefield: [[placed(host("When ~ dies, if it had no counters on it, return it to the battlefield tapped under its owner's control with two stun counters on it."), { counters: { ...counters } })], []] });
    t.cast(0, 'Test Kill');
    const o = t.sc.find('Test Host');
    expect([o.zone, o.status?.tapped === true, o.counters ?? {}]).toEqual([zone, tapped, after]);
  });
});

describe('"that\'s a token or a Rabbit"', () => {
  it('each of them once, and nothing else', () => {
    const t = playedWhole({ hands: [[host("When ~ enters, put a +1/+1 counter on each other creature you control that's a token or a Rabbit."),
      written('Test Call', 'Sorcery', '{0}', 'Create a 1/1 white Rabbit creature token and a 1/1 white Cat creature token.')], []], libraries: libraries(),
    battlefield: [[written('Test Hare', 'Creature — Rabbit', '{1}', '', { pt: '1/1' }), written('Test Cat', 'Creature — Cat', '{1}', '', { pt: '1/1' })], [written('Test Other Hare', 'Creature — Rabbit', '{1}', '', { pt: '1/1' })]] });
    t.cast(0, 'Test Call');
    t.cast(0, 'Test Host');
    const powers = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.types.includes('creature')).map((d) => d.name + ' ' + d.power).sort();
    expect(powers).toEqual(['Cat 2', 'Rabbit 2', 'Test Cat 1', 'Test Hare 2', 'Test Host 3', 'Test Other Hare 1']);
  });
});

describe('"target attacking creature connives X"', () => {
  it('as many as there are attackers; the nonland cards discarded are counters', () => {
    const t = playedWhole({ hands: [[creature('Test Spare 1', '{9}', 1, 1), creature('Test Spare 2', '{9}', 1, 1)], []], libraries: libraries(), turn: { step: 'main1' },
      battlefield: [[host('Whenever you attack, target attacking creature connives X, where X is the number of attacking creatures.'), creature('Test Two', '{2}', 2, 2)], []] });
    fight(t, [['Test Host', 1], ['Test Two', 1]], [], (p) => {
      if (p.body.k !== 'chooseObjects' || p.body.min !== 2) return undefined;
      const spare = p.body.from.filter((id) => t.names([id])[0]?.startsWith('Test Spare'));
      return { k: 'chooseObjects', objs: spare };
    });
    expect([t.hand(0).length, t.sc.state.zones.graveyard[0]?.length, t.life(1)]).toEqual([2, 2, 40 - 3 - 2 - 2]);
  });
});
