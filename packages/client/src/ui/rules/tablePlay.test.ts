// Playing on the table itself in a rules game: the stack in the rail and what it lights up, aiming
// attackers at a seat, the pay window's lands, and a pile of lands tapped with one Shift-click.
import type { ActionHint, StackItemView } from '@proxytable/rules';
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeElement } from '../../testing/fakeDom.js';
import { mountRulesView, obj, objRules, prompt, roomOf, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { closeMenu } from '../menus.js';
import { pileOf } from '../cards.js';
import { asElement } from '../../testing/fakeDom.js';
import { costPips } from './pay.js';

useFakeDom();

const tables: { close(): void }[] = [];
const open = (...args: Parameters<typeof mountRulesView>) => {
  const t = mountRulesView(...args);
  tables.push(t);
  return t;
};
afterEach(() => {
  closeMenu();
  for (const t of tables.splice(0)) t.close();
});
const body = (): FakeElement => document.body as unknown as FakeElement;
const at = { clientX: 1, clientY: 1 };
const item = (id: string, name: string, extra: Partial<StackItemView> = {}): StackItemView => ({ id, kind: 'spell', controller: 0, source: { key: '0/' + name.toLowerCase(), name }, text: '', targets: [], x: null, modes: [], confidence: 'understood', inProgress: false, ...extra });
const land = (id: string, name = 'Forest') => obj(id, name, { rules: objRules(name, { types: ['land'], pt: null, basePt: null }) });
const mana = (id: string): ActionHint => ({ action: { t: 'manaAbility' as const, obj: id, ability: 0, choice: null }, obj: id, label: 'Add {G}' });
const PASS: ActionHint = { action: { t: 'pass' }, obj: null, label: 'Pass' };

describe('several cards at once', () => {
  const click = (t: ReturnType<typeof open>, id: string, more = {}) => t.root.find(id, (el) => el.dataset.iid === id).dispatch('click', { ...at, ...more });
  const multi = (t: ReturnType<typeof open>) => t.root.elements().filter((el) => el.classList.contains('multi')).map((el) => el.dataset.iid);
  const menu = () => body().elements().filter((el) => el.classList.contains('menu-item'));

  it('are picked with Ctrl+Click and moved from one menu', async () => {
    const view = seatView({ battlefield: [obj('a1', 'Amber Idol'), obj('a2', 'Copper Warden'), obj('b1', 'Grave Whisperer', { owner: 1 })] });
    const t = open(view);
    click(t, 'a1', { ctrlKey: true });
    click(t, 'b1', { ctrlKey: true });
    click(t, 'a2', { ctrlKey: true });
    click(t, 'a2', { ctrlKey: true });
    expect(multi(t).sort()).toEqual(['a1', 'b1']);
    expect(t.sent).toEqual([]);
    t.root.find('a1', (el) => el.dataset.iid === 'a1').dispatch('contextmenu', at);
    menu().find((el) => el.textContent!.startsWith('Move to exile'))!.click();
    t.arrive({ t: 'rulesView', view: { ...view, v: 6 }, v: 6 , undo: true });
    await Promise.resolve();
    const ops = t.sent.flatMap((m) => (m.t === 'rules' && m.action.t === 'fix' ? [m.action.op] : []));
    expect(ops).toMatchObject([{ op: 'move', to: 'exile' }, { op: 'move', to: 'exile' }]);
    expect(ops.map((o) => (o as { obj: string }).obj).sort()).toEqual(['a1', 'b1']);
    expect(multi(t)).toEqual([]);
  });

  it('tokens of one name show their own colors, on the frame and as symbols, and do not share a pile', () => {
    // The database knows only the red Goblin; the green one, and the one that is both, are made with the fix tool.
    const goblin = (id: string, colors: ('W' | 'U' | 'B' | 'R' | 'G')[]) => {
      const made = { supertypes: [], types: ['creature'], subtypes: ['Goblin'], colors, pt: '1/1', text: [] };
      return obj(id, 'Goblin', { kind: 'token', def: { key: '', name: 'Goblin', face: 'front', made } as never, rules: objRules('Goblin', { token: true, types: ['creature'], subtypes: ['Goblin'], colors, pt: [1, 1], basePt: [1, 1] }) });
    };
    const t = open(seatView({ battlefield: [goblin('g1', ['G']), goblin('g2', ['R', 'G']), goblin('g3', [])] }));
    const look = (id: string) => {
      const card = t.root.find(id, (el) => el.dataset.iid === id);
      return [card.elements().find((el) => el.classList.contains('text-face'))!.dataset.frame, card.elements().find((el) => el.classList.contains('r-colors'))?.textContent ?? ''];
    };
    expect([look('g1'), look('g2'), look('g3')]).toEqual([['G', 'G'], ['M', 'RG'], ['C', '']]);
  });

  it('a pile is picked whole, and its menu splits it; a token can be duplicated', () => {
    const t = open(seatView({ battlefield: [land('f1'), land('f2'), obj('k1', 'Dawn Recruit', { kind: 'token' })] }));
    const face = t.root.elements().find((el) => pileOf(asElement(el)))!;
    face.dispatch('contextmenu', at);
    menu().find((el) => el.textContent!.startsWith('Split this pile of 2'))!.click();
    expect(t.root.elements().filter((el) => ['f1', 'f2'].includes(el.dataset.iid ?? ''))).toHaveLength(2);
    expect(t.root.elements().some((el) => pileOf(asElement(el)))).toBe(false);
    t.root.find('k1', (el) => el.dataset.iid === 'k1').dispatch('contextmenu', at);
    menu().find((el) => el.textContent!.startsWith('Duplicate token'))!.click();
    expect(t.sent.at(-1)).toMatchObject({ action: { t: 'fix', op: { op: 'duplicateToken', obj: 'k1' } } });
  });
});

describe('the stack in the rail', () => {
  const battlefield = [obj('a1', 'Amber Idol'), obj('b1', 'Grave Whisperer', { owner: 1 })];
  const stackOf = (t: ReturnType<typeof open>): FakeElement => t.root.find('stack', (el) => el.tagName === 'section' && el.classList.contains('r-stack'));
  const items = (t: ReturnType<typeof open>): FakeElement[] => stackOf(t).elements().filter((el) => el.classList.contains('r-stack-item'));

  it('is not shown while the stack is empty, and sits just above the dock when it is not', () => {
    const t = open(seatView({ battlefield }));
    expect(stackOf(t).hidden).toBe(true);
    t.arrive({ t: 'rulesView', view: seatView({ v: 6, battlefield, stack: [item('s1', 'Dawn Recruit')] }), v: 6 });
    expect(stackOf(t).hidden).toBe(false);
    const rail = stackOf(t).parentNode as FakeElement;
    const kids = rail.childNodes as unknown as FakeElement[];
    expect(kids[kids.indexOf(stackOf(t)) + 1]!.className).toContain('turn-dock');
  });

  it('is drawn again when only the printing of its card changes', () => {
    const stack = [item('s1', 'Amber Idol', { kind: 'activated' })];
    const t = open(seatView({ battlefield }));
    const arrive = (v: number, prints: Record<string, { set: string; num: string }>) => (t.arrive({ t: 'rulesView', view: seatView({ v, battlefield, stack }), v, prints }), items(t)[0]);
    const first = arrive(6, { s1: { set: 'TST', num: '1' } });
    expect(arrive(7, { s1: { set: 'TST', num: '1' } })).toBe(first);
    expect(arrive(8, {})).not.toBe(first);
  });

  it('lists the newest first, each with its name, whose it is, its targets and what kind of thing it is', () => {
    const stack = [
      item('s3', 'Amber Idol', { kind: 'activated', text: 'Draw a card.', controller: 1, confidence: 'manual' as never }),
      item('s2', 'Tidecaller Adept', { targets: [[{ obj: 'b1' }, { player: 1 }]], x: 3 }),
      item('s1', 'Dawn Recruit', { inProgress: true }),
    ];
    const t = open(seatView({ battlefield, stack }));
    const list = items(t);
    expect(list.map((el) => el.dataset.id)).toEqual(['s3', 's2', 's1']);
    expect(list.map((el) => el.classList.contains('top'))).toEqual([true, false, false]);
    expect(stackOf(t).textContent).toContain('3');
    expect(list[0]!.textContent).toContain('Amber Idol');
    expect(list[0]!.textContent).toContain('Bob');
    expect(list[0]!.textContent).toContain('Draw a card.');
    expect(list[0]!.textContent).toContain('by hand');
    expect(list[0]!.dataset.seat).toBe('1');
    expect(list[1]!.find('targets', (el) => el.className === 'r-stack-targets').textContent).toBe('→ Grave Whisperer, Bob');
    expect(list[1]!.textContent).toContain('X=3');
    expect(list[1]!.textContent).not.toContain('by hand');
    expect(list[2]!.textContent).toContain('being cast');
    // Each has a small picture of its card.
    for (const el of list) expect(el.find('thumb', (x) => x.classList.contains('r-stack-thumb'))).toBeDefined();
  });

  it('has a Skip button on each trigger, which takes it off the stack without opening the card', () => {
    const stack = [item('s2', 'Amber Idol', { kind: 'triggered' }), item('s1', 'Dawn Recruit')];
    const t = open(seatView({ battlefield, stack }));
    const [trigger, spell] = items(t);
    expect(spell!.elements().filter((el) => el.classList.contains('r-stack-skip'))).toHaveLength(0);
    trigger!.find('skip', (el) => el.classList.contains('r-stack-skip')).click({ stopPropagation: () => {} });
    expect(t.sent.at(-1)).toMatchObject({ t: 'rules', action: { t: 'fix', op: { op: 'removeStackItem', obj: 's2', to: 'graveyard' } } });
  });

  it('lights up the targets of the item under the pointer, and an ability\'s source', () => {
    const stack = [item('s2', 'Amber Idol', { kind: 'activated', targets: [[{ obj: 'b1' }, { player: 1 }]] }), item('s1', 'Dawn Recruit', { targets: [[{ player: 0 }]] })];
    const t = open(seatView({ battlefield, stack }));
    const lit = (): string[] => t.root.elements().filter((el) => el.classList.contains('r-hl')).map((el) => el.dataset.iid ?? 'seat ' + el.dataset.seat);
    expect(lit()).toEqual([]);
    items(t)[0]!.dispatch('mouseenter');
    expect(lit().sort()).toEqual(['a1', 'b1', 'seat 1']);
    expect(t.card('b1').className).toContain('r-hl');
    expect(t.seat(1).className).toContain('r-hl');
    items(t)[0]!.dispatch('mouseleave');
    expect(lit()).toEqual([]);
    items(t)[1]!.dispatch('mouseenter');
    expect(t.root.find('own area', (el) => el.classList.contains('me')).className).toContain('r-hl');
    expect(t.card('b1').className).not.toContain('r-hl');
    expect(t.sent).toEqual([]);
  });

  it('a click shows the card in the Card tab; a right-click offers to take it off the stack with a fix', () => {
    const t = open(seatView({ battlefield, stack: [item('s1', 'Dawn Recruit')] }));
    items(t)[0]!.click(at);
    const tab = t.root.find('card tab', (el) => el.classList.contains('rail-tab') && el.dataset.tab === 'card');
    expect(tab.className).toContain('current');
    expect(t.sent).toEqual([]);
    items(t)[0]!.dispatch('contextmenu', { ...at, preventDefault() {}, stopPropagation() {} });
    expect(body().textContent).toContain('Take it off the stack');
  });
});

describe('aiming attackers', () => {
  const room = roomOf('Ann', 'Bob', 'Cat');
  const options = [{ id: 'a1', targets: [{ player: 1 }, { player: 2 }] }, { id: 'a2', targets: [{ player: 1 }, { player: 2 }] }];
  const view = () =>
    seatView({
      players: [rulesPlayer(0), rulesPlayer(1), rulesPlayer(2)],
      graveyards: [[], [], []],
      battlefield: [obj('a1', 'Dawn Recruit'), obj('a2', 'Grave Whisperer'), obj('x1', 'Amber Idol')],
      myActions: [],
      myPrompt: prompt({ k: 'attackers', options, must: [] }, { k: 'attackers', attacks: [] }),
    });

  it('a click on a seat aims the creatures clicked after it at that player', () => {
    const t = open(view(), { room });
    expect(t.seat(1).className).toContain('r-aimable');
    expect(t.seat(1).className).toContain('r-aimed');
    expect(t.seat(2).className).toContain('r-aimable');
    expect(t.seat(2).className).not.toContain('r-aimed');
    expect(t.seat(2).textContent).toContain('click to aim');
    t.card('a1').click(at);
    t.seat(2).click(at);
    t.draw();
    expect(t.seat(2).className).toContain('r-aimed');
    expect(t.seat(2).textContent).toContain('attacking here');
    expect(t.seat(1).className).not.toContain('r-aimed');
    t.card('a2').click(at);
    t.draw();
    expect(t.card('a2').className).toContain('r-selected');
    expect(t.sent).toEqual([]);
    expect(t.primary().textContent).toBe('Attack with 2');
    t.primary().click();
    expect(t.sent).toEqual([
      { t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'attackers', attacks: [{ id: 'a1', target: { player: 1 } }, { id: 'a2', target: { player: 2 } }] } }, v: 5 },
    ]);
  });

  it('the creatures that can attack glow, the rest of the table dims, and a second click takes one back', () => {
    const t = open(view(), { room });
    expect(t.card('a1').className).toContain('r-candidate');
    expect(t.card('x1').className).not.toContain('r-candidate');
    const main = t.root.find('main', (el) => el.classList.contains('r-picking'));
    expect(main.dataset.asking).toBe('attackers');
    t.card('a1').click(at);
    t.card('a1').click(at);
    t.draw();
    expect(t.primary().textContent).toBe('No attacks');
  });

  it('needs no aiming with one opponent', () => {
    const t = open(seatView({ battlefield: [obj('a1', 'Dawn Recruit')], myActions: [], myPrompt: prompt({ k: 'attackers', options: [{ id: 'a1', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [] }) }));
    expect(t.seat(1).className).not.toContain('r-aimable');
    expect(t.dock().textContent).not.toContain('Aimed at');
    t.card('a1').click(at);
    t.draw();
    t.primary().click();
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'attackers', attacks: [{ id: 'a1', target: { player: 1 } }] } }, v: 5 }]);
  });

  it('blocks by clicking the blocker and then the attacker', () => {
    const battlefield = [obj('a1', 'Dawn Recruit'), obj('b1', 'Grave Whisperer', { owner: 1 }), obj('b2', 'Amber Idol', { owner: 1 })];
    const t = open(seatView({ battlefield, myActions: [], myPrompt: prompt({ k: 'blockers', options: [{ id: 'a1', canBlock: ['b1', 'b2'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [] }) }));
    t.card('a1').click(at);
    t.draw();
    expect(t.card('b1').className).toContain('r-candidate');
    t.card('b2').click(at);
    t.draw();
    expect(t.primary().textContent).toBe('Block with 1');
    t.primary().click();
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'blockers', blocks: [{ id: 'a1', attackers: ['b2'] }] } }, v: 5 }]);
  });
});

