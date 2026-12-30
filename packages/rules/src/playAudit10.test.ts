// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the tenth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, token, type CardSpec } from './testing/scenario.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = '', cost = '{0}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const thing = (name: string, type: string, text: string, cost = '{0}'): CardSpec => readCard(name, type, cost, text);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{0}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const doom = spell('Test Doom', 'Destroy target permanent.');
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const choices = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : []));
const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
/** What stands on the battlefield, each with who controls it and its size. */
const sizes = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => { const d = chars(t.sc.state, t.sc.lib, id); return d.controller + ' ' + d.name + (d.power === null ? '' : ' ' + d.power + '/' + d.toughness); }).sort();
const counters = (t: PlayTable, name: string): number[] => t.sc.all(name).map((o) => o.counters['+1/+1'] ?? 0);

describe('permanents entering at the same moment do not see each other as already there (CR 614.12, 603.6a)', () => {
  const raise = spell('Test Dawn', 'Return all creature cards from your graveyard to the battlefield.');
  const back = (graves: CardSpec[], own: CardSpec[] = [], choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[raise], []], graveyards: [graves, []], battlefield: [own, []] });
    t.cast(0, 'Test Dawn', choose);
    return t;
  };
  const herd = (words: string): CardSpec => being('Test Herder', 'Human', '1/1', 'Test Herder enters with a +1/+1 counter on it for each ' + words + ' you control.');
  it('"enters with a counter for each other creature you control" counts those that were there, wherever it stands among them', () => {
    for (const words of ['other creature', 'creature']) {
      for (const graves of [[herd(words), ox('Ox A'), ox('Ox B')], [ox('Ox A'), herd(words), ox('Ox B')], [ox('Ox A'), ox('Ox B'), herd(words)]]) {
        expect(counters(back(graves, [ox('Old Ox')]), 'Test Herder')).toStrictEqual([1]);
        expect(counters(back(graves), 'Test Herder')).toStrictEqual([0]);
      }
    }
  });
  it('so does one that enters as a copy of such a creature', () => {
    const mimic = being('Test Mimic', 'Shapeshifter', '0/0', 'You may have Test Mimic enter as a copy of any creature on the battlefield.');
    const t = back([ox('Ox A'), mimic, ox('Ox B')], [herd('other creature')], (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Herder')(p, x) : undefined));
    expect(counters(t, 'Test Herder')).toStrictEqual([0, 1]);
  });
  it('what one says of how others enter is not said of those entering with it; of a later one it is', () => {
    const drill = being('Test Sergeant', 'Soldier', '1/1', 'Each other creature you control enters with an additional +1/+1 counter on it.');
    const t = playTable({ libraries: lands(2), hands: [[raise, ox('Late Ox')], []], graveyards: [[drill, ox('Ox A')], []] });
    t.cast(0, 'Test Dawn');
    expect(counters(t, 'Ox A')).toStrictEqual([0]);
    const later = playTable({ libraries: lands(2), hands: [[being('Late Ox', 'Ox', '2/2')], []], battlefield: [[drill], []] });
    later.cast(0, 'Late Ox');
    expect(counters(later, 'Late Ox')).toStrictEqual([1]);
    const gate = being('Test Porter', 'Human', '1/1', 'Creatures you control enter tapped.');
    expect(back([gate, ox('Ox A')]).sc.find('Ox A').status.tapped).toBe(false);
    expect(back([ox('Ox A')], [gate]).sc.find('Ox A').status.tapped).toBe(true);
  });
  it('"enters tapped unless you control two or more other lands" does not count the lands entering with it', () => {
    const heath = thing('Test Heath', 'Land', 'Test Heath enters tapped unless you control two or more other lands.\n{T}: Add {G}.');
    const replant = spell('Test Spring', 'Return all land cards from your graveyard to the battlefield.');
    const tapped = (own: CardSpec[]): boolean => {
      const t = playTable({ libraries: lands(2), hands: [[replant], []], graveyards: [[basic('Island'), basic('Swamp'), heath], []], battlefield: [own, []] });
      t.cast(0, 'Test Spring');
      return t.sc.find('Test Heath').status.tapped;
    };
    expect([tapped([]), tapped([basic('Forest'), basic('Forest')])]).toStrictEqual([true, false]);
  });
  it('tokens made by one instruction, whatever their place among them', () => {
    const many = spell('Test Echoes', "For each creature you control, create a token that's a copy of that creature.");
    const t = playTable({ libraries: lands(2), hands: [[many], []], battlefield: [[ox('Ox A'), ox('Ox B'), herd('other creature')], []] });
    t.cast(0, 'Test Echoes');
    expect(counters(t, 'Test Herder')).toStrictEqual([0, 3]);
  });
});

