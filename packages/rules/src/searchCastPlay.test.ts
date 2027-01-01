// Searches that say more of what becomes of the card found (CR 701.23a, 608.2c, 608.2g, 401.4).
import { describe, expect, it } from 'vitest';
import { both, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { Card } from '@proxytable/shared';
import { compileCard } from './text/compile.js';
import { explainAbility } from './text/explain.js';

const elk = creature('Test Elk', '{1}{G}', 2, 2);
const ox = creature('Test Ox', '{6}', 6, 6);
const bolt = readCard('Test Spark', 'Instant', '{R}', 'You gain 3 life.');
const deck = [elk, basic('Forest'), ox, bolt, creature('Test Owl', '{1}', 1, 1)];
const noHands = (t: PlayTable): void => expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
const spell = (text: string, name = 'Test Quest'): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{G}', text);
const run = (text: string, choose: Chooser, mine: Parameters<typeof playTable>[0] = {}): PlayTable => {
  const t = playTable({ hands: [[spell(text)], []], libraries: [deck, deck], ...mine });
  t.cast(0, 'Test Quest', choose);
  noHands(t);
  return t;
};
const mine = (t: PlayTable, zone: 'hand' | 'library' | 'graveyard'): string[] => t.names(t.sc.state.zones[zone][0] ?? []);

describe('"put it onto the battlefield tapped if it\'s a land card. Otherwise, put it into your hand"', () => {
  const text = "Search your library for a creature or land card and reveal it. Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand. Then shuffle.";
  it('a land enters tapped, and nobody is asked', () => {
    const t = run(text, pick('Forest'));
    const land = t.sc.state.objects[t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Forest') ?? ''];
    expect([land?.zone, land?.status.tapped, t.asked.filter((p) => p.body.k === 'yesNo').length]).toEqual(['battlefield', true, 0]);
  });
  it('another card goes to the hand', () => expect(mine(run(text, pick('Test Elk')), 'hand')).toEqual(['Test Elk']));
});

describe('"with this spell kicked, search for something else instead"', () => {
  const text = 'Kicker {1}\nSearch your library for a basic land card. If this spell was kicked, instead search your library for a creature card. Reveal that card, put it into your hand, then shuffle.';
  it.each([[true, 'GG', 'Test Elk'], [false, 'G', 'Forest']] as const)('kicked: %s', (kicked, pool, want) => {
    const t = run(text, both(say(kicked), pick(want)), { hands: [[spell(text)], []], libraries: [deck, []], pools: [pool, ''] });
    expect(mine(t, 'hand')).toEqual([want]);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(1);
  });
});

describe('a card found and cast at once', () => {
  const text = 'Search your library for an instant card with mana value 4 or less and cast that card without paying its mana cost. Then shuffle.';
  it('is cast out of the library', () => {
    const t = run(text, both(say(true), pick('Test Spark')));
    expect([t.sc.state.players[0]?.life, mine(t, 'graveyard').sort()]).toEqual([43, ['Test Quest', 'Test Spark']]);
  });
  it('and stays there when it is not cast', () => {
    const t = run(text, both(say(false), pick('Test Spark')));
    expect([t.sc.state.players[0]?.life, mine(t, 'library').length]).toEqual([40, 5]);
  });
  const down = "Search your library for a card, exile it face down, then shuffle. If you control an artifact, you may cast the exiled card without paying its mana cost if that spell's mana value is 4 or less. Put the exiled card into your hand if it wasn't cast this way.";
  const relic = readCard('Test Relic', 'Artifact', '{1}', '');
  it('exiled face down first: cast, or put into the hand', () => {
    const cast = run(down, both(say(true), pick('Test Elk')), { hands: [[spell(down)], []], libraries: [deck, []], battlefield: [[relic], []] });
    expect([cast.sc.find('Test Elk').zone, mine(cast, 'hand')]).toEqual(['battlefield', []]);
    const not = run(down, both(say(false), pick('Test Elk')), { hands: [[spell(down)], []], libraries: [deck, []], battlefield: [[relic], []] });
    expect(mine(not, 'hand')).toEqual(['Test Elk']);
  });
  it('a dearer card, or without the artifact: into the hand', () => {
    const dear = run(down, both(say(true), (p) => (p.body.k === 'chooseObjects' && p.body.from.length === 0 ? { k: 'chooseObjects', objs: [] } : undefined), pick('Test Ox')), { hands: [[spell(down)], []], libraries: [deck, []], battlefield: [[relic], []] });
    expect(mine(dear, 'hand')).toEqual(['Test Ox']);
    expect(mine(run(down, both(say(true), pick('Test Elk')), { hands: [[spell(down)], []], libraries: [deck, []] }), 'hand')).toEqual(['Test Elk']);
  });
});

describe('back into the library', () => {
  it('third from the top', () => {
    const t = run('Search your library for a card, then shuffle and put that card third from the top.', pick('Test Ox'));
    expect(mine(t, 'library').at(-3)).toBe('Test Ox');
  });
  it('two players chosen each search their own', () => {
    let n = 0;
    const text = 'Choose two target players. Each of them searches their library for a card, then shuffles and puts that card on top.';
    const t = playTable({ hands: [[spell(text)], []], libraries: [[elk, bolt, basic('Forest')], [ox, basic('Swamp'), basic('Island')]] });
    t.cast(0, 'Test Quest', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(n++ === 0 ? 'Test Elk' : 'Test Ox')] } : undefined));
    noHands(t);
    expect([0, 1].map((s) => t.names(t.sc.state.zones.library[s] ?? []).at(-1))).toEqual(['Test Elk', 'Test Ox']);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat)).toEqual([0, 1]);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toHaveLength(0);
  });
});

