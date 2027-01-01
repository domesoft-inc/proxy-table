// "Enchanted player" asked after the Aura has left: it is who the Aura was attached to (CR 303.4m, 608.2h, 614.4).
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './engine.js';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const curse = (text: string, name = 'Test Curse') => readCard(name, 'Enchantment — Aura Curse', '{0}', 'Enchant player\n' + text);
const sweep = readCard('Test Sweep', 'Sorcery', '{0}', 'Destroy all creatures and enchantments.');
const ox = creature('Test Ox', '{1}', 2, 2);
const elk = creature('Test Elk', '{1}', 2, 2);
const wheel = curse("If a card would be put into enchanted player's graveyard from anywhere, instead that card is revealed and put on the bottom of that player's library.", 'Test Wheel');
const zoneOf = (t: PlayTable, name: string) => t.sc.find(name).zone;

const table = (aura: ReturnType<typeof curse>, order: 'aura first' | 'aura last') => {
  const t = playedWhole({ hands: [[], [aura, ox, sweep]], battlefield: [[elk], []], turn: { active: 1 } });
  if (order === 'aura last') t.cast(1, 'Test Ox');
  t.cast(1, t.names(t.hand(1)).find((n) => n === aura.card.name) as string, aimAt([1]));
  if (order === 'aura first') t.cast(1, 'Test Ox');
  return t;
};

describe.each(['aura first', 'aura last'] as const)('everything destroyed together, %s', (order) => {
  it('the cards of the enchanted player, the Aura among them, go under the library; those of the other do not', () => {
    const t = table(wheel, order);
    t.cast(1, 'Test Sweep');
    expect(['Test Wheel', 'Test Ox', 'Test Elk'].map((n) => zoneOf(t, n))).toStrictEqual(['library', 'library', 'graveyard']);
  });
  it('a creature the enchanted player controls is exiled instead', () => {
    const t = table(curse('If a creature enchanted player controls would die, exile it instead.'), order);
    t.cast(1, 'Test Sweep');
    expect(['Test Curse', 'Test Ox', 'Test Elk'].map((n) => zoneOf(t, n))).toStrictEqual(['graveyard', 'exile', 'graveyard']);
  });
});

describe('an ability of an Aura that has left by then', () => {
  it.each([
    ['Sacrifice ~: Destroy all creatures enchanted player controls.'],
    ['Sacrifice ~: Destroy target creature enchanted player controls.'],
  ])('%s', (text) => {
    const t = table(curse(text), 'aura first');
    t.activate(1, 'Test Curse', 1, aimAt(['Test Ox']));
    expect(['Test Curse', 'Test Ox', 'Test Elk'].map((n) => zoneOf(t, n))).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
  });
});

it('creatures attacking the enchanted player, once the Aura has been sacrificed for it', () => {
  const t = playedWhole({ players: 3, hands: [[curse('Sacrifice ~: Destroy all creatures attacking enchanted player.')], [], []], battlefield: [[ox, elk], [], []], turn: { active: 0 } });
  t.cast(0, 'Test Curse', aimAt([1]));
  let asked = false;
  for (let i = 0; i < 100 && !(asked && t.sc.state.turn.step === 'declareAttackers'); i++) {
    const waiting = waitingOn(t.sc.state)[0]?.seat as 0 | 1 | 2;
    const act = defaultAnswer(t.sc.state, t.sc.lib, waiting);
    if (!act) throw new Error('nothing to do');
    if (act.t === 'answer' && act.answer.k === 'attackers') {
      asked = true;
      t.d.act(waiting, { ...act, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Ox'), target: { player: 1 } }, { id: t.sc.id('Test Elk'), target: { player: 2 } }] } });
    } else t.d.act(waiting, act);
  }
  t.d.act(0, { t: 'activate', obj: t.sc.id('Test Curse'), ability: 1 });
  while (t.sc.state.zones.stack.length > 0) t.d.pass(t.sc.state.turn.priority as 0 | 1 | 2);
  expect(['Test Curse', 'Test Ox', 'Test Elk'].map((n) => zoneOf(t, n))).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
});
