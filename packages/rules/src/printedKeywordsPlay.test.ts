// Keywords and designations from card text to the table: suspected (CR 701.60), bolster (CR 701.39), a Room
// fully unlocked (CR 709.5i), what the void ability word asks, jump-start (CR 702.133), casualty (CR 702.153),
// conspire (CR 702.78), provoke (CR 702.39) and champion (CR 702.72).
import { advance } from './testing/advance.js';
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { validateAnswer } from './answers.js';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, blockChoices, both, countersOf, fight, pick, playTable, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: 2 }, () => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i))), ...opts });
const words = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const say = (yes: boolean): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);
const ox = creature('Test Ox', '{W}', 2, 2);
const mouse = creature('Test Mouse', '{W}', 1, 1);

describe('Suspected (CR 701.60)', () => {
  const accuse = readCard('Test Accuse', 'Sorcery', '{W}', 'Suspect target creature. (It has menace and can’t block.)');
  it('has menace and cannot block until it is no longer suspected', () => {
    const clear = readCard('Test Clear', 'Sorcery', '{W}', 'All suspected creatures are no longer suspected.');
    const t = table({ battlefield: [[ox]], hands: [[accuse, clear]] });
    t.cast(0, 'Test Accuse', aimAt(['Test Ox']));
    expect(words(t, 'Test Ox').keywords).toContain('menace');
    expect(words(t, 'Test Ox').abilities.length).toBe(2);
    t.cast(0, 'Test Clear');
    expect(words(t, 'Test Ox').abilities.length).toBe(0);
  });
  it('a suspected creature is not among the blockers', () => {
    const t = table({ battlefield: [[mouse], [ox]], hands: [[accuse]] });
    t.cast(0, 'Test Accuse', aimAt(['Test Ox']));
    expect(blockChoices(t, [['Test Mouse', 1]])).toStrictEqual({});
    const u = table({ battlefield: [[mouse], [ox]] });
    expect(blockChoices(u, [['Test Mouse', 1]])).toStrictEqual({ 'Test Ox': ['Test Mouse'] });
  });
  it('is asked by conditions and filters', () => {
    const t = table({ battlefield: [[readCard('Test Thug', 'Creature — Human', '{B}', '{B}: If this creature is suspected, put a +1/+1 counter on it. Otherwise, suspect it.', '1/1'), readCard('Test Boss', 'Creature — Human', '{B}', 'Suspected creatures you control get +2/+0.', '1/1')]] });
    t.activate(0, 'Test Thug', 0);
    expect([countersOf(t, 'Test Thug'), words(t, 'Test Thug').power]).toStrictEqual([0, 3]);
    t.activate(0, 'Test Thug', 0);
    expect(countersOf(t, 'Test Thug')).toBe(1);
  });
});

describe('Bolster (CR 701.39a)', () => {
  const drill = readCard('Test Drill', 'Sorcery', '{W}', 'Bolster 2.');
  it('goes to the least toughness, and to one of those tied as you choose', () => {
    const t = table({ battlefield: [[ox, mouse]], hands: [[drill]] });
    t.cast(0, 'Test Drill');
    expect([countersOf(t, 'Test Ox'), countersOf(t, 'Test Mouse')]).toStrictEqual([0, 2]);
    const u = table({ battlefield: [[ox, creature('Test Cow', '{W}', 5, 2), creature('Test Wall', '{W}', 0, 4)]], hands: [[drill]] });
    u.cast(0, 'Test Drill', pick('Test Cow'));
    expect([countersOf(u, 'Test Ox'), countersOf(u, 'Test Cow'), countersOf(u, 'Test Wall')]).toStrictEqual([0, 2, 0]);
  });
});

