// Cipher (CR 702.99): as the spell resolves its controller may exile the card encoded on a creature they
// control. For as long as the card stays in exile (it is the source of the effect, CR 400.7) and the
// creature on the battlefield, that creature has the ability that casts a copy of it: an ability of the
// creature, so whoever controls the creature casts the copy (CR 702.99c). A copy of a spell is no card and
// encodes nothing.
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import type { AbilityIR } from '../ir.js';
import { dataSpan } from '../ir.js';
import { ENCODE_TITLE } from '../promptTitles.js';
import { newId } from '../rng.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { findObject, stamp } from '../state.js';
import type { Out, Run } from './context.js';
import { askFor, chosenOf } from './context.js';
import { moveNoted } from './results.js';

/** The ability the creature has while this card is encoded on it. */
const copies = (card: ObjId, name: string): AbilityIR => ({
  kind: 'triggered', conf: 'understood', span: dataSpan('Whenever ~ deals combat damage to a player, you may cast a copy of ' + name + ' without paying its mana cost.'),
  when: { ev: 'dealsDamage', filter: { nameIsSelf: true }, whose: 'each', combat: true }, optional: false,
  effect: { steps: [{ op: 'castNow', what: { t: 'encoded', card }, optional: true, copy: true, free: true }] },
});

export function cipher(run: Run, _step: unknown, answers: Answer[] | null): Out {
  const { state, lib, obj } = run;
  if (obj.kind !== 'card' || findObject(state, obj.id)?.zone !== 'stack') return 'next';
  const from = allChars(state, lib, 'battlefield').filter((d) => d.controller === run.you && d.types.includes('creature')).map((d) => d.id);
  if (from.length === 0) return 'next';
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: obj.id, title: ENCODE_TITLE,
      body: { k: 'chooseObjects', from, min: 0, max: 1, text: 'You may exile this card encoded on a creature you control.' }, default: { k: 'chooseObjects', objs: [] },
    }));
  }
  const creature = chosenOf(answers, 0).find((id) => from.includes(id));
  if (creature === undefined) return 'next';
  const { name } = chars(state, lib, obj.id);
  const card = moveNoted(run, 'exiled', [obj.id], 'exile', 'effect').find((id) => findObject(state, id)?.zone === 'exile');
  if (card === undefined) return 'next';
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)), layer: '6', timestamp: stamp(state), source: card, controller: run.you,
    affected: { locked: [creature] }, modify: { k: 'addAbilities', abilities: [copies(card, name)] },
    cda: false, duration: 'whileSource', createdTurn: state.turn.number, origin: 'resolved',
  });
  return 'next';
}
