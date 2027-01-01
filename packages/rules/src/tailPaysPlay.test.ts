// Wordings of one or two cards about payments, returns and numbers the event itself knows (text/grammar/tailFew.ts, offers.ts,
// eventsRare.ts), from card text to the table.
import { describe, expect, it } from 'vitest';

import { aimAt, both, countersOf, countNamed, fight, pick, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { beast, charm, nthActivated, now, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ["When Test Thing enters, exile target creature.\nWhen Test Thing leaves the battlefield, the exiled card's owner may cast that card without paying its mana cost.", 'cast'],
  ['When you cycle this card, shuffle it into your library from your graveyard.', 'shuffle'],
  ['When Test Thing is put into your graveyard from the battlefield, you may shuffle Test Thing into your library.', 'shuffle'],
  ['Whenever a creature with power 1 or less is put into your graveyard from the battlefield, you may return that card to the battlefield at the beginning of the next end step if Test Thing is still on the battlefield.', 'next end step'],
  ['Whenever a permanent an opponent controls is put into a graveyard, put that card onto the battlefield under your control unless that opponent pays 3 life.', '3 life'],
  ['Whenever another creature you control enters, you may pay {G}, {W}, or {U}. If you do, put a +1/+1 counter on Test Thing.', '{U}'],
  ['Whenever Test Thing attacks, you may pay {G} or {U}. If you do, draw a card.', '{U}'],
  ['Whenever equipped creature becomes blocked by one or more colorless creatures, it gains deathtouch until end of turn.', 'one or more colorless creatures'],
  ['Whenever one or more +1/+1 counters are put on a creature you control, if this card is in your graveyard, you may put this card on top of your library.', 'on top of'],
  ["Whenever you cast a sorcery spell, target player reveals their hand and discards all cards with that spell's mana value.", 'mana value'],
  ['Whenever you cast a noncreature spell with one or more blue mana symbols in its mana cost, create that many 1/1 blue Merfolk creature tokens.', 'that many'],
  ['Whenever you roll one or more dice, you may have Test Thing deal 1 damage to itself.', 'damage to itself'],
  ['Whenever Test Thing attacks, destroy target permanent unless its controller has Test Thing deal damage to them equal to his power.', 'to that player'],
  ["At the beginning of combat on your turn, choose any number of creatures with different powers. Each of them gets +X/+X and gains vigilance until end of turn, where X is Test Thing's power.", 'different powers'],
];
const hand = (...c: CardSpec[]) => ({ hands: [c, []] as CardSpec[][] });
const kws = (t: ReturnType<typeof tableOf>, name: string): string[] => now(t, name).abilities.flatMap((a) => (a.ir.kind === 'keyword' ? [a.ir.kw] : []));
describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const card = beast('Test Thing', text);
    expect(readings(card).every((r) => r === 'understood')).toBe(true);
    expect(card.extra.map(explainAbility).join(' ')).toContain(words);
  });
  it.each(['Whenever Test Thing becomes blocked by one or more black creatures, destroy that creature.', 'Whenever you roll one or more dice, put that many +1/+1 counters on it.'])('not read: %s', (text) => expect(readings(beast('Test Thing', text))).not.toEqual(['understood']));
});
describe('at the table', () => {
  it('the owner casts the exiled card again', () => {
    const t = tableOf([[], [ox('Test Elk')]], hand(beast('Test Thing', TEXTS[0]![0]), sorcery('Test End', 'Destroy target creature.')));
    t.cast(0, 'Test Thing', aimAt(['Test Elk']));
    expect(now(t, 'Test Elk').zone).toBe('exile');
    t.cast(0, 'Test End', both(aimAt(['Test Thing']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined), pick('Test Elk')));
    expect([now(t, 'Test Elk').zone, now(t, 'Test Elk').controller]).toEqual(['battlefield', 1]);
  });
  it('back at the end step while the source is there, and not once it is gone', () => {
    for (const gone of [false, true]) {
      const t = tableOf([[charm('Test Thing', TEXTS[3]![0]), ox('Test Mouse', 1, 1)], []], hand(sorcery('Test End', 'Destroy target creature.'), sorcery('Test Break', 'Destroy target enchantment.')));
      t.cast(0, 'Test End', both(aimAt(['Test Mouse']), say(true)));
      if (gone) t.cast(0, 'Test Break', aimAt(['Test Thing']));
      t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 0 && s.turn.priority !== null);
      t.settle();
      expect(countNamed(t, 'Test Mouse')).toBe(gone ? 0 : 1);
    }
  });
  it('3 life, or the card comes to you', () => {
    for (const pays of [true, false]) {
      const t = tableOf([[charm('Test Thing', TEXTS[4]![0])], [ox('Test Elk')]], hand(sorcery('Test End', 'Destroy target creature.')));
      const before = t.life(1);
      t.cast(0, 'Test End', both(aimAt(['Test Elk']), say(pays)));
      expect([before - t.life(1), countNamed(t, 'Test Elk')]).toEqual(pays ? [3, 0] : [0, 1]);
      if (!pays) expect(now(t, 'Test Elk').controller).toBe(0);
    }
  });
  it('one of three colours paid', () => {
    const t = tableOf([[beast('Test Thing', TEXTS[5]![0])], []], hand(ox()));
    t.cast(0, 'Test Ox', say(true));
    expect(countersOf(t, 'Test Thing')).toBe(1);
  });
  it('the equipped creature gains it, whoever blocks', () => {
    const t = tableOf([[ox('Test Knight', 1, 1), written('Test Blade', 'Artifact — Equipment', '{1}', TEXTS[7]![0] + '\nEquip {0}')], [written('Test Golem', 'Artifact Creature — Golem', '{3}', '', { pt: '4/4' })]]);
    t.activate(0, 'Test Blade', nthActivated(t, 'Test Blade'), aimAt(['Test Knight']));
    fight(t, [['Test Knight', 1]], [['Test Golem', 'Test Knight']]);
    expect([countNamed(t, 'Test Golem'), kws(t, 'Test Golem')]).toEqual([0, []]);
  });
  it('from the graveyard to the top of the library', () => {
    const t = tableOf([[ox()], []], { ...hand(sorcery('Test Growth', 'Put a +1/+1 counter on target creature.')), graveyards: [[beast('Test Thing', TEXTS[8]![0])], []] });
    t.cast(0, 'Test Growth', both(aimAt(['Test Ox']), say(true)));
    expect(t.names(t.sc.state.zones.library[0]!.slice(-1))).toEqual(['Test Thing']);
  });
  it('every card of the mana value of the spell', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[9]![0])], []], { hands: [[sorcery('Test Rite', 'You gain 1 life.')], [ox('Test One'), basic('Forest', 'Test Wood'), written('Test Two', 'Creature — Ox', '{2}', '', { pt: '2/2' })]] });
    t.cast(0, 'Test Rite', aimAt([1]));
    expect(t.names(t.hand(1))).toEqual(['Test Wood', 'Test Two']);
  });
  it('a token for each blue symbol', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[10]![0])], []], hand(written('Test Wave', 'Sorcery', '{1}{U}{U}', 'You gain 1 life.')));
    t.cast(0, 'Test Wave');
    expect(countNamed(t, 'Merfolk')).toBe(2);
  });
  it('destroyed, or its power in damage', () => {
    for (const takes of [true, false]) {
      const t = tableOf([[beast('Test Thing', TEXTS[12]![0], '3/3')], [charm('Test Bell', 'Creatures you control have vigilance.')]]);
      const before = t.life(1);
      fight(t, [['Test Thing', 1]], [], both(aimAt(['Test Bell']), say(takes)));
      expect([before - t.life(1), countNamed(t, 'Test Bell')]).toEqual(takes ? [6, 1] : [3, 0]);
    }
  });
});
