// The question the game is asking this player, as a card in the dock above the big button, with a
// control for every kind of prompt (packages/rules prompts.ts). Where the question is about things
// on the table the table itself is the control (glowing cards, seat plates); the card says what to
// click and shows what is picked. The big button sends the answer; a kind this client does not
// know yet is still shown by its title and answered with its default.
import type { Answer, Prompt, StackItemView } from '@proxytable/rules';
import { h } from '../dom.js';
import { bigNumber } from '../bigNumber.js';
import { manaCounts, poolCounts, poolTitle } from '../manaPool.js';
import type { Ui } from '../uiTypes.js';
import { hidePeek, peekCards } from './cardPeek.js';
import type { RulesController } from './controller.js';
import { rangeText, targetsOffered, type PromptDraft } from './draft.js';
import { openFixPanel } from './fixPanel.js';
import { ptNow, unblockedDamage } from './incoming.js';
import { loopQuestion } from './loopOffer.js';
import { outsideChoices } from './outsideCards.js';
import { costPips } from './pay.js';
import { cardPictures, forgetPicture } from './pickCards.js';
import { reportable } from './report.js';
import { openReportDialog } from './reportDialog.js';
import { answerText, costText, forYou, objName, planText, sameTarget, seatName, targetName, withNames, type Names } from './words.js';

/** Kinds answered by a button of their own; every other question also needs the big button's answer. */
const ANSWERS_ITSELF = new Set(['mulligan', 'yesNo']);

/** The dock's big button and Cancel, repeated in the pop-up so the answer is given where the question is. */
function popupActions(c: Ctx): HTMLElement | null {
  const primary = c.rules.primaryAction();
  const confirm = primary && primary.action.t === 'answer' && !ANSWERS_ITSELF.has(c.prompt.body.k)
    ? btn(primary.label, (el) => c.rules.primary({ el }), 'accent r-confirm')
    : null;
  const cancel = c.rules.view?.myActions.some((a) => a.action.t === 'cancel')
    ? btn('Cancel', (el) => c.rules.act({ t: 'cancel' }, { el }))
    : null;
  return confirm || cancel ? h('div.r-prompt-actions.r-popup-actions', null, confirm, cancel) : null;
}

/** Where the pop-up was dragged to, off centre; it stays there for the questions that follow. */
const moved = { x: 0, y: 0 };

