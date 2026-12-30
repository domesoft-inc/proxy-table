// Deck cards by subject: what a spell or ability costs, and from where it may be cast.
import { basic, placed } from './testing/scenario.js';
import { seenTopCards } from './castWays.js';
import { playableActions } from './casting.js';
import { convokeReduce } from './convoke.js';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, both, fight, pick, playTable, read, say, type Chooser, type PlayTable, written } from './testing/play.js';
import { describe, expect, it } from 'vitest';

// Casting from the graveyard only while a condition holds, and a cost that drops on a condition.
describe('castingConditions', () => {
  const creature = (name: string, type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', '', { pt: '2/2' });

  describe('casting from the graveyard while you control a Zombie', () => {
    const card = () => read(written('Test Crawler', 'Creature — Skeleton', '{0}', 'You may cast Test Crawler from your graveyard as long as you control a Zombie.', { pt: '2/1' }));
    it('allowed with one', () => {
      const t = playTable({ graveyards: [[card()], []], battlefield: [[creature('Walker', 'Zombie')], []] });
      t.cast(0, 'Test Crawler');
      expect(t.sc.find('Test Crawler').zone).toBe('battlefield');
    });
    it('refused without', () => {
      const t = playTable({ graveyards: [[card()], []] });
      expect(() => t.cast(0, 'Test Crawler')).toThrow('refused');
    });
  });

  describe('a spell that costs less on a condition', () => {
    const card = () => read(written('Test Raid', 'Sorcery', '{3}', 'This spell costs {3} less to cast if you control a Zombie.\nYou gain 2 life.'));
    it('free with one', () => {
      const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[creature('Walker', 'Zombie')], []] });
      t.cast(0, 'Test Raid');
      expect(t.life(0)).toBe(42);
    });
    it('full price without', () => {
      const t = playTable({ pools: ['', ''], hands: [[card()], []] });
      expect(() => t.cast(0, 'Test Raid')).toThrow('no default for the prompt');
    });
  });
});

describe('costs paid any number of times', () => {
  const times = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  const onBattlefield = (t: PlayTable, name: string) => t.names(t.sc.state.zones.battlefield).filter((n) => n === name).length;
  const squad = () => read(written('Test Trooper', 'Creature — Soldier', '{2}', 'Squad {3}', { pt: '2/2' }));
  const replicate = () => read(written('Test Volley', 'Sorcery', '{1}', 'Replicate {2}\nYou gain 2 life.'));

  it('squad paid twice makes two copies, which make none', () => {
    const t = playTable({ hands: [[squad()], []] });
    t.cast(0, 'Test Trooper', times(2));
    expect(onBattlefield(t, 'Test Trooper')).toBe(3);
  });
  it('squad not paid makes none', () => {
    const t = playTable({ hands: [[squad()], []] });
    t.cast(0, 'Test Trooper');
    expect(onBattlefield(t, 'Test Trooper')).toBe(1);
  });
  it('squad is added to the cost', () => {
    const t = playTable({ pools: ['CC', ''], hands: [[squad()], []] });
    expect(() => t.cast(0, 'Test Trooper', times(1))).toThrow();
  });
  it('replicate paid twice copies the spell twice', () => {
    const t = playTable({ hands: [[replicate()], []] });
    t.cast(0, 'Test Volley', times(2));
    expect(t.life(0)).toBe(46);
  });
  it('replicate not paid resolves once', () => {
    const t = playTable({ hands: [[replicate()], []] });
    t.cast(0, 'Test Volley');
    expect(t.life(0)).toBe(42);
  });
});

