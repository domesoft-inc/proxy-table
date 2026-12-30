// Deck cards by subject: what is counted, counters, and mana by the number of things.
import { basic, placed } from './testing/scenario.js';
import { matchesObjectFilter } from './layers.js';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, both, fight, pick, playTable, read, type Chooser, type PlayTable, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';
import { describe, expect, it } from 'vitest';

describe('counts', () => {
  // Amounts counted from the game: statics, mana, turns and X.

  // Numbers the game works out, on static abilities and as a permanent enters (CR 604.3, 613.4, 614.1c).
  describe('countedStatics', () => {
    const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const zombie = (n: string) => written(n, 'Creature — Zombie', '{B}', '', { pt: '2/2' });
    const creature = (name: string, text: string, pt = '*/*') => written(name, 'Creature — Horror', '{1}{B}', text, { pt });
    const pt = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.find(name).id); return [d.power, d.toughness]; };

    describe('power and toughness set by a count (CR 604.3, 613.4a)', () => {
      it('the number of creatures you control, itself included', () => {
        const card = read(written('Test Captain', 'Creature — Human', '{2}{W}', "Test Captain's power is equal to the number of creatures you control.", { pt: '*/4' }));
        const t = playTable({ battlefield: [[card, bear('A'), bear('B')], [bear('C')]] });
        expect(pt(t, 'Test Captain')).toStrictEqual([3, 4]);
      });

      it('adds a count on the battlefield to a count in every graveyard', () => {
        const card = read(creature('Test Legion', "Test Legion's power and toughness are each equal to the number of Zombies on the battlefield plus the number of Zombie cards in all graveyards."));
        const t = playTable({ battlefield: [[card, zombie('A')], [zombie('B')]], graveyards: [[zombie('C'), bear('D')], [zombie('E')]] });
        // Itself is a Horror: A and B on the battlefield, C and E in graveyards.
        expect(pt(t, 'Test Legion')).toStrictEqual([4, 4]);
      });
    });

    describe('a pump for each card in a graveyard', () => {
      it('counts your own graveyard', () => {
        const card = read(creature('Test Eater', 'Test Eater gets +1/+1 for each creature card in your graveyard.', '1/1'));
        const t = playTable({ battlefield: [[card], []], graveyards: [[bear('A'), bear('B')], [bear('C')]] });
        expect(pt(t, 'Test Eater')).toStrictEqual([3, 3]);
      });

      it("counts your opponents' graveyards, of every opponent", () => {
        const card = read(creature('Test Wight', "Test Wight gets +1/+1 for each creature card in your opponents' graveyards.", '1/1'));
        const t = playTable({ players: 3, battlefield: [[card], [], []], graveyards: [[bear('A')], [bear('B')], [bear('C')]] });
        expect(pt(t, 'Test Wight')).toStrictEqual([3, 3]);
      });
    });

    describe('a group pumped for each counter on the source', () => {
      it('follows the counters', () => {
        const card = read(written('Test Banner', 'Enchantment', '{W}', 'Creatures you control get +1/+1 for each blessing counter on Test Banner.'));
        const t = playTable({ battlefield: [[card, bear('A')], [bear('B')]] });
        expect(pt(t, 'A')).toStrictEqual([2, 2]);
        t.sc.find('Test Banner').counters.blessing = 2;
        t.sc.state.eventSeq += 1;
        expect(pt(t, 'A')).toStrictEqual([4, 4]);
        expect(pt(t, 'B')).toStrictEqual([2, 2]);
      });
    });

    describe('a permanent that enters with counters for each of something (CR 614.1c)', () => {
      it('for each card of a kind in your graveyard', () => {
        const card = read(creature('Test Heap', 'Test Heap enters with a +1/+1 counter on it for each Zombie card in your graveyard.', '0/0'));
        const t = playTable({ hands: [[card], []], graveyards: [[zombie('A'), zombie('B'), bear('C')], [zombie('D')]] });
        t.cast(0, 'Test Heap');
        expect(t.sc.find('Test Heap').counters['+1/+1']).toBe(2);
      });

      it('for the number of creatures that died this turn, none when none did', () => {
        const card = read(creature('Test Gorger', 'Test Gorger enters with a number of +1/+1 counters on it equal to the number of creatures that died this turn.', '1/1'));
        const t = playTable({ hands: [[card], []] });
        t.cast(0, 'Test Gorger');
        expect(t.sc.find('Test Gorger').counters['+1/+1']).toBeUndefined();
      });
    });

    describe('devotion (CR 700.5)', () => {
      it('counts the mana symbols of that colour among your permanents, itself too', () => {
        const card = read(creature('Test Merchant', 'When Test Merchant enters, each opponent loses X life, where X is your devotion to black. You gain life equal to the life lost this way.', '2/4'));
        const idol = written('Test Idol', 'Enchantment', '{B}{B}{G}', '');
        const t = playTable({ players: 3, hands: [[card], [], []], battlefield: [[idol], [], []] });
        const before = [t.life(0), t.life(1), t.life(2)];
        t.cast(0, 'Test Merchant');
        // {1}{B} of its own and {B}{B} of the idol.
        expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([before[0]! + 6, before[1]! - 3, before[2]! - 3]);
      });

      it("a god is no creature while devotion is too low", () => {
        const card = read(written('Test God', 'Legendary Enchantment Creature — God', '{1}{W}{W}', "As long as your devotion to white is less than five, Test God isn't a creature.", { pt: '5/6' }));
        const t = playTable({ battlefield: [[card], []] });
        const types = () => chars(t.sc.state, t.sc.lib, t.sc.find('Test God').id).types;
        expect(types()).toStrictEqual(['enchantment']);
        const t2 = playTable({ battlefield: [[card, written('Test Choir', 'Enchantment', '{W}{W}{W}', '')], []] });
        expect(chars(t2.sc.state, t2.sc.lib, t2.sc.find('Test God').id).types).toStrictEqual(['enchantment', 'creature']);
      });
    });

    describe('"unless you have two or more opponents"', () => {
      const garden = () => read(written('Test Garden', 'Land', '', 'Test Garden enters tapped unless you have two or more opponents.'));
      it('is tapped with one opponent and untapped with two', () => {
        for (const [players, tapped] of [[2, true], [3, false]] as const) {
          const t = playTable({ players, hands: Array.from({ length: players }, (_, i) => (i === 0 ? [garden()] : [])) });
          t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Garden'), face: 'front' });
          t.settle();
          expect(t.sc.find('Test Garden').status.tapped).toBe(tapped);
        }
      });
    });

    describe('"for each time you\'ve cast your commander from the command zone this game"', () => {
      it('reads the casts so far', () => {
        const card = read(written('Test Insignia', 'Enchantment', '{W}', "Creatures you control get +1/+1 for each time you've cast your commander from the command zone this game."));
        const t = playTable({ battlefield: [[card, bear('A')], []] });
        expect(pt(t, 'A')).toStrictEqual([2, 2]);
        const phys = Object.values(t.sc.state.cards).find((c) => c.owner === 0)!;
        phys.commander = true;
        phys.castsFromCommand = 3;
        t.sc.state.eventSeq += 1;
        expect(pt(t, 'A')).toStrictEqual([5, 5]);
      });
    });
  });

  // "Add {B} or {G} for each ...": the colour is chosen for each mana, so the mana may be any
  // combination of the two (CR 106.4, 608.2d). "Add {B} or {G}." with no count stays one choice.
  describe('manaPerThing', () => {
    const rite = () => written('Test Rite', 'Sorcery', '{2}{B}{G}', 'Destroy all creatures. Add {B} or {G} for each permanent destroyed this way.');
    const count = () => written('Test Tally', 'Sorcery', '{G}', 'Add {B} or {G} for each creature you control.');
    const bear = (name: string) => placed(written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' }), {});
    const pool = (t: ReturnType<typeof playTable>): string => t.sc.state.players[0]!.pool.map((m) => m.type).sort().join('');
    const ofFirst = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);

    describe('"add {B} or {G} for each"', () => {
      it('one of three black, the rest green', () => {
        const t = playTable({ pools: ['BGCC', ''], hands: [[rite()], []], battlefield: [[bear('A Bear'), bear('B Bear')], [bear('C Bear')]] });
        t.cast(0, 'Test Rite', ofFirst(1));
        expect(pool(t)).toBe('BGG');
      });

      it('nothing counted: nothing asked and no mana', () => {
        const t = playTable({ pools: ['G', ''], hands: [[count()], []] });
        t.cast(0, 'Test Tally');
        expect(t.asked.filter((p) => p.body.k === 'modes' || p.body.k === 'chooseNumber')).toStrictEqual([]);
        expect(pool(t)).toBe('');
      });
    });

    describe('the count changes while the colours are being chosen', () => {
      it('starts the choice over with the new total', () => {
        const three = () => written('Test Triple', 'Sorcery', '{G}', 'Add {B}, {G}, or {R} for each creature you control.');
        const t = playTable({ pools: ['G', ''], hands: [[three()], []], battlefield: [[bear('A Bear'), bear('B Bear'), bear('C Bear')], []] });
        let answered = 0;
        t.cast(0, 'Test Triple', (p) => {
          if (p.body.k !== 'chooseNumber') return undefined;
          answered += 1;
          if (answered === 1) return { k: 'chooseNumber', n: 2 };
          if (answered === 2) for (const n of ['B Bear', 'C Bear']) t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id(n), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
          return { k: 'chooseNumber', n: 0 };
        });
        expect(t.sc.state.players[0]!.pool).toHaveLength(1);
      });
    });
  });

  // Two counts a card may speak of: "the number of opponents you have" (CR 102.2, 800.4a) and the
  // tokens you created this turn (CR 111.1; the turn's log).
  describe('turnCounts', () => {
    const witch = () => written('Test Witch', 'Creature — Human', '{1}{B}', 'When ~ enters, create a number of 1/1 black Rat creature tokens equal to the number of opponents you have.', { pt: '2/2' });
    const sewer = () => written('Test Sewer', 'Land', '', '{5}, {T}: Create a 1/1 black Rat creature token for each opponent you have.');
    const idol = () => written('Test Idol', 'Artifact', '{2}', '{T}: Draw a card. Activate only if you created a token this turn.');
    const keeper = () => written('Test Keeper', 'Creature — Human', '{3}{W}', 'At the beginning of each end step, create X 1/1 white Spirit creature tokens with flying, where X is the number of tokens you created this turn.', { pt: '3/4' });
    const make = () => written('Test Make', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.');
    const named = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;
    const toEndStep = (t: PlayTable) => {
      for (let i = 0; i < 100 && !(t.sc.state.turn.step === 'end' && t.sc.state.zones.stack.length > 0); i++) {
        if (t.sc.state.pending || t.sc.state.turn.priority === null) t.settle();
        else t.d.pass(t.sc.state.turn.priority);
      }
      t.settle();
    };

    describe('"the number of opponents you have"', () => {
      it('reads whole and reads back', () => {
        for (const card of [witch(), sewer()]) {
          const a = card.extra[0]!;
          expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
          expect(explainAbility(a)).toContain('opponent');
        }
      });

      it('one token for each of three opponents', () => {
        const t = playTable({ players: 4, hands: [[witch()], [], [], []] });
        t.cast(0, 'Test Witch');
        expect(named(t, 'Rat')).toBe(3);
      });

      it('a player who has left is not counted', () => {
        const t = playTable({ players: 4, hands: [[witch()], [], [], []] });
        t.d.act(3, { t: 'concede' });
        t.cast(0, 'Test Witch');
        expect(named(t, 'Rat')).toBe(2);
      });

      it('as an activated ability', () => {
        const t = playTable({ players: 3, battlefield: [[sewer()], [], []] });
        t.activate(0, 'Test Sewer', 0);
        expect(named(t, 'Rat')).toBe(2);
      });
    });

    describe('"tokens you created this turn"', () => {
      it('reads whole', () => {
        for (const card of [idol(), keeper()]) {
          const a = card.extra[0]!;
          expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
        }
      });

      it('the draw is refused with no token made, and allowed after one', () => {
        const t = playTable({ hands: [[make()], []], battlefield: [[idol()], []], libraries: [[basic('Forest', 'My Forest')], []] });
        expect(() => t.activate(0, 'Test Idol', 0)).toThrow(/refused/);
        t.cast(0, 'Test Make');
        t.activate(0, 'Test Idol', 0);
        expect(t.sc.find('My Forest').zone).toBe('hand');
      });

      it('an opponent making tokens does not count', () => {
        const t = playTable({ hands: [[], [written('Their Make', 'Instant', '{W}', 'Create two 1/1 white Soldier creature tokens.')]], battlefield: [[idol()], []] });
        t.d.pass(0);
        t.cast(1, 'Their Make');
        expect(() => t.activate(0, 'Test Idol', 0)).toThrow(/refused/);
      });

      it('at the end step, as many Spirits as tokens made this turn; none when none were', () => {
        const t = playTable({ hands: [[make()], []], battlefield: [[placed(keeper(), {})], []] });
        t.cast(0, 'Test Make');
        toEndStep(t);
        expect(named(t, 'Spirit')).toBe(2);
        // The next player's end step: nothing was made that turn.
        t.d.pass(t.sc.state.turn.priority!);
        for (let i = 0; i < 100 && t.sc.state.turn.active === 0; i++) {
          if (t.sc.state.pending || t.sc.state.turn.priority === null) t.settle();
          else t.d.pass(t.sc.state.turn.priority);
        }
        toEndStep(t);
        expect(named(t, 'Spirit')).toBe(2);
      });
    });

    describe('the first token of a turn', () => {
      it('counts as soon as it is there, so a creature living on it survives', () => {
        const spawn = written('Test Spawn', 'Instant', '{G}', 'Create a 0/0 green Ooze creature token with "This creature gets +1/+1 as long as you created a token this turn."');
        const t = playTable({ hands: [[spawn], []] });
        t.cast(0, 'Test Spawn');
        expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith('Ooze'))).toHaveLength(1);
      });
    });
  });

  // X that comes from a cost other than mana (CR 107.3a), and "that many" more tokens (CR 614.1a).
  describe('xCosts', () => {
    const creature = (name: string, type = 'Creature — Soldier') => written(name, type, '{1}', '', { pt: '2/2' });
    const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

    describe('sacrifice X as a cost', () => {
      it('of a spell: X is asked, then that many are sacrificed and targeted', () => {
        const card = written('Test Purge', 'Sorcery', '{0}', 'As an additional cost to cast this spell, sacrifice X creatures.\nDestroy X target creatures.');
        const t = playTable({ hands: [[card], []], battlefield: [[creature('F1'), creature('F2')], [creature('V1'), creature('V2'), creature('V3')]] });
        t.cast(0, 'Test Purge', both(x(2), pick('F1', 'F2'), aimAt(['V1', 'V2'])));
        expect(['F1', 'F2', 'V1', 'V2', 'V3'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'graveyard', 'graveyard', 'battlefield']);
      });
      it('of an ability', () => {
        const card = written('Test Warlord', 'Creature — Soldier', '{1}', '{B}, Sacrifice X Rats: Target creature gets +X/-X until end of turn.', { pt: '3/3' });
        const t = playTable({ battlefield: [[card, creature('R1', 'Creature — Rat'), creature('R2', 'Creature — Rat')], [creature('V')]] });
        t.activate(0, 'Test Warlord', 0, both(x(2), pick('R1', 'R2'), aimAt(['V'])));
        expect([t.sc.find('R1').zone, t.sc.find('V').zone]).toStrictEqual(['graveyard', 'graveyard']);
      });
    });

    describe('"those tokens plus that many" others', () => {
      it('as many as were being created', () => {
        const host = written('Test Burrow', 'Enchantment', '{G}', 'If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.');
        const spell = written('Sp', 'Sorcery', '{0}', 'Create two 1/1 white Soldier creature tokens.');
        const t = playTable({ hands: [[spell], []], battlefield: [[host], []] });
        t.cast(0, 'Sp');
        const made = t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => n !== 'Test Burrow').sort();
        expect(made).toStrictEqual(['Soldier', 'Soldier', 'Squirrel', 'Squirrel']);
      });
    });
  });

  // Wordings that go round the opponents: a token attacking each, a target of each's, and life lost
  // for the creatures attacking them.
  describe('forEachOpponent', () => {
    const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
    const attacksOf = (t: PlayTable) => (t.sc.state.turn.combat?.attackers ?? []).map((a) => [t.names([a.id])[0], a.defender]).filter(([n]) => n !== 'Attacker');

    describe('a token for each opponent, attacking that player', () => {
      const caller = (tail: string) => read(written('Test Caller', 'Enchantment', '{W}', 'Whenever you attack, for each opponent, create a 1/1 white Human creature token that\'s tapped and attacking that player' + tail + '.'));
      it.each([' or a planeswalker they control', ''])('one for each, "%s"', (tail) => {
        const t = playTable({ players: 4, battlefield: [[caller(tail), placed(creature('Attacker'), {})], [], [], []] });
        let seen: unknown[][] = [];
        fight(t, [['Attacker', 1]], [], (_p, table) => { if (attacksOf(table).length > seen.length) seen = attacksOf(table); return undefined; });
        const tokens = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith('Human'));
        expect(tokens).toHaveLength(3);
        expect([t.life(1), t.life(2), t.life(3)]).toStrictEqual([37, 39, 39]);
      });
    });

    describe('up to one target for each opponent, that player controls', () => {
      const art = (name: string) => written(name, 'Artifact', '{1}', '');
      const enchantment = (text: string) => read(written('Test Binding', 'Enchantment', '{W}', text));
      const table = (text: string) => playTable({ players: 3, hands: [[enchantment(text)], [], []], battlefield: [[creature('Mine')], [creature('A1'), creature('A2')], [art('B1')]] });
      const where = (t: PlayTable) => ['Mine', 'A1', 'A2', 'B1'].map((n) => t.sc.find(n).zone);
      it.each([
        'When Test Binding enters, for each opponent, exile up to one target nonland permanent that player controls until Test Binding leaves the battlefield.',
        'When Test Binding enters, for any number of opponents, exile target nonland permanent that player controls.',
      ])('%s', (text) => {
        const t = table(text);
        t.cast(0, 'Test Binding', aimAt(['A1', 'B1']));
        expect(where(t)).toStrictEqual(['battlefield', 'exile', 'battlefield', 'exile']);
      });
      it('not two of one player', () => {
        const t = table('When Test Binding enters, for each opponent, exile up to one target nonland permanent that player controls.');
        expect(() => t.cast(0, 'Test Binding', aimAt(['A1', 'A2']))).toThrow(/at most one/);
      });
      it('none at all', () => {
        const t = table('When Test Binding enters, for each opponent, destroy up to one target creature that player controls.');
        t.cast(0, 'Test Binding', aimAt([]));
        expect(where(t)).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'battlefield']);
      });
      it('for each player, yourself included', () => {
        const t = table('When Test Binding enters, for each player, exile up to one target nonland permanent that player controls.');
        t.cast(0, 'Test Binding', aimAt(['Mine', 'A2']));
        expect(where(t)).toStrictEqual(['exile', 'battlefield', 'exile', 'battlefield']);
      });
    });

    describe('gaining control of one of each opponent\'s', () => {
      it('takes one from each', () => {
        const t = playTable({ players: 3, hands: [[read(written('Test Theft', 'Sorcery', '{0}', 'For each opponent, gain control of up to one target creature that player controls.'))], [], []], battlefield: [[], [creature('A')], [creature('B')]] });
        t.cast(0, 'Test Theft', aimAt(['A', 'B']));
        expect(['A', 'B'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.find(n).id).controller)).toStrictEqual([0, 0]);
      });
    });
  });
});

