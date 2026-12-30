// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: the ninth list of the audit by play.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { viewFor } from './view.js';
import { basic, creature, type CardSpec, type Placement } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const rock = (name = 'Test Rock'): CardSpec => readCard(name, 'Artifact', '{1}', '');
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const modes = (...chosen: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: chosen } : undefined);
const texts = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []));

describe('a mode with nothing to target cannot be chosen (CR 700.2a, 700.2b, 603.3c)', () => {
  const titan = being('Test Titan', 'Elemental', '7/7', 'Reach, trample\nWhen this creature enters, choose two —\n• Destroy target artifact or enchantment.\n• Target player gains 5 life.\n• Create a 4/4 green Rhino Warrior creature token.\n• Put a shield counter on a creature you control.');
  const table = (...theirs: Placement[]): PlayTable => playTable({ libraries: lands(2), hands: [[titan], []], battlefield: [[], theirs] });
  it('it is marked, and refused with the reason; the ability is still there for another choice', () => {
    const t = table();
    t.put(0, 'Test Titan');
    t.d.pass(0);
    t.d.pass(1);
    const p = t.sc.state.pending?.prompts[0];
    expect(p?.body.k === 'modes' && p.body.texts.map((x) => x.endsWith(' (nothing to target)'))).toStrictEqual([true, false, false, false]);
    expect(t.d.refuse(0, { t: 'answer', prompt: p?.id ?? '', answer: { k: 'modes', modes: [0, 3] } })).toBe('There is no legal target for "Destroy target artifact or enchantment.".');
    t.settle(modes(2, 3));
    expect([countNamed(t, 'Rhino Warrior'), countersOf(t, 'Test Titan', 'shield')]).toStrictEqual([1, 1]);
  });
  it('with an artifact there it is a mode like the others', () => {
    const t = table(rock());
    t.cast(0, 'Test Titan', both(modes(0, 3), aimAt(['Test Rock'])));
    expect([texts(t)[0], countNamed(t, 'Test Rock'), countersOf(t, 'Test Titan', 'shield')]).toStrictEqual(['Destroy target artifact or enchantment.', 0, 1]);
  });
  it('a spell likewise', () => {
    const charm = readCard('Test Charm', 'Instant', '{1}', 'Choose one —\n• Destroy target artifact.\n• You gain 3 life.');
    const t = playTable({ libraries: lands(2), hands: [[charm], []] });
    t.cast(0, 'Test Charm', modes(1));
    expect([texts(t), lives(t)]).toStrictEqual([['Destroy target artifact. (nothing to target)', 'You gain 3 life.'], [43, 40]]);
  });
});

describe('an ability that mana with a restriction could pay for is offered (CR 106.6, 602.2b)', () => {
  const den = readCard('Test Hideout', 'Land', '', '{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a Villain spell or to activate an ability of a Villain source.');
  const offered = (type: string, text: string, where: 'battlefield' | 'graveyards' | 'hands'): number => {
    const card = being('Test Crook', type, '1/1', text);
    const t = playTable({ pools: ['', ''], libraries: lands(2), battlefield: [[den, ...(where === 'battlefield' ? [card] : [])], []], ...(where === 'battlefield' ? {} : { [where]: [[card], []] }) });
    return legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'activate').length;
  };
  const pump = '{B}: This creature gets +1/+0 until end of turn.';
  it('of a Villain, on the battlefield, in the graveyard and in the hand', () => {
    expect([offered('Villain', pump, 'battlefield'), offered('Villain', 'Unearth {B}', 'graveyards'), offered('Villain', 'Cycling {B}', 'hands')]).toStrictEqual([1, 1, 1]);
  });
  it('and not of anything else', () => {
    expect([offered('Hero', pump, 'battlefield'), offered('Hero', 'Unearth {B}', 'graveyards'), offered('Hero', 'Cycling {B}', 'hands')]).toStrictEqual([0, 0, 0]);
  });
  it('it is paid with that mana, which is spent on nothing else', () => {
    const t = playTable({ pools: ['', ''], libraries: lands(2), battlefield: [[den, being('Test Crook', 'Villain', '1/1', pump)], []], hands: [[being('Test Hero', 'Hero', '1/1', '', '{B}')], []] });
    expect(legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'cast')).toStrictEqual([]);
    t.activate(0, 'Test Crook', 0);
    expect([t.sc.find('Test Hideout').status.tapped, t.sc.state.zones.stack.length]).toStrictEqual([true, 0]);
  });
});

