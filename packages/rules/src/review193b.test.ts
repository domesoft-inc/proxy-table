// What a review of the second part of the precon wordings found in the effects: each case is an
// invented card whose words were carried out wrongly, played to the end.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { compileText } from './text/compile.js';
import { aimAt, both, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec, type ScenarioOptions } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));

/** A table where this spell has been cast and carried out. */
function order(words: string, over: ScenarioOptions = {}, choose?: Chooser): PlayTable {
  const { hands = [], ...rest } = over;
  const seats = Array.from({ length: over.players ?? 2 }, (_x, i) => i);
  const t = playTable({ libraries: seats.map(() => lands()), hands: seats.map((i) => [...(i === 0 ? [spell('Order', words)] : []), ...(hands[i] ?? [])]), ...rest });
  t.cast(0, 'Test Order', choose);
  return t;
}
const onBoard = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name);
const tokens = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token').map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
const toEndStep = (t: PlayTable): void => { fight(t, []); for (let i = 0; i < 30 && t.sc.state.turn.step !== 'end'; i++) t.d.pass(t.sc.state.turn.priority as number); t.settle(); };

const TWICE = 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.';
const SOLDIER_TOO = 'If one or more tokens would be created under your control, those tokens plus an additional 1/1 white Soldier creature token are created instead.';

describe('G1: counters shared out among permanents', () => {
  const words = 'Distribute three stun counters among any number of tapped creatures your opponents control.';
  const put = (rule: string | null, seat = 0): number => {
    const own = rule === null ? [] : [thing('Rule', 'Enchantment', rule)];
    return countersOf(order(words, { battlefield: [seat === 0 ? own : [], [placed(ox('Ox'), { tapped: true }), ...(seat === 1 ? own : [])]] }), 'Test Ox', 'stun');
  };
  it('meet what replaces or forbids them, like any counters (CR 614.1a, 101.2)', () => {
    expect([put(null), put(TWICE), put(TWICE, 1), put("Creatures can't have counters put on them.")]).toStrictEqual([3, 6, 3, 0]);
  });
});

