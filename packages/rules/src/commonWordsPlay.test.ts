// Common instructions in the words cards really use: what a counterspell may be aimed at (CR 113.3, 115.1),
// "face down" from the top of a library (CR 406.3), "put into a graveyard this way" after a mill (CR 701.17),
// hexproof from colours for a player (CR 702.11c), and a few that only say a known thing another way.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, written } from './testing/play.js';
import { basic, creature, sorcery } from './testing/scenario.js';
import { canSee } from './view.js';

const reads = (text: string): boolean => written('Test Words', 'Instant', '{1}', text).extra?.every(isAutomatic) ?? false;
const instant = (name: string, text: string) => readCard(name, 'Instant', '{U}', text);
const bear = (name: string) => creature(name, '{G}', 2, 2);

describe('reads', () => {
  it.each([
    'Counter target activated ability, triggered ability, or noncreature spell.', 'Counter target instant spell, sorcery spell, or triggered ability.',
    'Copy target instant spell, sorcery spell, activated ability, or triggered ability. You may choose new targets for the copy.',
    'Counter target spell or ability that targets you or a creature you control.', 'Creature spells you cast this turn can\'t be countered.', "Spells you control can't be countered this turn.",
    'You may play up to three additional lands this turn.', 'Untap all creatures you control. If it\'s your combat phase, there is an additional combat phase after this phase.',
    'There is an additional combat phase after this phase, followed by an additional main phase.', 'Draw a card. If a graveyard has twenty or more cards in it, draw three cards instead.',
    'Target creature gains protection from colorless or from the color of your choice until end of turn.', 'You and permanents you control gain hexproof from blue and from black until end of turn.',
    'Target creature you control connives X, where X is the number of creatures that died this turn.', 'Target creature gains toxic 1 until end of turn.',
    'Mill two cards. Target player loses 2 life for each creature card put into your graveyard this way.', 'When you cast your next instant or sorcery spell this turn, copy that spell.',
    'Return target commander you own from the battlefield to your hand.', 'Shuffle ~ and your graveyard into their owner\'s library.', '~ must be blocked each combat this turn if able.',
    'You may put a creature card from your hand onto the battlefield. That creature gains haste. Sacrifice the creature at the beginning of the next end step.',
  ])('%s', (text) => expect(reads(text)).toBe(true));
  it.each([
    'Counter target activated ability, triggered ability, or noncreature spell that targets you.', 'Creature spells you cast can\'t be countered.', 'Draw a card for each creature card put into a graveyard this way.',
'Sacrifice the creature at the beginning of the next end step.', 'Counter target spell or ability that targets two creatures.',
  ])('not: %s', (text) => expect(reads(text)).toBe(false));
});