describe('"it", exiled or destroyed by the same effect, is copied as it last was on the battlefield (CR 608.2h, 707.2, 111.7)', () => {
  const split = spell('Test Schism', "Exile target nonland permanent. Each player other than its controller creates a token that's a copy of it.");
  const table = (theirs: CardSpec[], aim: string, choose: Chooser = () => undefined): PlayTable => {
    const t = playTable({ players: 3, libraries: lands(3), hands: [[split], [], []], battlefield: [[ox('Test Ram', 5, 5)], theirs, []] });
    t.cast(0, 'Test Schism', both(aimAt([aim]), choose));
    return t;
  };
  it('a token that has ceased to exist', () => {
    const t = table([token('Test Calf', 3, 1)], 'Test Calf');
    expect(sizes(t)).toStrictEqual(['0 Test Calf 3/1', '0 Test Ram 5/5', '2 Test Calf 3/1']);
    expect(t.sc.state.pending).toBeNull();
  });
  it('a card, and a card that was a copy of another: what it was a copy of', () => {
    expect(sizes(table([ox()], 'Test Ox'))).toStrictEqual(['0 Test Ox 2/2', '0 Test Ram 5/5', '2 Test Ox 2/2']);
    const mimic = being('Test Mimic', 'Shapeshifter', '0/0', 'You may have Test Mimic enter as a copy of any creature on the battlefield.');
    const t = playTable({ players: 3, libraries: lands(3), hands: [[mimic, split], [], []], battlefield: [[], [ox('Test Ram', 5, 5)], []] });
    t.cast(0, 'Test Mimic', (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Ram')(p, x) : undefined));
    const was = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.controller === 0) as string;
    t.cast(0, 'Test Schism', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: was }]] } : undefined));
    expect([sizes(t), exiled(t)]).toStrictEqual([['1 Test Ram 5/5', '1 Test Ram 5/5', '2 Test Ram 5/5'], ['Test Mimic']]);
    // The tokens are the creature: nobody is asked again what they enter as a copy of.
    expect(choices(t).length).toBe(1);
  });
  it('"whenever a creature you control dies, create a token that\'s a copy of it": the token, and what was a copy', () => {
    const bier = thing('Test Bier', 'Artifact', "Whenever a nontoken creature you control dies, create a token that's a copy of it.");
    const mimic = being('Test Mimic', 'Shapeshifter', '0/0', 'You may have Test Mimic enter as a copy of any creature on the battlefield.');
    const t = playTable({ libraries: lands(2), hands: [[mimic, doom], []], battlefield: [[bier], [ox('Test Ram', 5, 5)]] });
    t.cast(0, 'Test Mimic', (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Ram')(p, x) : undefined));
    const was = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.controller === 0 && t.names([id])[0] === 'Test Ram') as string;
    t.cast(0, 'Test Doom', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: was }]] } : undefined));
    expect([sizes(t), yard(t, 0)]).toStrictEqual([['0 Test Bier', '0 Test Ram 5/5', '1 Test Ram 5/5'], ['Test Mimic', 'Test Doom']]);
    expect(choices(t).length).toBe(1);
  });
  it('what it was face down is not known: the token is left to the players, and is never the card shown', () => {
    const t = playTable({ libraries: lands(2), hands: [[split], []], battlefield: [[], [ox('Test Elk', 4, 4)]] });
    const id = t.sc.state.zones.battlefield[0] as string;
    t.sc.find('Test Elk').status.faceDown = true;
    t.cast(0, 'Test Schism', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    expect([board(t), exiled(t)]).toStrictEqual([[], ['Test Elk']]);
  });
  it('a card that was no permanent is copied as the card it is', () => {
    const wake = spell('Test Wake', "Exile target creature card from your graveyard. Create a token that's a copy of it.");
    const t = playTable({ libraries: lands(2), hands: [[wake], []], graveyards: [[ox('Test Elk', 4, 4)], []] });
    t.cast(0, 'Test Wake', aimAt(['Test Elk']));
    expect(sizes(t)).toStrictEqual(['0 Test Elk 4/4']);
  });
});