describe('a land that taps for more', () => {
  const forest = (n = 'Test Grove') => written(n, 'Basic Land — Forest', '', '({T}: Add {G}.)');
  const big = () => written('Test Ox', 'Creature — Ox', '{G}{G}', '', { pt: '2/2' });
  const aura = () => read(written('Test Haven', 'Enchantment — Aura', '{1}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.'));
  const wake = () => read(written('Test Wake', 'Enchantment', '{1}', 'Whenever you tap a land for mana, add one mana of any type that land produced.'));

  it('one land pays two with an aura on it', () => {
    const t = playTable({ pools: ['C', ''], hands: [[aura(), big()], []], battlefield: [[forest()], []] });
    t.cast(0, 'Test Haven', aimAt(['Test Grove']));
    t.cast(0, 'Test Ox');
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
  });
  it('one land pays two with an enchantment of yours, and only yours', () => {
    const t = playTable({ pools: ['', ''], hands: [[big()], []], battlefield: [[forest(), wake()], []] });
    t.cast(0, 'Test Ox');
    expect(t.sc.find('Test Ox').zone).toBe('battlefield');
    const u = playTable({ pools: ['', ''], hands: [[big()], []], battlefield: [[forest()], [wake()]] });
    expect(() => u.cast(0, 'Test Ox')).toThrow();
  });
});

