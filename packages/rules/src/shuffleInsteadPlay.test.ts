// "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead"
// (replace.ts, zones.ts): played with invented cards (CR 614.1a, 616.1, 701.24).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { describe as say } from './log.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';

const LINE = "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead.";
const giant = readCard('Test Giant', 'Creature — Giant', '{G}', LINE.replaceAll('~', 'Test Giant'), '9/9');
const filler = (n: number): ReturnType<typeof readCard>[] => Array.from({ length: n }, (_, i) => readCard('Test Filler ' + i, 'Artifact', '{1}', ''));
const kill = readCard('Test Kill', 'Sorcery', '{G}', 'Destroy target creature.');
const mill = readCard('Test Grind', 'Sorcery', '{G}', 'Mill four cards.');
const at = (t: PlayTable, name: string): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
const shuffles = (t: PlayTable): number => t.sc.state.events.filter((e) => e.e.k === 'shuffle').length;

describe('reading', () => {
  const auto = (text: string): boolean => compileText(text).every((a) => a.conf === 'understood' && isAutomatic(a));
  it('is read and said again', () => {
    expect(auto(LINE)).toBe(true);
    expect(compileText(LINE).map((a) => explainAbility(a)).join('')).toContain("shuffle it into its owner's library instead");
    expect(compileText('If ~ would be put into a graveyard from anywhere, exile it instead.').map((a) => explainAbility(a)).join('')).toContain('exile it instead');
  });
  it.each([
    "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library.",
    "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle your hand into its owner's library instead.",
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
});

describe('play', () => {
  it('from the battlefield, and it never dies', () => {
    const watcher = readCard('Test Watcher', 'Enchantment', '{W}', 'Whenever a creature dies, you gain 1 life.');
    const t = playTable({ hands: [[kill], []], battlefield: [[watcher], [giant]], libraries: [[], filler(5)] });
    const before = shuffles(t);
    t.cast(0, 'Test Kill', at(t, 'Test Giant'));
    t.settle();
    expect(t.sc.find('Test Giant').zone).toBe('library');
    expect(t.sc.find('Test Giant').owner).toBe(1);
    expect([shuffles(t) - before, t.life(0)]).toEqual([1, 40]);
  });
  it('in the middle of a mill: the others are milled as well, and the library is shuffled once after', () => {
    const t = playTable({ hands: [[mill], []], libraries: [[readCard('Test Top', 'Artifact', '{1}', ''), giant, ...filler(5)], []] });
    const all = t.sc.state.zones.library[0]!.length;
    const before = shuffles(t);
    t.cast(0, 'Test Grind');
    t.settle();
    expect(t.sc.find('Test Giant').zone).toBe('library');
    expect(t.sc.state.zones.graveyard[0]!.length).toBe(4);   // three cards and the spell
    expect([t.sc.state.zones.library[0]!.length, shuffles(t) - before]).toEqual([all - 3, 1]);
  });
  it('is shown to everyone as it is milled, and hidden again in the library (CR 701.20a)', () => {
    const t = playTable({ hands: [[mill], []], libraries: [[giant, ...filler(6)], []] });
    const shown = t.cast(0, 'Test Grind').filter((e) => e.e.k === 'reveal');
    expect(shown.map((e) => e.was?.shown)).toStrictEqual([[t.sc.card('Test Giant').def]]);
    expect(say(t.sc.state, t.sc.lib, shown[0]!, ['Ada', 'Ben'])).toContain('Test Giant');
    expect(t.sc.find('Test Giant').revealedTo).toStrictEqual([]);
  });
  it('its owner chooses when another effect would exile it (CR 616.1)', () => {
    const veil = readCard('Test Veil', 'Enchantment', '{W}', 'If a card or token would be put into a graveyard from anywhere, exile it instead.');
    for (const [way, zone] of [['shuffled', 'library'], ['exiled', 'exile']] as const) {
      const t = playTable({ hands: [[kill], []], battlefield: [[veil], [giant]], libraries: [[], filler(3)] });
      const asked: number[] = [];
      t.cast(0, 'Test Kill', (p) => {
        if (p.body.k !== 'replacement') return at(t, 'Test Giant')(p, t);
        asked.push(p.seat);
        return { k: 'replacement', choice: p.body.options.findIndex((o) => o.includes(way)) };
      });
      t.settle();
      expect([asked, t.sc.find('Test Giant').zone]).toEqual([[1], zone]);
    }
  });
  it('a commander: its owner may put it into the command zone instead (CR 903.9b)', () => {
    for (const move of [true, false]) {
      const t = playTable({ hands: [[kill], []], battlefield: [[], [{ ...giant, commander: true }]], libraries: [[], filler(3)] });
      const before = shuffles(t);
      let asked = 0;
      t.cast(0, 'Test Kill', (p) => {
        if (p.body.k !== 'commanderToCommand') return at(t, 'Test Giant')(p, t);
        asked += 1;
        return { k: 'commanderToCommand', move };
      });
      t.settle();
      expect([asked, t.sc.find('Test Giant').zone, shuffles(t) - before]).toEqual(move ? [1, 'command', 0] : [1, 'library', 1]);
    }
  });
});
