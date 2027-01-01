// What becomes of a merged permanent, played (CR 731.2a, 731.3a, 731.3c, 903.9): the cards under a token,
// copy effects that end, the order the cards lie in, the commander among them, and a pile face down.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { ObjId, Seat } from './state.js';
import { invariants } from './state.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, playTable, readCard, say } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { asCommander, basic } from './testing/scenario.js';
import { viewFor } from './view.js';
import { PILE_ORDER_TITLE } from './promptTitles.js';

const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: 2 }, () => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i))), ...opts });
const mana = (t: PlayTable, letters = 'WWWUUUUBBBRRRGGGG', seat: Seat = 0): void => { t.d.act(seat, { t: 'fix', op: { op: 'addMana', seat, mana: [...letters] as never } }); };
const onto = (host: ObjId | string, over: boolean): Chooser => both(
  (p) => (p.body.k === 'modes' && p.title === 'choosing how to cast a spell' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /mutate cost/.test(x))] } : undefined),
  (p, t) => (p.body.k === 'targets' && p.body.reqs[0]?.sameOwner ? { k: 'targets', chosen: [[{ obj: t.sc.state.objects[host] ? host : t.sc.id(host) }]] } : undefined),
  say(over),
);
const aim = (id: ObjId): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined);
const cardsIn = (t: PlayTable, zone: string, seat: Seat = 0): string[] =>
  Object.values(t.sc.state.objects).filter((o) => o.zone === zone && o.owner === seat).map((o) => t.names([o.id])[0] as string).filter((n) => !/^Spare Wood/.test(n)).sort();
const sound = (t: PlayTable): void => expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);
const what = (t: PlayTable, id: ObjId) => { const d = chars(t.sc.state, t.sc.lib, id); return [d.name, d.power, d.toughness, d.keywords.filter((k) => k !== 'mutate').sort().join(' ')]; };
const only = (t: PlayTable): ObjId => { expect(t.sc.state.zones.battlefield.length).toBe(1); return t.sc.state.zones.battlefield[0] as ObjId; };

const boar = readCard('Test Boar', 'Creature — Boar', '{G}', 'Mutate {G}\nVigilance', '1/1');
const ox = readCard('Test Ox', 'Creature — Ox', '{G}', 'Mutate {G}\nReach', '2/4');
const cat = readCard('Test Cat', 'Creature — Cat', '{G}', 'Trample', '3/1');
const horn = readCard('Test Horn', 'Sorcery', '{G}', 'Create a 3/3 green Beast creature token.');
const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
const spare = (names: readonly string[]): string[] => names.filter((n) => !['Test Horn', 'Test Kill', 'Test Blink', 'Test Later', 'Test Rite'].includes(n));

/** A Beast token with Test Boar and Test Ox under it. */
function pile(more: ScenarioOptions = {}, hand: ReturnType<typeof readCard>[] = []): PlayTable {
  const t = table({ ...more, hands: [[horn, boar, ox, kill, ...hand]] });
  mana(t);
  t.cast(0, 'Test Horn');
  const id = t.sc.state.zones.battlefield.find((x) => t.sc.state.objects[x]?.kind === 'token') as ObjId;
  t.cast(0, 'Test Boar', onto(id, false));
  t.cast(0, 'Test Ox', onto(id, false));
  expect(String(what(t, id)[3])).toMatch(/reach.* vigilance/);
  return t;
}
const top = (t: PlayTable): ObjId => t.sc.state.zones.battlefield.find((x) => t.sc.state.objects[x]?.kind === 'token') as ObjId;

