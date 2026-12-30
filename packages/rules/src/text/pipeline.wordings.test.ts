// Effect wordings from card text to the table, like pipeline.test.ts: every wording here is an
// invented card, compiled by the text compiler, played through engine.apply and checked in the
// game state. Nothing is given to the engine as data.
import { describe, expect, it } from 'vitest';
import { chars } from '../characteristics.js';
import type { Answer, Prompt } from '../prompts.js';
import type { ObjId } from '../state.js';
import { aimAt, both, fight, pick, playTable, say, type Chooser, type PlayTable, readCard } from '../testing/play.js';
import { basic, placed, type CardSpec } from '../testing/scenario.js';

/** A card whose every ability the compiler understood: the pipeline, not a fallback. */
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ogre = readCard('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const named = (t: PlayTable, name: string): ObjId[] => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name);
const abilityOf = (t: PlayTable, id: ObjId): number => chars(t.sc.state, t.sc.lib, id).abilities.findIndex((a) => a.ir.kind === 'activated');
/** Takes the default, and keeps the names of what a "choose among these" question offered, as they were when it was asked. */
const offered = (into: string[][]): Chooser => (prompt: Prompt, t: PlayTable): undefined => {
  if (prompt.body.k === 'chooseObjects') into.push(t.names(prompt.body.from).sort());
  return undefined;
};
const stats = (t: PlayTable, name: string): [number | null, number | null] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
/** Answers a "which of these" question by its position. */
const mode = (i: number): Chooser => (prompt: Prompt): Answer | undefined => (prompt.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);

describe('cards moved onto the battlefield (CR 110.2, 400.7, 508.4)', () => {
  it('"put target creature card from a graveyard onto the battlefield under its owner\'s control": its owner gets it', () => {
    const digger = readCard('Test Digger', 'Creature — Zombie', '{2}{B}', "{1}{B}: Put target creature card from a graveyard onto the battlefield under its owner's control.", '1/1');
    const t = playTable({ battlefield: [[digger], []], graveyards: [[], [bear]] });
    t.activate(0, 'Test Digger', abilityOf(t, t.sc.id('Test Digger')), aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), t.sc.find('Test Bear').controller]).toStrictEqual(['battlefield', 1]);
  });

  it('"... from a graveyard to the battlefield under your control": you get it, whoever owns it', () => {
    const thief = readCard('Test Graverobber', 'Sorcery', '{3}{B}', 'Return target creature card from a graveyard to the battlefield under your control.');
    const t = playTable({ hands: [[thief], []], graveyards: [[], [bear]] });
    t.cast(0, 'Test Graverobber', aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), t.sc.find('Test Bear').controller, t.sc.find('Test Bear').owner]).toStrictEqual(['battlefield', 0, 1]);
  });

  it('"return ... to the battlefield tapped and attacking": it attacks without having been declared', () => {
    const captain = readCard('Test Captain', 'Creature — Human', '{2}{W}', 'Whenever Test Captain attacks, return target creature card from your graveyard to the battlefield tapped and attacking.', '2/2');
    const t = playTable({ battlefield: [[captain], []], graveyards: [[bear], []] });
    const events = fight(t, [['Test Captain', 1]], [], aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), t.sc.find('Test Bear').status.tapped]).toStrictEqual(['battlefield', true]);
    // Both dealt their combat damage; only the captain was declared as an attacker.
    expect(t.life(1)).toBe(36);
    expect(events.filter((ev) => ev.e.k === 'attack')).toHaveLength(1);
  });

  it('"tapped and attacking" outside combat: it just enters tapped', () => {
    const rouse = readCard('Test Rouse', 'Sorcery', '{1}{B}', 'Return target creature card from your graveyard to the battlefield tapped and attacking.');
    const t = playTable({ hands: [[rouse], []], graveyards: [[bear], []] });
    t.cast(0, 'Test Rouse', aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), t.sc.find('Test Bear').status.tapped, t.sc.state.turn.combat]).toStrictEqual(['battlefield', true, null]);
  });

  it('"exile ..., then return it to the battlefield tapped under its owner\'s control at the beginning of the next end step": exiled now, back later', () => {
    const rest = readCard('Test Rest', 'Instant', '{W}', "Exile target creature you control, then return it to the battlefield tapped under its owner's control at the beginning of the next end step. You gain 3 life.");
    const t = playTable({ hands: [[rest], []], battlefield: [[bear], []], libraries: [[cub, relic], [cub, relic]] });
    t.cast(0, 'Test Rest', aimAt(['Test Bear']));
    expect([zoneOf(t, 'Test Bear'), t.life(0), t.sc.state.delayed.length]).toStrictEqual(['exile', 43, 1]);
    t.d.run((s) => s.turn.active === 1);
    expect([zoneOf(t, 'Test Bear'), t.sc.find('Test Bear').status.tapped]).toStrictEqual(['battlefield', true]);
  });

  it('"you may put a land card from your hand onto the battlefield tapped": chosen in private, and no land play is used', () => {
    const ramp = readCard('Test Sprawl', 'Sorcery', '{1}{G}', 'You may put a land card from your hand onto the battlefield tapped.');
    const t = playTable({ hands: [[ramp, basic('Forest'), basic('Island'), bear], []] });
    const seen: string[][] = [];
    t.cast(0, 'Test Sprawl', both(say(true), offered(seen), pick('Island')));
    expect([t.asked.find((p) => p.body.k === 'chooseObjects')?.private, seen]).toStrictEqual([true, [['Forest', 'Island']]]);
    expect([zoneOf(t, 'Island'), t.sc.find('Island').status.tapped, zoneOf(t, 'Forest'), t.sc.state.players[0]?.landsPlayed]).toStrictEqual(['battlefield', true, 'hand', 0]);
    const no = playTable({ hands: [[ramp, basic('Forest')], []] });
    no.cast(0, 'Test Sprawl', say(false));
    expect(zoneOf(no, 'Forest')).toBe('hand');
  });
});

