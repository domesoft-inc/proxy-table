// "Creatures they control can't attack planeswalkers you control this turn": what may be attacked and not who may attack
// (CR 506.2, 508.1b-c, 611.2c).
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './index.js';
import { playedWhole, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const walker = (name: string, kind: string) => placed(written(name, 'Planeswalker — ' + kind, '{1}', '[+1]: You gain 1 life.', { loyalty: '4' }), { counters: { loyalty: 4 } });
const pile = (n: string) => Array.from({ length: 8 }, (_x, i) => basic('Forest', n + i));
const table = (text: string): PlayTable => playedWhole({
  players: 3, libraries: [pile('A'), pile('B'), pile('C')], turn: { active: 1 },
  battlefield: [[readCard('Test Ward', 'Enchantment', '{1}', text), walker('Test Sage', 'Testa'), walker('Test Smith', 'Jace')], [creature('Test Ox', '{1}', 2, 2)], [walker('Test Other', 'Jace'), creature('Test Elk', '{1}', 2, 2)]],
});
/** Plays on by default to this player's declaration of attackers: what each creature may attack there. */
function targets(t: PlayTable, seat: number): string[] {
  for (let i = 0; i < 1500; i++) {
    const { state } = t.sc;
    const p = state.pending?.prompts.find((x) => x.body.k === 'attackers' && x.seat === seat);
    if (p?.body.k === 'attackers') return p.body.options.flatMap((o) => o.targets.map((x) => ('obj' in x ? t.names([x.obj])[0] as string : 'player ' + x.player))).sort();
    const who = waitingOn(state)[0]?.seat ?? 0;
    const next = defaultAnswer(state, t.sc.lib, who);
    if (!next) throw new Error('nothing to do');
    t.d.act(who, next);
  }
  throw new Error('no attackers declared');
}
const EACH = "At the beginning of combat on each opponent's turn, ";

describe('what may be attacked', () => {
  it.each([
    ['no planeswalker of yours, but you and the others', EACH + "creatures they control can't attack planeswalkers you control this turn.", ['Test Other', 'player 0', 'player 2']],
    ['the same after what that player did', EACH + "that player draws a card. Creatures they control can't attack planeswalkers you control this turn.", ['Test Other', 'player 0', 'player 2']],
    ['one kind of planeswalker', EACH + "creatures they control can't attack Jaces you control this turn.", ['Test Other', 'Test Sage', 'player 0', 'player 2']],
    ['this combat', EACH + "creatures that player controls can't attack planeswalkers you control this combat.", ['Test Other', 'player 0', 'player 2']],
    ['unless they pay, and they do not', EACH + "they may pay {2}. If they don't, creatures they control can't attack planeswalkers you control this turn.", ['Test Other', 'player 0', 'player 2']],
    ['unless they pay, said of you too', EACH + "they may pay {2}. If they don't, creatures they control can't attack you or planeswalkers you control this turn.", ['Test Other', 'player 2']],
  ])('%s', (_what, text, may) => expect(targets(table(text), 1)).toEqual(may));

  it('each opponent in their own turn, and only then', () => {
    const t = table(EACH + "creatures they control can't attack planeswalkers you control this turn.");
    targets(t, 1);
    expect(targets(t, 2)).toEqual(['player 0', 'player 1']);
  });
  it('it is the turn player\'s creatures that are meant, also one that comes later', () => {
    const t = playedWhole({
      libraries: [pile('A'), pile('B')], hands: [[readCard('Test Word', 'Sorcery', '{0}', "Until your next turn, creatures can't attack planeswalkers you control.")]],
      battlefield: [[walker('Test Sage', 'Testa')], [creature('Test Ox', '{1}', 2, 2)]],
    });
    t.cast(0, 'Test Word');
    expect(targets(t, 1)).toEqual(['player 0']);
  });
  it('a price for it is no such rule', () =>
    expect(readings(written('Test Words', 'Sorcery', '{0}', "Creatures can't attack planeswalkers you control this turn unless their controller pays {1}."))).toEqual(['none']));
});
