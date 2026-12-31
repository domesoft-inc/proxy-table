// Cards revealed or exiled from the top of a library until one turns up, in more words
// (grammar/library.ts, aside.ts, untils.ts; CR 701.20, 608.2c-h, 201.4), played through the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { aimAt, both, playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const reads = (text: string, type = 'Instant'): boolean => { const a = written('Test Words', type, '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const spell = (text: string, name = 'Test Dig') => readCard(name, 'Sorcery', '{1}', text);
const grove = basic('Forest', 'Test Grove');
const beast = creature('Test Beast', '{3}', 2, 2);
const page = (i: number) => written('Test Page ' + i, 'Sorcery', '{9}', '');
const names = (t: PlayTable, zone: 'hand' | 'graveyard' | 'library', seat = 0): string[] => (t.sc.state.zones[zone][seat] ?? []).map((id) => chars(t.sc.state, t.sc.lib, id).name).filter((n) => n !== 'Test Dig').sort();
const exiled = (t: PlayTable): string[] => t.sc.state.zones.exile.map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
const typed = (type: string) => (p: Prompt): Answer | undefined => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);

describe('until one turns up', () => {
  it('a named card into the hand, the first six and all the others exiled (CR 201.4)', () => {
    const t = playTable({ hands: [[spell('Choose a card name. Exile the top two cards of your library, then reveal cards from the top of your library until you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way.')], []],
      libraries: [[page(1), page(2), page(3), grove, page(4)], []] });
    t.cast(0, 'Test Dig', typed('test grove'));
    expect([names(t, 'hand'), exiled(t), names(t, 'library')]).toStrictEqual([['Test Grove'], ['Test Page 1', 'Test Page 2', 'Test Page 3'], ['Test Page 4']]);
  });
  it('and life for each card exiled so', () => {
    const t = playTable({ hands: [[spell('Choose a card name. Reveal cards from the top of your library until you reveal a card with that name, then put that card into your hand. Exile all other cards revealed this way, and you lose 1 life for each of the exiled cards.')], []], libraries: [[page(1), page(2), grove, page(4)], []] });
    const life = t.sc.state.players[0]?.life ?? 0;
    t.cast(0, 'Test Dig', typed('Test Grove'));
    expect([names(t, 'hand'), exiled(t).length, t.sc.state.players[0]?.life]).toStrictEqual([['Test Grove'], 2, life - 2]);
  });
  it('damage or a change of size by the mana value of what turned up, which goes to the bottom with the others', () => {
    const t = playTable({ hands: [[spell("Choose any target. Reveal cards from the top of your library until you reveal a nonland card. ~ deals damage equal to that card's mana value to that permanent or player. Put the revealed cards on the bottom of your library in any order.")], []], libraries: [[grove, beast, page(1)], []] });
    const life = t.sc.state.players[1]?.life ?? 0;
    t.cast(0, 'Test Dig', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect([t.sc.state.players[1]?.life, names(t, 'library')]).toStrictEqual([life - 3, ['Test Beast', 'Test Grove', 'Test Page 1']]);
    const u = playTable({ hands: [[spell("Choose target creature. Reveal cards from the top of your library until you reveal a nonland card. That creature gets +X/-X until end of turn, where X is that card's mana value. Put all cards revealed this way on the bottom of your library in any order.")], []], libraries: [[beast], []], battlefield: [[], [placed(creature('Test Ox', '{1}', 1, 5), {})]] });
    u.cast(0, 'Test Dig', aimAt(['Test Ox']));
    const d = chars(u.sc.state, u.sc.lib, u.sc.id('Test Ox'));
    expect([d.power, d.toughness]).toStrictEqual([4, 2]);
  });
  it('damage for each card revealed', () => {
    const t = playTable({ hands: [[spell('Reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order. ~ deals damage to you equal to the number of cards revealed this way.')], []], libraries: [[page(1), page(2), beast, page(3)], []] });
    const life = t.sc.state.players[0]?.life ?? 0;
    t.cast(0, 'Test Dig');
    expect([t.sc.find('Test Beast').zone, t.sc.state.players[0]?.life]).toStrictEqual(['battlefield', life - 3]);
  });
  it('"you may ... if you do": no leaves the library as it is; "all creature cards" may go to the graveyard', () => {
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[spell('You may reveal cards from the top of your library until you reveal a creature card. If you do, put that card onto the battlefield and put all other cards revealed this way into your graveyard.')], []], libraries: [[page(1), beast, page(2)], []] });
      t.cast(0, 'Test Dig', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      expect([t.sc.find('Test Beast').zone, names(t, 'graveyard')]).toStrictEqual(yes ? ['battlefield', ['Test Page 1']] : ['library', []]);
    }
    const u = playTable({ hands: [[spell('Reveal cards from the top of your library until you reveal two creature cards. Put all creature cards revealed this way into your graveyard, then put the rest on the bottom of your library in a random order.')], []], libraries: [[beast, page(1), beast, page(2)], []] });
    u.cast(0, 'Test Dig');
    expect([names(u, 'graveyard'), names(u, 'library')]).toStrictEqual([['Test Beast', 'Test Beast'], ['Test Page 1', 'Test Page 2']]);
  });
  it('what a payment buys may run over several sentences', () => {
    const well = readCard('Test Well', 'Artifact', '{1}', '{T}: You may pay {1}. If you do, look at the top two cards of your library. Put one of them into your hand and the other into your graveyard.');
    for (const yes of [true, false]) {
      const t = playTable({ battlefield: [[placed(well, {}), placed(grove, {})], []], libraries: [[page(1), page(2), page(3)], []] });
      t.activate(0, 'Test Well', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      if (!yes) expect(names(t, 'library')).toHaveLength(3);
      else expect([names(t, 'hand').length, names(t, 'graveyard').length]).toStrictEqual([1, 1]);
    }
  });
});

describe('not read', () => {
  it.each([
    // The description must be the one looked for.
    "Reveal cards from the top of your library until you reveal a nonland card. ~ deals damage equal to that card's mana value to any target. Put the creature card into your hand and the rest on the bottom of your library in any order.",
    'Reveal cards from the top of your library until you reveal a creature card. ~ deals 2 damage to that permanent or player. Put the revealed cards on the bottom of your library in any order.',
    'Reveal cards from the top of your library until you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way.',
    'Choose a card name. Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and exile all other cards revealed this way.',
  ])('%s', (text) => expect(reads(text)).toBe(false));
});
