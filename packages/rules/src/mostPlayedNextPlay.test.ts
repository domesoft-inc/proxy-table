// What the most played cards print that few others do, one construct each, read from invented text and played.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import { aimAt, countersOf, countNamed, pick, playedWhole, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import type { GameState } from './state.js';
import { compileText } from './text/compile.js';
import { isAutomatic } from './effects.js';

const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{0}') => readCard(name, type, cost, text, pt);
const spell = (text: string, name = 'Test Spell', cost = '{0}', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{0}') => readCard(name, type, cost, text);
const auto = (text: string, isSpell: boolean): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const byHand = (isSpell: boolean, ...texts: string[]): void => { for (const text of texts) expect(auto(text, isSpell), text).toBe(false); };
const until = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 600 && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const named = (t: PlayTable, name: string) => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === name);
const deck = (n: number, tag: string) => Array.from({ length: n }, (_, i) => being(tag + i));

it('what a card does as it turns over is part of that: no ability waits on the stack (CR 614.1, 712.2)', () => {
  const back = written('Rival', 'Legendary Creature — Dragon', '', 'As this creature transforms into Rival, choose an opponent.\nWhen the chosen player loses the game, you win the game.', { pt: '8/8' });
  const front = written('Warrior', 'Legendary Creature — Human', '{0}', '{T}: Transform ~.', { pt: '4/4', back });
  const t = playedWhole({ players: 3, battlefield: [[front], [], []] });
  const stacks: number[] = [];
  const events = t.activate(0, 'Warrior', 0, (p, x) => { if (p.body.k !== 'choosePlayer') return undefined; stacks.push(x.sc.state.zones.stack.length); return { k: 'choosePlayer', seat: 2 }; });
  expect([stacks.length, events.filter((e) => e.e.k === 'trigger').length]).toEqual([1, 0]);
  expect(JSON.stringify(t.sc.find('Rival'))).toContain('"player":2');
});

it('a card turned face up does what it says as it turns: an Aura is attached before it could be lost (CR 708.11)', () => {
  const text = 'Enchant creature\nEnchanted creature has deathtouch.\nMorph {0}\nAs this Aura is turned face up, you may attach it to a creature.';
  for (const yes of [true, false]) {
    const t = playedWhole({ battlefield: [[being('Ox')], []], hands: [[readCard('Doom', 'Enchantment — Aura', '{4}', text)], []] });
    t.cast(0, 'Doom', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /face down/.test(x))] } : undefined));
    const up = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && /^Turn it face up/.test(h.label));
    t.d.act(0, up?.action as never);
    t.settle((p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : pick('Ox')(p, x)));
    expect([t.sc.find('Doom').zone, of(t, 'Ox').keywords.includes('deathtouch')]).toEqual(yes ? ['battlefield', true] : ['graveyard', false]);
  }
});

it('copies that go on the stack together go in the order their controller says (CR 405.3)', () => {
  const text = 'Whenever you cast an Eldrazi spell, you may pay {0}. If you do, copy all spells you control, then copy all other activated and triggered abilities you control. You may choose new targets for the copies.';
  const bell = (name: string, what: string) => thing(name, 'Whenever you cast an Eldrazi spell, ' + what);
  const order = (last: string): (number | undefined)[] => {
    const t = playedWhole({ battlefield: [[bell('Bell', 'you gain 1 life.'), bell('Gong', 'you gain 10 life.'), being('Fused', '2/5', text)], []], hands: [[being('Spawn', '1/1', '', 'Creature — Eldrazi')], []] });
    const events = t.cast(0, 'Spawn', (p) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.body.k !== 'orderTriggers' || p.title !== 'ordering the copies') return undefined;
      const ids = p.body.items.map((x) => x.id);
      return { k: 'orderTriggers', order: p.body.items[0]?.text.includes(last) ? [...ids].reverse() : ids };
    });
    return [t.asked.filter((p) => p.title === 'ordering the copies').length, ...events.flatMap((e) => (e.e.k === 'life' ? [e.e.delta] : []))];
  };
  expect([order('gain 1 life'), order('gain 10 life')]).toEqual([[1, 1, 10, 10, 1], [1, 10, 1, 10, 1]]);
});

it('two coins for one, for each creature: where they differ the player who flips says which is ignored (CR 614.1a, 705.3)', () => {
  const text = "When ~ enters, flip a coin for each creature that isn't a Demon, Devil, or Imp. Destroy each creature whose coin comes up tails.";
  const t = playedWhole({ battlefield: [[...deck(6, 'O'), thing('Thumb', 'If you would flip a coin, instead flip two coins and ignore one.')], deck(12, 'E')], hands: [[being('Star', '6/6', text, 'Legendary Creature — Demon')], []] });
  let offered: string[] = [];
  t.cast(0, 'Star', (p, x) => { if (p.body.k === 'chooseObjects') offered = x.names(p.body.from); return undefined; });
  const left = (tag: string) => t.names(t.sc.state.zones.battlefield).filter((n) => n.startsWith(tag));
  expect(offered.some((n) => n.startsWith('O')) && offered.some((n) => n.startsWith('E'))).toBe(true);
  for (const n of offered) expect(t.sc.find(n).zone).toBe(n.startsWith('O') ? 'battlefield' : 'graveyard');
  expect(left('E').length).toBeGreaterThan(0);
  const sure = playedWhole({ battlefield: [[thing('Coin', 'The first time you flip one or more coins each turn, those coins come up heads and you win those flips.')], deck(12, 'E')], hands: [[being('Star', '6/6', text, 'Legendary Creature — Demon')], []] });
  sure.cast(0, 'Star');
  expect(sure.names(sure.sc.state.zones.battlefield).filter((n) => n.startsWith('E')).length).toBe(12);
});

it('a creature that turns into a Curse is on the chosen player at once (CR 303.4, 704.5m)', () => {
  const back = written('Leech', 'Enchantment — Aura Curse', '', "Enchant player\nAs this permanent transforms into Leech, attach it to a player.\nAt the beginning of enchanted player's upkeep, they lose 1 life and you gain 1 life.");
  expect(back.extra.every((a) => a.conf === 'understood' && isAutomatic(a))).toBe(true);
  const front = written('Lurker', 'Creature — Leech', '{0}', '{0}: Transform ~.', { pt: '4/4', back });
  const t = playedWhole({ players: 3, battlefield: [[front], [], []], libraries: [deck(4, 'A'), deck(4, 'B'), deck(4, 'C')] });
  t.activate(0, 'Lurker', 0, (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } : undefined));
  expect([t.sc.find('Leech').zone, t.sc.find('Leech').attachedTo]).toEqual(['battlefield', { player: 2 }]);
  until(t, (s) => s.turn.active === 2 && s.turn.step === 'main1');
  expect(t.sc.state.players.map((p) => p.life)).toEqual([41, 40, 39]);
});
