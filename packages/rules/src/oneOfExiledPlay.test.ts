// "Exile the top two cards of your library. Choose one of them. You may play that card this turn." (CR 601.2a, 608.2d): chosen as the
// effect resolves. And "if a card was ... this way", in the other ways cards say it (CR 608.2c).
import { expect, it } from 'vitest';
import { playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const elk = creature('Test Elk', '{0}', 1, 1);
const wolf = creature('Test Wolf', '{0}', 1, 1);
const bear = creature('Test Bear', '{0}', 1, 1);
const pickNamed = (t: () => ReturnType<typeof playTable>, name: string) => (p: { body: { k: string } }) => {
  const b = p.body as { k: string; from?: string[] };
  return b.k === 'chooseObjects' ? { k: 'chooseObjects' as const, objs: (b.from ?? []).filter((id) => t().names([id])[0] === name).slice(0, 1) } : undefined;
};

it('only the chosen one may be played; the other stays exiled', () => {
  const t = playTable({ pools: ['U', ''], hands: [[readCard('Test Glimpse', 'Sorcery', '{U}', 'Exile the top two cards of your library. Choose one of them. You may play that card this turn.')], []], libraries: [[elk, wolf], []] });
  t.cast(0, 'Test Glimpse', pickNamed(() => t, 'Test Wolf'));
  expect(t.names(t.sc.state.zones.exile).sort()).toEqual(['Test Elk', 'Test Wolf']);
  expect(() => t.cast(0, 'Test Elk')).toThrow();
  t.cast(0, 'Test Wolf');
  expect(t.names(t.sc.state.zones.exile)).toEqual(['Test Elk']);
});
it("another player's library, until the end of your next turn", () => {
  const t = playTable({ pools: ['U', ''], hands: [[readCard('Test Raid', 'Sorcery', '{U}', "Exile the top three cards of target opponent's library. Choose one of them. Until the end of your next turn, you may play that card.")], []], libraries: [[], [elk, wolf, bear]] });
  t.cast(0, 'Test Raid', pickNamed(() => t, 'Test Bear'));
  t.cast(0, 'Test Bear');
  expect(t.names(t.sc.state.zones.battlefield)).toEqual(['Test Bear']);
});
it('"is discarded", "at least one ... card", and said after the instruction', () => {
  const red = creature('Test Imp', '{R}', 1, 1, { colors: ['R'] });
  for (const [card, life] of [[red, 42], [elk, 40]] as const) {
    const t = playTable({ pools: ['U', ''], hands: [[readCard('Test Toss', 'Sorcery', '{U}', 'Discard a card. If a red card is discarded this way, you gain 2 life.'), card], []] });
    t.cast(0, 'Test Toss');
    expect(t.life(0)).toBe(life);
  }
  const after = readCard('Test Toll', 'Sorcery', '{U}', 'Mill two cards. You gain 2 life if at least one creature card was milled this way.');
  const t = playTable({ pools: ['U', ''], hands: [[after], []], libraries: [[elk, wolf], []] });
  t.cast(0, 'Test Toll');
  expect(t.life(0)).toBe(42);
});
it('the artifact that was put there gets the counters', () => {
  const drum = readCard('Test Drum', 'Artifact', '{1}', '{0}: You may put a creature or Vehicle card from your hand onto the battlefield. If you put an artifact onto the battlefield this way, put two +1/+1 counters on it.');
  const golem = written('Test Golem', 'Artifact Creature — Golem', '{9}', '', { pt: '1/1' });
  for (const [card, name, n] of [[golem, 'Test Golem', 2], [elk, 'Test Elk', undefined]] as const) {
    const t = playTable({ battlefield: [[drum], []], hands: [[card], []] });
    t.activate(0, 'Test Drum', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    const id = t.sc.state.zones.battlefield.find((x) => t.names([x])[0] === name)!;
    expect(t.sc.state.objects[id]?.counters['+1/+1']).toBe(n);
  }
});
it('is said so', () => expect(explainAbility(readCard('Test Said', 'Sorcery', '{U}', 'Exile the top two cards of your library, then choose one of them. You may play that card this turn.').extra[0]!)).toBe('Exile the top two cards of your library. Choose one of them. You may play it this turn.'));
it.each(['Exile the top two cards of your library. Choose two of them. You may play that card this turn.', 'Exile the top two cards of your library. An opponent chooses one of them. You may play that card this turn.'])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toEqual(['understood']);
});
