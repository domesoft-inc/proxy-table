// Another cost for spells of a kind, "counter target spell that targets ...", and "unless its controller pays {1}
// for each ...": read and played with invented cards (CR 115.1, 118.9, 118.12).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, isSpell ? { isSpell: true } : undefined).every((a) => a.conf === 'understood' && isAutomatic(a));
const ox = readCard('Test Ox', 'Creature — Ox', '{6}', '', '2/2');
const at = (t: PlayTable, ...names: string[]): Chooser => (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: names.map((n) => t.sc.find(n).id)[0]! }]] } : undefined);

describe('reading', () => {
  it.each([
    'You may pay {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast.',
    'You may pay {1} rather than pay the mana cost for Rune spells you cast.',
    "You may pay {B} rather than pay ~'s mana cost if there are thirteen or more creatures on the battlefield.",
    "You may pay {B} rather than pay ~'s mana cost.",
    "If an opponent cast three or more spells this turn, you may pay {0} rather than pay ~'s mana cost.",
    'You may pay eight {E} rather than pay the mana cost for permanent spells you cast.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    'You may pay {1} rather than pay the mana cost for creatures you control.',
    'You may dance rather than pay the mana cost for spells you cast.',
    'You may pay {1} rather than pay the mana cost for spells your opponents cast.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));
  it.each([
    'Counter target spell that targets a permanent you control.',
    'Counter target spell that targets you or a permanent you control.',
    'Counter target spell unless its controller pays {2} plus an additional {1} for each Faerie you control.',
  ])('is read as a spell: %s', (text) => expect(auto(text, true)).toBe(true));
  it.each([
    'Counter target spell that targets a card in a graveyard.',
    'Counter target spell unless its controller pays {1} for each regret.',
    'Destroy target creature unless its controller pays {1} for each creature you control.',
  ])('is not read as a spell: %s', (text) => expect(auto(text, true)).toBe(false));
});

describe('play', () => {
  it('another cost for spells of a kind, from the hand and with a permission from elsewhere, and for nobody else', () => {
    const sun = readCard('Test Sun', 'Artifact', '{3}', 'You may pay {R} rather than pay the mana cost for creature spells you cast.');
    const rock = readCard('Test Rock', 'Artifact', '{6}', '');
    const t = playTable({ battlefield: [[sun], []], hands: [[ox, rock], []], pools: ['RR', ''] });
    t.cast(0, 'Test Ox');
    expect(t.sc.state.players[0]!.pool).toHaveLength(1);
    expect(() => t.cast(0, 'Test Rock')).toThrow();
    const yard = readCard('Test Yard', 'Enchantment', '{B}', 'You may cast creature spells from your graveyard.');
    const u = playTable({ battlefield: [[sun, yard], []], graveyards: [[ox], []], pools: ['R', ''] });
    u.cast(0, 'Test Ox');
    expect(u.sc.find('Test Ox').zone).toBe('battlefield');
    expect(() => playTable({ battlefield: [[], [sun]], hands: [[ox], []], pools: ['R', ''] }).cast(0, 'Test Ox')).toThrow();
  });
  it('counters only a spell aimed at a permanent of yours', () => {
    const grow = readCard('Test Grow', 'Instant', '{G}', 'Target creature gets +1/+1 until end of turn.');
    const ward = readCard('Test Ward', 'Instant', '{U}', 'Counter target spell that targets a permanent you control.');
    const calf = readCard('Test Calf', 'Creature — Ox', '{1}', '', '1/1');
    const t = playTable({ hands: [[grow, ward], []], battlefield: [[calf], [ox]] });
    t.put(0, 'Test Grow', at(t, 'Test Ox'));
    expect(() => t.cast(0, 'Test Ward')).toThrow();
    const u = playTable({ hands: [[grow, ward], []], battlefield: [[calf], [ox]] });
    u.put(0, 'Test Grow', at(u, 'Test Calf'));
    u.cast(0, 'Test Ward', at(u, 'Test Grow'));
    expect(u.names(u.sc.state.zones.graveyard[0]!).sort()).toEqual(['Test Grow', 'Test Ward']);
    expect(u.sc.state.events.some((e) => e.e.k === 'zone' && (e.e as { cause?: string }).cause === 'countered')).toBe(true);
  });
  it('asks as much as there are, of the one whose spell it is', () => {
    const song = readCard('Test Song', 'Instant', '{G}', 'You gain 3 life.');
    const syphon = readCard('Test Syphon', 'Instant', '{U}', 'Counter target spell unless its controller pays {1} plus an additional {1} for each creature you control.');
    const life = (creatures: number, pool: string, pay = true): number => {
      const t = playTable({ hands: [[song], [syphon]], battlefield: [[ox], Array.from({ length: creatures }, (_, i) => readCard('Test Calf ' + i, 'Creature — Ox', '{1}', '', '1/1'))], pools: ['G' + pool, 'U'] });
      t.put(0, 'Test Song');
      t.d.act(0, { t: 'pass' });
      t.cast(1, 'Test Syphon', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: pay } : at(t, 'Test Song')(p, t)));
      return t.life(0);
    };
    expect([life(2, 'CCC'), life(2, 'CC'), life(0, 'C'), life(2, 'CCC', false)]).toEqual([43, 40, 43, 40]);
  });
});
