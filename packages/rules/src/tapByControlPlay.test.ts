import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const dusk = written('Dusk', 'Sorcery', '{W}', "Choose up to one target artifact, up to one target creature, and up to one target land. Untap the chosen permanents you control. Tap the chosen permanents you don't control.");
const rock = written('Rock', 'Artifact', '{1}', '');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const field = written('Field', 'Land', '', '');

describe('mine stand up, theirs lie down', () => {
  it('untaps yours and taps the others', () => {
    const t = playTable({ hands: [[dusk], []], battlefield: [[rock], [ox, field]] });
    t.sc.find('Rock').status.tapped = true;
    t.cast(0, 'Dusk', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Rock') }], [{ obj: t.sc.id('Ox') }], [{ obj: t.sc.id('Field') }]] } : undefined));
    expect([t.sc.find('Rock').status.tapped, t.sc.find('Ox').status.tapped, t.sc.find('Field').status.tapped]).toEqual([false, true, true]);
  });
});
