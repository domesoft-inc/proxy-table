// The dock: what the one big button says and sends for every kind of question and every state of
// priority, the step pips with their stops, whom the game waits for, and the smaller buttons.
import type { Action, Answer, PassStop, Prompt } from '@proxytable/rules';
import { afterEach, describe, expect, it } from 'vitest';
import type { FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, mountRulesView, obj, prompt, roomOf, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { closeMenu } from '../menus.js';
import { closeSettings, isSettingsOpen } from '../settingsDialog.js';
import { NAG_MS } from './controller.js';
import { closeShortcutSheet, isShortcutSheetOpen } from './keys.js';

useFakeDom();

const STOPS = { own: ['main1' as const], opponents: ['end' as const], onOpponentStack: true, whenAttacked: true, skipWhenNothingToDo: false, autoCommanderToCommand: false, passUntil: null };
const battlefield = [obj('a1', 'Dawn Recruit'), obj('a2', 'Dawn Recruit'), obj('b1', 'Grave Whisperer', { owner: 1 })];
const hand = [obj('h1', 'Plains', { zone: 'hand' }), obj('h2', 'Island', { zone: 'hand' })];
const PLAN = { taps: [{ source: 'a1', ability: 0, produce: ['W' as const] }], fromPool: [0], life: 0, x: null };
const tables: { close(): void }[] = [];
const open = (...args: Parameters<typeof mountRulesView>) => {
  const t = mountRulesView(...args);
  tables.push(t);
  return t;
};
afterEach(() => {
  closeMenu();
  closeSettings();
  closeShortcutSheet();
  for (const t of tables.splice(0)) t.close();
});

/** Each kind of question with its default: the label of the big button, which sends exactly that default. */
const LABELS: [kind: string, body: Prompt['body'], dflt: Answer, label: string][] = [
  ['mulligan (keep)', { k: 'mulligan', handSize: 7, free: true }, { k: 'mulligan', keep: true }, 'Keep'],
  ['bottom', { k: 'bottom', n: 1, from: ['h1', 'h2'] }, { k: 'bottom', objs: ['h1'] }, 'Confirm'],
  ['targets', { k: 'targets', reqs: [{ what: 'any', min: 1, max: 1, text: 'any target' }] as never, legal: [[{ player: 1 }, { obj: 'b1' }]] }, { k: 'targets', chosen: [[{ player: 1 }]] }, 'Confirm targets'],
  ['modes', { k: 'modes', min: 1, max: 2, texts: ['Draw a card.', 'Gain 3 life.'] }, { k: 'modes', modes: [0] }, 'Confirm'],
  ['x', { k: 'x', max: 5 }, { k: 'x', x: 2 }, 'X = 2'],
  ['divide', { k: 'divide', total: 3, among: [{ player: 1 }, { obj: 'b1' }], min: 1 }, { k: 'divide', amounts: [2, 1] }, 'Confirm'],
  ['pay', { k: 'pay', cost: { mana: [{ kind: 'generic', n: 1 }], parts: [] } as never, plan: PLAN }, { k: 'pay', plan: PLAN }, 'Pay'],
  ['orderTriggers', { k: 'orderTriggers', items: [{ id: 't1', source: 'a1', text: 'first' }, { id: 't2', source: 'a2', text: 'second' }] }, { k: 'orderTriggers', order: ['t1', 't2'] }, 'Confirm order'],
  ['attackers (none)', { k: 'attackers', options: [{ id: 'a1', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [] }, 'No attacks'],
  ['attackers (some)', { k: 'attackers', options: [{ id: 'a1', targets: [{ player: 1 }] }], must: ['a1'] }, { k: 'attackers', attacks: [{ id: 'a1', target: { player: 1 } }] }, 'Attack with 1'],
  ['blockers (none)', { k: 'blockers', options: [{ id: 'a1', canBlock: ['b1'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [] }, 'No blocks'],
  ['assignDamage', { k: 'assignDamage', source: 'a1', total: 3, recipients: [{ obj: 'b1' }, { player: 1 }], lethal: [1, 0], trample: true }, { k: 'assignDamage', amounts: [1, 2] }, 'Assign damage'],
  ['replacement', { k: 'replacement', options: ['Exile it instead', 'It enters tapped'] }, { k: 'replacement', choice: 0 }, 'OK'],
  ['commanderToCommand', { k: 'commanderToCommand', obj: 'a1', from: 'graveyard', to: 'command' }, { k: 'commanderToCommand', move: true }, 'To the command zone'],
  ['yesNo (no)', { k: 'yesNo', text: 'You may draw a card.' }, { k: 'yesNo', yes: false }, 'No'],
  ['yesNo (yes)', { k: 'yesNo', text: 'Untap it?' }, { k: 'yesNo', yes: true }, 'Yes'],
  ['chooseObjects (none)', { k: 'chooseObjects', from: ['h1', 'h2'], min: 0, max: 2, text: 'Discard any number' }, { k: 'chooseObjects', objs: [] }, 'Choose none'],
  ['choosePlayer', { k: 'choosePlayer', options: [0, 1], text: 'Choose a player' }, { k: 'choosePlayer', seat: 1 }, 'Bob'],
  ['chooseColor', { k: 'chooseColor', options: ['W', 'G'], text: 'Choose a color' }, { k: 'chooseColor', color: 'G' }, 'Green'],
  ['chooseNumber', { k: 'chooseNumber', min: 1, max: 4, text: 'Choose a number' }, { k: 'chooseNumber', n: 1 }, 'Choose 1'],
  ['chooseType', { k: 'chooseType', options: ['Elf', 'Goblin'], free: true, text: 'Choose a creature type' }, { k: 'chooseType', type: 'Elf' }, 'Choose Elf'],
  ['legend', { k: 'legend', objs: ['a1', 'a2'] }, { k: 'legend', keep: 'a1' }, 'Keep Dawn Recruit'],
  ['confirmReading', { k: 'confirmReading', obj: 'a1', explained: 'Draw a card.' }, { k: 'confirmReading', apply: true }, 'Apply this reading'],
  ['resolveByHand', { k: 'resolveByHand', obj: 'a1', text: 'Swap two creatures.' }, { k: 'resolveByHand', done: true }, 'Done'],
];

describe('the big button', () => {
  it.each(LABELS)('%s: says what it will do, and does exactly that', (_kind, body, dflt, label) => {
    const t = open(seatView({ battlefield, hand, myPrompt: prompt(body, dflt), waiting: [{ seat: 0, what: 'choosing' }], myActions: [] }));
    expect(t.primary().textContent).toBe(label);
    expect(t.primary().disabled).toBe(false);
    t.primary().click();
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: dflt }, v: 5 }]);
  });

  it('has a label for every kind of prompt the engine has', () => {
    const kinds = new Set(LABELS.map(([, body]) => body.k));
    expect([...kinds].sort()).toEqual(
      ['mulligan', 'bottom', 'targets', 'modes', 'x', 'divide', 'pay', 'orderTriggers', 'attackers', 'blockers', 'assignDamage', 'replacement', 'commanderToCommand', 'yesNo', 'chooseObjects', 'choosePlayer', 'chooseColor', 'chooseNumber', 'chooseType', 'legend', 'confirmReading', 'resolveByHand'].sort(),
    );
  });

  it('is Pass with priority, whoever\'s turn it is, and sends the pass the game offers', () => {
    for (const active of [0, 1]) {
      const t = open(seatView({ turn: { number: 3, active, step: 'declareBlockers', priority: 0 } }));
      expect(t.primary().textContent).toBe('Pass');
      t.primary().click();
      expect(t.sent).toEqual([{ t: 'rules', action: { t: 'pass' }, v: 5 }]);
    }
  });

  it('is greyed out when the game is not waiting on this player, and sends nothing', () => {
    const t = open(seatView({ turn: { number: 3, active: 1, step: 'main1', priority: 1 }, waiting: [{ seat: 1, what: 'has priority' }], myActions: [] }));
    expect(t.primary().disabled).toBe(true);
    expect(t.primary().className).not.toContain('mine');
    t.primary().click();
    expect(t.sent).toEqual([]);
  });

  it('is Cancel when a cost cannot be paid, and Mulligan when that is the default', () => {
    const unpayable = prompt({ k: 'pay', cost: { parts: [] }, plan: null }, { k: 'pay', plan: null });
    const t = open(seatView({ myPrompt: unpayable, myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }] }));
    expect(t.primary().textContent).toBe('Cancel');
    t.primary().click();
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'cancel' }, v: 5 }]);
    const mull = fakeRules(seatView({ myPrompt: prompt({ k: 'mulligan', handSize: 7, free: false }, { k: 'mulligan', keep: false }) }));
    expect(mull.controller.primaryAction()?.label).toBe('Mulligan');
  });

  it('carries a gold ring while the game waits on this player, and the dock says "Waiting on you" after half a minute', () => {
    const t = open(seatView());
    expect(t.primary().className).toContain('mine');
    expect(t.dock().textContent).toContain('You have priority');
    expect(t.dock().textContent).not.toContain('Waiting on you');
    t.advance(NAG_MS - 1000);
    t.draw();
    expect(t.dock().textContent).not.toContain('Waiting on you');
    t.advance(2000);
    t.draw();
    expect(t.dock().textContent).toContain('Waiting on you');
    expect(t.primary().className).toContain('nag');
    // The viewer's own seat plate has the same gold: the table marks the seat as waited on.
    expect(t.root.find('own area', (el) => el.classList.contains('me')).className).toContain('r-waiting');
    // Acting starts the count again.
    t.primary().click();
    t.arrive({ t: 'rulesView', view: seatView({ v: 6 }), v: 6 });
    expect(t.dock().textContent).not.toContain('Waiting on you');
  });
});