describe('the pay window on the table', () => {
  const PLAN = { taps: [{ source: 'l1', ability: 0, produce: ['G' as const] }], fromPool: [], life: 0, x: null };
  const cost = { mana: [{ kind: 'color', c: 'G' }, { kind: 'generic', n: 1 }] as never, parts: [] };
  const paying = (extra = {}) =>
    seatView({
      battlefield: [land('l1'), land('l2', 'Island'), obj('a1', 'Dawn Recruit')],
      myPrompt: prompt({ k: 'pay', cost, plan: PLAN }, { k: 'pay', plan: PLAN }),
      myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }, mana('l1'), mana('l2')],
      ...extra,
    });

  it('marks the lands the plan would tap "Auto"; Pay sends the plan, Cancel the cancel', () => {
    const t = open(paying());
    expect(t.card('l1').className).toContain('r-auto');
    expect(t.card('l1').textContent).toContain('Auto');
    expect(t.card('l2').className).not.toContain('r-auto');
    expect(t.primary().textContent).toBe('Pay');
    t.primary().click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'pay', plan: PLAN } }, v: 5 });
    t.root.button('Cancel').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'cancel' }, v: 5 });
  });

  it('a click on a land taps it for mana with the land\'s own action; a click on the land tapped last takes it back with Undo', () => {
    const t = open(paying());
    t.card('l2').click(at);
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'manaAbility', obj: 'l2', ability: 0, choice: null }, v: 5 }]);
    // The game answers: the land is tapped, its mana floats, and the tap can be undone.
    const tapped = paying({
      v: 6,
      battlefield: [land('l1'), { ...land('l2', 'Island'), tapped: true }, obj('a1', 'Dawn Recruit')],
      players: [rulesPlayer(0, { pool: [{ type: 'U', snow: false, restricted: false }] }), rulesPlayer(1)],
      myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }, mana('l1')],
    });
    t.arrive({ t: 'rulesView', view: tapped, v: 6 });
    expect(t.card('l2').textContent).toContain('↶');
    const pay = t.dock().find('pay window', (el) => el.classList.contains('r-pay') && el.dataset.owed !== undefined);
    expect(pay.dataset.owed).toBe('1');
    expect(pay.find('floating', (el) => el.className.includes('r-pay-pool')).textContent).toBe('FloatingU1');
    t.card('l2').click(at);
    expect(t.sent.at(-1)).toEqual({ t: 'undo' });
    // A tapped land that was not the last tap is not taken back.
    const other = open(tapped);
    other.card('l2').click(at);
    expect(other.sent).toEqual([]);
  });

  it('counts what the floating mana already covers, coloured symbols first', () => {
    const pool = (...types: string[]) => types;
    const pips = (p: string[]) => costPips([{ kind: 'color', c: 'G' }, { kind: 'color', c: 'G' }, { kind: 'generic', n: 2 }] as never, p).map((x) => (x.covered ? '[' + x.text + ']' : x.text)).join(' ');
    expect(pips(pool())).toBe('G G 1 1');
    expect(pips(pool('G'))).toBe('[G] G 1 1');
    expect(pips(pool('U', 'G'))).toBe('[G] G [1] 1');
    expect(pips(pool('G', 'G', 'U', 'U', 'U'))).toBe('[G] [G] [1] [1]');
  });
});

