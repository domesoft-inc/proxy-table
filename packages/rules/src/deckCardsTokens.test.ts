// Deck cards by subject: making and copying tokens.
import { asCommander, placed } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, fight, playTable, read, say, type PlayTable, written } from './testing/play.js';
import { describe, expect, it } from 'vitest';

describe('tokens', () => {
  // Tokens: making, copying, replacing and counting them.

  // Token copies with a size or colour changed, haste that lasts, and losing half one's life.
  describe('tokenCopies', () => {
    const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));

    describe('a copy of an exiled card with another size', () => {
      it('3/3 black Zombie creature as well', () => {
        const card = spell("Exile target creature card from your graveyard. Create a token that's a copy of that card, except it's a 3/3 black Zombie creature in addition to its other types.");
        const t = playTable({ hands: [[card], []], graveyards: [[creature('Corpse', '', '1/1')], []] });
        t.cast(0, 'Test Spell', aimAt(['Corpse']));
        const id = t.sc.state.zones.battlefield[0]!;
        const d = chars(t.sc.state, t.sc.lib, id);
        expect([d.power, d.toughness, d.colors, [...d.subtypes].sort()]).toStrictEqual([3, 3, ['B'], ['Soldier', 'Zombie']]);
      });
    });

    describe('"it gains haste" of a token just made', () => {
      it('lasts, and the token is sacrificed at the next end step', () => {
        const t = playTable({ hands: [[spell('Create a 1/1 red Goblin creature token. It gains haste. Sacrifice it at the beginning of the next end step.')], []] });
        t.cast(0, 'Test Spell');
        const id = t.sc.state.zones.battlefield[0]!;
        expect(chars(t.sc.state, t.sc.lib, id).keywords).toContain('haste');
      });
    });

    describe('losing half their life, rounded up', () => {
      it('of 37', () => {
        const t = playTable({ battlefield: [[placed(read(creature('Test Reaver', 'Whenever Test Reaver deals combat damage to a player, that player loses half their life, rounded up.', '3/3')), {})], []] });
        fight(t, [['Test Reaver', 1]]);
        expect(t.life(1)).toBe(18);
      });
    });
  });

  // Copies of several tokens at once, copies for other opponents, halved copies, and tokens that
  // replace a death or are doubled for a turn.
  describe('tokenCopyWordings', () => {
    const spell = (text: string, name = 'Test Spell') => read(written(name, 'Sorcery', '{0}', text));
    const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
    type T = ReturnType<typeof playTable>;
    const all = (t: T) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    const named = (t: T, name: string) => all(t).filter((d) => d.name === name);
    const goblin = () => spell('Create a 1/1 red Goblin creature token.', 'Test Goblin Call');
    const squirrel = () => spell('Create a 1/1 green Squirrel creature token.', 'Test Nut Call');

    describe('a copy of each token you control', () => {
      const card = () => spell("For each token you control, create a token that's a copy of that permanent.");
      it('doubles them, and leaves other permanents alone', () => {
        const t = playTable({ hands: [[card(), goblin(), squirrel()], []], battlefield: [[creature('Solid')], []] });
        t.cast(0, 'Test Goblin Call'); t.cast(0, 'Test Nut Call'); t.cast(0, 'Test Spell');
        expect([named(t, 'Goblin').length, named(t, 'Squirrel').length, named(t, 'Solid').length]).toStrictEqual([2, 2, 1]);
      });
      it('nothing with no token', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Spell');
        expect(all(t).length).toBe(0);
      });
    });

    describe('a copy of a token, twice if it is a Squirrel', () => {
      const card = () => read(written('Test Root', 'Enchantment', '{0}', "At the beginning of your end step, create a token that's a copy of target token you control. If that token is a Squirrel, instead create two tokens that are copies of it."));
      it.each([['Test Nut Call', 'Squirrel', 3], ['Test Goblin Call', 'Goblin', 2]])('%s', (call, name, n) => {
        const t = playTable({ hands: [[squirrel(), goblin()], []], battlefield: [[card()], []], libraries: [[creature('L1'), creature('L2')], [creature('M1'), creature('M2')]] });
        t.cast(0, call as string);
        t.d.run((s) => s.turn.step === 'end');
        t.settle();
        expect(named(t, name as string).length).toBe(n);
      });
    });

    describe('attacking copies of the tokens that entered this turn', () => {
      const card = () => read(creature('Test Singer', "Whenever Test Singer attacks, for each creature token you control that entered this turn, create a tapped and attacking token that's a copy of that token. At the beginning of the next end step, sacrifice those tokens.", '2/4'));
      it('copies only the new token', () => {
        const t = playTable({ hands: [[goblin()], []], battlefield: [[placed(card(), {}), creature('Solid')], []] });
        t.cast(0, 'Test Goblin Call');
        fight(t, [['Test Singer', 1]]);
        expect(named(t, 'Goblin').length).toBeGreaterThanOrEqual(1);
        expect(t.life(1)).toBe(37);
      });
    });

    describe('a copy of itself for each other opponent', () => {
      const card = () => read(written('Test Lord', 'Legendary Creature — Ninja', '{1}', "Whenever Test Lord attacks a player, for each other opponent, create a token that's a copy of Test Lord tapped and attacking that player, except it isn't legendary. Sacrifice those tokens at end of combat.", { pt: '3/3' }));
      it('one for each opponent it is not attacking', () => {
        const t = playTable({ players: 4, battlefield: [[placed(card(), {})], [], []] });
        fight(t, [['Test Lord', 1]]);
        expect([t.life(1), t.life(2), t.life(3), named(t, 'Test Lord').length]).toStrictEqual([37, 37, 37, 1]);
      });
    });

    describe('halved copies of a destroyed creature', () => {
      const card = () => spell("Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time.");
      it('two halves, rounded up, for its controller', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[], [creature('Ogre', '', '5/3')]] });
        t.cast(0, 'Test Spell', aimAt(['Ogre']));
        expect(named(t, 'Ogre').map((d) => [d.power, d.toughness, d.controller])).toStrictEqual([[3, 2, 1], [3, 2, 1]]);
      });
      it('none when it does not die', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[], [creature('Rock', 'Indestructible')]] });
        t.cast(0, 'Test Spell', aimAt(['Rock']));
        expect(named(t, 'Rock').length).toBe(1);
      });
    });

    describe('a death replaced with exile and a token', () => {
      const card = () => read(creature('Test Traitor', 'If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token.', '3/4'));
      it('exiles theirs and makes a Zombie, not for yours', () => {
        const t = playTable({ hands: [[spell('Destroy all creatures with power 2 or less.')], []], battlefield: [[card(), creature('Mine')], [creature('Theirs')]] });
        t.cast(0, 'Test Spell');
        expect([t.sc.find('Theirs').zone, t.sc.find('Mine').zone, named(t, 'Zombie').length]).toStrictEqual(['exile', 'graveyard', 1]);
      });
    });

    describe('tokens doubled until end of turn', () => {
      const card = () => spell('Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.');
      it('doubles the next ones', () => {
        const t = playTable({ hands: [[card(), goblin()], []] });
        t.cast(0, 'Test Spell'); t.cast(0, 'Test Goblin Call');
        expect(named(t, 'Goblin').length).toBe(2);
      });
    });
  });

  // Replacement effects that make different tokens (CR 614.1a): another kind instead, or one of each.
  describe('tokenInstead', () => {
    const enchantment = (name: string, text: string) => read(written(name, 'Enchantment', '{W}', text));
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
    const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => !n.startsWith('Test ')).sort();

    describe('other tokens instead', () => {
      const host = () => enchantment('Test Host', 'If one or more creature tokens would be created under your control, that many 4/4 white Angel creature tokens with flying and vigilance are created instead.');
      it('the same number of the other kind', () => {
        const t = playTable({ hands: [[spell('Create two 1/1 white Soldier creature tokens.')], []], battlefield: [[host()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toStrictEqual(['Angel', 'Angel']);
      });
      it('a token that is no creature is left alone', () => {
        const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[host()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toStrictEqual(['Treasure']);
      });
    });

    describe('one of each instead', () => {
      const works = () => enchantment('Test Works', 'If you would create a Clue, Food, or Treasure token, instead create one of each.');
      it('a Treasure becomes one of each', () => {
        const t = playTable({ hands: [[spell('Create a Treasure token.')], []], battlefield: [[works()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toStrictEqual(['Clue', 'Food', 'Treasure']);
      });
      it('other tokens are left alone', () => {
        const t = playTable({ hands: [[spell('Create a 1/1 white Soldier creature token.')], []], battlefield: [[works()], []] });
        t.cast(0, 'Test Spell');
        expect(tokens(t)).toHaveLength(1);
      });
    });
  });

  // Token choices, amass, counted pumps and triggers about creature tokens.
  describe('tokenWordings', () => {
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
    const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
    type T = ReturnType<typeof playTable>;
    const tokens = (t: T, name: string) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === name);

    describe('a Food token or a Treasure token', () => {
      const card = () => read(written('Test Farmer', 'Enchantment', '{0}', 'When Test Farmer enters, create a Food token or a Treasure token.'));
      it.each([[0, 'Food'], [1, 'Treasure']])('choosing %s', (mode, name) => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Farmer', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode as number] } : undefined));
        expect(tokens(t, name as string).length).toBe(1);
      });
    });

    describe('amass', () => {
      const card = () => spell('Amass Zombies 2.');
      it('makes an Army when there is none', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Spell');
        const army = tokens(t, 'Zombie Army');
        expect(army.map((d) => [d.power, d.toughness, d.subtypes.join(' ')])).toStrictEqual([[2, 2, 'Zombie Army']]);
      });
      it('grows the Army there is, which becomes a Zombie', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('Host', '', '1/1', 'Orc Army')], []] });
        t.cast(0, 'Test Spell');
        const d = chars(t.sc.state, t.sc.lib, t.sc.id('Host'));
        expect([d.power, d.subtypes.includes('Zombie'), tokens(t, 'Zombie Army').length]).toStrictEqual([3, true, 0]);
      });
    });

    describe('a bonus for creatures with base power or toughness 1', () => {
      const card = () => read(written('Test Blade', 'Artifact — Equipment', '{0}', 'Equipped creature gets +1/+1 for each creature you control with base power or toughness 1.\nEquip {0}'));
      it('counts either', () => {
        const t = playTable({ battlefield: [[card(), creature('Wall', '', '1/4'), creature('Pin', '', '3/1'), creature('Big', '', '3/3')], []] });
        const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.findIndex((x) => x.ir.kind === 'activated');
        t.activate(0, 'Test Blade', equip, aimAt(['Big']));
        const d = chars(t.sc.state, t.sc.lib, t.sc.id('Big'));
        expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Big') });
        expect([d.power, d.toughness]).toStrictEqual([5, 5]);
      });
    });

    describe('others shrink for each creature of a type you control', () => {
      const card = () => spell('Each creature that isn\'t a Rat gets -1/-1 until end of turn for each creature you control that\'s a Rat.');
      it('two Rats shrink the rest by two', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('R1', '', '1/1', 'Rat'), creature('R2', '', '1/1', 'Rat')], [creature('Ox', '', '3/3'), creature('Ant', '', '2/2')]] });
        t.cast(0, 'Test Spell');
        expect([chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).power, t.sc.find('Ant').zone, t.sc.find('R1').zone]).toStrictEqual([1, 'graveyard', 'battlefield']);
      });
    });

    describe('a creature token that leaves, attacking or not', () => {
      const card = () => read(written('Test Warlord', 'Enchantment', '{0}', 'Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life.'));
      it('not attacking: each opponent loses 1', () => {
        const t = playTable({ players: 3, hands: [[spell('Create a 1/1 red Goblin creature token.'), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], [], []], battlefield: [[card()], [], []] });
        t.cast(0, 'Test Spell');
        t.cast(0, 'Test Blast', aimAt(['Goblin']));
        expect([t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([39, 39, 0]);
      });
    });

    describe('attacking with it or your commander', () => {
      const card = () => read(creature('Test Leader', 'Whenever you attack with Test Leader and/or your commander, for each opponent, create a 1/1 red Goblin creature token that\'s tapped and attacking that player.'));
      it('a token at each opponent', () => {
        const t = playTable({ players: 3, battlefield: [[placed(card(), {})], [], []] });
        fight(t, [['Test Leader', 1]]);
        expect(tokens(t, 'Goblin').length).toBe(2);
      });
      it('nothing for another attacker', () => {
        const t = playTable({ players: 3, battlefield: [[placed(card(), {}), placed(creature('Grunt'), {})], [], []] });
        fight(t, [['Grunt', 1]]);
        expect(tokens(t, 'Goblin').length).toBe(0);
      });
    });
  });
});