describe('What happened to nonland permanents, for void', () => {
  const card = readCard('Test Rite', 'Sorcery', '{B}', 'If a nonland permanent left the battlefield this turn or a spell was warped this turn, you gain 3 life.');
  const lands = readCard('Test Quake', 'Sorcery', '{R}', 'Destroy target permanent.');
  it('counts a creature that died, not a land', () => {
    const t = table({ battlefield: [[ox, basic('Forest', 'Test Wood')]], hands: [[card, lands]] });
    t.cast(0, 'Test Quake', aimAt(['Test Wood']));
    t.cast(0, 'Test Rite');
    expect(t.life(0)).toBe(40);
    const u = table({ battlefield: [[ox]], hands: [[card, lands]] });
    u.cast(0, 'Test Quake', aimAt(['Test Ox']));
    u.cast(0, 'Test Rite');
    expect(u.life(0)).toBe(43);
  });
  it('counts a spell cast for its warp cost', () => {
    const t = table({ battlefield: [[]], hands: [[card, readCard('Test Ship', 'Creature — Robot', '{9}', 'Warp {1}', '4/4')]] });
    t.cast(0, 'Test Ship', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    t.cast(0, 'Test Rite');
    expect(t.life(0)).toBe(43);
  });
});

describe('Eerie: an enchantment enters, or a Room is fully unlocked (CR 709.5i)', () => {
  it('is two abilities', () => {
    const line = 'Whenever an enchantment you control enters and whenever you fully unlock a Room, you gain 1 life.';
    expect(readings(written('Test Ghost', 'Creature — Spirit', '{W}', line, { pt: '1/1' }))).toStrictEqual(['understood', 'understood']);
    const t = table({ battlefield: [[readCard('Test Ghost', 'Creature — Spirit', '{W}', line, '1/1')]], hands: [[readCard('Test Banner', 'Enchantment', '{W}', '')]] });
    t.cast(0, 'Test Banner');
    expect(t.life(0)).toBe(41);
    const room = written('Test Loft // Test Vault', 'Enchantment — Room', '{1}{B} // {4}{B}', 'You have no maximum hand size.\n\n---\n\nYou have no maximum hand size.', { layout: 'room' });
    const u = table({ battlefield: [[readCard('Test Ghost', 'Creature — Spirit', '{W}', line, '1/1')]], hands: [[room]] });
    u.cast(0, 'Test Loft // Test Vault');
    // The Room entered; one door is open.
    expect(u.life(0)).toBe(41);
    const id = u.sc.state.zones.battlefield.find((x) => u.sc.id('Test Ghost') !== x)!;
    u.d.act(0, { t: 'activate', obj: id, ability: chars(u.sc.state, u.sc.lib, id).abilities.findIndex((a) => a.ir.kind === 'activated') });
    u.settle();
    expect(u.life(0)).toBe(42);
  });
});

describe('Jump-start (CR 702.133)', () => {
  const spell = readCard('Test Idea', 'Instant', '{U}', 'You gain 2 life.\nJump-start');
  it('is cast from the graveyard for its cost and a card discarded, then exiled', () => {
    const t = table({ graveyards: [[spell]], hands: [[mouse]] });
    t.cast(0, 'Test Idea');
    expect([t.life(0), t.sc.find('Test Idea').zone, t.sc.find('Test Mouse').zone]).toStrictEqual([42, 'exile', 'graveyard']);
  });
  it('is not offered without a card to discard, and goes to the graveyard when cast from the hand', () => {
    const t = table({ graveyards: [[spell]] });
    expect(playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === t.sc.id('Test Idea'))).toBe(false);
    const u = table({ hands: [[spell]] });
    u.cast(0, 'Test Idea');
    expect(u.sc.find('Test Idea').zone).toBe('graveyard');
  });
});