describe('whom the game waits for', () => {
  it('names the other players in plain words', () => {
    const room = roomOf('Ann', 'Bob', 'Cat');
    const t = open(
      seatView({
        players: [rulesPlayer(0), rulesPlayer(1), rulesPlayer(2)],
        graveyards: [[], [], []],
        turn: { number: 2, active: 1, step: 'declareBlockers', priority: null },
        waiting: [{ seat: 1, what: 'choosing blockers' }, { seat: 2, what: 'choosing blockers' }],
        myActions: [],
      }),
      { room },
    );
    expect(t.dock().find('status', (el) => el.className === 'r-status').textContent).toBe('Waiting on Bob and Cat');
    expect(t.dock().textContent).toContain("Bob's turn");
    const one = open(seatView({ turn: { number: 2, active: 1, step: 'declareBlockers', priority: null }, waiting: [{ seat: 1, what: 'choosing blockers' }], myActions: [] }));
    expect(one.dock().find('status', (el) => el.className === 'r-status').textContent).toBe('Waiting on Bob · choosing blockers');
  });

  it('says "Your move" above a question, and who else is still deciding', () => {
    const t = open(seatView({ stage: 'mulligan', turn: { number: 0, active: 0, step: 'untap', priority: null }, myPrompt: prompt({ k: 'mulligan', handSize: 7, free: true }, { k: 'mulligan', keep: true }), waiting: [{ seat: 0, what: 'deciding whether to keep their opening hand' }, { seat: 1, what: 'deciding whether to keep their opening hand' }], myActions: [] }));
    expect(t.dock().find('status', (el) => el.className === 'r-status').textContent).toBe('Your moveAlso waiting on Bob · deciding whether to keep their opening hand');
    expect(t.dock().textContent).toContain('Mulligans');
  });

  it('says when the turn or the phase is an extra one', () => {
    const plain = open(seatView({ turn: { number: 4, active: 1, step: 'beginCombat', priority: 1 } }));
    expect(plain.dock().textContent).toContain("Bob's turn");
    expect(plain.dock().textContent).not.toContain('extra');
    const theirs = open(seatView({ turn: { number: 4, active: 1, step: 'beginCombat', priority: 1, extra: { turn: true, phase: true } } }));
    expect(theirs.dock().textContent).toContain("Bob's extra turn");
    expect(theirs.dock().textContent).toContain('(extra phase)');
    const mine = open(seatView({ turn: { number: 5, active: 0, step: 'main2', priority: 0, extra: { turn: true } } }));
    expect(mine.dock().textContent).toContain('Your extra turn');
    expect(mine.dock().textContent).not.toContain('(extra phase)');
  });
});