describe('the cards under a token are found with it (CR 731.2d, 731.3c)', () => {
  it('by a dies-trigger of its own, from whichever part', () => {
    const phoenix = readCard('Test Phoenix', 'Creature — Phoenix', '{G}', "Mutate {G}\nWhen this creature dies, return it to its owner's hand.", '2/2');
    const t = pile({}, [phoenix]);
    t.cast(0, 'Test Phoenix', onto(top(t), false));
    t.cast(0, 'Test Kill', aim(top(t)));
    expect([cardsIn(t, 'hand'), spare(cardsIn(t, 'graveyard'))]).toStrictEqual([['Test Boar', 'Test Ox', 'Test Phoenix'], []]);
    sound(t);
  });
  it('by a dies-trigger of another permanent', () => {
    const keeper = readCard('Test Keeper', 'Creature — Human', '{G}', "Whenever another creature you control dies, return it to the battlefield under its owner's control.", '1/1');
    const t = pile({ battlefield: [[keeper]] });
    t.cast(0, 'Test Kill', aim(top(t)));
    expect([cardsIn(t, 'battlefield'), spare(cardsIn(t, 'graveyard'))]).toStrictEqual([['Test Boar', 'Test Keeper', 'Test Ox'], []]);
    sound(t);
  });
  it('by undying: each comes back with its counter', () => {
    const blessing = readCard('Test Blessing', 'Enchantment', '{G}', 'Creatures you control have undying.');
    const t = pile({ battlefield: [[blessing]] });
    t.cast(0, 'Test Kill', aim(top(t)));
    expect(cardsIn(t, 'battlefield')).toStrictEqual(['Test Blessing', 'Test Boar', 'Test Ox']);
    for (const n of ['Test Boar', 'Test Ox']) expect(t.sc.find(n).counters['+1/+1']).toBe(1);
    sound(t);
  });
  it('when it is flickered, at once or at the next end step', () => {
    const blink = readCard('Test Blink', 'Instant', '{W}', "Exile target creature, then return it to the battlefield under its owner's control.");
    const later = readCard('Test Later', 'Instant', '{W}', "Exile target creature. Return that card to the battlefield under its owner's control at the beginning of the next end step.");
    const t = pile({}, [blink]);
    t.cast(0, 'Test Blink', aim(top(t)));
    expect([cardsIn(t, 'battlefield'), cardsIn(t, 'exile')]).toStrictEqual([['Test Boar', 'Test Ox'], []]);
    sound(t);
    const u = pile({}, [later]);
    u.cast(0, 'Test Later', aim(top(u)));
    expect([cardsIn(u, 'battlefield'), cardsIn(u, 'exile')]).toStrictEqual([[], ['Test Boar', 'Test Ox']]);
    u.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
    u.settle();
    expect([cardsIn(u, 'battlefield'), cardsIn(u, 'exile')]).toStrictEqual([['Test Boar', 'Test Ox'], []]);
    sound(u);
  });
  it('by what speaks of the cards put into a graveyard from the battlefield this turn', () => {
    const rite = readCard('Test Rite', 'Instant', '{W}', 'Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield.');
    const t = pile({}, [rite]);
    t.cast(0, 'Test Kill', aim(top(t)));
    expect(spare(cardsIn(t, 'graveyard'))).toStrictEqual(['Test Boar', 'Test Ox']);
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [['Test Boar', 'Test Ox'].map((n) => ({ obj: t.sc.id(n) }))] } : undefined));
    expect(cardsIn(t, 'battlefield')).toStrictEqual(['Test Boar', 'Test Ox']);
    sound(t);
  });
  it('one creature died, a token, however many cards it was', () => {
    const count = readCard('Test Count', 'Enchantment', '{G}', 'Whenever a creature dies, you gain 1 life.\nWhenever a nontoken creature dies, you gain 10 life.');
    const t = pile({ battlefield: [[count]] });
    t.cast(0, 'Test Kill', aim(top(t)));
    expect(t.life(0)).toBe(41);
  });
});

