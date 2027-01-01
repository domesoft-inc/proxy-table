// "Each player searches their library ..." (CR 101.4, 101.4a, 701.23a): all of them look and choose at the
// same time and in private, then the cards move together. Read from invented card text and played.
import { describe, expect, it } from 'vitest';
import type { Answer, Prompt } from './prompts.js';
import type { ObjId, Seat } from './state.js';
import { playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const deck = (tag: string): CardSpec[] => [basic('Forest', 'Forest ' + tag), basic('Island', 'Island ' + tag), creature('Elf ' + tag, '{1}', 1, 1), creature('Ox ' + tag, '{1}', 3, 3)];
const table = (card: CardSpec): PlayTable => playTable({ players: 3, libraries: [deck('A'), deck('B'), deck('C')], hands: [[card], [], []] });
const choice = (t: PlayTable, p: Prompt, name: string | null): Answer => ({ k: 'chooseObjects', objs: name === null || p.body.k !== 'chooseObjects' ? [] : p.body.from.filter((id: ObjId) => t.names([id])[0] === name) });

/** Casts it and passes until somebody is asked something. */
const upTo = (t: PlayTable, name: string): Prompt[] => {
  t.put(0, name);
  while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority as Seat);
  return t.sc.state.pending.prompts;
};

describe('each player searches their library', () => {
  const quest = readCard('Test Quest', 'Sorcery', '{1}', 'Each player searches their library for a creature card, puts it onto the battlefield, then shuffles.');
  it('asks everybody at once, and moves nothing before all have chosen', () => {
    const t = table(quest);
    const asked = upTo(t, 'Test Quest');
    expect(asked.map((p) => [p.seat, p.private, p.body.k === 'chooseObjects' ? t.names(p.body.from).length : 0])).toStrictEqual([[0, true, 2], [1, true, 2], [2, true, 2]]);
    const say = (seat: Seat, name: string | null): void => { const p = asked.find((x) => x.seat === seat) as Prompt; t.d.act(seat, { t: 'answer', prompt: p.id, answer: choice(t, p, name) }); };
    say(0, 'Ox A');
    // Nobody else can tell what was found: the card is still in the library and its choice is in no view but its own.
    expect(t.sc.state.zones.battlefield).toStrictEqual([]);
    const ox = t.sc.id('Ox A');
    for (const seat of [1, 2] as Seat[]) expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat))).not.toContain(ox);
    say(2, null);
    say(1, 'Elf B');
    const field = t.sc.state.zones.battlefield;
    expect(t.names(field).sort()).toStrictEqual(['Elf B', 'Ox A']);
    const batches = new Set(t.sc.state.events.flatMap((e) => (e.e.k === 'zone' && e.e.to === 'battlefield' && e.e.from === 'library' ? [e.e.batch] : [])));
    expect(batches.size).toBe(1);
    expect(field.map((id) => t.sc.state.objects[id]?.controller)).toStrictEqual([0, 1]);
    expect(t.sc.state.pending).toBeNull();
  });
});

describe('each player may search', () => {
  const offer = readCard('Test Offer', 'Sorcery', '{1}', 'Each player may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.');
  it('is decided openly in turn order, and only those who do it search', () => {
    const t = table(offer);
    t.cast(0, 'Test Offer', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat !== 1 } : p.body.k !== 'chooseObjects' ? undefined : choice(t, p, p.seat === 0 ? 'Forest A' : 'Island C')));
    const field = t.sc.state.zones.battlefield;
    expect([t.names(field).sort(), field.every((id) => t.sc.state.objects[id]?.status.tapped)]).toStrictEqual([['Forest A', 'Island C'], true]);
    expect(t.asked.filter((p) => p.body.k === 'yesNo' || p.body.k === 'chooseObjects').map((p) => [p.seat, p.body.k])).toStrictEqual([[0, 'yesNo'], [1, 'yesNo'], [2, 'yesNo'], [0, 'chooseObjects'], [2, 'chooseObjects']]);
  });
});
