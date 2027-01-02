// Every kind of question the engine asks, drawn and answered: the exact message each control sends
// (an option's own button, or the picks followed by the big button), and the one-click default. A
// kind this client does not know is still shown and answerable.
import type { Answer, Prompt } from '@proxytable/rules';
import { describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, obj, objRules, prompt, roomOf, rulesPlayer, rulesUi, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { hintLabel } from './cardRules.js';
import { modeTexts, renderPrompt } from './promptPanel.js';

useFakeDom();

const battlefield = [
  obj('a1', 'Dawn Recruit'),
  obj('a2', 'Dawn Recruit'),
  obj('b1', 'Grave Whisperer', { owner: 1 }),
];
const hand = [obj('h1', 'Plains', { zone: 'hand' }), obj('h2', 'Island', { zone: 'hand' })];
const PLAN = { taps: [{ source: 'a1', ability: 0, produce: ['W' as const] }], fromPool: [0], life: 0, x: null };

/** The panel for one prompt; redraw() draws it again as the table would after a pick. */
function panel(p: Prompt, extra: Parameters<typeof seatView>[0] = {}) {
  const f = fakeRules(seatView({ battlefield, hand, myPrompt: p, ...extra }));
  const redraw = (): void => {
    root = asFake(renderPrompt(ui, () => {})!);
  };
  const ui = rulesUi(f.controller, { rerender: redraw });
  let root = asFake(renderPrompt(ui, () => {})!);
  return {
    ...f,
    get root() {
      return root;
    },
    /** The big button of the dock: it sends the picks, or the default. */
    primary: (): boolean => f.controller.primary(null),
    label: (): string | undefined => f.controller.primaryAction()?.label,
    /** The answer sent last. */
    answer: (): unknown => {
      const m = f.sent.at(-1) as { t: string; action: { t: string; answer?: unknown } } | undefined;
      expect(m?.t).toBe('rules');
      return m?.action.answer;
    },
  };
}

const startsWith = (root: FakeElement, text: string): FakeElement => root.find('button "' + text + '…"', (el) => el.tagName === 'button' && el.textContent.startsWith(text));
const input = (root: FakeElement, n: number): FakeElement => root.elements().filter((el) => el.tagName === 'input')[n]!;
const chips = (root: FakeElement, text: string): FakeElement[] => root.elements().filter((el) => el.className.includes('r-chip') && el.textContent === text);
const titled = (root: FakeElement, title: string): FakeElement[] => root.elements().filter((el) => el.title === title);
const type = (el: FakeElement, value: string, event = 'input'): void => {
  el.value = value;
  el.dispatch(event);
};

type Case = [kind: string, body: Prompt['body'], dflt: Answer, act: (p: ReturnType<typeof panel>) => void, sent: Answer | { t: 'cancel' }];

const CASES: Case[] = [
  ['mulligan', { k: 'mulligan', handSize: 7, free: true }, { k: 'mulligan', keep: true }, (p) => p.root.button('Mulligan').click(), { k: 'mulligan', keep: false }],
  [
    'bottom',
    { k: 'bottom', n: 1, from: ['h1', 'h2'] },
    { k: 'bottom', objs: ['h1'] },
    (p) => {
      startsWith(p.root, 'Island').click();
      expect(startsWith(p.root, 'Island').textContent).toBe('Island #1');
      p.primary();
    },
    { k: 'bottom', objs: ['h2'] },
  ],
  [
    'targets',
    { k: 'targets', reqs: [{ what: 'any', min: 1, max: 1, text: 'any target' }], legal: [[{ player: 1 }, { obj: 'b1' }]] },
    { k: 'targets', chosen: [[{ player: 1 }]] },
    (p) => {
      p.root.button('Bob').click();
      p.root.button('Grave Whisperer').click();
      expect(p.label()).toBe('Confirm targets');
      p.primary();
    },
    { k: 'targets', chosen: [[{ obj: 'b1' }]] },
  ],
  [
    'modes',
    { k: 'modes', min: 1, max: 2, texts: ['Draw a card.', 'Gain 3 life.'] },
    { k: 'modes', modes: [0] },
    (p) => {
      p.root.button('Gain 3 life.').click();
      p.primary();
    },
    { k: 'modes', modes: [0, 1] },
  ],
  [
    'x',
    { k: 'x', max: 5 },
    { k: 'x', x: 0 },
    (p) => {
      type(input(p.root, 0), '3');
      expect(p.label()).toBe('X = 3');
      p.primary();
    },
    { k: 'x', x: 3 },
  ],
  [
    'divide',
    { k: 'divide', total: 3, among: [{ player: 1 }, { obj: 'b1' }], min: 1 },
    { k: 'divide', amounts: [2, 1] },
    (p) => {
      // The − and + beside each amount.
      titled(p.root, 'One less')[0]!.click();
      expect(p.root.textContent).toContain('1 left to give out');
      titled(p.root, 'One more')[1]!.click();
      p.primary();
    },
    { k: 'divide', amounts: [1, 2] },
  ],
  ['pay', { k: 'pay', cost: { mana: [{ k: 'generic', n: 1 }] as never, parts: [] }, plan: PLAN }, { k: 'pay', plan: PLAN }, (p) => p.root.button('Pay from my pool').click(), { k: 'pay', plan: null }],
  [
    'orderTriggers',
    {
      k: 'orderTriggers',
      items: [
        { id: 't1', source: 'a1', text: 'first' },
        { id: 't2', source: 'a2', text: 'second' },
      ],
    },
    { k: 'orderTriggers', order: ['t1', 't2'] },
    (p) => {
      p.root.byTitle('Later').click();
      expect(p.label()).toBe('Confirm order');
      p.primary();
    },
    { k: 'orderTriggers', order: ['t2', 't1'] },
  ],
  [
    'attackers',
    { k: 'attackers', options: [{ id: 'a1', targets: [{ player: 1 }] }, { id: 'a2', targets: [{ player: 1 }] }], must: [] },
    { k: 'attackers', attacks: [] },
    (p) => {
      // The second of the two creatures of that name.
      chips(p.root, 'Dawn Recruit')[1]!.click();
      expect(p.label()).toBe('Attack with 1');
      p.primary();
    },
    { k: 'attackers', attacks: [{ id: 'a2', target: { player: 1 } }] },
  ],
  [
    'blockers',
    { k: 'blockers', options: [{ id: 'a1', canBlock: ['b1'], maxBlocks: 1 }] },
    { k: 'blockers', blocks: [] },
    (p) => {
      chips(p.root, 'Grave Whisperer')[0]!.click();
      expect(p.label()).toBe('Block with 1');
      p.primary();
    },
    { k: 'blockers', blocks: [{ id: 'a1', attackers: ['b1'] }] },
  ],
  [
    'assignDamage',
    { k: 'assignDamage', source: 'a1', total: 3, recipients: [{ obj: 'b1' }, { player: 1 }], lethal: [1, 0], trample: true },
    { k: 'assignDamage', amounts: [1, 2] },
    (p) => {
      type(input(p.root, 0), '3');
      type(input(p.root, 1), '0');
      expect(p.label()).toBe('Assign damage');
      p.primary();
    },
    { k: 'assignDamage', amounts: [3, 0] },
  ],
  ['replacement', { k: 'replacement', options: ['Exile it instead', 'It enters tapped'] }, { k: 'replacement', choice: 0 }, (p) => p.root.button('It enters tapped').click(), { k: 'replacement', choice: 1 }],
  [
    'commanderToCommand',
    { k: 'commanderToCommand', obj: 'a1', from: 'graveyard', to: 'command' },
    { k: 'commanderToCommand', move: true },
    (p) => p.root.button('No, leave it in your graveyard').click(),
    { k: 'commanderToCommand', move: false },
  ],
  ['yesNo', { k: 'yesNo', text: 'You may draw a card.' }, { k: 'yesNo', yes: false }, (p) => p.root.button('Yes').click(), { k: 'yesNo', yes: true }],
  [
    'chooseObjects',
    { k: 'chooseObjects', from: ['h1', 'h2'], min: 0, max: 2, text: 'Discard any number' },
    { k: 'chooseObjects', objs: [] },
    (p) => {
      p.root.button('Plains').click();
      p.root.button('Island').click();
      p.primary();
    },
    { k: 'chooseObjects', objs: ['h1', 'h2'] },
  ],
  ['choosePlayer', { k: 'choosePlayer', options: [0, 1], text: 'Choose a player' }, { k: 'choosePlayer', seat: 0 }, (p) => p.root.button('Bob').click(), { k: 'choosePlayer', seat: 1 }],
  ['chooseColor', { k: 'chooseColor', options: ['W', 'G'], text: 'Choose a color' }, { k: 'chooseColor', color: 'W' }, (p) => p.root.button('Green').click(), { k: 'chooseColor', color: 'G' }],
  [
    'chooseNumber',
    { k: 'chooseNumber', min: 1, max: 4, text: 'Choose a number' },
    { k: 'chooseNumber', n: 1 },
    (p) => {
      type(input(p.root, 0), '4');
      expect(p.label()).toBe('Choose 4');
      p.primary();
    },
    { k: 'chooseNumber', n: 4 },
  ],
  [
    'chooseType',
    { k: 'chooseType', options: ['Elf', 'Goblin'], free: true, text: 'Choose a creature type' },
    { k: 'chooseType', type: 'Elf' },
    (p) => {
      p.root.button('Goblin').click();
      expect(p.label()).toBe('Choose Goblin');
      p.primary();
    },
    { k: 'chooseType', type: 'Goblin' },
  ],
  ['legend', { k: 'legend', objs: ['a1', 'a2'] }, { k: 'legend', keep: 'a1' }, (p) => p.root.elements().filter((el) => el.tagName === 'button')[1]!.click(), { k: 'legend', keep: 'a2' }],
  [
    'confirmReading',
    { k: 'confirmReading', obj: 'a1', explained: 'Draw a card.' },
    { k: 'confirmReading', apply: true },
    (p) => p.root.button('Resolve it by hand').click(),
    { k: 'confirmReading', apply: false },
  ],
  ['resolveByHand', { k: 'resolveByHand', obj: 'a1', text: 'Swap two creatures.' }, { k: 'resolveByHand', done: true }, (p) => p.root.button('Done').click(), { k: 'resolveByHand', done: true }],
];

describe('the words of modes', () => {
  const spell = { id: 's1', kind: 'spell', controller: 0, source: null, text: 'Choose one —\n• Create a 1/1 Spirit token.\n• Draw a card.', targets: [], x: null, modes: [], confidence: 'understood', inProgress: true } as never;
  it('come from the bullet lines of the spell when the game names them only by number', () => {
    expect(modeTexts(['Mode 1', 'Mode 2'], [spell])).toEqual(['Mode 1: Create a 1/1 Spirit token.', 'Mode 2: Draw a card.']);
  });
  it('stay as the game gave them otherwise', () => {
    expect(modeTexts(['Add {R}', 'Add {G}'], [spell])).toEqual(['Add {R}', 'Add {G}']);
    expect(modeTexts(['Mode 1', 'Mode 2', 'Mode 3'], [spell])).toEqual(['Mode 1', 'Mode 2', 'Mode 3']);
  });
});

describe('the question panel', () => {
  it('has a case for every kind of prompt the engine has', () => {
    expect(CASES.map((c) => c[0]).sort()).toEqual(
      [
        'mulligan', 'bottom', 'targets', 'modes', 'x', 'divide', 'pay', 'orderTriggers', 'attackers', 'blockers', 'assignDamage',
        'replacement', 'commanderToCommand', 'yesNo', 'chooseObjects', 'choosePlayer', 'chooseColor', 'chooseNumber', 'chooseType',
        'legend', 'confirmReading', 'resolveByHand',
      ].sort(),
    );
  });

  it.each(CASES)('%s: the player\'s own answer is sent exactly', (kind, body, dflt, act, sent) => {
    const p = panel(prompt(body, dflt));
    expect(p.root.dataset.kind).toBe(kind);
    act(p);
    expect(p.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: sent }, v: 5 });
  });

  it.each(CASES)('%s: the default is one press of the big button', (_kind, body, dflt) => {
    const p = panel(prompt(body, dflt));
    p.controller.primary(null);
    expect(p.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: dflt }, v: 5 });
  });

  it('the pay window shows what is owed, what is floating and what Pay will do; the big button pays the plan', () => {
    const cost = { mana: [{ kind: 'color', c: 'W' }, { kind: 'generic', n: 2 }] as never, parts: [] };
    const p = panel(prompt({ k: 'pay', cost, plan: PLAN }, { k: 'pay', plan: PLAN }), {
      players: [rulesPlayer(0, { pool: [{ type: 'W', snow: false, restricted: false }] }), rulesPlayer(1)],
    });
    const pips = p.root.elements().filter((el) => el.className.includes('pip') && (el.className.includes('owed') || el.className.includes('covered')));
    expect(pips.map((el) => [el.textContent, el.className.includes('covered')])).toEqual([['W', true], ['1', false], ['1', false]]);
    expect(p.root.find('pay window', (el) => el.className.includes('r-pay') && el.dataset.owed !== undefined).dataset.owed).toBe('2');
    expect(p.root.find('floating', (el) => el.className.includes('r-pay-pool')).textContent).toBe('FloatingW1');
    expect(p.root.textContent).toContain('taps the card marked Auto');
    expect(p.label()).toBe('Pay');
    p.primary();
    expect(p.answer()).toEqual({ k: 'pay', plan: PLAN });
    p.root.button('Pay from my pool').click();
    expect(p.answer()).toEqual({ k: 'pay', plan: null });
  });

  it('the pay window says what changed the cost (a cost change in force), and nothing when nothing did', () => {
    const cost = { mana: [{ kind: 'generic', n: 1 }] as never, parts: [] };
    const changed = panel(prompt({ k: 'pay', cost, plan: PLAN, changes: ['{1} less (Thrift Engine)', '{2} more (Toll Gate)'] }, { k: 'pay', plan: PLAN }));
    expect(changed.root.find('changes', (el) => el.className.includes('r-pay-changes')).textContent).toBe('Changed1 less (Thrift Engine); 2 more (Toll Gate)');
    const plain = panel(prompt({ k: 'pay', cost, plan: PLAN }, { k: 'pay', plan: PLAN }));
    expect(plain.root.elements().some((el) => el.className.includes('r-pay-changes'))).toBe(false);
  });

  it('the pay window says what the plan costs besides tapping, and nothing when it only taps', () => {
    const cost = { mana: [{ kind: 'generic', n: 1 }] as never, parts: [] };
    const dear = panel(prompt({ k: 'pay', cost, plan: PLAN, takes: ['Test Staff: pay 2 life'] }, { k: 'pay', plan: PLAN }));
    expect(dear.root.find('takes', (el) => el.className.includes('r-pay-takes')).textContent).toBe('Also costsTest Staff: pay 2 life');
    const plain = panel(prompt({ k: 'pay', cost, plan: PLAN }, { k: 'pay', plan: PLAN }));
    expect(plain.root.elements().some((el) => el.className.includes('r-pay-takes'))).toBe(false);
  });

  it('with no way to pay, the window says so and the big button cancels', () => {
    const p = panel(prompt({ k: 'pay', cost: { mana: [{ kind: 'generic', n: 9 }] as never, parts: [] }, plan: null }, { k: 'pay', plan: null }), {
      myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }],
    });
    expect(p.root.textContent).toContain('No way to pay it as things stand.');
    expect(p.label()).toBe('Cancel');
    p.primary();
    expect(p.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'cancel' }, v: 5 });
  });

  it('says why the picks cannot be sent; the big button then sends the suggestion, and says so', () => {
    const p = panel(prompt({ k: 'chooseObjects', from: ['h1', 'h2'], min: 2, max: 2, text: 'Discard two' }, { k: 'chooseObjects', objs: ['h1', 'h2'] }));
    expect(p.label()).toBe('Confirm');
    p.root.button('Plains').click();
    expect(p.root.find('problem', (el) => el.className === 'r-problem').textContent).toBe('Choose 2.');
    expect(p.label()).toBe('Use the suggestion');
    p.root.find('the suggestion', (el) => el.className.includes('r-suggest')).click();
    expect(p.answer()).toEqual({ k: 'chooseObjects', objs: ['h1', 'h2'] });
    p.primary();
    expect(p.answer()).toEqual({ k: 'chooseObjects', objs: ['h1', 'h2'] });
  });

  it('a choice that must reach a total is not sent below it', () => {
    const least = { k: 'chooseObjects' as const, from: ['a1', 'b1'], min: 1, max: 2, text: 'Exile cards.', atLeast: { stat: 'manaValue' as const, n: 4, values: { a1: 2, b1: 3 } } };
    // The picks begin as the suggestion: one is taken out of them, and put back last.
    const suggested = { k: 'chooseObjects' as const, objs: ['b1', 'a1'] };
    const below = panel(prompt(least, suggested));
    below.root.button('Grave Whisperer (3)').click();
    expect(below.root.textContent).toContain('Total 2 of at least 4');
    expect(below.root.find('problem', (el) => el.className === 'r-problem').textContent).toBe('Total mana value 2: 4 or more is needed.');
    below.primary();
    expect(below.answer()).toEqual(suggested);
    const reached = panel(prompt(least, suggested));
    reached.root.button('Grave Whisperer (3)').click();
    reached.root.button('Grave Whisperer (3)').click();
    reached.primary();
    expect(reached.answer()).toEqual({ k: 'chooseObjects', objs: ['a1', 'b1'] });
  });

  it('a choice with a limit on the total names each with what it counts for, and is not sent above the limit', () => {
    const limit = { k: 'chooseObjects' as const, from: ['a1', 'b1'], min: 0, max: 2, text: 'Choose any number.', atMost: { stat: 'manaValue' as const, n: 4, values: { a1: 2, b1: 3 } } };
    const p = panel(prompt(limit, { k: 'chooseObjects', objs: [] }));
    p.root.button('Dawn Recruit (2)').click();
    expect(p.root.textContent).toContain('Total 2 of at most 4');
    p.root.button('Grave Whisperer (3)').click();
    expect(p.root.find('problem', (el) => el.className === 'r-problem').textContent).toBe('Total mana value 5: no more than 4.');
    p.primary();
    expect(p.answer()).toEqual({ k: 'chooseObjects', objs: [] });
    p.root.button('Dawn Recruit (2)').click();
    p.primary();
    expect(p.answer()).toEqual({ k: 'chooseObjects', objs: ['b1'] });
  });

  it('a choice that must reach a total (collect evidence) is not sent below it', () => {
    const need = { k: 'chooseObjects' as const, from: ['a1', 'b1'], min: 0, max: 2, text: 'Choose cards.', atLeast: { stat: 'manaValue' as const, n: 4, values: { a1: 2, b1: 3 } } };
    // The picks begin as the suggestion: one is taken out of them, and put back last.
    const suggested = { k: 'chooseObjects' as const, objs: ['a1', 'b1'] };
    const below = panel(prompt(need, suggested));
    below.root.button('Dawn Recruit (2)').click();
    expect(below.root.textContent).toContain('Total 3 of at least 4');
    expect(below.root.find('problem', (el) => el.className === 'r-problem').textContent).toBe('Total mana value 3: 4 or more is needed.');
    below.primary();
    expect(below.answer()).toEqual(suggested);
    const reached = panel(prompt(need, suggested));
    reached.root.button('Dawn Recruit (2)').click();
    reached.root.button('Dawn Recruit (2)').click();
    reached.primary();
    expect(reached.answer()).toEqual({ k: 'chooseObjects', objs: ['b1', 'a1'] });
  });

  it('targets with a limit on their total are not sent above it', () => {
    const req = { what: 'object' as const, min: 0, max: 9, text: 'any number of target creatures with total power 3 or less', atMost: { stat: 'power' as const, n: 3, values: { a1: 2, b1: 2 } } };
    const p = panel(prompt({ k: 'targets', reqs: [req], legal: [[{ obj: 'a1' }, { obj: 'b1' }]] }, { k: 'targets', chosen: [[]] }));
    p.root.button('Dawn Recruit').click();
    p.root.button('Grave Whisperer').click();
    expect(p.root.find('problem', (el) => el.className === 'r-problem').textContent).toContain('Total power 4: no more than 3');
    p.primary();
    expect(p.answer()).toEqual({ k: 'targets', chosen: [[]] });
  });

  it('crewing a Vehicle: each creature is named with its power, the total is shown, and too little power is not sent', () => {
    const crewers = [
      obj('c1', 'Dawn Recruit', { rules: objRules('Dawn Recruit', { types: ['creature'], pt: [1, 1] }) }),
      obj('c2', 'Hill Ogre', { rules: objRules('Hill Ogre', { types: ['creature'], pt: [3, 3] }) }),
    ];
    const body = { k: 'chooseObjects' as const, from: ['c1', 'c2'], min: 0, max: 2, text: 'Tap creatures with total power 3 or more.', totalPower: 3 };
    const p = panel(prompt(body, { k: 'chooseObjects', objs: ['c2'] }), { battlefield: crewers });
    expect(p.root.textContent).toContain('Tap creatures with total power 3 or more.');
    expect(p.root.textContent).toContain('Total power 3 of 3');
    expect(p.label()).toBe('Confirm');
    // Swap the 3/3 for the 1/1: not enough, so the big button offers the suggestion instead.
    p.root.button('Hill Ogre (power 3)').click();
    p.root.button('Dawn Recruit (power 1)').click();
    expect(p.root.textContent).toContain('Total power 1 of 3');
    expect(p.root.find('problem', (el) => el.className === 'r-problem').textContent).toBe('Total power 1: 3 or more is needed.');
    expect(p.label()).toBe('Use the suggestion');
    p.root.button('Hill Ogre (power 3)').click();
    expect(p.root.textContent).toContain('Total power 4 of 3');
    p.primary();
    expect(p.answer()).toEqual({ k: 'chooseObjects', objs: ['c1', 'c2'] });
  });

  it('offers crew as an ability to activate and suspend under its own name', () => {
    expect(hintLabel({ obj: 'v1', label: 'Crew 2', action: { t: 'activate', obj: 'v1', ability: 0 } } as never)).toBe('Activate: Crew 2');
    expect(hintLabel({ obj: 'h1', label: 'Suspend 2 (exile it from your hand with 2 time counters)', action: { t: 'activate', obj: 'h1', ability: 1 } } as never)).toBe('Suspend 2 (exile it from your hand with 2 time counters)');
  });

  it('cards only shown (nothing to choose) are named, with no count and nothing to click but the big button', () => {
    const p = panel(prompt({ k: 'chooseObjects', from: ['h1', 'h2'], min: 0, max: 0, text: 'You are looking at these cards. Go on when you have seen them.' }, { k: 'chooseObjects', objs: [] }));
    expect(p.root.textContent).toContain('You are looking at these cards.');
    expect(p.root.textContent).not.toContain('(0)');
    expect(p.root.textContent).not.toContain('Click the glowing cards');
    expect(chips(p.root, 'Plains')).toHaveLength(1);
    expect(chips(p.root, 'Island')).toHaveLength(1);
    expect(p.root.elements().filter((el) => el.tagName === 'BUTTON' && el.className.includes('r-chip'))).toStrictEqual([]);
    p.primary();
    expect(p.answer()).toEqual({ k: 'chooseObjects', objs: [] });
  });

  it('numbers the options of a choice for the number keys, and marks the one the big button sends', () => {
    const p = panel(prompt({ k: 'yesNo', text: 'You may draw a card.' }, { k: 'yesNo', yes: false }));
    expect([p.root.button('Yes').dataset.n, p.root.button('No').dataset.n]).toEqual(['1', '2']);
    expect(p.root.button('No').className).toContain('dflt');
    expect(p.root.button('Yes').className).not.toContain('dflt');
    const modes = panel(prompt({ k: 'modes', min: 1, max: 1, texts: ['Draw a card.', 'Gain 3 life.'] }, { k: 'modes', modes: [0] }));
    expect(modes.root.button('Gain 3 life.').dataset.n).toBe('2');
  });
  it('modes that are worth something: one that no longer fits puts out the first picked', () => {
    const p = panel(prompt({ k: 'modes', min: 0, max: 5, texts: ['Draw a card.', 'Gain 3 life.', 'Gain 9 life.'], worth: [1, 2, 3] }, { k: 'modes', modes: [] }));
    for (const name of ['1: Draw a card.', '2: Gain 3 life.', '3: Gain 9 life.']) p.root.button(name).click();
    expect(p.root.textContent).toContain('worth up to 5 together (5 so far)');
    p.primary();
    expect(p.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'modes', modes: [1, 2] } }, v: 5 }]);
  });

  it('assigns combat damage with − and +, and says what is left', () => {
    const p = panel(prompt({ k: 'assignDamage', source: 'a1', total: 3, recipients: [{ obj: 'b1' }, { player: 1 }], lethal: [1, 0], trample: true }, { k: 'assignDamage', amounts: [1, 2] }));
    titled(p.root, 'One more')[0]!.click();
    expect(p.root.textContent).toContain('1 too many');
    expect(p.label()).toBe('Use the suggestion');
    titled(p.root, 'One less')[1]!.click();
    expect(p.label()).toBe('Assign damage');
    p.primary();
    expect(p.answer()).toEqual({ k: 'assignDamage', amounts: [2, 1] });
  });

  it('greys out for "another target" what is chosen before it, and only that', () => {
    const req = (text: string, more: object = {}) => ({ what: 'object' as const, min: 1, max: 1, text, ...more });
    const legal = [{ obj: 'a1' }, { obj: 'b1' }];
    const ask = (more: object) => panel(prompt({ k: 'targets', reqs: [req('target creature'), req('a second target', more)], legal: [legal, legal] }, { k: 'targets', chosen: [[{ obj: 'a1' }], [{ obj: 'b1' }]] }));
    const p = ask({ apart: true });
    const off = () => [...chips(p.root, 'Dawn Recruit'), ...chips(p.root, 'Grave Whisperer')].map((el) => el.disabled);
    // Each name once for the first target, once for the other.
    expect(off()).toEqual([false, true, false, false]);
    expect(chips(p.root, 'Dawn Recruit')[1]!.title).toBe('Chosen already, and this one must be another target');
    // Chosen first after all, it is taken from the second.
    chips(p.root, 'Grave Whisperer')[0]!.click();
    expect(off()).toEqual([false, false, false, true]);
    expect(p.controller.draft!.problem()).toContain('a second target');
    p.controller.draft!.activeReq = 1;
    expect([...p.controller.draft!.candidates().objs]).toEqual(['a1']);
    chips(p.root, 'Dawn Recruit')[1]!.click();
    p.primary();
    expect(p.answer()).toEqual({ k: 'targets', chosen: [[{ obj: 'b1' }], [{ obj: 'a1' }]] });

    // Without "another", one creature may be both (CR 115.3).
    const both = ask({});
    const second = chips(both.root, 'Dawn Recruit')[1]!;
    expect(second.disabled).toBe(false);
    second.click();
    both.primary();
    expect(both.answer()).toEqual({ k: 'targets', chosen: [[{ obj: 'a1' }], [{ obj: 'a1' }]] });
  });

  it('gives a target back, or changes it, by a click on the table', () => {
    const legal = [{ obj: 'a1' }, { obj: 'a2' }, { obj: 'b1' }];
    const p = panel(prompt({ k: 'targets', reqs: [{ what: 'object', min: 1, max: 1, text: 'target creature' }, { what: 'object', min: 0, max: 1, text: 'another target creature', apart: true }], legal: [legal, legal] }, { k: 'targets', chosen: [[{ obj: 'a1' }], []] }));
    const draft = p.controller.draft!;
    draft.clickObj('a2');
    expect(draft.chosen).toEqual([[{ obj: 'a1' }], [{ obj: 'a2' }]]);
    draft.clickObj('a1');
    expect(draft.chosen).toEqual([[], [{ obj: 'a2' }]]);
    draft.clickObj('b1');
    expect([draft.chosen, draft.activeReq]).toEqual([[[{ obj: 'b1' }], [{ obj: 'a2' }]], 0]);
    expect(draft.clickObj('zz')).toBe(false);
  });

  it('attacks with everything from one button, aimed where the player aimed', () => {
    const body = { k: 'attackers' as const, options: [{ id: 'a1', targets: [{ player: 1 }, { player: 2 }] }, { id: 'a2', targets: [{ player: 1 }, { player: 2 }] }], must: [] };
    const f = fakeRules(seatView({ battlefield, hand, myPrompt: prompt(body, { k: 'attackers', attacks: [] }) }), { room: roomOf('Ann', 'Bob', 'Cat') });
    let root = asFake(renderPrompt(rulesUi(f.controller), () => {})!);
    const redraw = (): void => void (root = asFake(renderPrompt(rulesUi(f.controller), () => {})!));
    expect(f.controller.primaryAction()?.label).toBe('No attacks');
    // Aim at Cat, then everything attacks.
    chips(root, 'Cat')[0]!.click();
    redraw();
    root.button('Attack with everything').click();
    redraw();
    expect(root.button('Attack with everything').dataset.key).toBe('B');
    // "Clear" goes back to no attack: no second button offers the same.
    expect(root.elements().some((el) => el.className.includes('r-suggest'))).toBe(false);
    expect(f.controller.primaryAction()?.label).toBe('Attack with 2');
    f.controller.primary(null);
    expect(f.sent.at(-1)).toEqual({
      t: 'rules',
      action: { t: 'answer', prompt: 'p1', answer: { k: 'attackers', attacks: [{ id: 'a1', target: { player: 2 } }, { id: 'a2', target: { player: 2 } }] } },
      v: 5,
    });
  });

  it('asks about the commander from where it went (the engine asks after it moved, CR 704.6d), and words the title for the viewer', () => {
    const p = panel(prompt({ k: 'commanderToCommand', obj: 'a1', from: 'exile', to: 'command' }, { k: 'commanderToCommand', move: true }, { title: 'deciding whether to put their commander into the command zone' }));
    expect(p.root.textContent).toContain('Your commander Dawn Recruit went to exile. Move it to the command zone?');
    expect(p.root.textContent).toContain('Deciding whether to put your commander into the command zone');
    expect(p.root.button('No, leave it in exile')).toBeDefined();
  });

  it('shows the card text and quick fixes when the player resolves by hand', () => {
    const p = panel(prompt({ k: 'resolveByHand', obj: 'a1', text: 'Swap two creatures.' }, { k: 'resolveByHand', done: true }));
    expect(p.root.textContent).toContain('Swap two creatures.');
    p.root.button('Draw a card').click();
    expect(p.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'fix', op: { op: 'draw', seat: 0, n: 1 } }, v: 5 });
    expect(p.root.button('Fix…')).toBeDefined();
    expect(p.label()).toBe('Done');
  });

  it('shows a kind it does not know by its title and answers with its default', () => {
    const unknown = { id: 'p9', seat: 0, for: null, title: 'voting on a proposal', body: { k: 'vote', options: ['yes', 'no'] }, default: { k: 'vote', choice: 0 }, private: false } as unknown as Prompt;
    const p = panel(unknown);
    expect(p.root.textContent).toContain('voting on a proposal');
    expect(p.root.dataset.kind).toBe('vote');
    // Nothing in the card answers it: the big button does, with the game's own default.
    expect(p.label()).toBe('OK');
    expect(p.sent).toEqual([]);
    p.controller.primary(null);
    expect(p.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'answer', prompt: 'p9', answer: { k: 'vote', choice: 0 } }, v: 5 });
  });
});