describe('the step pips', () => {
  const pip = (t: ReturnType<typeof open>, step: string): FakeElement => t.dock().find('pip ' + step, (el) => el.classList.contains('r-pip') && el.dataset.step === step);
  const view = (extra = {}) => seatView({ players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)], ...extra });

  it('are one line of thirteen, with the current step lit, earlier ones filled and the stops ringed', () => {
    const t = open(view({ turn: { number: 3, active: 0, step: 'beginCombat', priority: 0 } }));
    const pips = t.dock().elements().filter((el) => el.classList.contains('r-pip'));
    expect(pips).toHaveLength(13);
    expect(new Set(pips.map((el) => el.parentNode)).size).toBe(1);
    expect(pips.filter((el) => el.classList.contains('current')).map((el) => el.dataset.step)).toEqual(['beginCombat']);
    expect(pips.filter((el) => el.classList.contains('past')).map((el) => el.dataset.step)).toEqual(['untap', 'upkeep', 'draw', 'main1']);
    // On the viewer's own turn the rings are the stops of their own turns.
    expect(pips.filter((el) => el.classList.contains('stop')).map((el) => el.dataset.step)).toEqual(['main1']);
    expect(pip(t, 'main1').title).toContain('Main 1');
  });

  it('show the stops for other players\' turns on another player\'s turn', () => {
    const t = open(view({ turn: { number: 4, active: 1, step: 'upkeep', priority: 0 } }));
    const stops = t.dock().elements().filter((el) => el.classList.contains('r-pip') && el.classList.contains('stop'));
    expect(stops.map((el) => el.dataset.step)).toEqual(['end']);
  });

  it('a click sets a stop with the same setStops action the Stops editor sends, and a click on a ringed pip clears it', () => {
    const t = open(view());
    pip(t, 'declareAttackers').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, own: ['main1', 'declareAttackers'] } }, v: 5 });
    pip(t, 'main1').click();
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, own: [] } }, v: 5 });
    // On someone else's turn the click edits the other list, and leaves "pass until" as it is.
    const passing = { ...STOPS, passUntil: { k: 'endOfTurn' as const, turn: 4 } };
    const other = open(seatView({ players: [rulesPlayer(0, { stops: passing }), rulesPlayer(1)], turn: { number: 4, active: 1, step: 'upkeep', priority: 0 } }));
    pip(other, 'upkeep').click();
    expect(other.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'setStops', stops: { ...passing, opponents: ['end', 'upkeep'] } }, v: 5 });
  });

  it('cannot stop where nobody gets priority, nor for a spectator', () => {
    const t = open(view());
    pip(t, 'untap').click();
    pip(t, 'cleanup').click();
    expect(t.sent).toEqual([]);
    const watching = open(seatView({ viewer: null, myActions: [] }), { spectator: true });
    pip(watching, 'main1').click();
    expect(watching.sent).toEqual([]);
  });
});

