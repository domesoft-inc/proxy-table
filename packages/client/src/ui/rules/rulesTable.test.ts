// The rules game drawn by the shared table: the dock, clicks and menus on cards from myActions, the
// fix window, the refusal pill with "Do it anyway", undo, answering for an away player, the stack.
import { afterEach, describe, expect, it } from 'vitest';
import { asElement, FakeElement } from '../../testing/fakeDom.js';
import { mountRulesView, obj, objRules, prompt, roomOf, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { fireOnDocument, playerSummary, useFakeDom } from '../../testing/tableKit.js';
import { closeMenu } from '../menus.js';
import { closeFixPanel } from './fixPanel.js';

useFakeDom();

const STOPS = { own: [], opponents: [], onOpponentStack: true, whenAttacked: true, skipWhenNothingToDo: false, autoCommanderToCommand: false, passUntil: null };
const body = (): FakeElement => document.body as unknown as FakeElement;
const mount = mountRulesView;
const tables: { close(): void }[] = [];
const open = (...args: Parameters<typeof mountRulesView>) => {
  const t = mount(...args);
  tables.push(t);
  return t;
};

afterEach(() => {
  closeMenu();
  closeFixPanel();
  for (const t of tables.splice(0)) t.close();
});

const LAND = { action: { t: 'playLand' as const, obj: 'h1', face: 'front' as const }, obj: 'h1', label: 'Play' };
const playable = seatView({
  hand: [obj('h1', 'Forest', { zone: 'hand' }), obj('h2', 'Dawn Recruit', { zone: 'hand' })],
  battlefield: [obj('a1', 'Amber Idol', { rules: objRules('Amber Idol', { types: ['artifact'], pt: null, basePt: null }) }), obj('b1', 'Grave Whisperer', { owner: 1 })],
  players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)],
  myActions: [
    { action: { t: 'pass' }, obj: null, label: 'Pass' },
    LAND,
    { action: { t: 'activate', obj: 'a1', ability: 1 }, obj: 'a1', label: '{2}, {T}: Draw a card.' },
    { action: { t: 'manaAbility', obj: 'a1', ability: 0, choice: null }, obj: 'a1', label: 'Add {C}{C}' },
  ],
});