describe('a list of spells and abilities to aim at', () => {
  const deny = instant('Test Deny', 'Counter target activated ability, triggered ability, or noncreature spell.');
  const ring = readCard('Test Ring', 'Artifact', '{1}', '{T}: You gain 3 life.');
  const canDeny = (t: PlayTable): boolean => { try { t.cast(1, 'Test Deny'); return true; } catch { return false; } };
  it('takes the ability and the noncreature spell, and never the creature spell', () => {
    const t = playTable({ hands: [[], [deny]], battlefield: [[ring]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Ring'), ability: 0 });
    t.d.pass(0);
    expect([canDeny(t), t.life(0)]).toStrictEqual([true, 40]);
    for (const [card, want] of [[sorcery('Test Rite', '{B}'), true], [bear('Test Bear'), false]] as const) {
      const u = playTable({ hands: [[card], [deny]] });
      u.d.act(0, { t: 'cast', obj: u.sc.id(card.card.name), face: 'front' });
      while (u.sc.state.pending) { const a = defaultAnswer(u.sc.state, u.sc.lib, 0); if (a) u.d.act(0, a); }
      u.d.pass(0);
      expect(canDeny(u)).toBe(want);
    }
  });
  it('"spell or ability that targets you or a creature you control": not one aimed elsewhere', () => {
    const ward = instant('Test Deny', 'Counter target spell or ability that targets you or a creature you control.');
    const wand = readCard('Test Wand', 'Artifact', '{1}', '{T}: ~ deals 1 damage to any target.');
    const at = (who: string | number): boolean => {
      const t = playTable({ hands: [[], [ward]], battlefield: [[wand, bear('Test Mine')], [bear('Test Theirs')]] });
      t.d.act(0, { t: 'activate', obj: t.sc.id('Test Wand'), ability: 0 });
      while (t.sc.state.pending) {
        const p = t.sc.state.pending.prompts[0]!;
        t.d.act(0, { t: 'answer', prompt: p.id, answer: aimAt([who as never])(p, t) ?? p.default! });
      }
      t.d.pass(0);
      return canDeny(t);
    };
    expect([at(1), at('Test Theirs'), at(0), at('Test Mine')]).toStrictEqual([true, true, false, false]);
  });
});

it('a card exiled face down unseen is hidden from everyone until it comes to hand at the next end step', () => {
  const pact = readCard('Test Pact', 'Enchantment', '{B}', 'Pay 1 life: Exile the top card of your library face down. Put that card into your hand at the beginning of your next end step.');
  const t = playTable({ battlefield: [[pact]], libraries: [[bear('Test Secret'), ...Array.from({ length: 5 }, (_x, i) => basic('Swamp', 'Mire ' + i))]] });
  t.activate(0, 'Test Pact', 0);
  const secret = t.sc.find('Test Secret');
  expect([secret.zone, secret.status.faceDown, t.life(0)]).toStrictEqual(['exile', true, 39]);
  expect([0, 1, null].map((seat) => canSee(t.sc.state, secret, seat))).toStrictEqual([false, false, false]);
  for (let i = 0; i < 300 && t.sc.find('Test Secret').zone === 'exile'; i++) {
    const seat = waitingOn(t.sc.state)[0]!.seat;
    t.d.act(seat, defaultAnswer(t.sc.state, t.sc.lib, seat)!);
  }
  const back = t.sc.find('Test Secret');
  expect([back.zone, t.sc.state.turn.step, t.sc.state.turn.active, canSee(t.sc.state, back, 1)]).toStrictEqual(['hand', 'end', 0, false]);
});

it('only the creature cards that were milled and are in the graveyard count', () => {
  const dirge = instant('Test Dirge', 'Mill three cards. Target player loses 2 life for each creature card put into your graveyard this way.');
  const cards = () => [bear('Test A'), basic('Swamp', 'Test Mire'), bear('Test B'), bear('Test C')];
  const t = playTable({ hands: [[dirge]], libraries: [cards()] });
  t.cast(0, 'Test Dirge', aimAt([1]));
  expect(t.life(1)).toBe(36);
  const rest = readCard('Test Peace', 'Enchantment', '{W}', 'If a card or token would be put into a graveyard from anywhere, exile it instead.');
  const u = playTable({ hands: [[dirge]], battlefield: [[rest]], libraries: [cards()] });
  u.cast(0, 'Test Dirge', aimAt([1]));
  expect(u.life(1)).toBe(40);
});

it('"hexproof from blue and from black": stops an opponent\'s blue spell and not a red one, for you and for what you control', () => {
  const veil = instant('Test Veil', 'You and permanents you control gain hexproof from blue and from black until end of turn.');
  const poke = (cost: string) => readCard('Test Poke', 'Instant', cost, '~ deals 1 damage to any target.');
  for (const [cost, want] of [['{U}', false], ['{R}', true]] as const) {
    for (const who of [0, 'Test Bear']) {
      const t = playTable({ hands: [[veil], [poke(cost)]], battlefield: [[bear('Test Bear')]] });
      t.cast(0, 'Test Veil');
      t.d.pass(0);
      let done = true;
      try { t.cast(1, 'Test Poke', aimAt([who as never])); } catch { done = false; }
      expect([cost, who, done]).toStrictEqual([cost, who, want]);
    }
  }
});

it('protection from colorless is one of the choices', () => {
  const rune = instant('Test Rune', 'Target creature gains protection from colorless or from the color of your choice until end of turn.');
  const t = playTable({ hands: [[rune]], battlefield: [[bear('Test Bear')]] });
  t.cast(0, 'Test Rune');
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear')).abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'protection' && a.ir.filter?.colorless)).toBe(true);
});

it('the spell and the graveyard are shuffled into the library together', () => {
  const elixir = readCard('Test Tonic', 'Artifact', '{1}', "{T}: You gain 5 life. Shuffle this artifact and your graveyard into their owner's library.");
  const t = playTable({ battlefield: [[elixir]], graveyards: [[bear('Test A'), bear('Test B')]] });
  const events = t.activate(0, 'Test Tonic', 0);
  expect(['Test Tonic', 'Test A', 'Test B'].map((n) => t.sc.find(n).zone)).toStrictEqual(['library', 'library', 'library']);
  expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
});

it('"all other cards exiled with it" are not the ones exiled just before (CR 608.2c)', () => {
  const mirror = readCard('Test Mirror', 'Artifact', '{B}', '{1}: Exile the top card of your library face down.\n{2}: You may exile all cards from your hand face down. If you do, put all other cards you own exiled with this artifact into your hand.');
  const t = playTable({ battlefield: [[mirror]], hands: [[basic('Island'), basic('Plains')]], libraries: [[bear('Test First'), bear('Test Second'), basic('Swamp')]] });
  t.activate(0, 'Test Mirror', 0);
  t.activate(0, 'Test Mirror', 0);
  t.activate(0, 'Test Mirror', 1, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect(t.names(t.hand(0)).sort()).toStrictEqual(['Test First', 'Test Second']);
  expect(t.names(t.sc.state.zones.exile).sort()).toStrictEqual(['Island', 'Plains']);
});