describe('the smaller buttons', () => {
  const view = (extra = {}) => seatView({ players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)], ...extra });
  const action = (t: ReturnType<typeof open>, i = -1): Action | undefined => (t.sent.at(i) as { action?: Action } | undefined)?.action;

  it('"Pass to end of turn" waits at a spell and says why and what comes after it', () => {
    const t = open(view());
    t.root.button('Pass to end of turn').click();
    expect(action(t)).toEqual({ t: 'setStops', stops: { ...STOPS, passUntil: { k: 'endOfTurn', turn: 3 } } });
    const stops = { ...STOPS, passUntil: { k: 'endOfTurn' as const, turn: 3 } };
    const notice = () => t.dock().find('the notice', (el) => el.classList.contains('r-notice'));
    t.arrive({ t: 'rulesView', view: view({ v: 6, players: [rulesPlayer(0, { stops }), rulesPlayer(1)], myActions: [] }), v: 6 });
    expect(notice().hidden).toBe(true);
    expect(t.root.button('Passing to end of turn: stop').hidden).toBe(false);
    t.arrive({ t: 'rulesView', view: view({ v: 7, players: [rulesPlayer(0, { stops, passStop: { k: 'spell', by: 1 } }), rulesPlayer(1)] }), v: 7 });
    expect(notice().hidden).toBe(false);
    expect(notice().textContent).toBe('Stopped: Bob cast a spell');
    expect(t.root.button('Then passing to end of turn: stop').hidden).toBe(false);
    expect(t.primary().textContent).toContain('Pass');
  });

  it.each<[PassStop, string]>([
    [{ k: 'copy', by: 1 }, 'Stopped: Bob copied a spell'],
    [{ k: 'ability', by: 1 }, 'Stopped: Bob activated an ability'],
    [{ k: 'trigger', by: 1 }, 'Stopped: an ability of Bob triggered'],
    [{ k: 'mine' }, 'Stopped: an ability of yours triggered'],
    [{ k: 'attack', by: 1 }, 'Stopped: Bob is attacking you'],
    [{ k: 'question' }, 'Stopped: the game needs an answer from you'],
    [{ k: 'myTurn' }, 'Stopped: your turn has begun'],
    [{ k: 'moved' }, 'Stopped: the step was changed by hand'],
  ])('says why the passing stopped: %j', (passStop, text) => {
    const t = open(seatView({ players: [rulesPlayer(0, { stops: STOPS, passStop }), rulesPlayer(1)] }));
    expect(t.dock().find('the notice', (el) => el.classList.contains('r-notice')).textContent).toBe(text);
    // It is over: the buttons are back.
    expect(t.root.button('Pass to end of turn').hidden).toBe(false);
  });

  it('"Pass until something happens" becomes "stop" while the game passes for the player', () => {
    const t = open(view());
    expect(t.root.button('Pass until something happens').hidden).toBe(false);
    t.root.button('Pass until something happens').click();
    expect(action(t)).toEqual({ t: 'setStops', stops: { ...STOPS, passUntil: { k: 'change', sinceSeq: 0 } } });
    const passing = { ...STOPS, passUntil: { k: 'change' as const, sinceSeq: 0 } };
    t.arrive({ t: 'rulesView', view: seatView({ v: 6, players: [rulesPlayer(0, { stops: passing }), rulesPlayer(1)], myActions: [] }), v: 6 });
    expect(t.root.button('Pass until something happens').hidden).toBe(true);
    expect(t.root.button('Pass to end of turn').hidden).toBe(true);
    const stop = t.root.button('Passing until something happens: stop');
    expect(stop.hidden).toBe(false);
    stop.click();
    expect(action(t)).toEqual({ t: 'setStops', stops: { ...STOPS, passUntil: null } });
  });

  it('shows Cancel only while a spell or ability is being cast', () => {
    const t = open(view());
    expect(t.root.button('Cancel').hidden).toBe(true);
    const casting = open(view({ myPrompt: prompt({ k: 'x', max: 3 }, { k: 'x', x: 0 }), myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }] }));
    expect(casting.root.button('Cancel').hidden).toBe(false);
    casting.root.button('Cancel').click();
    expect(casting.sent).toEqual([{ t: 'rules', action: { t: 'cancel' }, v: 5 }]);
    // While a question is open the two "pass until" buttons step aside.
    expect(casting.root.button('Pass to end of turn').hidden).toBe(true);
  });

  it('opens the stops in Settings and the shortcuts sheet', () => {
    const t = open(view());
    t.root.button('Stops…').click();
    expect(isSettingsOpen()).toBe(true);
    closeSettings();
    t.root.byTitle('Keyboard shortcuts').click();
    expect(isShortcutSheetOpen()).toBe(true);
    expect((document.body as unknown as FakeElement).textContent).toContain('Pass to the end of this turn');
  });
});