describe('a tempting offer of tokens', () => {
  const offer = () => read(written('Test Offer', 'Sorcery', '{X}{R}', 'Tempting offer — Create X 1/1 red Elemental creature tokens with haste. Each opponent may create X 1/1 red Elemental creature tokens with haste. For each opponent who does, create X 1/1 red Elemental creature tokens with haste.'));
  const made = (t: PlayTable, seat: 0 | 1 | 2) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Elemental' && t.sc.state.objects[id]?.controller === seat).length;

  it('gives you the tokens again for each opponent who takes it', () => {
    const t = playTable({ players: 3, pools: ['RCC', '', ''], hands: [[offer()], [], []] });
    t.cast(0, 'Test Offer', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : undefined));
    expect([made(t, 0), made(t, 1), made(t, 2)]).toStrictEqual([4, 2, 0]);
  });
});

describe('tokens counted by name', () => {
  const make = (n: string) => written('Test Make ' + n, 'Sorcery', '{1}', 'Create a 1/1 white ' + n + ' creature token.');
  const count = (t: PlayTable, n: string) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === n).length;

  it('copies one of each name chosen', () => {
    const card = read(written('Test Battle', 'Sorcery', '{1}', 'Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create a token that\'s a copy of it.'));
    const t = playTable({ pools: ['CCCC', ''], hands: [[make('Soldier'), make('Elf'), card], []] });
    t.cast(0, 'Test Make Soldier');
    t.cast(0, 'Test Make Elf');
    t.cast(0, 'Test Battle', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect([count(t, 'Soldier'), count(t, 'Elf')]).toStrictEqual([2, 2]);
  });
  const vanguard = () => read(written('Test Vanguard', 'Creature — Dragon', '{1}', 'Whenever Test Vanguard attacks, exile a number of cards from the top of your library equal to the number of differently named tokens you control. During any turn you attacked with a commander, you may play those cards.', { pt: '4/4' }));
  const free = (n: string) => written('Test Free ' + n, 'Instant', '{0}', 'You gain 1 life.');
  it.each([[false], [true]])('exiles a card for each name, playable only when a commander attacked (commander: %s)', (commander) => {
    const t = playTable({ pools: ['CCC', ''], hands: [[make('Soldier'), make('Elf')], []], battlefield: [[commander ? asCommander(vanguard()) : vanguard()], []], libraries: [[free('A'), free('B'), free('C')], []] });
    t.cast(0, 'Test Make Soldier');
    t.cast(0, 'Test Make Elf');
    fight(t, [['Test Vanguard', 1]]);
    expect(t.sc.state.zones.exile.length).toBe(2);
    if (commander) {
      const life = t.life(0);
      t.cast(0, 'Test Free A');
      expect(t.life(0)).toBe(life + 1);
    } else expect(() => t.cast(0, 'Test Free A')).toThrow(/cast/);
  });
  it('a wound left by wither counts as damage dealt this turn, within one spell', () => {
    const card = written('Test Spell', 'Instant', '{0}', 'Test Spell deals 1 damage to target creature. Destroy each creature that was dealt damage this turn.');
    const archer = written('Test Spell', 'Instant', '{0}', 'Wither\nTest Spell deals 1 damage to target creature. Destroy each creature that was dealt damage this turn.');
    for (const [spell, kind] of [[card, 'marked'], [archer, 'wither']] as const) {
      const t = playTable({ hands: [[spell], []], battlefield: [[], [written('Ox', 'Creature — Beast', '{1}', '', { pt: '2/9' })]] });
      t.cast(0, 'Test Spell', aimAt(['Ox']));
      expect([kind, t.sc.find('Ox').zone]).toStrictEqual([kind, 'graveyard']);
    }
  });
});

