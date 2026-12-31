// "... can be the targets of spells and abilities as though they didn't have hexproof" (CR 702.11), of the permanents
// it names, of players too when it says so, and for whom; "Ward abilities of those creatures don't trigger" (CR 702.21a).
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { playedWhole, readCard, readings } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const relic = (text: string) => { const c = readCard('Test Relic', 'Artifact', '{1}', text); expect(readings(c), text).toEqual(readings(c).map(() => 'understood')); return c; };
const shy = readCard('Test Shy', 'Creature — Cat', '{G}', 'Hexproof', '2/2');
const far = readCard('Test Far', 'Creature — Cat', '{G}', 'Shroud', '2/2');
const vase = readCard('Test Vase', 'Artifact', '{1}', 'Hexproof');
const orb = readCard('Test Orb', 'Artifact', '{1}', 'You have hexproof.');
const ping = readCard('Test Ping', 'Instant', '{0}', 'Destroy target permanent.');
const jab = readCard('Test Jab', 'Instant', '{0}', 'Target player loses 1 life.');
const guard = readCard('Test Guard', 'Creature — Cat', '{G}', 'Ward {5}', '2/2');
const plain = readCard('Test Plain', 'Creature — Cat', '{G}', '', '2/2');

/** What the spell a seat casts may target: names, and players by their number. */
function aims(t: PlayTable, seat: number, name: string): string[] {
  let seen: string[] = [];
  t.cast(seat, name, (p) => {
    if (p.body.k !== 'targets') return undefined;
    seen = p.body.legal[0]!.map((x) => ('obj' in x ? t.names([x.obj])[0]! : 'player' in x ? 'seat ' + x.player : '?')).sort();
    return { k: 'targets', chosen: [[p.body.legal[0]![0]!]] };
  });
  return seen;
}

describe('who may target what', () => {
  const table = (text: string | null, caster = 0) => playedWhole({ players: 3, turn: { active: caster }, hands: [0, 1, 2].map((s) => (s === caster ? [ping, jab] : [])), battlefield: [[...(text ? [relic(text)] : []), plain], [shy, far, vase, orb], []] });
  it.each([
    [null, 0, ['Test Orb', 'Test Plain'], ['seat 0', 'seat 2']],
    ["Creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof.", 0, ['Test Orb', 'Test Plain', 'Test Relic', 'Test Shy'], ['seat 0', 'seat 2']],
    ["Your opponents and permanents your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof.", 0, ['Test Orb', 'Test Plain', 'Test Relic', 'Test Shy', 'Test Vase'], ['seat 0', 'seat 1', 'seat 2']],
    ["Your opponents and permanents your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof.", 2, ['Test Orb', 'Test Plain', 'Test Relic'], ['seat 0', 'seat 2']],
    ["Creatures your opponents control can be the targets of spells and abilities as though they didn't have hexproof.", 2, ['Test Orb', 'Test Plain', 'Test Relic', 'Test Shy'], ['seat 0', 'seat 2']],
  ] as const)('%s (seat %i)', (text, seat, things, players) => {
    expect(aims(table(text, seat), seat, 'Test Ping')).toEqual(things);
    expect(aims(table(text, seat), seat, 'Test Jab')).toEqual(players);
  });
  it('until end of turn, players included', () => {
    const t = table("{0}: Until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof.");
    t.activate(0, 'Test Relic', 0);
    expect(aims(t, 0, 'Test Jab')).toEqual(['seat 0', 'seat 1', 'seat 2']);
  });
});

it('ward of those creatures does not trigger, that of others does', () => {
  const text = "Creatures your opponents control can be the targets of spells and abilities as though they didn't have hexproof. Ward abilities of those creatures don't trigger.";
  expect(relic(text).extra!.map(explainAbility)).toEqual(["Creatures your opponents control with hexproof can be the targets of spells and abilities as though they didn't have hexproof.", "Ward abilities of creatures your opponents control don't trigger."]);
  const run = (seat: number): string => {
    const t = playedWhole({ players: 2, turn: { active: seat }, hands: [[ping], [ping]].map((h, s) => (s === seat ? h : [])), battlefield: seat === 0 ? [[relic(text)], [guard]] : [[relic(text), guard], []] });
    const id = t.sc.id('Test Guard');
    t.cast(seat, 'Test Ping', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    return t.sc.find('Test Guard').zone;
  };
  expect([run(0), run(1)]).toEqual(['graveyard', 'battlefield']);
});