describe('piles in a rules game', () => {
  const lands = [land('l1'), land('l2'), land('l3'), obj('a1', 'Dawn Recruit')];
  const view = (hints: ActionHint[] = [mana('l1'), mana('l2'), mana('l3')]) => seatView({ battlefield: lands, myActions: [PASS, ...hints] });
  const tap = (id: string, v: number) => ({ t: 'rules', action: { t: 'manaAbility', obj: id, ability: 0, choice: null }, v });
  /** The game after some of the lands were tapped. */
  const after = (v: number, tappedIds: string[]) =>
    seatView({ v, battlefield: lands.map((o) => ({ ...o, tapped: tappedIds.includes(o.id) })), myActions: [PASS, ...['l1', 'l2', 'l3'].filter((id) => !tappedIds.includes(id)).map(mana)] });

  it('identical lands share a pile, as at the manual table; a click taps one of them', () => {
    const t = open(view());
    const face = t.card('l1');
    expect(pileOf(asElement(face) as HTMLElement)?.cards.map((c) => c.iid)).toEqual(['l1', 'l2', 'l3']);
    expect(t.root.elements().filter((el) => el.classList.contains('card') && ['l2', 'l3'].includes(el.dataset.iid ?? ''))).toEqual([]);
    face.click(at);
    expect(t.sent).toEqual([tap('l1', 5)]);
  });

  it('Shift-click taps every land of the pile: the click\'s own message once per land, each on the view before it', async () => {
    const t = open(view());
    t.card('l1').click({ ...at, shiftKey: true });
    expect(t.sent).toEqual([tap('l1', 5)]);
    t.arrive({ t: 'rulesView', view: after(6, ['l1']), v: 6 });
    await Promise.resolve();
    expect(t.sent).toEqual([tap('l1', 5), tap('l2', 6)]);
    t.arrive({ t: 'rulesView', view: after(7, ['l1', 'l2']), v: 7 });
    await Promise.resolve();
    expect(t.sent).toEqual([tap('l1', 5), tap('l2', 6), tap('l3', 7)]);
    t.arrive({ t: 'rulesView', view: after(8, ['l1', 'l2', 'l3']), v: 8 });
    await Promise.resolve();
    expect(t.sent).toHaveLength(3);
  });

  it('stops tapping when the game no longer offers the next land\'s mana', async () => {
    const t = open(view());
    t.card('l1').click({ ...at, shiftKey: true });
    t.arrive({ t: 'rulesView', view: seatView({ v: 6, battlefield: lands.map((o) => ({ ...o, tapped: o.id === 'l1' })), myActions: [PASS] }), v: 6 });
    await Promise.resolve();
    expect(t.sent).toEqual([tap('l1', 5)]);
  });

  it('is an ordinary click when a member has another action, or none', () => {
    const activate = { action: { t: 'activate' as const, obj: 'l2', ability: 1 }, obj: 'l2', label: '{T}: Draw a card.' };
    const t = open(view([mana('l1'), mana('l2'), activate, mana('l3')]));
    t.card('l1').click({ ...at, shiftKey: true });
    expect(t.sent).toEqual([tap('l1', 5)]);
    const some = open(view([mana('l1')]));
    some.card('l1').click({ ...at, shiftKey: true });
    expect(some.sent).toEqual([tap('l1', 5)]);
  });
});
