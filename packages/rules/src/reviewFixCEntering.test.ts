// Conditions on entering as a copy, and what a permanent sees of the things done as it enters.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { both, countNamed, countersOf, pick, playedWhole, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const being = (name: string, text = '', pt = '2/2') => readCard(name, 'Creature — Test', '{0}', text, pt);
const thing = (name: string, text = '', type = 'Artifact') => readCard(name, type, '{0}', text);
const back = readCard('Test Dawn', 'Sorcery', '{0}', 'Return all creature cards from your graveyard to the battlefield.');
const offered = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [t.names(p.body.from)] : []));

it.each([[['Island'], 2], [['Forest'], 1], [[], 1]] as const)('"if you control an Island, creatures you control enter as a copy of ~" with %j (CR 614.1c)', (lands, n) => {
  const essence = being('Essence', 'If you control an Island, creatures you control enter as a copy of Essence.', '6/6');
  const t = playedWhole({ hands: [[being('Ox')], []], battlefield: [[essence, ...lands.map((l) => basic(l))], [basic('Island')]] });
  t.cast(0, 'Ox');
  expect([countNamed(t, 'Essence'), countNamed(t, 'Ox')]).toEqual([n, 2 - n]);
});

describe('"you may have ~ enter as a copy ... if you cast it from your hand"', () => {
  const mime = being('Mime', 'If you cast it from your hand, you may have Mime enter as a copy of any creature on the battlefield.', '1/1');
  it('cast', () => {
    const t = playedWhole({ hands: [[mime], []], battlefield: [[], [being('Ox')]] });
    t.cast(0, 'Mime', pick('Ox'));
    expect(countNamed(t, 'Ox')).toBe(2);
  });
  it('put there, it is nothing else (CR 601.2a)', () => {
    const t = playedWhole({ hands: [[back], []], graveyards: [[mime], []], battlefield: [[], [being('Ox')]] });
    t.cast(0, 'Test Dawn');
    expect([offered(t), countNamed(t, 'Ox'), countNamed(t, 'Mime')]).toEqual([[], 1, 1]);
  });
});

it('of two such abilities the one whose condition holds is asked about (CR 614.12)', () => {
  const mime = being('Mime', 'If you attacked this turn, you may have Mime enter as a copy of any creature on the battlefield.\nYou may have Mime enter as a copy of any artifact on the battlefield.', '1/1');
  const t = playedWhole({ hands: [[mime], []], battlefield: [[], [being('Ox'), thing('Cup')]] });
  t.cast(0, 'Mime', pick('Cup'));
  expect([offered(t), countNamed(t, 'Cup')]).toEqual([[['Cup']], 2]);
});

describe('what is done as a permanent enters (CR 603.6d, 614.12)', () => {
  const gains = 'Whenever you discard a card, you gain 1 life.';
  it('it does not see, and others do', () => {
    const play = (mine: string, other: string) => {
      const t = playedWhole({ hands: [[thing('Word', 'As Word enters, discard your hand.' + mine, 'Enchantment'), being('Ant'), being('Bee')], []], battlefield: [[thing('Ear', other, 'Enchantment')], []] });
      t.cast(0, 'Word');
      return [t.hand(0).length, t.life(0)];
    };
    expect([play('\n' + gains, ''), play('', gains), play('', '')]).toEqual([[0, 40], [0, 42], [0, 40]]);
  });
  it('once it is there it sees discards like anything else', () => {
    const t = playedWhole({ hands: [[thing('Word', 'As Word enters, discard your hand.\n' + gains, 'Enchantment')], []], battlefield: [[], []], libraries: [[being('Ant'), being('Bee')], []] });
    t.cast(0, 'Word');
    const u = playedWhole({ hands: [[readCard('Test Spell', 'Sorcery', '{0}', 'Discard your hand.'), being('Ant')], []], battlefield: [[thing('Word', 'As Word enters, discard your hand.\n' + gains, 'Enchantment')], []] });
    u.cast(0, 'Test Spell');
    expect([t.life(0), u.life(0)]).toEqual([40, 41]);
  });
  it('the counters it enters with it does see (CR 122.6)', () => {
    const t = playedWhole({ hands: [[being('Beast', 'As Beast enters, sacrifice any number of permanents. Beast enters with that many +1/+1 counters on it.\nWhenever one or more +1/+1 counters are put on Beast, you gain 3 life.\nWhenever you sacrifice a permanent, you gain 1 life.', '0/0')], []], battlefield: [[being('Ox'), being('Cow')], []] });
    t.cast(0, 'Beast', both(pick('Ox', 'Cow')));
    expect([countersOf(t, 'Beast'), t.life(0)]).toEqual([2, 43]);
  });
});