describe('Casualty and conspire (CR 702.153, 702.78)', () => {
  const shipment = readCard('Test Shipment', 'Sorcery', '{B}', 'Casualty 2 (As you cast this spell, you may sacrifice a creature with power 2 or greater. When you do, copy this spell.)\nYou gain 3 life.');
  it('copies the spell when the creature is sacrificed, and only one with that much power will do', () => {
    const t = table({ battlefield: [[ox, mouse]], hands: [[shipment]] });
    t.cast(0, 'Test Shipment', say(true));
    expect([t.life(0), t.sc.find('Test Ox').zone, t.sc.find('Test Mouse').zone]).toStrictEqual([46, 'graveyard', 'battlefield']);
    const u = table({ battlefield: [[ox]], hands: [[shipment]] });
    u.cast(0, 'Test Shipment', say(false));
    expect([u.life(0), u.sc.find('Test Ox').zone]).toStrictEqual([43, 'battlefield']);
    const v = table({ battlefield: [[mouse]], hands: [[shipment]] });
    v.cast(0, 'Test Shipment', say(true));
    expect(v.life(0)).toBe(43);
  });
  it('casualty X: the copy is not legendary and starts with that much loyalty', () => {
    const planner = written('Test Planner', 'Legendary Planeswalker — Tamiyo', '{B}', "Casualty X. The copy isn't legendary and has starting loyalty X. (As you cast this spell, you may sacrifice a creature with power X. When you do, copy this spell. The copy becomes a token.)\n[+1]: You gain 1 life.", { loyalty: '3' });
    expect(readings(planner)).toStrictEqual(['understood', 'understood']);
    const run = (yes: boolean) => {
      const t = table({ battlefield: [[creature('Test Giant', '{W}', 5, 5), mouse]], hands: [[planner]] });
      t.cast(0, 'Test Planner', both(pick('Test Giant'), say(yes)));
      return t.sc.state.zones.battlefield.flatMap((id) => { const d = chars(t.sc.state, t.sc.lib, id); return d.types.includes('planeswalker') ? [[d.supertypes.length, d.counters.loyalty]] : []; }).sort();
    };
    expect([run(true), run(false)]).toStrictEqual([[[0, 5], [1, 3]], [[1, 3]]]);
  });
  it('casualty X: its caster chooses X first, and then sacrifices a creature with power X or greater (CR 601.2b)', () => {
    const planner = written('Test Planner', 'Legendary Planeswalker — Tamiyo', '{B}', "Casualty X. The copy isn't legendary and has starting loyalty X.\n[+1]: You gain 1 life.", { loyalty: '3' });
    const t = table({ battlefield: [[creature('Test Giant', '{W}', 5, 5), ox, mouse]], hands: [[planner]] });
    const from: string[][] = [];
    const most: number[] = [];
    t.cast(0, 'Test Planner', both((p, u) => {
      if (p.body.k === 'chooseNumber') { most.push(p.body.max); return { k: 'chooseNumber', n: 2 }; }
      if (p.body.k !== 'chooseObjects') return undefined;
      from.push(u.names(p.body.from).sort());
      return undefined;
    }, both(pick('Test Ox'), say(true))));
    expect([most, from]).toStrictEqual([[5], [['Test Giant', 'Test Ox']]]);
    const loyal = t.sc.state.zones.battlefield.flatMap((id) => { const d = chars(t.sc.state, t.sc.lib, id); return d.types.includes('planeswalker') ? [d.counters.loyalty] : []; }).sort();
    expect([loyal, t.sc.find('Test Ox').zone]).toStrictEqual([[2, 3], 'graveyard']);
  });
  it('conspire taps two creatures that share a color with the spell', () => {
    const plot = readCard('Test Plot', 'Sorcery', '{W}', 'You gain 3 life.\nConspire');
    const t = table({ battlefield: [[ox, mouse]], hands: [[plot]] });
    t.cast(0, 'Test Plot', say(true));
    expect([t.life(0), t.sc.find('Test Ox').status.tapped, t.sc.find('Test Mouse').status.tapped]).toStrictEqual([46, true, true]);
    const u = table({ battlefield: [[ox, creature('Test Rat', '{B}', 1, 1)]], hands: [[plot]] });
    u.cast(0, 'Test Plot', say(true));
    expect(u.life(0)).toBe(43);
  });
  it('a permanent gives conspire to the spells it speaks of', () => {
    const plan = readCard('Test Plan', 'Enchantment', '{R}', 'Each noncreature spell you cast has conspire.');
    const t = table({ battlefield: [[plan, ox, mouse]], hands: [[readCard('Test Balm', 'Sorcery', '{W}', 'You gain 3 life.')]] });
    t.cast(0, 'Test Balm', say(true));
    expect(t.life(0)).toBe(46);
  });
});

