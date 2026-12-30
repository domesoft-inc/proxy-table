import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const nova = 'As this creature transforms into Grand Ox, you get an emblem with "Whenever a creature dies, you gain 1 life."';
const back = written('Grand Ox', 'Creature — Ox', '', nova, { pt: '5/5' });
const calf = written('Calf', 'Creature — Ox', '{G}', nova + '\n{0}: Transform this creature.', { pt: '1/1', back });

describe('an emblem as a card turns to its back face', () => {
  it('is given once it has turned', () => {
    const t = playTable({ hands: [[], []], battlefield: [[calf], []] });
    const id = t.sc.id('Calf');
    t.activate(0, 'Calf', 1);
    expect(t.sc.state.zones.command.length + Object.values(t.sc.state.objects).filter((o) => o.kind === 'emblem').length).toBeGreaterThan(0);
    expect(id).toBeDefined();
  });
});