describe('counters for mana from artifacts', () => {
  it('adds one for each mana an artifact made', () => {
    const coin = written('Test Mint', 'Artifact', '{1}', 'Each creature you control enters with an additional +1/+1 counter on it for each mana from an artifact source spent to cast it.');
    for (const a of coin.extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    const rock = written('Test Rock', 'Artifact', '{1}', '{T}: Add {C}{C}.');
    const bear = written('Test Bear', 'Creature — Bear', '{3}', '', { pt: '2/2' });
    const t = playTable({ pools: ['C', ''], hands: [[bear], []], battlefield: [[coin, rock], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null });
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').counters['+1/+1']).toBe(2);
  });
});

describe('mana from a land with counters, or from a sacrifice', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const pool = (t: PlayTable) => t.sc.state.players[0]!.pool;
  const tap = (t: PlayTable, name: string, choose?: Chooser) => {
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null });
    t.settle(choose);
  };

  it('a sacrificed creature is not counted for the mana it gives', () => {
    const seed = beast('Test Seed', '1/1', '{T}, Sacrifice this creature: Add {G} for each creature you control.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(seed, {})], []] });
    tap(t, 'Test Seed');
    expect(pool(t).length).toBe(0);
  });
  it('a land with X counters gets the extra mana of its aura, and an artifact is remembered', () => {
    const store = written('Test Store', 'Artifact Land', '', '{T}, Remove X charge counters from Test Store: Add X mana of any one color.');
    const bloom = written('Test Bloom', 'Enchantment — Aura', '{G}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(store, { counters: { charge: 3 } }), bloom], []] });
    t.sc.find('Test Bloom').attachedTo = { obj: t.sc.id('Test Store') };
    tap(t, 'Test Store', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 3 } : undefined));
    expect(pool(t).map((u) => [u.type, u.artifact === true])).toStrictEqual([['W', true], ['W', true], ['W', true], ['G', false]]);
  });
  it('a land with X counters and a fixed amount of mana gets its aura\'s mana once', () => {
    const store = written('Test Store', 'Artifact Land', '', '{T}, Remove X charge counters from Test Store: Add {C}.');
    const bloom = written('Test Bloom', 'Enchantment — Aura', '{G}', 'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(store, { counters: { charge: 3 } }), bloom], []] });
    t.sc.find('Test Bloom').attachedTo = { obj: t.sc.id('Test Store') };
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Store'), ability: 0, choice: null });
    t.settle((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
    expect(t.sc.state.players[0]!.pool.map((u) => [u.type, u.artifact === true])).toStrictEqual([['C', true], ['G', false]]);
  });
});

describe('counters among permanents, and keeping an ability through a copy', () => {
  const bear = (n: string, mana: string) => written(n, 'Creature — Bear', mana, '', { pt: '2/2' });
  it('destroys no bigger than the counters you have', () => {
    const lizard = read(written('Test Lizard', 'Creature — Dinosaur', '{1}', 'When Test Lizard enters, put two +1/+1 counters on target creature. When you do, destroy up to one target creature with mana value less than or equal to the number of counters among permanents you control.', { pt: '3/3' }));
    const t = playTable({ pools: ['C', ''], hands: [[lizard], []], battlefield: [[bear('Mine', '{1}')], [bear('Big', '{3}'), bear('Small', '{2}')]] });
    let offered: string[] = [];
    let asked = 0;
    t.cast(0, 'Test Lizard', (p, table) => {
      if (p.body.k !== 'targets') return undefined;
      asked += 1;
      if (asked === 1) return aimAt(['Mine'])(p, table);
      offered = table.names(p.body.legal[0]!.flatMap((x) => ('obj' in x ? [x.obj] : []))).sort();
      return aimAt(['Small'])(p, table);
    });
    expect(offered).toStrictEqual(['Mine', 'Small', 'Test Lizard']);
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toStrictEqual(['Small']);
  });
  it('becomes another creature and keeps its name and the ability', () => {
    const irma = written('Test Mimic', 'Legendary Creature — Shapeshifter', '{1}', 'At the beginning of combat on your turn, Test Mimic becomes a copy of up to one other target creature you control, except her name is Test Mimic and she has this ability. Then put a +1/+1 counter on her.', { pt: '1/1' });
    read(irma);
    const t = playTable({ battlefield: [[irma, written('Ox', 'Creature — Ox', '{1}', '', { pt: '4/4' })], []] });
    fight(t, [], [], aimAt(['Ox']));
    const now = chars(t.sc.state, t.sc.lib, t.sc.id('Test Mimic'));
    expect([now.power, now.toughness, now.subtypes, now.abilities.length]).toStrictEqual([5, 5, ['Ox'], 1]);
  });
});

describe('counters by who controls the permanent now', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });

  it('counters are counted on what you control now', () => {
    const t = playTable({ battlefield: [[placed(beast('Mine'), { counters: { '+1/+1': 2 } })], [placed(beast('Theirs'), { counters: { '+1/+1': 5 } })]] });
    t.sc.find('Theirs').controller = 0;
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Mine'));
    expect(matchesObjectFilter(t.sc.state, { manaValueAmong: true } as never, { ...d, manaValue: 6 }, 0, null, { lib: t.sc.lib })).toBe(true);
  });
  it('counted counters go by who controls each permanent now, also from a computed board', () => {
    const t = playTable({ battlefield: [[placed(beast('Mine'), {})], [placed(beast('Theirs'), { counters: { '+1/+1': 5 } })]] });
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Mine'));
    const all = ['Mine', 'Theirs'].map((n) => ({ ...chars(t.sc.state, t.sc.lib, t.sc.id(n)), controller: 0 }));
    expect(matchesObjectFilter(t.sc.state, { manaValueAmong: true } as never, { ...d, manaValue: 4 }, 0, null, { all })).toBe(true);
  });
});

