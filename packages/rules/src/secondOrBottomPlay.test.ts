// "The owner of target creature puts it into their library second from the top or on the bottom" (CR 401.4, 608.2d): the owner says which.
import { expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playedWhole, readCard } from './testing/play.js';
import { placed } from './testing/scenario.js';

const fade = (more = '') => readCard('Test Fade', 'Sorcery', '{0}', 'The owner of target nonland permanent puts it into their library second from the top or on the bottom.' + more);
const being = (name: string) => readCard('Test ' + name, 'Creature — Ox', '{1}', '', '2/2');
const library = ['One', 'Two', 'Three'].map(being);

it('reads it both ways round, and no other place', () => {
  for (const text of ['The owner of target creature puts it into their library second from the top or on the bottom.', "Target creature's owner puts it into their library second from the top or on the bottom."]) {
    expect(compileText(text, { isSpell: true }).map(explainAbility)).toEqual(['The owner of target creature puts it into their library second from the top or on the bottom.']);
  }
  for (const text of ['The owner of target creature puts it into their library second from the bottom or on the top.', 'The owner of two target creatures puts it into their library second from the top or on the bottom.']) {
    expect(compileText(text, { isSpell: true }).map((a) => a.conf), text).not.toContain('understood');
  }
});

for (const [mode, order] of [[0, ['Test One', 'Test Bull', 'Test Two', 'Test Three']], [1, ['Test One', 'Test Two', 'Test Three', 'Test Bull']]] as const) {
  // Seat 2 has it: still seat 1, who owns it, is asked, and it goes to that player's library.
  it('its owner chooses, whoever controls it: ' + (mode === 0 ? 'second from the top' : 'the bottom'), () => {
    const t = playedWhole({ players: 3, hands: [[fade(' You gain 1 life.')], [], []], battlefield: [[], [placed(being('Bull'), { controller: 2 })], []], libraries: [[], library, []] });
    t.cast(0, 'Test Fade', both(aimAt(['Test Bull']), (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode] } : undefined)));
    expect(t.asked.filter((p) => p.body.k === 'modes').map((p) => p.seat)).toEqual([1]);
    // (A library's last card is its top one.)
    expect(t.names([...t.sc.state.zones.library[1]!].reverse())).toEqual(order);
    expect(t.life(0)).toBe(41);
  });
}
