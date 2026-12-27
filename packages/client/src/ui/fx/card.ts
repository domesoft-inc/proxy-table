// Puts a table card's keyword looks on it, whichever kind of table it is on.
import type { CardView, Zone } from '@proxytable/shared';
import { EFFECTS_PREF, effectsOn } from '../../cosmetics/worn.js';
import { onPref } from '../../prefs.js';
import { lookup } from '../viewModel.js';
import type { Ui } from '../uiTypes.js';
import { arrive, decorate, plain, printedKeywords } from './director.js';
import { mergeKeywords, type FxCard } from './spec.js';
import './fx.css';
import './looks/all.css';

const NONE: FxCard = { ids: [], protection: [], land: null };

export function showKeywords(ui: Ui, el: HTMLElement, card: CardView, zone: Zone, arrived: boolean): void {
  if (zone !== 'battlefield' || card.faceDown || card.ref === null) return decorate(el, NONE);
  const data = lookup(ui.index, card);
  const printed = printedKeywords(data?.text ?? '');
  const engine = ui.rules?.object(card.iid)?.rules?.keywords;
  // In a rules game the engine says what the card has now, gained and lost keywords included.
  const fx = engine ? mergeKeywords(engine, printed) : printed;
  // With "Card effects" off a card keeps the icons of its keywords and loses the looks, which
  // never stop moving.
  decorate(el, fx, data?.colors ?? [], { looks: effectsOn() });
  if (arrived) arrive(el, fx);
}

// Turning the effects off takes the looks off what is on the screen at once, as it does what the
// cards wear. Turned on, they come back as the table draws each card again.
onPref(EFFECTS_PREF, () => {
  if (effectsOn() || typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
  for (const el of document.querySelectorAll<HTMLElement>('.card[data-fx]')) plain(el);
});