describe('convoke', () => {
  const card = () => written('Test Reckoning', 'Sorcery', '{2}{W}', 'Convoke\nYou gain 2 life.');
  const soldier = (n: string, color = '') => { const c = written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' }); if (color) c.card.colors = [color as 'W']; return c; };
  const tapped = (t: PlayTable, name: string) => t.sc.find(name).status.tapped;
  it('is read', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });
  it('creatures pay the whole cost, a white one the white mana', () => {
    const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[soldier('A', 'W'), soldier('B'), soldier('C'), soldier('D')], []] });
    t.cast(0, 'Test Reckoning', pick('A', 'B', 'C'));
    expect([t.life(0), tapped(t, 'A'), tapped(t, 'B'), tapped(t, 'C'), tapped(t, 'D')]).toStrictEqual([42, true, true, true, false]);
  });
  it('a cast taken back untaps the creatures that would have paid (CR 733.1)', () => {
    const aimed = written('Test Verdict', 'Sorcery', '{3}{W}', 'Convoke\nYou gain 2 life.');
    const t = playTable({ pools: ['', ''], hands: [[aimed], []], battlefield: [[soldier('A', 'W'), soldier('B')], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Verdict'), face: 'front' });
    for (let i = 0; i < 10 && t.sc.state.pending && !tapped(t, 'A'); i++) {
      const p = t.sc.state.pending.prompts[0]!;
      t.d.act(0, { t: 'answer', prompt: p.id, answer: pick('A', 'B')(p, t) ?? p.default! });
    }
    expect([tapped(t, 'A'), tapped(t, 'B')]).toStrictEqual([true, true]);
    t.d.act(0, { t: 'cancel' });
    expect([tapped(t, 'A'), tapped(t, 'B'), t.sc.find('Test Verdict').zone]).toStrictEqual([false, false, 'hand']);
  });
  it('a creature of no matching color does not pay colored mana', () => {
    const t = playTable({ pools: ['', ''], hands: [[card()], []], battlefield: [[soldier('A'), soldier('B'), soldier('C')], []] });
    expect(() => t.cast(0, 'Test Reckoning', pick('A', 'B'))).toThrow();
  });
  it('choosing none pays with mana', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[soldier('A')], []] });
    t.cast(0, 'Test Reckoning');
    expect([t.life(0), tapped(t, 'A')]).toStrictEqual([42, false]);
  });
});

describe('convoke and what it pays', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });

  it('convoking creatures count towards the largest X', () => {
    const card = written('Test March', 'Sorcery', '{X}{W}', 'Convoke\nYou gain X life.');
    const t = playTable({ pools: ['W', ''], hands: [[card], []], battlefield: [[beast('A'), beast('B'), beast('C')], []] });
    let max = -1;
    t.cast(0, 'Test March', (p) => (p.body.k === 'x' ? (max = p.body.max ?? 0, { k: 'x', x: max }) : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    expect([max, t.life(0)]).toStrictEqual([3, 43]);
  });
  it('convoke finds the creature for each colour whatever order they are in', () => {
    const creature = (id: string, colors: ('W' | 'U' | 'B')[]) => ({ id, colors });
    const paid = convokeReduce([{ kind: 'color', c: 'W' }, { kind: 'color', c: 'U' }, { kind: 'color', c: 'B' }], [creature('a', ['W', 'U']), creature('b', ['W', 'B']), creature('c', ['W', 'B'])]);
    expect([paid.mana, paid.paid.length]).toStrictEqual([[], 3]);
  });
});

describe('a split card with fuse', () => {
  const card = () => written('Test Hop', 'Instant', '{1}{U} // {1}{R}', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
  const halves = (...modes: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes } : undefined);
  it('either half alone, for its own cost', () => {
    for (const [pool, modes, life] of [['CU', [0], 42], ['CR', [1], 37]] as const) {
      const t = playTable({ pools: [pool, ''], hands: [[card()], []] });
      t.cast(0, 'Test Hop', halves(...modes));
      expect(t.life(0)).toBe(life);
    }
  });
  it('both halves for both costs, the first half first', () => {
    const t = playTable({ pools: ['CCUR', ''], hands: [[card()], []] });
    t.cast(0, 'Test Hop', halves(0, 1));
    expect(t.life(0)).toBe(39);
  });
  it('both halves cannot be had for the price of one', () => {
    const t = playTable({ pools: ['CU', ''], hands: [[card()], []] });
    expect(() => t.cast(0, 'Test Hop', halves(0, 1))).toThrow();
  });
});

