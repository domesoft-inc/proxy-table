import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const tether = written('Tether', 'Sorcery', '{W}', 'Return each Aura card from your graveyard to the battlefield. Only creatures can be enchanted this way.');
const charm = written('Charm', 'Enchantment — Aura', '{W}', 'Enchant permanent');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const rock = written('Rock', 'Artifact', '{1}', '');

describe('Auras returned onto creatures only', () => {
  it('goes to the creature, not the artifact', () => {
    const t = playTable({ hands: [[tether], []], battlefield: [[rock, ox], []], graveyards: [[charm], []] });
    t.cast(0, 'Tether');
    const aura = t.sc.find('Charm');
    expect([aura.zone, aura.attachedTo]).toEqual(['battlefield', { obj: t.sc.id('Ox') }]);
  });
});
