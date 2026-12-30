// "When to stop" for rules games, in the Settings window: the steps where the game gives you priority
// with an empty stack, on your turn and on others' (the engine's StopPrefs). Saved with setStops.
import { STEPS } from './basics.js';
import type { Step, StopPrefs } from '@proxytable/rules';
import { h } from '../dom.js';
import { registerSettingsSection } from '../settingsDialog.js';
import type { RulesController } from './controller.js';
import { STEP_LABEL } from './words.js';

let current: RulesController | null = null;

/** The rules game the Settings window edits (the table sets it while a rules game is shown). */
export function setStopsTarget(rules: RulesController | null): void {
  current = rules;
}

/** The checkboxes, reading and writing a copy of the stops. */
export function stopsEditor(stops: StopPrefs, save: (next: StopPrefs) => void): HTMLElement {
  const next: StopPrefs = JSON.parse(JSON.stringify(stops)) as StopPrefs;
  const stepRow = (key: 'own' | 'opponents', step: Step): HTMLElement => {
    const box = h('input', { type: 'checkbox', checked: next[key].includes(step) });
    box.addEventListener('change', () => {
      next[key] = box.checked ? [...new Set([...next[key], step])] : next[key].filter((s) => s !== step);
    });
    return h('label.check', { dataset: { stop: key + ':' + step } }, box, STEP_LABEL[step]);
  };
  const flag = (key: 'onOpponentStack' | 'whenAttacked' | 'skipWhenNothingToDo' | 'autoCommanderToCommand', label: string): HTMLElement => {
    const box = h('input', { type: 'checkbox', checked: next[key] });
    box.addEventListener('change', () => {
      next[key] = box.checked;
    });
    return h('label.check', { dataset: { stop: key } }, box, label);
  };
  const steps = STEPS.filter((s) => s !== 'untap' && s !== 'cleanup');
  return h(
    'div.r-stops',
    null,
    h('p.muted', null, 'The game passes for you where nothing is ticked, so play moves quickly. It always stops when it must ask you something.'),
    h('div.r-stops-cols', null, h('div', null, h('strong', null, 'On your turn'), ...steps.map((s) => stepRow('own', s))), h('div', null, h('strong', null, "On others' turns"), ...steps.map((s) => stepRow('opponents', s)))),
    flag('onOpponentStack', 'Stop whenever an opponent casts or activates something'),
    flag('whenAttacked', 'Stop when I am attacked (to block)'),
    flag('autoCommanderToCommand', 'Always send my commander to the command zone without asking'),
    flag('skipWhenNothingToDo', 'Pass when I have nothing to play (others can tell your hand has nothing)'),
    h('p.start-actions', null, h('button.btn.accent', { type: 'button', onclick: () => save(next) }, 'Save stops')),
  );
}

registerSettingsSection({
  id: 'rules-stops',
  title: 'Rules games: when to stop',
  order: 5,
  render(body) {
    const rules = current;
    const me = rules?.seat ?? null;
    const stops = me === null ? null : rules?.view?.players[me]?.stops;
    if (!rules || !stops) {
      body.append(h('p.muted', null, 'Only while you play a rules game.'));
      return;
    }
    body.append(stopsEditor(stops, (next) => void rules.setStops({ ...next, passUntil: rules.view?.players[me!]?.stops?.passUntil ?? null })));
  },
});
