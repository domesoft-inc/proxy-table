// Small faults of the card-text reader (issue 233), each played through the engine: what the words say happens, and the wordings beside them stay as they were.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser } from './testing/play.js';
import { beast, charm, gained, instant, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const typed = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);

describe('"enters from anywhere other than your hand" (CR 109.5)', () => {
  const watch = charm('Test Watch', 'Whenever a creature you control enters from anywhere other than your hand, you gain 1 life.');
  it("another player's hand is somewhere else", () => {
    const t = tableOf([[watch], []], { hands: [[sorcery('Test Lure', "Target opponent reveals their hand. You may put a creature card from it onto the battlefield under your control.")], [ox('Their Ox')]] });
    expect(gained(t, 0, () => t.cast(0, 'Test Lure', both(aimAt([1]), (p, x) => (p.seat === 0 ? pick('Their Ox')(p, x) : undefined))))).toBe(1);
    expect(t.sc.find('Their Ox').zone).toBe('battlefield');
  });
  it('your own hand is not', () => {
    const t = tableOf([[watch], []], { hands: [[sorcery('Test Door', 'You may put a creature card from your hand onto the battlefield.'), ox('Own Ox')], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Door', both(say(true), pick('Own Ox'))))).toBe(0);
    expect(t.sc.find('Own Ox').zone).toBe('battlefield');
  });
});

describe('"instead" on a line of its own, after a choice (CR 614.1a)', () => {
  const words = 'You gain 3 life. Return up to two creature cards from your graveyard to the battlefield.\nThreshold — If seven or more cards are in your graveyard, instead return all creature cards from your graveyard to the battlefield.';
  it.each([[7, 0], [2, 3]])('with %i cards there', (n, life) => {
    const t = tableOf([[], []], { hands: [[sorcery('Test Rising', words)], []], graveyards: [[ox('Old Ox'), ...wood('Y', n - 1)], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Rising', pick('Old Ox')))).toBe(life);
    expect(t.sc.find('Old Ox').zone).toBe('battlefield');
  });
});

describe('an ability that may put its own card from exile onto the battlefield works from there (CR 113.6m)', () => {
  it.each(['{3}: You may put ~ from exile onto the battlefield tapped.', '{3}: If you control an Ox, put ~ from exile onto the battlefield tapped.'])('%s', (words) => {
    const back = beast('Test Comeback', words.replace('~', 'Test Comeback'));
    const t = tableOf([[creature('Near Ox', '{1}', 1, 1, { subtypes: ['Ox'] })], []], { exile: [[back], []] });
    t.activate(0, 'Test Comeback', 0, say(true));
    expect(t.sc.find('Test Comeback').zone).toBe('battlefield');
  });
});

describe('"players you attacked this combat" (CR 508.1)', () => {
  const both3 = (words: string) => tableOf([[beast('Test Rider', words), ox('Test Ox')], [], []], { hands: [[], [readCard('Test Snipe', 'Instant', '{0}', 'Destroy target creature.')], []] });
  /** The ox that attacked the third player is destroyed while the ability waits. */
  const shot = (t: ReturnType<typeof both3>): void => {
    fight(t, [['Test Rider', 1], ['Test Ox', 2]], [], () => undefined);
  };
  it('counts a player whose only attacker has died since; "being attacked" does not', () => {
    for (const [words, life] of [['When Test Rider attacks, you gain life equal to the number of players you attacked this combat.', 2], ['When Test Rider attacks, you gain life equal to the number of players being attacked.', 1]] as const) {
      const t = both3(words);
      const before = t.life(0);
      // Everybody passes until the trigger is on the stack, and then the second player kills the ox.
      for (let i = 0; i < 200 && t.life(0) === before; i++) {
        const s = t.sc.state;
        if (s.pending) {
          const p = s.pending.prompts[0]!;
          if (p.body.k === 'attackers') t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Rider'), target: { player: 1 } }, { id: t.sc.id('Test Ox'), target: { player: 2 } }] } });
          else t.settle();
          continue;
        }
        if (s.zones.stack.length > 0 && s.turn.priority === 1 && t.sc.all('Test Snipe', { zone: 'hand' }).length > 0) { t.put(1, 'Test Snipe', aimAt(['Test Ox'])); continue; }
        t.d.pass(s.turn.priority!);
      }
      expect(t.sc.find('Test Ox').zone).toBe('graveyard');
      expect(t.life(0) - before).toBe(life);
    }
  });
  it('a plain attack on both counts two', () => {
    const t = both3('When Test Rider attacks, you gain life equal to the number of players you attacked this combat.');
    expect(gained(t, 0, () => shot(t))).toBe(2);
  });
});

describe('"you may look at an additional two cards each time you surveil" (CR 701.25)', () => {
  const more = charm('Test Lens', 'You may look at an additional two cards each time you surveil.');
  const toll = charm('Test Toll', 'Whenever you surveil, you lose 1 life for each card looked at while surveilling this way.');
  const look = sorcery('Test Look', 'Surveil 1.');
  it.each([[true, -3], [false, -1]])('asked where the cards are counted (%s)', (yes, life) => {
    const t = tableOf([[more, toll], []], { hands: [[look], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Look', say(yes)))).toBe(life);
  });
  it('each of two is asked about for itself', () => {
    let n = 0;
    const t = tableOf([[more, charm('Test Glass', 'You may look at an additional three cards each time you surveil.'), toll], []], { hands: [[look], []] });
    expect(gained(t, 0, () => t.cast(0, 'Test Look', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: n++ === 1 } : undefined)))).toBe(-4);
  });
  it('not asked where it makes no difference', () => {
    const t = tableOf([[more], []], { hands: [[look], []] });
    t.cast(0, 'Test Look');
    expect(t.asked.map((p) => p.body.k)).not.toContain('yesNo');
    expect(t.asked.find((p) => p.body.k === 'chooseObjects')?.body).toMatchObject({ max: 3 });
  });
});

describe('a card that is exiled instead of going to a graveyard, on a condition (CR 614.1a)', () => {
  const card = beast('Test Wisp', 'If Test Wisp would be put into a graveyard from anywhere, exile it instead during your turn.');
  it.each([[0, 'exile'], [1, 'graveyard']] as const)('discarded from a hand in the turn of player %i: %s', (active, zone) => {
    const t = tableOf([[], []], { hands: active === 0 ? [[card, sorcery('Test Rot', 'Each player discards a card.')], []] : [[card], [sorcery('Test Rot', 'Each player discards a card.')]], turn: { active, step: 'main1', priority: active } });
    t.cast(active, 'Test Rot');
    expect(t.sc.find('Test Wisp').zone).toBe(zone);
  });
});

describe('numbers chosen in secret are those numbers (CR 608.2d)', () => {
  it.each([['1, 2, or 3', '3', 3], ['2, 4, or 6', '4', 4]])('%s', (among, said, life) => {
    const t = tableOf([[], []], { hands: [[sorcery('Test Nerve', `Each player secretly chooses ${among}, then those numbers are revealed. Each player with the highest number loses that much life.`)], []] });
    const before = t.life(0);
    t.cast(0, 'Test Nerve', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.seat === 0 ? said : p.body.options[0] as string } : undefined));
    expect([before - t.life(0), before - t.life(1)]).toStrictEqual([life, 0]);
  });
  it('words are still told apart', () => {
    const t = tableOf([[], []], { hands: [[sorcery('Test Cell', 'Each opponent secretly chooses silence or snitch, then the choices are revealed. If each opponent chose silence, Test Cell deals 1 damage to each of them. If each opponent chose snitch, Test Cell deals 4 damage to each of them. Otherwise, Test Cell deals 6 damage to each opponent who chose silence.')], []] });
    const before = t.life(1);
    t.cast(0, 'Test Cell', typed('snitch'));
    expect(before - t.life(1)).toBe(4);
  });
});

describe('votes counted for creatures (CR 701.38)', () => {
  it('a land that was voted for gets nothing', () => {
    const words = 'Each player secretly votes for a permanent, then those votes are revealed. For each creature with one or more votes, put that many stun counters on it, then tap it.';
    const t = tableOf([[ox()], [basic('Forest', 'Test Wood')]], { hands: [[sorcery('Test Poll', words)], []] });
    t.cast(0, 'Test Poll', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [x.sc.id(p.seat === 0 ? 'Test Ox' : 'Test Wood')] } : undefined));
    expect([countersOf(t, 'Test Ox', 'stun'), t.sc.find('Test Ox').status.tapped, countersOf(t, 'Test Wood', 'stun'), t.sc.find('Test Wood').status.tapped]).toStrictEqual([1, true, 0, false]);
  });
});

describe('an Aura returned attached to a creature of your choice (CR 303.4i, 608.2d)', () => {
  const kite = readCard('Test Kite', 'Enchantment — Aura', '{1}', 'Enchant creature with flying\nEnchanted creature gets +1/+1.');
  const bird = (name: string) => creature(name, '{1}', 1, 1, { keywords: ['flying'] });
  const call = sorcery('Test Call', 'Return target Aura card from your graveyard to the battlefield attached to a creature you control.');
  it('only what it can enchant is offered', () => {
    const t = tableOf([[ox(), bird('Test Lark'), bird('Test Wren')], []], { hands: [[call], []], graveyards: [[kite], []] });
    t.cast(0, 'Test Call', both(aimAt(['Test Kite']), pick('Test Wren')));
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(asked?.body.k === 'chooseObjects' && t.names(asked.body.from)).toStrictEqual(['Test Lark', 'Test Wren']);
    expect(now(t, 'Test Wren').power).toBe(2);
  });
  it('with none it stays where it is', () => {
    const t = tableOf([[ox()], []], { hands: [[call], []], graveyards: [[kite], []] });
    t.cast(0, 'Test Call', aimAt(['Test Kite']));
    expect(t.sc.find('Test Kite').zone).toBe('graveyard');
  });
});

describe('"each player may shuffle their hand and graveyard into their library, then each player who does draws seven cards" (CR 608.2c)', () => {
  const words = 'Each player may shuffle their hand and graveyard into their library, then each player who does draws seven cards.';
  it('all of them have shuffled before anybody draws', () => {
    const t = tableOf([[], []], { hands: [[sorcery('Test Anew', words), ox('Mine')], [ox('Theirs')]] });
    const events = t.cast(0, 'Test Anew', say(true));
    const order = events.flatMap((e) => (e.e.k === 'zone' && (e.e.to === 'library' || (e.e.from === 'library' && e.e.to === 'hand')) ? [e.e.to] : []));
    expect(order.lastIndexOf('library')).toBeLessThan(order.indexOf('hand'));
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([7, 7]);
  });
  it('who declines draws nothing; who has no card to shuffle may do it all the same', () => {
    const t = tableOf([[], [], []], { players: 3, hands: [[sorcery('Test Anew', words), ox('Mine')], [], [ox('Kept')]] });
    t.cast(0, 'Test Anew', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat !== 2 } : undefined));
    expect([t.hand(0).length, t.hand(1).length, t.hand(2).length]).toStrictEqual([7, 7, 1]);
  });
});

describe('the greatest of what one player controls', () => {
  it('only what is tied for it can be chosen', () => {
    const t = tableOf([[], [ox('Small', 1, 1), ox('Big', 5, 5), ox('Grand', 5, 1)]], { hands: [[sorcery('Test Cull', 'Exile a creature with the greatest power among creatures target opponent controls.')], []] });
    const offered: string[][] = [];
    t.cast(0, 'Test Cull', both((p, x) => { if (p.body.k === 'chooseObjects') offered.push(x.names(p.body.from)); return undefined; }, both(aimAt([1]), pick('Grand'))));
    expect(offered).toStrictEqual([['Big', 'Grand']]);
    expect(t.sc.find('Grand').zone).toBe('exile');
  });
  it('"each opponent returns a nonland permanent with the greatest mana value"', () => {
    const t = tableOf([[], [creature('Cheap', '{1}', 1, 1), creature('Dear', '{5}', 1, 1)]], { hands: [[sorcery('Test Ebb', "Each opponent returns a nonland permanent they control with the greatest mana value among permanents they control to its owner's hand.")], []] });
    t.cast(0, 'Test Ebb');
    expect([t.sc.find('Cheap').zone, t.sc.find('Dear').zone]).toStrictEqual(['battlefield', 'hand']);
  });
});

describe('"the other" is the one that was not chosen (CR 608.2c)', () => {
  const stone = (name: string): CardSpec => creature(name, '{1}', 2, 2, { keywords: ['indestructible'] });
  it('also when what was chosen is still there', () => {
    const t = tableOf([[stone('Test One'), stone('Test Two')], []], { hands: [[sorcery('Test Coin', 'Choose two target creatures. Destroy one of them at random and put two +1/+1 counters on the other.')], []] });
    t.cast(0, 'Test Coin', aimAt(['Test One', 'Test Two']));
    expect([countersOf(t, 'Test One'), countersOf(t, 'Test Two')].sort()).toStrictEqual([0, 2]);
  });
  it('one exiled, counters on the other', () => {
    const t = tableOf([[ox('Test One'), ox('Test Two')], []], { hands: [[sorcery('Test Trade', 'Choose two target creatures you control. Exile one of those creatures and put two +1/+1 counters on the other.')], []] });
    t.cast(0, 'Test Trade', both(aimAt(['Test One', 'Test Two']), pick('Test One')));
    expect([t.sc.find('Test One').zone, countersOf(t, 'Test Two')]).toStrictEqual(['exile', 2]);
  });
  describe('of a sacrifice', () => {
    const words = "Choose two target creatures controlled by the same player. That player sacrifices one of them. Return the other to its owner's hand.";
    const rift = (...more: CardSpec[]): string[] => {
      const t = tableOf([[], [ox('Test One'), ox('Test Two'), ...more]], { hands: [[sorcery('Test Rift', words)], []] });
      t.cast(0, 'Test Rift', both(aimAt(['Test One', 'Test Two']), (p, x) => (p.body.k === 'chooseObjects' ? pick('Test Two')(p, x) : undefined)));
      return ['Test One', 'Test Two'].map((n) => t.sc.find(n).zone);
    };
    it('the one that is not sacrificed', () => expect(rift()).toStrictEqual(['hand', 'graveyard']));
    it('one that is not possible: none was chosen, so none is the other', () => {
      expect(rift(charm('Test Ward', "Creatures you control can't be sacrificed."))).toStrictEqual(['battlefield', 'battlefield']);
    });
  });
});

describe('damage a creature passes on is all dealt by it (CR 608.2h)', () => {
  it('its lifelink counts what the players are dealt too', () => {
    const words = 'Choose target creature. Whenever that creature is dealt damage this turn, it deals that much damage to each other creature and each player.';
    const t = tableOf([[creature('Test Leech', '{1}', 2, 9, { keywords: ['lifelink'] }), ox('Test Ox', 2, 9)], []], { hands: [[sorcery('Test Spread', words), instant('Test Spark', 'Test Spark deals 2 damage to target creature.')], []] });
    t.cast(0, 'Test Spread', aimAt(['Test Leech']));
    // 2 to the ox, 2 to each of two players: 6 gained, 2 lost.
    expect(gained(t, 0, () => t.cast(0, 'Test Spark', aimAt(['Test Leech'])))).toBe(4);
    expect(t.sc.find('Test Ox').damage).toBe(2);
  });
});

describe('"this way" says whose it was (CR 608.2c)', () => {
  const decks = (text: string) => tableOf([[], []], { hands: [[sorcery('Test Count', text)], []], libraries: [[ox('A1'), ox('A2'), ox('A3'), ...wood('Wood A')], [ox('B1'), ox('B2'), ...wood('Wood B')]] });
  const life = (text: string, seat = 0): number => { const t = decks(text); return gained(t, seat, () => t.cast(0, 'Test Count', aimAt([1]))); };
  it('"put into your graveyard", "into a graveyard"', () => {
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain life equal to the number of creature cards put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into a graveyard this way.')).toBe(5);
    expect(life('Mill three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Target opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
    expect(life('Each opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
  });
  it('"you drew", "drawn"', () => {
    expect(life('Each player draws two cards. You gain 1 life for each card you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain life equal to the number of cards you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain 1 life for each card drawn this way.')).toBe(4);
    expect(life('Draw two cards. You gain 1 life for each card you drew this way.')).toBe(2);
  });
});

describe('a hand and a graveyard exiled at once (CR 608.2c)', () => {
  const bell = charm('Test Bell', 'Whenever one or more cards are exiled, you gain 1 life.');
  it.each(["Exile all cards from target player's hand and graveyard.", 'Exile all cards from all hands and graveyards.', "Exile all cards from all opponents' hands and graveyards."])('%s', (words) => {
    const t = playedWhole({ battlefield: [[bell], []], hands: [[sorcery('Test Void', words)], [ox('In Hand')]], graveyards: [[], [ox('In Yard')]], libraries: [wood('A'), wood('B')] });
    const life = gained(t, 0, () => t.cast(0, 'Test Void', aimAt([1])));
    expect([t.sc.find('In Hand').zone, t.sc.find('In Yard').zone, life]).toStrictEqual(['exile', 'exile', 1]);
  });
  it('after another target the player is the second', () => {
    const t = tableOf([[], [ox('Gone')]], { hands: [[sorcery('Test Void', "Destroy target creature. Exile all cards from target player's hand and graveyard.")], [ox('In Hand')]] });
    t.cast(0, 'Test Void', aimAt(['Gone'], [1]));
    expect([t.sc.find('In Hand').zone, t.sc.find('Gone').zone]).toStrictEqual(['exile', 'exile']);
  });
});

describe('a creature chosen as the source dies (CR 608.2c)', () => {
  it.each([['The chosen creature gets +2/+2 until end of turn.', 4], ['The chosen creature gains trample until end of turn. The chosen creature gets +2/+2 until end of turn.', 4]])('%s', (words, power) => {
    const t = tableOf([[beast('Test Heir', 'When Test Heir dies, choose a creature you control. ' + words), ox(), ox('Test Cow')], []], { hands: [[instant('Test Axe', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Axe', both(aimAt(['Test Heir']), pick('Test Ox')));
    expect([now(t, 'Test Ox').power, now(t, 'Test Cow').power]).toStrictEqual([power, 2]);
  });
});

describe('a move with a target for the card and one for what it is attached to (CR 115.3)', () => {
  it('asks for both', () => {
    const wear = readCard('Test Wear', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature gets +1/+1.');
    const t = tableOf([[ox(), ox('Test Cow')], []], { hands: [[sorcery('Test Dress', 'Return target Aura card from your graveyard to the battlefield attached to target creature you control.')], []], graveyards: [[wear], []] });
    t.cast(0, 'Test Dress', aimAt(['Test Wear'], ['Test Cow']));
    expect([now(t, 'Test Ox').power, now(t, 'Test Cow').power]).toStrictEqual([2, 3]);
  });
});
