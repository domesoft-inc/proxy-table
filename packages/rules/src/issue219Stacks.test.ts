// Stacks of tokens (swarm.ts) in very unusual company: a limit on untapping above a hundred, a full table, and tokens that
// each set something of the others against another effect (issue 219).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { howMany, MAX_BATTLEFIELD, stamp, tally, type GameObject } from './state.js';
import { gather, setMany } from './swarm.js';
import { aimAt, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature, expectInvariants, token, type CardSpec } from './testing/scenario.js';
import { untapStep } from './untapStep.js';

const lib = () => Array.from({ length: 5 }, () => basic('Forest'));
const tokens = (t: PlayTable): GameObject[] => t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.kind === 'token');
/** One more token just like this one, newer than all else. */
function another(t: PlayTable, like: GameObject, id: string): GameObject {
  const o = { ...clone(like), id, timestamp: stamp(t.sc.state) };
  t.sc.state.objects[id] = o;
  t.sc.state.zones.battlefield.push(id);
  return o;
}
const withAbility = (name: string, text: string): CardSpec => ({ ...token(name, 1, 1, { colors: ['G'], subtypes: ['Frog'] }), extra: readCard(name, 'Creature — Frog', '', text, '1/1').extra });

describe('a limit on untapping above a hundred (CR 502.3)', () => {
  it.each([101, 150, 1500])('of more than %i creatures so many untap', (n) => {
    const t = playTable({ libraries: [lib(), lib()], battlefield: [[readCard('Test Yoke', 'Artifact', '{0}', `Players can't untap more than ${n} creatures during their untap steps.`), token('Frog', 1, 1)], []] });
    const frog = tokens(t)[0]!;
    frog.status.tapped = true;
    setMany(frog, 2000);
    untapStep(t.sc.state, t.sc.lib, 0);
    const prompt = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: prompt.default });
    expectInvariants(t.sc.state, t.sc.lib);
    expect([tally(tokens(t).filter((o) => !o.status.tapped)), tally(tokens(t))]).toStrictEqual([n, 2000]);
  });
});

describe('a full table', () => {
  it('has room for the token that comes instead of what leaves it', () => {
    const grave = readCard('Test Grave', 'Enchantment', '{0}', 'If a nontoken creature an opponent controls would die, instead exile that card and create a 1/1 white Spirit creature token.');
    const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');
    for (const full of [MAX_BATTLEFIELD - 1, MAX_BATTLEFIELD]) {
      const t = playTable({ hands: [[kill], []], libraries: [lib(), lib()], battlefield: [[grave, token('Frog', 1, 1)], [creature('Test Ox', '{1}', 2, 2)]] });
      const frog = tokens(t)[0]!;
      for (let i = 0; t.sc.state.zones.battlefield.length < full; i++) another(t, { ...frog, counters: { '+1/+1': i + 1 } }, 'more' + i);
      t.cast(0, 'Test Kill', aimAt(['Test Ox']));
      expect(t.sc.find('Test Ox').zone).toBe('exile');
      expect([tokens(t).filter((o) => o.tokenDef?.values.name === 'Spirit').length, t.sc.state.zones.battlefield.length]).toStrictEqual([1, full]);
      expectInvariants(t.sc.state, t.sc.lib);
    }
  });
});

describe('tokens that each set something of all creatures (CR 613.7)', () => {
  it.each([['All creatures are blue.', 'U 1/1'], ['All creatures have base power and toughness 3/3.', 'G 3/3']])('%s the newest still counts as the newest once they are many', (text, want) => {
    const look = (t: PlayTable): string => { const c = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')); return c.colors.join('') + ' ' + c.power + '/' + c.toughness; };
    const t = playTable({ libraries: [lib(), lib()], battlefield: [[withAbility('Frog', text), creature('Test Ox', '{1}{G}', 1, 1, { colors: ['G'] })], []] });
    const frog = tokens(t)[0]!;
    for (let i = 0; i < 110; i++) another(t, frog, 'frog' + i);
    const other = readCard('Test Banner', 'Enchantment', '{0}', text.includes('blue') ? 'All creatures are red.' : 'All creatures have base power and toughness 5/5.');
    const u = playTable({ libraries: [lib(), lib()], battlefield: [[withAbility('Frog', text), creature('Test Ox', '{1}{G}', 1, 1, { colors: ['G'] }), other], []] });
    for (let i = 0; i < 110; i++) another(u, tokens(u)[0]!, 'frog' + i);
    u.sc.find('Test Banner').timestamp = tokens(u)[109]!.timestamp + 0.5;
    for (const x of [t, u]) {
      expect(look(x)).toBe(want);
      gather(x.sc.state);
      expect(look(x)).toBe(want);
    }
    expect(tally(tokens(u))).toBe(111);
  });
  it('what only adds is still gathered', () => {
    const t = playTable({ libraries: [lib(), lib()], battlefield: [[withAbility('Frog', 'All creatures have flying.')], []] });
    for (let i = 0; i < 110; i++) another(t, tokens(t)[0]!, 'frog' + i);
    gather(t.sc.state);
    expect(tokens(t).some((o) => howMany(o) > 1)).toBe(true);
  });
});