describe('counters and amounts counted in counters (CR 122.1, 608.2h)', () => {
  it('a counter with a name of two words', () => {
    const forge = readCard('Test Forge', 'Artifact', '{2}', '{T}: Put a storm cloud counter on target artifact you control.');
    const t = playTable({ battlefield: [[forge, relic], []] });
    t.activate(0, 'Test Forge', abilityOf(t, t.sc.id('Test Forge')), aimAt(['Test Relic']));
    expect(t.sc.find('Test Relic').counters).toStrictEqual({ 'storm cloud': 1 });
  });

  it('"it gets -0/-1 until end of turn for each +1/+1 counter on it"', () => {
    const brute = readCard('Test Brute', 'Creature — Ogre', '{2}{R}', 'Whenever Test Brute attacks, it gets -0/-1 until end of turn for each +1/+1 counter on it.', '2/4');
    const t = playTable({ battlefield: [[placed(brute, { counters: { '+1/+1': 2 } })], []] });
    expect(stats(t, 'Test Brute')).toStrictEqual([4, 6]);
    fight(t, [['Test Brute', 1]]);
    expect(stats(t, 'Test Brute')).toStrictEqual([4, 4]);
  });

  it('"Sacrifice ~: Add {R} for each pressure counter on ~": counted as it last was', () => {
    const keg = readCard('Test Keg', 'Artifact', '{1}', 'Sacrifice Test Keg: Add {R} for each pressure counter on Test Keg.');
    const t = playTable({ battlefield: [[placed(keg, { counters: { pressure: 3 } })], []], pools: ['', ''] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Keg'), ability: abilityOf(t, t.sc.id('Test Keg')), choice: null });
    expect(zoneOf(t, 'Test Keg')).toBe('graveyard');
    expect(t.sc.state.players[0]?.pool.map((m) => m.type)).toStrictEqual(['R', 'R', 'R']);
  });
});

describe('what another player is told to do (CR 608.2c, 701.21, 701.23)', () => {
  it('"that player loses 1 life, searches their library for a land card, puts it into their hand, then shuffles": one player all along', () => {
    const tutor = readCard('Test Bargain', 'Enchantment', '{1}{B}', 'Whenever an opponent casts a spell, that player loses 1 life, searches their library for a land card, puts it into their hand, then shuffles.');
    const t = playTable({ battlefield: [[tutor], []], hands: [[], [bolt]], libraries: [[bear], [bear, basic('Forest'), cub]] });
    t.d.pass(0);
    t.cast(1, 'Test Bolt', both(aimAt([0]), pick('Forest')));
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.private])).toStrictEqual([[1, true]]);
    expect([t.life(1), t.names(t.hand(1)), t.sc.state.zones.library[1]?.length]).toStrictEqual([39, ['Forest'], 2]);
  });

  it('"target player discards a card, then draws a card": the same player does both (never you)', () => {
    const swap = readCard('Test Swap', 'Sorcery', '{1}{U}', 'Target player discards a card, then draws a card.');
    const t = playTable({ hands: [[swap, relic], [bear]], libraries: [[ogre], [cub]] });
    t.cast(0, 'Test Swap', aimAt([1]));
    expect([t.names(t.hand(1)), t.names(t.hand(0)), zoneOf(t, 'Test Bear')]).toStrictEqual([['Test Cub'], ['Test Relic'], 'graveyard']);
  });

  it('"target opponent sacrifices all artifacts they control. Destroy all lands that player controls. That player discards their hand."', () => {
    const ruin = readCard('Test Ruin', 'Sorcery', '{4}{B}{B}', 'Target opponent sacrifices all artifacts they control. Destroy all lands that player controls. That player discards their hand.');
    const t = playTable({ hands: [[ruin], [bear, cub]], battlefield: [[again(relic, 'My Relic'), basic('Island')], [relic, again(relic, 'Other Relic'), basic('Forest'), ogre]] });
    t.cast(0, 'Test Ruin');
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(0);
    expect(['Test Relic', 'Other Relic', 'Forest', 'Test Bear', 'Test Cub'].map((n) => zoneOf(t, n))).toStrictEqual(['graveyard', 'graveyard', 'graveyard', 'graveyard', 'graveyard']);
    expect(['My Relic', 'Island', 'Test Ogre'].map((n) => zoneOf(t, n))).toStrictEqual(['battlefield', 'battlefield', 'battlefield']);
  });

  it('"target opponent sacrifices a land and a creature they control": one of each, their choice', () => {
    const toll = readCard('Test Toll', 'Sorcery', '{2}{B}', 'Target opponent sacrifices a land and a creature they control.');
    const t = playTable({ hands: [[toll], []], battlefield: [[bear], [basic('Forest'), ogre, cub]] });
    t.cast(0, 'Test Toll', pick('Test Cub'));
    expect(['Forest', 'Test Cub', 'Test Ogre', 'Test Bear'].map((n) => zoneOf(t, n))).toStrictEqual(['graveyard', 'graveyard', 'battlefield', 'battlefield']);
  });

  it.each([[true, 0], [false, 1]])('"create a 1/1 white Bird token with flying unless they pay {2}": paid %s', (pays, birds) => {
    const watch = readCard('Test Watch', 'Enchantment', '{1}{W}', 'Whenever an opponent casts a spell, create a 1/1 white Bird token with flying unless they pay {2}.');
    const t = playTable({ battlefield: [[watch], []], hands: [[], [bolt]] });
    t.d.pass(0);
    t.cast(1, 'Test Bolt', both(aimAt([0]), say(pays)));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([1]);
    expect(named(t, 'Bird')).toHaveLength(birds);
  });

  it('"sacrifice equipped creature"', () => {
    const curse = readCard('Test Shackles', 'Artifact — Equipment', '{1}', 'Whenever equipped creature attacks, sacrifice equipped creature and put a rust counter on Test Shackles.\nEquip {1}');
    const t = playTable({ battlefield: [[curse, bear], []] });
    t.activate(0, 'Test Shackles', abilityOf(t, t.sc.id('Test Shackles')), aimAt(['Test Bear']));
    fight(t, [['Test Bear', 1]]);
    expect([zoneOf(t, 'Test Bear'), t.sc.find('Test Shackles').counters, t.life(1)]).toStrictEqual(['graveyard', { rust: 1 }, 40]);
  });
});

