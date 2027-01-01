// A copy whose exception is an ability in quotes that speaks of "the same name as this creature": the name it copied (CR 707.2, 707.9a, 201.2).
import { expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { pick, playedWhole, readCard, readings } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const mimic = (words: string) => { const c = readCard('Test Mimic', 'Creature — Shapeshifter', '{0}', 'You may have ~ enter ' + words, '0/0'); expect(readings(c)).toEqual(['understood']); return c; };
const ox = readCard('Test Ox', 'Creature — Ox', '{G}', '', '2/2');
const elk = readCard('Test Elk', 'Creature — Elk', '{G}', '', '3/3');
const asOx: Chooser = (p, t) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? pick('Test Ox')(p, t) : undefined);

it('an activated ability', () => {
  const t = playedWhole({ hands: [[mimic('as a copy of any creature on the battlefield, except it has "{0}: Destroy target creature with the same name as this creature."')], []], battlefield: [[], [ox, elk]] });
  const theirs = t.sc.id('Test Ox');
  t.cast(0, 'Test Mimic', asOx);
  const mine = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]!.controller === 0)!;
  let legal: string[] = [];
  t.d.act(0, { t: 'activate', obj: mine, ability: 0 } as never);
  t.settle((p) => { if (p.body.k !== 'targets') return undefined; legal = p.body.legal[0]!.flatMap((x) => ('obj' in x ? [x.obj] : [])); return { k: 'targets', chosen: [[{ obj: theirs }]] }; });
  expect(legal.sort()).toEqual([mine, theirs].sort());
  expect(t.names(t.sc.state.zones.graveyard[1]!)).toEqual(['Test Ox']);
});

it('one that triggers as it enters, of another creature', () => {
  const t = playedWhole({ hands: [[mimic('tapped as a copy of any creature on the battlefield, except it has "When this creature enters, destroy up to one other target creature with the same name as this creature."')], []], battlefield: [[], [ox, elk]] });
  const theirs = t.sc.id('Test Ox');
  t.cast(0, 'Test Mimic', (p, x) => (p.body.k === 'targets' ? (expect(p.body.legal[0]).toEqual([{ obj: theirs }]), { k: 'targets', chosen: [[{ obj: theirs }]] }) : asOx(p, x)));
  expect(t.names(t.sc.state.zones.battlefield).sort()).toEqual(['Test Elk', 'Test Ox']);
  expect(t.sc.state.objects[t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Test Ox')!]).toMatchObject({ controller: 0, status: { tapped: true } });
});

it('one that goads the others of that name, and no other creature', () => {
  const goads = readCard('Test Ox', 'Creature — Ox', '{G}', 'Other creatures with the same name as this creature are goaded.', '2/2');
  const c = mimic('as a copy of a creature an opponent controls, except it has "Other creatures with the same name as this creature are goaded."');
  expect(JSON.stringify(c.extra)).toContain(JSON.stringify(goads.extra![0]).replace(/,"conf".*/, ''));
  /** Copies that creature; then, on its controller's turn, these of theirs attack the third player. */
  const run = (copied: 'Test Ox' | 'Test Elk', attackers: string[]) => {
    const deck = Array.from({ length: 5 }, () => elk);
    const t = playedWhole({ players: 3, hands: [[c], [], []], battlefield: [[], [ox, elk], []], libraries: [deck, deck, deck] });
    const theirs = { 'Test Ox': t.sc.id('Test Ox'), 'Test Elk': t.sc.id('Test Elk', { zone: 'battlefield' }) } as Record<string, string>;
    t.cast(0, 'Test Mimic', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : pick(copied)(p, x)));
    let asked = 0;
    advance(t, (g) => g.turn.active === 1 && g.turn.step === 'main2', (p) => {
      if (p.body.k !== 'attackers') return undefined;
      asked++;
      return { k: 'attackers', attacks: attackers.map((n) => ({ id: theirs[n]!, target: { player: 2 } })) };
    });
    expect(asked).toBe(1);
    return t.life(2);
  };
  // The one of the copy's name must attack (CR 701.15b), and only that one.
  expect(run('Test Ox', ['Test Ox'])).toBe(38);
  expect(() => run('Test Ox', [])).toThrow(/attack/i);
  expect(() => run('Test Ox', ['Test Elk'])).toThrow(/attack/i);
  expect(run('Test Elk', ['Test Elk'])).toBe(37);
  expect(() => run('Test Elk', ['Test Ox'])).toThrow(/attack/i);
});