describe('a token that is a copy of an Aura enchants what its controller chooses (CR 303.4f, 303.4g)', () => {
  const split = spell('Test Schism', "Exile target nonland permanent. Each player other than its controller creates a token that's a copy of it.");
  const mantle = thing('Test Mantle', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature gets +1/+1.');
  const shrine = thing('Test Shrine', 'Artifact', 'Whenever an enchantment you control enters, you gain 1 life.');
  const table = (own: CardSpec[], third: CardSpec[], choose: Chooser = () => undefined, aura = mantle): PlayTable => {
    const t = playTable({ players: 3, libraries: lands(3), hands: [[split], [], []], battlefield: [own, [ox(), placed(aura, { attachedTo: 'Test Ox' })], third] });
    t.cast(0, 'Test Schism', both(aimAt([aura.card.name]), choose));
    return t;
  };
  it('each player chooses for their own, among what is there', () => {
    const t = table([ox('Test Ram', 5, 5), shrine], [ox('Test Elk', 4, 4)], (p, x) => (p.body.k === 'chooseObjects' ? pick(p.seat === 0 ? 'Test Ram' : 'Test Elk')(p, x) : undefined));
    expect(sizes(t)).toStrictEqual(['0 Test Mantle', '0 Test Ram 6/6', '0 Test Shrine', '1 Test Ox 2/2', '2 Test Elk 5/5', '2 Test Mantle']);
    expect([choices(t), t.life(0)]).toStrictEqual([['Choose what Test Mantle is attached to.', 'Choose what Test Mantle is attached to.'], 41]);
  });
  it('the only one it can enchant is not asked about; with none it is not created, and nothing has entered', () => {
    const own = thing('Test Mantle', 'Enchantment — Aura', 'Enchant creature you control\nEnchanted creature gets +1/+1.');
    const t = table([shrine], [ox('Test Elk', 4, 4)], undefined, own);
    expect(sizes(t)).toStrictEqual(['0 Test Shrine', '1 Test Ox 2/2', '2 Test Elk 5/5', '2 Test Mantle']);
    expect([choices(t), t.life(0)]).toStrictEqual([[], 40]);
  });
  it('an Aura that enchants a player asks which', () => {
    const curse = thing('Test Curse', 'Enchantment — Aura Curse', 'Enchant player\nAt the beginning of enchanted player\'s upkeep, that player loses 1 life.');
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Twin', "Create a token that's a copy of target enchantment.")], []], battlefield: [[curse], []] });
    t.sc.find('Test Curse').attachedTo = { player: 1 };
    t.cast(0, 'Test Twin', both(aimAt(['Test Curse']), (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined)));
    expect(t.sc.all('Test Curse').map((o) => o.attachedTo)).toStrictEqual([{ player: 1 }, { player: 1 }]);
  });
});

describe('squad and replicate do not trigger when their cost was not paid (CR 603.4, 702.157a, 702.56a)', () => {
  const crew = being('Test Crew', 'Human Soldier', '2/2', 'Squad {1}');
  const paying = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  const triggered = (t: PlayTable): number => t.sc.state.events.filter(({ e }) => e.k === 'trigger').length;
  it('squad: once for the creature that was cast, and not for the tokens', () => {
    const t = playTable({ libraries: lands(2), pools: ['CC', ''], hands: [[crew], []] });
    t.cast(0, 'Test Crew', paying(2));
    expect([board(t), triggered(t)]).toStrictEqual([['Test Crew', 'Test Crew', 'Test Crew'], 1]);
    expect(t.asked.map((p) => p.body.k)).not.toContain('orderTriggers');
  });
  it('squad paid no times, and a creature that was not cast', () => {
    const t = playTable({ libraries: lands(2), hands: [[crew], []] });
    t.cast(0, 'Test Crew', paying(0));
    expect([board(t), triggered(t)]).toStrictEqual([['Test Crew'], 0]);
    const back = playTable({ libraries: lands(2), hands: [[spell('Test Rise', 'Return target creature card from your graveyard to the battlefield.')], []], graveyards: [[crew], []] });
    back.cast(0, 'Test Rise', aimAt(['Test Crew']));
    expect([board(back), triggered(back)]).toStrictEqual([['Test Crew'], 0]);
  });
  it('replicate', () => {
    const run = (n: number): [number, number] => {
      const t = playTable({ libraries: lands(2), pools: ['CC', ''], hands: [[spell('Test Spark', 'You gain 1 life.\nReplicate {1}')], []] });
      t.cast(0, 'Test Spark', paying(n));
      return [t.life(0), triggered(t)];
    };
    expect([run(0), run(2)]).toStrictEqual([[41, 0], [43, 1]]);
  });
});

describe('squad, replicate and kicker with a cost that is not mana (CR 601.2b, 118.3)', () => {
  const crew = (cost: string): CardSpec => being('Test Crew', 'Human Soldier', '2/2', 'Squad—' + cost);
  const most = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'chooseNumber' ? [p.body.max] : []));
  const paying = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  const graves = (n: number): CardSpec[] => Array.from({ length: n }, (_, i) => ox('Ox ' + i));
  it('squad is offered as often as the cards for it are there', () => {
    const cast = (n: number, times: number): PlayTable => {
      const t = playTable({ libraries: lands(2), hands: [[crew('Exile four cards from your graveyard.')], []], graveyards: [graves(n), []] });
      t.cast(0, 'Test Crew', paying(times));
      return t;
    };
    const t = cast(9, 2);
    expect([most(t), board(t).length, exiled(t).length]).toStrictEqual([[2], 3, 8]);
    expect(most(cast(7, 1))).toStrictEqual([1]);
  });
  it('and not asked about at all when it could not be paid once', () => {
    for (const [cost, hand] of [['Exile four cards from your graveyard.', []], ['{1}, Discard a card.', []], ['{1}, Discard a card.', [ox()]]] as [string, CardSpec[]][]) {
      const t = playTable({ libraries: lands(2), pools: ['CC', ''], hands: [[crew(cost), ...hand], []], graveyards: [graves(3), []] });
      t.cast(0, 'Test Crew', paying(0));
      expect([most(t), board(t)]).toStrictEqual([hand.length === 0 ? [] : [1], ['Test Crew']]);
    }
  });
  it('a kicker that could not be paid is not asked about either; one that is mana is, since mana can still be made', () => {
    const asks = (cost: string, own: CardSpec[]): number => {
      const t = playTable({ libraries: lands(2), hands: [[spell('Test Spark', 'Kicker' + cost + '\nYou gain 1 life. If this spell was kicked, you gain 2 life instead.')], []], battlefield: [own, []] });
      t.cast(0, 'Test Spark');
      expect(t.life(0)).toBe(41);
      return questions(t).length;
    };
    expect([asks('—Sacrifice a creature.', []), asks('—Sacrifice a creature.', [ox()]), asks(' {3}', [])]).toStrictEqual([0, 1, 1]);
  });
});

