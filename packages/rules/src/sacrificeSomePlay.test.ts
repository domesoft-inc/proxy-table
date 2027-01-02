// "You may sacrifice one or more Treasures. When you do, up to that many target creatures ...", "... X Foods. When you do, up to
// X ...", "sacrifice any number of artifacts. When you sacrifice one or more artifacts this way, ... that many" (CR 603.12, 118.12, 701.21a).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const idea = () => readCard('Test Idea', 'Sorcery', '{U}', 'Draw a card.');

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, you may sacrifice one or more Treasures. When you do, draw that many cards.', 'When ~ enters, you may sacrifice any number of Treasures. When you do, draw that many cards.'],
    ['When this creature enters, you may sacrifice up to three Zombies. When you do, draw that many cards.', 'When ~ enters, you may sacrifice up to 3 Zombies. When you do, draw that many cards.'],
    ['Whenever you attack, you may sacrifice X Foods. When you do, draw X cards.', 'Whenever one or more creatures you control attack, you may sacrifice any number of Foods. When you do, draw that many cards.'],
    ['When this creature enters, sacrifice any number of artifacts. When you sacrifice one or more artifacts this way, draw that many cards.', 'When ~ enters, sacrifice any number of artifacts. When you do, draw that many cards.'],
    // Another kind than was sacrificed; two or more of them; an X that nothing afterwards counts.
    ['When this creature enters, you may sacrifice up to three Zombies. When you sacrifice one or more Bears this way, draw that many cards.', 'by hand'],
    ['When this creature enters, sacrifice any number of artifacts. When you sacrifice two or more artifacts this way, draw that many cards.', 'by hand'],
    ['Whenever you attack, you may sacrifice X Foods. If you do, draw a card.', 'by hand'],
    ['When this creature enters, you may sacrifice X Foods. When you do, draw X cards.', 'by hand'],
    ["When this creature enters, you may sacrifice one or more Treasures an opponent controls. When you do, draw that many cards.", 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const rock = (name: string) => readCard(name, 'Artifact — Treasure', '{1}', '');
  /** Says yes, and takes n of what is offered (targets too). */
  const take = (n: number, targets = 9): Chooser => (p) => {
    if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
    if (p.body.k === 'chooseObjects') return { k: 'chooseObjects', objs: p.body.from.slice(0, n) };
    return p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map((l, i) => l.slice(0, Math.min(targets, (p.body.k === 'targets' && p.body.reqs[i]?.max) || 0))) } : undefined;
  };
  const bears = () => ['Test Bear', 'Test Ox', 'Test Elk'].map((n) => readCard(n, 'Creature — Beast', '{1}', '', '2/2'));
  const crew = (text: string) => readCard('Test Crew', 'Creature — Pirate', '{1}', text, '1/1');
  it.each([[0, 0], [1, 1], [2, 2]])('sacrifices %i, so that many gain it', (n, many) => {
    const t = playTable({ hands: [[crew('When this creature enters, you may sacrifice one or more Treasures. When you do, up to that many target creatures gain flying until end of turn.')], []], battlefield: [[rock('Test Rock'), rock('Test Rock'), rock('Test Rock')], bears()] });
    t.cast(0, 'Test Crew', take(n));
    const flying = t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).keywords.includes('flying')).length;
    expect([countNamed(t, 'Test Rock'), flying, byHand(t)]).toEqual([3 - n, many, 0]);
  });
  it('asked nothing with nothing to sacrifice', () => {
    const t = playTable({ battlefield: [[crew('Whenever you attack, you may sacrifice X Treasures. When you do, up to X target creatures each get +1/+1 until end of turn.')], bears()] });
    fight(t, [['Test Crew', 1]], [], take(9));
    expect([t.asked.filter((p) => p.body.k === 'yesNo' || p.body.k === 'chooseObjects'), byHand(t)]).toEqual([[], 0]);
  });
  it('X is how many were, not the damage of the event or anything else', () => {
    const t = playTable({ battlefield: [[crew('Whenever you attack, you may sacrifice X Treasures. When you do, up to X target creatures each get +1/+1 until end of turn.'), rock('Test Rock'), rock('Test Rock'), rock('Test Rock')], bears()] });
    fight(t, [['Test Crew', 1]], [], take(2));
    const big = t.sc.state.zones.battlefield.filter((id) => (chars(t.sc.state, t.sc.lib, id).power ?? 0) > ((t.names([id])[0] === 'Test Crew') ? 1 : 2)).length;
    expect([countNamed(t, 'Test Rock'), big, byHand(t)]).toEqual([1, 2, 0]);
  });
  it.each([[0, 0, 0], [2, 2, 2]])('any number, %i of them', (n, tapped, drawn) => {
    const t = playTable({ hands: [[crew('When this creature enters, sacrifice any number of artifacts. When you sacrifice one or more artifacts this way, tap up to that many target creatures and draw that many cards.')], []], battlefield: [[rock('Test Rock'), rock('Test Rock'), rock('Test Rock')], bears()], libraries: [[idea(), idea(), idea(), idea()], []] });
    t.cast(0, 'Test Crew', take(n));
    expect([t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.tapped).length, t.sc.state.zones.hand[0]!.length, byHand(t)]).toEqual([tapped, drawn, 0]);
  });
});
