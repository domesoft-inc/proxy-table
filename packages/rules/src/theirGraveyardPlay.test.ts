// "That player's graveyard" of the player spoken of (CR 608.2c, 404.1); a card chosen in a graveyard as the effect resolves, no target
// (CR 608.2d, 115.1); "at the beginning of the next cleanup step" (CR 514.3a, 603.7).
import { describe, expect, it } from 'vitest';
import type { Answer } from './prompts.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, countNamed, pick, playedWhole, readCard, say, written } from './testing/play.js';
import { basic, creature, sorcery } from './testing/scenario.js';

const word = (text: string) => readCard('Test Word', 'Sorcery', '{0}', text);
const conf = (text: string): string[] => written('Test Word', 'Sorcery', '{0}', text).extra.map((a) => a.conf);
const ox = (name: string) => creature(name, '{1}', 2, 2);
const says = (text: string) => { const a = word(text).extra[0]; return a ? explainAbility(a) : ''; };

describe("that player's graveyard", () => {
  const TEXT = "Target player discards a card. Then exile that player's graveyard.";
  it('goes with what was just discarded, and no other', () => {
    const t = playedWhole({ hands: [[word(TEXT)], [ox('Hand Ox')]], graveyards: [[ox('My Ox')], [ox('Far Ox')]] });
    t.cast(0, 'Test Word', aimAt([1]));
    expect(['Hand Ox', 'Far Ox', 'My Ox'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile', 'graveyard']);
    expect(says(TEXT)).toContain("Exile each card in that player's graveyard");
  });
  it.each([true, false])('a card of it onto the battlefield under your control: %s', (yes) => {
    const t = playedWhole({ hands: [[word("Target opponent mills two cards. You may put a creature card from that player's graveyard onto the battlefield under your control.")], []], libraries: [[], [ox('Far Ox'), sorcery('Page', '{1}'), sorcery('Page B', '{1}')]], graveyards: [[ox('My Ox')], []] });
    t.cast(0, 'Test Word', both(say(yes), pick('Far Ox'), aimAt([1])));
    expect([t.sc.find('Far Ox').zone, t.sc.find('Far Ox').controller, t.sc.find('My Ox').zone]).toStrictEqual(yes ? ['battlefield', 0, 'graveyard'] : ['graveyard', 1, 'graveyard']);
  });
  it('the card out of it is yours, the others are exiled', () => {
    const t = playedWhole({ hands: [[word("Put target creature card from an opponent's graveyard onto the battlefield under your control, then exile that player's graveyard.")], []], graveyards: [[ox('My Ox')], [ox('Far Ox'), sorcery('Page', '{1}')]] });
    t.cast(0, 'Test Word');
    expect(['Far Ox', 'Page', 'My Ox'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'exile', 'graveyard']);
  });
  it.each(["Exile that player's graveyard.", "Exile target creature. Then exile that player's hand."])('unread: %s', (text) => { expect(conf(text)).toContain('none'); });
});

describe('a card chosen in a graveyard', () => {
  it.each([['top', 2], ['bottom', 0]] as const)('on the %s of the library', (end, at) => {
    const t = playedWhole({ hands: [[word('You may put a creature card from your graveyard on ' + (end === 'top' ? 'top' : 'the bottom') + ' of your library.')], []], libraries: [[sorcery('Page', '{1}'), sorcery('Page B', '{1}')], []], graveyards: [[ox('My Ox')], [ox('Far Ox')]] });
    t.cast(0, 'Test Word', say(true));
    expect(t.sc.state.zones.library[0]?.indexOf(t.sc.id('My Ox'))).toBe(at);
    expect(t.sc.find('Far Ox').zone).toBe('graveyard');
  });
  it('by each opponent, and all of them come to you', () => {
    const asked: number[] = [];
    const t = playedWhole({ players: 3, hands: [[word('Each opponent chooses a creature card in their graveyard. Put those cards onto the battlefield under your control.')], [], []], graveyards: [[ox('My Ox')], [ox('Ox B'), ox('Ox C')], [ox('Ox D'), ox('Ox E')]] });
    t.cast(0, 'Test Word', (p): Answer | undefined => { if (p.body.k !== 'chooseObjects') return undefined; asked.push(p.seat); return { k: 'chooseObjects', objs: [...p.body.from].slice(0, 1) }; });
    expect(asked).toStrictEqual([1, 2]);
    expect(['Ox B', 'Ox C', 'Ox D', 'Ox E', 'My Ox'].map((n) => (t.sc.find(n).zone === 'battlefield' ? t.sc.find(n).controller : null)).filter((x) => x !== null)).toStrictEqual([0, 0]);
    expect(t.sc.find('My Ox').zone).toBe('graveyard');
  });
});

describe('the next cleanup step', () => {
  it('tokens live through the end step', () => {
    const t = playedWhole({ hands: [[word('Create two 2/2 white Knight creature tokens. Exile them at the beginning of the next cleanup step.')], []], libraries: [[sorcery('Page', '{1}')], [sorcery('Page B', '{1}'), sorcery('Page C', '{1}')]] });
    t.cast(0, 'Test Word');
    t.d.run((s) => s.turn.step === 'end', 400);
    expect(countNamed(t, 'Knight')).toBe(2);
    t.d.run((s) => s.turn.active === 1, 400);
    expect(countNamed(t, 'Knight')).toBe(0);
    expect(says('Create two 2/2 white Knight creature tokens. Exile them at the beginning of the next cleanup step.')).toContain('at the beginning of the next cleanup step');
  });
  it('a land that goes back to its hand', () => {
    const t = playedWhole({ hands: [[], []], battlefield: [[readCard('Test Ice', 'Land', '', "{1}, {T}: Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle. Return this land to its owner's hand at the beginning of the next cleanup step."), basic('Forest', 'F1')], []], libraries: [[basic('Forest', 'F2'), sorcery('Page', '{1}')], [sorcery('Page B', '{1}'), sorcery('Page C', '{1}')]] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Ice'), ability: 0 });
    t.settle(pick('F2'));
    expect([t.sc.find('F2').zone, t.sc.find('Test Ice').zone]).toStrictEqual(['battlefield', 'battlefield']);
    t.d.run((s) => s.turn.active === 1, 400);
    expect(t.sc.find('Test Ice').zone).toBe('hand');
  });
});