describe('a player in the words of a question', () => {
  it('is known to the engine only as "Seat 2": the panel says the name, in a question, a mode and an effect\'s words', () => {
    const asked = (body: Prompt['body'], dflt: Answer): string => panel(prompt(body, dflt)).root.textContent;
    const yes = asked({ k: 'yesNo', text: 'Does Seat 2 get one more of each kind of counter they have?' }, { k: 'yesNo', yes: false });
    expect(yes).toContain('Does Bob get one more of each kind of counter they have?');
    expect(asked({ k: 'modes', min: 1, max: 1, texts: ['Seat 1 (you)', 'Seat 2'] }, { k: 'modes', modes: [0] })).toMatch(/Ann \(you\).*Bob/);
    // A seat nobody sits in stays as it is.
    expect(asked({ k: 'yesNo', text: 'Attack Seat 3?' }, { k: 'yesNo', yes: false })).toContain('Attack Seat 3?');
  });
});

describe('costs and requirements of combat in the prompts (CR 508.1g, 509.1c-d)', () => {
  const two = { mana: [{ kind: 'generic', n: 2 }] as never, parts: [] };

  it('an attacker that costs something says so on its chip, and one that must block or costs something on its row', () => {
    const a = panel(prompt({ k: 'attackers', options: [{ id: 'a1', targets: [{ player: 1 }], costs: [two] }, { id: 'a2', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [] }));
    expect(chips(a.root, 'Dawn Recruit (costs 2)')).toHaveLength(1);
    expect(chips(a.root, 'Dawn Recruit')).toHaveLength(1);
    const b = panel(prompt({ k: 'blockers', options: [{ id: 'a1', canBlock: ['b1'], maxBlocks: 1, must: true }, { id: 'a2', canBlock: ['b1'], maxBlocks: 1, cost: two }] }, { k: 'blockers', blocks: [] }));
    expect(b.root.textContent).toContain('Dawn Recruit (must block)');
    expect(b.root.textContent).toContain('Dawn Recruit (costs 2)');
  });

  it('the cost of a declaration can be refused: the declaration is taken back; the big button pays the plan', () => {
    const p = panel(prompt({ k: 'pay', cost: two, plan: PLAN, declaring: 'attack' }, { k: 'pay', plan: PLAN }));
    expect(p.label()).toBe('Pay');
    p.root.button("Don't pay: choose again").click();
    expect(p.answer()).toEqual({ k: 'pay', plan: null, back: true });
    // A payment for a spell has no such button.
    const cast = panel(prompt({ k: 'pay', cost: two, plan: PLAN }, { k: 'pay', plan: PLAN }));
    expect(cast.root.elements().some((el) => el.tagName === 'button' && el.textContent.startsWith("Don't pay"))).toBe(false);
  });

  it('with no way to pay it, the big button takes the declaration back instead of cancelling a cast', () => {
    const p = panel(prompt({ k: 'pay', cost: two, plan: null, declaring: 'block' }, { k: 'pay', plan: null, back: true }));
    expect(p.root.textContent).toContain("or don't pay and choose again");
    expect(p.label()).toBe("Don't pay");
    p.primary();
    expect(p.answer()).toEqual({ k: 'pay', plan: null, back: true });
  });
});

describe('the question whether to keep the opening hand', () => {
  it.each<[string, Prompt['body'], string]>([
    ['the first hand', { k: 'mulligan', handSize: 7, free: true }, 'Keep this hand of 7 cards? This mulligan is free.'],
    ['after the free one', { k: 'mulligan', handSize: 7, free: false }, 'Keep this hand of 7 cards? After another mulligan you would keep 6.'],
    ['in a hand a fix made smaller', { k: 'mulligan', handSize: 3, free: false }, 'Keep this hand of 3 cards?'],
    ['after two more', { k: 'mulligan', handSize: 7, free: false, bottom: 2 }, 'Keep 5 of these 7 cards? You choose 2 to put on the bottom of your library. After another mulligan you would keep 4.'],
  ])('says how many cards would be kept: %s', (_name, body, text) => {
    expect(panel(prompt(body, { k: 'mulligan', keep: true })).root.textContent).toContain(text);
  });
});

it('says which values X may have when it is the mana value of a card given for it', () => {
  const p = panel(prompt({ k: 'x', min: 2, max: 5, only: [2, 5] }, { k: 'x', x: 2 }));
  expect(p.root.textContent).toContain('(2 or 5)');
});
