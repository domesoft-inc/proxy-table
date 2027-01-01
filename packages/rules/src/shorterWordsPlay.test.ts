// Wordings that say in fewer words what others spell out (text/sameWords.ts), and effects with no end said (CR 611.2a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countNamed, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { combatRulesOn } from './rules.js';
import { basic, creature } from './testing/scenario.js';

const spell = (text: string, type = 'Sorcery', cost = '{G}'): ReturnType<typeof readCard> => readCard('Test Brevity', type, cost, text);
const elk = creature('Test Elk', '{1}{G}', 2, 2);
const ox = creature('Test Ox', '{3}{G}', 4, 4);
const owl = creature('Test Owl', '{2}', 1, 5);
const noHands = (t: PlayTable): void => expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
const run = (text: string, choose: Chooser, opts: Parameters<typeof playTable>[0] = {}, cost = '{G}'): PlayTable => {
  const t = playTable({ hands: [[spell(text, 'Sorcery', cost)], []], ...opts });
  t.cast(0, 'Test Brevity', choose);
  noHands(t);
  return t;
};
const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);

describe('"destroy the rest"', () => {
  const text = 'Choose up to one creature. Destroy the rest.';
  it('spares the one chosen', () => expect(zones(run(text, pick('Test Ox'), { battlefield: [[elk, ox], [owl]] }), 'Test Elk', 'Test Ox', 'Test Owl')).toEqual(['graveyard', 'battlefield', 'graveyard']));
  it('none chosen, none spared', () => expect(zones(run(text, pick(), { battlefield: [[elk, ox], [owl]] }), 'Test Elk', 'Test Ox', 'Test Owl')).toEqual(['graveyard', 'graveyard', 'graveyard']));
});

describe('"gains" with no end said', () => {
  it('lasts past the turn', () => {
    const t = run("Put target creature card from a graveyard onto the battlefield under your control. It gains indestructible. If it's your turn, scry 2.", aimAt(['Test Elk']), { graveyards: [[], [elk]], libraries: [[basic('Forest'), basic('Forest'), basic('Forest')], [basic('Forest'), basic('Forest')]] });
    const has = (): boolean => chars(t.sc.state, t.sc.lib, t.sc.id('Test Elk')).keywords.includes('indestructible');
    expect([t.sc.find('Test Elk').controller, has()]).toEqual([0, true]);
    // To the other player's turn and past its end.
    for (let n = 0; n < 60 && t.sc.state.turn.active === 0; n++) { t.settle(); const p = t.sc.state.turn.priority; if (p !== null && t.sc.state.turn.active === 0) t.d.pass(p); }
    expect([t.sc.state.turn.active, has()]).toEqual([1, true]);
  });
});

describe('"otherwise" of an offer', () => {
  const text = 'You may sacrifice two Foods. If you do, create a 7/7 green Giant creature token. Otherwise, create three Food tokens.';
  const food = written('Food', 'Artifact — Food', '', '');
  it.each([[true, 1, 0], [false, 0, 5]] as const)('taken: %s', (yes, giants, foods) => {
    const t = run(text, say(yes), { battlefield: [[food, food], []] });
    expect([countNamed(t, 'Giant'), countNamed(t, 'Food')]).toEqual([giants, foods]);
  });
});

