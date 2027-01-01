// Wordings of much-played cards, read from invented text and played: what an effect did "this way" and more.
import { describe, expect, it } from 'vitest';
import { activateProblem, castProblem } from './casting.js';
import { castWays, castableElsewhere } from './castWays.js';
import { chars } from './characteristics.js';
import { goadedBy, ruleBoard } from './rules.js';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { inKnownWords } from './text/sameWords.js';
import type { Target } from './state.js';
import { validateAnswer } from './answers.js';
import { basic, commander, placed, type CardSpec } from './testing/scenario.js';
import { aimAt, fight, playedWhole, readCard, written, type PlayTable } from './testing/play.js';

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

describe('loyalty abilities more often and at other times (CR 606.3)', () => {
  const walker = () => placed(written('Test Walker', 'Legendary Planeswalker — Test', '{3}', '[+1]: You gain 1 life.', { loyalty: '4' }), { counters: { loyalty: 4 } });
  const at = (t: PlayTable): string | null => activateProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Test Walker'), 0);
  it('twice each turn, and once more', () => {
    const t = playedWhole({ battlefield: [[walker(), thing('Oath', 'You may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once.', 'Enchantment'),
      thing('Veil', '{1}: For each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none of its loyalty abilities have been activated this turn.')], []] });
    t.activate(0, 'Test Walker', 0);
    t.activate(0, 'Test Walker', 0);
    expect(at(t)).toContain('already activated');
    t.activate(0, 'Veil', 0);
    t.activate(0, 'Test Walker', 0);
    expect(at(t)).toContain('already activated');
    expect([t.life(0), counters(t, 'Test Walker').loyalty]).toEqual([43, 7]);
  });
  it("on another player's turn", () => {
    const t = playedWhole({ battlefield: [[walker(), thing('Sigil', "You may activate loyalty abilities of planeswalkers you control on any player's turn any time you could cast an instant.", 'Enchantment')], []], turn: { active: 1, priority: 0 } });
    expect(at(t)).toBeNull();
  });
});

describe('what a spell costs and what may counter it', () => {
  it('less for spells that target what the Aura is on', () => {
    const on = (name: string): number => {
      const u = playedWhole({ hands: [[spell('Target creature gets +1/+1 until end of turn.', '{4}{G}')], []], battlefield: [[being('Bear A'), being('Bear B'), { spec: thing('Back', 'Enchant creature\nSpells you cast that target enchanted creature cost {3} less to cast.', 'Enchantment — Aura'), attachedTo: 'Bear A' }], []] } as never);
      let paid = -1;
      u.cast(0, 'Test Spell', (p) => { if (p.body.k === 'pay') paid = (p.body.cost.mana ?? []).reduce((n, s) => n + (s.kind === 'generic' ? s.n : 1), 0); return aimAt([name])(p, u); });
      return paid;
    };
    expect([on('Bear A'), on('Bear B')]).toEqual([2, 5]);
  });
  it('no blue spell counters it, a red one would', () => {
    for (const [cost, left] of [['{U}', 1], ['{R}', 0]] as const) {
      const t = playedWhole({ hands: [[spell("Spells you control can't be countered by blue or black spells this turn.", '{G}'), readCard('Big One', 'Creature — Bear', '{1}', '', '5/5')], [readCard('No', 'Instant', cost, 'Counter target spell.')]] });
      t.cast(0, 'Test Spell');
      t.d.act(0, { t: 'cast', obj: t.sc.id('Big One') } as never);
      t.d.run((s) => s.turn.priority === 1);
      t.cast(1, 'No', aimAt(['Big One']));
      expect(t.sc.state.zones.battlefield).toHaveLength(left);
    }
  });
});

