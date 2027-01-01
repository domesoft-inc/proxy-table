// Wordings one or two cards print, read as the plainer words that mean the same (sameWordsMost.ts).
import { describe, expect, it } from 'vitest';
import { readCard } from '../testing/play.js';
import { explainAbility } from './explain.js';

const aura = (text: string, enchant = 'creature'): [string, string] => ['Enchantment — Aura', 'Enchant ' + enchant + '\n' + text];
const said = ([type, text]: [string, string]): string => readCard('Test Thing', type, '{1}', text, type.startsWith('Creature') ? '1/1' : undefined).extra.map((a) => explainAbility(a)).join(' ');

describe('read', () => {
  it.each<[[string, string], string]>([
    [aura('When enchanted creature becomes tapped or is dealt damage, destroy it.'), 'is dealt damage'],
    [aura("At the beginning of your upkeep, enchanted creature's controller sacrifices it and you create a 1/1 colorless Phyrexian Myr artifact creature token."), 'sacrifice enchanted creature'],
    [aura("At the beginning of enchanted opponent's end step, they lose 2 life and you gain 2 life.", 'opponent'), 'loses 2 life'],
    [aura('Whenever enchanted player is attacked, you gain 2 life. Each opponent attacking that player does the same.', 'player'), 'attacking'],
    [aura('Whenever enchanted creature deals damage to a creature, gain control of the other creature for as long as this Aura remains on the battlefield.'), 'control'],
    [['Instant', 'Exile target white creature that\'s attacking or blocking. If it was a Gideon planeswalker, draw a card.'], 'Gideon'],
    [['Instant', 'Counter target black spell. If it was a Liliana planeswalker spell, draw a card.'], 'Liliana'],
    [['Instant', '~ deals 3 damage to target creature or planeswalker. It deals 5 damage instead if that target is white and/or blue.'], '5 damage'],
    [['Sorcery', 'Each player sacrifices an artifact, a creature, and a land of their choice.'], 'land'],
    [['Creature — Bird', 'Whenever an opponent is dealt damage by an artifact you control or by a Goblin you control, draw a card.'], 'Goblin'],
    [['Creature — Ooze', 'As ~ enters, you may sacrifice any number of artifacts. If you do, it enters with twice that many +1/+1 counters on it.'], '2 times'],
  ])('%#', (c, words) => expect(said(c)).toContain(words));
});
