// Wordings of much-played cards, read from invented text and played: what an effect did "this way" and more.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { goadedBy, ruleBoard } from './rules.js';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { inKnownWords } from './text/sameWords.js';
import type { Target } from './state.js';
import { validateAnswer } from './answers.js';
import { basic, commander, type CardSpec } from './testing/scenario.js';
import { aimAt, playedWhole, readCard, type PlayTable } from './testing/play.js';

const auto = (text: string, isSpell = false): boolean => compileText(inKnownWords({ name: 'Test Thing', text } as never), { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const counters = (t: PlayTable, name: string) => t.sc.find(name).counters;
const being = (name: string, size = '2/2', text = '', type = 'Creature — Bear') => readCard(name, type, '{1}{G}', text, size);
const spell = (text: string, cost = '{1}{G}') => readCard('Test Spell', 'Sorcery', cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);

const goaded = (t: PlayTable, name: string) => goadedBy(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), chars(t.sc.state, t.sc.lib, t.sc.id(name))).size;
const attackWith = (t: PlayTable, ...names: string[]) => {
  t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
  const p = t.sc.state.pending!.prompts[0]!;
  t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: names.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } });
};

describe('what an effect did this way (CR 608.2c)', () => {
  it('doubles the counters on each creature that had one put on it, also overloaded', () => {
    const grow = spell('Put a +1/+1 counter on target creature you control, then double the number of +1/+1 counters on each creature that had a +1/+1 counter put on it this way.\nOverload {4}{G}{G}');
    const t = playedWhole({ hands: [[grow], []], battlefield: [[being('Bear A'), being('Bear B')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect([size(t, 'Bear A'), size(t, 'Bear B')]).toEqual([[4, 4], [2, 2]]);
  });
  it('four counters on each artifact that became a creature', () => {
    const rise = spell('Target noncreature artifact you control becomes a 0/0 artifact creature. Put four +1/+1 counters on each artifact that became a creature this way.');
    const t = playedWhole({ hands: [[rise], []], battlefield: [[thing('Test Rock', ''), thing('Test Ring', '')], []] });
    t.cast(0, 'Test Spell', aimAt(['Test Rock']));
    expect(size(t, 'Test Rock')).toEqual([4, 4]);
    expect(counters(t, 'Test Ring')).toEqual({});
  });
  it('goads the creature that got the counter', () => {
    const show = spell('Put a double strike counter on target creature, then goad each creature that had a double strike counter put on it this way.');
    const t = playedWhole({ hands: [[show], []], battlefield: [[], [being('Bear A'), being('Bear B')]] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect(counters(t, 'Bear A')).toEqual({ 'double strike': 1 });
    expect([goaded(t, 'Bear A'), goaded(t, 'Bear B')]).toEqual([1, 0]);
  });
  it('doubles counters of any one kind', () => {
    const t = playedWhole({ battlefield: [[thing('Test Dial', '{T}: Put a time counter on Test Dial.\n{2}: Double the number of time counters on Test Dial.')], []] });
    t.activate(0, 'Test Dial', 0); t.activate(0, 'Test Dial', 1); t.activate(0, 'Test Dial', 1);
    expect(counters(t, 'Test Dial')).toEqual({ time: 4 });
  });
});

describe('rules about attacking and players', () => {
  it('can only attack alone (CR 506.5)', () => {
    const t = playedWhole({ battlefield: [[being('Lone', '3/3', 'Lone can only attack alone.'), being('Bear A')], []] });
    expect(() => attackWith(t, 'Lone', 'Bear A')).toThrow(/only attack alone/);
    attackWith(t, 'Lone');
    expect(t.sc.state.turn.combat?.attackers).toHaveLength(1);
  });
  it("the enchanted player can't gain life, the others can", () => {
    const wound = readCard('Test Wound', 'Enchantment — Aura Curse', '{B}', "Enchant player\nEnchanted player can't gain life.");
    const t = playedWhole({ hands: [[wound, spell('Each player gains 3 life.')], []] });
    t.cast(0, 'Test Wound', aimAt([1]));
    t.cast(0, 'Test Spell');
    expect([t.life(0), t.life(1)]).toEqual([43, 40]);
  });
  it('untaps only a creature that has an ability with {T} in its cost', () => {
    expect(auto('{1}, {T}: Untap target creature that has an activated ability with {T} in its cost.')).toBe(true);
    const t = playedWhole({ battlefield: [[thing('Test Stone', '{T}: Untap target creature that has an activated ability with {T} in its cost.'), being('Bear A'), being('Elder', '1/1', '{T}: You gain 1 life.')], []] });
    t.sc.find('Elder').status.tapped = true;
    t.activate(0, 'Test Stone', 0);
    expect(t.sc.find('Elder').status.tapped).toBe(false);
  });
  it('a choice between creature types, and two sizes that are counted together', () => {
    const realm = thing('Test Realm', 'As Test Realm enters, choose Elf, Goblin, or Giant.\nCreatures you control of the chosen type get +1/+1.');
    const howl = readCard('Test Howl', 'Enchantment — Aura', '{B}', 'Enchant creature\nTest Howl and enchanted creature each get +X/+X, where X is the number of creature cards in all graveyards.');
    const t = playedWhole({ hands: [[realm, howl], []], battlefield: [[being('Gob', '1/1', '', 'Creature — Goblin')], []], graveyards: [[being('Dead')], [being('Gone')]] });
    t.cast(0, 'Test Realm', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.body.options[1]! } : undefined));
    expect(size(t, 'Gob')).toEqual([2, 2]);
    t.cast(0, 'Test Howl', aimAt(['Gob']));
    expect(size(t, 'Gob')).toEqual([4, 4]);
  });
});

describe('one choice, one exchange, one shield', () => {
  it('two to the power of X cards', () => {
    const t = playedWhole({ hands: [[spell('Target player draws 2\u02e3 cards.', '{X}{U}')], []], libraries: [Array.from({ length: 12 }, (_, i) => being('Card ' + i)), []] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : aimAt([0])(p, t)));
    expect(t.hand(0)).toHaveLength(8);
  });
  it('an Island card and another card instead of the mana cost: two cards, one of them an Island', () => {
    const t = playedWhole({ hands: [[readCard('Test Spell', 'Instant', '{2}{U}{U}', "You may discard an Island card and another card rather than pay this spell's mana cost.\nYou gain 3 life."), basic('Island'), being('Bear A')], []] });
    const from = t.sc.state.players[0]!.life;
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.life(0)).toBe(from + 3);
  });
  it('another card for a commander that was sacrificed, and every commander comes in', () => {
    const text = "{1}: You may sacrifice another creature or planeswalker. If you do, draw two cards, then draw another card if the sacrificed permanent was a commander.\n{2}: Gain control of all commanders. Put all commanders from the command zone onto the battlefield under your control.";
    const t = playedWhole({ battlefield: [[thing('Test Seat', text), being('Bear A')], []], command: [[], [commander('Old King', '{4}', 4, 4)]], libraries: [Array.from({ length: 5 }, (_, i) => being('Card ' + i)), []] });
    t.activate(0, 'Test Seat', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.hand(0)).toHaveLength(2);
    t.activate(0, 'Test Seat', 1);
    expect(t.sc.find('Old King')).toMatchObject({ zone: 'battlefield', controller: 0 });
  });
  it('the two players have each other\u2019s creatures until end of turn', () => {
    const t = playedWhole({ hands: [[spell('Untap all creatures you control and all creatures target opponent controls. You and that opponent each gain control of all creatures the other controls until end of turn. Those creatures gain haste until end of turn.')], []], battlefield: [[being('Bear A'), thing('Rock', '')], [being('Bear B'), being('Bear C')]] });
    t.cast(0, 'Test Spell', aimAt([1]));
    const at = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n));
    expect(['Bear A', 'Bear B', 'Bear C', 'Rock'].map((n) => at(n).controller)).toEqual([1, 0, 0, 0]);
    expect(['Bear A', 'Bear B'].every((n) => at(n).keywords.includes('haste'))).toBe(true);
  });
  it('each keeps one nonland permanent, then cards for who has more', () => {
    const tide = spell('Each player chooses a nonland permanent they control. Return all nonland permanents not chosen this way to their owners\u2019 hands. Then you draw a card for each opponent who has more cards in their hand than you.'.replaceAll('\u2019', "'"));
    const t = playedWhole({ hands: [[tide], []], battlefield: [[being('Bear A')], [being('Bear B'), being('Bear C'), being('Bear D')]], libraries: [[being('Top'), being('Next')], []] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.zones.battlefield).toHaveLength(2);
    expect([t.hand(0).length, t.hand(1).length]).toEqual([1, 2]);
  });
  it('each opponent keeps one of each kind named and sacrifices their other nonland permanents', () => {
    const t = playedWhole({ hands: [[spell('Each opponent chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.')], []], battlefield: [[being('Mine A'), being('Mine B')], [being('Bear B'), being('Bear C'), thing('Rock', ''), basic('Island')]] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.zones.battlefield).toHaveLength(5);
  });
  it('a copy only when the creature is not legendary, a choice of counter, and either kind of card from the hand', () => {
    expect(auto("Return target creature card from your graveyard to the battlefield. Then if the gift was promised and that creature isn't legendary, create a token that's a copy of that creature, except it's 1/1.", true)).toBe(true);
    const t = playedWhole({ hands: [[spell('Return target creature card from your graveyard to the battlefield. Put a +1/+1 counter or a loyalty counter on it.'), being('Red One', '2/2')], []], graveyards: [[being('Dead')], []], battlefield: [[thing('Forge', '{2}: You may put a white creature card or a Bear creature card from your hand onto the battlefield.')], []] });
    t.cast(0, 'Test Spell', aimAt(['Dead']));
    expect(counters(t, 'Dead')).toEqual({ '+1/+1': 1 });
    t.activate(0, 'Forge', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.find('Red One').zone).toBe('battlefield');
  });
  it('a shield for you and your planeswalkers, not for your creatures', () => {
    const t = playedWhole({ hands: [[spell('Prevent all combat damage that would be dealt to you and planeswalkers you control this turn.')], []] });
    t.cast(0, 'Test Spell');
    expect(t.sc.state.shields?.[0]).toMatchObject({ seats: [0], withPermanents: 'planeswalkers', combat: true });
  });
});

describe('cast converted, a Vehicle that is a creature in its own turn (CR 702.161, 702.162, 701.28)', () => {
  const robot = (): CardSpec => {
    const c = readCard('Test Robot', 'Legendary Artifact Creature — Robot', '{4}{R}', 'More Than Meets the Eye {2}{R}\nWhen Test Robot enters, you gain 1 life.', '3/4');
    const back = readCard('Test Racer', 'Legendary Artifact — Vehicle', '', 'Living metal\n{1}: Convert Test Racer.', '3/2');
    return { ...c, back };
  };
  it('from the hand for that cost, as its back face', () => {
    const t = playedWhole({ hands: [[robot()], []] });
    t.cast(0, 'Test Robot', undefined, 'back');
    const at = () => chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0]!);
    expect(at()).toMatchObject({ name: 'Test Racer', types: ['artifact', 'creature'], power: 3, toughness: 2 });
    expect(t.life(0)).toBe(40);
    t.activate(0, 'Test Racer', at().abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect(at()).toMatchObject({ name: 'Test Robot', power: 3, toughness: 4 });
  });
});

describe('paradigm (CR 702.192)', () => {
  it('is exiled, and a copy may be cast at the beginning of each later precombat main phase; once for a name', () => {
    const lesson = readCard('Test Lesson', 'Sorcery', '{1}{W}', 'You gain 2 life.\nParadigm (Then exile this spell. After you first resolve a spell with this name, you may cast a copy of it from exile without paying its mana cost at the beginning of each of your first main phases.)');
    const t = playedWhole({ hands: [[lesson, lesson], []], libraries: [Array.from({ length: 9 }, (_, i) => being('Card ' + i)), Array.from({ length: 9 }, (_, i) => being('Other ' + i))] });
    t.d.act(0, { t: 'cast', obj: t.hand(0)[0]! } as never);
    t.settle();
    expect(t.sc.state.zones.exile).toHaveLength(1);
    t.d.act(0, { t: 'cast', obj: t.hand(0)[0]! } as never);
    t.settle();
    expect([t.life(0), t.sc.state.zones.exile.length, t.sc.state.delayed.length]).toEqual([44, 2, 1]);
    for (const turn of [1, 2]) {
      const now = t.sc.state.turn.number;
      t.d.run((s) => s.turn.number > now && s.turn.active === 0 && s.pending?.prompts[0]?.seat === 0 && s.turn.step === 'main1');
      t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      expect(t.life(0)).toBe(44 + 2 * turn);
    }
    expect(t.sc.state.zones.exile).toHaveLength(2);
  });
});

describe('modes worth something (CR 107.18, 700.2i)', () => {
  const season = spell('Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — You gain 1 life.\n{P}{P} — Choose artifact or enchantment. Destroy all permanents of the chosen type.\n{P}{P}{P} — Until the end of your next turn, whenever you cast a spell, draw a card.');
  it('modes worth five together and no more, the same one twice', () => {
    const t = playedWhole({ hands: [[season], []], battlefield: [[thing('Rock', '')], [thing('Shrine', '', 'Enchantment')]], libraries: [[being('Top'), being('Next')], []] });
    let worth: number[] = [];
    t.cast(0, 'Test Spell', (p) => {
      if (p.body.k !== 'modes') return undefined;
      if (p.body.texts.length === 2) return { k: 'modes', modes: [1] };
      worth = p.body.worth ?? [];
      const at = (n: number, k: number): number[] => worth.flatMap((w, i) => (w === n ? [i] : [])).slice(0, k);
      expect(p.body.max).toBe(5);
      return { k: 'modes', modes: [...at(1, 2), ...at(3, 1)] };
    });
    expect(worth).toEqual([1, 1, 1, 1, 1, 2, 2, 3]);
    expect([t.life(0), t.sc.state.zones.battlefield.length, t.sc.state.delayed.length]).toEqual([42, 2, 1]);
  });
  it('more than five is refused', () => {
    const body = { k: 'modes' as const, min: 0, max: 5, texts: ['a', 'b', 'c'], worth: [1, 2, 3] };
    const t = playedWhole({});
    const asked = (modes: number[]) => validateAnswer(t.sc.state, t.sc.lib, { id: 'p', seat: 0, for: null, title: '', owner: 'casting', body, default: { k: 'modes', modes: [] } } as never, { k: 'modes', modes });
    expect(asked([1, 2])).toBeNull();
    expect(asked([0, 1, 2])).toBe('Choose modes worth 5 at most.');
  });
  it('a player who is a target makes the copy of a creature that is another', () => {
    const t = playedWhole({ hands: [[spell("Target player creates a token that's a copy of target creature you control.")], []], battlefield: [[being('Bear A')], []] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.reqs.map((r): Target[] => [r.what === 'player' ? { player: 1 } : { obj: t.sc.id('Bear A') }]) } : undefined));
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect(made.map((d) => [d.name, d.controller])).toEqual([['Bear A', 0], ['Bear A', 1]]);
  });
});
