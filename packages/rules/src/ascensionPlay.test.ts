import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';

const rise = written('Rise', 'Enchantment', '{R}', 'Whenever a creature you control attacking causes a triggered ability of that creature to trigger, put a quest counter on this enchantment. Then if it has four or more quest counters on it, you may copy that ability. You may choose new targets for the copy.');
const herald = written('Herald', 'Creature — Goblin', '{R}', 'Whenever Herald attacks, you gain 2 life.', { pt: '1/1' });
const page = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');

describe('copying what an attack set off (CR 603.2, 707.10)', () => {
  it('counts to four and then copies the ability', () => {
    const t = playTable({ hands: [[], []], battlefield: [[rise, herald], []], libraries: [[page, page], [page, page]] });
    t.sc.find('Rise').counters.quest = 3;
    fight(t, [['Herald', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([t.sc.find('Rise').counters.quest, t.sc.state.players[0]!.life]).toEqual([4, 44]);
  });
});
