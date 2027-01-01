// "Its activated abilities can't be activated this turn" of an effect (CR 602.5, 605.1a, 611.2), what waits for the next end step
// with an "if" of its own (CR 603.4, 603.7), and "if that permanent had mana value 3 or less" (CR 608.2h).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, fight, pick, playTable, readCard, written } from './testing/play.js';
import { artifact, basic, creature, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const byHand = (text: string, type = 'Instant') => written('Test Page', type, '{0}', text).extra.some((a) => !isAutomatic(a));
const library = [1, 2, 3, 4, 5].map((n) => sorcery('Page ' + n, '{1}'));
const toNextTurn = (t: PlayTable) => { const now = t.sc.state.turn.number; t.d.run((s) => s.turn.number !== now, 400); };
const maker = () => readCard('Test Maker', 'Artifact', '{1}', '{0}: You gain 1 life.\n{T}: Add {G}.');

describe('"its activated abilities can\'t be activated"', () => {
  const tried = (t: PlayTable, ability: number) => t.d.refuse(1, { t: 'activate', obj: t.sc.id('Test Maker'), ability });
  it('stops all of them this turn, mana abilities too, and only of that one', () => {
    const lock = readCard('Test Lock', 'Artifact', '{1}', "{T}: Tap target artifact or creature. Its activated abilities can't be activated this turn.");
    const t = playTable({ battlefield: [[lock], [maker(), { ...maker(), card: { ...maker().card, name: 'Other Maker' } }]], libraries: [library, library] });
    t.activate(0, 'Test Lock', 0, aimAt(['Test Maker']));
    t.d.pass(0);
    expect(tried(t, 0)).toMatch(/can't be activated/);
    t.activate(1, 'Other Maker', 0);
    expect(t.life(1)).toBe(41);
    toNextTurn(t);
    t.d.run((s) => s.turn.step === 'main1' && s.turn.priority === 1);
    t.activate(1, 'Test Maker', 0);
    expect(t.life(1)).toBe(42);
  });
  it('after "until your next turn, it can\'t attack or block, and"', () => {
    const t = playTable({ hands: [[readCard('Test Stay', 'Sorcery', '{0}', "Choose target nonland permanent. Until your next turn, it can't attack or block, and its activated abilities can't be activated.")], []], battlefield: [[], [maker()]] });
    t.cast(0, 'Test Stay', aimAt(['Test Maker']));
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, t.names(e.objs)])).toStrictEqual(['cantAttack', 'cantBlock', 'cantActivate'].map((r) => [r, ['Test Maker']]));
  });
  it('of what was dealt the damage, when the mana was spent', () => {
    const t = playTable({ pools: ['WU', ''], hands: [[readCard('Test Myth', 'Sorcery', '{2}', "~ deals 3 damage divided as you choose among any number of target creatures. If {W}{U} was spent to cast this spell, until your next turn, those permanents can't attack or block and their activated abilities can't be activated.")], []], battlefield: [[], [creature('Big Elk', '{G}', 5, 5), creature('Far Elk', '{G}', 5, 5)]] });
    t.cast(0, 'Test Myth', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Big Elk') }]] } : undefined));
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, t.names(e.objs)])).toStrictEqual(['cantAttack', 'cantBlock', 'cantActivate'].map((r) => [r, ['Big Elk']]));
  });
  it('is not read without how long', () => expect(byHand("Tap target creature. Its activated abilities can't be activated.")).toBe(true));
});

describe('at the next end step, if', () => {
  const FURY = 'Target creature gains trample until end of turn. At the beginning of the next end step, destroy that creature if it attacked this turn.';
  it.each([[true, 'graveyard'], [false, 'battlefield']])('a creature that attacked: %s', (attacks, zone) => {
    const t = playTable({ hands: [[readCard('Test Fury', 'Instant', '{0}', FURY)], []], battlefield: [[creature('Big Elk', '{G}', 5, 5)], []], libraries: [library, library] });
    t.cast(0, 'Test Fury', aimAt(['Big Elk']));
    if (attacks) fight(t, [['Big Elk', 1]]);
    toNextTurn(t);
    expect(t.sc.find('Big Elk').zone).toBe(zone);
  });
  it.each([[true, 1], [false, 0]])('you control a Forest: %s', (forest, drawn) => {
    const wait = readCard('Test Wait', 'Instant', '{0}', 'At the beginning of the next end step, if you control a Forest, draw a card.');
    const t = playTable({ hands: [[wait], []], battlefield: [forest ? [basic('Forest', 'Wood')] : [], []], libraries: [library, library] });
    t.cast(0, 'Test Wait');
    toNextTurn(t);
    expect(t.hand(0)).toHaveLength(drawn);
  });
  it.each([[true, 'battlefield'], [false, 'hand']])('a card exiled and not cast goes back; cast: %s', (cast, zone) => {
    const hold = readCard('Test Hold', 'Sorcery', '{0}', "Target player reveals their hand. You choose an artifact card from it and exile that card. You may cast that card for as long as it remains exiled. At the beginning of the next end step, if you haven't cast the card, return it to its owner's hand.");
    const t = playTable({ hands: [[hold], [artifact('Test Urn', '{1}'), sorcery('Page', '{1}')]], libraries: [library, library] });
    t.cast(0, 'Test Hold', both(aimAt([1]), (p, x) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? pick('Test Urn')(p, x) : undefined)));
    expect(t.sc.find('Test Urn').zone).toBe('exile');
    if (cast) t.cast(0, 'Test Urn');
    toNextTurn(t);
    expect(t.sc.find('Test Urn').zone).toBe(zone);
  });
  it('those of several still in exile go to the graveyard', () => {
    const t = playTable({ hands: [[readCard('Test Dig', 'Sorcery', '{0}', 'Exile the top two cards of your library. You may play those cards this turn. At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard.')], []], libraries: [[artifact('Test Urn', '{1}'), artifact('Left Urn', '{1}'), ...library], library] });
    t.cast(0, 'Test Dig');
    t.cast(0, 'Test Urn');
    toNextTurn(t);
    expect([t.sc.find('Test Urn').zone, t.sc.find('Left Urn').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('is explained with the moment first', () =>
    expect(explainAbility(readCard('Test Fury', 'Instant', '{0}', FURY).extra[0]!)).toBe('Target creature gains trample until end of turn. At the beginning of the next end step, if it attacked this turn, destroy it.'));
  it.each([
    'Exile the top card of your library. You may play that card this turn. At the beginning of the next end step, if that card is still exiled, draw a card.',
    'Target creature gains trample until end of turn. At the beginning of the next end step, if that creature danced this turn, destroy it.',
  ])('not read: %s', (text) => expect(byHand(text)).toBe(true));
});

describe('"if that permanent had mana value 3 or less"', () => {
  it.each([[3, 41], [4, 40]])('mana value %i', (n, life) => {
    const t = playTable({ hands: [[readCard('Test Snare', 'Instant', '{0}', "Return target nonland permanent to its owner's hand. If that permanent had mana value 3 or less, you gain 1 life.")], []], battlefield: [[], [artifact('Test Urn', '{' + n + '}')]] });
    t.cast(0, 'Test Snare', aimAt(['Test Urn']));
    expect([t.sc.find('Test Urn').zone, t.life(0)]).toStrictEqual(['hand', life]);
  });
});