describe('the rules table', () => {
  it('shows the turn, its step and whose move it is, and one big Pass button that Space also presses', () => {
    const t = open(playable);
    const dock = t.dock();
    expect(dock.textContent).toContain('Turn 3');
    expect(dock.textContent).toContain('Your turn');
    expect(dock.textContent).toContain('You have priority');
    expect(dock.find('step name', (el) => el.className === 'r-stepname').textContent).toBe('Main 1');
    // The dock sits at the bottom of the rail.
    expect((dock.parentNode as FakeElement).className).toContain('turn-dock');
    expect(t.primary().textContent).toBe('Pass');
    t.primary().click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'pass' }, v: 5 });
    fireOnDocument('keydown', { key: ' ', target: asElement(new FakeElement('div')), preventDefault() {} });
    expect(t.sent).toEqual([
      { t: 'rules', action: { t: 'pass' }, v: 5 },
      { t: 'rules', action: { t: 'pass' }, v: 5 },
    ]);
  });

  it('highlights playable cards; one action is a click, several open a menu', () => {
    const t = open(playable);
    expect(t.card('h1').className).toContain('r-playable');
    expect(t.card('h2').className).not.toContain('r-playable');
    t.card('h1').click({ clientX: 1, clientY: 1 });
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: LAND.action, v: 5 });
    t.card('a1').click({ clientX: 1, clientY: 1 });
    expect(body().find('menu', (el) => el.className.includes('menu')).textContent).toContain('Activate: 2, ↷: Draw a card.');
    t.menuItem('Mana: Add CC').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'manaAbility', obj: 'a1', ability: 0, choice: null }, v: 5 });
  });

  it('offers the actions and every quick fix on right-click, for any card', () => {
    const t = open(playable);
    t.card('b1').dispatch('contextmenu', { clientX: 1, clientY: 1, preventDefault() {}, stopPropagation() {} });
    const text = body().textContent;
    for (const label of ['Tap', 'Move to the graveyard', 'Move to exile', 'Damage…', 'Change control…', 'More fixes…']) expect(text).toContain(label);
    t.menuItem('Move to exile').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'fix', op: { op: 'move', obj: 'b1', to: 'exile', pos: 'top', controller: null, tapped: false } }, v: 5 });
  });

  it('the fix window sends the fix chosen and typed', () => {
    const t = open(playable);
    t.root.button('Fix…').click();
    const panel = body().find('fix panel', (el) => el.className.includes('fix-panel'));
    const kind = panel.find('kind', (el) => el.className === 'fix-kind');
    kind.value = 'life';
    kind.dispatch('change');
    const field = (key: string) => panel.find(key, (el) => el.dataset.field === key);
    const seat = field('seat').find('select', (el) => el.tagName === 'select');
    seat.value = '1';
    seat.dispatch('change');
    const life = field('set').find('input', (el) => el.tagName === 'input');
    life.value = '17';
    life.dispatch('input');
    panel.button('Apply fix').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'fix', op: { op: 'life', seat: 1, set: 17 } }, v: 5 });
  });

  it('says why a play was refused in a pill above the hand, with "Do it anyway", which sends its fix', () => {
    const t = open(playable);
    const pill = (): FakeElement => t.root.find('refusal', (el) => el.className.includes('r-refusal'));
    expect(pill().hidden).toBe(true);
    expect((pill().parentNode as FakeElement).classList.contains('hand')).toBe(true);
    t.card('h1').click({ clientX: 1, clientY: 1 });
    const fix = { t: 'fix' as const, op: { op: 'move' as const, obj: 'h1', to: 'battlefield' as const, pos: 'top' as const, controller: 0, tapped: false } };
    t.arrive({ t: 'rulesRefused', reason: 'You have already played a land this turn.', v: 5, fix });
    expect(pill().hidden).toBe(false);
    expect(pill().textContent).toContain('You have already played a land this turn.');
    expect(pill().button('Fix by hand…')).toBeDefined();
    pill().button('Do it anyway').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: fix, v: 5 });
  });

  it('the refusal pill goes away by itself with the next action that works, and Fix by hand opens the fix window on that fix', () => {
    const t = open(playable);
    const pill = (): FakeElement => t.root.find('refusal', (el) => el.className.includes('r-refusal'));
    const fix = { t: 'fix' as const, op: { op: 'life' as const, seat: 1, set: 3 } };
    t.controller.act(LAND.action);
    t.arrive({ t: 'rulesRefused', reason: 'Not now.', v: 5, fix });
    expect(pill().hidden).toBe(false);
    pill().button('Fix by hand…').click();
    const panel = body().find('fix panel', (el) => el.className.includes('fix-panel'));
    expect(panel.find('kind', (el) => el.className === 'fix-kind').value).toBe('life');
    closeFixPanel();
    // Refused again, then something else works: a new view arrives.
    t.controller.act(LAND.action);
    t.arrive({ t: 'rulesRefused', reason: 'Not now.', v: 5, fix });
    expect(pill().hidden).toBe(false);
    t.primary().click();
    t.arrive({ t: 'rulesView', view: { ...playable, v: 6 }, v: 6 });
    expect(pill().hidden).toBe(true);
  });

  it('shows library cards the game lets you see, and Done only hides them until they change', () => {
    const search = seatView({ ...playable, revealed: [obj('l1', 'Forest', { zone: 'library' }), obj('l2', 'Dawn Recruit', { zone: 'library' })] });
    const t = open(search);
    const look = (): FakeElement => t.root.find('look panel', (el) => el.className.includes('look-panel'));
    expect(look().hidden).toBe(false);
    expect(look().className).toContain('rules-look');
    expect(look().textContent).not.toContain('Done and shuffle');
    t.root.button('Done').click();
    expect(look().hidden).toBe(true);
    expect(t.sent).toEqual([]);
    t.arrive({ t: 'rulesView', view: { ...search, revealed: [obj('l3', 'Forest', { zone: 'library' })], v: 6 }, v: 6 });
    expect(look().hidden).toBe(false);
  });

  it('stays away for a question that also offers cards from the hand, which shows the cards of both', () => {
    const revealed = [obj('l1', 'Forest', { zone: 'library' }), obj('l2', 'Dawn Recruit', { zone: 'library' })];
    const body = { k: 'chooseObjects' as const, from: ['h1', 'l1'], min: 0, max: 1, text: 'Search your hand and library' };
    const t = open(seatView({ ...playable, revealed, myPrompt: prompt(body, { k: 'chooseObjects', objs: [] }) }));
    const shown = t.root.elements().filter((el) => el.classList.contains('r-pick-card')).map((el) => el.elements().find((x) => x.classList.contains('card'))?.dataset.iid);
    expect(shown.sort()).toEqual(['h1', 'l1']);
    expect(t.root.find('look panel', (el) => el.className.includes('look-panel')).hidden).toBe(true);
  });

  it('stays closed after Done while cards only leave the library, as when a card is drawn each turn', () => {
    const forest = obj('l1', 'Forest', { zone: 'library' });
    const recruit = obj('l2', 'Dawn Recruit', { zone: 'library' });
    const search = seatView({ ...playable, revealed: [forest, recruit] });
    const t = open(search);
    const look = (): FakeElement => t.root.find('look panel', (el) => el.className.includes('look-panel'));
    const sees = (v: number, ...revealed: (typeof forest)[]): void => t.arrive({ t: 'rulesView', view: { ...search, revealed, v }, v });
    t.root.button('Done').click();
    sees(6, recruit); // Forest was drawn
    expect(look().hidden).toBe(true);
    sees(7, recruit, obj('l3', 'Forest', { zone: 'library' })); // a card not seen before
    expect(look().hidden).toBe(false);
    t.root.button('Done').click();
    sees(8); // shuffled: nothing is known any more
    sees(9, recruit);
    expect(look().hidden).toBe(false);
  });

  it('opens the search again after Done, as often as it is asked for, with the same cards', () => {
    const search = seatView({ ...playable, revealed: [obj('l1', 'Forest', { zone: 'library' }), obj('l2', 'Dawn Recruit', { zone: 'library' })] });
    const t = open(search);
    const look = (): FakeElement => t.root.find('look panel', (el) => el.className.includes('look-panel'));
    for (let i = 0; i < 3; i++) {
      t.root.button('Done').click();
      expect(look().hidden).toBe(true);
      t.root.find('library pile', (el) => el.dataset.aim === 'library' && el.className.includes('pile')).click({ clientX: 1, clientY: 1 });
      t.menuItem('Search the library').click();
      // The cards were already known to the viewer, so no new view need arrive.
      expect(look().hidden).toBe(false);
    }
  });

  it('keeps dice, the coin and Concede behind More; Concede only for a player still in a game still going', () => {
    const t = open(playable);
    t.root.button('More ▾').click();
    expect(t.menuItem('Concede').disabled).toBe(false);
    t.menuItem('d20').click();
    expect(t.sent.at(-1)).toEqual({ t: 'die', sides: 20 });
    t.root.button('More ▾').click();
    t.menuItem('Concede').click();
    const asked = (): FakeElement => body().find('confirm box', (el) => el.className === 'pt-confirm-backdrop');
    expect(t.sent).toHaveLength(1); // only the die: nothing before the answer
    asked().button('Cancel').click();
    expect(t.sent).toHaveLength(1);
    t.root.button('More ▾').click();
    t.menuItem('Concede').click();
    // The table's keys are off while the question is open: Space must not pass priority behind it.
    fireOnDocument('keydown', { key: ' ', target: asElement(new FakeElement('div')), preventDefault() {} });
    expect(t.sent).toHaveLength(1);
    asked().button('Concede').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'concede' }, v: 5 });
    const gone = open(seatView({ ...playable, players: [rulesPlayer(0, { stops: STOPS, status: 'left' }), rulesPlayer(1)] }));
    gone.root.button('More ▾').click();
    expect(gone.menuItem('Concede').disabled).toBe(true);
  });

  it('keeps Undo in its place, lit only while the server would take it', () => {
    const t = open(playable);
    expect([t.root.button('Undo').hidden, t.root.button('Undo').disabled]).toEqual([false, true]);
    t.controller.act({ t: 'fix', op: { op: 'life', seat: 0, set: 39 } });
    t.arrive({ t: 'rulesView', view: { ...playable, v: 6 }, v: 6 });
    expect(t.root.button('Undo').disabled).toBe(false);
    t.root.button('Undo').click();
    expect(t.sent.at(-1)).toEqual({ t: 'undo' });
  });

  it('offers to answer for a disconnected player the game waits on', () => {
    const room = roomOf('Ann', 'Bob');
    room.players[1] = playerSummary(1, {}, { name: 'Bob', connected: false });
    const t = open(seatView({ turn: { number: 2, active: 1, step: 'main1', priority: 1 }, waiting: [{ seat: 1, what: 'has priority' }], myActions: [] }), { room });
    expect(t.dock().textContent).toContain('Waiting on Bob');
    t.root.button('Answer for Bob').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rulesActFor', seat: 1 });
  });

  it('draws the question being asked in the dock above the big button, also one of a kind it does not know', () => {
    const t = open(seatView({ myPrompt: { ...prompt({ k: 'yesNo', text: 'x' }, { k: 'yesNo', yes: false }), title: 'voting', body: { k: 'vote' } as never, default: { k: 'vote', choice: 1 } as never } }));
    const card = t.dock().find('question', (el) => el.className === 'r-prompt');
    expect(card.dataset.kind).toBe('vote');
    expect(card.textContent).toContain('voting');
    const order = t.dock().elements();
    expect(order.indexOf(card)).toBeLessThan(order.indexOf(t.primary()));
    expect(t.primary().textContent).toBe('OK');
    t.primary().click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'vote', choice: 1 } }, v: 5 });
  });

  it('lets a spectator watch: no hand, no Pass, no fixes', () => {
    const t = open(seatView({ viewer: null, myActions: [], hand: [] }), { spectator: true });
    expect(t.root.textContent).toContain('You are watching');
    // Nothing to press: no big button, no "pass until" buttons, no life buttons on the seat watched from.
    expect(t.primary().disabled).toBe(true);
    expect(t.primary().hidden).toBe(true);
    expect(t.root.button('Pass to end of turn').hidden).toBe(true);
    const lifeButtons = t.root.elements().filter((el) => el.classList.contains('life-btn'));
    expect(lifeButtons.length).toBeGreaterThan(0);
    expect(lifeButtons.every((b) => b.hidden)).toBe(true);
    const turnTags = t.root.elements().filter((el) => el.classList.contains('active-tag') && el.parentNode && (el.parentNode as { classList?: { contains(c: string): boolean } }).classList?.contains('me-name'));
    expect(turnTags.map((el) => el.textContent)).not.toContain('your turn');
    expect(t.root.button('Fix…').disabled).toBe(true);
    t.root.button('More ▾').click();
    expect(t.menuItem('Concede').disabled).toBe(true);
    expect(t.menuItem('d6').disabled).toBe(true);
  });

  it("names the piles of the seat a spectator watches from after that player, not 'Your'", () => {
    const t = open(seatView({ viewer: null, myActions: [], hand: [] }), { spectator: true });
    const viewer = (): FakeElement => t.root.find('pile viewer', (el) => el.className === 'pile-viewer');
    t.root.find('the graveyard below', (el) => el.getAttribute('aria-label') === 'Graveyard: look through it').click();
    expect(viewer().hidden).toBe(false);
    expect(viewer().textContent).toContain("Ann's graveyard");
    expect(viewer().textContent).not.toContain('Your graveyard');
    t.root.find('the exile below', (el) => el.getAttribute('aria-label') === 'Exile: look through it').click();
    expect(viewer().textContent).toContain("Ann's exile");
    // A seated player still reads "Your".
    const seated = open(playable);
    seated.root.find('the graveyard below', (el) => el.getAttribute('aria-label') === 'Graveyard: look through it').click();
    expect(seated.root.find('pile viewer', (el) => el.className === 'pile-viewer').textContent).toContain('Your graveyard');
  });
});

