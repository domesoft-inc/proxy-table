// Choices, conditions and replacements of static abilities read from invented card text and played:
// a chosen card type, protection from the chosen color, what a permanent has only while something
// happened this turn, the greatest mana value of two groups, and more that happens instead.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { legalActions } from './index.js';
import { aimAt, countersOf, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const conf = (text: string, type = 'Creature — Bird'): string[] => readings(written('Test A', type, '{2}', text, { pt: '2/2' }));
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const lib = (n: number, tag: string) => Array.from({ length: n }, (_x, i) => basic('Island', tag + ' ' + i));

describe('a card type chosen as it enters (CR 614.12, 205.2a)', () => {
  const key = readCard('Test Key', 'Artifact', '{0}', 'As Test Key enters, choose artifact, creature, or sorcery.\nSpells you cast of the chosen type cost {1} less to cast.');
  const idol = readCard('Test Idol', 'Artifact', '{2}', 'Test Idol enters tapped.');
  it('makes only spells of that type cheaper', () => {
    const t = playTable({ hands: [[key, idol, bear], []], pools: ['G', ''] });
    t.cast(0, 'Test Key', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'creature' } : undefined));
    const offered = legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'cast').map((h) => t.names([h.obj as string])[0]);
    expect(offered).toStrictEqual(['Test Bear']);
  });
  it('is not read where a word is no card type', () => {
    expect(conf('As Test A enters, choose artifact, creature, or wall.', 'Artifact')).not.toContain('understood');
  });
});

describe('protection from the chosen color (CR 702.16)', () => {
  const ward = (tail: string) => readCard('Test Ward', 'Enchantment — Aura', '{W}', 'Enchant creature\nAs Test Ward enters, choose a color.\nEnchanted creature has protection from the chosen color.' + tail);
  const shock = readCard('Test Shock', 'Instant', '{R}', 'Test Shock deals 2 damage to target creature.');
  const choose = (color: 'W' | 'R') => (p: { body: { k: string } }) => (p.body.k === 'chooseColor' ? { k: 'chooseColor' as const, color } : undefined);
  const play = (tail: string, color: 'W' | 'R') => {
    const t = playTable({ hands: [[ward(tail)], [shock]], battlefield: [[bear], []], pools: ['W', 'R'] });
    t.cast(0, 'Test Ward', (p, x) => choose(color)(p) ?? aimAt(['Test Bear'])(p, x));
    return t;
  };
  const targets = (t: PlayTable) => { t.d.act(0, { t: 'pass' }); return legalActions(t.sc.state, t.sc.lib, 1).some((h) => h.action.t === 'cast'); };
  it('stops what has that color and nothing else', () => {
    expect(targets(play('', 'R'))).toBe(false);
    expect(targets(play(" This effect doesn't remove Test Ward.", 'W'))).toBe(true);
  });
  it('of its own color it falls off, unless it says it stays', () => {
    const off = play('', 'W');
    expect([off.names(off.sc.state.zones.battlefield), see(off, 'Test Bear').keywords]).toStrictEqual([['Test Bear'], []]);
    const on = play(" This effect doesn't remove Test Ward.", 'W');
    expect([on.names(on.sc.state.zones.battlefield).sort(), see(on, 'Test Bear').keywords]).toStrictEqual([['Test Bear', 'Test Ward'], ['protection']]);
  });
  it('is not read without a choice', () => {
    expect(conf('Enchant creature\nEnchanted creature has protection from the chosen color.', 'Enchantment — Aura')).not.toStrictEqual(['understood', 'understood']);
  });
});