describe('G2, G3: "you may instead create that many tokens that are copies of equipped creature"', () => {
  const crown = (name: string): CardSpec => thing(name, 'Artifact — Equipment', 'As long as this Equipment is attached to a creature, the first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of equipped creature.');
  const soldiers = (name: string): CardSpec => spell(name, 'Create a 1/1 white Soldier creature token.');
  const treasure = 'Create a Treasure token.';
  const two = (): ScenarioOptions => ({ hands: [[soldiers('Call'), soldiers('Again')], []], libraries: [lands(), lands()],
    battlefield: [[ox('Ox'), ox('Elk'), placed(crown('Crown'), { attachedTo: 'Test Ox' }), placed(crown('Circlet'), { attachedTo: 'Test Elk' })], []] });
  const answers = (...yes: boolean[]): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: yes.shift() ?? false } : undefined);
  const twice = (...yes: boolean[]): [string[], number] => {
    const t = playTable(two());
    t.cast(0, 'Test Call', answers(...yes));
    t.cast(0, 'Test Again', say(true));
    return [tokens(t), t.asked.filter((p) => p.body.k === 'yesNo').length];
  };
  it('each Equipment is offered for the first tokens, and none for later ones', () => {
    expect(twice(false, true)).toStrictEqual([['Soldier', 'Test Elk'], 2]);
    expect(twice(false, false)).toStrictEqual([['Soldier', 'Soldier'], 2]);
    // The tokens the first makes of them may still be replaced by the second (CR 616.1f).
    expect(twice(true)).toStrictEqual([['Soldier', 'Test Ox'], 2]);
  });
  it('has a place in the order of the effects on those tokens, which the player chooses (CR 616.1)', () => {
    const made = (first: string, yes = true): string[] => tokens(order(treasure, { battlefield: [[ox('Ox'), placed(crown('Crown'), { attachedTo: 'Test Ox' }), thing('Camp', 'Enchantment', SOLDIER_TOO)], []] },
      both(say(yes), (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: p.body.options.findIndex((o) => o.startsWith(first)) } : undefined))));
    expect([made('Test Camp'), made('Test Crown'), made('Test Camp', false)]).toStrictEqual([['Test Ox', 'Test Ox'], ['Soldier', 'Test Ox'], ['Soldier', 'Treasure']]);
  });
  it('asks for no order where it makes no difference', () => {
    const t = order(treasure, { battlefield: [[ox('Ox'), placed(crown('Crown'), { attachedTo: 'Test Ox' }), thing('Camp', 'Enchantment', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.')], []] }, say(true));
    expect([tokens(t), t.asked.map((p) => p.body.k)]).toStrictEqual([['Test Ox', 'Test Ox'], ['yesNo']]);
  });
});

describe('G38: "return it to the battlefield. It\'s an enchantment."', () => {
  const words = "When this creature dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment.";
  const wisp = (): CardSpec => readCard('Test Wisp', 'Enchantment Creature — Spirit', '{1}', words, '2/2');
  const back = (rule: string): PlayTable => order('Destroy target creature.', { battlefield: [[wisp(), thing('Rule', 'Enchantment', rule)], []] }, aimAt(['Test Wisp']));
  it('never is a creature there, also not as it enters (CR 614.12)', () => {
    const seen = (rule: string): [boolean, string[]] => { const o = back(rule).sc.find('Test Wisp'); return [o.status.tapped, [o.zone]]; };
    expect([seen('Creatures enter tapped.'), seen('Enchantments enter tapped.')]).toStrictEqual([[false, ['battlefield']], [true, ['battlefield']]]);
  });
  it('nor for what watches creatures enter (CR 603.6a)', () => {
    expect([back('Whenever a creature enters, you gain 1 life.').life(0), back('Whenever an enchantment enters, you gain 1 life.').life(0)]).toStrictEqual([40, 41]);
  });
  it('stays one, and is a creature card again elsewhere (CR 400.7)', () => {
    const t = back('Vigilance');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Wisp')).types).toStrictEqual(['enchantment']);
  });
  it('is explained as it is written', () => {
    const [a] = compileText(words, {});
    expect(a && explainAbility(a)).toContain("It's an enchantment");
  });
});

describe('G39, G80: a smaller copy of a creature that died', () => {
  const words = "if it had two or more +1/+1 counters on it, create a token that's a copy of it at the beginning of the next end step. The token enters with half that many +1/+1 counters on it, rounded down.";
  const onToken = (t: PlayTable, name: string): number => t.sc.find(name, { zone: 'battlefield' }).counters['+1/+1'] ?? 0;
  const four = placed(ox('Ox'), { counters: { '+1/+1': 4 } });
  const left = (counters: number, more: CardSpec[] = []): PlayTable => {
    const t = order('Destroy target creature.', { battlefield: [[placed(being('Heir', 'Elf', '1/1', 'Whenever another creature you control dies, ' + words), counters > 0 ? {} : { counters: { '+1/+1': 4 } }), counters > 0 ? four : ox('Ox'), ...more], []] }, aimAt(['Test Ox']));
    toEndStep(t);
    return t;
  };
  it('counts the counters of that creature, not of the one that says so (CR 608.2h)', () => {
    const t = left(4);
    expect([tokens(t), onToken(t, 'Test Ox')]).toStrictEqual([['Test Ox'], 2]);
    expect(tokens(left(0))).toStrictEqual([]);
  });
  it('enters with them; a token something else adds does not (CR 614.12)', () => {
    const t = left(4, [thing('Camp', 'Enchantment', SOLDIER_TOO)]);
    expect([tokens(t), onToken(t, 'Test Ox'), onToken(t, 'Soldier')]).toStrictEqual([['Soldier', 'Test Ox'], 2, 0]);
  });
  it('likewise of the creature that says so itself', () => {
    const t = order('Destroy target creature.', { battlefield: [[placed(being('Ooze', 'Ooze', '1/1', 'When this creature dies, ' + words), { counters: { '+1/+1': 5 } }), thing('Camp', 'Enchantment', SOLDIER_TOO)], []] }, aimAt(['Test Ooze']));
    toEndStep(t);
    expect([onToken(t, 'Test Ooze'), onToken(t, 'Soldier')]).toStrictEqual([2, 0]);
  });
  it('still with twice as many where counters are doubled (CR 122.6)', () => {
    expect(onToken(left(4, [thing('Rule', 'Enchantment', TWICE)]), 'Test Ox')).toBe(4);
  });
});

describe('G40: "When you do, if ..., put a counter on target creature. It gains trample."', () => {
  const climb = thing('Climb', 'Enchantment', 'Whenever a land you control enters, put a quest counter on this enchantment. When you do, if it has two or more quest counters on it, put a +1/+1 counter on target creature you control. It gains trample until end of turn.');
  const after = (quest: number): [number, boolean, boolean] => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[basic('Forest', 'Test Wood')], []], battlefield: [[placed(climb, quest > 0 ? { counters: { quest } } : {}), ox('Bear')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Wood'), face: 'front' });
    t.settle(aimAt(['Test Bear']));
    const trample = (name: string): boolean => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords.includes('trample');
    return [countersOf(t, 'Test Bear'), trample('Test Bear'), trample('Test Climb')];
  };
  it('is all under that condition (CR 603.4, 603.12)', () => {
    expect([after(0), after(1)]).toStrictEqual([[0, false, false], [1, true, false]]);
  });
});

describe('G41: "put a blight counter on it. Then for each blight counter on it, ..."', () => {
  const toll = 'ut a blight counter on it. Then for each blight counter on it, each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card.';
  it('is about the target named before (CR 608.2c)', () => {
    const t = order('Choose target creature. P' + toll, { battlefield: [[placed(ox('Bear'), { counters: { blight: 1 } })], []] }, aimAt(['Test Bear']));
    expect([countersOf(t, 'Test Bear', 'blight'), t.life(1)]).toStrictEqual([2, 32]);
  });
  it('and counts once, before anything is given up', () => {
    const t = order('Choose target creature. P' + toll, { battlefield: [[], [placed(ox('Bear'), { counters: { blight: 1 } })]] },
      both(aimAt(['Test Bear']), (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'Test Bear') } : undefined)));
    expect([onBoard(t), t.life(1)]).toStrictEqual([[], 36]);
  });
  it('and still about the permanent that says it of itself', () => {
    const t = playTable({ libraries: [lands(), lands()], battlefield: [[thing('Blight', 'Artifact', 'At the beginning of your end step, p' + toll)], []] });
    toEndStep(t);
    expect([countersOf(t, 'Test Blight', 'blight'), t.life(1)]).toStrictEqual([1, 36]);
  });
});

describe('G73: a card put onto the battlefield under another player\'s control', () => {
  it('may be an Aura that only there has something to enchant (CR 303.4f)', () => {
    const vault = readCard('Test Vault', 'Artifact', '{1}', "When ~ enters, exile target card from a graveyard.\n{0}: Target opponent draws a card. Put an Aura card exiled with ~ onto the battlefield under that player's control.");
    const aura = readCard('Test Aura', 'Enchantment — Aura', '{0}', 'Enchant creature you control\nEnchanted creature gets +1/+1.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[vault], []], graveyards: [[aura], []], battlefield: [[], [ox('Theirs')]] });
    t.cast(0, 'Test Vault', aimAt(['Test Aura']));
    t.activate(0, 'Test Vault', 1, aimAt([1]));
    expect([t.sc.find('Test Aura').zone, t.sc.find('Test Aura').attachedTo]).toStrictEqual(['battlefield', { obj: t.sc.id('Test Theirs') }]);
  });
});

describe('G74: a cumulative upkeep that is no mana', () => {
  const upkeep = (cost: string, creatures: number): PlayTable => {
    const rite = thing('Rite', 'Enchantment', '{0}: Pay the cumulative upkeep ' + cost + '.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[ox('Card A'), ox('Card B'), ox('Card C')], []], battlefield: [[placed(rite, { counters: { age: 1 } }), ...Array.from({ length: creatures }, (_x, i) => ox('Ox ' + i))], []] });
    t.activate(0, 'Test Rite', 0, both(say(true), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.min) } : undefined)));
    return t;
  };
  it('is paid once for each age counter (CR 702.24a)', () => {
    expect(onBoard(upkeep('sacrifice a creature', 3))).toStrictEqual(['Test Rite', 'Test Ox 2']);
    expect(upkeep('discard a card', 0).hand(0)).toHaveLength(1);
  });
  it('and not at all with too few', () => {
    expect(onBoard(upkeep('sacrifice a creature', 1))).toStrictEqual(['Test Ox 0']);
  });
});

