// A card with prototype cast while something resolves (CR 608.2g): what may be cast is asked of the prototyped spell too (CR 719.3a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playedWhole, readCard, say, both } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
const ban = readCard('Test Warden', 'Enchantment', '{W}', "Each opponent can't cast spells with mana value 4 or greater.");
const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G}{G} — 3/2', '6/5');
const offer = readCard('Test Offer', 'Sorcery', '{0}', 'You may cast a spell from your hand without paying its mana cost.');
const play = (card: CardSpec, rules: CardSpec[]) => {
  const t = playedWhole({ battlefield: [[], rules], hands: [[offer, card], []], libraries: [wood, wood] });
  t.cast(0, 'Test Offer', both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
  const o = t.sc.find(card.card.name);
  return [o.zone, o.zone === 'battlefield' ? chars(t.sc.state, t.sc.lib, o.id).power : null];
};

describe('a rule that forbids the card as printed', () => {
  it('leaves the prototyped spell, and only that', () => expect(play(golem, [ban])).toStrictEqual(['battlefield', 3]));
  it('with no such rule it is cast as the player likes', () => expect(play(golem, [])).toStrictEqual(['battlefield', 6]));
  it('a card without prototype stays forbidden', () => expect(play(creature('Test Ox', '{4}', 4, 4), [ban])).toStrictEqual(['hand', null]));
});