describe('what a permanent becomes', () => {
  it('"loses all other abilities, card types, and creature types" keeps only what is named (CR 205.1a)', () => {
    const hex = readCard('Test Hex', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.');
    const drake = readCard('Test Drake', 'Enchantment Creature — Drake', '{2}{U}', 'Flying', '3/3');
    const t = playTable({ battlefield: [[placed(hex, { attachedTo: 'Test Drake' })], [drake]] });
    expect(see(t, 'Test Drake')).toMatchObject({ types: ['artifact', 'creature'], subtypes: ['Insect'], power: 0, toughness: 1, keywords: ['indestructible'] });
  });
  it('is something else while two nonland permanents entered this turn', () => {
    const noble = readCard('Test Noble', 'Creature — Human Noble', '{1}{R}', 'As long as two or more nonland permanents entered the battlefield under your control this turn, Test Noble is a Dragon with base power and toughness 4/4, flying, and "{R}: Dragons you control get +1/+0 until end of turn."', '2/2');
    const t = playTable({ hands: [[bear, creature('Test Elk', '{G}', 1, 1)], []], battlefield: [[noble], []], pools: ['GGG', ''] });
    t.cast(0, 'Test Elk');
    expect(see(t, 'Test Noble').subtypes).toStrictEqual(['Human', 'Noble']);
    t.cast(0, 'Test Bear');
    expect(see(t, 'Test Noble')).toMatchObject({ subtypes: ['Dragon'], power: 4, toughness: 4, keywords: ['flying'] });
  });
  it('what is not printed is not counted of what entered', () => {
    expect(conf('As long as two or more creatures with power 4 or greater entered the battlefield under your control this turn, Test A has flying.')).not.toContain('understood');
  });
});

describe('amounts and conditions', () => {
  it('the greatest mana value among two groups', () => {
    const robot = readCard('Test Robot', 'Artifact Creature — Robot', '{1}', "Test Robot's power is equal to the greatest mana value among noncreature permanents you control and noncreature cards in your graveyard.", '0/3');
    const relic = (n: number) => written('Test Relic ' + n, 'Artifact', '{' + n + '}', '');
    const t = playTable({ battlefield: [[robot, relic(3)], [relic(9)]], graveyards: [[relic(5), creature('Test Whale', '{7}{U}', 8, 8)], []] });
    expect(see(t, 'Test Robot').power).toBe(5);
  });
  it('unspent mana, and fewer cards in the graveyard', () => {
    const horror = readCard('Test Horror', 'Creature — Elemental', '{1}', 'Test Horror gets +1/+1 for each unspent mana you have.', '1/1');
    const god = readCard('Test God', 'Creature — God', '{1}', "As long as there are fewer than two cards in your graveyard, Test God isn't a creature.", '6/6');
    const at = (n: number) => playTable({ battlefield: [[horror, god], []], pools: ['GGG', 'R'], graveyards: [lib(n, 'Old'), []] });
    expect(see(at(1), 'Test Horror').power).toBe(4);
    expect([see(at(1), 'Test God').types, see(at(2), 'Test God').types]).toStrictEqual([[], ['creature']]);
  });
  it('counters of any kind, and poison counters', () => {
    const boar = readCard('Test Boar', 'Creature — Boar', '{1}', 'As long as Test Boar has three or more counters on it, Test Boar has trample.', '1/1');
    const at = (counters: Record<string, number>) => see(playTable({ battlefield: [[placed(boar, { counters })], []] }), 'Test Boar').keywords;
    expect([at({ charge: 1, '+1/+1': 1 }), at({ charge: 2, '+1/+1': 1 })]).toStrictEqual([[], ['trample']]);
    const mite = readCard('Test Mite', 'Creature — Mite', '{1}', 'As long as an opponent has three or more poison counters, Test Mite has flying.', '1/1');
    const t = playTable({ battlefield: [[mite], []] });
    const poisoned = (n: number) => { const s = clone(t.sc.state); (s.players[1] as { poison: number }).poison = n; return chars(s, t.sc.lib, t.sc.id('Test Mite')).keywords; };
    expect([poisoned(2), poisoned(3)]).toStrictEqual([[], ['flying']]);
  });
});

describe('as it enters', () => {
  const pool = readCard('Test Pool', 'Land', '', "As Test Pool enters, you may pay 2 life. If you don't, it enters tapped.");
  const enter = (yes: boolean, life = 20) => {
    const t = playTable({ hands: [[pool], []], life: [life, 20] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Pool') } as never);
    t.settle(say(yes));
    return [t.sc.find('Test Pool').status.tapped, t.life(0), t.asked.length];
  };
  it('life may be paid so that it enters untapped (CR 614.1c), by a player who has it (CR 119.4)', () => {
    expect([enter(true), enter(false), enter(true, 1)]).toStrictEqual([[false, 18, 1], [true, 20, 1], [true, 1, 0]]);
  });
  it('an additional counter for each one already there', () => {
    const font = readCard('Test Font', 'Creature — Angel', '{1}{W}', 'Each other Angel you control enters with an additional +1/+1 counter on it for each Angel you already control.', '2/2');
    const angel = (n: number) => written('Test Angel ' + n, 'Creature — Angel', '{W}', '', { pt: '1/1' });
    const t = playTable({ hands: [[angel(1), angel(2), bear], []], battlefield: [[font], [angel(3)]], pools: ['WWGG', ''] });
    for (const n of ['Test Angel 1', 'Test Angel 2', 'Test Bear']) t.cast(0, n);
    expect([countersOf(t, 'Test Angel 1'), countersOf(t, 'Test Angel 2'), countersOf(t, 'Test Bear')]).toStrictEqual([1, 2, 0]);
  });
});

describe('instead (CR 614, 615)', () => {
  it('every draw but the first of your draw step is two cards', () => {
    const archive = readCard('Test Archive', 'Artifact', '{1}', 'If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.');
    const gift = readCard('Test Gift', 'Instant', '{U}', 'Draw a card.');
    const t = playTable({ hands: [[gift], []], battlefield: [[archive], []], libraries: [lib(9, 'Mine'), lib(9, 'Theirs')], pools: ['U', ''], turn: { step: 'upkeep' } });
    t.cast(0, 'Test Gift');
    expect(t.hand(0).length).toBe(2);
    const before = t.hand(0).length;
    while (t.sc.state.turn.step !== 'main1') t.d.act(t.sc.state.turn.priority as number, { t: 'pass' });
    expect(t.hand(0).length - before).toBe(1);
  });
  it('more damage to an opponent or their permanents, not to your own', () => {
    const thunder = readCard('Test Thunder', 'Creature — God', '{1}{R}', 'If another source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead.', '3/3');
    const ping = (n: number) => readCard('Test Ping ' + n, 'Instant', '{R}', 'Test Ping ' + n + ' deals 1 damage to any target.');
    const wall = creature('Test Wall', '{1}', 0, 9);
    const t = playTable({ hands: [[ping(1), ping(2), ping(3)], []], battlefield: [[thunder], [wall]], pools: ['RRR', ''] });
    t.cast(0, 'Test Ping 1', aimAt([1])); t.cast(0, 'Test Ping 2', aimAt(['Test Wall'])); t.cast(0, 'Test Ping 3', aimAt([0]));
    expect([t.life(1), t.sc.find('Test Wall').damage, t.life(0)]).toStrictEqual([38, 2, 39]);
  });
  it('damage to the equipped creature becomes counters on it', () => {
    const suit = readCard('Test Suit', 'Artifact — Equipment', '{1}', 'If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it.\nEquip {1}');
    const ping = readCard('Test Zap', 'Instant', '{R}', 'Test Zap deals 3 damage to target creature.');
    const t = playTable({ hands: [[ping], []], battlefield: [[placed(suit, { attachedTo: 'Test Bear' }), bear], []], pools: ['R', ''] });
    t.cast(0, 'Test Zap', aimAt(['Test Bear']));
    expect([countersOf(t, 'Test Bear'), t.sc.find('Test Bear').damage]).toStrictEqual([3, 0]);
  });
  it('the triggers of a Shaman or another Wizard, not its own', () => {
    const prodigy = readCard('Test Prodigy', 'Creature — Human Wizard', '{1}{R}', 'If a triggered ability of a Shaman or another Wizard you control triggers, that ability triggers an additional time.\nWhen Test Prodigy enters, you gain 1 life.', '1/1');
    const shaman = (kind: string) => readCard('Test ' + kind, 'Creature — ' + kind, '{G}', 'When Test ' + kind + ' enters, you gain 1 life.', '1/1');
    const t = playTable({ hands: [[prodigy, shaman('Shaman'), shaman('Wizard'), shaman('Elf')], []], pools: ['RRGGG', ''] });
    const gained = (name: string) => { const was = t.life(0); t.cast(0, name); return t.life(0) - was; };
    expect(['Test Prodigy', 'Test Shaman', 'Test Wizard', 'Test Elf'].map(gained)).toStrictEqual([1, 2, 2, 1]);
  });
  it('the enchanted creature stays tapped unless its controller is the monarch', () => {
    const grip = readCard('Test Grip', 'Enchantment — Aura', '{U}', "Enchant creature\nEnchanted creature doesn't untap during its controller's untap step unless that player is the monarch.");
    const run = (monarch: 0 | 1) => {
      const t = playTable({ battlefield: [[placed(grip, { attachedTo: 'Test Bear' })], [placed(bear, { tapped: true })]], libraries: [lib(3, 'Mine'), lib(3, 'Theirs')] });
      t.sc.state.monarch = monarch;
      while (t.sc.state.turn.active !== 1) t.d.act(t.sc.state.turn.priority as number, { t: 'pass' });
      return t.sc.find('Test Bear').status.tapped;
    };
    expect([run(0), run(1)]).toStrictEqual([true, false]);
  });
});
