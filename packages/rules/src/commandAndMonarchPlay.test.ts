// Exile until an opponent becomes the monarch (CR 610.3, 726), a commander put onto the battlefield and back,
// goaded for as long as a permanent is controlled (CR 701.15, 611.2b), a duration said first, one of the cards looked at on
// top, a spell exiled and cast, and "one of them".
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { becomeMonarch } from './monarch.js';
import { advance, mainOf } from './testing/advance.js';
import type { Chooser } from './testing/play.js';
import { aimAt, both, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { asCommander, basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const kill = readCard('Test Bolt', 'Instant', '{W}', 'Destroy target creature.');
const ant = creature('Test Ant', '{G}', 1, 1);
const cow = creature('Test Cow', '{1}{G}', 3, 3);

describe('"exile target creature until an opponent becomes the monarch"', () => {
  const jailer = readCard('Test Jailer', 'Creature — Human', '{W}', 'When ~ enters, you become the monarch.\nWhen ~ enters, exile target creature an opponent controls until an opponent becomes the monarch.', '2/2');
  const table = () => { const t = playTable({ players: 3, battlefield: [[], [cow], []], hands: [[jailer, kill], [], []], libraries: [deck, deck, deck] }); t.cast(0, 'Test Jailer', aimAt(['Test Cow'])); return t; };
  it('it stays away when the source leaves, and comes back with a new monarch', () => {
    const t = table();
    expect([t.sc.state.monarch, t.sc.find('Test Cow').zone]).toStrictEqual([0, 'exile']);
    t.cast(0, 'Test Bolt', aimAt(['Test Jailer']));
    expect(t.sc.find('Test Cow').zone).toBe('exile');
    becomeMonarch(t.sc.state, t.sc.lib, 2);
    expect([t.sc.find('Test Cow').zone, chars(t.sc.state, t.sc.lib, t.sc.id('Test Cow')).controller, t.sc.state.untilMonarch]).toStrictEqual(['battlefield', 1, undefined]);
  });
  it('the controller becoming it again brings nothing back', () => {
    const t = table();
    delete t.sc.state.monarch;
    becomeMonarch(t.sc.state, t.sc.lib, 0);
    expect(t.sc.find('Test Cow').zone).toBe('exile');
  });
});

describe('a commander from the command zone for a turn', () => {
  const courser = readCard('Test Courser', 'Creature — Dragon', '{2}{R}', 'When ~ enters, you may put a commander you own from the command zone onto the battlefield. It gains haste. Return it to the command zone at the beginning of the next end step.', '4/4');
  it('comes with haste, and goes back at the end step', () => {
    const t = playTable({ hands: [[courser], []], command: [[asCommander(cow)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Courser', say(true));
    expect([t.sc.find('Test Cow').zone, chars(t.sc.state, t.sc.lib, t.sc.id('Test Cow')).keywords.includes('haste')]).toStrictEqual(['battlefield', true]);
    advance(t, mainOf(1, t.sc.state.turn.number));
    expect(t.sc.find('Test Cow').zone).toBe('command');
  });
});

describe('"~ and that creature are goaded for as long as you control ~"', () => {
  const kang = readCard('Test Captain', 'Creature — Warrior', '{R}', 'When ~ enters, choose target creature an opponent controls. ~ and that creature are goaded for as long as you control ~.', '2/2');
  const table = () => { const t = playTable({ battlefield: [[], [cow]], hands: [[kang, kill], []], libraries: [deck, deck] }); t.cast(0, 'Test Captain', aimAt(['Test Cow'])); return t; };
  it('both, and it ends with the control', () => {
    const t = table();
    expect(t.sc.state.ruleEffects.filter((r) => r.goad).flatMap((r) => t.names(r.objs)).sort()).toStrictEqual(['Test Captain', 'Test Cow']);
    t.cast(0, 'Test Bolt', aimAt(['Test Captain']));
    expect(t.sc.state.ruleEffects.filter((r) => r.goad)).toHaveLength(0);
  });
  it('longer than until your next turn', () => {
    const t = table();
    advance(t, mainOf(0, t.sc.state.turn.number));
    expect(t.sc.state.ruleEffects.filter((r) => r.goad).flatMap((r) => t.names(r.objs)).sort()).toStrictEqual(['Test Captain', 'Test Cow']);
  });
});

describe('a duration said first for a list', () => {
  it('each of them has it', () => {
    const drake = readCard('Test Drake', 'Creature — Dragon', '{2}{R}', "When ~ enters, choose target creature an opponent controls. For as long as ~ remains on the battlefield, gain control of that permanent, it loses all abilities, and it can't attack or block.", '4/4');
    const bird = readCard('Test Bird', 'Creature — Bird', '{W}', 'Flying', '1/1');
    const t = playTable({ battlefield: [[], [bird]], hands: [[drake, kill], []] });
    t.cast(0, 'Test Drake', aimAt(['Test Bird']));
    const d = () => { const x = chars(t.sc.state, t.sc.lib, t.sc.id('Test Bird')); return [x.controller, x.keywords.length]; };
    expect(d()).toStrictEqual([0, 0]);
    t.cast(0, 'Test Bolt', aimAt(['Test Drake']));
    expect(d()).toStrictEqual([1, 1]);
  });
  it('is not read when one of them cannot have it', () => {
    expect(readings(written('Test Odd', 'Creature — Cat', '{W}', 'When ~ enters, for as long as ~ remains on the battlefield, gain control of target creature, draw a card, and it can\'t block.', { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('one of the cards on top, the rest on the bottom', () => {
  it('as many as the power of what entered', () => {
    const crop = readCard('Test Crop', 'Enchantment', '{1}{G}', "Whenever a creature you control enters, you may look at the top X cards of your library, where X is that creature's power. If you do, put one of those cards on top of your library and the rest on the bottom of your library in any order.");
    const t = playTable({ battlefield: [[crop], []], hands: [[cow], []], libraries: [[basic('Island'), basic('Swamp'), basic('Plains'), basic('Mountain')], []] });
    t.cast(0, 'Test Cow', both(say(true), (p, x) => (p.body.k === 'chooseObjects' && p.body.from.length === 3 ? pick('Plains')(p, x) : undefined)));
    expect(t.names([...(t.sc.state.zones.library[0] ?? [])].reverse())).toStrictEqual(['Plains', 'Mountain', 'Island', 'Swamp']);
  });
});

describe('a spell countered, exiled and cast', () => {
  const thief = readCard('Test Thief', 'Creature — Dragon', '{2}{U}', "Flash\nWhen ~ enters, if you cast it, counter target spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard, then you may cast it without paying its mana cost.", '4/3');
  const play = (yes: boolean) => {
    const t = playTable({ hands: [[cow], [thief]], libraries: [deck, deck] });
    t.put(0, 'Test Cow');
    t.d.pass(0);
    t.cast(1, 'Test Thief', both(aimAt(['Test Cow']), say(yes)));
    return [t.sc.find('Test Cow').zone, t.sc.find('Test Cow').controller];
  };
  it('cast by the one who countered it, or left in exile', () => {
    expect([play(true), play(false)[0]]).toStrictEqual([['battlefield', 1], 'exile']);
  });
});

describe('"you may sacrifice one of them. If you do, ..."', () => {
  const fury = readCard('Test Fury', 'Enchantment', '{3}{R}', 'Whenever one or more creatures you control deal combat damage to a player, you may sacrifice one of them. If you do, reveal cards from the top of your library until you reveal a creature card that shares a creature type with the sacrificed creature. Put that card onto the battlefield and the rest on the bottom of your library in a random order.');
  const cat = (n: string) => readCard(n, 'Creature — Cat', '{G}', '', '1/1');
  const dog = (n: string) => readCard(n, 'Creature — Dog', '{G}', '', '1/1');
  const play = (choose: Chooser) => {
    const t = playTable({ battlefield: [[fury, cat('Test Cat'), dog('Test Dog'), cat('Test Idler')], []], libraries: [[basic('Island'), dog('Test Pup'), cat('Test Kitten')], []] });
    fight(t, [['Test Cat', 1], ['Test Dog', 1]], [], choose);
    return t;
  };
  it('one that dealt the damage, and the card is of its type', () => {
    const t = play(both(say(true), (p, x) => (p.body.k === 'chooseObjects' && x.names(p.body.from).includes('Test Cat') ? pick('Test Cat')(p, x) : undefined)));
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.from.length] : []))[0]).toBe(2);
    expect([t.sc.find('Test Cat').zone, t.sc.find('Test Kitten').zone, t.sc.find('Test Pup').zone]).toStrictEqual(['graveyard', 'battlefield', 'library']);
  });
  it('declined, nothing is revealed', () => {
    expect(play(say(false)).sc.find('Test Kitten').zone).toBe('library');
  });
});

describe('"if its power is greater than each other creature\'s power"', () => {
  it('its controller may draw; not with a tie', () => {
    const elder = readCard('Test Elder', 'Creature — Elf', '{1}{G}', "Whenever another creature enters, its controller may draw a card if its power is greater than each other creature's power.", '2/3');
    const play = (c: typeof cow, name: string) => { const t = playTable({ battlefield: [[elder], []], hands: [[c], []], libraries: [deck, deck] }); t.cast(0, name, say(true)); return t.hand(0).length; };
    expect([play(cow, 'Test Cow'), play(creature('Test Bee', '{G}', 2, 2), 'Test Bee')]).toStrictEqual([1, 0]);
  });
});

describe('"When the creature an opponent controls dies this turn, if you control your commander, ..."', () => {
  const duel = readCard('Test Duel', 'Instant', '{G}', 'Put a +1/+1 counter on target creature you control. Then it fights target creature an opponent controls. When the creature an opponent controls dies this turn, if you control your commander, you become the monarch.');
  const play = (mine: Parameters<typeof asCommander>[0]) => {
    const t = playTable({ battlefield: [[mine], [ant]], hands: [[duel], []] });
    t.cast(0, 'Test Duel', aimAt(['Test Cow'], ['Test Ant']));
    return [t.sc.find('Test Ant').zone, t.sc.state.monarch];
  };
  it('only with the commander there', () => {
    expect([play(asCommander(cow)), play(cow)]).toStrictEqual([['graveyard', 0], ['graveyard', undefined]]);
  });
});
