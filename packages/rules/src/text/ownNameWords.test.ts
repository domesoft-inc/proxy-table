// A word of a card's name that says something else where it stands is not the card (CR 201.5): the name of a token
// or of another card, a creature type, a keyword, the first word of a sentence that only looks like the name.
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, fight, playTable, readCard } from '../testing/play.js';
import { creature } from '../testing/scenario.js';
import { normalizeLine } from './normalize.js';

const POOL = ['Gloomkin', 'Frogling'];
const norm = (name: string, text: string, subtypes: string[] = []): string => normalizeLine(text, { name, subtypes, pool: POOL }).text;

describe('words of the name that are not the card', () => {
  it.each([
    ['Emberfell Mentor', 'Create a 1/1 red Elf creature token named Emberfell Imp.', 'Create a 1/1 red Elf creature token named Emberfell Imp.'],
    ['Wall of Reeds', 'Create a 0/1 blue Plant creature token named Reeds.', 'Create a 0/1 blue Plant creature token named Reeds.'],
    ['Marsh Winder', 'Search your library for a card named Gilded Marsh, reveal it.', 'Search your library for a card named Gilded Marsh, reveal it.'],
    ['Gloomkin Foundry', 'Create a 3/3 black Gloomkin Golem artifact creature token.', 'Create a 3/3 black Gloomkin Golem artifact creature token.'],
    ['Gloomkin Rising', 'Gloomkins you control have vigilance.', 'Gloomkins you control have vigilance.'],
    ['Turn to Frogling', 'Target creature becomes a blue Frogling with base power and toughness 1/1.', 'Target creature becomes a blue Frogling with base power and toughness 1/1.'],
    ['Fear', 'Enchanted creature has fear.', 'Enchanted creature has fear.'],
    ['Emberfell Ring', 'Enchanted permanent is a Moon Ring.', 'Enchanted permanent is a Moon Ring.'],
    ['Remote Orchard', 'Remove a depletion counter from Remote Orchard.', 'Remove a depletion counter from ~.'],
    ['Slip On the Ring', 'The Ring tempts you.', 'The Ring tempts you.'],
  ])('%s: %s', (name, text, out) => expect(norm(name, text)).toBe(out));

  // The other side: the same words where they are the card.
  it.each([
    ['Emberfell Mentor', 'Whenever Emberfell attacks, draw a card.', 'Whenever ~ attacks, draw a card.'],
    ['Gloomkin Foundry', 'When Gloomkin dies, draw a card.', 'When ~ dies, draw a card.'],
    ['Fear', 'When Fear enters, draw a card.', 'When ~ enters, draw a card.'],
    ['Emberfell Mentor', 'Creatures you control named Emberfell Mentor have haste.', 'Creatures you control named ~ have haste.'],
    ['Gloomkin the Sorry', 'Put a +1/+1 counter on Gloomkin.', 'Put a +1/+1 counter on ~.'],
    ['Emberfell, Storm Caller', 'Put a +1/+1 counter on Emberfell.', 'Put a +1/+1 counter on ~.'],
    ['Vel the Quiet', 'Whenever Vel attacks, put a +1/+1 counter on Vel.', 'Whenever ~ attacks, put a +1/+1 counter on ~.'],
    // A word of three letters at the start of a sentence, or without "the" after it in the name, is any word.
    ['For the Keep', 'For each creature you control, draw a card.', 'For each creature you control, draw a card.'],
    ['Vel Quiet', 'Whenever Vel attacks, draw a card.', 'Whenever Vel attacks, draw a card.'],
  ])('%s: %s', (name, text, out) => expect(norm(name, text)).toBe(out));
});

describe('at the table', () => {
  it('a name of three letters before "the" is the card', () => {
    const t = playTable({ battlefield: [[readCard('Vel the Quiet', 'Creature — Elf', '{G}', 'Whenever Vel attacks, you gain 2 life.', '1/1')], []] });
    fight(t, [['Vel the Quiet', 1]]);
    expect(t.life(0)).toBe(42);
  });
  it('a token that shares a word with the name of its maker has its own whole name', () => {
    const t = playTable({ battlefield: [[readCard('Emberfell Mentor', 'Creature — Elf', '{G}', '{T}: Create a 1/1 green Elf creature token named Emberfell Sprout. It has "{T}: Add {G}."', '1/1')]] });
    t.activate(0, 'Emberfell Mentor', 0);
    expect(countNamed(t, 'Emberfell Sprout')).toBe(1);
  });
  it('"target card named ~ from your graveyard": only one of that name', () => {
    const worm = readCard('Test Bog Worm', 'Creature — Worm', '{G}', 'When this creature dies, return target card named Test Bog Worm from your graveyard to your hand.', '1/1');
    const t = playTable({ hands: [[readCard('Test Snuff', 'Instant', '{B}', 'Destroy target creature.')]], battlefield: [[worm]], graveyards: [[creature('Test Bear', '{G}', 2, 2)]] });
    t.cast(0, 'Test Snuff', aimAt(['Test Bog Worm']));
    const choices = t.asked.filter((p) => p.body.k === 'targets').at(-1);
    expect(JSON.stringify(choices?.body)).not.toContain(t.sc.id('Test Bear'));
    expect([t.sc.find('Test Bear').zone, t.names(t.hand(0))]).toStrictEqual(['graveyard', ['Test Bog Worm']]);
  });
});
