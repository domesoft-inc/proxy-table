// A fix that says where a card is encoded, or what it haunts, names a card: one the fixer cannot see is refused like in every other fix.
import { describe, expect, it } from 'vitest';
import { playTable } from './testing/play.js';
import { creature, instant } from './testing/scenario.js';

const table = () => {
  const t = playTable({ hands: [[], [instant('Test Secret', '{U}')]], battlefield: [[creature('Test Spy', '{U}', 1, 1)], []], exile: [[], [instant('Test Hidden', '{U}'), instant('Test Open', '{U}')]] });
  const hidden = t.sc.find('Test Hidden');
  hidden.status.faceDown = true;
  hidden.revealedTo = [];
  return t;
};

describe.each(['encode', 'haunt'] as const)('the fix %s', (op) => {
  it('refuses a hidden card in the same words wherever it is, and with no creature named too', () => {
    const t = table();
    for (const on of [t.sc.id('Test Spy'), null]) for (const name of ['Test Hidden', 'Test Secret']) {
      expect(t.d.refuse(0, { t: 'fix', op: { op, obj: t.sc.id(name), on } })).toBe('You cannot see that card.');
    }
    expect(t.d.refuse(0, { t: 'fix', op: { op, obj: 'no such card', on: null } })).toBe('You cannot see that card.');
  });
  it('takes any card in exile the fixer can see, whoever owns it, and the owner may name the hidden one', () => {
    const t = table();
    t.d.act(0, { t: 'fix', op: { op, obj: t.sc.id('Test Open'), on: t.sc.id('Test Spy') } });
    t.d.act(1, { t: 'fix', op: { op, obj: t.sc.id('Test Hidden'), on: t.sc.id('Test Spy') } });
    expect(op === 'encode' ? t.sc.find('Test Spy').encoded?.length : t.sc.find('Test Hidden').haunting).toBe(op === 'encode' ? 2 : t.sc.id('Test Spy'));
  });
});
