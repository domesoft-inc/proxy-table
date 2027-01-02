// "As this land enters, you may reveal a Dragon card from your hand. This land enters tapped unless
// you revealed a Dragon card this way or you control a Dragon." (CR 614.1c, 614.12), from invented
// card text: untapped with a Dragon on the battlefield, untapped for a card revealed, tapped otherwise.
import { describe as logLine } from './log.js';
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import { pick, playTable, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';

const TEXT = 'As this land enters, you may reveal a Dragon card from your hand. This land enters tapped unless you revealed a Dragon card this way or you control a Dragon.\nAs this land enters, choose a color.\n{T}: Add one mana of the chosen color.';
const temple = (): CardSpec => {
  const card = written('Wyrm Shrine', 'Land', '', TEXT);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const whelp = written('Test Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' });
const ogre = written('Test Ogre', 'Creature — Ogre', '{R}', '', { pt: '2/2' });
// The card type line makes a Dragon, not the name.
const named = written('Dragon Fodder Test', 'Sorcery', '{R}', 'Draw a card.');
const revealing = (p: Prompt): boolean => /^deciding whether to reveal a card as /.test(p.title);
const play = (t: PlayTable, choose = pick()): GameEvent[] => [...t.d.act(0, { t: 'playLand', obj: t.sc.id('Wyrm Shrine') } as never).events, ...t.settle(choose)];
const reveals = (events: readonly GameEvent[]) => events.filter((ev) => ev.e.k === 'reveal');

describe('the reader', () => {
  it('reads the two sentences as one replacement of its own entering, and says them back', () => {
    const [a] = temple().extra;
    expect(a).toMatchObject({ kind: 'replacement', rep: { event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' }, unlessReveal: { subtypes: ['Dragon'] }, unless: { c: 'controls', filter: { subtypes: ['Dragon'] } } } });
    expect(explainAbility(a!)).toBe('As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed a Dragon card this way or you control a Dragon.');
  });
});

describe('enters tapped unless a card is revealed or a permanent is controlled (CR 614.1c)', () => {
  it('a Dragon card revealed: everyone is shown it, and the land is untapped', () => {
    const t = playTable({ hands: [[temple(), whelp, ogre, named], []] });
    const events = play(t, pick('Test Whelp'));
    const asked = t.asked.find(revealing)!;
    // Only a card with the type can be revealed, whatever its name says.
    expect(asked.body.k === 'chooseObjects' ? [asked.seat, asked.private, asked.body.from.length] : []).toStrictEqual([0, true, 1]);
    expect(t.sc.find('Wyrm Shrine')).toMatchObject({ zone: 'battlefield', status: { tapped: false } });
    expect(reveals(events)).toMatchObject([{ e: { to: 'all', objs: [t.sc.id('Test Whelp')] } }]);
    // The log names it; in the hand it is hidden again (CR 701.20a).
    expect(reveals(events).map((e) => logLine(t.sc.state, t.sc.lib, e, ['A', 'B']))).toStrictEqual(['Revealed to everyone: Test Whelp.']);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Whelp');
  });

  it('nothing revealed (the default): it is tapped, and nobody sees a card', () => {
    const t = playTable({ hands: [[temple(), whelp], []] });
    const events = play(t);
    expect(t.asked.filter(revealing)).toHaveLength(1);
    expect(t.sc.find('Wyrm Shrine').status.tapped).toBe(true);
    expect(reveals(events)).toHaveLength(0);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1))).not.toContain('Test Whelp');
  });

  it('no Dragon card in hand: the question is still asked, with nothing to reveal, and the land is tapped', () => {
    const t = playTable({ hands: [[temple(), ogre], []] });
    play(t);
    const asked = t.asked.find(revealing)!;
    expect(asked.body.k === 'chooseObjects' ? asked.body.from : null).toStrictEqual([]);
    expect(t.sc.find('Wyrm Shrine').status.tapped).toBe(true);
  });

  it('a Dragon on the battlefield: untapped, and nothing is asked', () => {
    const t = playTable({ hands: [[temple(), whelp], []], battlefield: [[written('Test Wyrm', 'Creature — Dragon', '{R}', '', { pt: '3/3' })], []] });
    play(t);
    expect(t.asked.filter(revealing)).toHaveLength(0);
    expect(t.sc.find('Wyrm Shrine').status.tapped).toBe(false);
  });

  it("an opponent's Dragon does not count", () => {
    const t = playTable({ hands: [[temple()], []], battlefield: [[basic('Forest')], [written('Their Wyrm', 'Creature — Dragon', '{R}', '', { pt: '3/3' })]] });
    play(t);
    expect(t.sc.find('Wyrm Shrine').status.tapped).toBe(true);
  });

  it('the colour is still chosen, and the mana is of it', () => {
    const t = playTable({ pools: ['', ''], hands: [[temple(), whelp], []] });
    play(t, (p, tt) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'R' } : pick('Test Whelp')(p, tt)));
    t.cast(0, 'Test Whelp');
    expect(t.sc.find('Test Whelp').zone).toBe('battlefield');
  });

  it('put onto the battlefield by a spell that then draws: asked before the draw, so a Dragon drawn after cannot be the card revealed', () => {
    const dig = written('Test Dig', 'Sorcery', '{G}', 'Return target land card from your graveyard to the battlefield. Draw a card.');
    const drakes = Array.from({ length: 5 }, (_x, i) => written('Deck Drake ' + i, 'Creature — Dragon', '{R}', '', { pt: '1/1' }));
    const t = playTable({ hands: [[dig, ogre], []], graveyards: [[temple()], []], libraries: [drakes, [basic('Forest')]] });
    const order: string[] = [];
    t.cast(0, 'Test Dig', (p, table) => {
      if (revealing(p)) order.push('asked with ' + table.hand(0).length + ' in hand, ' + (p.body.k === 'chooseObjects' ? p.body.from.length : -1) + ' to reveal');
      return p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: table.sc.id('Wyrm Shrine') }]] } : undefined;
    });
    expect(order).toStrictEqual(['asked with 1 in hand, 0 to reveal']);
    expect(t.names(t.hand(0)).some((n) => n.startsWith('Deck Drake'))).toBe(true);
    expect(t.sc.find('Wyrm Shrine')).toMatchObject({ zone: 'battlefield', status: { tapped: true } });
  });
});
