// A card with daybound that would enter at night but stays outside the battlefield is its front face there (CR 702.145b, 712.8a).
import { describe, expect, it } from 'vitest';
import { makeMoveRequest } from './state.js';
import { playTable, readCard, written } from './testing/play.js';
import { viewFor } from './view.js';
import { moveObject } from './zones.js';

const howler = written('Test Howler', 'Creature — Werewolf', '', 'Nightbound', { pt: '4/4' });
const hiker = written('Test Hiker', 'Creature — Human Werewolf', '{1}{G}', 'Daybound', { pt: '2/2', back: howler });
const priest = readCard('Test Priest', 'Creature — Cleric', '{W}', "If a nontoken creature would enter and it wasn't cast, exile it instead.", '2/2');

describe('a card that would enter at night and is exiled instead', () => {
  it.each(['day', 'night'] as const)('%s: shows its front face to everyone', (is) => {
    const t = playTable({ battlefield: [[priest], []], graveyards: [[hiker], []] });
    t.d.act(0, { t: 'fix', op: { op: 'dayNight', is } });
    const { state, lib } = t.sc;
    const enters = (): void => void moveObject(state, lib, makeMoveRequest(t.sc.id('Test Hiker'), 'battlefield', 'effect'));
    const seen = (): unknown => viewFor(state, lib, null).exile.map((o) => [o.def?.name, o.def?.face]);
    enters();
    const left = state.events.flatMap(({ e }) => (e.k === 'zone' && e.to === 'exile' ? [e.lki?.name] : []));
    expect([left, seen()]).toStrictEqual([['Test Hiker'], [['Test Hiker', 'front']]]);
    // It is in exile already now, and stays there.
    enters();
    expect(seen()).toStrictEqual([['Test Hiker', 'front']]);
  });
  it('enters with its back face up where nothing keeps it out', () => {
    const t = playTable({ graveyards: [[hiker], []] });
    t.d.act(0, { t: 'fix', op: { op: 'dayNight', is: 'night' } });
    moveObject(t.sc.state, t.sc.lib, makeMoveRequest(t.sc.id('Test Hiker'), 'battlefield', 'effect'));
    expect(viewFor(t.sc.state, t.sc.lib, null).battlefield.map((o) => o.def?.name)).toStrictEqual(['Test Howler']);
  });
});
