// Nine more cards of the precons, each played with an invented card of the same wording and compared with
// what the Comprehensive Rules make of it: the nineteenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, pt: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, 'Creature — Insect', cost, text, pt);
const spell = (name: string, text: string, cost = '{0}', type = 'Instant'): CardSpec => readCard('Test ' + name, type, cost, text);
const lands = (n = 9, of = 'Test Field'): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Plains', of + i));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const tapped = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;
const doom = spell('Doom', 'Destroy target permanent.');
const field = (t: PlayTable, seat: number, type: string) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.controller === seat && d.types.includes(type as never));

describe('a sorcery with changeling and retrace that counts the land cards in the graveyard (CR 702.81a, 111.4)', () => {
  const card = spell('Mold', 'Changeling\nCreate an X/X colorless Shapeshifter creature token with changeling and deathtouch, where X is the number of land cards in your graveyard.\nRetrace', '{2}', 'Kindred Sorcery — Shapeshifter');
  it('cast from the graveyard, the land card discarded for it counts, and it goes back there', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[basic('Forest', 'Test Wood'), ox('Ox')], []], graveyards: [[card, basic('Island', 'Test Pond')], []], pools: ['CC', ''] } as never);
    t.cast(0, 'Test Mold');
    const [token] = field(t, 0, 'creature');
    expect(token).toMatchObject({ power: 2, toughness: 2, colors: [] });
    expect(token?.keywords).toEqual(expect.arrayContaining(['changeling', 'deathtouch']));
    expect([t.sc.find('Test Mold').zone, t.sc.find('Test Wood').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'graveyard', 1]);
    // The size was set as it was made (CR 608.2h): one land card fewer changes nothing.
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Wood'), to: 'exile', pos: 'top', controller: 0, tapped: false } } as never);
    expect(field(t, 0, 'creature')[0]?.power).toBe(2);
  });
  it('with no land card in the hand it is not offered from the graveyard', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Ox')], []], graveyards: [[card], []], pools: ['CC', ''] } as never);
    expect(viewFor(t.sc.state, t.sc.lib, 0).myActions.some((a) => a.obj === t.sc.id('Test Mold'))).toBe(false);
  });
});

describe('"lands you control enter untapped", "whenever you attack a player, create a Lander token" (CR 614.1d, 508.3e, 111.10)', () => {
  const scout = being('Scout', '3/3', 'Lands you control enter untapped.\nWhenever you attack a player, create a Lander token.');
  it('a land put onto the battlefield tapped by its Lander enters untapped; the opponent\'s does not', () => {
    const t = playTable({ libraries: [[basic('Forest', 'Test Wood'), ...lands()], lands()], hands: [[spell('Trek', 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.')], [spell('Hike', 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.')]], battlefield: [[scout], []] });
    t.cast(0, 'Test Trek', pick('Test Wood'));
    expect(tapped(t, 'Test Wood')).toBe(false);
    t.d.pass(0);
    t.cast(1, 'Test Hike', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect(field(t, 1, 'land').map((d) => t.sc.state.objects[d.id]?.status.tapped)).toStrictEqual([true]);
  });
  it('once for each player attacked, however many attack them', () => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], battlefield: [[scout, ox('Ox'), ox('Elk')], [], []] });
    fight(t, [['Test Scout', 1], ['Test Ox', 1], ['Test Elk', 2]]);
    expect(field(t, 0, 'artifact').filter((d) => d.name === 'Lander').length).toBe(2);
    expect(lives(t)).toStrictEqual([40, 35, 38]);
    expect(t.asked.map((p) => p.body.k)).not.toContain('resolveByHand');
  });
});

