// "It can't be regenerated" (CR 701.19c) in the words cards use, and of a destruction that waits for an "if" or a payment.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playedWhole, readCard, say, written } from './testing/play.js';

const troll = () => readCard('Test Troll', 'Creature \u{2014} Troll', '{2}', '{G}: Regenerate Test Troll.', '4/4');
/** The troll stands behind a regeneration shield; then the card is used on it. Is it still there? */
const survives = (text: string, yes = true): boolean => {
  const t = playedWhole({ battlefield: [[readCard('Test Slayer', 'Creature \u{2014} Human', '{1}', text, '1/1')], [troll()]] });
  t.d.pass(0);
  t.activate(1, 'Test Troll', 0);
  t.activate(0, 'Test Slayer', 0, both(aimAt(['Test Troll']), say(yes)));
  return t.sc.state.zones.battlefield.some((id) => t.names([id])[0] === 'Test Troll');
};

describe('it can\u{2019}t be regenerated', () => {
  it.each([
    ['{T}: Destroy target creature.', true],
    ["{T}: Destroy target creature. It can't be regenerated.", false],
    ["{T}: Destroy target creature. That creature can't be regenerated.", false],
    ["{T}: Destroy target creature and it can't be regenerated.", false],
    ["{T}: Destroy all Trolls. Creatures destroyed this way can't be regenerated.", false],
    ["{T}: You may pay {1}. If you do, destroy target creature. It can't be regenerated.", false],
  ])('%s', (text, stays) => { expect(survives(text)).toBe(stays); });
  it('a payment that is made spares it; one that is not leaves it destroyed for good', () => {
    const text = "{T}: Destroy target creature unless its controller pays 3 life. It can't be regenerated.";
    expect(survives(text, true)).toBe(true);
    expect(survives(text, false)).toBe(false);
  });
  it('is explained after the "unless"', () => {
    const a = readCard('Test Slayer', 'Creature \u{2014} Human', '{1}', "{T}: Destroy target creature unless its controller pays 3 life. It can't be regenerated.", '1/1').extra[0];
    expect(a && explainAbility(a)).toMatch(/unless its controller pays 3 life\. It can't be regenerated\.$/);
  });
  it.each([
    "Target creature gets +1/+1 until end of turn. Artifacts destroyed this way can't be regenerated.",
    "Destroy target creature. You gain 1 life. A Troll can't be regenerated.",
  ])('stays unread where nothing was destroyed by it: %s', (text) => {
    expect(written('Test Blow', 'Sorcery', '{B}', text).extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});
