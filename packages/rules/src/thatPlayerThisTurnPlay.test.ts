// "Whenever a creature you control deals combat damage to that player this turn, ..." (CR 603.7b-c); "instead put two of them into your hand" of cards
// looked at (CR 608.2c, 614.1a); whose graveyard a card came from (CR 404.1); "cast instant and sorcery spells ... from among them", the others put away (CR 608.2g).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, fight, pick, playedWhole, readCard, say, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const word = (text: string) => readCard('Test Word', 'Sorcery', '{0}', text);
const conf = (text: string): string[] => written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf);

describe('combat damage to that player this turn', () => {
  const TEXT = 'Choose target opponent. Whenever a creature you control deals combat damage to that player this turn, create a tapped Treasure token.';
  it.each([[1, 1], [2, 0]] as const)('hitting player %i makes %i', (hit, n) => {
    const t = playedWhole({ players: 3, hands: [[word(TEXT)], [], []], battlefield: [[creature('My Ox', '{1}', 2, 2)], [], []] });
    t.cast(0, 'Test Word', aimAt([1]));
    fight(t, [['My Ox', hit]]);
    expect([t.life(hit), countNamed(t, 'Treasure')]).toStrictEqual([38, n]);
  });
  it('is said so, and needs a player spoken of', () => {
    const a = word(TEXT).extra[0];
    expect(a && explainAbility(a)).toContain('deals combat damage to that player this turn');
    expect(conf('Whenever a creature you control deals combat damage to that player this turn, draw a card.')).not.toContain('auto');
    expect(conf('Draw a card. Whenever a creature you control deals combat damage to that player this turn, draw a card.')).toStrictEqual(['none']);
  });
});

describe('two of them instead', () => {
  const TEXT = 'Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order. If there is an instant card and a sorcery card in your graveyard, instead put two of them into your hand and the rest on the bottom of your library in any order.';
  const spell = (name: string, type: string) => written(name, type, '{1}', 'Draw a card.');
  it.each([[[spell('Old Flash', 'Instant'), spell('Old Page', 'Sorcery')], 2], [[spell('Old Flash', 'Instant')], 1], [[], 1]] as const)('%#', (yard, n) => {
    const t = playedWhole({ hands: [[word(TEXT)], []], graveyards: [[...yard], []], libraries: [[sorcery('A', '{1}'), sorcery('B', '{1}'), sorcery('C', '{1}'), sorcery('Deep', '{1}')], []] });
    const take = pick(...['A', 'B'].slice(0, n));
    let asked = 0;
    t.cast(0, 'Test Word', (p, x) => (asked++ === 0 ? take(p, x) : undefined));
    expect(['A', 'B', 'C', 'Deep'].filter((x) => t.sc.find(x).zone === 'hand')).toStrictEqual(['A', 'B'].slice(0, n));
  });
});

describe('spells cast from among them', () => {
  it('the others go to the graveyard', () => {
    const TEXT = "Exile the top X cards of your library. You may cast instant and sorcery spells with mana value X or less from among them without paying their mana costs. Then put all cards exiled this way that weren't cast into your graveyard.";
    const gain = (name: string, cost: string) => written(name, 'Sorcery', cost, 'You gain 3 life.');
    const t = playedWhole({ hands: [[readCard('Test Word', 'Sorcery', '{X}', TEXT)], []], libraries: [[gain('Cheap', '{1}'), gain('Dear', '{9}'), creature('Ox', '{1}', 2, 2), creature('Deep', '{1}', 1, 1)], []] });
    t.cast(0, 'Test Word', both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: [p.body.from[0] as string] } : undefined), say(true)));
    expect([t.life(0), ...['Cheap', 'Dear', 'Ox', 'Deep'].map((n) => t.sc.find(n).zone)]).toStrictEqual([43, 'graveyard', 'graveyard', 'graveyard', 'library']);
  });
});

describe('the player whose graveyard it was', () => {
  it('mills, not you who control it now', () => {
    const TEXT = "Put target creature card from an opponent's graveyard onto the battlefield tapped under your control. Then that player mills two cards.";
    const page = (n: string) => sorcery(n, '{1}');
    const t = playedWhole({ hands: [[word(TEXT)], []], graveyards: [[], [creature('Far Ox', '{1}', 2, 2)]], libraries: [[page('M1'), page('M2'), page('M3')], [page('F1'), page('F2'), page('F3')]] });
    t.cast(0, 'Test Word', aimAt(['Far Ox']));
    expect([t.sc.find('Far Ox').controller, ...['M1', 'F1', 'F2', 'F3'].map((n) => t.sc.find(n).zone)]).toStrictEqual([0, 'library', 'graveyard', 'graveyard', 'library']);
  });
});
