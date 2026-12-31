// "As an additional cost to cast this spell, behold an Elf and exile it" (CR 601.2b, 701.4a), and the exiled card given back (CR 607.2a).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, pick, playedWhole, readCard } from './testing/play.js';

const COST = 'As an additional cost to cast this spell, behold an Elf and exile it. (Exile an Elf you control or an Elf card from your hand.)';
const BACK = "When this creature leaves the battlefield, return the exiled card to its owner's hand.";
const champion = readCard('Test Champion', 'Creature — Elf Warrior', '{1}', COST + '\n' + BACK, '4/4');
const elf = (name: string) => readCard('Test ' + name, 'Creature — Elf', '{1}', '', '1/1');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}', '', '2/2');
const kill = readCard('Test Kill', 'Instant', '{1}', 'Destroy target creature.');

it('reads both lines, and one without the other says nothing of a card', () => {
  expect((champion.extra ?? []).map(explainAbility)).toEqual(['As an additional cost to cast ~, behold an Elf and exile it.', "When ~ leaves the battlefield, return the exiled card to its owner's hand."]);
  for (const text of [BACK, 'As an additional cost to cast this spell, behold two Elves and exile them.', 'As an additional cost to cast this spell, behold an Elf and sacrifice it.', '{T}, Tap an untapped creature you control and sacrifice it: Draw a card.']) expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood'), text).toBe(false);
});

describe('play', () => {
  it.each([['Test Scout', 'the hand'], ['Test Ranger', 'the battlefield']])('%s, exiled from %s, comes back to the hand', (name) => {
    const t = playedWhole({ hands: [[champion, elf('Scout'), ox, kill], []], battlefield: [[elf('Ranger'), readCard('Test Cow', 'Creature — Ox', '{1}', '', '2/2')], []] });
    let from: string[] = [];
    t.cast(0, 'Test Champion', (p, at) => { if (p.body.k === 'chooseObjects') from = at.names(p.body.from).sort(); return pick(name)(p, at); });
    expect(from).toEqual(['Test Ranger', 'Test Scout']);
    expect([t.sc.find('Test Champion').zone, t.sc.find(name).zone]).toEqual(['battlefield', 'exile']);
    t.cast(0, 'Test Kill', both(aimAt(['Test Champion'])));
    expect([t.sc.find('Test Champion').zone, t.sc.find(name).zone]).toEqual(['graveyard', 'hand']);
  });
  it('two of them each give back their own', () => {
    const twin = readCard('Test Twin', 'Creature — Elf Warrior', '{1}', COST + '\n' + BACK, '4/4');
    const t = playedWhole({ hands: [[champion, twin, kill], []], battlefield: [[elf('Scout'), elf('Ranger')], []] });
    t.cast(0, 'Test Champion', pick('Test Scout'));
    t.cast(0, 'Test Twin', pick('Test Ranger'));
    t.cast(0, 'Test Kill', aimAt(['Test Twin']));
    expect([t.sc.find('Test Scout').zone, t.sc.find('Test Ranger').zone]).toEqual(['exile', 'hand']);
  });
  it('cannot be cast without an Elf besides itself', () => {
    const t = playedWhole({ hands: [[champion, ox], []] });
    expect(() => t.cast(0, 'Test Champion')).toThrow();
  });
});
