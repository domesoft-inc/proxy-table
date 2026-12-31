// Cipher (CR 702.99): the last instruction of an instant or sorcery exiles its card encoded on a
// creature its controller controls. That creature remembers the card (GameObject.encoded) and, while
// the card is in exile, has an ability for it (encodedAbilities, added in characteristics.ts).
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { emit } from '../events.js';
import type { AbilityIR } from '../ir.js';
import { dataSpan } from '../ir.js';
import { CIPHER_TITLE } from '../promptTitles.js';
import type { Answer } from '../prompts.js';
import type { GameObject, GameState } from '../state.js';
import { findObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, moveAll } from './context.js';

export function cipher(run: Run, _step: StepOf<'cipher'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  // CR 702.99a: only a spell that is a card, not a copy of one.
  if (run.obj.kind !== 'card' || findObject(state, run.obj.id)?.zone !== 'stack') return 'next';
  const able = allChars(state, lib, 'battlefield').filter((d) => d.controller === run.you && d.types.includes('creature')).map((d) => d.id);
  if (able.length === 0) return 'next';
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: CIPHER_TITLE,
      body: { k: 'chooseObjects', from: able, min: 0, max: 1, text: 'Cipher: you may exile this card encoded on a creature you control. Whenever that creature deals combat damage to a player, its controller may cast a copy of the card for free.' },
      default: { k: 'chooseObjects', objs: [] },
    }));
  }
  const on = chosenOf(answers, 0)[0];
  if (on === undefined || !able.includes(on)) return 'next';
  for (const id of moveAll(run, [run.obj.id], 'exile', 'effect')) {
    const creature = findObject(state, on);
    if (findObject(state, id)?.zone !== 'exile' || creature?.zone !== 'battlefield') continue;
    creature.encoded = [...(creature.encoded ?? []), id];
    emit(state, 'public', { k: 'note', text: chars(state, lib, id).name + ' is encoded on ' + (creature.status.faceDown ? 'a face-down creature' : chars(state, lib, on).name) + '.' });
  }
  return 'next';
}

/** What a permanent has for each card encoded on it that is still in exile (CR 702.99a, 702.99c). "You" is whoever controls the permanent. */
export const encodedAbilities = (state: GameState, obj: GameObject): AbilityIR[] => (obj.encoded ?? []).filter((id) => findObject(state, id)?.zone === 'exile').map((id) => ({
  kind: 'triggered', conf: 'understood', span: dataSpan('Cipher (whenever this creature deals combat damage to a player, you may cast a copy of the encoded card without paying its mana cost)'),
  when: { ev: 'dealsDamage', filter: { nameIsSelf: true }, whose: 'each', combat: true }, optional: false,
  effect: { steps: [{ op: 'castNow', what: { t: 'encoded', id }, free: true, optional: true, copy: true }] },
}));