describe('what is chosen as it enters, and what is found', () => {
  it('counters for the creatures of the chosen type, and a cost of that type', () => {
    const t = playedWhole({ hands: [[thing('Banner', 'As Banner enters, choose a creature type. Banner enters with a charge counter on it for each creature you control of the chosen type.\nSacrifice a creature of the chosen type: You gain 1 life.')], []], battlefield: [[being('Bear A'), being('Bear B'), being('Elf', '1/1', '', 'Creature — Elf')], []] });
    t.cast(0, 'Banner', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Bear' } : undefined));
    expect(counters(t, 'Banner')).toEqual({ charge: 2 });
    t.activate(0, 'Banner', chars(t.sc.state, t.sc.lib, t.sc.id('Banner')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect([t.life(0), t.sc.find('Elf').zone, t.sc.state.zones.battlefield.length]).toEqual([41, 'battlefield', 3]);
  });
  it('a land that is the chosen basic land type and no other', () => {
    const t = playedWhole({ hands: [[thing('Passage', 'As Passage enters, choose a basic land type. Then you may pay 2 life. If you don\u2019t, it enters tapped.\nPassage is the chosen type.'.replace('\u2019', "'"), 'Land')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Passage') } as never);
    t.settle((p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Island' } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Passage')).subtypes).toEqual(['Island']);
    expect([t.life(0), t.sc.find('Passage').status.tapped]).toEqual([38, false]);
  });
  it('a mana ability that gives more while a card is exiled with it', () => {
    const made = (give: boolean): number => {
      const t = playedWhole({ hands: [[thing('Lab', 'When Lab enters, you may exile a card from your hand.\n{T}: Add {C}. If a card is exiled with Lab, add {C}{C} instead.', 'Land'), being('Bear A')], []] });
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Lab') } as never);
      t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: give } : undefined));
      const before = t.sc.state.players[0]!.pool.length;
      t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Lab'), ability: 1, choice: null });
      return t.sc.state.players[0]!.pool.length - before;
    };
    expect([made(true), made(false)]).toEqual([2, 1]);
  });
  it('a card found goes to the hand or to the graveyard, as is said', () => {
    for (const [mode, zone] of [[0, 'hand'], [1, 'graveyard']] as const) {
      const t = playedWhole({ hands: [[spell('Search your library for a creature card, reveal it, put it into your hand or graveyard, then shuffle.')], []], libraries: [[being('Bear A'), basic('Forest')], []] });
      t.cast(0, 'Test Spell', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode] } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Bear A')] } : undefined));
      expect(t.sc.find('Bear A').zone).toBe(zone);
    }
  });
  it('who controls no legendary creature loses, and artifacts exiled from the top come in', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Exile the top two cards of your library. Put all artifact cards from among them onto the battlefield.'), readCard('End', 'Sorcery', '{1}', "Each opponent who doesn't control a legendary creature loses 9 life.")], [], []], libraries: [[thing('Rock', ''), being('Bear A')], [], []], battlefield: [[], [being('Queen', '2/2', '', 'Legendary Creature — Bear')], []] });
    t.cast(0, 'Test Spell');
    expect([t.sc.find('Rock').zone, t.sc.find('Bear A').zone]).toEqual(['battlefield', 'exile']);
    t.cast(0, 'End');
    expect([1, 2].map((s) => t.life(s))).toEqual([40, 31]);
  });
  it('a spell free once a turn, by the counters on the source', () => {
    const t = playedWhole({ hands: [[spell('You gain 1 life.', '{2}'), readCard('Dear', 'Sorcery', '{3}', 'You gain 5 life.')], []], battlefield: [[{ spec: thing('Clock', 'Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast with mana value X or less, where X is the number of time counters on Clock.', 'Enchantment'), counters: { time: 2 } }], []] });
    const ways = (name: string): number => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return castWays(t.sc.state, t.sc.lib, 0, t.sc.find(name), d, d.abilities.map((a) => a.ir), [{ kind: 'generic', n: d.manaValue }], false).length; };
    expect([ways('Test Spell'), ways('Dear')]).toEqual([2, 1]);
  });
});