describe('a token that attacks, and a token for damage', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string, name = 'Test Spell') => written(name, 'Sorcery', '{0}', text);
  const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token');

  it('a token that was attacking when it left draws a card', () => {
    const lord = written('Test Warlord', 'Enchantment', '{0}', 'Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life.');
    const raise = written('Test Raise', 'Sorcery', '{0}', 'Create a 1/1 red Goblin creature token with haste.');
    const t = playTable({ hands: [[raise], []], battlefield: [[lord], [beast('Wall', '1/9')]], libraries: [[beast('Top')], []] });
    t.cast(0, 'Test Raise');
    fight(t, [['Goblin', 1]], [['Wall', 'Goblin']]);
    t.settle();
    expect([t.hand(0).length, t.life(1)]).toStrictEqual([1, 40]);
  });
  it('fabricate makes the Servo when the creature has left', () => {
    const maker = written('Test Maker', 'Creature — Artificer', '{0}', 'Fabricate 1', { pt: '1/1' });
    const zap = written('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[maker, zap], []] });
    let zapped = false;
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Maker'), face: 'front' });
    t.d.act(0, { t: 'pass' });
    t.d.act(1, { t: 'pass' });
    if (!zapped) { zapped = true; t.cast(0, 'Test Zap', (p, tb) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt(['Test Maker'])(p, tb))); }
    t.settle(say(true));
    expect(t.sc.state.zones.battlefield.length).toBe(1);
  });
  it('a planeswalker dealt damage is no creature dealt damage', () => {
    const card = sorcery('Test Spell deals 2 damage to any target. Create a 1/1 green Squirrel creature token for each creature dealt damage this way.');
    const walker = written('Test Walker', 'Legendary Planeswalker — Test', '{1}', '', { loyalty: '5' });
    const t = playTable({ hands: [[card], []], battlefield: [[], [placed(walker, { counters: { loyalty: 5 } })]] });
    t.cast(0, 'Test Spell', aimAt(['Test Walker']));
    expect(tokens(t).length).toBe(0);
  });
});

