// Deck cards by subject: graveyards, dying and removal.
import { basic, placed, type CardSpec } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { GameEvent } from './events.js';
import { aimAt, both, pick, playTable, read, say, type PlayTable, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';
import { describe, expect, it } from 'vitest';

describe('graveyard', () => {
  // Graveyards, zones and what returns from them.

  // Graveyards, mill picks, two-card land searches and cycling: wordings the engine can already
  // carry out and the reader now reads.
  describe('graveyardWordings', () => {
    const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
    const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
    const land = (name: string, type: string) => written(name, 'Basic Land — ' + type, '', '');
    const lib = (p = 'L') => Array.from({ length: 6 }, (_, i) => creature(p + i));

    describe('cards exiled from graveyards, counted', () => {
      const card = () => spell('Exile up to two target cards from graveyards. For each creature card exiled this way, you gain 1 life.');
      it('counts only the creature cards', () => {
        const t = playTable({ hands: [[card()], []], graveyards: [[creature('Dead')], [written('Test Note', 'Sorcery', '{0}', 'Draw a card.')]] });
        t.cast(0, 'Test Spell', aimAt(['Dead', 'Test Note']));
        expect([t.sc.find('Dead').zone, t.life(0)]).toStrictEqual(['exile', 41]);
      });
      it('nothing to target', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Spell');
        expect(t.life(0)).toBe(40);
      });
    });

    describe('a creature card put on top of your library', () => {
      const card = () => read(written('Test Hut', 'Enchantment', '{0}', 'When Test Hut enters, you may put target creature card from your graveyard on top of your library.'));
      it.each([[true, 'library'], [false, 'graveyard']])('%s', (yes, zone) => {
        const t = playTable({ hands: [[card()], []], graveyards: [[creature('Dead')], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test Hut', both(aimAt(['Dead']), say(yes as boolean)));
        expect(t.sc.find('Dead').zone).toBe(zone);
      });
    });

    describe('a card picked from among the milled ones', () => {
      it.each([
        'Mill four cards. You may put a permanent card from among the cards milled this way into your hand.',
        'Mill four cards, then you may put a permanent card from among them into your hand.',
      ])('%s', (text) => {
        const t = playTable({ hands: [[spell(text)], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test Spell', both(say(true), pick('L1')));
        expect([t.sc.find('L1').zone, t.hand(0).length]).toStrictEqual(['hand', 1]);
      });
      it('onto the battlefield', () => {
        const t = playTable({ hands: [[spell('Mill four cards. You may put a permanent card from among them onto the battlefield.')], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test Spell', both(say(true), pick('L2')));
        expect(t.sc.find('L2').zone).toBe('battlefield');
      });
    });

    describe('a search for one land of each of two types', () => {
      const card = () => spell('Search your library for a Forest card and a Plains card, put them onto the battlefield tapped, then shuffle.');
      it('finds both', () => {
        const t = playTable({ hands: [[card()], []], libraries: [[land('Wood', 'Forest'), land('Field', 'Plains'), land('Hill', 'Mountain')], lib('M')] });
        t.cast(0, 'Test Spell', (p, tb) => (p.body.k === 'chooseObjects' ? pick('Wood', 'Field')(p, tb) : undefined));
        expect([t.sc.find('Wood').zone, t.sc.find('Field').zone, t.sc.find('Hill').zone]).toStrictEqual(['battlefield', 'battlefield', 'library']);
      });
    });

    describe('any number of permanents sacrificed, then cards drawn', () => {
      const card = () => read(creature('Test God', 'When Test God enters, sacrifice any number of other permanents, then draw that many cards.'));
      it('draws one for each', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('A'), creature('B'), creature('C')], []], libraries: [lib(), lib('M')] });
        t.cast(0, 'Test God', pick('A', 'B'));
        expect([t.sc.find('A').zone, t.sc.find('C').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 2]);
      });
    });

    describe('up to four creature cards that died this turn', () => {
      const card = () => spell('Choose up to four target creature cards in your graveyard that were put there from the battlefield this turn. Return them to the battlefield.');
      it('only the one that died', () => {
        const t = playTable({ hands: [[card(), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], []], battlefield: [[creature('Fresh')], []], graveyards: [[creature('Old')], []] });
        t.cast(0, 'Test Blast', aimAt(['Fresh']));
        t.cast(0, 'Test Spell', aimAt(['Fresh']));
        expect([t.sc.find('Fresh').zone, t.sc.find('Old').zone]).toStrictEqual(['battlefield', 'graveyard']);
      });
    });

    describe('"when you cycle this card"', () => {
      const card = () => read(written('Test Decree', 'Sorcery', '{8}', 'Cycling {0}\nWhen you cycle this card, all creatures get -2/-2 until end of turn.'));
      it('happens on cycling', () => {
        const t = playTable({ hands: [[card()], []], battlefield: [[creature('Mine')], [creature('Theirs', '', '3/3')]], libraries: [lib(), lib('M')] });
        t.activate(0, 'Test Decree', chars(t.sc.state, t.sc.lib, t.sc.id('Test Decree')).abilities.findIndex((x) => x.ir.kind === 'activated'));
        expect([t.sc.find('Mine').zone, t.sc.find('Theirs').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'battlefield', 1]);
      });
    });

    describe('a creature that escapes with counters', () => {
      const card = () => read(creature('Test Strider', 'Escape—{0}, Exile two other cards from your graveyard.\nTest Strider escapes with two +1/+1 counters on it.'));
      it('from the graveyard it has them', () => {
        const t = playTable({ graveyards: [[card(), creature('X'), creature('Y')], []] });
        t.cast(0, 'Test Strider', pick('X', 'Y'));
        expect(t.sc.find('Test Strider').counters['+1/+1']).toBe(2);
      });
      it('from the hand it has none', () => {
        const t = playTable({ hands: [[card()], []] });
        t.cast(0, 'Test Strider');
        expect(t.sc.find('Test Strider').counters['+1/+1'] ?? 0).toBe(0);
      });
    });
  });

  // A whole graveyard at once: "exile target player's graveyard" (CR 115.1, 406) and "shuffle your
  // graveyard into your library" (CR 701.24).
  describe('wholeGraveyard', () => {
    const marsh = () => written('Test Marsh', 'Sorcery', '{B}', "Exile target player's graveyard.");
    const mend = () => written('Test Mend', 'Sorcery', '{G}', 'Return all land cards from your graveyard to the battlefield, then shuffle your graveyard into your library.');
    const bear = (who: string) => written(who + ' Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
    const yard = (who: string): CardSpec[] => [bear(who), basic('Forest', who + ' Forest')];
    const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));

    describe('"exile target player\'s graveyard"', () => {
      it('reads whole and says so again', () => {
        const a = marsh().extra[0]!;
        expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
        expect(explainAbility(a)).toBe("Exile target player's graveyard.");
        expect(written('Test Again', 'Sorcery', '{B}', 'Exile all cards from target opponent\'s graveyard.').extra[0]!.conf).toBe('understood');
      });

      it('only that player\'s graveyard, among three', () => {
        const t = playTable({ players: 3, hands: [[marsh()], [], []], graveyards: [yard('My'), yard('Their'), yard('Third')] });
        t.cast(0, 'Test Marsh', aimAt([1]));
        expect(['Their Bear', 'Their Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile']);
        expect(['My Bear', 'Third Bear'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
      });

      it('an empty graveyard may be targeted: nothing happens', () => {
        const t = playTable({ hands: [[marsh()], []], graveyards: [yard('My'), []] });
        t.cast(0, 'Test Marsh', aimAt([1]));
        expect(t.sc.find('My Bear').zone).toBe('graveyard');
      });
    });

    describe('"then shuffle your graveyard into your library"', () => {
      it('reads whole and says so again', () => {
        const a = mend().extra[0]!;
        expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
        expect(explainAbility(a)).toContain('Shuffle your graveyard into your library');
      });

      it('the lands come back, the rest goes into the library, only mine', () => {
        const t = playTable({ hands: [[mend()], []], graveyards: [yard('My'), yard('Their')] });
        const events = t.cast(0, 'Test Mend');
        expect(t.sc.find('My Forest').zone).toBe('battlefield');
        expect(t.sc.find('My Bear').zone).toBe('library');
        expect(['Their Bear', 'Their Forest'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard']);
        expect(shuffles(events)).toStrictEqual([0]);
      });

      it('an empty graveyard: the library is still shuffled (CR 701.24c)', () => {
        const t = playTable({ hands: [[mend()], []] });
        expect(shuffles(t.cast(0, 'Test Mend'))).toStrictEqual([0]);
      });
    });

    describe('a Saga whose last chapter shuffles the graveyard', () => {
      it('is still on the battlefield while that chapter waits, so it ends in the graveyard (CR 704.5s)', () => {
        const saga = written('Test Saga', 'Enchantment — Saga', '{G}', 'I, II — You gain 1 life.\nIII — Shuffle your graveyard into your library.');
        const filler = () => Array.from({ length: 12 }, (_, i) => bear('Fill ' + i));
        const t = playTable({ hands: [[saga], []], libraries: [filler(), filler()] });
        t.cast(0, 'Test Saga');
        let seenOnStack: string | undefined;
        for (let i = 0; i < 400 && t.sc.state.turn.number < 8; i++) {
          const s = t.sc.state;
          if (s.zones.stack.length > 0 && s.players[0]!.life === 42) seenOnStack = t.sc.find('Test Saga').zone;
          if (s.pending || s.turn.priority === null) t.settle();
          else t.d.pass(s.turn.priority);
        }
        expect(seenOnStack).toBe('battlefield');
        expect(t.sc.find('Test Saga').zone).toBe('graveyard');
      });
    });

    describe('a graveyard exiled beside another target', () => {
      it.each(["Exile target player's graveyard. Destroy target creature.", "Destroy target creature. Exile target player's graveyard."])('%s asks for both', (text) => {
        const both = written('Test Both', 'Sorcery', '{B}', text);
        const t = playTable({ hands: [[both], []], battlefield: [[], [bear('Stands')]], graveyards: [[], [bear('Lies')]] });
        const creatureFirst = text.startsWith('Destroy');
        t.cast(0, 'Test Both', creatureFirst ? aimAt(['Stands Bear'], [1]) : aimAt([1], ['Stands Bear']));
        expect([t.sc.find('Stands Bear').zone, t.sc.find('Lies Bear').zone]).toStrictEqual([creatureFirst ? 'exile' : 'graveyard', 'exile']);
      });
    });

    describe('an empty selection that is not your own graveyard', () => {
      it('shuffles nothing', () => {
        const card = mend();
        const a = card.extra[0] as unknown as { effect: { steps: { op: string; what?: { filter?: { controller?: string } } }[] } };
        a.effect.steps.find((x) => x.op === 'shuffleInto')!.what!.filter!.controller = 'opponent';
        const t = playTable({ hands: [[card], []] });
        expect(shuffles(t.cast(0, 'Test Mend'))).toStrictEqual([]);
      });
    });
  });

  // Regeneration (CR 701.19) and removal that names what it takes in other ways.
  describe('removal', () => {
    const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const sorcery = (name: string, text: string, cost = '{B}') => written(name, 'Sorcery', cost, text);

    const grove = () => read(written('Test Warren', 'Land', '', '{T}: Regenerate target creature.'));
    const murder = () => read(sorcery('Test Murder', 'Destroy target creature.'));
    const finality = () => read(sorcery('Test Finality', "Destroy target creature. It can't be regenerated."));

    describe('regeneration (CR 701.19)', () => {
      const table = (hand: CardSpec[]) => playTable({ hands: [hand, []], battlefield: [[grove(), bear('A')], []] });
      const save = (t: ReturnType<typeof table>) => { t.activate(0, 'Test Warren', 0, aimAt(['A'])); t.settle(); };

      it('the next destruction taps the creature and heals it instead, once', () => {
        const t = table([murder(), read(sorcery('Test Second Murder', 'Destroy target creature.'))]);
        save(t);
        t.sc.find('A').damage = 1;
        t.cast(0, 'Test Murder', aimAt(['A']));
        expect([t.sc.find('A').zone, t.sc.find('A').status.tapped, t.sc.find('A').damage]).toStrictEqual(['battlefield', true, 0]);
        t.cast(0, 'Test Second Murder', aimAt(['A']));
        expect(t.sc.find('A').zone).toBe('graveyard');
      });

      it('saves from lethal damage as well (CR 704.5g)', () => {
        const t = table([read(written('Test Jolt', 'Instant', '{R}', 'Test Jolt deals 2 damage to target creature.'))]);
        save(t);
        t.cast(0, 'Test Jolt', aimAt(['A']));
        expect([t.sc.find('A').zone, t.sc.find('A').damage]).toStrictEqual(['battlefield', 0]);
      });

      it("does nothing against \"it can't be regenerated\"", () => {
        const t = table([finality()]);
        save(t);
        t.cast(0, 'Test Finality', aimAt(['A']));
        expect(t.sc.find('A').zone).toBe('graveyard');
      });

      it('is over when the turn is', () => {
        const t = table([murder()]);
        save(t);
        t.sc.state.turn.number += 1;
        t.cast(0, 'Test Murder', aimAt(['A']));
        expect(t.sc.find('A').zone).toBe('graveyard');
      });
    });

    describe('every creature, none regenerated, a card for each destroyed', () => {
      it('destroys all and draws that many', () => {
        const wipe = read(sorcery('Test Decree', "Destroy all creatures. They can't be regenerated. Draw a card for each creature destroyed this way."));
        const t = playTable({ hands: [[wipe], []], battlefield: [[bear('A')], [bear('B')]], libraries: [[bear('C'), bear('D'), bear('E')], []] });
        t.cast(0, 'Test Decree');
        expect([t.sc.find('A').zone, t.sc.find('B').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'graveyard', 2]);
      });
    });

    describe('destroy X target creatures', () => {
      const cull = () => read(sorcery('Test Cull', 'Destroy X target creatures.', '{X}{B}'));

      it('takes exactly as many targets as X', () => {
        const t = playTable({ hands: [[cull()], []], battlefield: [[], [bear('A'), bear('B'), bear('C')]] });
        t.cast(0, 'Test Cull', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } as never : aimAt(['A', 'B'])(p, t)));
        expect(['A', 'B', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'battlefield']);
      });
    });

    describe('return each creature without a counter', () => {
      it('leaves those with a +1/+1 counter', () => {
        const wave = read(sorcery('Test Wave', "Return each creature without a +1/+1 counter on it to its owner's hand.", '{U}'));
        const t = playTable({ hands: [[wave], []], battlefield: [[bear('A'), bear('B')], [bear('C')]] });
        t.sc.find('A').counters['+1/+1'] = 1;
        t.cast(0, 'Test Wave');
        expect(['A', 'B', 'C'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'hand', 'hand']);
      });
    });

    describe('a permanent and all others with its name', () => {
      const pulse = () => read(sorcery('Test Pulse', 'Destroy target nonland permanent and all other permanents with the same name as that permanent.'));

      it("takes every permanent of that name, on every side", () => {
        const t = playTable({ hands: [[pulse()], []], battlefield: [[bear('Twin'), bear('Other')], [bear('Twin')]] });
        const twins = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Twin');
        t.cast(0, 'Test Pulse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: twins[1]! }]] } : undefined));
        expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Other']);
      });
    });

    describe('a noncreature artifact or noncreature enchantment', () => {
      it('cannot name a creature of either kind', () => {
        const mite = read(written('Test Mite', 'Artifact Creature — Insect', '{G}', '{G}, Sacrifice Test Mite: Exile target noncreature artifact or noncreature enchantment.', { pt: '1/1' }));
        const golem = written('Test Golem', 'Artifact Creature — Golem', '{3}', '', { pt: '3/3' });
        const relic = written('Test Relic', 'Artifact', '{1}', '');
        const t = playTable({ battlefield: [[mite], [golem, relic]] });
        t.activate(0, 'Test Mite', 0);
        t.settle();
        expect([t.sc.find('Test Golem').zone, t.sc.find('Test Relic').zone]).toStrictEqual(['battlefield', 'exile']);
      });
    });
  });

  // "Return a land you control to its owner's hand" is chosen as it resolves, not targeted
  // (CR 608.2d), and "sacrifices ... of their choice" is each player's own choice (CR 701.21a).
  describe('ownReturnAndChoiceSacrifice', () => {
    const karoo = () => written('Test Karoo', 'Land', '', "When ~ enters, return a land you control to its owner's hand.\n{T}: Add {W}{B}.");
    const caller = () => written('Test Caller', 'Creature — Human', '{1}', "When ~ enters, return a creature you control to its owner's hand.", { pt: '1/1' });
    const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
    const harvest = () => written('Test Harvest', 'Sorcery', '{B}', 'Each other player sacrifices a creature of their choice. You create a 2/2 black Zombie creature token for each creature sacrificed this way.');
    const purge = () => written('Test Purge', 'Sorcery', '{B}', 'Each player sacrifices two creatures of their choice.');
    const tithe = () => written('Test Tithe', 'Sorcery', '{B}', 'Each opponent sacrifices a creature or planeswalker of their choice.');
    const bear = (name: string) => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
    const sorted = (t: PlayTable, seat: number) => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();

    describe('"return a land you control to its owner\'s hand"', () => {
      it('reads whole', () => {
        const a = karoo().extra[0]!;
        expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });

      it('the controller chooses which; it may be the land itself', () => {
        const t = playTable({ hands: [[karoo()], []], battlefield: [[basic('Forest', 'My Forest')], [basic('Island', 'Their Island')]] });
        const offered: string[] = [];
        t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Karoo'), face: 'front' });
        t.settle(both((p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from).sort()); return undefined; }, pick('My Forest')));
        expect(offered).toStrictEqual(['My Forest', 'Test Karoo']);
        expect(t.sc.find('My Forest').zone).toBe('hand');
        expect(t.sc.find('Test Karoo').zone).toBe('battlefield');
      });

      it('"another" with no other: the source does not return itself', () => {
        const other = written('Test Fetcher', 'Creature — Human', '{1}', "When ~ enters, return another creature you control to its owner's hand.", { pt: '1/1' });
        expect(isAutomatic(other.extra[0]!)).toBe(true);
        const t = playTable({ hands: [[other], []] });
        t.cast(0, 'Test Fetcher');
        expect(t.sc.find('Test Fetcher').zone).toBe('battlefield');
        const again = playTable({ hands: [[other], []], battlefield: [[bear('My Bear')], []] });
        again.cast(0, 'Test Fetcher');
        expect([again.sc.find('My Bear').zone, again.sc.find('Test Fetcher').zone]).toStrictEqual(['hand', 'battlefield']);
      });

      it('nothing left to return (the source gone first): nothing moves', () => {
        const t = playTable({ hands: [[caller(), snuff()], []] });
        t.put(0, 'Test Caller');
        t.d.pass(t.sc.state.turn.priority!);
        t.d.pass(t.sc.state.turn.priority!);
        t.cast(0, 'Test Snuff', (p, tt) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: tt.sc.id('Test Caller') }]] } : undefined));
        expect(t.sc.find('Test Caller').zone).toBe('graveyard');
      });
    });

    describe('"sacrifices ... of their choice"', () => {
      const board = () => [[bear('My Bear')], [bear('A Bear'), bear('B Bear'), bear('C Bear')], [bear('D Bear')]];

      it('each other player: each chooses their own; a token for each', () => {
        const t = playTable({ players: 3, hands: [[harvest()], [], []], battlefield: board() });
        t.cast(0, 'Test Harvest', pick('B Bear'));
        expect(sorted(t, 1)).toStrictEqual(['B Bear']);
        expect(sorted(t, 2)).toStrictEqual(['D Bear']);
        expect(t.sc.find('My Bear').zone).toBe('battlefield');
        expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Zombie').length).toBe(2);
      });

      it('each player, two each: a player with fewer gives what there is', () => {
        const t = playTable({ players: 3, hands: [[purge()], [], []], battlefield: board() });
        t.cast(0, 'Test Purge', pick('A Bear', 'C Bear'));
        expect(sorted(t, 1)).toStrictEqual(['A Bear', 'C Bear']);
        expect(sorted(t, 2)).toStrictEqual(['D Bear']);
        expect(sorted(t, 0)).toContain('My Bear');
      });

      it('nobody has one: nothing happens', () => {
        const t = playTable({ hands: [[tithe(), harvest()], []] });
        t.cast(0, 'Test Tithe');
        t.cast(0, 'Test Harvest');
        expect(t.sc.state.zones.battlefield).toStrictEqual([]);
      });
    });
  });

  // Abilities of a card in hand paid for by discarding it (CR 113.6, 702.29e, 207.2c): typecycling
  // searches the library, and an ability word's "discard this card" cost works from hand.
  describe('fromHand', () => {
    const flats = () => written('Test Flats', 'Land', '', '{T}: Add {C}.\nBasic landcycling {1} ({1}, Discard this card: Search your library for a basic land card, reveal it, put it into your hand, then shuffle.)');
    const beast = () => written('Test Beast', 'Creature — Beast', '{4}{G}{G}', 'Trample\nChannel — {2}{G}, Discard this card: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.', { pt: '6/5' });
    const lib = (): CardSpec[] => [written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' }), basic('Forest', 'My Forest'), written('Test Tower', 'Land', '', '{T}: Add {C}.')];
    const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));

    describe('basic landcycling', () => {
      it('reads whole', () => {
        for (const a of flats().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });

      it('discards the card and fetches a basic land to hand', () => {
        const t = playTable({ hands: [[flats()], []], libraries: [lib(), []] });
        const offered: string[] = [];
        const events = t.activate(0, 'Test Flats', 2, (p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from)); return pick('My Forest')(p, tt); });
        expect(t.sc.find('Test Flats').zone).toBe('graveyard');
        expect(offered).toStrictEqual(['My Forest']);
        expect(t.sc.find('My Forest').zone).toBe('hand');
        expect(shuffles(events)).toStrictEqual([0]);
      });

      it('cannot be activated from the battlefield', () => {
        const t = playTable({ battlefield: [[flats()], []], libraries: [lib(), []] });
        expect(() => t.activate(0, 'Test Flats', 2)).toThrow(/refused/);
      });
    });

    describe('"Channel — ..., discard this card"', () => {
      it('reads whole', () => {
        for (const a of beast().extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });

      it('from hand, a basic land enters tapped', () => {
        const t = playTable({ hands: [[beast()], []], libraries: [lib(), []] });
        t.activate(0, 'Test Beast', 1, pick('My Forest'));
        expect(t.sc.find('Test Beast').zone).toBe('graveyard');
        const land = t.sc.find('My Forest');
        expect([land.zone, land.status.tapped]).toStrictEqual(['battlefield', true]);
      });

      it('a library with no basic land: the card is still spent and the library shuffled', () => {
        const t = playTable({ hands: [[beast()], []], libraries: [[written('Test Tower', 'Land', '', '{T}: Add {C}.')], []] });
        const events = t.activate(0, 'Test Beast', 1);
        expect(t.sc.find('Test Beast').zone).toBe('graveyard');
        expect(shuffles(events)).toStrictEqual([0]);
      });
    });

    describe('typecycling written with a dash', () => {
      it.each(['Forestcycling—{2}', 'Basic landcycling—{1}', 'Swampcycling—{1}'])('%s reads whole', (text) => {
        for (const a of written('Test Cycler', 'Creature — Beast', '{4}{G}', text, { pt: '4/4' }).extra) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
      });
    });

    describe('mana from a card discarded out of the hand', () => {
      it('is left to the players: no way to activate it is offered', () => {
        const [a] = written('Test Spirit', 'Creature — Spirit', '{2}{G}', 'Discard this card: Add {G}.', { pt: '2/2' }).extra;
        expect(a!.conf).not.toBe('understood');
      });
    });
  });
});