describe('a spell that returns itself to a hand or puts itself into a library as it resolves (CR 608.2c, 608.2n)', () => {
  const HAND = "You gain 1 life. Return ~ to its owner's hand.";
  const TOP = "You gain 1 life. Put ~ on top of its owner's library.";
  const echo = (text: string): CardSpec => spell('Test Echo', text.replaceAll('~', 'Test Echo'));
  const top = (t: PlayTable): string | undefined => t.names(t.sc.state.zones.library[0]?.slice(-1) ?? [])[0];
  const hand = (t: PlayTable): string[] => t.names(t.sc.state.zones.hand[0] ?? []);
  it('goes there, and not to the graveyard', () => {
    const cast = (text: string): PlayTable => { const t = playTable({ libraries: lands(2), hands: [[echo(text)], []] }); t.cast(0, 'Test Echo'); return t; };
    const back = cast(HAND);
    expect([back.life(0), hand(back), yard(back, 0)]).toStrictEqual([41, ['Test Echo'], []]);
    const on = cast(TOP);
    expect([on.life(0), top(on), yard(on, 0)]).toStrictEqual([41, 'Test Echo', []]);
    expect(yard(cast('You gain 1 life.'), 0)).toStrictEqual(['Test Echo']);
  });
  it('also when it would be exiled instead of being put into a graveyard: it is not put there (CR 614.6)', () => {
    const dweller = being('Test Dweller', 'Goblin', '4/4', 'When Test Dweller enters, you may cast target instant or sorcery card with mana value 3 or less from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.');
    const cast = (text: string): PlayTable => {
      const t = playTable({ libraries: lands(2), hands: [[dweller], []], graveyards: [[echo(text)], []] });
      t.cast(0, 'Test Dweller', both(aimAt(['Test Echo']), say(true)));
      return t;
    };
    expect([hand(cast(HAND)), exiled(cast(HAND)), top(cast(TOP))]).toStrictEqual([['Test Echo'], [], 'Test Echo']);
    expect(exiled(cast('You gain 1 life.'))).toStrictEqual(['Test Echo']);
  });
  it('one cast with flashback is exiled all the same (CR 702.34a), and a copy is just gone (CR 707.10a)', () => {
    const t = playTable({ libraries: lands(2), hands: [[], []], graveyards: [[spell('Test Echo', "You gain 1 life. Return Test Echo to its owner's hand.\nFlashback {0}")], []] });
    t.cast(0, 'Test Echo');
    expect([t.life(0), hand(t), exiled(t)]).toStrictEqual([41, [], ['Test Echo']]);
    const twice = playTable({ libraries: lands(2), hands: [[spell('Test Echo', "You gain 1 life. Return Test Echo to its owner's hand.\nReplicate {0}")], []] });
    twice.cast(0, 'Test Echo', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined));
    expect([twice.life(0), hand(twice)]).toStrictEqual([42, ['Test Echo']]);
  });
});

