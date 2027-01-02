// Prototype (CR 702.160, 719), from card text to the table.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, playTable, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { asCommander, basic } from './testing/scenario.js';

const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: 2 }, () => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i))), ...opts });
const HOW = 'choosing how to cast a spell';
const way = (re: RegExp): Chooser => (p) => (p.title === HOW && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => re.test(x))] } : undefined);
const mana = (t: PlayTable, seat: Seat, letters: string) => t.d.act(seat, { t: 'fix', op: { op: 'addMana', seat, mana: [...letters] as never } });
const looks = (t: PlayTable, id: string) => { const d = chars(t.sc.state, t.sc.lib, id); return [d.power, d.toughness, d.colors.join(''), d.manaValue]; };
const offered = (t: PlayTable, seat: Seat, name: string) => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));

const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G}{G} — 3/2 (You may cast this spell with different mana cost, color, and size. It keeps its abilities and types.)\nTrample\nWhen this creature enters, you gain 1 life.', '6/5');

describe('Prototype (CR 702.160)', () => {
  it('cast prototyped it is the smaller spell and permanent, with its other text and types', () => {
    const t = table({ hands: [[golem]] });
    mana(t, 0, 'GG');
    t.cast(0, 'Test Golem', way(/prototyped, as a 3\/2/));
    expect(looks(t, t.sc.id('Test Golem'))).toStrictEqual([3, 2, 'G', 3]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Golem'))).toMatchObject({ types: ['artifact', 'creature'], subtypes: ['Golem'] });
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Golem')).keywords.includes('trample'), t.life(0)]).toStrictEqual([true, 41]);
  });
  it('is offered with mana for the small cost only, and cast normally is the printed card', () => {
    const vast = readCard('Test Vast', 'Artifact Creature — Golem', '{40}', 'Prototype {G} — 1/1', '9/9');
    const t = table({ hands: [[golem, vast]] });
    expect(offered(t, 0, 'Test Vast')).toBe(true);
    t.cast(0, 'Test Golem', way(/mana cost/));
    expect(looks(t, t.sc.id('Test Golem'))).toStrictEqual([6, 5, '', 7]);
  });
  it('leaves the battlefield as the printed card, and returns as it (CR 719.4)', () => {
    const bounce = readCard('Test Bounce', 'Instant', '{U}', "Return target creature to its owner's hand.");
    const blink = readCard('Test Blink', 'Instant', '{W}', "Exile target creature, then return it to the battlefield under its owner's control.");
    const t = table({ hands: [[golem, bounce, blink]] });
    mana(t, 0, 'GGGGG');
    t.cast(0, 'Test Golem', way(/prototyped/));
    t.cast(0, 'Test Blink', aimAt(['Test Golem']));
    expect(looks(t, t.sc.id('Test Golem'))).toStrictEqual([6, 5, '', 7]);
    t.cast(0, 'Test Bounce', aimAt(['Test Golem']));
    expect(looks(t, t.sc.id('Test Golem'))).toStrictEqual([6, 5, '', 7]);
  });
  it('a copy of the permanent, and of the spell, is prototyped too (CR 719.3c-d)', () => {
    const twin = readCard('Test Twin', 'Sorcery', '{U}', "Create a token that's a copy of target creature.");
    const echo = readCard('Test Echo', 'Instant', '{U}', 'Copy target spell.');
    const t = table({ hands: [[golem, twin, echo]] });
    mana(t, 0, 'GGUU');
    t.put(0, 'Test Golem', way(/prototyped/));
    t.cast(0, 'Test Echo', aimAt(['Test Golem']));
    const golems = () => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === 'Test Golem');
    expect(golems().map((id) => looks(t, id))).toStrictEqual([[3, 2, 'G', 3], [3, 2, 'G', 3]]);
    t.cast(0, 'Test Twin', both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: golems()[0] as string }]] } : undefined), way(/./)));
    expect(golems().map((id) => looks(t, id))).toHaveLength(3);
    expect(golems().every((id) => looks(t, id)[0] === 3)).toBe(true);
  });
  it('a commander cast prototyped still pays the tax, and what looks at the spell sees the small one', () => {
    const watcher = readCard('Test Watcher', 'Enchantment', '{G}', 'Whenever you cast a green spell, you gain 5 life.');
    const legend = readCard('Test Legend', 'Legendary Artifact Creature — Golem', '{7}', 'Prototype {G}{G} — 2/2', '6/6');
    const t = table({ battlefield: [[watcher]], command: [[asCommander(legend)]] } as never);
    mana(t, 0, 'GG');
    t.cast(0, 'Test Legend', way(/prototyped/));
    expect([looks(t, t.sc.id('Test Legend'))[0], t.life(0)]).toStrictEqual([2, 45]);
  });
  it('without paying its mana cost it can be cast prototyped too (CR 118.9, 719.3)', () => {
    const gift = readCard('Test Gift', 'Sorcery', '{W}', 'You may cast an artifact spell from your hand without paying its mana cost.');
    const small3 = readCard('Test Little Gift', 'Sorcery', '{W}', 'You may cast a spell with mana value 3 or less from your hand without paying its mana cost.');
    const loot = readCard('Test Loot', 'Sorcery', '{W}', 'Exile the top card of your library. You may play that card this turn without paying its mana cost.');
    const cast = (choose: Chooser, small: string) => {
      const t = table({ hands: [[golem, gift]] });
      t.cast(0, 'Test Gift', both(choose, (p, u) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => u.names([id])[0] === 'Test Golem').slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined)));
      const u = playTable({ hands: [[loot], []], libraries: [[golem, basic('Forest', 'Spare Wood')], [basic('Forest', 'Spare Wood 2')]] });
      u.cast(0, 'Test Loot');
      const pool = u.sc.state.players[0]!.pool.length;
      u.cast(0, 'Test Golem', way(new RegExp(small)));
      expect(u.sc.state.players[0]!.pool.length).toBe(pool);
      return [looks(t, t.sc.id('Test Golem')), looks(u, u.sc.id('Test Golem'))];
    };
    expect(cast(way(/prototyped, as a 3\/2, without/), 'prototyped, as a 3/2, without')).toStrictEqual([[3, 2, 'G', 3], [3, 2, 'G', 3]]);
    // "With mana value 3 or less": the small mana cost is what counts, and the card cannot be cast as printed (CR 719.3a).
    const v = table({ hands: [[golem, small3]] });
    v.cast(0, 'Test Little Gift', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect(looks(v, v.sc.id('Test Golem'))).toStrictEqual([3, 2, 'G', 3]);
    expect(cast(() => undefined, '^Cast it without')).toStrictEqual([[6, 5, '', 7], [6, 5, '', 7]]);
  });
  it('when its last time counter is removed it can be cast prototyped, with haste (CR 702.62a, 719.3)', () => {
    const slow = readCard('Test Slow Golem', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G} — 3/2\nSuspend 1—{G}', '6/5');
    const hurry = readCard('Test Hurry', 'Sorcery', '{W}', 'Time travel.');
    for (const [say, size] of [[/prototyped, as a 3\/2, without/, 3], [/^Cast it without/, 6]] as const) {
      const t = table({ hands: [[slow, hurry]] });
      mana(t, 0, 'G');
      t.activate(0, 'Test Slow Golem', chars(t.sc.state, t.sc.lib, t.sc.id('Test Slow Golem')).abilities.findIndex((a) => a.ir.kind === 'activated'));
      expect(t.sc.find('Test Slow Golem')).toMatchObject({ zone: 'exile', counters: { time: 1 } });
      t.cast(0, 'Test Hurry', both(way(say), (p) => (/removing/.test(p.title) && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined)));
      expect([looks(t, t.sc.id('Test Slow Golem'))[0], chars(t.sc.state, t.sc.lib, t.sc.id('Test Slow Golem')).keywords.includes('haste')]).toStrictEqual([size, true]);
    }
  });
  it('for another cost in place of its mana cost, and as a copy of the card, too', () => {
    const mad = readCard('Test Mad Golem', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G} — 3/2\nMadness {W}', '6/5');
    const toss = readCard('Test Toss', 'Sorcery', '{W}', 'Discard a card.');
    const t = table({ hands: [[mad, toss]] });
    mana(t, 0, 'W');
    t.cast(0, 'Test Toss', both(way(/prototyped, as a 3\/2, for \{W\}/), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined)));
    expect(looks(t, t.sc.id('Test Mad Golem'))).toStrictEqual([3, 2, 'G', 2]);
    const mould = readCard('Test Mould', 'Sorcery', '{W}', 'Exile target artifact card from a graveyard. Copy it. You may cast the copy without paying its mana cost.');
    const u = table({ hands: [[mould]], graveyards: [[golem]] });
    u.cast(0, 'Test Mould', both(way(/prototyped, as a 3\/2, without/), both(aimAt(['Test Golem']), (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined))));
    const made = u.sc.state.zones.battlefield.find((id) => chars(u.sc.state, u.sc.lib, id).name === 'Test Golem') as string;
    expect(looks(u, made)).toStrictEqual([3, 2, 'G', 3]);
  });
  it('a frame it cannot read stays by hand', () => {
    expect(readings(written('Test Oddity', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G} — */2', { pt: '6/6' }))).toStrictEqual(['none']);
    expect(readings(written('Test Oddity', 'Artifact Creature — Golem', '{7}', 'Prototype {1}{G}', { pt: '6/6' }))).toStrictEqual(['none']);
  });
});