describe('counters put as damage is prevented, or none at all', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });
  const sorcery = (text: string, name = 'Test Spell') => written(name, 'Sorcery', '{0}', text);
  const counters = (t: PlayTable, name: string) => t.sc.find(name).counters['+1/+1'] ?? 0;

  it('counters made of prevented damage are doubled like any others', () => {
    const wall = written('Test Vim', 'Enchantment', '{0}', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.');
    const twice = written('Test Season', 'Enchantment', '{0}', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.');
    const t = playTable({ hands: [[sorcery('Test Spell deals 3 damage to target creature.')], []], battlefield: [[wall, twice, beast('Ox', '2/9')], []] });
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(counters(t, 'Ox')).toBe(6);
  });
  it('the counters made of prevented damage come from what prevented it', () => {
    const wall = written('Test Vim', 'Enchantment', '{0}', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.');
    const t = playTable({ hands: [[written('Test Spell', 'Sorcery', '{0}', 'Test Spell deals 3 damage to target creature.')], []], battlefield: [[wall, beast('Ox', '2/9')], []] });
    const put = t.cast(0, 'Test Spell', aimAt(['Ox'])).find((e) => e.e.k === 'counters');
    expect(put?.source).toBe(t.sc.id('Test Vim'));
  });
  it('no counters to put means no "when you do"', () => {
    const card = sorcery('Put X +1/+1 counters on target creature, where X is the number of Zombies you control. When you do, you gain 5 life.');
    const t = playTable({ hands: [[card], []], battlefield: [[beast('Ox')], []] });
    const life = t.life(0);
    t.cast(0, 'Test Spell', aimAt(['Ox']));
    expect(t.life(0)).toBe(life);
  });
});