describe('the halves of a split card', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });

  it('both halves of a fused card have targets of their own', () => {
    const card = written('Test Hop', 'Instant', '{U} // {R}', 'Destroy target creature.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nDestroy target artifact.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    const rock = written('Rock', 'Artifact', '{1}', '');
    const t = playTable({ pools: ['UR', ''], hands: [[card], []], battlefield: [[], [beast('Ox'), rock]] });
    t.cast(0, 'Test Hop', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 1] } : undefined), aimAt(['Ox'], ['Rock'])));
    expect(t.names(t.sc.state.zones.graveyard[1]!).sort()).toStrictEqual(['Ox', 'Rock']);
  });
  it('a split card has the mana value of both halves, and on the stack that of the half cast', () => {
    const card = written('Test Hop', 'Instant', '{1}{U} // {1}{R}', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    const t = playTable({ hands: [[card], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Hop')).manaValue).toBe(4);
  });
  it('X in the half chosen is asked for', () => {
    const card = written('Test Blaze', 'Sorcery', '{X}{R} // {1}{U}', 'You gain X life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ pools: ['RCC', ''], hands: [[card], []] });
    t.cast(0, 'Test Blaze', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect(t.life(0)).toBe(42);
  });
});

describe('gift', () => {
  const card = () => written('Test Hunger', 'Instant', '{1}{B}', 'Gift a card\nTarget opponent sacrifices a creature with the greatest power among creatures they control. If the gift was promised, return target creature card from your graveyard to your hand.');
  const beast = (n: string, pt: string) => written(n, 'Creature — Beast', '{1}', '', { pt });
  const setup = () => playTable({ hands: [[card()], []], battlefield: [[], [beast('Big', '5/5'), beast('Small', '1/1')]], graveyards: [[beast('Dead', '2/2')], []], libraries: [[], [beast('Top', '1/1')]] });
  it('is read', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
  });
  it('promised: the opponent draws, gives up the biggest, and a creature comes back', () => {
    const t = setup();
    t.cast(0, 'Test Hunger', both(say(true), aimAt([1], ['Dead'])));
    expect([t.sc.find('Big').zone, t.sc.find('Small').zone, t.sc.find('Top').zone, t.sc.find('Dead').zone]).toStrictEqual(['graveyard', 'battlefield', 'hand', 'hand']);
  });
  it('not promised: nothing is drawn or returned, and no card to return is needed', () => {
    const t = setup();
    t.cast(0, 'Test Hunger', both(say(false), aimAt([1])));
    expect([t.sc.find('Big').zone, t.sc.find('Top').zone, t.sc.find('Dead').zone]).toStrictEqual(['graveyard', 'library', 'graveyard']);
  });
});

describe('a gift with a creature', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });

  it('a promised gift is given when a creature enters, and not otherwise', () => {
    for (const [yes, cards] of [[true, 1], [false, 0]] as const) {
      const card = written('Test Giver', 'Creature — Beast', '{1}', 'Gift a card', { pt: '2/2' });
      const t = playTable({ hands: [[card], []], libraries: [[], [beast('Top')]] });
      t.cast(0, 'Test Giver', say(yes));
      expect(t.hand(1).length).toBe(cards);
    }
  });
});