describe('copy effects on a creature that merges (CR 613.2, 731.2a, 731.2c)', () => {
  const guise = readCard('Test Guise', 'Instant', '{U}', 'Target creature you control becomes a copy of another target creature until end of turn.');
  const hawk = readCard('Test Hawk', 'Creature — Bird', '{U}', 'Flying', '5/5');
  const copying: Chooser = (p, t) => (p.body.k === 'targets' && p.body.reqs.length === 2 ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Cat') }], [{ obj: t.sc.id('Test Hawk') }]] } : undefined);
  const start = (): [PlayTable, ObjId] => {
    const t = table({ battlefield: [[cat], [hawk]], hands: [[boar, ox, guise]] });
    mana(t);
    const id = t.sc.id('Test Cat');
    t.cast(0, 'Test Guise', copying);
    expect(what(t, id)).toStrictEqual(['Test Hawk', 5, 5, 'flying']);
    return [t, id];
  };
  const endTurn = (t: PlayTable): void => { t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } }); t.settle(); const { number } = t.sc.state.turn; for (let i = 0; i < 12 && t.sc.state.turn.number === number; i++) t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' }); expect(t.sc.state.turn.number).toBe(number + 1); };
  it('merged under it, it is the copy with those abilities besides until the effect ends, then the card itself with them', () => {
    const [t, id] = start();
    t.cast(0, 'Test Boar', onto(id, false));
    expect(what(t, id)).toStrictEqual(['Test Hawk', 5, 5, 'flying vigilance']);
    endTurn(t);
    expect(what(t, id)).toStrictEqual(['Test Cat', 3, 1, 'trample vigilance']);
    sound(t);
  });
  it('merged on top of it, the new card has the abilities copied, then those of the card underneath', () => {
    const [t, id] = start();
    t.cast(0, 'Test Boar', onto(id, true));
    t.cast(0, 'Test Ox', onto(id, false));
    expect(what(t, id)).toStrictEqual(['Test Boar', 1, 1, 'flying reach vigilance']);
    expect(viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.id === id)?.rules?.copy).toBeUndefined();
    endTurn(t);
    expect(what(t, id)).toStrictEqual(['Test Boar', 1, 1, 'reach trample vigilance']);
    sound(t);
  });
  it('a copy effect that comes after the merging makes it that and no more, for its duration', () => {
    const t = table({ battlefield: [[cat], [hawk]], hands: [[boar, ox, guise]] });
    mana(t);
    const id = t.sc.id('Test Cat');
    t.cast(0, 'Test Boar', onto(id, false));
    t.cast(0, 'Test Guise', copying);
    expect(what(t, id)).toStrictEqual(['Test Hawk', 5, 5, 'flying']);
    t.cast(0, 'Test Ox', onto(id, false));
    expect(what(t, id)).toStrictEqual(['Test Hawk', 5, 5, 'flying reach']);
    endTurn(t);
    expect(what(t, id)).toStrictEqual(['Test Cat', 3, 1, 'reach trample vigilance']);
  });
  it('a copy made of it meanwhile has what it has then, and taken apart each card is what it was', () => {
    const twin = readCard('Test Twin', 'Sorcery', '{U}', "Create a token that's a copy of target creature.");
    const t = table({ battlefield: [[cat], [hawk]], hands: [[boar, guise, twin]] });
    mana(t);
    const id = t.sc.id('Test Cat');
    t.cast(0, 'Test Guise', copying);
    t.cast(0, 'Test Boar', onto(id, true));
    t.cast(0, 'Test Twin', aim(id));
    const token = t.sc.state.zones.battlefield.find((x) => t.sc.state.objects[x]?.kind === 'token') as ObjId;
    expect(what(t, token)).toStrictEqual(['Test Boar', 1, 1, 'flying vigilance']);
    t.d.act(0, { t: 'fix', op: { op: 'split', obj: id } });
    const other = t.sc.state.cards[Object.keys(t.sc.state.cards).find((k) => t.sc.state.cards[k]?.def === t.sc.state.cards[t.sc.state.objects[id]!.card!]?.def)!]?.obj;
    expect(other).toBe(id);
    expect(what(t, id)).toStrictEqual(['Test Boar', 1, 1, 'vigilance']);
    expect(t.sc.state.zones.battlefield.map((x) => what(t, x)[0]).filter((n) => n === 'Test Hawk').length).toBe(2);
    endTurn(t);
    expect(what(t, token)).toStrictEqual(['Test Boar', 1, 1, 'flying vigilance']);
    expect(cardsIn(t, 'battlefield')).toContain('Test Cat');
  });
});

describe('the order of the cards (CR 731.3a)', () => {
  const tuck = readCard('Test Tuck', 'Instant', '{U}', "Put target creature on top of its owner's library.");
  const shuffled = readCard('Test Shuffle', 'Instant', '{U}', "Target creature's owner shuffles it into their library.");
  /** Test Cat with Test Boar on top and Test Ox underneath. */
  const made = (hand: ReturnType<typeof readCard>[]): [PlayTable, ObjId] => {
    const t = table({ battlefield: [[cat]], hands: [[boar, ox], hand] });
    mana(t); mana(t, 'UB', 1);
    const id = t.sc.id('Test Cat');
    t.cast(0, 'Test Boar', onto(id, true));
    t.cast(0, 'Test Ox', onto(id, false));
    return [t, only(t)];
  };
  const inOrder = (names: string[], seen: Seat[] = []): Chooser => (p, t) => {
    if (p.title !== PILE_ORDER_TITLE || p.body.k !== 'chooseObjects') return undefined;
    seen.push(p.seat);
    const { from } = p.body;
    return { k: 'chooseObjects', objs: names.flatMap((n) => from.filter((id) => t.names([id])[0] === n)) };
  };
  it('in a graveyard their owner arranges them', () => {
    const [t, id] = made([kill]);
    const seen: Seat[] = [];
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Kill', both(inOrder(['Test Cat', 'Test Ox', 'Test Boar'], seen), aim(id)));
    expect([seen, t.names([...(t.sc.state.zones.graveyard[0] ?? [])].reverse())]).toStrictEqual([[0], ['Test Cat', 'Test Ox', 'Test Boar']]);
    sound(t);
  });
  it('in a library too, and only the owner knows how they lie', () => {
    const [t, id] = made([tuck]);
    const waiting: string[] = [];
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Tuck', both((p, x) => {
      if (p.title !== PILE_ORDER_TITLE) return undefined;
      const [mine, theirs] = [JSON.stringify(viewFor(x.sc.state, x.sc.lib, 0).revealed), JSON.stringify(viewFor(x.sc.state, x.sc.lib, 1))];
      waiting.push(String(p.body.k === 'chooseObjects' && p.body.from.every((o) => mine.includes(o))), String(p.body.k === 'chooseObjects' && p.body.from.some((o) => theirs.includes(o))));
      return undefined;
    }, inOrder(['Test Ox', 'Test Boar', 'Test Cat']), aim(id)));
    expect(waiting).toStrictEqual(['true', 'false']);
    expect(t.names([...(t.sc.state.zones.library[0] ?? [])].reverse()).slice(0, 3)).toStrictEqual(['Test Ox', 'Test Boar', 'Test Cat']);
    expect(t.sc.state.zones.library[0]?.every((x) => t.sc.state.objects[x]?.revealedTo.length === 0)).toBe(true);
    sound(t);
  });
  it('shuffled in there is nothing to arrange', () => {
    const [t, id] = made([shuffled]);
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test Shuffle', aim(id));
    expect(t.asked.some((p) => p.title === PILE_ORDER_TITLE)).toBe(false);
    expect(cardsIn(t, 'library')).toStrictEqual(['Test Boar', 'Test Cat', 'Test Ox']);
    sound(t);
  });
  it('a creature of one card is asked nothing', () => {
    const t = table({ battlefield: [[cat]], hands: [[kill]] });
    mana(t);
    t.cast(0, 'Test Kill', aimAt(['Test Cat']));
    expect(t.asked.some((p) => p.title === PILE_ORDER_TITLE)).toBe(false);
  });
});

