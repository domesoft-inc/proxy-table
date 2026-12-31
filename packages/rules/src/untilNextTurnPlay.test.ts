// "Until your next turn, whenever a creature attacks you, ..." (CR 603.7b): each time, until the turn of whoever made it begins;
// and "target creature without flying that's attacking you" (CR 508.1b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playTable, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const library = () => [1, 2, 3, 4, 5, 6].map((n) => sorcery('Page ' + n, '{1}'));
const elk = (name: string, more = '') => readCard(name, 'Creature — Elk', '{G}', more, '3/3');
const table = (text: string, mine: ReturnType<typeof elk>[], theirs: ReturnType<typeof elk>[]): PlayTable =>
  playTable({ hands: [[readCard('Test Word', 'Sorcery', '{0}', text)], []], battlefield: [mine, theirs], libraries: [library(), library()] });
const main = (t: PlayTable, seat: number) => { const now = t.sc.state.turn.number; t.d.run((s) => s.turn.number !== now && s.turn.active === seat && s.turn.step === 'main1' && s.turn.priority === seat, 800); };
const zone = (t: PlayTable, name: string) => t.sc.find(name).zone;

describe('"until your next turn, whenever"', () => {
  it('each time a creature becomes tapped, over the turns between, and not after', () => {
    const t = table('Until your next turn, whenever a creature becomes tapped, destroy it.', [elk('Own Elk')], [elk('Far Elk'), elk('Far Cat')]);
    t.cast(0, 'Test Word');
    main(t, 1);
    fight(t, [['Far Elk', 0], ['Far Cat', 0]]);
    expect([zone(t, 'Far Elk'), zone(t, 'Far Cat'), t.life(0)]).toStrictEqual(['graveyard', 'graveyard', 40]);
    main(t, 0);
    fight(t, [['Own Elk', 1]]);
    expect([zone(t, 'Own Elk'), t.life(1)]).toStrictEqual(['battlefield', 37]);
  });
  it('"it" is the attacker', () => {
    const t = table('Until your next turn, whenever a creature attacks you or a planeswalker you control, it gets -2/-0 until end of turn.', [], [elk('Far Elk'), elk('Far Cat')]);
    t.cast(0, 'Test Word');
    main(t, 1);
    fight(t, [['Far Elk', 0]]);
    expect([t.life(0), chars(t.sc.state, t.sc.lib, t.sc.id('Far Cat')).power]).toStrictEqual([39, 3]);
  });
  it('"those creatures" are all that attacked together', () => {
    const t = table('Until your next turn, whenever one or more creatures attack one of your opponents, those creatures get +2/+2 and gain trample until end of turn.', [elk('Own Elk'), elk('Own Cat'), elk('Own Dog')], []);
    t.cast(0, 'Test Word');
    fight(t, [['Own Elk', 1], ['Own Cat', 1]]);
    expect([t.life(1), chars(t.sc.state, t.sc.lib, t.sc.id('Own Dog')).power]).toStrictEqual([30, 3]);
  });
  it('of either of two creatures aimed at, combat damage to anything', () => {
    const t = table('Choose up to two target creatures. Until your next turn, whenever either of those creatures deals combat damage, you draw a card.', [elk('Own Elk'), elk('Own Cat'), elk('Own Dog')], [elk('Far Elk')]);
    t.cast(0, 'Test Word', aimAt(['Own Elk', 'Own Cat']));
    const held = t.hand(0).length;
    fight(t, [['Own Elk', 1], ['Own Cat', 1], ['Own Dog', 1]], [['Far Elk', 'Own Elk']]);
    expect(t.hand(0).length - held).toBe(2);
  });
  it('is explained as said', () => {
    const say = (text: string) => explainAbility(written('Test Word', 'Sorcery', '{0}', text).extra[0]!);
    expect(say('Until your next turn, whenever a creature becomes tapped, destroy it.')).toBe('Until your next turn, whenever a creature becomes tapped, destroy it.');
    expect(say('Choose target creature. Until your next turn, whenever that creature deals combat damage, draw a card.')).not.toContain('to a player');
  });
});

describe('"that\'s attacking you"', () => {
  it('is the same as "attacking you"', () => {
    const steps = (text: string) => { const a = written('Test Floe', 'Instant', '{0}', text).extra[0]; return a?.kind === 'spell' ? a.effect.steps : null; };
    const said = steps("Tap target creature without flying that's attacking you.");
    expect(said).toMatchObject([{ op: 'tap', what: { req: { filter: { types: ['creature'], not: { keyword: 'flying' }, attackingYou: true } } } }]);
    expect(written('Test Floe', 'Instant', '{0}', "Tap target creature that's attacking somebody.").extra[0]?.conf).not.toBe('understood');
  });
});
