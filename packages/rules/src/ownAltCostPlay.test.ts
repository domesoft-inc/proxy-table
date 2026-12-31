// "You may pay {1}{B} rather than pay this spell's mana cost. If the {1}{B} cost was paid, ..." (CR 118.9), what an opponent
// chosen as the spell resolves then does (CR 608.2d), and any number of cards discarded and drawn (CR 101.4a).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { both, pick, playedWhole, readCard, readings } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const spell = (text: string, cost = '{3}{B}') => readCard('Test Spell', 'Sorcery', cost, text);
const card = (name: string) => readCard('Test ' + name, 'Artifact', '{1}', '');
const filler = Array.from({ length: 9 }, () => card('Filler'));
const PAY = "You may pay {1}{B} rather than pay this spell's mana cost.\n";
/** Takes the way whose words have this in them; an opponent wherever a player is asked for. */
const way = (words: string, seat = 1): Chooser => (p) =>
  p.body.k === 'modes' && p.body.texts.some((x) => x.includes('mana cost')) ? { k: 'modes', modes: [p.body.texts.findIndex((x) => x.includes(words))] } : p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined;
const OWN = 'rather than its mana cost';

it('reads them, and only of the cost the card itself offers', () => {
  expect((spell(PAY + 'If the {1}{B} cost was paid, an opponent draws a card.\nYou gain 1 life.').extra ?? []).map(explainAbility)).toEqual(["You may cast ~ for {1}{B}.", "If ~'s alternative cost was paid, choose an opponent, then that player draws a card.", 'You gain 1 life.']);
  for (const text of [PAY + 'If the {2}{B} cost was paid, an opponent draws a card.', 'If the {1}{B} cost was paid, an opponent draws a card.', PAY + 'If the {1}{B} cost was paid by an opponent, draw a card.']) {
    expect(compileText(text, { isSpell: true }).every((a) => a.conf === 'understood'), text).toBe(false);
  }
});

describe('play', () => {
  const run = (text: string, choose: Chooser, theirs = [card('Rock'), card('Stone')], more: Parameters<typeof playedWhole>[0] = {}): PlayTable => {
    const t = playedWhole({ players: 3, hands: [[spell(text)], theirs, []], libraries: [filler, filler, filler], ...more });
    t.cast(0, 'Test Spell', choose);
    return t;
  };
  it('the opponent chosen draws when the other cost was paid, nobody when the mana cost was', () => {
    const text = PAY + 'If the {1}{B} cost was paid, an opponent draws a card.\nYou gain 1 life.';
    const hands = (t: PlayTable) => [0, 1, 2].map((s) => t.hand(s).length);
    expect(hands(run(text, way(OWN, 2)))).toEqual([0, 2, 1]);
    expect(hands(run(text, way(OWN, 1)))).toEqual([0, 3, 0]);
    expect(hands(run(text, way('Pay its mana cost')))).toEqual([0, 2, 0]);
  });
  it('a cost that a rule offers instead is not the one the card offers', () => {
    const fist = readCard('Test Fist', 'Artifact', '{1}', 'You may pay {W}{U} rather than pay the mana cost for spells you cast.');
    const text = PAY + 'If the {1}{B} cost was paid, an opponent draws a card.\nYou gain 1 life.';
    const t = run(text, way('{W}{U}'), [], { battlefield: [[fist], [], []] });
    expect([0, 1, 2].map((s) => t.hand(s).length)).toEqual([0, 0, 0]);
    expect(t.life(0)).toBe(41);
  });
  it('one thing when it was paid, another when it was not', () => {
    const text = PAY + "If the {1}{B} cost was paid, you draw three cards, then an opponent creates two Treasure tokens and they scry 2. If that cost wasn't paid, you gain 4 life.";
    const paid = run(text, way(OWN, 2));
    expect([paid.hand(0).length, paid.life(0), paid.sc.all('Treasure').map((o) => o.controller), paid.asked.filter((p) => /bottom/.test(JSON.stringify(p.body))).map((p) => p.seat)]).toEqual([3, 40, [2, 2], [2]]);
    const not = run(text, way('Pay its mana cost'));
    expect([not.hand(0).length, not.life(0), not.sc.all('Treasure').length]).toEqual([0, 44, 0]);
  });
  it('up to two of their permanents returned, as that opponent chooses', () => {
    const t = run(PAY + "If the {1}{B} cost was paid, an opponent chooses up to two nonland permanents they control and returns them to their owner's hand.\nDestroy all nonland permanents.", both(way(OWN), pick('Test Rug', 'Test Vase')), [], { battlefield: [[], [card('Rug'), card('Vase'), card('Lamp')], [card('Pot')]] });
    expect([t.names(t.hand(1)).sort(), t.names(t.sc.state.zones.graveyard[1]!), t.sc.find('Test Pot').zone]).toEqual([['Test Rug', 'Test Vase'], ['Test Lamp'], 'graveyard']);
  });
  it('any number of cards discarded, each their own, and as many drawn', () => {
    const t = run('Each player discards any number of cards, then draws that many cards.', pick('Test Rock'), [card('Rock'), card('Stone')], {});
    expect([0, 1, 2].map((s) => [t.hand(s).length, t.sc.state.zones.graveyard[s]!.length])).toEqual([[0, 1], [2, 1], [0, 0]]);
    expect(t.sc.find('Test Rock').zone).toBe('graveyard');
    expect(t.asked.filter((p) => p.title === 'choosing what to discard').map((p) => [p.seat, p.private])).toEqual([[1, true]]);
  });
  it('"An opponent gains 1 life" is one of your choice', () => {
    const well = readCard('Test Well', 'Artifact', '{1}', '{1}: Draw a card. An opponent gains 1 life.');
    expect(readings(well)).toEqual(['understood']);
    const t = playedWhole({ players: 3, hands: [[], [], []], battlefield: [[well], [], []], libraries: [filler, [], []] });
    t.activate(0, 'Test Well', 0, way('', 2));
    expect([t.life(1), t.life(2)]).toEqual([40, 41]);
  });
});
