// Review fixes: what an instruction has left to do (cards drawn instead of life, a library to shuffle) is done before the next
// instruction (CR 608.2c, 614.6, 701.24a), and questions and choices that outlive a step of the way.
import { describe, expect, it } from 'vitest';
import { aimAt, both, bring, countersOf, playedWhole, playTable, readCard, say } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const LICH = 'If you would gain life, draw that many cards instead.';
const lich = readCard('Test Rule', 'Enchantment', '{1}', LICH);
const spell = (text: string, name = 'Test Spell') => readCard(name, 'Sorcery', '{1}', text);
const inZone = (t: PlayTable, zone: 'hand' | 'graveyard' | 'library') => t.names(t.sc.state.zones[zone][0] ?? []).sort();

describe('cards drawn instead of life are drawn before the next instruction', () => {
  const after = (card: ReturnType<typeof spell>) => {
    const t = playedWhole({ battlefield: [[lich], []], hands: [[card], []], libraries: [[basic('Island'), basic('Swamp')], []] });
    t.cast(0, 'Test Spell', aimAt([1]));
    return [inZone(t, 'hand'), inZone(t, 'graveyard')];
  };
  it('lifelink, then a discard', () => {
    expect(after(readCard('Test Spell', 'Sorcery', '{1}', 'Lifelink\nTest Spell deals 1 damage to target player. Discard a card.'))).toStrictEqual([[], ['Island', 'Test Spell']]);
  });
  it('life gained, then a discard', () => {
    expect(after(spell('You gain 1 life. Discard a card.'))).toStrictEqual([[], ['Island', 'Test Spell']]);
  });
});

describe('a card shuffled into its library instead', () => {
  const moth = readCard('Test Moth', 'Creature — Moth', '{1}', "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead.", '1/1');
  const deck = Array.from({ length: 20 }, (_x, i) => basic('Forest', 'Wood ' + i));
  it('is shuffled in once the milling is done, and before the draw after it', () => {
    const t = playedWhole({ hands: [[spell('Mill two cards. Draw a card.')], []], libraries: [[moth, ...deck], []] });
    const events = t.cast(0, 'Test Spell');
    const at = (k: string) => events.findIndex((e) => e.e.k === k);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
    expect(at('shuffle')).toBeLessThan(at('draw'));
    expect(inZone(t, 'graveyard').filter((n) => n.startsWith('Wood'))).toHaveLength(1);
  });
});

describe('cards from outside the game shuffled into a library', () => {
  const learn = spell('Shuffle up to four cards you own from outside the game into your library.');
  const gong = readCard('Test Gong', 'Enchantment', '{1}', 'Whenever you shuffle your library, you gain 1 life.');
  const life = (choose?: Chooser) => { const t = playedWhole({ battlefield: [[gong], []], hands: [[learn], []] }); t.cast(0, 'Test Spell', choose); return t.life(0); };
  it('an empty library is shuffled too (CR 701.24)', () => {
    expect([life(bring(creature('Test Ox', '{1}', 2, 2))), life()]).toStrictEqual([41, 41]);
  });
});

describe('a mutating spell (CR 702.140c)', () => {
  it('the question over or under can be asked again', () => {
    const boar = readCard('Test Boar', 'Creature — Boar', '{G}', 'Mutate {G}\nVigilance', '1/1');
    const t = playTable({ battlefield: [[creature('Test Ox', '{1}', 2, 2)], []], hands: [[boar], []] });
    t.put(0, 'Test Boar', both(aimAt(['Test Ox']), (p) => (p.body.k === 'modes' && p.title === 'choosing how to cast a spell' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /mutate cost/.test(x))] } : undefined)));
    t.d.run((s) => s.pending !== null);
    const was = t.sc.state.pending!.prompts[0]!;
    expect(was.body.k).toBe('yesNo');
    t.d.act(0, { t: 'fix', op: { op: 'reaskPrompt' } });
    expect({ ...t.sc.state.pending?.prompts[0], id: '' }).toStrictEqual({ ...was, id: '' });
    t.settle(say(true));
    expect(t.sc.state.zones.battlefield).toHaveLength(1);
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Boar']);
  });
});

describe('a creature spell chosen as the source of damage (CR 609.7a)', () => {
  const shift = readCard('Test Shift', 'Instant', '{1}', 'The next time a source of your choice would deal damage to you this turn, that damage is dealt to target creature instead.');
  it('is also the permanent it becomes', () => {
    const wall = creature('Test Wall', '{1}', 0, 9);
    const imp = readCard('Test Imp', 'Creature — Imp', '{1}', 'When Test Imp enters, it deals 3 damage to target player.', '1/1');
    const t = playedWhole({ battlefield: [[wall], []], hands: [[shift], [imp]], turn: { active: 1 } });
    t.put(1, 'Test Imp');
    t.d.pass(1);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Shift'), face: 'front' });
    const imps = t.sc.id('Test Imp');
    t.settle((p, x) => (p.body.k === 'chooseObjects' ? (p.body.from.includes(imps) ? { k: 'chooseObjects', objs: [imps] } : undefined)
      : p.body.k === 'targets' ? { k: 'targets', chosen: [[p.seat === 0 ? { obj: x.sc.id('Test Wall') } : { player: 0 }]] } : undefined));
    expect([t.sc.find('Test Wall').damage, t.life(0)]).toStrictEqual([3, 40]);
    expect(countersOf(t, 'Test Wall')).toBe(0);
  });
});