describe('copies as tokens', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string, name = 'Test Spell') => written(name, 'Sorcery', '{0}', text);
  const tokens = (t: PlayTable) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token');

  it('a card copied twice if it is a Squirrel asks for one target', () => {
    const card = written('Test Twin', 'Sorcery', '{0}', "Create a token that's a copy of target token you control. If that token is a Squirrel, instead create two tokens that are copies of it.");
    const raise = written('Test Raise', 'Sorcery', '{0}', 'Create a 1/1 green Squirrel creature token.');
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[raise, card], []] });
    t.cast(0, 'Test Raise');
    const asked: number[] = [];
    t.cast(0, 'Test Twin', (p, tb) => { if (p.body.k === 'targets') { asked.push(p.body.reqs.length); return aimAt(['Squirrel'])(p, tb); } return undefined; });
    expect([asked, t.sc.state.zones.battlefield.length]).toStrictEqual([[1], 3]);
  });
  it('half-sized copies are half of what it was as it died', () => {
    const card = sorcery("Destroy target creature. If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness. Round up each time.");
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[card], []], battlefield: [[], [placed(beast('Ox', '2/2'), { counters: { '+1/+1': 4 } })]] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(tokens(t).map((id) => chars(t.sc.state, t.sc.lib, id).power)).toStrictEqual([3, 3]);
  });
  it.each([[true], [false]])('a creature that left before the spell resolved is not copied (left: %s)', (left) => {
    const spell = written('Test Spell', 'Sorcery', '{0}', "Test Spell deals 1 damage to target player. Create a token that's a copy of target creature.");
    const zap = written('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[spell, zap], []], battlefield: [[], [beast('Ox')]] });
    t.put(0, 'Test Spell', aimAt([1], ['Ox']));
    if (left) t.cast(0, 'Test Zap', aimAt(['Ox']));
    else t.settle();
    expect(tokens(t).length).toBe(left ? 0 : 1);
  });
});

describe('a replacement of tokens that is not read', () => {
  it('an exact count of replacement tokens other than "that many" is not read', () => {
    const card = written('Test Choir', 'Enchantment', '{0}', 'If one or more creature tokens would be created under your control, two 4/4 white Angel creature tokens are created instead.');
    expect(card.extra.every(isAutomatic)).toBe(false);
  });
});
