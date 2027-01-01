// More amounts: creature types among creatures (CR 205.3m), two zones together, cards a player drew, the cards of "its controller", artifacts gone this turn.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { CREATURE_TYPES } from './kinds.js';
import type { Chooser } from './testing/play.js';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const beast = (name: string, types: string, text = '', pt = '1/9') => readCard(name, 'Creature \u{2014} ' + types, '{1}', text, pt);
const pages = (n: number, of: string) => Array.from({ length: n }, (_, k) => sorcery('Page ' + of + k, '{1}'));
const relic = (name: string) => readCard(name, 'Artifact', '{1}', '');
const play = (text: string, aim?: Chooser, mine = [beast('Ox A', 'Ox Beast'), beast('Cat A', 'Cat Beast'), beast('Borg A', 'Borg Elf')]) => {
  const t = playedWhole({
    hands: [[readCard('Test Word', 'Sorcery', '{0}', text)], pages(3, 'h')], battlefield: [[...mine, relic('Relic A')], [beast('Far Ox', 'Ox'), relic('Relic B')]],
    graveyards: [[sorcery('Old Page', '{1}'), creature('Dead Ox', '{1}', 1, 1)], [creature('Far Dead', '{1}', 1, 1), creature('Far Dead B', '{1}', 1, 1)]],
    exile: [[sorcery('Gone Page', '{1}'), sorcery('Gone Page B', '{1}')], [sorcery('Far Gone', '{1}')]], libraries: [pages(6, 'a'), pages(6, 'b')],
  });
  t.cast(0, 'Test Word', aim);
  return t;
};

describe('creature types among creatures', () => {
  const text = 'You gain X life, where X is the number of creature types among creatures you control.';
  it('each type once', () => { expect(play(text).life(0)).toBe(45); });   // Ox, Beast, Cat, Borg, Elf
  it('of a description', () => { expect(play('You gain X life, where X is the number of creature types among non-Borg creatures you control.').life(0)).toBe(43); });
  it('one with changeling is all of them (CR 702.73a)', () => { expect(play(text, undefined, [beast('Shifter A', 'Shapeshifter', 'Changeling')]).life(0)).toBe(40 + CREATURE_TYPES); });
});

it.each([
  ['You gain X life, where X is the total number of instant and sorcery cards you own in exile and in your graveyard.', 43],
  ['Destroy all artifacts. You gain X life, where X is the number of artifacts that were put into graveyards from the battlefield this turn.', 42],
])('%s', (text, life) => { expect(play(text).life(0)).toBe(life); });

it('cards that player has drawn this turn are not those you drew', () => {
  const t = play("Draw three cards. Target player draws two cards, then Test Word deals damage to that player equal to the number of cards they've drawn this turn.", aimAt([1]));
  expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
});
it('for each opponent, what that one drew', () => {
  const t = play('Draw three cards. Test Word deals damage to each opponent equal to the number of cards that player has drawn this turn.');
  expect([t.life(0), t.life(1)]).toStrictEqual([40, 40]);
});

describe("its controller's cards", () => {
  it.each([
    ["Target creature gets -X/-X until end of turn, where X is the number of cards in its controller's hand.", 3],
    ["Target creature gets -X/-X until end of turn, where X is the number of creature cards in its controller's graveyard.", 2],
    ['Target creature gets -X/-X until end of turn, where X is the number of artifacts its controller controls.', 1],
  ])('%s', (text, n) => {
    const t = play(text, aimAt(['Far Ox']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Far Ox')).toughness).toBe(9 - n);
  });
  it('of a permanent just destroyed', () => {
    expect(play("Destroy target creature. You gain X life, where X is the number of cards in its controller's hand.", aimAt(['Far Ox'])).life(0)).toBe(43);
  });
  it('is explained with whose they are', () => {
    const a = readCard('Test Word', 'Sorcery', '{0}', "Target creature gets -X/-X until end of turn, where X is the number of creature cards in its controller's graveyard.").extra[0];
    expect(a && explainAbility(a)).toBe("Target creature gets -1/-1 until end of turn for each creature in its controller's graveyard.");
  });
  it.each(['You gain X life, where X is the number of creature types among lands you control.'])('lands have no creature types to count: %s', (text) => {
    expect(written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});
