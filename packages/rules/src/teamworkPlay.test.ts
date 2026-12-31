// Teamwork (CR 702.194): an additional cost of a spell its caster may choose, creatures tapped with so much power between them.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, playedWhole, readCard, readings } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const TEAM = (n: number): string => `Teamwork ${n} (As an additional cost to cast this spell, you may tap any number of creatures you control with total power ${n} or more.)\n`;
const spell = (text: string, type = 'Instant'): CardSpec => readCard('Test Spell', type, '{1}', text);
const ox = readCard('Test Ox', 'Creature — Ox', '{1}', '', '2/2');
const elk = readCard('Test Elk', 'Creature — Elk', '{1}', '', '1/1');
const foe = readCard('Test Foe', 'Creature — Bear', '{1}', '', '5/5');
/** Says yes or no to the cost and taps these. */
const team = (yes: boolean, ...names: string[]): Chooser => (p, t) =>
  p.body.k === 'yesNo' ? { k: 'yesNo', yes } : p.body.k === 'chooseObjects' && p.body.totalPower !== undefined ? { k: 'chooseObjects', objs: names.map((n) => t.sc.id(n)) } : undefined;
const table = (card: CardSpec, field: CardSpec[] = [ox, elk]): PlayTable => playedWhole({ hands: [[card], []], battlefield: [field, [foe]], libraries: [Array.from({ length: 5 }, () => readCard('Test Filler', 'Sorcery', '{1}', '')), []] });
const tapped = (t: PlayTable): string[] => ['Test Ox', 'Test Elk'].filter((n) => t.sc.find(n).status.tapped);

describe('reading', () => {
  it('with and without its reminder, and what is said of a spell cast using it', () => {
    const cost = 'As an additional cost to cast ~, you may tap any number of untapped creatures you control with total power 3 or more.';
    for (const text of [TEAM(3), 'Teamwork 3\n']) expect((spell(text + 'Draw a card.').extra ?? []).map(explainAbility)).toEqual([cost, 'Draw a card.']);
    for (const text of [
      'Target creature gets +2/+2 until end of turn. Also put a +1/+1 counter on that creature if this spell was cast using teamwork.',
      'Choose target creature card in your graveyard with mana value 4 or less. If this spell was cast using teamwork, instead choose target creature card in your graveyard. Return the chosen card to the battlefield.',
      'Draw three cards. Then discard a card unless this spell was cast using teamwork.',
      'Choose one. If this spell was cast using teamwork, choose both instead.\n• Draw a card.\n• You gain 3 life.',
    ]) expect(readings(spell(TEAM(2) + text)), text).toEqual(['understood', 'understood']);
  });
  it('leaves what it does not know', () => {
    for (const text of ['Draw a card if two creatures were tapped using teamwork.', 'As an additional cost to cast this spell, you may tap any number of artifacts you control with total power 3 or more.\nDraw a card.', 'As an additional cost to cast this spell, tap any number of creatures you control with total toughness 3 or more.\nDraw a card.']) {
      expect(compileText(text, { isSpell: true }).every((a) => a.conf === 'understood'), text).toBe(false);
    }
  });
});

