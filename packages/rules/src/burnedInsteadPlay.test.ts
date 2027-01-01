// "... unless its controller has ~ deal 4 damage to them" (CR 118.12a, 608.2d): that player's choice, and the damage is dealt to them.
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { both, playedWhole, readCard, say } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const spell = (text: string, type = 'Sorcery') => readCard('Test Threat', type, '{0}', text);
const being = (name: string, text = '') => readCard('Test ' + name, 'Creature — Ox', '{1}', text, '2/2');
const thing = (name: string, type = 'Artifact') => readCard('Test ' + name, type, type === 'Land' ? '' : '{0}', '');
const aim = (at: string | number): Chooser => (p, t) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map((all) => all.filter((x) => (typeof at === 'number' ? 'player' in x && x.player === at : 'obj' in x && t.names([x.obj])[0] === at))) } : undefined);

it('reads whose choice it is, or leaves the line alone', () => {
  const read = (text: string) => compileText(text, { isSpell: true }).map((a) => (a.conf === 'understood' ? explainAbility(a) : 'by hand'));
  expect(read("~ deals 3 damage to target creature unless that creature's controller has ~ deal 5 damage to them.")).toEqual(['~ deals 3 damage to target creature unless its controller has ~ deal 5 damage to them.']);
  expect(read("Target opponent may have ~ deal 4 damage to them. If that player doesn't, you draw three cards.")).toEqual(['Draw three cards unless target opponent has ~ deal 4 damage to them.']);
  // Two targets, nobody named, somebody else's damage, a player who is not the one aimed at.
  for (const text of ['Destroy two target lands unless its controller has ~ deal 6 damage to them.', 'Draw a card unless that player has ~ deal 4 damage to them.', 'Destroy target land unless its controller has target creature deal 6 damage to them.',
    'Destroy target creature unless that player has ~ deal 3 damage to them.', 'Target player discards two cards unless target opponent has ~ deal 4 damage to them.', 'Creatures you control get +1/+1 until end of turn unless target opponent has ~ deal 1 damage to them.']) expect(read(text), text).toEqual(['by hand']);
});

describe('play', () => {
  const run = (text: string, yes: boolean) => {
    const t = playedWhole({ players: 3, hands: [[spell(text)], [], []], battlefield: [[being('Calf')], [], [being('Bull'), thing('Tower', 'Land')]] });
    t.cast(0, 'Test Threat', both(aim('Test Bull'), say(yes)));
    return { asked: t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat), life: [t.life(0), t.life(1), t.life(2)], t };
  };
  it('the controller of the target takes the damage, or the thing happens', () => {
    const text = "~ deals 3 damage to target creature unless that creature's controller has ~ deal 5 damage to them.";
    const yes = run(text, true);
    expect([yes.asked, yes.life, yes.t.sc.find('Test Bull').zone]).toEqual([[2], [40, 40, 35], 'battlefield']);
    const no = run(text, false);
    expect([no.asked, no.life, no.t.sc.find('Test Bull').zone]).toEqual([[2], [40, 40, 40], 'graveyard']);
  });
  it('also at less life than the damage: it is not paid, it is dealt', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Destroy target land unless its controller has ~ deal 6 damage to them.')], [], []], battlefield: [[], [], [thing('Tower', 'Land')]] });
    t.sc.state.players[2]!.life = 3;
    t.cast(0, 'Test Threat', both(aim('Test Tower'), say(true)));
    expect(t.sc.state.players[2]!.status === 'playing').toBe(false);
  });
  it('a spell is countered, or its controller is hurt and it resolves', () => {
    for (const yes of [true, false]) {
      const t = playedWhole({ players: 3, hands: [[spell('Counter target instant or sorcery spell unless its controller has ~ deal 4 damage to them.', 'Instant')], [readCard('Test Boon', 'Sorcery', '{0}', 'You gain 10 life.')], []], turn: { active: 1, priority: 1 } });
      t.put(1, 'Test Boon');
      t.d.pass(1); t.d.pass(2);
      t.cast(0, 'Test Threat', say(yes));
      expect([t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat), t.life(1), t.life(0)], String(yes)).toEqual([[1], yes ? 46 : 40, 40]);
    }
  });
  it('the player aimed at chooses, asked once and aimed at once', () => {
    for (const yes of [true, false]) {
      const t = playedWhole({ players: 3, hands: [[spell('Target player discards two cards at random unless that player has ~ deal 4 damage to them.')], [], [thing('Cup'), thing('Mug'), thing('Jug')]] });
      t.cast(0, 'Test Threat', both(aim(2), say(yes)));
      expect([t.life(2), t.hand(2).length, t.asked.filter((p) => p.body.k === 'yesNo').length], String(yes)).toEqual(yes ? [36, 3, 1] : [40, 1, 1]);
    }
  });
  it('a card comes back unless the opponent aimed at is hurt, by the enchantment', () => {
    const ench = readCard('Test Uproar', 'Enchantment', '{2}{R}', 'Whenever a nontoken artifact is put into your graveyard from the battlefield, return that card to your hand unless target opponent has ~ deal 3 damage to them.');
    for (const yes of [true, false]) {
      const t = playedWhole({ players: 2, hands: [[spell('Destroy target artifact.')], []], battlefield: [[ench, thing('Cup')], []] });
      t.cast(0, 'Test Threat', both(aim('Test Cup'), say(yes)));
      expect([t.life(1), t.names(t.hand(0)), t.sc.state.zones.graveyard[0]!.length], String(yes)).toEqual(yes ? [37, [], 2] : [40, ['Test Cup'], 1]);
    }
  });
  it('a creature given up for the cost still deals the damage', () => {
    const imp = being('Imp', "Sacrifice ~: ~ deals 1 damage to target creature unless that creature's controller has ~ deal 2 damage to them.");
    const t = playedWhole({ players: 2, battlefield: [[imp], [being('Bull')]] });
    t.activate(0, 'Test Imp', 0, both(aim('Test Bull'), say(true)));
    expect([t.life(1), t.sc.find('Test Imp').zone]).toEqual([38, 'graveyard']);
  });
});