describe('"look at the top card of your library. If it\'s a land card, you may put it onto the battlefield tapped" (CR 608.2d, 701.20e)', () => {
  const reef = being('Test Reef', 'Elemental', '1/1', "Whenever this creature or another Elemental you control enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand.");
  const table = (): PlayTable => {
    const t = playTable({ libraries: [[basic('Swamp', 'Test Bog'), ox()], []], hands: [[reef], []] });
    t.put(0, 'Test Reef');
    t.d.pass(0);
    t.d.pass(1);
    t.d.pass(0);
    t.d.pass(1);
    return t;
  };
  it('the question names the card to the player who looks, and to nobody else', () => {
    const t = table();
    const body = t.sc.state.pending?.prompts[0]?.body;
    expect(body?.k === 'yesNo' && body.text).toBe('You may: put Test Bog onto the battlefield under your control tapped');
    expect([JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0)).includes('Test Bog'), JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Bog')]).toStrictEqual([true, false]);
  });
  it('yes puts it onto the battlefield tapped, no puts it into the hand', () => {
    const yes = table();
    yes.settle(say(true));
    expect([yes.sc.find('Test Bog').zone, yes.sc.find('Test Bog').status.tapped]).toStrictEqual(['battlefield', true]);
    const no = table();
    no.settle(say(false));
    expect(no.sc.find('Test Bog').zone).toBe('hand');
  });
});

describe('a villainous choice says what each option takes (CR 701.55a, 608.2d)', () => {
  const faced = (options: string, chosen = 0): [string[], PlayTable] => {
    const keep = being('Test Keep', 'Construct', '5/5', 'Flying, deathtouch\nWhenever Test Keep deals combat damage to a player, that player faces a villainous choice — ' + options);
    const t = playTable({ libraries: lands(2), battlefield: [[keep], [ox()]] });
    fight(t, [['Test Keep', 1]], [], modes(chosen));
    return [texts(t), t];
  };
  it('what they do and how much, and what the other player does, by name', () => {
    const [said, t] = faced('They sacrifice a nontoken creature of their choice, or they lose 2 life and you draw two cards.', 1);
    expect(said).toStrictEqual(['Sacrifice a nontoken creature.', 'Lose 2 life, and Seat 1 draws two cards.']);
    expect([lives(t), t.hand(0).length, countNamed(t, 'Test Ox')]).toStrictEqual([[40, 33], 2, 1]);
  });
  it('also of what is done to them, and with the other player\'s things', () => {
    expect(faced('They discard two cards, or this creature deals 3 damage to that player.')[0]).toStrictEqual(['Discard two cards.', 'Seat 1: Test Keep deals 3 damage to you.']);
    expect(faced('They mill three cards, or you create a Treasure token.')[0]).toStrictEqual(['Mill three cards.', 'Seat 1: create a Treasure token.']);
  });
});

const questions = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
const conn = '(Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)';

describe('"you may pay {1}. If you do, ...": the question says what it buys (CR 118.12, 608.2d)', () => {
  const unit = readCard('Test Unit', 'Legendary Artifact Creature — Robot Villain', '{3}', 'Flying\nWhenever Test Unit attacks, he connives. ' + conn + '\nWhenever a creature you control connives, you may pay {1}. If you do, create a 2/2 colorless Robot Villain artifact creature token.', '3/3');
  const strike = (yes: boolean, ...sources: CardSpec[]): PlayTable => {
    const t = playTable({ pools: ['', ''], libraries: lands(2), battlefield: [[unit, ...sources], []] });
    fight(t, [['Test Unit', 1]], [], say(yes));
    return t;
  };
  it('yes pays and makes it, no does neither', () => {
    const yes = strike(true, basic('Swamp'));
    expect([questions(yes), countNamed(yes, 'Robot Villain'), yes.sc.find('Swamp').status.tapped]).toStrictEqual([['Pay {1}? If you do: create a 2/2 colorless Robot Villain artifact creature token.'], 1, true]);
    const no = strike(false, basic('Swamp'));
    expect([countNamed(no, 'Robot Villain'), no.sc.find('Swamp').status.tapped]).toStrictEqual([0, false]);
  });
  it('without the mana nobody is asked', () => {
    const t = strike(true);
    expect([questions(t), countNamed(t, 'Robot Villain')]).toStrictEqual([[], 0]);
  });
});

describe('"you may destroy target artifact" says which was chosen (CR 608.2d)', () => {
  const breaker = being('Test Breaker', 'Elemental', '2/2', 'When this creature enters, you may destroy target artifact or enchantment.');
  const enter = (yes: boolean): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[breaker], []], battlefield: [[], [rock(), rock('Test Stone')]] });
    t.put(0, 'Test Breaker');
    t.settle(both(aimAt(['Test Stone']), say(yes)));
    return t;
  };
  it('by name; yes destroys that one, no neither', () => {
    const yes = enter(true);
    expect([questions(yes), countNamed(yes, 'Test Stone'), countNamed(yes, 'Test Rock')]).toStrictEqual([['You may: destroy target artifact or enchantment (Test Stone)'], 0, 1]);
    expect(countNamed(enter(false), 'Test Stone')).toBe(1);
  });
});