describe('"named ~" is the name printed there, whatever a copy of it is called (CR 201.2, 201.5, 707.9b)', () => {
  const legend = being('Test Garrick', 'Human', '1/1', 'Each creature you control named Test Garrick gets +1/+0.');
  const twin = readCard('Test Ezra', 'Legendary Creature — Shapeshifter', '{0}', 'You may have Test Ezra enter as a copy of any creature you control, except its name is Test Ezra.', '0/0');
  it('a copy with another name helps those with the printed name, and not itself', () => {
    const t = playTable({ libraries: lands(2), hands: [[twin], []], battlefield: [[legend], []] });
    t.cast(0, 'Test Ezra', (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Garrick')(p, x) : undefined));
    expect(sizes(t)).toStrictEqual(['0 Test Ezra 1/1', '0 Test Garrick 3/1']);
  });
  it('two with that name help each other', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[legend, legend, ox()], [legend]] });
    expect(sizes(t)).toStrictEqual(['0 Test Garrick 3/1', '0 Test Garrick 3/1', '0 Test Ox 2/2', '1 Test Garrick 2/1']);
  });
  it('a search for "a card named ~" by such a copy', () => {
    const scout = being('Test Scout', 'Human', '1/1', 'When Test Scout enters, you may search your library for a card named Test Scout, reveal it, put it into your hand, then shuffle.');
    const t = playTable({ hands: [[twin], []], libraries: [[ox(), scout], [ox()]], battlefield: [[scout], []] });
    t.cast(0, 'Test Ezra', both(say(true), (p, x) => (p.body.k === 'chooseObjects' ? (p.body.min === 1 || p.title.includes('copy') ? pick('Test Scout')(p, x) : { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }) : undefined)));
    expect(t.names(t.sc.state.zones.hand[0] ?? [])).toStrictEqual(['Test Scout']);
  });
});

describe('questions say in plain words what is chosen (CR 608.2d)', () => {
  it('"a creature card with mana value X or less ..., where X is ~\'s power"', () => {
    const paladin = being('Test Paladin', 'Knight', '3/3', "When Test Paladin enters, you may put a creature card with mana value X or less from your hand onto the battlefield, where X is Test Paladin's power.");
    const t = playTable({ libraries: lands(2), hands: [[paladin, ox()], []] });
    t.cast(0, 'Test Paladin', say(true));
    expect(questions(t)[0]).toContain("put a creature card with mana value less than or equal to Test Paladin's power from your hand onto the battlefield");
    expect(board(t)).toStrictEqual(['Test Paladin', 'Test Ox']);
  });
  it('a target "with mana value X or less"', () => {
    const t = playTable({ libraries: lands(2), hands: [[thing('Test Lance', 'Sorcery', 'Destroy target creature with mana value X or less.', '{X}')], []], battlefield: [[], [ox(), ox('Test Elk')]], pools: ['CC', ''] });
    t.cast(0, 'Test Lance', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['Test Ox'])));
    expect(t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs.map((r) => r.text) : []))).toStrictEqual(['target creature with mana value X or less']);
  });
});