describe("a player's designations and emblems on the seat plate", () => {
  it("shows the monarch, the city's blessing and emblems, and keeps emblems out of the command pile", () => {
    const emblem = obj('e1', 'Emblem', { kind: 'emblem', zone: 'command', owner: 1 });
    const t = open(seatView({
      command: [emblem],
      players: [rulesPlayer(0, { stops: STOPS, monarch: true }), rulesPlayer(1, { blessing: true, emblems: [{ id: 'e1', text: ['Creatures you control get +1/+1.'] }] })],
      myActions: [{ action: { t: 'pass' }, obj: null, label: 'Pass' }],
    }));
    // The opponent's area is drawn before the viewer's own.
    const tags = t.root.elements().filter((el) => el.className.includes('r-desig'));
    expect(tags.map((el) => [el.dataset.kind, el.textContent])).toStrictEqual([['blessing', "city's blessing"], ['emblem', 'emblem'], ['monarch', '♛ monarch']]);
    expect(tags[1]?.title).toBe('Emblem: Creatures you control get +1/+1.');
    // No card is drawn for the emblem.
    expect(t.root.elements().filter((el) => el.dataset.iid === 'e1').length).toBe(0);
  });
});

describe('an emblem with an ability to activate', () => {
  it('is activated by a click on its tag; one with none is not', () => {
    const view = (usable: boolean) => seatView({
      command: [obj('e1', 'Emblem', { kind: 'emblem', zone: 'command', owner: 0 })],
      players: [rulesPlayer(0, { stops: STOPS, emblems: [{ id: 'e1', text: ['{1}: Draw a card.'] }] }), rulesPlayer(1, {})],
      myActions: [{ action: { t: 'pass' }, obj: null, label: 'Pass' }, ...(usable ? [{ action: { t: 'activate' as const, obj: 'e1', ability: 0 }, obj: 'e1', label: 'Draw a card' }] : [])],
    });
    const t = open(view(true));
    const tag = () => t.root.find('the emblem tag', (el) => el.className.includes('r-desig'));
    expect(tag().className).toContain('r-usable');
    // A button, so that the keyboard reaches it.
    expect(tag().tagName).toBe('button');
    tag().click();
    expect(JSON.stringify(t.sent)).toContain('"activate","obj":"e1"');
    expect(open(view(false)).root.find('the emblem tag', (el) => el.className.includes('r-desig')).className).not.toContain('r-usable');
  });
});

