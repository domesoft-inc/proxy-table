// Stacks far too big to play one by one: every number on the table after an effect has to lie where it does for single tokens,
// carried on. Each number there is a polynomial of how many tokens there are (so much a token; a bonus for each of them, squared).
import { expect, it } from 'vitest';
import { play, type Deed, type Played, type Way, type Wording } from './testing/swarmCheck.js';

const LIFE: [number, number] = [1e15, 1e15];   // Enough to live through it, and to see how much was dealt.
const AT = 8;   // Single tokens take time by the square of how many they are: enough for three to be sacrificed and five to block.
const SIZES = [100_000, 1_000_000, 1_000_000_000];
const NUM = /-?\d+/g;

/** The rows of a result with their numbers left out, and the numbers. */
function flat(p: Played): { text: string; nums: bigint[] } {
  const rows = Object.entries(p.sum).filter(([k]) => k !== 'before').flatMap(([k, v]) => (Array.isArray(v) ? v.map((x, i) => k + (k === 'table' || k === 'offers' ? '' : i) + JSON.stringify(x)) : [k + JSON.stringify(v)]));
  const read = rows.map((r) => ({ t: r.replace(NUM, '#'), n: (r.match(NUM) ?? []).map(BigInt) }))
    .sort((x, y) => (x.t !== y.t ? (x.t < y.t ? -1 : 1) : x.n.reduce((d, v, i) => d || Number(v - y.n[i]!), 0)));
  return { text: read.map((r) => r.t).join('\n'), nums: read.flatMap((r) => r.n) };
}

const artifact = (text: string): Wording => ({ type: 'Artifact', text });
it.each<[string, Way, Deed[]]>([
  ['{0}: Destroy target creature.', 'beside', ['use', 'attack', 'die', 'make']],
  ['{0}: Target creature gets +X/+X until end of turn, where X is the number of creatures you control.', 'beside', ['use', 'hurt']],
  ['{0}: Create a 1/1 green Frog creature token for each creature you control.', 'beside', ['use', 'counter']],
  ['Creatures you control have trample and lifelink.', 'beside', ['attack', 'charge', 'ping', 'defend']],
  ['Sacrifice a creature: You gain 1 life.', 'beside', ['use', 'sacrifice', 'turn']],
  ['{T}: This creature deals 1 damage to any target.', 'given', ['use', 'tap', 'bounce']],
  ['Persist', 'own', ['die', 'attack', 'target']],
])('%s (%s) does to a hundred thousand, a million and a billion what it does to a few', (text, way, deeds) => {
  for (const deed of deeds) {
    const few = [0, 1, 2, 3].map((i) => {
      const p = play(artifact(text), way, deed, AT + i, false, LIFE)!;
      expect(p.stopped, deed).toBeNull();
      return flat(p);
    });
    for (const n of SIZES) {
      const p = play(artifact(text), way, deed, n, true, LIFE)!;
      expect(p.stopped).toBeNull();
      const many = flat(p);
      expect(many.text, deed).toBe(few[0]!.text);
      const want = few[0]!.nums.map((y0, i) => {
        const [y1, y2, y3] = [few[1]!.nums[i]!, few[2]!.nums[i]!, few[3]!.nums[i]!];
        expect(y3 - 3n * y2 + 3n * y1, deed).toBe(y0);
        const more = BigInt(n - AT);
        return y0 + (y1 - y0) * more + (y2 - 2n * y1 + y0) * more * (more - 1n) / 2n;
      });
      expect(many.nums, deed + ' ' + n).toEqual(want);
    }
  }
});
