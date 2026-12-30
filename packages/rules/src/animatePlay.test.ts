import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const rouse = written('Rouse', 'Enchantment — Aura', '{1}{B}', 'Enchant creature card in a graveyard\nWhen Rouse enters, if it\'s on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with Rouse." Return enchanted creature card to the battlefield under your control and attach Rouse to it. When Rouse leaves the battlefield, that creature\'s controller sacrifices it.\nEnchanted creature gets -1/-0.');
const ogre = written('Ogre', 'Creature — Ogre', '{R}', '', { pt: '3/3' });
const cut = written('Cut', 'Instant', '{G}', 'Destroy target enchantment.');

describe('an Aura that raises a card and then enchants only it (CR 303.4, 704.5m)', () => {
  it('brings the creature back weakened and takes it along when it leaves', () => {
    const t = playTable({ hands: [[rouse, cut], []], battlefield: [[], []], graveyards: [[], [ogre]] });
    const card = t.sc.id('Ogre');
    t.cast(0, 'Rouse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: card }]] } : undefined));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Ogre'));
    expect([d.zone, d.controller, d.power, t.sc.find('Rouse').zone]).toEqual(['battlefield', 0, 2, 'battlefield']);
    const aura = t.sc.id('Rouse');
    t.cast(0, 'Cut', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: aura }]] } : undefined));
    expect(t.sc.find('Ogre').zone).toBe('graveyard');
  });
});