describe('a death watched by name', () => {
  const man = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  it('brings the card back', () => {
    const card = read(written('Test Vow', 'Enchantment', '{1}', '{1}: Choose target creature with a counter on it. When that creature dies this turn, return that card to its owner\'s hand.'));
    const kill = written('Test Kill', 'Sorcery', '{1}', 'Destroy target creature.');
    const t = playTable({ pools: ['CC', ''], hands: [[kill], []], battlefield: [[card, placed(man('A'), { counters: { '+1/+1': 1 } })], []] });
    t.activate(0, 'Test Vow', 0, aimAt(['A']));
    t.settle();
    t.cast(0, 'Test Kill', aimAt(['A']));
    expect(t.sc.find('A').zone).toBe('hand');
  });
});

describe('a card that exiles itself from the graveyard', () => {
  const beast = (n: string, pt = '2/2', text = '') => written(n, 'Creature — Beast', '{1}', text, { pt });

  it.each([['When Test Ghoul dies, exile Test Ghoul from your graveyard.'], ['When Test Ghoul dies, destroy target creature. Exile Test Ghoul from your graveyard.']])('the dead source is the one exiled: %s', (text) => {
    const ghoul = written('Test Ghoul', 'Creature — Zombie', '{1}', text, { pt: '2/2' });
    const zap = written('Test Zap', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap], []], battlefield: [[ghoul], [beast('Ox')]] });
    t.cast(0, 'Test Zap', (p, tb) => (p.body.k === 'targets' ? aimAt(tb.sc.find('Test Ghoul').zone === 'battlefield' ? ['Test Ghoul'] : ['Ox'])(p, tb) : undefined));
    expect(t.sc.find('Test Ghoul').zone).toBe('exile');
  });
});
