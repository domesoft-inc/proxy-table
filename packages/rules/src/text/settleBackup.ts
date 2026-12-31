// Backup (CR 702.165): "it also gains the non-backup abilities of this creature printed below this
// one". Only the whole face knows them, so they are put with the keyword once every line is read. An
// ability below that is not understood would be given with its words lost: the keyword is then left
// to the players.
import type { AbilityIR } from '../ir.js';

export function settleBackup(abilities: readonly AbilityIR[], byHand: (a: AbilityIR) => AbilityIR): AbilityIR[] {
  return abilities.map((a, i) => {
    if (a.kind !== 'keyword' || a.kw !== 'backup') return a;
    const below = abilities.slice(i + 1).filter((b) => b.kind !== 'keyword' || b.kw !== 'backup');
    return below.length > 0 && below.every((b) => b.conf === 'understood' && b.kind !== 'unread') ? { ...a, gives: below } : byHand(a);
  });
}