/** Dragging the title moves the pop-up, to reach the cards behind it. */
function draggable(panel: HTMLElement, handle: HTMLElement): void {
  const place = (): void => {
    if (panel.style) panel.style.translate = `${moved.x}px ${moved.y}px`;
  };
  place();
  handle.addEventListener('pointerdown', (e: PointerEvent) => {
    const from = { x: e.clientX - moved.x, y: e.clientY - moved.y };
    handle.setPointerCapture?.(e.pointerId);
    const move = (m: PointerEvent): void => {
      // Never so far that the title cannot be reached again.
      moved.x = Math.max(-window.innerWidth / 2 + 60, Math.min(window.innerWidth / 2 - 60, m.clientX - from.x));
      moved.y = Math.max(-window.innerHeight / 3, Math.min(window.innerHeight / 2 - 40, m.clientY - from.y));
      place();
    };
    const up = (): void => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
}

const COLOR_NAME: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
const ZONE_WORDS: Record<string, string> = { graveyard: 'your graveyard', exile: 'exile', hand: 'your hand', library: 'your library', battlefield: 'the battlefield', stack: 'the stack', command: 'the command zone' };

/**
 * The words of each mode. The game may name them only "Mode 1", "Mode 2"…; then the bullet lines
 * of the spell or ability on the stack with as many modes give their text.
 */
export function modeTexts(texts: readonly string[], stack: readonly StackItemView[]): string[] {
  if (!texts.every((t) => /^Mode \d+$/.test(t))) return [...texts];
  for (const item of stack) {
    const bullets = item.text.split('\n').filter((l) => /^\s*[•●*-]\s+/.test(l)).map((l) => l.replace(/^\s*[•●*-]\s+/, '').trim());
    if (bullets.length === texts.length) return bullets.map((b, i) => texts[i] + ': ' + b);
  }
  return [...texts];
}

interface Ctx {
  ui: Ui;
  rules: RulesController;
  prompt: Prompt;
  draft: PromptDraft;
  names: Names;
  /** Sends an answer from a control of this panel. */
  send(answer: Answer, el: Element): void;
  /** Redraws the panel after a pick. */
  redraw(): void;
  /** After a typed number: the field keeps its focus, the rest catches up. */
  soft(): void;
  /** The next number key: options are numbered in the order they are drawn. */
  key: number;
}

const btn = (label: string, onclick: (el: HTMLButtonElement) => void, cls = '', title = ''): HTMLButtonElement => {
  const b = h('button.btn', { type: 'button', class: cls, title }, label);
  b.addEventListener('click', () => onclick(b));
  return b;
};

/** Gives a control the next number key (1 to 9): the key presses it. */
function numbered<T extends HTMLElement>(c: Ctx, el: T): T {
  if (c.key <= 9) el.dataset.n = String(c.key++);
  return el;
}

/** An option that answers at once: a numbered button; the one the big button would send is marked. */
function option(c: Ctx, label: string, answer: Answer, title = ''): HTMLButtonElement {
  const dflt = !c.rules.mustPick && JSON.stringify(answer) === JSON.stringify(c.prompt.default);
  return numbered(c, btn(label, (el) => c.send(answer, el), 'r-opt' + (dflt ? ' dflt' : ''), title));
}

/** A chip that toggles a pick. */
const chip = (label: string, on: boolean, onclick: () => void, title = ''): HTMLButtonElement => {
  const b: HTMLButtonElement = h('button.r-chip', { type: 'button', class: on ? 'on' : '', title }, label);
  b.addEventListener('click', onclick);
  return b;
};

/** A number with − and + beside it; typing in it works too. */
function stepper(c: Ctx, value: number, min: number | null, max: number | null, change: (n: number) => void): HTMLElement {
  const input = h('input.r-number', { type: 'number', value: String(value) });
  if (min !== null) input.min = String(min);
  if (max !== null) input.max = String(max);
  input.addEventListener('input', () => {
    change(Math.trunc(Number(input.value) || 0));
    c.soft();
  });
  const step = (by: number) => (): void => {
    const next = Math.trunc(Number(input.value) || 0) + by;
    if ((min !== null && next < min) || (max !== null && next > max)) return;
    change(next);
    c.draft.version += 1;
    c.redraw();
  };
  return h(
    'span.r-stepper',
    null,
    h('button.mini.r-step-btn', { type: 'button', title: 'One less', onclick: step(-1) }, '−'),
    input,
    h('button.mini.r-step-btn', { type: 'button', title: 'One more', onclick: step(1) }, '+'),
  );
}

/** The button that sends the game's own answer, named by what that answer is where it has a name. */
const suggestion = (c: Ctx): string => {
  const text = answerText(c.names, c.prompt.default);
  return text === 'OK' ? 'Use the suggestion' : 'Suggested: ' + text;
};

const noneSuggested = (p: Prompt): boolean =>
  (p.default.k === 'attackers' && p.default.attacks.length === 0) || (p.default.k === 'blockers' && p.default.blocks.length === 0);

/** Under a question answered with picks: why the picks cannot be sent yet, and the game's own suggestion. */
function foot(c: Ctx): HTMLElement {
  const row = h('div.r-prompt-foot');
  const fill = (): void => {
    const problem = c.draft.problem();
    const own = c.draft.answer();
    const differs = own !== null && JSON.stringify(own) !== JSON.stringify(c.prompt.default);
    row.replaceChildren(
      ...(problem ? [h('span.r-problem', null, problem)] : []),
      // In combat "Clear" already goes back to a suggestion of nothing.
      ...((differs && !noneSuggested(c.prompt)) || problem ? [btn(suggestion(c), (el) => c.send(c.prompt.default, el), 'small ghost r-suggest', 'Send what the game suggests instead of your picks')] : []),
    );
  };
  fill();
  const soft = c.soft;
  c.soft = () => {
    fill();
    soft();
  };
  return row;
}

/** A mana symbol as a round pip. */
const pip = (text: string, colour: string, cls = ''): HTMLElement => h('span.pip', { class: `pip-${colour} ${cls}`, dataset: { c: colour } }, text);

function payWindow(c: Ctx, b: Extract<Prompt['body'], { k: 'pay' }>): (HTMLElement | null)[] {
  const { names, rules } = c;
  const me = rules.seat;
  const pool = me === null ? [] : (rules.view?.players[me]?.pool ?? []);
  const pips = costPips(b.cost.mana, pool.map((u) => String(u.type)));
  const owed = pips.filter((p) => !p.covered).length;
  const other = costText({ ...b.cost, mana: [] });
  const auto = b.plan?.taps.length ?? 0;
  return [
    h(
      'div.r-pay',
      { dataset: { owed: String(owed) } },
      h(
        'div.r-pay-row.r-pay-cost',
        null,
        h('span.r-pay-label', null, 'Cost'),
        h('span.r-pay-pips', null, ...pips.map((p) => pip(p.text, p.c, p.covered ? 'covered' : 'owed')), pips.length === 0 ? h('span.muted', null, 'no mana') : null),
        other && other !== 'nothing' ? h('span.r-pay-other', null, '+ ' + other) : null,
      ),
      // CR 601.2f: what changed the cost, so that a total that differs from the card is no surprise.
      b.changes && b.changes.length > 0 ? h('div.r-pay-row.r-pay-changes', null, h('span.r-pay-label', null, 'Changed'), h('span.r-pay-changes-text', null, b.changes.join('; '))) : null,
      h(
        'div.r-pay-row.r-pay-pool',
        { title: poolTitle(pool) },
        h('span.r-pay-label', null, 'Floating'),
        h('span.r-pay-pips', null, ...manaCounts(poolCounts(pool)), pool.length === 0 ? h('span.muted', null, 'none') : null),
      ),
      b.plan === null
        ? h('p.r-plan.none', null, planText(names, null) + (b.declaring ? " Tap lands for mana first, or don't pay and choose again." : ' Tap lands for mana first, or cancel.'))
        : h(
            'div.r-pay-row.r-plan',
            { title: 'What Pay does: ' + planText(names, b.plan) + ' Or click lands to tap them yourself; click the one you tapped last to take it back.' },
            h('span.r-pay-label', null, 'Pay'),
            h('span.r-plan-text', null, auto > 0 ? 'taps the ' + (auto === 1 ? 'card' : auto + ' cards') + ' marked Auto' : owed === 0 ? 'spends your floating mana' : planText(names, b.plan)),
          ),
      // Mana that costs more than tapping (life, a sacrifice, a counter) is not taken without saying so.
      b.takes && b.takes.length > 0 ? h('div.r-pay-row.r-pay-takes', null, h('span.r-pay-label', null, 'Also costs'), h('span.r-pay-changes-text', null, b.takes.join('; '))) : null,
    ),
    h(
      'div.r-prompt-actions',
      null,
      btn('Pay from my pool', (el) => c.send({ k: 'pay', plan: null }, el), 'small', 'Pay with the mana floating in your pool as it is'),
      // A cost to attack or block: not paying takes the declaration back, and the game asks for it again.
      b.declaring ? btn("Don't pay: choose again", (el) => c.send({ k: 'pay', plan: null, back: true }, el), 'small ghost', b.declaring === 'attack' ? 'Take the attack back and choose attackers again' : 'Take the blocks back and choose blockers again') : null,
    ),
  ];
}

/** CR 103.5: always a full hand is drawn; what was mulliganed for goes back only from the hand that is kept. */
function keepText(hand: number, bottom: number, free: boolean): string {
  const cards = (n: number): string => n + ' card' + (n === 1 ? '' : 's');
  const kept = hand - bottom;
  const keep = bottom === 0 ? 'Keep this hand of ' + cards(hand) + '?' : 'Keep ' + kept + ' of these ' + cards(hand) + '? You choose ' + bottom + ' to put on the bottom of your library.';
  // (A hand of another size was changed by a fix: the next one is not as big as that.)
  return keep + (free ? ' This mulligan is free.' : hand === 7 ? ' After another mulligan you would keep ' + Math.max(0, kept - 1) + '.' : '');
}

function body(c: Ctx): (HTMLElement | null)[] {
  const { prompt, draft, names } = c;
  const b = withNames(names, prompt.body);
  switch (b.k) {
    case 'mulligan':
      return [
        h('p', null, keepText(b.handSize, b.bottom ?? 0, b.free)),
        h('div.r-prompt-actions', null, option(c, 'Keep', { k: 'mulligan', keep: true }), option(c, 'Mulligan', { k: 'mulligan', keep: false })),
      ];
    case 'bottom':
      return [
        h('p', null, 'Put ' + b.n + ' card' + (b.n === 1 ? '' : 's') + ' from your hand on the bottom of your library: click them in your hand. The first picked goes on the bottom first.'),
        h('div.r-chips', null, ...b.from.map((id) => numbered(c, chip(objName(names, id) + (draft.objs.includes(id) ? ' #' + (draft.objs.indexOf(id) + 1) : ''), draft.objs.includes(id), () => (draft.toggleObj(id, b.n), c.redraw()))))),
        foot(c),
      ];
    case 'targets':
      return [
        h('p.muted', null, 'Click the glowing cards or seats on the table, or the names here.'),
        ...b.reqs.map((req, i) =>
          h(
            'div.r-req',
            { class: i === draft.activeReq ? 'active' : '' },
            h('button.r-req-name', { type: 'button', title: 'Clicks on the table fill this one', onclick: () => ((draft.activeReq = i), c.redraw()) }, req.text + ' (' + rangeText(req.min, req.max) + ')'),
            h(
              'div.r-chips',
              null,
              ...targetsOffered(b, i).map((t) => {
                const on = (draft.chosen[i] ?? []).some((x) => sameTarget(x, t));
                const el = chip(targetName(names, t) + ((b.legal[i] ?? []).some((x) => sameTarget(x, t)) ? '' : ' (no longer legal, may stay)'), on, () => (draft.toggleFor(i, t), c.redraw()));
                if (draft.barred(i, t)) {
                  el.disabled = true;
                  el.title = 'Chosen already, and this one must be another target';
                  return el;
                }
                return i === draft.activeReq ? numbered(c, el) : el;
              }),
              targetsOffered(b, i).length === 0 ? h('span.muted', null, 'Nothing can be chosen.') : null,
            ),
          ),
        ),
        foot(c),
      ];
    case 'modes':
      return [
        h('p', null, b.worth ? 'Choose modes worth up to ' + b.max + ' together (' + draft.worth() + ' so far):' : 'Choose ' + rangeText(b.min, b.max) + (b.orNone ? ', or none' : '') + ':'),
        h('div.r-list.r-modes', null, ...modeTexts(b.texts, c.rules.view?.stack ?? []).map((text, i) => numbered(c, chip((b.worth ? b.worth[i] + ': ' : '') + text, draft.modes.includes(i), () => (draft.toggleMode(i), c.redraw()))))),
        foot(c),
      ];
    case 'x':
      return [h('label.r-field', null, 'X = ', stepper(c, draft.n, b.min ?? 0, b.max, (n) => (draft.n = n)), b.only ? h('span.muted', null, ' (' + b.only.join(', ').replace(/, (\d+)$/, ' or $1') + ')') : b.max === null ? null : h('span.muted', null, ' (at most ' + b.max + ')')), foot(c)];
    case 'divide': {
      const left = b.total - draft.amounts.reduce((a, n) => a + n, 0);
      return [
        h('p', null, 'Divide ' + (b.upTo ? 'up to ' : '') + b.total + ' among them' + (b.min > 0 ? ' (at least ' + b.min + ' each).' : '.')),
        ...b.among.map((t, i) => h('label.r-field.r-amount', null, h('span.r-amount-name', null, targetName(names, t) + (b.of?.[i] ? ' (' + b.of[i] + ')' : '')), stepper(c, draft.amounts[i] ?? 0, b.min, Math.min(b.total, b.most?.[i] ?? b.total), (n) => (draft.amounts[i] = n)))),
        left === 0 || (b.upTo && left > 0) ? null : h('p.r-left', null, left > 0 ? left + ' left to give out' : -left + ' too many'),
        foot(c),
      ];
    }
    case 'pay':
      return payWindow(c, b);
    case 'orderTriggers':
      return [
        h('p', null, (c.prompt.title === 'ordering the copies' ? 'Order the copies.' : 'Order your triggered abilities.') + ' The first goes on the stack first, so it resolves last.'),
        h(
          'ol.r-order',
          null,
          ...draft.order.map((id, i) => {
            const item = b.items.find((x) => x.id === id);
            return h(
              'li',
              null,
              h('span', null, (item?.source ? objName(names, item.source) + ': ' : '') + (item?.text ?? id)),
              h('button.mini', { type: 'button', title: 'Earlier', disabled: i === 0, onclick: () => (draft.moveTrigger(i, -1), c.redraw()) }, '↑'),
              h('button.mini', { type: 'button', title: 'Later', disabled: i === draft.order.length - 1, onclick: () => (draft.moveTrigger(i, 1), c.redraw()) }, '↓'),
            );
          }),
        ),
        foot(c),
      ];
    case 'attackers': {
      const defenders = draft.defenders();
      const aiming = defenders.length > 1;
      const all = btn('Attack with everything', () => (draft.attackAll(), c.redraw()), 'small', 'Every creature that can attack does (B)');
      all.dataset.key = 'B';
      return [
        h('p', null, 'Click the creatures that attack.' + (aiming ? ' They attack the player marked ⚔ (Aimed at, below): click another seat or name to aim the next ones there.' : '') + (b.together ? ' When one attacks, all that can must.' : b.must.length > 0 ? ' Some must attack if able.' : '')),
        aiming
          ? h(
              'div.r-chips.r-aim',
              null,
              h('span.muted', null, 'Aimed at'),
              ...defenders.map((t) => chip(targetName(names, t), draft.attackTarget !== null && sameTarget(draft.attackTarget, t), () => ((draft.attackTarget = t), draft.version++, c.redraw()), 'Creatures you click next attack this')),
            )
          : null,
        h(
          'div.r-chips.r-attackers',
          null,
          ...b.options.map((o) => {
            const now = draft.attacks.get(o.id);
            // What attacking costs (the dearest of its targets when they differ): asked for after the attackers are sent.
            const fee = (o.costs ?? []).filter((x) => x !== null).map((x) => costText(x as NonNullable<typeof x>))[0];
            const label = objName(names, o.id) + (now && aiming ? ' → ' + targetName(names, now) : '') + (b.must.includes(o.id) ? ' (must)' : '') + (fee ? ' (costs ' + fee + ')' : '');
            return chip(label, now !== undefined, () => (draft.clickObj(o.id), c.redraw()), now ? 'Attacking ' + targetName(names, now) + ': click to take it back' : 'Click to attack');
          }),
          b.options.length === 0 ? h('span.muted', null, 'Nothing can attack.') : null,
        ),
        h('div.r-prompt-actions', null, b.options.length > 0 ? all : null, draft.attacks.size > 0 ? btn('Clear', () => (draft.clearAttacks(), c.redraw()), 'small ghost', 'Nothing attacks') : null),
        foot(c),
      ];
    }
    case 'blockers': {
      const view = c.rules.view;
      const seat = c.prompt.seat;
      const damage = view ? unblockedDamage(view, seat, new Set([...draft.blocks.values()].flat())) : null;
      const sized = (id: string): string => [objName(names, id), ptNow(names.objects.get(id))].filter((s) => s !== '').join(' ');
      return [
        h('p', null, 'Click one of your creatures, then the attacker it blocks.'),
        damage === null ? null : h('p.r-incoming-total', null, 'Not blocked: ', h('strong', null, bigNumber(damage) + ' damage'), ' to you (' + bigNumber(view!.players[seat]?.life ?? 0) + ' life)'),
        ...b.options.map((o) => {
          const now = draft.blocks.get(o.id) ?? [];
          return h(
            'div.r-field.r-blocker',
            { class: draft.activeBlocker === o.id ? 'active' : '' },
            h('span.r-amount-name', null, sized(o.id) + (o.must ? ' (must block)' : '') + (o.cost ? ' (costs ' + costText(o.cost) + ')' : '')),
            h('span.muted', null, 'blocks'),
            ...o.canBlock.map((a) => chip(sized(a), now.includes(a), () => (draft.setBlock(o.id, now.includes(a) ? now.filter((x) => x !== a) : [...now, a].slice(-Math.max(1, o.maxBlocks))), c.redraw()))),
          );
        }),
        b.options.length === 0 ? h('p.muted', null, 'Nothing can block.') : null,
        foot(c),
      ];
    }
    case 'assignDamage': {
      const left = b.total - draft.amounts.reduce((a, n) => a + n, 0);
      return [
        h('p', null, objName(names, b.source) + ' deals ' + b.total + ' damage' + (b.trample ? ' (trample: the rest may go to the last one)' : '') + '.'),
        ...b.recipients.map((t, i) =>
          h(
            'label.r-field.r-amount',
            null,
            h('span.r-amount-name', null, targetName(names, t)),
            h('span.muted', null, 'lethal ' + (b.lethal[i] ?? 0)),
            stepper(c, draft.amounts[i] ?? 0, 0, b.total, (n) => (draft.amounts[i] = n)),
          ),
        ),
        left === 0 ? null : h('p.r-left', null, left > 0 ? left + ' left to assign' : -left + ' too many'),
        foot(c),
      ];
    }
    case 'replacement':
      return [h('p', null, 'Which applies first?'), h('div.r-list', null, ...b.options.map((text, i) => option(c, text, { k: 'replacement', choice: i })))];
    case 'commanderToCommand': {
      // CR 903.9: the commander is in (or on its way to) a graveyard, exile, hand or library; the question is whether it goes to the command zone instead.
      const where = ZONE_WORDS[b.from] ?? b.from;
      return [
        h('p', null, 'Your commander ' + objName(names, b.obj) + ' went to ' + where + '. Move it to the command zone?'),
        h('div.r-prompt-actions', null, option(c, 'Yes, to the command zone', { k: 'commanderToCommand', move: true }), option(c, 'No, leave it in ' + where, { k: 'commanderToCommand', move: false })),
      ];
    }
    case 'yesNo':
      // (As the engine says it: it puts the names in itself.)
      if (b.loop) return loopQuestion(names, (prompt.body as typeof b).loop ?? b.loop, (label, answer) => option(c, label, answer), { text: draft.text, keep: (text) => (draft.text = text), send: c.send });
      return [h('p', null, b.text), h('div.r-prompt-actions', null, option(c, 'Yes', { k: 'yesNo', yes: true }), option(c, 'No', { k: 'yesNo', yes: false }))];
    case 'chooseObjects': {
      const pictures = cardPictures(c.ui, () => draft.objs, (id) => (draft.toggleObj(id, b.max), c.redraw()));
      if (pictures) {
        return [
          h('p', null, b.text + (b.max === 0 ? '' : ' (' + rangeText(b.min, b.max) + ')')),
          pictures,
          // Picks can be out of sight behind the filter.
          draft.objs.length > 0 ? h('p.r-left', null, 'Chosen: ' + draft.objs.map((id) => objName(names, id)).join(', ')) : null,
          b.atMost ? h('p.r-left', null, 'Total ' + draft.picked(b.atMost) + ' of at most ' + b.atMost.n) : null,
          foot(c),
        ];
      }
      // Nothing to choose: cards the player is shown (a look, a reveal), named here, and one button to go on.
      if (b.max === 0) return [h('p', null, b.text), h('div.r-chips', null, ...b.from.map((id) => h('span.r-chip', null, objName(names, id)))), foot(c)];
      // A cost paid with creatures' total power (crew): each name with its power, and the total so far.
      if (b.totalPower !== undefined && draft.power) {
        const power = draft.power;
        return [
          h('p', null, b.text),
          h('p.muted', null, 'Click the glowing cards, or the names here.'),
          h('div.r-chips', null, ...b.from.map((id) => numbered(c, chip(objName(names, id) + ' (power ' + power(id) + ')', draft.objs.includes(id), () => (draft.toggleObj(id, b.max), c.redraw()))))),
          h('p.r-left', null, 'Total power ' + (draft.totalPower() ?? 0) + ' of ' + b.totalPower),
          foot(c),
        ];
      }
      return [
        h('p', null, b.text + (b.atLeast ? '' : ' (' + (b.allOrNone ? b.max + ' or none' : rangeText(b.min, b.max)) + ')')),
        h('p.muted', null, 'Click the glowing cards, or the names here.'),
        h('div.r-chips', null, ...b.from.map((id) => numbered(c, chip(objName(names, id) + (b.atMost || b.atLeast ? ' (' + ((b.atMost ?? b.atLeast)?.values[id] ?? 0) + ')' : ''), draft.objs.includes(id), () => (draft.toggleObj(id, b.max), c.redraw()))))),
        // A limit on the total ("with total mana value 4 or less"): each with what it counts for, and the total so far.
        b.atMost ? h('p.r-left', null, 'Total ' + draft.picked(b.atMost) + ' of at most ' + b.atMost.n) : null,
        b.atLeast ? h('p.r-left', null, 'Total ' + draft.picked(b.atLeast) + ' of at least ' + b.atLeast.n) : null,
        foot(c),
      ];
    }
    case 'outside':
      return [
        h('p', null, b.text),
        ...outsideChoices({ ui: c.ui, prompt: prompt.id, question: b, draft, redraw: () => c.redraw() }),
        b.exile && b.exile.length > 0 ? h('p', null, 'Or a card you own in exile:') : null,
        b.exile && b.exile.length > 0 ? h('div.r-chips', null, ...b.exile.map((id) => chip(objName(names, id), draft.objs.includes(id), () => (draft.toggleExiled(id), c.redraw())))) : null,
        foot(c),
      ];
    case 'choosePlayer':
      return [h('p', null, b.text), h('div.r-prompt-actions', null, ...b.options.map((s) => option(c, seatName(names, s), { k: 'choosePlayer', seat: s })))];
    case 'chooseColor':
      return [h('p', null, b.text), h('div.r-prompt-actions', null, ...b.options.map((col) => option(c, COLOR_NAME[col] ?? col, { k: 'chooseColor', color: col })))];
    case 'chooseNumber':
      return [h('p', null, b.text), h('label.r-field', null, stepper(c, draft.n, b.min, b.max, (n) => (draft.n = n)), h('span.muted', null, ' (' + b.min + ' to ' + b.max + ')')), foot(c)];
    case 'chooseType': {
      const free = b.free ? h('input', { type: 'text', value: draft.text, placeholder: 'or type one' }) : null;
      free?.addEventListener('input', () => {
        draft.text = free.value;
        c.soft();
      });
      return [
        h('p', null, b.text),
        h('div.r-chips', null, ...b.options.map((t) => numbered(c, chip(t, draft.text === t, () => ((draft.text = t), draft.version++, c.redraw()))))),
        free,
        foot(c),
      ];
    }
    case 'legend':
      return [h('p', null, 'Two legendary permanents with the same name: keep which one? The other goes to the graveyard.'), h('div.r-prompt-actions', null, ...b.objs.map((id) => option(c, 'Keep ' + objName(names, id), { k: 'legend', keep: id })))];
    case 'confirmReading':
      return [
        h('p', null, 'The game reads ' + objName(names, b.obj) + ' as:'),
        h('blockquote.r-reading', null, b.explained),
        h('div.r-prompt-actions', null, option(c, 'Apply this reading', { k: 'confirmReading', apply: true }), option(c, 'Resolve it by hand', { k: 'confirmReading', apply: false })),
      ];
    case 'resolveByHand': {
      const name = b.obj ? objName(names, b.obj) : null;
      const data = name ? c.ui.index.findCard({ name, set: '', num: '' }) : undefined;
      return [
        h('p', null, (name ? name + ': ' : '') + 'the game cannot do this by itself. Do what it says with fixes, then press Done.'),
        h('blockquote.r-reading', null, b.text || data?.text || '(no text)'),
        h(
          'div.r-prompt-actions.r-quick',
          null,
          btn('Draw a card', (el) => void c.rules.fix({ op: 'draw', seat: c.rules.seat ?? 0, n: 1 }, { el }), 'small'),
          btn('Create a token…', () => void openFixPanel(c.rules, { kind: 'token', values: { controller: c.rules.seat ?? 0 } }), 'small'),
          btn('Move a card…', () => void openFixPanel(c.rules, { kind: 'move' }), 'small'),
          btn('Life…', () => void openFixPanel(c.rules, { kind: 'life' }), 'small'),
          btn('Fix…', () => void openFixPanel(c.rules), 'small'),
          b.obj && reportable(c.rules, b.obj) ? btn('Report this card…', () => openReportDialog(c.ui, b.obj!), 'small ghost') : null,
        ),
        h('p.muted', null, 'Right-click any card or player for quick fixes.'),
        h('div.r-prompt-actions', null, option(c, 'Done', { k: 'resolveByHand', done: true })),
      ];
    }
    default: {
      // A question this version of the client does not know: its title and its default.
      const kind = (b as { k: string }).k;
      return [
        h('p', null, 'The game asks: ' + prompt.title + '.'),
        h('p.muted', null, 'This kind of question (' + kind + ') is new to this page. The big button sends its suggested answer (' + answerText(names, prompt.default) + '); reload the page to get the newest version.'),
        h('div.r-prompt-actions', null, btn('Fix…', () => void openFixPanel(c.rules), 'small')),
      ];
    }
  }
}

/** The panel for the viewer's current question; null when there is none. */
export function renderPrompt(ui: Ui, redraw: () => void): HTMLElement | null {
  const rules = ui.rules;
  const prompt = rules?.view?.myPrompt ?? null;
  const draft = rules?.draft ?? null;
  if (!rules || !prompt || !draft) {
    hidePeek();
    forgetPicture();
    return null;
  }
  const names = rules.names;
  const c: Ctx = {
    ui,
    rules,
    prompt,
    draft,
    names,
    send: (answer, el) => void rules.answer(answer, { el }),
    redraw: () => {
      redraw();
      ui.rerender();
    },
    soft: () => rules.touch(),
    key: 1,
  };
  const head = h('div.r-prompt-head', { title: 'Drag to move this out of the way' }, h('span.r-prompt-title', null, titleFor(prompt)), prompt.for ? h('span.r-prompt-for', null, objName(names, prompt.for)) : null);
  const panel = h(
    'section.r-prompt',
    { dataset: { kind: prompt.body.k } },
    head,
    h('div.r-prompt-body', null, ...body(c)),
    popupActions(c),
  );
  draggable(panel, head);
  const stacked = names.stack.find((s) => s.id === prompt.for)?.source?.name;
  peekCards(panel, ui, names, prompt.for ? (stacked ?? objName(names, prompt.for)) : null);
  return panel;
}

function titleFor(prompt: Prompt): string {
  const t = prompt.title;
  // The engine words its titles for everyone ("keep their opening hand"); this one is the viewer's own.
  return t ? forYou(t.charAt(0).toUpperCase() + t.slice(1)) : 'The game asks you';
}