describe('a Lander token is known without an entry in the card folder (CR 111.10u)', () => {
  it('sacrificed for {2}, it fetches a basic land card tapped', () => {
    const t = playTable({ libraries: [[basic('Forest', 'Test Wood'), readCard('Test Cave', 'Land', '', '{T}: Add {C}.'), ...lands()], lands()], hands: [[spell('Launch', 'Create a Lander token.')], []] });
    t.cast(0, 'Test Launch');
    const [ship] = field(t, 0, 'artifact');
    expect(ship).toMatchObject({ name: 'Lander', subtypes: ['Lander'], colors: [] });
    t.d.act(0, { t: 'activate', obj: ship?.id as string, ability: 0 });
    t.settle(pick('Test Wood'));
    expect([field(t, 0, 'artifact').length, t.sc.find('Test Wood').zone, tapped(t, 'Test Wood'), t.sc.find('Test Cave').zone]).toStrictEqual([0, 'battlefield', true, 'library']);
  });
});

describe('"when this land enters, sacrifice it. When you do, search ... and you gain 1 life" (CR 603.12)', () => {
  const stage = readCard('Test Stage', 'Land', '', 'When this land enters, sacrifice it. When you do, search your library for a basic Island, Swamp, or Mountain card, put it onto the battlefield tapped, then shuffle and you gain 1 life.');
  const start = (hand: CardSpec[] = []): PlayTable => {
    const t = playTable({ libraries: [[basic('Swamp', 'Test Bog'), basic('Forest', 'Test Wood'), ...lands()], lands()], hands: [[stage, ...hand], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Stage'), face: 'front' });
    return t;
  };
  it('found or not, the life is gained; only the three types are offered', () => {
    const t = start();
    t.settle(pick('Test Bog'));
    expect([t.sc.find('Test Stage').zone, t.sc.find('Test Bog').zone, tapped(t, 'Test Bog'), lives(t)[0]]).toStrictEqual(['graveyard', 'battlefield', true, 41]);
    const search = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(search?.body).toMatchObject({ min: 0, max: 1 });
    expect(search?.body.k === 'chooseObjects' && search.body.from.length).toBe(1);
    const none = start();
    none.settle((p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined));
    expect([none.sc.find('Test Bog').zone, lives(none)[0]]).toStrictEqual(['library', 41]);
  });
  it('destroyed first, it is not sacrificed and nothing follows', () => {
    const t = start([doom]);
    t.cast(0, 'Test Doom', aimAt(['Test Stage']));
    expect([t.sc.find('Test Stage').zone, t.sc.find('Test Bog').zone, lives(t)[0]]).toStrictEqual(['graveyard', 'library', 40]);
  });
});

describe('"each player chooses six lands they control, then sacrifices the rest" and 6 damage to each creature (CR 101.4, 701.21a)', () => {
  it('who has six or fewer keeps them all; the rest go at once, and tough creatures live', () => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[spell('Ruin', 'Each player chooses six lands they control, then sacrifices the rest. ~ deals 6 damage to each creature.', '{0}', 'Sorcery')], [], []], battlefield: [[...lands(8, 'Test Mine'), ox('Giant', 1, 7)], [...lands(4, 'Test Theirs'), ox('Ox')], lands(7, 'Test Last')] });
    t.cast(0, 'Test Ruin', (p) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(-6) } : undefined));
    expect([0, 1, 2].map((s) => field(t, s, 'land').length)).toStrictEqual([6, 4, 6]);
    expect([t.sc.find('Test Mine0').zone, t.sc.find('Test Mine7').zone]).toStrictEqual(['graveyard', 'battlefield']);
    expect([t.sc.find('Test Giant').zone, t.sc.find('Test Giant').damage, t.sc.find('Test Ox').zone]).toStrictEqual(['battlefield', 6, 'graveyard']);
  });
});

