// "When ~ dies, you may cast it from your graveyard as an Adventure until the end of your next turn" (CR 716.3a): its
// Adventure, and not the creature; from exile the creature may be cast later, as always (CR 716.3d).
import { describe, expect, it } from 'vitest';
import { mainOf, advance } from './testing/advance.js';
import { aimAt, playedWhole, read, readCard, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const TEXT = 'When this creature dies, you may cast it from your graveyard as an Adventure until the end of your next turn.\n\n---\n\nYou gain 3 life. (Then exile this card. You may cast the creature later from exile.)';
const knight = () => read(written('Test Knight // Test Whisper', 'Creature — Knight // Sorcery — Adventure', '{1}{B} // {B}', TEXT, { pt: '3/2', layout: 'adventure' }));
const ox = creature('Test Ox', '{G}', 1, 1);

describe('cast from the graveyard as an Adventure', () => {
  it('the Adventure only, also on your next turn, and then the creature from exile', () => {
    const t = playedWhole({ battlefield: [[knight(), basic('Swamp'), basic('Swamp', 'Test Mire')], []], hands: [[readCard('Test Stab', 'Instant', '{B}', 'Destroy target creature.')], []], libraries: [[ox, ox, ox, ox], [ox, ox, ox, ox]] });
    const turn = t.sc.state.turn.number;
    t.cast(0, 'Test Stab', aimAt(['Test Knight']));
    expect(t.sc.find('Test Knight').zone).toBe('graveyard');
    expect(() => t.cast(0, 'Test Knight')).toThrow();
    advance(t, mainOf(0, turn));
    const life = t.life(0);
    t.cast(0, 'Test Knight', undefined, 'back');
    expect([t.life(0) - life, t.sc.find('Test Knight').zone]).toEqual([3, 'exile']);
  });
});