describe('play', () => {
  const tactics = spell(TEAM(2) + 'Target creature gets +1/+1 until end of turn. If this spell was cast using teamwork, put a +1/+1 counter on that creature.');
  it('taps the creatures chosen, more than needed too; without it nothing is tapped and nothing added', () => {
    const run = (yes: boolean, ...names: string[]) => { const t = table(tactics); t.cast(0, 'Test Spell', both(aimAt(['Test Foe']), team(yes, ...names))); return [tapped(t), countersOf(t, 'Test Foe')]; };
    expect(run(true, 'Test Ox')).toEqual([['Test Ox'], 1]);
    expect(run(true, 'Test Ox', 'Test Elk')).toEqual([['Test Ox', 'Test Elk'], 1]);
    expect(run(false)).toEqual([[], 0]);
  });
  it('refuses too little power, does not offer what cannot be paid, and crews nothing', () => {
    const t = table(tactics);
    expect(() => t.cast(0, 'Test Spell', both(aimAt(['Test Foe']), team(true, 'Test Elk')))).toThrow();
    const weak = table(tactics, [elk]);
    weak.cast(0, 'Test Spell', aimAt(['Test Foe']));
    expect(weak.asked.map((p) => p.body.k)).not.toContain('yesNo');
    const pilot = readCard('Test Pilot', 'Creature — Pilot', '{1}', 'Test Pilot crews Vehicles as though its power were 2 greater.', '1/1');
    const crewed = table(tactics, [pilot]);
    const events = crewed.cast(0, 'Test Spell', aimAt(['Test Foe']));
    expect(crewed.asked.map((p) => p.body.k)).not.toContain('yesNo');
    const done = table(tactics);
    expect(done.cast(0, 'Test Spell', both(aimAt(['Test Foe']), team(true, 'Test Ox'))).concat(events).some((e) => e.e.k === 'crew')).toBe(false);
  });
  it('both modes with it, one without', () => {
    const both2 = spell(TEAM(2) + 'Choose one. If this spell was cast using teamwork, choose both instead.\n• Draw a card.\n• You gain 3 life.');
    const run = (yes: boolean) => { const t = table(both2); t.cast(0, 'Test Spell', team(yes, 'Test Ox')); return [t.hand(0).length, t.life(0)]; };
    expect([run(true), run(false)]).toEqual([[1, 43], [1, 40]]);
  });
  it('another target only with it (CR 702.194c)', () => {
    const exile = spell(TEAM(2) + 'Exile target creature with mana value 3 or less. If this spell was cast using teamwork, instead exile target creature and you gain 3 life.');
    const giant = readCard('Test Giant', 'Creature — Giant', '{6}', '', '6/6');
    const run = (yes: boolean) => { const t = playedWhole({ hands: [[exile], []], battlefield: [[ox], [foe, giant]] }); t.cast(0, 'Test Spell', both(aimAt([yes ? 'Test Giant' : 'Test Foe']), team(yes, 'Test Ox'))); return [t.sc.find('Test Giant').zone, t.sc.find('Test Foe').zone, t.life(0)]; };
    expect([run(true), run(false)]).toEqual([['exile', 'battlefield', 43], ['battlefield', 'exile', 40]]);
  });
  it('as though it had flash only if cast using it: then it is not asked but owed (CR 601.3c)', () => {
    const shrink = readCard('Test Spell', 'Enchantment — Aura', '{1}', TEAM(2) + "You may cast this spell as though it had flash if it's cast using teamwork.\nEnchant creature\nEnchanted creature gets -5/-0.");
    const run = (step: 'main1' | 'upkeep', field = [ox, elk]) => { const t = table(shrink, field); t.sc.state.turn.step = step; return t; };
    const early = run('upkeep');
    early.cast(0, 'Test Spell', both(aimAt(['Test Foe']), team(false, 'Test Ox')));
    expect([early.asked.map((p) => p.body.k).includes('yesNo'), tapped(early), chars(early.sc.state, early.sc.lib, early.sc.id('Test Foe')).power]).toEqual([false, ['Test Ox'], 0]);
    const main = run('main1');
    main.cast(0, 'Test Spell', both(aimAt(['Test Foe']), team(false)));
    expect([tapped(main), chars(main.sc.state, main.sc.lib, main.sc.id('Test Foe')).power]).toEqual([[], 0]);
    const weak = run('upkeep', [elk]);
    expect(() => weak.cast(0, 'Test Spell', aimAt(['Test Foe']))).toThrow();
    const slow = run('main1', [elk]);
    slow.cast(0, 'Test Spell', aimAt(['Test Foe']));
    expect(slow.sc.find('Test Spell').zone).toBe('battlefield');
  });
});
