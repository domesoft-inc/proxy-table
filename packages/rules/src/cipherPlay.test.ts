// Cipher (CR 702.99): the card encoded on a creature, and a copy of it cast each time the creature
// connects, by whoever controls the creature, for as long as both stay where they are.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { decide, newMemory } from './bot/index.js';
import { ENCODE_TITLE } from './promptTitles.js';
import { both, fight, playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';
import { viewFor } from './view.js';

const land = basic('Forest', 'Test Grove');
const deck = () => [land, land, land, land, land, land];
const cipher = readCard('Test Whisper', 'Sorcery', '{1}', 'Draw a card.\nCipher (Then you may exile this spell card encoded on a creature you control. Whenever that creature deals combat damage to a player, its controller may cast a copy of the encoded card without paying its mana cost.)');
const courier = creature('Test Courier', '{G}', 2, 2);
const encode = (t: PlayTable, name: string) => (p: Prompt): Answer | undefined => (p.title === ENCODE_TITLE ? { k: 'chooseObjects', objs: [t.sc.id(name)] } : undefined);
const yes = (p: Prompt): Answer | undefined => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
const drawn = (t: PlayTable, p: number): number => deck().length - (t.sc.state.zones.library[p] ?? []).length;
const abilities = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.length;
const table = () => playTable({ hands: [[cipher], []], battlefield: [[placed(courier, {})], [placed(creature('Test Guard', '{G}', 1, 1), {})]], libraries: [deck(), deck()] });

describe('cipher', () => {
  it('is read, and the card is exiled face up, encoded', () => {
    const a = written('Test Words', 'Sorcery', '{1}', 'Draw a card.\nCipher').extra;
    expect(a.length > 0 && a.every(isAutomatic)).toBe(true);
    const t = table();
    t.cast(0, 'Test Whisper', encode(t, 'Test Courier'));
    expect([t.sc.find('Test Whisper').zone, drawn(t, 0), abilities(t, 'Test Courier')]).toStrictEqual(['exile', 1, 1]);
  });
  it('a copy is cast when the creature connects; the card stays, and the copy encodes nothing', () => {
    const t = table();
    t.cast(0, 'Test Whisper', encode(t, 'Test Courier'));
    const before = t.asked.length;
    fight(t, [['Test Courier', 1]], [], yes);
    expect([t.sc.find('Test Whisper').zone, drawn(t, 0), abilities(t, 'Test Courier')]).toStrictEqual(['exile', 2, 1]);
    expect(t.asked.slice(before).filter((p) => p.title === ENCODE_TITLE)).toStrictEqual([]);
  });
  it('nothing when it is blocked, or when the player does not want it encoded', () => {
    const t = table();
    t.cast(0, 'Test Whisper', encode(t, 'Test Courier'));
    fight(t, [['Test Courier', 1]], [['Test Guard', 'Test Courier']], yes);
    expect(drawn(t, 0)).toBe(1);
    const u = table();
    u.cast(0, 'Test Whisper');
    expect([u.sc.find('Test Whisper').zone, abilities(u, 'Test Courier')]).toStrictEqual(['graveyard', 0]);
  });
  it('is over once the card leaves exile', () => {
    const t = table();
    t.cast(0, 'Test Whisper', encode(t, 'Test Courier'));
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Whisper'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    expect(abilities(t, 'Test Courier')).toBe(0);
  });
  it('without a creature there is nothing to ask', () => {
    const t = playTable({ hands: [[cipher], []], battlefield: [[], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Whisper');
    expect([t.sc.find('Test Whisper').zone, t.asked.some((p) => p.title === ENCODE_TITLE)]).toStrictEqual(['graveyard', false]);
  });
  it('the computer encodes it on the creature likeliest to connect', () => {
    const t = playTable({ hands: [[cipher], []], battlefield: [[placed(creature('Test Mouse', '{G}', 1, 1), {}), placed(readCard('Test Drake', 'Creature — Drake', '{U}', 'Flying', '3/3'), {})], []], libraries: [deck(), deck()] });
    let move: unknown;
    t.cast(0, 'Test Whisper', both((p, x) => {
      if (p.title === ENCODE_TITLE) move = decide(viewFor((x as PlayTable).sc.state, (x as PlayTable).sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return undefined;
    }));
    expect(JSON.stringify(move)).toContain(t.sc.id('Test Drake'));
  });
});