describe('"you may have it connive" says which creature (CR 608.2d, 701.50a)', () => {
  const boss = readCard('Test Boss', 'Legendary Creature — Human Villain', '{3}', 'Whenever another Villain you control enters, you may have it connive. ' + conn, '3/3');
  const crook = being('Test Crook', 'Villain', '1/1');
  it('by name, and it is that creature that gets the counter', () => {
    const t = playTable({ libraries: [Array.from({ length: 4 }, () => ox()), []], hands: [[crook], []], battlefield: [[boss], []] });
    t.put(0, 'Test Crook');
    t.settle(say(true));
    expect([questions(t), countersOf(t, 'Test Crook', '+1/+1'), countersOf(t, 'Test Boss', '+1/+1')]).toStrictEqual([['You may: have it connive (Test Crook)'], 1, 0]);
  });
  it('no does nothing', () => {
    const t = playTable({ libraries: [Array.from({ length: 4 }, () => ox()), []], hands: [[crook], []], battlefield: [[boss], []] });
    t.put(0, 'Test Crook');
    t.settle(say(false));
    expect([countersOf(t, 'Test Crook', '+1/+1'), t.hand(0).length]).toStrictEqual([0, 0]);
  });
});

describe('"you may reveal the top card of your library" with no card there (CR 608.2d)', () => {
  const engineer = being('Test Engineer', 'Artificer', '2/2', 'When this creature enters, you may reveal the top card of your library. If an artifact card is revealed this way, put it into your hand.');
  const asked = (library: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: [library, []], hands: [[engineer], []] });
    t.put(0, 'Test Engineer');
    t.settle(say(true));
    return t;
  };
  it('is not asked; with a card there it is', () => {
    expect(questions(asked([]))).toStrictEqual([]);
    const t = asked([rock()]);
    expect([questions(t).length, t.hand(0).length]).toStrictEqual([1, 1]);
  });
});

describe('the same words of one permanent, triggered twice for one event, are not put in order (CR 603.3b, 603.2d)', () => {
  const orders = (t: PlayTable): string[][] => t.asked.flatMap((p) => (p.body.k === 'orderTriggers' ? [p.body.items.map((x) => x.text)] : []));
  const echo = being('Test Echo', 'Elemental Horror', '3/5', 'If a permanent entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.');
  const herald = (name: string, text: string): CardSpec => being(name, 'Elemental', '1/1', 'Whenever this creature or another Elemental you control enters, ' + text);
  const enter = (...there: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[being('Test Spark', 'Elemental', '1/1')], []], battlefield: [there, []] });
    t.put(0, 'Test Spark');
    t.settle();
    return t;
  };
  it('one ability, an additional time: no question, and both resolve', () => {
    const t = enter(echo, herald('Test Herald', 'you gain 1 life.'));
    expect([orders(t), lives(t)]).toStrictEqual([[], [42, 40]]);
  });
  it('also when it says what entered (each counter goes on that one)', () => {
    const t = enter(echo, being('Test Patron', 'Elemental', '1/1', 'Whenever another Elemental you control enters, put a +1/+1 counter on it.'));
    expect([orders(t), countersOf(t, 'Test Spark', '+1/+1')]).toStrictEqual([[], 2]);
  });
  it('two different permanents are still asked about', () => {
    const t = enter(herald('Test Herald', 'you gain 1 life.'), herald('Test Crier', 'you gain 2 life.'));
    expect([orders(t).length, lives(t)]).toStrictEqual([1, [43, 40]]);
  });
  const ravine = readCard('Test Ravine', 'Land', '', '{T}: Add {C}.\n{0}: Until end of turn, this land becomes a 3/3 red and green Elemental creature with "Whenever this creature attacks, put a +1/+1 counter on it." It\'s still a land.');
  const strike = (also: CardSpec | null = null): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[ravine, ...(also ? [also] : [])], []] });
    t.activate(0, 'Test Ravine', 1);
    if (!also) t.activate(0, 'Test Ravine', 1);
    fight(t, [['Test Ravine', 1], ...(also ? [['Test Drummer', 1] as [string, number]] : [])]);
    return t;
  };
  it('a quoted ability had twice: no question, two counters', () => {
    const t = strike();
    expect([orders(t), countersOf(t, 'Test Ravine', '+1/+1')]).toStrictEqual([[], 2]);
  });
  it('and next to another it is said with the name of what has it', () => {
    const t = strike(being('Test Drummer', 'Elf', '1/1', 'Whenever this creature attacks, you gain 1 life.'));
    expect(orders(t)[0]?.some((x) => x.startsWith('Whenever Test Ravine attacks'))).toBe(true);
    expect(orders(t).flat().some((x) => x.includes('~'))).toBe(false);
  });
});