describe('Provoke and champion (CR 702.39, 702.72)', () => {
  it('provoke untaps a creature of the defending player, which must block', () => {
    const t = table({ battlefield: [[readCard('Test Bully', 'Creature — Goblin', '{R}', 'Provoke', '3/3')], [ox]] });
    t.sc.find('Test Ox').status.tapped = true;
    fight(t, [['Test Bully', 1]], [['Test Ox', 'Test Bully']], both(say(true), aimAt(['Test Ox'])));
    expect([t.sc.find('Test Ox').zone, t.life(1)]).toStrictEqual(['graveyard', 40]);
  });
  const chief = readCard('Test Chief', 'Creature — Goblin', '{R}', 'Champion a Goblin (When this enters, sacrifice it unless you exile another Goblin you control. When this leaves the battlefield, that card returns to the battlefield.)', '4/4');
  const goblin = creature('Test Goblin', '{R}', 1, 1, { subtypes: ['Goblin'] });
  it('champion exiles another of the kind, which comes back when it leaves', () => {
    const t = table({ battlefield: [[goblin, ox]], hands: [[chief, readCard('Test Doom', 'Instant', '{B}', 'Destroy target creature.')]] });
    t.cast(0, 'Test Chief', say(true));
    expect([t.sc.find('Test Goblin').zone, t.sc.find('Test Chief').zone]).toStrictEqual(['exile', 'battlefield']);
    t.cast(0, 'Test Doom', aimAt(['Test Chief']));
    expect([t.sc.find('Test Goblin').zone, t.sc.find('Test Chief').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('is sacrificed when nothing is exiled, by choice or because there is nothing', () => {
    const t = table({ battlefield: [[goblin]], hands: [[chief]] });
    t.cast(0, 'Test Chief', say(false));
    expect([t.sc.find('Test Goblin').zone, t.sc.find('Test Chief').zone]).toStrictEqual(['battlefield', 'graveyard']);
    const u = table({ battlefield: [[ox]], hands: [[chief]] });
    u.cast(0, 'Test Chief', say(true));
    expect([u.sc.find('Test Ox').zone, u.sc.find('Test Chief').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
});

describe('"it" with nothing said before is the ability\'s own source', () => {
  const run = (text: string): PlayTable => {
    const t = table({ battlefield: [[readCard('Test Golem', 'Creature — Golem', '{B}', text, '1/1'), ox]] });
    t.activate(0, 'Test Golem', 0);
    return t;
  };
  it('after a condition about it, in either branch', () => {
    expect(countersOf(run('{B}: If ~ is untapped, put a +1/+1 counter on it.'), 'Test Golem')).toBe(1);
    expect(countersOf(run('{B}: If ~ is tapped, untap it. Otherwise, put a +1/+1 counter on it.'), 'Test Golem')).toBe(1);
  });
});

describe('Craft (CR 702.167)', () => {
  const front = (materials: string) => written('Test Kiln // Test Forge', 'Artifact', '{1}', 'Craft with ' + materials + ' {2}', { back: written('Test Forge', 'Artifact Creature — Golem', '', 'Trample', { pt: '6/6' }) });
  const zoneOf = (t: PlayTable, name: string) => t.sc.find(name).zone;
  it('exiles itself and its materials, from the battlefield or the graveyard, and comes back transformed', () => {
    const t = table({ battlefield: [[front('one or more creatures'), ox]], graveyards: [[mouse]] });
    const kiln = t.sc.id('Test Kiln // Test Forge');
    t.d.act(0, { t: 'activate', obj: kiln, ability: 0 });
    t.settle(pick('Test Ox', 'Test Mouse'));
    expect([zoneOf(t, 'Test Ox'), zoneOf(t, 'Test Mouse')]).toStrictEqual(['exile', 'exile']);
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).map((d) => [d.name, d.power])).toStrictEqual([['Test Forge', 6]]);
  });
  it('is not offered without enough materials, and never takes itself', () => {
    const can = (t: PlayTable) => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate');
    expect(can(table({ battlefield: [[front('artifact')]], graveyards: [[mouse]] }))).toBe(false);
    expect(can(table({ battlefield: [[front('two creatures'), ox]] }))).toBe(false);
    expect(can(table({ battlefield: [[front('two creatures'), ox]], graveyards: [[mouse]] }))).toBe(true);
  });
  /** The table after crafting: what is given for each part, by name. */
  const crafted = (materials: string, back: string, yard: CardSpec[], ...names: string[]) => {
    const kilnBack = written('Test Forge', 'Artifact Creature — Golem', '', back, { pt: '*/*' });
    const kiln = written('Test Kiln // Test Forge', 'Artifact', '{1}', 'Craft with ' + materials + ' {2}', { back: kilnBack });
    expect([...readings(kiln), ...readings(kilnBack)]).not.toContain('none');
    const t = table({ battlefield: [[kiln, ox]], graveyards: [yard] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Kiln // Test Forge'), ability: 0 });
    t.settle(both(pick(...names), say(true)));
    return t;
  };
  const forge = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.name === 'Test Forge');
  const SIZE = "~'s power and toughness are each equal to the total power of the exiled cards used to craft it.";
  it('takes one of each of several kinds (CR 702.167b)', () => {
    const elf = written('Test Elf', 'Creature — Elf', '{G}', '', { pt: '3/3' });
    const knight = written('Test Knight', 'Creature — Knight', '{W}', '', { pt: '4/4' });
    const bull = written('Test Bull', 'Creature — Ox', '{R}', '', { pt: '2/2' });
    const t = crafted('an Elf, a Knight, and an Ox', SIZE, [elf, knight, bull, mouse], 'Test Elf', 'Test Knight', 'Test Bull');
    expect([zoneOf(t, 'Test Elf'), zoneOf(t, 'Test Knight'), zoneOf(t, 'Test Bull'), zoneOf(t, 'Test Mouse')]).toStrictEqual(['exile', 'exile', 'exile', 'graveyard']);
    expect(forge(t)?.power).toBe(3 + 4 + 2);
  });
  it('takes so many or more, only from the graveyard when it says cards', () => {
    const can = (yard: CardSpec[]) => playableActions(...(({ state, lib }) => [state, lib, 0] as const)(table({ battlefield: [[front('two or more red instant and/or sorcery cards'), written('Test Spark', 'Instant', '{R}', 'Draw a card.')]], graveyards: [yard] }).sc)).some((h) => h.action.t === 'activate');
    const spark = (name: string, cost = '{R}') => written(name, 'Instant', cost, 'Draw a card.');
    expect([can([spark('Spark A'), spark('Spark B')]), can([spark('Spark A'), spark('Blue Spark', '{U}')]), can([spark('Spark A')])]).toStrictEqual([true, false, false]);
  });
  it('two that share a card type: no others are taken (CR 205.2a)', () => {
    const kiln = front('two that share a card type');
    const rite = written('Test Rite', 'Sorcery', '{B}', 'Draw a card.');
    const golem = written('Test Golem', 'Artifact Creature — Golem', '{1}', '', { pt: '1/1' });
    const bauble = written('Test Bauble', 'Artifact', '{1}', '');
    expect(readings(kiln)).toStrictEqual(['understood']);
    const can = (yard: CardSpec[]) => { const t = table({ battlefield: [[kiln, ox]], graveyards: [yard] }); return playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate'); };
    // Not the artifact itself, which is exiled besides: a bauble alone finds no other.
    expect([can([rite]), can([bauble]), can([mouse]), can([golem]), can([rite, bauble])]).toStrictEqual([false, false, true, true, false]);
    const t = table({ battlefield: [[kiln, ox]], graveyards: [[rite, golem, bauble]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Kiln // Test Forge'), ability: 0 });
    t.settle((p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      const objs = (...names: string[]) => ({ k: 'chooseObjects' as const, objs: names.map((n) => t.sc.id(n)) });
      expect(p.body.from).not.toContain(t.sc.id('Test Rite'));
      expect([validateAnswer(t.sc.state, t.sc.lib, p, objs('Test Ox', 'Test Bauble')), validateAnswer(t.sc.state, t.sc.lib, p, p.default as never)]).toStrictEqual([expect.stringContaining('no card type in common'), null]);
      return objs('Test Golem', 'Test Bauble');
    });
    expect([zoneOf(t, 'Test Golem'), zoneOf(t, 'Test Bauble'), zoneOf(t, 'Test Ox'), forge(t)?.name]).toStrictEqual(['exile', 'exile', 'battlefield', 'Test Forge']);
    expect(readings(front('two that share a color'))).toContain('none');
  });
  it('remembers what it was crafted with, and only while that stays in exile (CR 702.167c)', () => {
    const red = written('Test Red', 'Creature — Imp', '{1}{R}', '', { pt: '2/2' });
    const blue = written('Test Blue', 'Creature — Drake', '{2}{U}', '', { pt: '5/1' });
    const other = written('Test Other', 'Creature — Bear', '{G}', '', { pt: '9/9' });
    const t = crafted('one or more', SIZE + '\n{T}: For each color among the exiled cards used to craft ~, add one mana of that color.', [red, blue, other], 'Test Red', 'Test Blue');
    expect(forge(t)?.power).toBe(7);
    const id = forge(t)!.id;
    t.sc.state.objects[id]!.controlSinceTurn = -1;
    const before = t.sc.state.players[0]!.pool.length;
    t.d.act(0, { t: 'manaAbility', obj: id, ability: 1, choice: null });
    expect(t.sc.state.players[0]!.pool.slice(before).map((u) => u.type).sort()).toStrictEqual(['R', 'U']);
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Blue'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    expect(forge(t)?.power).toBe(2);
  });
  it('a card it was crafted with can be spoken of alone, also when it has left (CR 603.10a)', () => {
    const life = crafted('creature', 'When ~ enters, you gain life equal to the mana value of the exiled card used to craft it.', [written('Test Red', 'Creature — Imp', '{4}{R}', '', { pt: '2/2' })], 'Test Red');
    expect(life.life(0)).toBe(45);
    const back = crafted('one or more', "When ~ enters, you may put an exiled creature card used to craft ~ onto the battlefield under your control tapped and attacking.", [mouse], 'Test Mouse');
    expect(zoneOf(back, 'Test Mouse')).toBe('battlefield');
  });
  it('leaves other materials by hand, and a Room is still a kind of enchantment', () => {
    expect(readings(written('Test Imp', 'Creature — Imp', '{B}', '{T}, Sacrifice a Room: Draw a card.', { pt: '1/1' }))).toStrictEqual(['understood']);
    expect(readings(written('Test Kiln', 'Artifact', '{1}', 'Craft with two that share a creature type {6}'))).toStrictEqual(['none']);
  });
});

describe('an ability finds its source where its cost put it (CR 400.7j)', () => {
  const after = (text: string, end = false): string => {
    const t = table({ battlefield: [[readCard('Test Lamp', 'Artifact', '{1}', text)]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Lamp'), ability: 0 });
    t.settle();
    if (end) advance(t, (s) => s.delayed.length === 0 && s.zones.stack.length === 0 && !s.pending);
    return t.sc.find('Test Lamp').zone;
  };
  it('moves it at once', () => {
    expect(after("Sacrifice ~: Return ~ to its owner's hand.")).toBe('hand');
    expect(after("Sacrifice ~: Shuffle ~ into its owner's library.")).toBe('library');
  });
  it('and later', () => {
    const line = "Exile ~: Return it to the battlefield under its owner's control at the beginning of the next end step.";
    expect([after(line), after(line, true)]).toStrictEqual(['exile', 'battlefield']);
  });
});

describe('a target named in a part that may not happen', () => {
  const run = (artifact: boolean): number => {
    const strike = readCard('Test Strike', 'Instant', '{G}', "Target creature you control gets +2/+0 until end of turn if you control an artifact. Then it deals damage equal to its power to target creature you don't control.");
    const wall = creature('Test Wall', '{W}', 0, 9);
    const t = table({ hands: [[strike]], battlefield: [[ox, ...(artifact ? [readCard('Test Lamp', 'Artifact', '{1}', '')] : [])], [wall]] });
    t.cast(0, 'Test Strike', aimAt(['Test Ox'], ['Test Wall']));
    return t.sc.find('Test Wall').damage;
  };
  it('is still what "it" means after it (CR 601.2c)', () => {
    expect([run(true) - run(false), run(false) > 0]).toStrictEqual([2, true]);
  });
});
