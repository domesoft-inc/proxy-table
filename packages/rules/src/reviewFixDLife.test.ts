// Life paid for less mana, when what was offered is gone as the answer comes (lifeForLess.ts; CR 118.8, 601.2b).
import { expect, it } from 'vitest';
import { playTable, readCard } from './testing/play.js';

it('an answer is never taken for another offer than the one it named', () => {
  const words = (color: string, mana: string) => `As an additional cost to cast ${color} permanent spells, you may pay 2 life. Those spells cost {${mana}} less to cast if you paid life this way. This effect reduces only the amount of ${color} mana you pay.`;
  const font = (name: string) => readCard(name, 'Artifact', '{2}', words('green', 'G'));
  const oak = readCard('Test Oak', 'Creature — Plant', '{2}{G}{G}', '', '3/3');
  const t = playTable({ hands: [[oak], []], battlefield: [[font('Test Font'), font('Test Spring')], []] });
  const offers: string[][] = [];
  t.cast(0, 'Test Oak', (p) => {
    if (p.body.k !== 'modes') return undefined;
    const texts = p.body.texts;
    offers.push(texts);
    // The first of them leaves as the question is open: what was second is now the only one.
    if (offers.length > 1) return { k: 'modes', modes: [] };
    const gone = texts[0]!.includes('Test Font') ? 'Test Font' : 'Test Spring';
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id(gone), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    return { k: 'modes', modes: [0] };
  });
  expect(offers.map((o) => o.length)).toStrictEqual([2, 1]);
  expect(t.life(0)).toBe(40);
});
