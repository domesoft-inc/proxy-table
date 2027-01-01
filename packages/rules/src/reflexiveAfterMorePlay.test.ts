// "When you do" after an instruction that was no choice (CR 603.12): the card returned, the card exiled, the cards drawn, the Army amassed.
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';

const library = () => [1, 2, 3, 4, 5, 6].map((n) => sorcery('Page ' + n, '{1}'));
const play = (text: string, aim: Chooser, grave = [creature('Dead Ox', '{1}', 3, 5)]) => {
  const t = playedWhole({ hands: [[readCard('Test Word', 'Sorcery', '{0}', text)], []], graveyards: [grave, []], battlefield: [[creature('Own Ox', '{1}', 1, 9)], [creature('Far Ox', '{1}', 2, 9)]], libraries: [library(), library()] });
  t.cast(0, 'Test Word', aim);
  return t;
};

/** The first targets asked for, then those of the ability that follows. */
const aimTwice = (first: string, then: string): Chooser => { let n = 0; return (p, t) => (p.body.k === 'targets' ? aimAt([n++ === 0 ? first : then])(p, t) : undefined); };

describe('when you do', () => {
  it('after a card came back: it fights, and its target is chosen only then', () => {
    const t = play("Return target creature card from your graveyard to the battlefield. When you do, it fights up to one target creature you don't control.", aimTwice('Dead Ox', 'Far Ox'));
    expect([t.sc.find('Dead Ox').zone, t.sc.find('Dead Ox').damage, t.sc.find('Far Ox').damage, t.sc.find('Own Ox').damage]).toStrictEqual(['battlefield', 2, 3, 0]);
  });
  it("after a card was exiled: its toughness, not the target's", () => {
    const t = play("Exile target creature card from a graveyard. When you do, put X +1/+1 counters on target creature, where X is the exiled card's toughness.", aimTwice('Dead Ox', 'Own Ox'));
    expect([t.sc.find('Dead Ox').zone, t.sc.find('Own Ox').counters['+1/+1']]).toStrictEqual(['exile', 5]);
  });
  it('after cards were drawn: the hand as it is then', () => {
    const t = play('Draw four cards. When you do, Test Word deals damage to any target equal to the number of cards in your hand.', aimAt([1]));
    expect(t.life(1)).toBe(36);
  });
  it('after amassing: the Army, in each wording', () => {
    const strike = play("Amass Orcs 2. When you do, Test Word deals X damage to target creature an opponent controls, where X is the amassed Army's power.", aimAt(['Far Ox']));
    expect(strike.sc.find('Far Ox').damage).toBe(2);
    const mills = play("Amass Orcs 3, then target player mills X cards, where X is the amassed Army's power.", aimAt([1]));
    expect(mills.sc.state.zones.graveyard[1]).toHaveLength(3);
  });
  it('an Equipment goes to the amassed Army', () => {
    const t = playedWhole({ hands: [[readCard('Test Plate', 'Artifact \u{2014} Equipment', '{0}', 'When this Equipment enters, amass Goblins 1, then attach this Equipment to the amassed Army.\nEquipped creature gets +1/+1.\nEquip {3}')], []], battlefield: [[creature('Own Ox', '{1}', 1, 9)], []] });
    t.cast(0, 'Test Plate');
    const on = t.sc.find('Test Plate').attachedTo;
    expect(on && 'obj' in on && t.sc.state.objects[on.obj]?.counters['+1/+1']).toBe(1);
  });
  it.each([
    "Put X +1/+1 counters on target creature, where X is the exiled card's toughness.",
    "Return up to two target creature cards from your graveyard to the battlefield. When you do, it fights target creature you don't control.",
  ])('left to the players: %s', (text) => {
    expect(written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});

it.each([
  ['Destroy target creature that has a -1/-1 counter on it.', 'Destroy target creature with a -1/-1 counter on it.'],
  ['Put a +0/+1 counter or a +1/+0 counter on target creature.', 'Put your choice of a +0/+1 counter or a +1/+0 counter on target creature.'],
  ['Choose an opponent. Untap all nonland permanents you control and all nonland permanents that player controls.', 'Choose an opponent. Untap all nonland permanents you control. Untap all nonland permanents that player controls.'],
  ['Create a 1/1 black Insect creature token, then mill two cards. Put a deathtouch counter on the token if a black card was milled this way.', 'Create a 1/1 black Insect creature token, then mill two cards. If a black card was milled this way, put a deathtouch counter on that token.'],
])('%s', (said, same) => {
  const steps = (text: string) => { const a = readCard('Test Word', 'Sorcery', '{0}', text).extra[0]; return a && 'effect' in a ? a.effect : a; };
  expect(steps(said)).toStrictEqual(steps(same));
});