describe('cards in hand and library (CR 701.9, 701.23, 116.2)', () => {
  it('"you may discard a black card. If you do, ...": only a black card can be discarded', () => {
    const black = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name, colors: ['B'] } });
    const cutter = readCard('Test Cutter', 'Creature — Rogue', '{1}{B}', 'Whenever Test Cutter deals combat damage to a player, you may discard a black card. If you do, it deals 1 damage to target creature.', '1/1');
    const t = playTable({ battlefield: [[cutter], [cub]], hands: [[bear, black(bear, 'Test Shade'), black(cub, 'Test Wisp')], []] });
    const seen: string[][] = [];
    fight(t, [['Test Cutter', 1]], [], both(say(true), aimAt(['Test Cub']), offered(seen), pick('Test Wisp')));
    expect(seen).toStrictEqual([['Test Shade', 'Test Wisp']]);
    expect([zoneOf(t, 'Test Wisp'), zoneOf(t, 'Test Shade'), zoneOf(t, 'Test Bear'), zoneOf(t, 'Test Cub')]).toStrictEqual(['graveyard', 'hand', 'hand', 'graveyard']);
  });

  it('"search your library for a Bear, Ogre or an Elf card, reveal it and put it into your hand, then shuffle"', () => {
    const call = readCard('Test Call', 'Sorcery', '{1}{G}', 'Search your library for a Bear, Ogre or an Elf card, reveal it and put it into your hand, then shuffle.');
    const t = playTable({ hands: [[call], []], libraries: [[relic, ogre, bear, basic('Forest')], []] });
    const seen: string[][] = [];
    t.cast(0, 'Test Call', both(offered(seen), pick('Test Ogre')));
    expect(seen).toStrictEqual([['Test Bear', 'Test Ogre']]);
    expect(t.names(t.hand(0))).toStrictEqual(['Test Ogre']);
  });

  it('"search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle"', () => {
    const reach = readCard('Test Reach', 'Sorcery', '{2}{G}', 'Search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle.');
    const t = playTable({ hands: [[reach], []], libraries: [[basic('Forest'), bear, basic('Island'), basic('Swamp')], []] });
    t.cast(0, 'Test Reach', pick('Forest', 'Swamp'));
    expect([zoneOf(t, 'Forest'), zoneOf(t, 'Swamp'), zoneOf(t, 'Island'), t.sc.find('Forest').status.tapped]).toStrictEqual(['battlefield', 'battlefield', 'library', true]);
  });

  it('"Scry 1, then exile the top card of your library. Until the end of your next turn, you may play that card.": through that turn', () => {
    const seer = readCard('Test Seer', 'Creature — Wizard', '{1}{U}', '{1}{U}: Scry 1, then exile the top card of your library. Until the end of your next turn, you may play that card.', '1/1');
    const pile = [bear, cub, ogre, relic, again(bear, 'Bear Two'), again(bear, 'Bear Three')];
    const t = playTable({ battlefield: [[seer], []], libraries: [pile, pile.map((c) => again(c, 'Their ' + c.card.name))] });
    t.activate(0, 'Test Seer', abilityOf(t, t.sc.id('Test Seer')));
    expect(zoneOf(t, 'Test Bear')).toBe('exile');
    const mayPlay = (): boolean => t.sc.state.ruleEffects.some((e) => e.rule === 'mayPlay' && e.controller === 0);
    expect(mayPlay()).toBe(true);
    const first = t.sc.state.turn.number;
    // Still there during the opponent's turn and all through the player's next one ...
    t.d.run((s) => s.turn.active === 1);
    expect(mayPlay()).toBe(true);
    t.d.run((s) => s.turn.active === 0 && s.turn.number > first && s.turn.step === 'main2');
    expect(mayPlay()).toBe(true);
    // ... and gone once that turn has ended.
    t.d.run((s) => s.turn.active === 1 && s.turn.number > first + 1);
    expect(mayPlay()).toBe(false);
  });

  it('"you may exile the top two cards of your library. You may play those cards this turn."', () => {
    const scout = readCard('Test Pathfinder', 'Creature — Scout', '{1}{R}', 'Whenever Test Pathfinder deals combat damage to a player, you may exile the top two cards of your library. You may play those cards this turn.', '1/1');
    const yes = playTable({ battlefield: [[scout], []], libraries: [[bear, cub, ogre], []] });
    fight(yes, [['Test Pathfinder', 1]], [], say(true));
    expect([zoneOf(yes, 'Test Bear'), zoneOf(yes, 'Test Cub'), zoneOf(yes, 'Test Ogre')]).toStrictEqual(['exile', 'exile', 'library']);
    expect(yes.sc.state.ruleEffects.filter((e) => e.rule === 'mayPlay').map((e) => [e.duration, e.objs.length])).toStrictEqual([['untilEOT', 2]]);
    const no = playTable({ battlefield: [[scout], []], libraries: [[bear, cub, ogre], []] });
    fight(no, [['Test Pathfinder', 1]], [], say(false));
    expect(zoneOf(no, 'Test Bear')).toBe('library');
  });
});

