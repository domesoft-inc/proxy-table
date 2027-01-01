// Auras that are made, and cards that come back as one (CR 111.4, 205.1a, 303.4a, 303.4f, 614.12).
import { describe, expect, it } from 'vitest';
import { charsOnBoard } from './rules.js';
import { aimAt, both, fight, pick, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';

const ox = creature('Ox', '{0}', 2, 2);
const cow = creature('Cow', '{0}', 3, 3);
const wood = readCard('Wood', 'Land — Forest', '', '');
const slay = readCard('Slay', 'Instant', '{0}', 'Destroy target creature.');
const of = (t: PlayTable, name: string) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(name, { zone: 'battlefield' }).id);

describe('made', () => {
  it('an Aura token with its own ability, on a target', () => {
    const scribe = readCard('Test Scribe', 'Creature — Human', '{0}', 'Whenever Test Scribe attacks, create a white Aura enchantment token named Writ attached to another target creature. That token has enchant creature and "Enchanted creature gets +2/+2 and has trample."', '1/1');
    const t = playedWhole({ battlefield: [[scribe, ox], []] });
    fight(t, [['Test Scribe', 1]], [], aimAt(['Ox']));
    expect([of(t, 'Ox').power, of(t, 'Ox').keywords.includes('trample'), t.sc.find('Writ').attachedTo]).toEqual([4, true, { obj: t.sc.id('Ox') }]);
  });
});

describe('come back as one', () => {
  const back = (text: string, mine: Parameters<typeof playedWhole>[0], choice: string) => {
    const beast = readCard('Test Beast', 'Creature — Troll', '{0}', 'Trample\nWhen Test Beast dies, ' + text, '4/4');
    const t = playedWhole({ hands: [[slay], []], ...mine, battlefield: [[beast, ...(mine?.battlefield?.[0] ?? [])], []] });
    t.cast(0, 'Slay', both(aimAt(['Test Beast']), pick(choice)));
    return t;
  };
  it('on what its controller chooses, without its other abilities', () => {
    const t = back('return it to the battlefield. It\'s an Aura enchantment with enchant creature you control and "{0}: Enchanted creature gains indestructible until end of turn," and it loses all other abilities.', { battlefield: [[ox, cow], []] }, 'Cow');
    expect([of(t, 'Test Beast').types, of(t, 'Test Beast').subtypes, of(t, 'Test Beast').keywords, t.sc.find('Test Beast', { zone: 'battlefield' }).attachedTo]).toEqual([['enchantment'], ['Aura'], ['enchant'], { obj: t.sc.id('Cow') }]);
    t.activate(0, 'Test Beast', 1);
    expect(of(t, 'Cow').keywords).toContain('indestructible');
  });
  it('on a Forest, which has the ability it gives', () => {
    const t = back('if it was a creature, return it to the battlefield. It\'s an Aura enchantment with enchant Forest you control and "Enchanted Forest has \'{T}: Add {G}{G}.\'"', { battlefield: [[wood], []], pools: ['', ''] }, 'Wood');
    expect([of(t, 'Test Beast').keywords, t.sc.find('Test Beast', { zone: 'battlefield' }).attachedTo]).toEqual([['trample', 'enchant'], { obj: t.sc.id('Wood') }]);
    // Besides the one it has as a Forest (CR 305.6).
    const given = of(t, 'Wood').abilities.flatMap((a, i) => (a.origin.k === 'effect' ? [i] : []));
    expect(given).toHaveLength(1);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Wood'), ability: given[0]!, choice: null });
    expect(t.sc.state.players[0]!.pool.map((m) => m.type)).toEqual(['G', 'G']);
  });
  it('with nothing to enchant it stays where it is', () => {
    const t = back('return it to the battlefield. It\'s an Aura enchantment with enchant Forest you control and "Enchanted Forest has hexproof," and it loses all other abilities.', {}, 'Wood');
    expect(t.names(t.sc.state.zones.battlefield)).toEqual([]);
  });
});