describe('"whenever you sacrifice a land, create a tapped token that\'s a copy of this creature if ..." (CR 603.4, 707.2, 608.2h)', () => {
  const swarm = being('Swarm', '4/4', "Flying\nWhenever you sacrifice a land, create a tapped token that's a copy of this creature if seven or more land cards are in your graveyard. Otherwise, create a tapped 1/1 black Insect creature token with flying.");
  const altar = readCard('Test Altar', 'Artifact', '{1}', 'Sacrifice a land: You gain 1 life.');
  const run = (n: number, kill = false): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[doom], []], graveyards: [lands(n, 'Test Old'), []], battlefield: [[swarm, altar, basic('Forest', 'Test Wood')], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Altar'), ability: 0 } as never);
    for (let i = 0; i < 4 && t.sc.state.pending; i++) { const p = t.sc.state.pending.prompts[0]; if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default as never }); }
    if (kill) t.cast(0, 'Test Doom', aimAt(['Test Swarm']));
    t.settle();
    return t;
  };
  const made = (t: PlayTable) => field(t, 0, 'creature').filter((d) => t.sc.state.objects[d.id]?.kind === 'token').map((d) => [d.name, d.power, d.keywords.includes('flying'), t.sc.state.objects[d.id]?.status.tapped]);
  it('the land just sacrificed is the seventh', () => {
    expect(made(run(6))).toStrictEqual([['Test Swarm', 4, true, true]]);
    expect(made(run(5))).toStrictEqual([['Insect', 1, true, true]]);
  });
  it('gone by then, it is copied as it last was', () => { expect(made(run(6, true))).toStrictEqual([['Test Swarm', 4, true, true]]); });
});

describe('kicked, "search your library for a land card with a basic land type" (CR 702.33, 305.6)', () => {
  const imp = being('Imp', '2/1', 'Kicker {G}\nWhen this creature enters, if it was kicked, search your library for a land card with a basic land type, reveal it, put it into your hand, then shuffle.\n{R}, {T}, Sacrifice a land: Draw a card.', '{1}');
  const cast = (yes: boolean): PlayTable => {
    const t = playTable({ libraries: [[readCard('Test Grove', 'Land — Forest Plains', '', ''), readCard('Test Cave', 'Land', '', '{T}: Add {C}.'), ox('Ox'), ox('Elk')], lands()], hands: [[imp], []], pools: ['GG', ''] } as never);
    t.cast(0, 'Test Imp', both(say(yes), pick('Test Grove')));
    return t;
  };
  it('a nonbasic land with a type is found, one with none is not offered', () => {
    const t = cast(true);
    expect(t.sc.find('Test Grove').zone).toBe('hand');
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.from.length] : []))).toContain(1);
  });
  it('not kicked, nothing is searched', () => { expect(cast(false).sc.find('Test Grove').zone).toBe('library'); });
});

describe('"sacrifice ~ unless you sacrifice a land" and a draw for land cards put into the graveyard (CR 118.12, 603.2c)', () => {
  const frog = being('Frog', '6/6', 'Deathtouch\nAt the beginning of your upkeep, sacrifice ~ unless you sacrifice a land.\nYou may play an additional land on each of your turns.\nWhenever one or more land cards are put into your graveyard from anywhere, draw a card.');
  const upkeep = (yes: boolean, n = 1): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], battlefield: [[frog, ...lands(n, 'Test Mine')], []], turn: { active: 1, step: 'end', priority: 1 } });
    for (let i = 0; i < 20 && !(t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'upkeep'); i++) t.d.pass(t.sc.state.turn.priority as number);
    t.settle(both(say(yes), (p) => (yes && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    return t;
  };
  it('a land sacrificed keeps it and draws a card; none, or no land, and it goes', () => {
    const paid = upkeep(true, 2);
    expect([paid.sc.find('Test Frog').zone, field(paid, 0, 'land').length, paid.hand(0).length]).toStrictEqual(['battlefield', 1, 1]);
    expect(upkeep(false).sc.find('Test Frog').zone).toBe('graveyard');
    expect(upkeep(true, 0).sc.find('Test Frog').zone).toBe('graveyard');
  });
  it('two at once draw one card, from the hand and from the library alike', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Purge', 'Discard two cards.'), spell('Slide', 'Mill three cards.'), basic('Island', 'Test Pond'), basic('Island', 'Test Lake')], []], battlefield: [[frog], []] });
    t.cast(0, 'Test Purge', pick('Test Pond', 'Test Lake'));
    expect(t.hand(0)).toHaveLength(2);
    t.cast(0, 'Test Slide');
    expect(t.hand(0)).toHaveLength(2);
  });
});