describe('other wordings', () => {
  it('"you gain life equal to the damage dealt"', () => {
    const leech = readCard('Test Leech', 'Creature — Leech', '{1}{B}', 'Whenever Test Leech deals damage to a player, you gain life equal to the damage dealt.', '3/1');
    const t = playTable({ battlefield: [[leech], []] });
    fight(t, [['Test Leech', 1]]);
    expect([t.life(0), t.life(1)]).toStrictEqual([43, 37]);
  });

  it('"tap or untap target permanent": chosen as it resolves', () => {
    const lever = readCard('Test Lever', 'Artifact', '{1}', '{1}: Tap or untap target permanent.');
    const t = playTable({ battlefield: [[lever, bear], []] });
    const use = (i: number): void => { t.activate(0, 'Test Lever', abilityOf(t, t.sc.id('Test Lever')), both(aimAt(['Test Bear']), mode(i))); };
    use(0);
    expect(t.sc.find('Test Bear').status.tapped).toBe(true);
    use(1);
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    // Untapping what is untapped does nothing.
    use(1);
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    const asked = t.asked.filter((p) => p.body.k === 'modes');
    expect([asked.length, asked[0]?.body.k === 'modes' ? asked[0].body.texts : []]).toStrictEqual([3, ['Tap', 'Untap']]);
  });

  it('"deals 2 damage to each creature you don\'t control and each opponent"', () => {
    const blaze = readCard('Test Blaze', 'Sorcery', '{2}{R}', "Test Blaze deals 2 damage to each creature you don't control and each opponent.");
    const t = playTable({ players: 3, hands: [[blaze], [], []], battlefield: [[bear], [again(bear, 'Their Bear')], [ogre]] });
    t.cast(0, 'Test Blaze');
    expect([zoneOf(t, 'Test Bear'), zoneOf(t, 'Their Bear'), t.sc.find('Test Ogre').damage, t.life(0), t.life(1), t.life(2)]).toStrictEqual(['battlefield', 'graveyard', 2, 40, 38, 38]);
  });

  it('"any number of target creatures each gain flying": none, or several', () => {
    const lift = readCard('Test Lift', 'Instant', '{U}', 'Until end of turn, any number of target creatures each gain flying.');
    const t = playTable({ hands: [[lift, again(lift, 'Other Lift')], []], battlefield: [[bear, cub, ogre], []] });
    t.cast(0, 'Test Lift', aimAt(['Test Bear', 'Test Ogre']));
    const flies = (name: string): boolean => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'flying');
    expect([flies('Test Bear'), flies('Test Cub'), flies('Test Ogre')]).toStrictEqual([true, false, true]);
    t.cast(0, 'Other Lift', aimAt([]));
    expect(flies('Test Cub')).toBe(false);
  });

  it('an Equipment token with a quoted ability and "equip {2}"', () => {
    const smith = readCard('Test Smith', 'Creature — Dwarf', '{1}{R}', 'When Test Smith enters, create a colorless Equipment artifact token named Iron Hoop with "Equipped creature gets +1/+1" and equip {2}.', '1/1');
    const t = playTable({ hands: [[smith], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Smith');
    const [hoop] = named(t, 'Iron Hoop');
    expect(hoop).toBeDefined();
    const d = chars(t.sc.state, t.sc.lib, hoop as ObjId);
    expect([d.types, d.subtypes, d.colors, d.power]).toStrictEqual([['artifact'], ['Equipment'], [], null]);
    t.d.act(0, { t: 'activate', obj: hoop as ObjId, ability: abilityOf(t, hoop as ObjId) });
    t.settle(aimAt(['Test Bear']));
    expect(stats(t, 'Test Bear')).toStrictEqual([3, 3]);
  });
});