describe('other wordings of a search', () => {
  it.each<[string, string, string]>([
    ['either of two names', 'Search your library for a card named Brass Newt or Iron Kettle, put it onto the battlefield tapped, then shuffle.', 'Search your library for a card named Brass Newt or Iron Kettle, put it onto the battlefield tapped. Shuffle your library.'],
    ['one of three kinds', 'Search your library for a snow permanent card, a legendary card, or a Saga card, reveal it, put it into your hand, then shuffle.', 'Search your library for a snow permanent card or a legendary card or a Saga card, reveal it, put it into your hand. Shuffle your library.'],
    ['a card revealed, then a discard', 'Search your library for an instant card and reveal that card. Put it into your hand, then discard a card at random. Then shuffle.', 'Search your library for an instant card, reveal it, put it into your hand. Discard a card at random. Shuffle your library.'],
    ['as many as were exiled', 'Exile all attacking creatures target player controls. That player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle.', 'Exile each attacking creature target player controls. That player may search their library for up to X basic land cards, put them onto the battlefield tapped, where X is the number of creatures exiled this way, then shuffle their library.'],
  ])('%s', (_n, text, said) => {
    const card = readCard('Test Quest', 'Sorcery', '{G}', 'Draw a card.');
    const read = compileCard({ ...card.card, text, cmc: 0, printings: [] } as unknown as Card, null, { names: ['Brass Newt', 'Iron Kettle'] }).faces[0]?.abilities ?? [];
    expect(read.map((a) => [a.conf, explainAbility(a)])).toEqual([['understood', said]]);
  });
});

describe('near misses stay by hand', () => {
  it.each([
    'Search your library for a creature card and cast it without paying its mana cost.',
    "Search your library for a card, exile it face down, then shuffle. You may cast the exiled card if that spell's mana value is 4 or less. Put the exiled card into your hand if it wasn't cast this way.",
    'Search your library for a snow permanent card, a legendary card, or a card with a quest counter, reveal it, put it into your hand, then shuffle.',
  ])('%s', (text) => expect(readings(written('Test Quest', 'Sorcery', '{G}', text))).not.toEqual(['understood']));
});