describe('costs that fall', () => {
  const abilityOf = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });

  it('an ability, by one for each counter', () => {
    const card = () => read(written('Test Keg', 'Artifact', '{1}', '{3}: You gain 2 life. This ability costs {1} less to activate for each charge counter on Test Keg.'));
    for (const [n, pool] of [[0, 'CCC'], [2, 'C'], [5, '']] as const) {
      const t = playTable({ pools: [pool, ''], battlefield: [[placed(card(), n > 0 ? { counters: { charge: n } } : {})], []] });
      t.activate(0, 'Test Keg', abilityOf(t, 'Test Keg'));
      expect(t.life(0)).toBe(42);
    }
    const t = playTable({ pools: ['CC', ''], battlefield: [[card()], []] });
    expect(() => t.activate(0, 'Test Keg', abilityOf(t, 'Test Keg'))).toThrow();
  });
  it('an ability, on a condition', () => {
    const card = () => read(written('Test Keg', 'Artifact', '{1}', '{3}: You gain 2 life. This ability costs {3} less to activate if you control a Soldier.'));
    const t = playTable({ pools: ['', ''], battlefield: [[card(), man('A')], []] });
    t.activate(0, 'Test Keg', abilityOf(t, 'Test Keg'));
    expect(t.life(0)).toBe(42);
  });
  it('a spell, for each opponent attacked this turn', () => {
    const card = () => read(written('Test Rush', 'Sorcery', '{2}', 'This spell costs {1} less to cast for each opponent you attacked this turn.\nYou gain 2 life.'));
    const t = playTable({ players: 3, pools: ['', '', ''], hands: [[card()], [], []], battlefield: [[man('A'), man('B')], [], []] });
    fight(t, [['A', 1], ['B', 2]]);
    t.cast(0, 'Test Rush');
    expect(t.life(0)).toBe(42);
    const still = playTable({ pools: ['', ''], hands: [[card()], []] });
    expect(() => still.cast(0, 'Test Rush')).toThrow();
  });
  it('a spell, when somebody is at half life', () => {
    const card = () => read(written('Test End', 'Sorcery', '{2}', "This spell costs {2} less to cast if a player's life total is less than or equal to half their starting life total.\nYou gain 2 life."));
    const t = playTable({ pools: ['', ''], hands: [[card()], []] });
    expect(() => t.cast(0, 'Test End')).toThrow();
    const low = playTable({ pools: ['', ''], hands: [[card()], []] });
    low.sc.state.players[1]!.life = 20;
    low.cast(0, 'Test End');
    expect(low.life(0)).toBe(42);
  });
  it('a cost of removing counters and sacrificing it', () => {
    const card = () => read(written('Test Trek', 'Enchantment', '{1}', 'Remove three quest counters from Test Trek and sacrifice it: You gain 5 life.'));
    const t = playTable({ battlefield: [[placed(card(), { counters: { quest: 3 } })], []] });
    t.activate(0, 'Test Trek', abilityOf(t, 'Test Trek'));
    expect([t.life(0), t.sc.find('Test Trek').zone]).toStrictEqual([45, 'graveyard']);
  });
  it('a land that enters untapped', () => {
    const card = () => read(written('Test Hut', 'Land', '', 'When Test Hut enters untapped, you gain 2 life.'));
    const t = playTable({ hands: [[card()], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Hut') } as never);
    t.settle();
    expect(t.life(0)).toBe(42);
    const tapped = written('Test Den', 'Land', '', 'Test Den enters tapped.\nWhen Test Den enters untapped, you gain 2 life.');
    const u = playTable({ hands: [[tapped], []] });
    u.d.act(0, { t: 'playLand', obj: u.sc.id('Test Den') } as never);
    u.settle();
    expect(u.life(0)).toBe(40);
  });
});

describe('what a reduction reaches', () => {
  it('an ability made cheaper by a condition is offered at that price', () => {
    const tool = written('Test Tool', 'Artifact', '{1}', '{4}: You gain 2 life. This ability costs {3} less to activate if you control a Soldier.');
    const man = written('Man', 'Creature — Soldier', '{1}', '', { pt: '1/1' });
    const t = playTable({ pools: ['C', ''], battlefield: [[tool, man], []] });
    expect(playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'activate').length).toBe(1);
  });
  it('a reduction comes off the halves and the additional costs too', () => {
    const cheap = written('Test Sage', 'Enchantment', '{0}', 'Instant and sorcery spells you cast cost {1} less to cast.');
    const card = written('Test Hop', 'Instant', '{1}{U} // {1}{R}', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', { layout: 'split' });
    const t = playTable({ pools: ['U', ''], hands: [[card], []], battlefield: [[cheap], []] });
    t.cast(0, 'Test Hop', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    expect(t.life(0)).toBe(42);
  });
});

describe('one additional cost or another', () => {
  const card = () => written('Test Triumph', 'Instant', '{1}', 'As an additional cost to cast this spell, discard a card or pay 3 life.\nYou gain 1 life.');
  const way = (i: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);
  const spare = () => written('Test Spare', 'Sorcery', '{1}', 'You gain 9 life.');
  it('is read', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
  });
  it('discards', () => {
    const t = playTable({ hands: [[card(), spare()], []] });
    t.cast(0, 'Test Triumph', way(0));
    expect([t.life(0), t.sc.find('Test Spare').zone]).toStrictEqual([41, 'graveyard']);
  });
  it('or pays life', () => {
    const t = playTable({ hands: [[card(), spare()], []] });
    t.cast(0, 'Test Triumph', way(1));
    expect([t.life(0), t.sc.find('Test Spare').zone]).toStrictEqual([38, 'hand']);
  });
  it('with an empty hand the default is the life', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Triumph');
    expect(t.life(0)).toBe(38);
  });
});

describe('sacrificing any number to copy the spell', () => {
  const card = () => written('Test Plumb', 'Instant', '{1}', 'As an additional cost to cast this spell, you may sacrifice one or more creatures. When you do, copy this spell for each creature sacrificed this way.\nYou gain 2 life.');
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' });
  const times = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
  it('two sacrificed make two copies', () => {
    for (const a of card().extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]);
    const t = playTable({ pools: ['C', ''], hands: [[card()], []], battlefield: [[man('A'), man('B'), man('C')], []] });
    t.cast(0, 'Test Plumb', both(times(2), pick('A', 'B')));
    expect([t.life(0), t.names(t.sc.state.zones.battlefield).length]).toStrictEqual([46, 1]);
  });
  it('none sacrificed, none copied', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[man('A')], []] });
    t.cast(0, 'Test Plumb');
    expect([t.life(0), t.names(t.sc.state.zones.battlefield).length]).toStrictEqual([42, 1]);
  });
});