describe('for a while, and for others', () => {
  it('lands enter tapped this turn, X more of them may be played', () => {
    const t = playedWhole({ hands: [[spell('Sacrifice X lands. For each land sacrificed this way, draw a card. You may play X additional lands this turn. Lands you control enter tapped this turn.', '{X}{R}'), basic('Island'), basic('Swamp')], []], battlefield: [[basic('Forest'), basic('Plains'), basic('Mountain')], []], libraries: [[being('Cub A'), being('Cub B')], []] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect(t.sc.state.zones.battlefield).toHaveLength(1);
    for (const land of ['Island', 'Swamp']) t.d.act(0, { t: 'playLand', obj: t.sc.id(land) } as never);
    expect(['Island', 'Swamp'].map((n) => t.sc.find(n).status.tapped)).toEqual([true, true]);
  });
  it('the one who casts the spell copies it', () => {
    const t = playedWhole({ hands: [[spell('Until end of turn, whenever a player casts an instant or sorcery spell, that player copies it and may choose new targets for the copy.')], [readCard('Gift', 'Instant', '{1}', 'You gain 3 life.')]] });
    t.cast(0, 'Test Spell');
    t.d.run((s) => s.turn.priority === 1);
    t.cast(1, 'Gift');
    expect([t.life(0), t.life(1)]).toEqual([40, 46]);
  });
  it('four or more nontoken permanents of yours returned', () => {
    const text = "Return all nonland permanents to their owners' hands. If you return two or more nontoken permanents you control this way, you may put a permanent card from your hand onto the battlefield.";
    const back = (mine: CardSpec[], theirs: CardSpec[]): number => {
      const t = playedWhole({ hands: [[spell(text), being('Cub')], []], battlefield: [mine, theirs] });
      t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Cub')] } : undefined));
      return t.sc.state.zones.battlefield.length;
    };
    expect([back([being('Bear A'), being('Bear B')], []), back([being('Bear A')], [being('Bear B')])]).toEqual([1, 0]);
  });
  it("the player to one's right, the last before one in turn order", () => {
    const t = playedWhole({ players: 3, battlefield: [[thing('Purse', '{1}: The player to your right gains control of Purse.')], [], []] });
    t.activate(0, 'Purse', 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Purse')).controller).toBe(2);
  });
  it('an emblem that prevents all but 1 of the damage', () => {
    const t = playedWhole({ hands: [[spell('You get an emblem with "If a source would deal damage to you or a planeswalker you control, prevent all but 1 of that damage."'), readCard('Bolt', 'Instant', '{R}', 'Bolt deals 5 damage to each player.')], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Bolt');
    expect([t.life(0), t.life(1)]).toEqual([39, 35]);
  });
  it('triple combat damage until your next turn', () => {
    const t = playedWhole({ hands: [[spell('Choose target creature. Until your next turn, if that creature would deal combat damage to one of your opponents, it deals triple that damage to that player instead.')], []], battlefield: [[being('Bear A')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    attackWith(t, 'Bear A');
    t.d.run((s) => s.turn.step === 'main2');
    expect(t.life(1)).toBe(34);
  });
  it("a face-down creature that can't be turned up, tokens that can't be sacrificed in your end step, a card exiled with it", () => {
    for (const text of ["Enchant creature\nAs long as enchanted creature is face down, it can't be turned face up.", "Enchant creature\nEnchanted creature's controller may have it assign its combat damage as though it weren't blocked."]) expect(auto(text)).toBe(true);
    expect(auto('During your end step, Bear tokens you control have "This token can\'t be sacrificed."')).toBe(true);
    const t = playedWhole({ hands: [[being('Keeper', '2/2', "When Keeper enters, exile target artifact an opponent controls until Keeper leaves the battlefield.\n{X}{W}: Put target card with mana value X exiled with Keeper into its owner's graveyard. You gain X life.")], []], battlefield: [[], [thing('Rock', '')]] });
    t.cast(0, 'Keeper', aimAt(['Rock']));
    expect(t.sc.find('Rock').zone).toBe('exile');
    t.activate(0, 'Keeper', 1, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : aimAt(['Rock'])(p, t)));
    expect([t.sc.find('Rock').zone, t.life(0)]).toEqual(['graveyard', 42]);
  });
});

describe('abilities that work from the command zone (CR 113.6m, 702.49d)', () => {
  const lord = (text: string): CardSpec => ({ ...readCard('Shade', 'Legendary Creature — Bear', '{2}{U}{B}', text, '2/2'), commander: true });
  it('commander ninjutsu: for an unblocked attacker, tapped and attacking', () => {
    const t = playedWhole({ battlefield: [[being('Bear A'), basic('Island'), basic('Swamp')], []], command: [[lord('Commander ninjutsu {U}{B}')], []] });
    const ability = chars(t.sc.state, t.sc.lib, t.sc.id('Shade')).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.zone === 'command');
    attackWith(t, 'Bear A');
    t.d.run((s) => s.turn.step === 'declareBlockers' && s.turn.priority === 0 && s.pending === null);
    t.activate(0, 'Shade', ability, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Bear A')] } : undefined));
    expect([t.sc.find('Shade').zone, t.sc.find('Shade').status.tapped, t.sc.find('Bear A').zone]).toEqual(['battlefield', true, 'hand']);
    t.d.run((s) => s.turn.step === 'main2');
    expect(t.life(1)).toBe(38);
  });
  it('puts itself onto the battlefield, which is no cast', () => {
    const t = playedWhole({ command: [[lord('{1}{G}{W}{U}: Put Shade onto the battlefield from the command zone.')], []] });
    t.activate(0, 'Shade', 0);
    expect(t.sc.find('Shade').zone).toBe('battlefield');
    expect(activateProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Shade'), 0)).toBe('That ability cannot be activated from there.');
  });
});

describe('cards looked for and counted by rarer marks', () => {
  const find = (what: string, library: CardSpec[], battlefield: CardSpec[] = []): string[] => {
    const t = playedWhole({ hands: [[spell('Search your library for ' + what + ', reveal it, put it into your hand, then shuffle.')], []], libraries: [library, []], battlefield: [battlefield, []] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    return t.sc.state.zones.hand[0]!.map((id) => chars(t.sc.state, t.sc.lib, id).name);
  };
  const costs = (name: string, cost: string, text = '', type = 'Artifact') => readCard(name, type, cost, text);
  it('with one of these mana costs; a land has none', () => {
    const what = 'an artifact card with mana cost {0} or {1}';
    expect(find(what, [costs('Two', '{2}'), costs('Land', '', '', 'Artifact Land')])).toEqual([]);
    expect(find(what, [costs('Two', '{2}'), costs('Green', '{G}'), costs('One', '{1}')])).toEqual(['One']);
    expect(find(what, [costs('None', '{0}')])).toEqual(['None']);
  });
  it('with a mana ability, or a basic land; sharing a color with a legendary creature of yours', () => {
    expect(find('an artifact card with a mana ability or a basic land card', [costs('Dull', '{1}'), costs('Rock', '{2}', '{T}: Add {C}.')])).toEqual(['Rock']);
    expect(find('an artifact card with a mana ability or a basic land card', [costs('Dull', '{1}'), basic('Forest')])).toEqual(['Forest']);
    const queen = being('Queen', '2/2', '', 'Legendary Creature — Bear');
    const cards = [readCard('Blue', 'Sorcery', '{U}', ''), readCard('Green', 'Sorcery', '{G}', '')];
    expect([find('a card that shares a color with a legendary creature you control', cards, [queen]), find('a card that shares a color with a legendary creature you control', cards)]).toEqual([['Green'], []]);
  });
  it('four or more permanent types in the graveyard', () => {
    const gate = thing('Gate', '{1}: You gain 1 life. Activate only if there are two or more permanent types among cards in your graveyard.');
    const may = (yard: CardSpec[]): boolean => { const t = playedWhole({ battlefield: [[gate], []], graveyards: [yard, []] } as never); return activateProblem(t.sc.state, t.sc.lib, 0, t.sc.id('Gate'), 0) === null; };
    expect([may([spell('You gain 1 life.'), thing('Rock', '')]), may([being('Cub'), thing('Rock', '')])]).toEqual([false, true]);
  });
  it('a creature card of each graveyard; a creature card of one\'s own that died', () => {
    const t = playedWhole({ hands: [[spell("For each player, choose a creature card in that player's graveyard. Put those cards onto the battlefield under your control.")], []], graveyards: [[being('Mine')], [being('Theirs'), being('Other')]] } as never);
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).controller)).toEqual([0, 0]);
    const u = playedWhole({ hands: [[spell('Destroy all creatures. Return a creature card put into your graveyard this way to the battlefield under your control.')], []], battlefield: [[being('Bear A')], [being('Bear B')]] });
    u.cast(0, 'Test Spell');
    expect([u.sc.find('Bear A').zone, u.sc.find('Bear B').zone]).toEqual(['battlefield', 'graveyard']);
  });
  it('twice the unspent mana, twice the counters one has, and no life lost this turn', () => {
    const t = playedWhole({ battlefield: [[thing('Cube', '{T}: Double the amount of each type of unspent mana you have.'), thing('Amp', '{T}: Double the number of each kind of counter you have.'), thing('Hush', "{T}: Players can't lose life this turn."), thing('Hurt', '{T}: Each player loses 2 life.')], []], pools: ['GGU', ''] });
    t.sc.state.players[0]!.counters = { energy: 3 };
    const before = t.sc.state.players[0]!.pool.length;
    t.activate(0, 'Cube', 0);
    expect(t.sc.state.players[0]!.pool.length).toBe(2 * before);
    t.activate(0, 'Amp', 0);
    expect(t.sc.state.players[0]!.counters).toEqual({ energy: 6 });
    t.activate(0, 'Hush', 0);
    t.activate(0, 'Hurt', 0);
    expect([t.life(0), t.life(1)]).toEqual([40, 40]);
  });
  it('three copies of one card, cast one after the other; colorless mana spent', () => {
    const t = playedWhole({ hands: [[spell('Exile target instant or sorcery card from a graveyard. Copy that card three times. You may cast the copies without paying their mana costs.')], []], graveyards: [[readCard('Gift', 'Sorcery', '{5}', 'You gain 3 life.')], []] } as never);
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt(['Gift'])(p, t)));
    expect([t.life(0), t.sc.find('Gift', { zone: 'exile' }).zone]).toEqual([49, 'exile']);
    expect(auto('If at least three colorless mana was spent to cast this spell, draw a card.', true)).toBe(true);
    expect(auto('Exile the top three cards of your library. Until the end of your next turn, you may play those cards. If this spell was cast from a graveyard, you may play cards this way without paying their mana costs.', true)).toBe(true);
  });
});

describe('a hit on a player or a planeswalker, cards cast from the hand or a mill (CR 120.3, 608.2g)', () => {
  const walker = thing('Walker', '', 'Legendary Planeswalker — Test');
  const hit = (to: 'player' | 'Walker', hands: CardSpec[], mine: CardSpec[]): PlayTable => {
    const t = playedWhole({ hands: [hands, []], battlefield: [mine, [placed(walker, { counters: { loyalty: 7 } })]], libraries: [[basic('Forest'), basic('Forest'), basic('Forest'), basic('Forest')], [basic('Forest')]] } as never);
    if (hands.length > 0) t.cast(0, 'Test Spell', aimAt(['Cub']));
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Cub'), target: to === 'player' ? { player: 1 } : { obj: t.sc.id('Walker') } }] } } as never);
    fight(t, []);
    return t;
  };
  it('draws for either, once', () => {
    const cub = being('Cub', '2/2', 'Whenever ~ deals combat damage to a player or planeswalker, draw that many cards.');
    expect([hit('player', [], [cub]).sc.state.zones.hand[0]!.length, hit('Walker', [], [cub]).sc.state.zones.hand[0]!.length]).toEqual([2, 2]);
    const text = 'Choose target creature you control. Whenever that creature deals combat damage to a player or planeswalker this turn, draw that many cards.';
    expect([hit('player', [spell(text)], [being('Cub')]).sc.state.zones.hand[0]!.length, hit('Walker', [spell(text)], [being('Cub')]).sc.state.zones.hand[0]!.length]).toEqual([2, 2]);
  });
  it('any number of creature spells from the hand, free', () => {
    const t = playedWhole({ hands: [[spell('You may cast any number of creature spells from your hand without paying their mana costs.'), being('One'), being('Two'), thing('Rock', '')], []] } as never);
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(['One', 'Two', 'Rock'].map((n) => t.sc.find(n).zone)).toEqual(['battlefield', 'battlefield', 'hand']);
  });
  it('one spell of the cards each player milled, this turn', () => {
    const t = playedWhole({ hands: [[spell('Each player mills a card. Until end of turn, you may cast a spell from among those cards.')], []], libraries: [[being('Mine')], [being('Theirs')]] } as never);
    t.cast(0, 'Test Spell');
    const may = (n: string): boolean => castProblem(t.sc.state, t.sc.lib, 0, t.sc.id(n), 'front') === null;
    expect([may('Mine'), may('Theirs')]).toEqual([true, true]);
    expect(castableElsewhere(t.sc.state, t.sc.lib, 0).map((o) => o.id).sort()).toEqual([t.sc.id('Mine'), t.sc.id('Theirs')].sort());
    t.cast(0, 'Theirs');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Theirs')).controller).toBe(0);
    expect(may('Mine')).toBe(false);
  });
  it('a creature one dearer that shares a type with the sacrificed one', () => {
    const t = playedWhole({ battlefield: [[being('Cub'), thing('Pyre', "{2}, {T}, Sacrifice a creature: Search your library for a creature card that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value. Put that card onto the battlefield, then shuffle.")], []], libraries: [[readCard('Elf', 'Creature — Elf', '{3}', '', '1/1'), readCard('Grown', 'Creature — Bear', '{3}', '', '3/3'), being('Same')], []] } as never);
    let offered: string[] = [];
    t.activate(0, 'Pyre', 0, (p) => { if (p.body.k !== 'chooseObjects' || p.body.from.some((id) => t.sc.find('Cub').id === id)) return undefined; offered = p.body.from.map((id) => chars(t.sc.state, t.sc.lib, id).name); return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }; });
    expect([offered, t.sc.find('Grown').zone]).toEqual([['Grown'], 'battlefield']);
  });
  it('a turn without a loyalty ability costs 2 life', () => {
    const veil = thing('Veil', "At the beginning of your end step, if you didn't activate a loyalty ability of a planeswalker this turn, you lose 2 life.");
    const life = (use: boolean): number => {
      const t = playedWhole({ battlefield: [[veil, placed(thing('Walker', '[+1]: You gain 1 life.', 'Legendary Planeswalker — Test'), { counters: { loyalty: 3 } })], []] } as never);
      if (use) t.activate(0, 'Walker', 0);
      t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active !== 0);
      return t.life(0);
    };
    expect([life(true), life(false)]).toEqual([41, 38]);
  });
  it('double damage to that player and what is theirs until your next turn', () => {
    const side = 'if a source would deal damage to that player or a permanent that player controls, it deals double that damage instead.';
    expect(compileText(side[0]!.toUpperCase() + side.slice(1)).every(isAutomatic)).toBe(false);
    const cub = being('Cub', '2/2', 'Whenever ~ deals combat damage to a player, until your next turn, ' + side);
    const gun = thing('Gun', '{T}: ~ deals 3 damage to any target.');
    for (const [victim, left] of [[1, 32], [0, 37]] as const) {
      const t = playedWhole({ battlefield: [[cub, gun], [being('Wall', '0/9')]] } as never);
      fight(t, [['Cub', 1]]);
      t.activate(0, 'Gun', 0, aimAt([victim]));
      expect(t.life(victim)).toBe(left);
    }
    const u = playedWhole({ battlefield: [[cub, gun], [being('Wall', '0/9')]] } as never);
    fight(u, [['Cub', 1]]);
    u.activate(0, 'Gun', 0, aimAt(['Wall']));
    expect(u.sc.find('Wall').damage).toBe(6);
  });
  it('an additional counter for each instant and sorcery spell cast this turn', () => {
    const t = playedWhole({ hands: [[spell('You gain 1 life.'), being('Student', '1/1', "Student enters with an additional +1/+1 counter on him for each instant and sorcery spell you've cast this turn.")], []] } as never);
    t.cast(0, 'Test Spell');
    t.cast(0, 'Student');
    expect(size(t, 'Student')).toEqual([2, 2]);
  });
  it('enchanted player is dealt damage', () => {
    const wound = thing('Wound', 'Enchant player\nWhenever enchanted player is dealt damage, they lose half their life, rounded up.', 'Enchantment — Aura');
    for (const [seat, left] of [[1, 18], [0, 37]] as const) {
      const t = playedWhole({ hands: [[wound], []], battlefield: [[thing('Gun', '{T}: ~ deals 3 damage to any target.')], []] } as never);
      t.cast(0, 'Wound', aimAt([1]));
      t.activate(0, 'Gun', 0, aimAt([seat]));
      expect(t.life(seat)).toBe(left);
    }
  });
});