describe('a choice among several says what for (CR 608.2d)', () => {
  it('which Army gets the counters of "amass Orcs X"', () => {
    const army = (name: string): CardSpec => being(name, 'Zombie Army', '1/1');
    const t = playTable({ libraries: lands(2), hands: [[spell('Test Muster', 'Amass Orcs X, where X is the number of creatures you control.')], []], battlefield: [[army('Army A'), army('Army B')], []] });
    t.cast(0, 'Test Muster', (p, x) => (p.body.k === 'chooseObjects' ? pick('Army B')(p, x) : undefined));
    expect([choices(t), counters(t, 'Army B')]).toStrictEqual([['Choose one of these to put 2 +1/+1 counters on.'], [2]]);
  });
  it('what a card found in a library is for', () => {
    const said = (text: string): string[] => {
      const t = playTable({ libraries: lands(2), hands: [[spell('Test Map', text)], []] });
      t.cast(0, 'Test Map', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
      return choices(t);
    };
    expect(said('Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.')).toStrictEqual(['Choose up to 1 of these from your library to put onto the battlefield.']);
    expect(said('Search your library for a basic land card, reveal it, put it into your hand, then shuffle.')).toStrictEqual(['Choose up to 1 of these from your library to put into your hand.']);
    expect(said('Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.')).toStrictEqual(Array.from({ length: 2 }, () => 'Choose up to 1 of these from your library to put onto the battlefield.'));
  });
});

describe('two effects that would have another player draw say who that is (CR 616.1)', () => {
  it('with a thief of each of two players', () => {
    const thief = being('Test Thief', 'Rogue', '3/1', 'If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.');
    const t = playTable({ players: 3, libraries: lands(3), hands: [[spell('Test Study', 'Draw a card.')], [], []], battlefield: [[], [thief], [thief]] });
    t.cast(0, 'Test Study');
    expect(t.asked.flatMap((p) => (p.body.k === 'replacement' ? [p.body.options] : []))[0]).toStrictEqual(['Test Thief: Seat 2 draws instead (a card you would draw)', 'Test Thief: Seat 3 draws instead (a card you would draw)']);
  });
});

describe('a mode chosen before says when (CR 700.2)', () => {
  const kit = (words: string): string[] => {
    const box = thing('Test Kit', 'Artifact', '{0}: Choose one ' + words + ' —\n• You gain 1 life.\n• Draw a card.\n• Scry 1.');
    const t = playTable({ libraries: lands(2), battlefield: [[box], []] });
    const mode = (m: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [m] } : undefined);
    t.activate(0, 'Test Kit', 0, mode(0));
    t.activate(0, 'Test Kit', 0, mode(1));
    return t.asked.flatMap((p) => (p.body.k === 'modes' ? [p.body.texts[0] ?? ''] : []));
  };
  it('"that hasn\'t been chosen" is for good, "this turn" for the turn', () => {
    expect([kit("that hasn't been chosen")[1], kit("that hasn't been chosen this turn")[1]]).toStrictEqual(['You gain 1 life. (already chosen)', 'You gain 1 life. (already chosen this turn)']);
  });
  it('so says the refusal once none is left', () => {
    const none = (words: string): string => {
      const box = thing('Test Kit', 'Artifact', '{0}: Choose one ' + words + ' —\n• You gain 1 life.\n• Draw a card.');
      const t = playTable({ libraries: lands(2), battlefield: [[box], []] });
      for (const m of [0, 1]) t.activate(0, 'Test Kit', 0, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [m] } : undefined));
      try { t.activate(0, 'Test Kit', 0); return 'activated'; } catch (e) { return (e as Error).message; }
    };
    expect(none("that hasn't been chosen")).toMatch(/has already been chosen\.$/);
    expect(none("that hasn't been chosen this turn")).toMatch(/has already been chosen this turn\.$/);
  });
});

describe('"when you do" is called what it does while it waits on the stack (CR 603.12)', () => {
  it('in the words of the card', () => {
    const guard = being('Test Guard', 'Human', '2/2', 'When Test Guard enters, you may discard a card. When you do, draw two cards, then put a +1/+1 counter on target creature.');
    const t = playTable({ libraries: lands(2), hands: [[guard, ox()], []], battlefield: [[], [ox('Test Elk')]] });
    let called = '';
    t.cast(0, 'Test Guard', (p, x) => {
      if (p.body.k === 'targets') called = x.sc.state.objects[x.sc.state.zones.stack.at(-1) ?? '']?.stack?.text ?? '';
      return both(say(true), aimAt(['Test Guard']))(p, x);
    });
    expect([called, counters(t, 'Test Guard')]).toStrictEqual(['draw two cards, then put a +1/+1 counter on target creature', [1]]);
  });
});
