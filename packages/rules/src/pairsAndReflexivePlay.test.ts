// "~ and target creature ..." as one subject, a reflexive "when you do" after a token or a change of
// control (CR 603.12), and an Aura or Equipment put onto the battlefield attached to what the card
// says (CR 303.4i, 301.5), read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countNamed, countersOf, pick, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const read = (text: string): string[] => readings(written('Test Words', 'Creature — Bird', '{1}', text, { pt: '1/1' }));
const has = (t: PlayTable, name: string, kw: string): boolean => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as string[]).includes(kw);

describe('it and another creature', () => {
  const captain = readCard('Test Captain', 'Creature — Bird', '{1}', '{1}: ~ and up to one other target creature you control gain flying until end of turn.', '1/1');
  it('acts on both, and on itself alone when nothing else is chosen', () => {
    const table = (): PlayTable => playTable({ battlefield: [[captain, creature('Test Elf', '{1}', 1, 1)], [creature('Test Orc', '{1}', 2, 2)]] });
    const t = table();
    t.activate(0, 'Test Captain', 0, aimAt(['Test Elf']));
    expect([has(t, 'Test Captain', 'flying'), has(t, 'Test Elf', 'flying'), has(t, 'Test Orc', 'flying')]).toStrictEqual([true, true, false]);
    const alone = table();
    alone.activate(0, 'Test Captain', 0, aimAt([]));
    expect([has(alone, 'Test Captain', 'flying'), has(alone, 'Test Elf', 'flying')]).toStrictEqual([true, false]);
  });
  it('lets two creatures fight each other', () => {
    const t = playTable({ hands: [[readCard('Test Duel', 'Sorcery', '{1}', "Target creature you control and target creature an opponent controls fight each other.")], []], battlefield: [[creature('Test Elf', '{1}', 1, 3)], [creature('Test Orc', '{1}', 2, 1)]] });
    t.cast(0, 'Test Duel', aimAt(['Test Elf'], ['Test Orc']));
    expect([t.sc.find('Test Elf').damage, t.sc.find('Test Orc').zone]).toStrictEqual([2, 'graveyard']);
  });
  it('becomes a copy and sends both to attack', () => {
    const mime = readCard('Test Mime', 'Creature — Wizard', '{1}', 'At the beginning of combat on your turn, you may have ~ become a copy of another target creature you control until end of turn, except its name is ~. If you do, ~ and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able.', '1/1');
    const t = playTable({ libraries: [lands(3), lands(3)], battlefield: [[mime, creature('Test Orc', '{1}', 3, 3)], []] });
    t.d.run((s) => s.turn.step === 'beginCombat' && s.pending !== null);
    t.settle(both(aimAt(['Test Orc']), say(true)));
    const mimic = chars(t.sc.state, t.sc.lib, t.sc.id('Test Mime'));
    expect([mimic.name, mimic.power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Orc')).power, mimic.keywords.includes('haste')]).toStrictEqual(['Test Mime', 5, 5, true]);
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const p = t.sc.state.pending!.prompts[0]!;
    expect(t.d.refuse(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [] } })).toBeTruthy();
  });
});

describe('when you do, when they do', () => {
  const forum = readCard('Test Forum', 'Enchantment', '{1}', 'At the beginning of your upkeep, create a 2/1 white and black Inkling creature token with flying. When you do, return up to one target Aura or Equipment card from your graveyard to the battlefield attached to that token.');
  const strap = readCard('Test Strap', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}');
  const run = (card: CardSpec): PlayTable => {
    const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[forum], []], graveyards: [[card], []], turn: { active: 1 } });
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'upkeep' && s.zones.stack.length > 0);
    t.settle(aimAt([card.card.name]));
    return t;
  };
  it('returns the Equipment attached to the token just made', () => {
    const t = run(strap);
    expect(t.sc.find('Test Strap').attachedTo).toStrictEqual({ obj: t.sc.id('Inkling') });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Inkling')).power).toBe(3);
  });
  it('leaves an Aura that cannot enchant the token where it is, and attaches one that can', () => {
    const web = readCard('Test Web', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature has reach.');
    const root = readCard('Test Root', 'Enchantment — Aura', '{1}', 'Enchant land\nEnchanted land has hexproof.');
    const t = run(web);
    expect(t.sc.find('Test Web').attachedTo).toStrictEqual({ obj: t.sc.id('Inkling') });
    expect(run(root).sc.find('Test Root').zone).toBe('graveyard');
  });
  it('gives itself away, and only then does the rest', () => {
    const agent = readCard('Test Agent', 'Creature — Robot', '{1}', '{T}: Target opponent gains control of ~. When they do, you draw two cards and put a quest counter on ~. Activate only during your turn.', '1/1');
    const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[placed(agent, {})], []], hands: [[], []] });
    t.activate(0, 'Test Agent', 0, aimAt([1]));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Agent')).controller, t.hand(0).length, countersOf(t, 'Test Agent', 'quest')]).toStrictEqual([1, 2, 1]);
    // Gone before it resolves: nobody gains control of anything, so nothing more happens.
    const gone = playTable({ libraries: [lands(5), lands(5)], battlefield: [[placed(agent, {})], []], hands: [[], [readCard('Test Zap', 'Instant', '{1}', 'Destroy target creature.')]] });
    gone.d.act(0, { t: 'activate', obj: gone.sc.id('Test Agent'), ability: 0 });
    while (gone.sc.state.pending) { const p = gone.sc.state.pending.prompts[0]!; gone.d.act(p.seat, { t: 'answer', prompt: p.id, answer: (aimAt([1])(p, gone) ?? p.default)! }); }
    if (gone.sc.state.turn.priority === 0) gone.d.pass(0);
    gone.cast(1, 'Test Zap', aimAt(['Test Agent']));
    expect([gone.sc.find('Test Agent').zone, gone.hand(0).length]).toStrictEqual(['graveyard', 0]);
  });
  it('leaves nearby wordings by hand', () => {
    expect(read('{1}: ~ or target creature gains flying until end of turn.')).not.toContain('understood');
    expect(read('{1}: ~ and target player gain flying until end of turn.')).not.toContain('understood');
    expect(read('{1}: Draw a card. When they do, you gain 1 life.')).not.toContain('understood');
    expect(countNamed(run(strap), 'Inkling')).toBe(1);
    expect(pick).toBeDefined();
  });
});
