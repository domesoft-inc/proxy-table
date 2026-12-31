// Searching another player's cards (CR 701.23, 701.24): a card put onto the battlefield under your
// control, cards of one name exiled from graveyard, hand and library, a card name chosen (CR 201.4).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const pay: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const ox = (name = 'Test Ox') => creature(name, '{1}', 2, 2);
const sorcery = (text: string) => readCard('Test Raid', 'Sorcery', '{1}', text);
const count = (t: PlayTable, zone: 'library' | 'hand' | 'graveyard', name: string, seat = 1): number => t.names(t.sc.state.zones[zone][seat] ?? []).filter((n) => n === name).length;
const exiled = (t: PlayTable): string[] => Object.values(t.sc.state.objects).filter((o) => o.zone === 'exile').map((o) => t.names([o.id])[0] as string).sort();
const asks = (t: PlayTable) => t.asked.find((p) => p.title === "searching another player's cards");
const named = (name: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: name } : undefined);

describe('one card out of a library', () => {
  const raid = () => sorcery("Search target opponent's library for a creature card and put that card onto the battlefield under your control. Then that player shuffles.");
  const table = () => playTable({ hands: [[raid()], []], libraries: [[ox('Test Own')], [basic('Forest'), ox(), basic('Island')]] });
  it('only what is described is offered, to you alone, and it is yours on the battlefield', () => {
    const t = table();
    t.cast(0, 'Test Raid', both(pay, aimAt([1])));
    const q = asks(t);
    expect(q).toMatchObject({ seat: 0, private: true, body: { k: 'chooseObjects', min: 0, max: 1 } });
    expect(q?.body.k === 'chooseObjects' ? q.body.from.length : 0).toBe(1);
    const got = t.sc.find('Test Ox');
    expect([got.zone, got.controller, got.owner, t.sc.state.zones.library[1]?.length]).toStrictEqual(['battlefield', 0, 1, 2]);
  });
  it('a card with a stated quality need not be found (CR 701.23b)', () => {
    const t = table();
    t.cast(0, 'Test Raid', both(both(pay, aimAt([1])), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined)));
    expect(count(t, 'library', 'Test Ox')).toBe(1);
  });
  it('three cards of no stated quality must be found, as many as there are (CR 701.23d)', () => {
    const t = playTable({ hands: [[sorcery("Search target player's library for three cards and exile them. Then that player shuffles.")], []], libraries: [[], [basic('Forest'), ox()]] });
    t.cast(0, 'Test Raid', both(pay, aimAt([1])));
    expect(asks(t)?.body).toMatchObject({ min: 2, max: 2 });
    expect(exiled(t)).toStrictEqual(['Forest', 'Test Ox']);
  });
  it('up to X cards, X said there', () => {
    const t = playTable({ hands: [[sorcery("Search target player's library for up to X cards, where X is the number of Swamps you control, and exile them. Then that player shuffles.")], []], battlefield: [[placed(basic('Swamp'), {})], []], libraries: [[], [basic('Forest'), ox()]] });
    t.cast(0, 'Test Raid', both(pay, aimAt([1])));
    expect(exiled(t).length).toBe(1);
  });
});

describe('every card of a name', () => {
  const zones = { libraries: [[ox()], [ox(), basic('Forest'), ox('Test Bear')]], hands: [[] as ReturnType<typeof ox>[], [ox(), ox('Test Bear')]], graveyards: [[], [ox()]] };
  it('of what was exiled, from its controller', () => {
    const t = playTable({ ...zones, hands: [[sorcery("Exile target creature. Search its controller's graveyard, hand, and library for all cards with the same name as that creature and exile them. Then that player shuffles.")], zones.hands[1]!], battlefield: [[], [placed(ox(), {})]] });
    const target = t.sc.state.zones.battlefield[0] as string;
    t.cast(0, 'Test Raid', both(pay, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: target }]] } : undefined)));
    expect(exiled(t)).toStrictEqual(['Test Ox', 'Test Ox', 'Test Ox', 'Test Ox']);
    expect([count(t, 'library', 'Test Ox', 0), count(t, 'hand', 'Test Bear')]).toStrictEqual([1, 1]);
  });
  it('"all" leaves no choice in the graveyard, where everyone can see (CR 701.23b)', () => {
    const t = playTable({ ...zones, hands: [[sorcery("Exile target creature. Search its controller's graveyard, hand, and library for all cards with the same name as that creature and exile them. Then that player shuffles.")], zones.hands[1]!], battlefield: [[], [placed(ox(), {})]] });
    const target = t.sc.state.zones.battlefield[0] as string;
    t.cast(0, 'Test Raid', both(pay, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: target }]] } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined)));
    expect([exiled(t).length, count(t, 'hand', 'Test Ox'), count(t, 'library', 'Test Ox')]).toStrictEqual([2, 1, 1]);
  });
  it('of a card in a graveyard that is no basic land', () => {
    const t = playTable({ ...zones, hands: [[sorcery("Choose target card in a graveyard other than a basic land card. Search its owner's graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles.")], zones.hands[1]!], graveyards: [[basic('Swamp')], [ox()]] });
    t.cast(0, 'Test Raid', pay);
    const offered = JSON.stringify(t.asked.find((p) => p.body.k === 'targets')?.body ?? null);
    expect(offered).not.toContain(t.sc.id('Swamp'));
    expect(exiled(t)).toStrictEqual(['Test Ox', 'Test Ox', 'Test Ox']);
  });
  it('of the name chosen; those from hand are drawn again', () => {
    const t = playTable({ ...zones, hands: [[sorcery("Choose a nonland card name. Search target opponent's graveyard, hand, and library for up to four cards with that name and exile them. That player shuffles, then draws a card for each card exiled from their hand this way.")], zones.hands[1]!] });
    t.cast(0, 'Test Raid', both(both(pay, aimAt([1])), named('test ox')));
    expect(exiled(t)).toStrictEqual(['Test Ox', 'Test Ox', 'Test Ox']);
    expect([t.hand(1).length, t.sc.state.zones.library[1]?.length]).toStrictEqual([2, 1]);
  });
  it('a land named where a nonland card name is asked for finds nothing (CR 201.4a)', () => {
    const t = playTable({ ...zones, hands: [[sorcery("Choose a nonland card name. Search target player's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles.")], zones.hands[1]!] });
    t.cast(0, 'Test Raid', both(both(pay, aimAt([1])), named('Forest')));
    expect([exiled(t), count(t, 'library', 'Forest')]).toStrictEqual([[], 1]);
  });
});

