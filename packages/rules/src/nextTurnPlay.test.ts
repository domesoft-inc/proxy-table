// "Can't attack during its controller's next turn", the player an ability aimed at remembered by another, a card found put under another
// player's control, an ability that works from two places, a card shown or a creature there, an Aura for creatures (CR 113.6b, 508.1c, 607.2, 611.2b, 701.23).
import { describe, expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, pick, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { beast, charm, gained, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';

const libraries = [wood('a'), wood('b')];

describe('read whole', () => {
  it.each([
    ["Whenever Test Word blocks a creature, that creature can't attack during its controller's next turn."],
    ["When Test Word enters, target creature can't attack during its controller's next turn."],
    ["When Test Word enters, you may search your library for a Forest card, put it onto the battlefield tapped under target player's control, then shuffle."],
    ['Whenever you cast a Spirit spell, you may search your library for an Aura card with enchant creature, reveal it, put it into your hand, then shuffle.'],
    ['When Test Word enters, you may reveal a Dinosaur card from your hand. If you do or if you control another Dinosaur, you gain 3 life.'],
    ['Whenever Test Word deals combat damage to a player, return target creature card from your graveyard to your hand. If her sneak cost was paid this turn, instead return that card to the battlefield.'],
  ])('%s', (text) => expect(readings(beast('Test Word', text))).toEqual(['understood']));
  it('only of a player the first ability aimed at', () => {
    expect(readings(beast('Test Word', 'When Test Word leaves the battlefield, that player gains 3 life.'))).not.toContain('understood');
    expect(readings(beast('Test Word', 'When Test Word enters, target player loses 3 life.\nWhen Test Word leaves the battlefield, that player gains 3 life.'))).toEqual(['understood', 'understood']);
  });
});

it('the ban holds in the one turn it names: not before, not after', () => {
  for (const mine of [true, false]) {
    const dust = beast('Test Dust', "When Test Dust enters, target creature can't attack during its controller's next turn.");
    const t = tableOf(mine ? [[ox('Test Prey')], []] : [[], [ox('Test Prey')]], { libraries, hands: [[dust], []] });
    t.cast(0, 'Test Dust', aimAt(['Test Prey']));
    const could: number[] = [], first = t.sc.state.turn.number;
    advance(t, (s) => s.turn.number >= first + 5, (p, x) => {
      if (p.body.k === 'attackers' && JSON.stringify(p.body).includes(x.sc.id('Test Prey'))) could.push(x.sc.state.turn.number - first);
      return p.body.k === 'attackers' ? { k: 'attackers', attacks: [] } : undefined;
    });
    expect(could).toEqual(mine ? [0, 4] : [3]);
  }
});

it('the player the first ability aimed at gains the life, whoever that was', () => {
  const scourge = beast('Test Scourge', 'When Test Scourge enters, target player loses 3 life.\nWhen Test Scourge leaves the battlefield, that player gains 3 life.');
  for (const seat of [0, 2] as const) {
    const t = tableOf([[], [], []], { players: 3, hands: [[scourge, sorcery('Test Doom', 'Destroy target creature.')], [], []] });
    expect(gained(t, seat, () => t.cast(0, 'Test Scourge', aimAt([seat])))).toBe(-3);
    const before = [0, 1, 2].map((s) => t.life(s));
    t.cast(0, 'Test Doom', aimAt(['Test Scourge']));
    expect([0, 1, 2].map((s) => t.life(s) - (before[s] as number))).toEqual([0, 1, 2].map((s) => (s === seat ? 3 : 0)));
  }
});

it('the card found enters under the player aimed at, and the searcher is the one who shuffles', () => {
  const t = tableOf([[], []], { hands: [[beast('Test Dryad', "When Test Dryad enters, you may search your library for a Forest card, put it onto the battlefield tapped under target player's control, then shuffle.")], []], libraries: [[basic('Forest'), basic('Plains')], wood('b')] });
  t.cast(0, 'Test Dryad', both(aimAt([1]), both(say(true), pick('Forest'))));
  const land = t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Forest');
  const found = land === undefined ? undefined : t.sc.state.objects[land];
  expect([found?.controller, found?.owner, found?.status?.tapped]).toEqual([1, 0, true]);
});

it('works from the battlefield and from the graveyard, once from each', () => {
  const angel = beast('Test Seraph', 'At the beginning of your upkeep, if Test Seraph is in your graveyard or on the battlefield, you may gain 1 life.');
  const turn = (where: object) => { const t = tableOf([[], []], { libraries, ...where }); return gained(t, 0, () => { advance(t, mainOf(1, t.sc.state.turn.number)); advance(t, mainOf(0, t.sc.state.turn.number), say(true)); }); };
  expect([turn({ battlefield: [[angel], []] }), turn({ graveyards: [[angel], []] }), turn({ hands: [[angel], []] })]).toEqual([1, 1, 0]);
});

it('a card shown or a creature there, and with neither nothing', () => {
  const caller = beast('Test Caller', 'When Test Caller enters, you may reveal a Dinosaur card from your hand. If you do or if you control another Dinosaur, you gain 3 life.', '2/2', 'Dinosaur');
  const saur = () => written('Test Saur', 'Creature — Dinosaur', '{1}', '', { pt: '1/1' });
  const got = (hand: boolean, there: boolean, yes: boolean) => { const t = tableOf([there ? [saur()] : [], []], { hands: [[caller, ...(hand ? [saur()] : [])], []] }); return gained(t, 0, () => t.cast(0, 'Test Caller', say(yes))); };
  expect([got(true, false, true), got(true, false, false), got(false, true, false), got(false, false, true)]).toEqual([3, 0, 3, 0]);
});

it('only an Aura for creatures is found', () => {
  const wisp = charm('Test Wisp', 'When Test Wisp enters, you may search your library for an Aura card with enchant creature, reveal it, put it into your hand, then shuffle.');
  const aura = (name: string, on: string) => written(name, 'Enchantment — Aura', '{1}', 'Enchant ' + on + '\nEnchanted ' + on + ' has indestructible.');
  for (const on of ['creature', 'land']) {
    const t = tableOf([[], []], { hands: [[wisp], []], libraries: [[aura('Test Coil', on), ...wood('a')], wood('b')] });
    t.cast(0, 'Test Wisp', on === 'creature' ? both(say(true), pick('Test Coil')) : say(true));
    expect(t.names(t.hand(0)).includes('Test Coil')).toBe(on === 'creature');
  }
});