describe('G74: a cumulative upkeep of something done once only', () => {
  it('is left to the players from the second time on, and nothing is taken for it', () => {
    const t = order('Draw a card.', { battlefield: [[placed(thing('Rite', 'Artifact', '{0}: Pay the cumulative upkeep {T}.'), { counters: { age: 1 } })], []] });
    t.activate(0, 'Test Rite', 0, say(true));
    expect(t.asked.flatMap((p) => (p.body.k === 'resolveByHand' ? [p.body.text] : []))).toStrictEqual(['Pay this 2 times, or not: {T}. If you do not: sacrifice Test Rite.']);
    expect([onBoard(t), t.sc.find('Test Rite').status.tapped]).toStrictEqual([['Test Rite'], false]);
  });
});

describe('G75: waterbending while a spell resolves', () => {
  it('taps whichever leaves the rest of the mana payable, however they are listed (CR 701.67a)', () => {
    const blue = being('Blue', 'Merfolk', '1/1', '{T}: Add {U}.');
    const green = placed(being('Green', 'Elf', '1/1', '{T}: Add {G}.'), { sick: true });
    for (const battlefield of [[[blue, green], []], [[green, blue], []]]) {
      const t = order('Draw a card. Then discard a card unless you waterbend {1}{U}.', { pools: ['', ''], battlefield }, say(true));
      expect([t.hand(0).length, t.sc.find('Test Green').status.tapped, t.sc.find('Test Blue').status.tapped]).toStrictEqual([1, true, true]);
    }
  });
});