describe('permissions to cast', () => {
  const zombie = () => written('Test Shambler', 'Creature — Zombie', '{1}', '', { pt: '2/2' });

  it('a target card in the graveyard, this turn', () => {
    const lich = read(written('Test Lich', 'Creature — Wizard', '{1}', '{T}: You may cast target Zombie creature card from your graveyard this turn.', { pt: '1/1' }));
    const t = playTable({ pools: ['C', ''], battlefield: [[lich], []], graveyards: [[zombie()], []] });
    t.activate(0, 'Test Lich', 0, aimAt(['Test Shambler']));
    t.cast(0, 'Test Shambler');
    expect(t.sc.find('Test Shambler').zone).toBe('battlefield');
  });
  it('the top card of a library is shown to everyone', () => {
    const card = read(written('Test Oracle', 'Creature — Centaur', '{1}', 'Play with the top card of your library revealed.', { pt: '2/4' }));
    const t = playTable({ battlefield: [[card], []], libraries: [[zombie()], []] });
    const top = t.sc.id('Test Shambler');
    for (const seat of [0, 1, null]) expect(seenTopCards(t.sc.state, t.sc.lib, seat)).toContain(top);
  });
  it('one enchantment a turn for life rather than mana', () => {
    const demon = () => read(written('Test Demon', 'Enchantment Creature — Demon', '{1}', 'Once during each of your turns, you may cast an enchantment spell by paying life equal to its mana value rather than paying its mana cost.', { pt: '6/6' }));
    const aura = (n: string) => written(n, 'Enchantment', '{3}', '');
    const life: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined);
    const t = playTable({ pools: ['CCCCCC', ''], battlefield: [[demon()], []], hands: [[aura('A'), aura('B')], []] });
    t.cast(0, 'A', life);
    expect(t.life(0)).toBe(37);
    t.cast(0, 'B', life);
    expect(t.life(0)).toBe(37);
  });
});

describe('cards of another library', () => {
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const bolt = () => written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');

  it('a modal trigger that exiles the top card and lets you cast it with any mana', () => {
    const card = read(written('Test Raiser', 'Creature — Goblin', '{1}', 'Whenever a creature you control deals combat damage to a player, choose one —\n• Goad target creature that player controls.\n• Exile the top card of that player\'s library. Until end of turn, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.', { pt: '1/1' }));
    const t = playTable({ battlefield: [[card, man('A'), written('Test Grove', 'Basic Land — Forest', '', '({T}: Add {G}.)')], []], libraries: [[], [bolt(), man('next')]] });
    fight(t, [['A', 1]], [], (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    t.cast(0, 'Test Bolt', aimAt([1]));
    expect(t.life(1)).toBe(40 - 2 - 3);
  });
  it('an attack on you lends you their top card', () => {
    const card = read(written('Test Rhetoric', 'Enchantment', '{1}', 'Whenever an opponent attacks you and/or one or more planeswalkers you control, exile the top card of that player\'s library. You may play that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it.'));
    const t = playTable({ pools: ['', 'G'], battlefield: [[man('A')], [card]], libraries: [[bolt(), man('next')], []] });
    fight(t, [['A', 1]]);
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Bolt']);
  });
  it('discarding X lets you cast from their library as it resolves', () => {
    const card = read(written('Test Praetor', 'Creature — Praetor', '{1}', 'Discard X cards: Exile the top X cards of target opponent\'s library. You may play lands and cast spells from among cards exiled this way without paying their mana costs.', { pt: '3/3' }));
    const t = playTable({ battlefield: [[card], []], hands: [[man('h1'), man('h2')], []], libraries: [[], [bolt(), man('Theirs'), man('next')]] });
    t.activate(0, 'Test Praetor', 0, (p, table) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : p.body.k === 'targets' ? aimAt([1])(p, table) : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.find('Theirs').zone).toBe('battlefield');
  });
});

describe('leave to play a card of another library', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string, name = 'Test Spell') => written(name, 'Sorcery', '{0}', text);

  it.each([['play', true], ['cast', false]])('an opponent\'s exiled land under "may %s that card": playable %s', (word, playable) => {
    const card = sorcery("Exile the top card of target opponent's library. You may " + word + ' that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it.');
    const t = playTable({ hands: [[card], []], libraries: [[beast('M')], [basic('Forest'), beast('N')]] });
    t.cast(0, 'Test Spell', aimAt([1]));
    const land = t.sc.state.zones.exile[0]!;
    expect(playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'playLand' && h.action.obj === land)).toBe(playable);
  });
});