describe('a target player searches their own library', () => {
  it('that player looks, chooses and has the land', () => {
    const t = playTable({ hands: [[sorcery('Target player searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles.')], []], libraries: [[basic('Swamp')], [basic('Forest'), ox()]] });
    t.cast(0, 'Test Raid', both(both(pay, aimAt([1])), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    expect(t.asked.find((p) => p.body.k === 'chooseObjects')).toMatchObject({ seat: 1, private: true });
    expect([t.sc.find('Forest').zone, t.sc.find('Forest').controller, t.sc.find('Forest').status.tapped, t.sc.find('Swamp').zone]).toStrictEqual(['battlefield', 1, true, 'library']);
  });
});

describe('a target and all others with its name (CR 201.2)', () => {
  const field = () => [[placed(ox(), {})], [placed(ox(), {}), placed(ox(), {}), placed(ox('Test Bear'), {})]];
  const hit = (text: string): string[] => {
    const t = playTable({ hands: [[sorcery(text)], []], battlefield: field() });
    const target = t.sc.state.zones.battlefield[1] as string;
    t.cast(0, 'Test Raid', both(pay, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: target }]] } : undefined)));
    return t.names(t.sc.state.zones.battlefield).sort();
  };
  it.each([
    'Exile target creature and all other creatures with the same name as that creature.',
    'Target creature and all other creatures with the same name as that creature get -2/-2 until end of turn.',
    'Test Raid deals 2 damage to target creature and each other creature with the same name as that creature.',
    "Return target creature and all other creatures with the same name as that creature to their owners' hands.",
  ])('%s', (text) => {
    expect(hit(text)).toStrictEqual(['Test Bear']);
  });
  it('only what that word names: not the others of one player, not with two targets', () => {
    for (const text of ['Exile target creature and all other creatures its controller controls with the same name as that creature.', 'Exile up to two target creatures and all other creatures with the same name as that creature.']) {
      expect(written('Test Odd', 'Sorcery', '{3}', text).extra.every(isAutomatic)).toBe(false);
    }
  });
});

describe('in words, and what is not read', () => {
  it.each([
    "Search target opponent's library for an artifact card and put that card onto the battlefield under your control. Then that player shuffles.",
    "Choose a creature card name. Search target opponent's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles.",
  ])('what is explained is read back the same: %s', (text) => {
    const said = sorcery(text).extra.map((a) => explainAbility(a)).join('\n');
    const steps = (s: string) => written('Test Raid', 'Sorcery', '{1}', s).extra.map((a) => ('effect' in a ? a.effect : a));
    expect(steps(said)).toStrictEqual(steps(text));
  });
  it.each([
    // No shuffle said; another end; whose cards; a name nobody chose.
    "Search target opponent's library for a creature card and exile it.",
    "Search target opponent's library for a card and exile it face down. Then that player shuffles.",
    "Search target opponent's library and hand for a card and exile it. Then that player shuffles.",
    "Search target opponent's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles.",
    "Search target opponent's library for a creature card you own and exile it. Then that player shuffles.",
    "Search target opponent's library for all cards with the same name as that card and exile them. Then that player shuffles.",
  ])('%s', (text) => {
    const read = written('Test Odd', 'Sorcery', '{3}', text).extra;
    expect(read.length > 0 && read.every(isAutomatic)).toBe(false);
  });
});
