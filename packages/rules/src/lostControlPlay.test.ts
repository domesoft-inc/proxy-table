// What happens as control of a permanent goes back, Equipment that comes off, whoever controls ~ giving it up, cards that come back
// attached to a creature, an exiled spell its owner may cast, and mana added for the turn. Read, and one game each.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { manaSources } from './mana.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, pick, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const spell = (text: string) => readCard('Test Spell', 'Sorcery', '{R}', text);
const nextTurn = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.step === 'main1'); };
const sword = readCard('Test Sword', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.\nEquip {1}');
const wings = readCard('Test Wings', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature has flying.');
const hostOf = (t: PlayTable, name: string): string | null => { const on = t.sc.find(name).attachedTo; return on && 'obj' in on ? t.names([on.obj])[0] ?? null : null; };

const STEAL = 'Untap target creature an opponent controls and gain control of it until end of turn. That creature gains haste until end of turn. When you lose control of the creature, tap it.';
const LOAN = 'Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn. You may attach an Equipment you control to that creature. If you do, unattach it at the beginning of the next end step.';
const GRAB = 'Whenever this creature attacks, gain control of target Equipment an opponent controls until end of turn. Attach it to this creature. When you lose control of that Equipment, unattach it.';
const PAIR = 'When this creature enters, exile target spell with mana value 4 or less.\nWhen this creature leaves the battlefield, the exiled card\'s owner may cast that card without paying its mana cost.';
const RANSOM = "Enchant creature\nDiscard two cards: This Aura's controller sacrifices it, then draws two cards. Only your opponents may activate this ability.";
const BACK = 'Return target Aura or Equipment card from your graveyard to the battlefield attached to a creature you control.';
const MANA = 'Until end of turn, whenever you tap a Mountain for mana, add an additional {R}.';

describe('read', () => {
  it.each([
    ['Sorcery', STEAL], ['Sorcery', LOAN], ['Creature — Test', GRAB], ['Creature — Test', PAIR], ['Enchantment — Aura', RANSOM], ['Sorcery', BACK], ['Sorcery', MANA],
    ['Enchantment — Aura', 'Enchant Equipment\nWhen this Aura enters, unattach enchanted Equipment.'],
    ['Enchantment — Aura', "Enchant creature\nEnchanted creature can't attack or block and has \"{7}: Test Spell's controller sacrifices it and draws a card. Activate only as a sorcery.\""],
    ['Sorcery', "You may have creatures you control assign their combat damage this turn as though they weren't blocked."],
    ['Creature — Test', "{T}: Exile the top card of your library. You may play that card this turn. When you exile a nonland card this way, Test Spell deals damage equal to the exiled card's mana value to any target."],
    ['Creature — Test', '{W}, {T}: Put target Aura card from a graveyard onto the battlefield under your control attached to a creature you control.'],
  ])('%s: %s', (type, text) => expect(readings(written('Test Spell', type, '{R}', text, type.startsWith('Creature') ? { pt: '2/2' } : {})).every((c) => c === 'understood')).toBe(true));
});

describe('played', () => {
  it('a creature taken for a turn is tapped as it goes back', () => {
    const t = playedWhole({ battlefield: [[], [ant]], hands: [[spell(STEAL)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', aimAt(['Test Ant']));
    expect(t.sc.find('Test Ant').status.tapped).toBe(false);
    // Seen as it goes back: the untap step of its own controller comes after that.
    const log: GameEvent[] = [];
    for (let i = 0; i < 60 && t.sc.state.turn.active === 0; i++) { if (t.sc.state.pending) log.push(...t.settle()); else log.push(...t.d.pass(t.sc.state.turn.priority ?? 0).events); }
    expect(log.some((x) => x.e.k === 'tap' && x.e.obj === t.sc.id('Test Ant'))).toBe(true);
  });
  it('the Equipment lent with it comes off at the end step', () => {
    const t = playedWhole({ battlefield: [[sword], [ant]], hands: [[spell(LOAN)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Ant']), say(true)));
    expect(hostOf(t, 'Test Sword')).toBe('Test Ant');
    nextTurn(t);
    expect(hostOf(t, 'Test Sword')).toBe(null);
  });
  it("its controller gives up the Aura and draws, whoever asked for it", () => {
    const t = playedWhole({ battlefield: [[ant], []], hands: [[readCard('Test Ransom', 'Enchantment — Aura', '{B}', RANSOM)], [sword, wings]], libraries: [deck, deck] });
    t.cast(0, 'Test Ransom', aimAt(['Test Ant']));
    t.d.pass(0);
    t.activate(1, 'Test Ransom', 1);
    expect([countNamed(t, 'Test Ransom'), t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 2, 0]);
  });
  it('comes back attached to the creature that is chosen', () => {
    const t = playedWhole({ battlefield: [[ant, creature('Test Bee', '{G}', 2, 2)], []], hands: [[spell(BACK)], []], graveyards: [[wings], []] });
    t.cast(0, 'Test Spell', both(aimAt(['Test Wings']), pick('Test Bee')));
    expect(hostOf(t, 'Test Wings')).toBe('Test Bee');
  });
  it('the owner of the exiled spell casts it for nothing', () => {
    const guard = readCard('Test Guard', 'Creature — Test', '{1}{U}', 'Flash\n' + PAIR, '2/2');
    const t = playedWhole({ battlefield: [[], []], hands: [[guard, readCard('Test Bolt', 'Instant', '{R}', 'Destroy target creature.')], [readCard('Test Gift', 'Instant', '{W}', 'You gain 3 life.')]] });
    t.d.pass(0);
    t.put(1, 'Test Gift');
    t.d.pass(1);
    t.cast(0, 'Test Guard', aimAt(['Test Gift']));
    expect([t.life(1), t.sc.state.zones.exile.length]).toStrictEqual([40, 1]);
    t.cast(0, 'Test Bolt', both(aimAt(['Test Guard']), say(true)));
    expect([t.life(1), t.sc.state.zones.exile.length]).toStrictEqual([43, 0]);
  });
  it('an additional red mana from a Mountain this turn', () => {
    const t = playedWhole({ battlefield: [[basic('Mountain'), basic('Forest')], []], hands: [[spell(MANA)], []] });
    const made = (name: string) => manaSources(t.sc.state, t.sc.lib, 0).filter((m) => m.source === t.sc.id(name)).flatMap((m) => m.produces);
    t.cast(0, 'Test Spell');
    expect([made('Mountain'), made('Forest')]).toStrictEqual([[['R', 'R']], [['G']]]);
  });
});
