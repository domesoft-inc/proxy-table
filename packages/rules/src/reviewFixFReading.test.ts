// Wordings the card-text reader took for something else than they say: one game for each.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';

import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, option, playTable, playedWhole, readCard, say } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { compileText } from './text/compile.js';

const deck = (n = 12) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const spell = (text: string, name = 'Test Spell', cost = '{0}') => readCard(name, 'Instant', cost, text);
const being = (name: string, text = '', pt = '2/2', cost = '{G}', type = 'Creature — Test') => readCard(name, type, cost, text, pt);
const shown = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const conf = (text: string, isSpell = true) => compileText(text, { isSpell }).map((a) => a.conf);
const number = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : p.body.k === 'x' ? { k: 'x', x: n } : undefined);

describe('as it enters', () => {
  it('a form it takes has its color and its card types (CR 614.1c, 105.3)', () => {
    const t = playedWhole({ hands: [[being('Shifter', 'As ~ enters, it becomes your choice of a 3/3 red creature or a 2/2 blue artifact creature with flying in addition to its other types.', '0/0')], []] });
    t.cast(0, 'Shifter', option(1));
    const d = shown(t, 'Shifter');
    expect([d.power, d.toughness, d.colors, d.types, d.keywords]).toEqual([2, 2, ['U'], ['creature', 'artifact'], ['flying']]);
  });
  it('a word of a form that is not understood is not passed over', () => {
    expect(conf('As ~ enters, it becomes your choice of a 3/3 strange creature or a 2/2 blue creature.', false)).toEqual(['none']);
  });
  it.each([
    ['sacrifice two creatures', ['Beast']],
    ['sacrifice a green creature', ['Beast']],
    ['you may sacrifice two creatures', ['Beast']],
  ])('%s: never itself (CR 614.13a)', (what, left) => {
    const t = playedWhole({ hands: [[being('Beast', 'As ~ enters, ' + what + '.')], []], battlefield: [[being('Ant')], []] });
    t.cast(0, 'Beast', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)));
    expect(there(t).filter((n) => n === 'Beast')).toEqual(left);
  });
  it('returns two lands, neither of them itself', () => {
    const t = playedWhole({ hands: [[readCard('Cave', 'Land', '', 'As ~ enters, return two lands you control to their owner\'s hand.')], []], battlefield: [[basic('Forest', 'Wood')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Cave'), face: 'front' });
    t.settle((p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(there(t)).toEqual(['Cave']);
  });
});

it('X is the number it was when the cards were exiled (CR 608.2h)', () => {
  const t = playedWhole({
    hands: [[spell('Exile the top X cards of your library, where X is the number of cards in your library. You may cast a spell with mana value X or less from among them without paying its mana cost.')], []],
    libraries: [[readCard('Boon', 'Instant', '{3}', 'You gain 5 life.'), ...deck(2)], deck()], life: [20, 20],
  });
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect(t.life(0)).toBe(25);
});

it.each(['Equipment', 'Bobblehead', 'Attraction', 'Lander', 'Food'])('what is no artifact any more is no %s (CR 205.1a, 205.3g)', (kind) => {
  const t = playedWhole({ hands: [[spell("Target artifact creature isn't an artifact until end of turn.")], []], battlefield: [[being('Golem', '', '2/2', '{2}', 'Artifact Creature — Test ' + kind)], []] });
  t.cast(0, 'Test Spell', aimAt(['Golem']));
  expect([shown(t, 'Golem').types, shown(t, 'Golem').subtypes]).toEqual([['creature'], ['Test']]);
});

it('a land type is given to a land on the battlefield only', () => {
  expect(conf('Target land card in your graveyard becomes a Swamp until end of turn.')).toEqual(['none']);
  expect(conf('Target land card in your graveyard becomes the basic land type of your choice until end of turn.')).toEqual(['none']);
  expect(conf('Target land becomes a Swamp until end of turn.')).toEqual(['understood']);
});

describe('an additional cost that may be declined (CR 601.2b, 118.8)', () => {
  const optional = (text: string) => compileText(text + '\nDraw a card.', { isSpell: true }).flatMap((a) => (a.kind === 'static' ? a.mods.map((m) => 'rule' in m && m.rule.k === 'additionalCost' && m.rule.optional === true) : []));
  it.each([
    ['As an additional cost to cast this spell, you may discard X cards.', true],
    ['As an additional cost to cast this spell, you may pay X life.', true],
    ['As an additional cost to cast this spell, you may sacrifice any number of creatures.', false],
  ])('%s', (text, yes) => { expect(optional(text)).toEqual([yes]); });
  it('an X of the mana cost is paid without it', () => {
    const t = playedWhole({ hands: [[readCard('Surge', 'Sorcery', '{X}', 'As an additional cost to cast this spell, you may pay X life.\nYou draw X cards.')], []], libraries: [deck(), deck()], life: [20, 20] });
    t.cast(0, 'Surge', both(number(3), option(0), say(false)));
    expect([t.life(0), t.hand(0).length]).toEqual([20, 3]);
  });
});

describe('a table of results', () => {
  it('reads ranges by their ends, however far they go, and no row twice', () => {
    const rows = (a: string, b: string) => conf('Roll a d20 and add the number of cards in your hand.\n' + a + ' | Draw a card.\n' + b + ' | Draw two cards.');
    expect(rows('1—999999999', '1000000000+')).toEqual(['understood']);
    expect(rows('1—999999999', '999999999+')).toEqual(['none']);
    expect(rows('5—900', '1—5')).toEqual(['none']);
  });
  it('one row is carried out, whatever is chosen in it (CR 608.2c)', () => {
    const t = playedWhole({ hands: [[spell('Choose a permanent type. Choose a number between 1 and 2. Destroy all permanents of the chosen type.')], []],
      battlefield: [[], [being('Ant'), readCard('Cog', 'Artifact', '{1}', '')]] });
    t.cast(0, 'Test Spell', both(option(0), number(2)));
    expect(there(t)).toEqual(['Ant']);
  });
  it('one row is carried out, whatever is rolled in it (CR 706.3)', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 25; seed++) {
      const t = playedWhole({ seed, hands: [[spell('Roll a d20.\n1—10 | You gain 100 life. Roll a d20.\n11—20 | You gain 1 life.')], []], life: [20, 20] });
      t.cast(0, 'Test Spell');
      seen.add(String(t.life(0)));
    }
    expect([...seen].sort()).toEqual(['120', '21']);
  });
});

describe('"with a single target if that target is you" (CR 115.7)', () => {
  const table = (aim: 0 | 1) => {
    const t = playTable({ players: 3, hands: [[], [spell('Change the target of target spell or ability with a single target if that target is you.', 'Ward Off')]], battlefield: [[readCard('Rod', 'Artifact', '{1}', '{0}: Target player loses 3 life.')], [], []], life: [20, 20, 20] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Rod'), ability: 0 });
    while (t.sc.state.pending) t.d.act(0, { t: 'answer', prompt: t.sc.state.pending.prompts[0]!.id, answer: { k: 'targets', chosen: [[{ player: aim }]] } });
    t.d.pass(0);
    return t;
  };
  it('an ability aimed at you', () => {
    const t = table(1);
    t.cast(1, 'Ward Off', (p) => (p.title.startsWith('choosing a new target') ? { k: 'targets', chosen: [[{ player: 2 }]] } : undefined));
    expect([t.life(0), t.life(1), t.life(2)]).toEqual([20, 20, 17]);
  });
  it('not one aimed at somebody else', () => {
    const t = table(0);
    expect(() => t.cast(1, 'Ward Off')).toThrow();
  });
});

describe('"it" in an instruction is what was just spoken of (CR 608.2c)', () => {
  const play = (text: string, target = 'Ant') => {
    const aura = (name: string) => readCard(name, 'Enchantment — Aura', '{0}', 'Enchant creature');
    const t = playedWhole({ hands: [[spell(text), aura('Veil'), aura('Shroud')], []], battlefield: [[being('Ant'), being('Bee')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Veil', aimAt(['Bee']));
    t.cast(0, 'Shroud', aimAt(['Bee']));
    t.cast(0, 'Test Spell', aimAt([target]));
    return t.hand(0).length;
  };
  it('an even number of counters', () => {
    expect(play('Put a +1/+1 counter on target creature. If it has an even number of counters on it, draw a card.')).toBe(0);
    expect(play('Put two +1/+1 counters on target creature. If it has an even number of counters on it, draw a card.')).toBe(1);
    expect(play('Put a +1/+1 counter on target creature. If it has an odd number of counters on it, draw a card.')).toBe(1);
  });
  it('two or more Auras', () => {
    expect(play('Tap target creature. If it is enchanted by two or more Auras, draw a card.', 'Bee')).toBe(1);
    expect(play('Tap target creature. If it is enchanted by two or more Auras, draw a card.', 'Ant')).toBe(0);
  });
  it('the Ring-bearer', () => {
    const t = playedWhole({ hands: [[spell('The Ring tempts you.', 'Lure'), spell('Tap target creature. If it is your Ring-bearer, draw a card.')], []], battlefield: [[being('Ant')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Lure');
    t.cast(0, 'Test Spell', aimAt(['Ant']));
    expect(t.hand(0).length).toBe(1);
  });
  it('the creature of the event, asked also as it triggers (CR 603.4)', () => {
    const [a] = compileText('Whenever a creature you control attacks, if it is your Ring-bearer, draw a card.');
    expect(a).toMatchObject({ kind: 'triggered', conf: 'understood', ifCond: { c: 'is', what: { t: 'it' }, filter: { designation: 'ringBearer' } } });
  });
  it('the source of an ability that has acted on nothing yet', () => {
    const t = playedWhole({ battlefield: [[being('Bear', "{0}: Draw a card. If it has an even number of counters on it, draw a card."), being('Elk', "{0}: Draw a card. If it has an odd number of counters on it, draw a card.")], []], libraries: [deck(), deck()] });
    t.activate(0, 'Bear', 0);
    expect(t.hand(0).length).toBe(2);
    t.activate(0, 'Elk', 0);
    expect(t.hand(0).length).toBe(3);
  });
  it('not its source once it has spoken of another', () => {
    const [a] = compileText("{2}: You may put a creature card from your hand onto the battlefield. If it's a Wolf, untap ~.");
    expect(a).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'may' }, { op: 'if', cond: { what: { t: 'it' } } }] } });
  });
  it('in a static ability it is the permanent itself, as before', () => {
    for (const cond of ['it has an even number of counters on it', 'it is your Ring-bearer', 'it is enchanted by two or more Auras']) {
      expect(JSON.stringify(compileText('~ has flying as long as ' + cond + '.'))).not.toMatch(/"t":"it"|"that"|"none"/);
    }
    expect(conf("~ can't attack or block unless it has an even number of counters on it.", false)).toEqual(['understood']);
  });
});

describe('the mana spent on a spell against power', () => {
  const play = (whose: string, pt: string): number => {
    const t = playedWhole({ hands: [[being('Ox', '', pt, '{2}')], []], libraries: [deck(), deck()],
      battlefield: [[being('Watcher', 'Whenever you cast a creature spell, if the amount of mana spent to cast it is greater than ' + whose + ' power, draw a card.', '1/1')], []] });
    t.cast(0, 'Ox');
    return t.hand(0).length;
  };
  it('"its" is the spell, and the name is the permanent', () => {
    expect([play('its', '4/4'), play('its', '1/1'), play("~'s", '4/4')]).toEqual([0, 1, 1]);
  });
});