describe("the shield by the life total of a player a card is keeping in the game", () => {
  it('is drawn for them and names the card, above and below the table, and goes when they are safe again', () => {
    const players = (mine?: string, theirs?: string) => [
      rulesPlayer(0, { stops: STOPS, ...(mine === undefined ? {} : { life: -3, keptAliveBy: mine }) }),
      rulesPlayer(1, theirs === undefined ? {} : { life: 0, keptAliveBy: theirs }),
    ];
    const view = seatView({ players: players('Test Signet Ring', 'Test Guardian') });
    const t = open(view);
    const shields = () => t.root.elements().filter((el) => el.className.includes('life-shield') && !el.hidden).map((el) => el.title);
    expect(shields()).toStrictEqual([
      'Test Guardian keeps them from losing the game at 0 life or less.',
      'Test Signet Ring keeps them from losing the game at 0 life or less.',
    ]);
    t.arrive({ t: 'rulesView', view: { ...view, players: players(), v: 6 }, v: 6 });
    expect(shields()).toStrictEqual([]);
  });
});

describe('a permanent that became a copy, on the table', () => {
  it('is drawn as the card it copies, with a mark that says what it really is; an opponent\'s too, and a card the viewer has no picture or entry for by its name', () => {
    const mine = obj('c1', 'Dawn Recruit', { rules: objRules('Copper Warden', { copy: true }) });
    const theirs = obj('c2', 'Grave Whisperer', { owner: 1, rules: objRules('Card Nobody Here Has', { copy: true }) });
    const plain = obj('c3', 'Amber Idol', { rules: objRules('Amber Idol', { types: ['artifact'], pt: null, basePt: null }) });
    const t = open(seatView({ battlefield: [mine, theirs, plain], players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)] }));
    const marks = (id: string) => t.card(id).elements().filter((el) => el.classList.contains('r-copy')).map((el) => [el.textContent, el.title]);
    expect(t.card('c1').textContent).toContain('Copper Warden');
    expect(t.card('c1').textContent).not.toContain('Dawn Recruit');
    expect(marks('c1')).toEqual([['copy', 'A copy of Copper Warden for now. The card itself is Dawn Recruit.']]);
    expect(t.card('c2').textContent).toContain('Card Nobody Here Has');
    expect(t.card('c2').textContent).not.toContain('Grave Whisperer');
    expect(marks('c2')).toEqual([['copy', 'A copy of Card Nobody Here Has for now. The card itself is Grave Whisperer.']]);
    expect(marks('c3')).toEqual([]);
    // The copy ends: the card is itself again, with no mark.
    t.arrive({ t: 'rulesView', v: 6, view: seatView({ v: 6, battlefield: [obj('c1', 'Dawn Recruit', { rules: objRules('Dawn Recruit') })], players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)] }) } as never);
    expect(t.card('c1').textContent).toContain('Dawn Recruit');
    expect(marks('c1')).toEqual([]);
  });
});
