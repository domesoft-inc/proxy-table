// Permissions to cast or play from a graveyard, exile and the top of a library with more said of them
// (text/grammar/castFromMore.ts, castWays.ts): read and played with invented cards (CR 118.8, 118.9, 401.5, 601.2a, 614.1).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { countersOf, playTable, readCard, type PlayTable } from './testing/play.js';

const auto = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood' && isAutomatic(a));
const said = (text: string): string => compileText(text).map((a) => explainAbility(a)).join(' ');
const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{G}', '', '2/2');
const rock = readCard('Test Rock', 'Artifact', '{1}', '');
const wood = readCard('Test Wood', 'Land — Forest', '', '');
const pool = (t: PlayTable): number => t.sc.state.players[0]!.pool.length;

describe('reading', () => {
  it.each([
    'You may cast ~ from exile.',
    'You may cast this card from your graveyard or from exile.',
    'You may cast ~ from your graveyard if you gained life this turn.',
    'You may cast ~ from your graveyard by paying {3}{R} and exiling four other cards from your graveyard rather than paying its mana cost.',
    'You may cast ~ from your graveyard by paying 3 life and discarding a card in addition to paying its other costs.',
    'You may cast ~ from your graveyard by exiling another creature card from your graveyard in addition to paying its other costs.',
    'You may play Forests from your graveyard.',
    'You may play lands and cast Insect spells from your graveyard.',
    'During your turn, you may play cards from your graveyard.',
    'As long as you control a Giant, you may play lands from the top of your library.',
    'Once each turn, you may cast an instant or sorcery spell from the top of your library.',
    'You may cast spells from the top of your library by sacrificing a nonland permanent in addition to paying their other costs.',
    'You may cast Spider spells and noncreature spells from the top of your library.',
    'You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.',
    'Once during each of your turns, you may cast an instant or sorcery spell from your graveyard. If a spell cast this way would be put into your graveyard, exile it instead.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    'You may cast ~ from your graveyard by paying {3}{R} and dancing rather than paying its mana cost.',
    "You may cast ~ from an opponent's graveyard.",
    'You may play creatures from your graveyard.',
    'You may cast ~ from your graveyard. If you do, it enters with a curious look on it.',
    'Once each turn, you may play a card from the top of your library.',
    // Of the spells alone, not of the lands: not told apart here.
    'You may play lands and cast spells from your graveyard. If you do, it enters with a finality counter on it.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
  it('says the condition of both sentences first', () => {
    expect(said('During your turn, you may cast spells from your graveyard. If a spell cast this way would be put into your graveyard, exile it instead.')).toMatch(/^As long as it's your turn, you may cast spells/);
  });
});

describe('the card itself', () => {
  it('from exile, and only when it says so', () => {
    const griffin = readCard('Test Griffin', 'Creature — Griffin', '{U}', 'You may cast this card from exile.', '3/3');
    const t = playTable({ exile: [[griffin, ox], []] });
    t.cast(0, 'Test Griffin');
    expect(t.sc.find('Test Griffin').zone).toBe('battlefield');
    expect(() => t.cast(0, 'Test Ox')).toThrow();
    // Not from the graveyard, and never by another player.
    expect(() => playTable({ graveyards: [[griffin], []] }).cast(0, 'Test Griffin')).toThrow();
    const theirTurn = { active: 1, priority: 1 } as const;
    expect(playTable({ exile: [[griffin], []], turn: theirTurn }).d.refuse(1, { t: 'cast', obj: playTable({ exile: [[griffin], []], turn: theirTurn }).sc.id('Test Griffin'), face: 'front' })).toBe('That is not a card you can cast.');
    const own = playTable({ exile: [[], [griffin]], turn: theirTurn });
    own.cast(1, 'Test Griffin');
    expect(own.sc.find('Test Griffin').zone).toBe('battlefield');
  });
  it('for another cost of mana and cards, and with counters', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{5}', 'You may cast this card from your graveyard by paying {R} and exiling two other cards from your graveyard rather than paying its mana cost. If you do, it enters with two +1/+1 counters on it.', '1/1');
    const t = playTable({ graveyards: [[imp, ox, rock], []], pools: ['R', ''] });
    t.cast(0, 'Test Imp');
    expect(countersOf(t, 'Test Imp')).toBe(2);
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Rock').zone]).toEqual(['exile', 'exile']);
    expect(() => playTable({ graveyards: [[imp, ox], []], pools: ['R', ''] }).cast(0, 'Test Imp')).toThrow();
  });
  it('and from the hand it is cast as ever, with no counters', () => {
    const vet = readCard('Test Vet', 'Creature — Human', '{W}', 'You may cast this card from your graveyard. If you do, it enters with a finality counter on it.', '1/1');
    const t = playTable({ hands: [[vet], []] });
    t.cast(0, 'Test Vet');
    expect(countersOf(t, 'Test Vet', 'finality')).toBe(0);
    const u = playTable({ graveyards: [[vet], []] });
    u.cast(0, 'Test Vet');
    expect(countersOf(u, 'Test Vet', 'finality')).toBe(1);
  });
});

describe('a permission of a permanent', () => {
  it('exiles the spell instead, once a turn', () => {
    const mage = readCard('Test Mage', 'Creature — Wizard', '{U}', 'Once during each of your turns, you may cast an instant or sorcery spell from your graveyard. If a spell cast this way would be put into your graveyard, exile it instead.', '1/1');
    const song = readCard('Test Song', 'Sorcery', '{G}', 'You gain 3 life.');
    const tune = readCard('Test Tune', 'Sorcery', '{G}', 'You gain 5 life.');
    const t = playTable({ battlefield: [[mage], []], graveyards: [[song, tune], []] });
    t.cast(0, 'Test Song');
    expect([t.life(0), t.sc.find('Test Song').zone]).toEqual([43, 'exile']);
    expect(() => t.cast(0, 'Test Tune')).toThrow();
  });
  it('asks its cost on top', () => {
    const pit = readCard('Test Pit', 'Enchantment', '{B}', 'You may look at the top card of your library any time.\nYou may cast spells from the top of your library by sacrificing a nonland permanent in addition to paying their other costs.');
    const t = playTable({ battlefield: [[pit, rock], []], libraries: [[ox], []] });
    t.cast(0, 'Test Ox', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Rock')] } : undefined));
    expect([t.sc.find('Test Ox').zone, t.sc.find('Test Rock').zone]).toEqual(['battlefield', 'graveyard']);
  });
  it('life for the mana cost, from the library', () => {
    const fort = readCard('Test Fort', 'Artifact', '{B}', 'You may look at the top card of your library any time.\nYou may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.');
    const t = playTable({ battlefield: [[fort], []], libraries: [[ox], []], pools: ['', ''] });
    t.cast(0, 'Test Ox');
    expect([t.life(0), pool(t), t.sc.find('Test Ox').zone]).toEqual([38, 0, 'battlefield']);
    // From the hand the mana is still to be paid.
    expect(() => playTable({ battlefield: [[fort], []], hands: [[cub], []], pools: ['', ''] }).cast(0, 'Test Cub')).toThrow();
  });
  it('lands of a kind and spells of a kind', () => {
    const swarm = readCard('Test Swarm', 'Enchantment', '{G}', 'You may play Forests and cast Bear spells from your graveyard.');
    const t = playTable({ battlefield: [[swarm], []], graveyards: [[wood, cub, ox, readCard('Test Pond', 'Land — Island', '', '')], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Wood'), face: 'front' });
    t.cast(0, 'Test Cub');
    expect([t.sc.find('Test Wood').zone, t.sc.find('Test Cub').zone]).toEqual(['battlefield', 'battlefield']);
    expect(() => t.cast(0, 'Test Ox')).toThrow();
    const u = playTable({ battlefield: [[swarm], []], graveyards: [[readCard('Test Pond', 'Land — Island', '', '')], []] });
    expect(() => u.d.act(0, { t: 'playLand', obj: u.sc.id('Test Pond'), face: 'front' })).toThrow();
  });
});