describe('one target, stronger by an offer', () => {
  const text = 'You may sacrifice a Food. If you do, target creature gets +4/+4 until end of turn. Otherwise, that creature gets +2/+2 until end of turn.';
  it.each([[true, 6], [false, 4]] as const)('taken: %s', (yes, power) => {
    const t = run(text, both(aimAt(['Test Elk']), say(yes)), { battlefield: [[written('Food', 'Artifact — Food', '', ''), elk], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Elk')).power).toBe(power);
  });
});

describe('X of what was sacrificed', () => {
  it('less than the artifact', () => {
    const c = readCard('Test Welder', 'Creature — Goblin', '{1}', '{T}, Sacrifice an artifact with mana value X: Return target artifact card with mana value less than X from your graveyard to the battlefield. It gains haste until end of turn.', '2/2');
    const relic = (name: string, cost: string) => written(name, 'Artifact', cost, '');
    const t = playTable({ battlefield: [[c, relic('Test Anvil', '{3}')], []], graveyards: [[relic('Test Bell', '{2}'), relic('Test Cog', '{3}')], []] });
    t.activate(0, 'Test Welder', 0, both((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 3 } : undefined), aimAt(['Test Bell']), pick('Test Anvil')));
    noHands(t);
    expect(zones(t, 'Test Anvil', 'Test Bell', 'Test Cog')).toEqual(['graveyard', 'battlefield', 'graveyard']);
  });
  it('one more than the creature', () => {
    const c = readCard('Test Regent', 'Creature — Snake', '{1}', '{T}, Sacrifice a creature you control with mana value X other than Test Regent: Return target creature card with mana value X plus 1 from your graveyard to the battlefield.', '2/2');
    const t = playTable({ battlefield: [[c, elk], []], graveyards: [[creature('Test Heron', '{2}{G}', 1, 1), ox], []] });
    t.activate(0, 'Test Regent', 0, both((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined), aimAt(['Test Heron']), pick('Test Elk')));
    noHands(t);
    expect(zones(t, 'Test Elk', 'Test Heron', 'Test Ox', 'Test Regent')).toEqual(['graveyard', 'battlefield', 'graveyard', 'battlefield']);
  });
});

describe('others', () => {
  it('a spell of equal or lesser mana value after a counterspell', () => {
    const t = playTable({ hands: [[spell('Counter target spell. You may cast a spell with equal or lesser mana value from your hand without paying its mana cost.', 'Instant'), elk, creature('Test Whale', '{7}', 7, 7)], [owl]], turn: { active: 1, priority: 1 } });
    t.put(1, 'Test Owl');
    t.d.pass(1);
    t.cast(0, 'Test Brevity', both(aimAt(['Test Owl']), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    noHands(t);
    expect(zones(t, 'Test Owl', 'Test Elk', 'Test Whale')).toEqual(['graveyard', 'battlefield', 'hand']);
  });
  it('a spell chosen, then a coin says whose it is', () => {
    const t = playTable({ hands: [[spell('Choose target spell, then flip a coin. If you win the flip, gain control of that spell and you may choose new targets for it. If you lose the flip, counter that spell.', 'Instant')], [owl]], turn: { active: 1, priority: 1 } });
    t.put(1, 'Test Owl');
    t.d.pass(1);
    const events = t.cast(0, 'Test Brevity', aimAt(['Test Owl']));
    noHands(t);
    const o = t.sc.find('Test Owl');
    const won = events.some((e) => JSON.stringify(e.e).includes('"won":true'));
    expect([o.zone, o.controller]).toEqual(won ? ['battlefield', 0] : ['graveyard', 1]);
  });
  it('a creature explores twice, chosen once', () => {
    const t = run('Target creature you control explores, then it explores again.', aimAt(['Test Elk']), { battlefield: [[elk], []], libraries: [[basic('Forest'), basic('Island'), basic('Swamp')], []] });
    expect(t.sc.state.zones.hand[0]).toHaveLength(2);
  });
  it('twice -X/-X', () => {
    const t = run('Each creature gets twice -X/-X until end of turn. Each player gets X rad counters.', () => undefined, { battlefield: [[ox, owl], []] }, '{X}{G}{G}');
    expect(zones(t, 'Test Ox', 'Test Owl')).toEqual(['battlefield', 'battlefield']);
  });
  it('a token of each of two creatures, hasty', () => {
    const t = run("Choose up to two target creatures you don't control. For each of those creatures, create a token that's a copy of that creature. Those tokens gain haste. Exile them at the beginning of the next end step.", aimAt(['Test Elk', 'Test Ox']), { battlefield: [[], [elk, ox]] });
    expect([countNamed(t, 'Test Elk'), countNamed(t, 'Test Ox')]).toEqual([2, 2]);
  });
  it('Zombies amassed, and that Army deals its power to the rest', () => {
    const t = run('Amass Zombies 2, then the Army you amassed deals damage equal to its power to each non-Army creature.', () => undefined, { battlefield: [[elk, ox], [owl]] });
    expect(zones(t, 'Test Elk', 'Test Ox', 'Test Owl')).toEqual(['graveyard', 'battlefield', 'battlefield']);
  });
});

describe('one player, one permanent', () => {
  it('a creature and a graveyard exiled', () => {
    const t = run('Target opponent exiles a creature they control and their graveyard.', aimAt([1]), { battlefield: [[], [elk]], graveyards: [[ox], [owl]] });
    expect(zones(t, 'Test Elk', 'Test Owl', 'Test Ox')).toEqual(['exile', 'exile', 'graveyard']);
  });
  it("its controller takes its mana value", () => {
    const t = run("Destroy target artifact. Test Brevity deals damage to that artifact's controller equal to the artifact's mana value.", aimAt(['Test Anvil']), { battlefield: [[], [written('Test Anvil', 'Artifact', '{3}', '')]] });
    expect([t.life(1), t.life(0)]).toEqual([37, 40]);
  });
});

describe('"if you don\'t put it onto the battlefield, put it into your hand"', () => {
  const text = 'Choose target permanent card in your graveyard. If it has mana value 3 or less, you may put it onto the battlefield. If you don\'t put it onto the battlefield, put it into your hand.';
  it.each([['Test Elk', true, 'battlefield'], ['Test Elk', false, 'hand'], ['Test Ox', true, 'hand']] as const)('%s, wanted: %s', (name, yes, zone) => {
    expect(zones(run(text, both(aimAt([name]), say(yes)), { graveyards: [[elk, ox], []] }), name)).toEqual([zone]);
  });
});

describe('"gets +3/+3 and must be blocked"', () => {
  it('each creature of yours, not theirs', () => {
    const t = run('Each creature you control gets +3/+3 until end of turn and must be blocked this turn if able.', aimAt([]), { battlefield: [[elk, ox], [owl]] });
    expect(['Test Elk', 'Test Ox', 'Test Owl'].map((n) => combatRulesOn(t.sc.state, 'mustBeBlocked', t.sc.id(n)).length > 0)).toEqual([true, true, false]);
  });
  it.each([
    'Whenever a Minotaur attacks this turn, it gains first strike until end of turn and must be blocked this turn if able.',
    'You may sacrifice a creature. If you do, target creature gains first strike until end of turn and must be blocked this turn if able.',
  ])('not where the sentence is inside another: %s', (text) => expect(readings(written('Test Brevity', 'Sorcery', '{G}', text))).not.toEqual(['understood']));
});

describe('near misses stay by hand', () => {
  it.each([
    'Target creature explores, then it explores three more times.',
    'Choose up to one creature. Exile the rest.',
    'Creatures you control gain afterlife 2 until end of turn.',
  ])('%s', (text) => expect(readings(written('Test Brevity', 'Sorcery', '{G}', text))).not.toEqual(['understood']));
});