describe('"~ deals X damage to any target. Put up to X land cards from your hand and/or graveyard onto the battlefield tapped" (CR 107.3a, 608.2c)', () => {
  const run = (x: number, choose: Chooser): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Rage', '~ deals X damage to any target. Put up to X land cards from your hand and/or graveyard onto the battlefield tapped.', '{X}{G}', 'Sorcery'), basic('Forest', 'Test Wood'), ox('Ox')], []], graveyards: [[basic('Island', 'Test Pond'), basic('Island', 'Test Lake')], []], pools: ['GGG', ''] } as never);
    t.cast(0, 'Test Rage', both((p) => (p.body.k === 'x' ? { k: 'x', x } : undefined), aimAt([1]), choose));
    return t;
  };
  it('one of each zone, tapped', () => {
    const t = run(2, pick('Test Wood', 'Test Lake'));
    expect([lives(t)[1], field(t, 0, 'land').map((d) => [d.name, t.sc.state.objects[d.id]?.status.tapped]).sort(), t.sc.find('Test Pond').zone]).toStrictEqual([38, [['Test Lake', true], ['Test Wood', true]], 'graveyard']);
  });
  it('with X 0 nothing is dealt and nothing put', () => { expect([lives(run(0, () => undefined))[1], field(run(0, () => undefined), 0, 'land').length]).toStrictEqual([40, 0]); });
});

describe('"whenever you sacrifice another nontoken permanent during your turn, put a number of +1/+1 counters equal to its power ..." (CR 603.2, 608.2h, 113.7a)', () => {
  const herd = readCard('Test Herder', 'Legendary Creature — Insect Druid', '{1}', "Flying\nYou may play lands from your graveyard.\nWhenever you sacrifice another nontoken permanent during your turn, put a number of +1/+1 counters equal to Test Herder's power on up to one other target creature.", '2/5');
  const run = (kill: boolean, seat = 0): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[doom, spell('Offer', 'Sacrifice a land.')], []], graveyards: [[basic('Island', 'Test Pond')], []], battlefield: [[herd, ox('Ox'), basic('Forest', 'Test Wood')], []], turn: { active: seat, step: 'main1', priority: seat } });
    if (seat !== 0) t.d.pass(seat);
    t.put(0, 'Test Offer');
    while (t.sc.find('Test Wood').zone === 'battlefield') t.d.pass(t.sc.state.turn.priority as number);
    for (let i = 0; i < 4 && t.sc.state.pending; i++) { const p = t.sc.state.pending.prompts[0]; if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: (aimAt(['Test Ox'])(p, t) ?? p.default) as never }); }
    if (kill) t.cast(0, 'Test Doom', aimAt(['Test Herder']));
    t.settle();
    return t;
  };
  it('as strong as it is, or last was; not in another player\'s turn', () => {
    expect([countersOf(run(false), 'Test Ox'), countersOf(run(true), 'Test Ox'), countersOf(run(false, 1), 'Test Ox')]).toStrictEqual([2, 2, 0]);
  });
  it('a land is played from the graveyard, as the land for the turn', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[basic('Forest', 'Test Wood')], []], graveyards: [[basic('Island', 'Test Pond')], []], battlefield: [[herd], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Pond'), face: 'front' });
    expect(t.sc.find('Test Pond').zone).toBe('battlefield');
    expect(viewFor(t.sc.state, t.sc.lib, 0).myActions.some((a) => a.action.t === 'playLand')).toBe(false);
  });
});