describe('a commander among the cards (CR 903.3, 903.9)', () => {
  const lord = asCommander(readCard('Test Lord', 'Legendary Creature — Beast', '{G}', '', '4/4'));
  const home = (move: boolean): Chooser => (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined);
  for (const over of [true, false]) {
    it('when it dies its owner may move the commander card alone, ' + (over ? 'from under another' : 'from the top'), () => {
      for (const move of [true, false]) {
        const t = table({ battlefield: [[lord]], hands: [[boar, kill]] });
        mana(t);
        t.cast(0, 'Test Boar', onto('Test Lord', over));
        t.cast(0, 'Test Kill', both(home(move), aim(only(t))));
        expect([spare(cardsIn(t, 'graveyard')), cardsIn(t, 'command')]).toStrictEqual(move ? [['Test Boar'], ['Test Lord']] : [['Test Boar', 'Test Lord'], []]);
        sound(t);
      }
    });
  }
  it('put on top of the library, the commander goes home or is arranged with the others', () => {
    const tuck = readCard('Test Tuck', 'Instant', '{U}', "Put target creature on top of its owner's library.");
    for (const over of [true, false]) for (const move of [true, false]) {
      const t = table({ battlefield: [[lord]], hands: [[boar, ox, tuck]] });
      mana(t);
      const id = only(t);
      t.cast(0, 'Test Boar', onto(id, over));
      t.cast(0, 'Test Ox', onto(id, false));
      const from: number[] = [];
      t.cast(0, 'Test Tuck', both((p) => { if (p.title === PILE_ORDER_TITLE && p.body.k === 'chooseObjects') from.push(p.body.from.length); return undefined; }, both(home(move), aim(id))));
      expect([over, move, cardsIn(t, 'library'), cardsIn(t, 'command'), from]).toStrictEqual([over, move, ['Test Boar', 'Test Ox', ...(move ? [] : ['Test Lord'])].sort(), move ? ['Test Lord'] : [], [move ? 2 : 3]]);
      sound(t);
    }
  });
});

describe('mutating onto a face-down creature (CR 731.2e, 708.5)', () => {
  const secret = asCommander(readCard('Test Secret', 'Legendary Creature — Beast', '{G}', 'Morph {G}\nTrample', '5/5'));
  for (const over of [true, false]) {
    it(over ? 'on top: it is face up, and the card face down under it is nobody else\'s to know' : 'underneath: it stays face down, and no card of it is sent to others', () => {
      const t = table({ battlefield: [[secret]], hands: [[boar]] });
      mana(t);
      const id = only(t);
      const key = t.sc.state.objects[id]!.card as string;
      t.sc.state.objects[id]!.status.faceDown = true;
      t.cast(0, 'Test Boar', onto(id, over));
      expect(what(t, id)).toStrictEqual(over ? ['Test Boar', 1, 1, 'vigilance'] : ['', 2, 2, '']);
      const theirs = viewFor(t.sc.state, t.sc.lib, 1);
      const seen = theirs.battlefield.find((o) => o.id === id);
      expect([seen?.card, seen?.faceDown]).toStrictEqual([null, !over]);
      expect(JSON.stringify(theirs.battlefield)).not.toMatch(new RegExp('Test Secret|"' + key + '"'));
      expect(viewFor(t.sc.state, t.sc.lib, 0).battlefield.find((o) => o.id === id)?.card).toBe(key);
      sound(t);
    });
  }
});