describe('G76: a wheel into an empty library', () => {
  it('wins at once, before what follows (CR 614.1a, 104.2b)', () => {
    const sage = being('Sage', 'Wizard', '1/1', 'If you would draw a card while your library has no cards in it, you win the game instead.');
    const won = (words: string): number[] | undefined => order(words + ' You lose 50 life.', { hands: [[ox('Card')], []], libraries: [[], lands()], battlefield: [[sage], []] }).sc.state.result?.winners;
    expect([won('Draw a card.'), won('Each player discards all the cards in their hand, then draws that many cards.')]).toStrictEqual([[0], [0]]);
  });
});

describe('G77: one permanent chosen as the artifact and as the creature', () => {
  it('untaps once: a stun counter goes, and it stays tapped (CR 122.1d)', () => {
    const golem = placed(readCard('Test Golem', 'Artifact Creature — Golem', '{1}', 'Vigilance', '2/2'), { tapped: true, counters: { stun: 1 } });
    const t = order("Choose up to one target artifact, up to one target creature, and up to one target land. Untap the chosen permanents you control. Tap the chosen permanents you don't control.", { battlefield: [[golem], []] }, aimAt(['Test Golem'], ['Test Golem'], []));
    expect([countersOf(t, 'Test Golem', 'stun'), t.sc.find('Test Golem').status.tapped]).toStrictEqual([0, true]);
  });
});

describe('G78: three gifts, one after the other', () => {
  it('each is given before the next player is chosen (CR 608.2c)', () => {
    const words = 'Choose a player. They put two +1/+1 counters on a creature they control. Choose a second player to draw a card. Then choose a third player to create two Treasure tokens.';
    const seen: [number, number][] = [];
    const who = [1, 0, 2];
    const t = order(words, { players: 4, battlefield: [[], [ox('Ox')], [], []] }, (p, x) => {
      if (p.body.k !== 'choosePlayer') return undefined;
      seen.push([countersOf(x, 'Test Ox'), x.hand(0).length]);
      return { k: 'choosePlayer', seat: who[seen.length - 1] as number };
    });
    expect(seen).toStrictEqual([[0, 0], [2, 0], [2, 1]]);
    expect(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === 2)).toHaveLength(2);
  });
  it('with two players the third part does nothing', () => {
    const t = order('Choose a player. They put two +1/+1 counters on a creature they control. Choose a second player to draw a card. Then choose a third player to create two Treasure tokens.', { battlefield: [[ox('Ox')], []] });
    expect([countersOf(t, 'Test Ox'), t.hand(1).length, tokens(t)]).toStrictEqual([2, 1, []]);
  });
});

describe('G79: money, friends, or secrets', () => {
  it('money comes first, then friends, then secrets, whoever chose what (CR 608.2c)', () => {
    const words = 'Each opponent chooses money, friends, or secrets. For each player who chose money, you and that player each create a Treasure token. For each player who chose friends, you and that player each create a 1/1 green and white Citizen creature token. For each player who chose secrets, you and that player each draw a card.';
    // Seat 1 chooses secrets, seat 2 friends, seat 3 money.
    const t = order(words, { players: 4 }, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [3 - p.seat] } : undefined));
    const happened = t.sc.state.events.flatMap(({ e }) => (e.k === 'zone' && e.from === 'library' && e.to === 'hand' ? ['card'] : [])).length;
    expect([happened, tokens(t), [0, 1, 2, 3].map((s) => t.hand(s).length)]).toStrictEqual([2, ['Citizen', 'Citizen', 'Treasure', 'Treasure'], [1, 1, 0, 0]]);
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name)).toStrictEqual(['Treasure', 'Treasure', 'Citizen', 'Citizen']);
    // A card drawn after the Treasures is seen by what they brought: the last things to happen are the draws.
    const last = t.sc.state.objects[t.hand(0)[0] as string]?.timestamp ?? 0;
    expect(t.sc.state.zones.battlefield.every((id) => (t.sc.state.objects[id]?.timestamp ?? 0) < last)).toBe(true);
  });
});
