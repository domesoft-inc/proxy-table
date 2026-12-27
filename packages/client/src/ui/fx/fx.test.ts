import { describe, expect, it } from 'vitest';
import { newMemory, plan, stagger, STAGGER_MS, type Board, type Known, type Step } from './director.js';
import { FX, FX_IDS, keywordsFromText, mergeKeywords } from './spec.js';

const ids = (text: string) => keywordsFromText(text).ids;

describe('keywords on a card', () => {
  it('has an entry for the 21 in the specification, and siphon', () => {
    expect(FX_IDS).toHaveLength(22);
    for (const id of FX_IDS) expect(FX[id].action).not.toBe('');
  });
  it('finds each as a printed keyword', () => {
    const lines = ['Deathtouch', 'Defender', 'Double strike', 'Enchant creature', 'First strike', 'Flash', 'Flying', 'Haste', 'Hexproof', 'Indestructible', 'Lifelink', 'Menace', 'Reach', 'Trample', 'Vigilance', 'Protection from red', 'Banding', 'Fear', 'Intimidate', 'Islandwalk', 'Shroud', 'Siphon'];
    expect(lines.map((line) => ids(line)[0])).toEqual([...FX_IDS]);
  });
  it('reads a keyword line with reminder text, a tint and a land', () => {
    expect(ids('Flying, vigilance (This creature can attack.)')).toEqual(['flying', 'vigilance']);
    expect(keywordsFromText('Protection from black and from red').protection).toEqual(['black', 'red']);
    expect(keywordsFromText('Forestwalk').land).toBe('forest');
  });
  it('knows siphon written out in full', () => {
    expect(ids('Whenever this creature deals combat damage, put a +1/+1 counter on it. For each creature dealt combat damage by this creature this way, put a -1/-1 counter on that creature.')).toEqual(['siphon']);
  });
  it('ignores a keyword a sentence only mentions', () => {
    expect(ids('Creatures you control gain flying.\nDestroy target creature with flying.')).toEqual([]);
  });
  it('lets the engine take a keyword away, keeping what only the text says', () => {
    expect(mergeKeywords(['haste'], keywordsFromText('Flying\nShroud')).ids).toEqual(['haste', 'shroud']);
  });
});

const known = (text: string, over: Partial<Known> = {}): Known => ({ fx: keywordsFromText(text), colors: [], controller: 0, toughness: 3, damage: 0, ...over });
const board = (cards: Record<string, Known>): Board => ({
  get: (id) => cards[id],
  creatures: (seat) => Object.keys(cards).filter((id) => cards[id]!.controller === seat),
  attackers: () => [],
});
const hit = (src: string, to: object, n = 3) => ({ k: 'damage', src, to, n, combat: true, commander: null });

describe('what an event sets off', () => {
  it('gives a double striker a first and a second blow', () => {
    const memory = newMemory();
    const b = board({ a: known('Double strike'), b: known('') });
    const steps = plan([hit('a', { obj: 'b' }), hit('a', { obj: 'b' })], b, memory);
    expect(steps.map((s) => s.fx === 'strike' && s.hit)).toEqual([1, 2]);
  });
  it('tramples through a blocker, and heals on lifelink', () => {
    const b = board({ a: known('Trample, lifelink'), b: known('', { controller: 1 }) });
    const steps = plan([{ k: 'block', obj: 'b', attacker: 'a' }, hit('a', { player: 1 })], b, newMemory());
    expect(steps.map((s) => s.fx)).toEqual(['trample', 'lifelink']);
  });
  it('cracks an indestructible creature only when the damage is lethal', () => {
    const b = board({ a: known(''), b: known('Indestructible') });
    expect(plan([hit('a', { obj: 'b' }, 2)], b, newMemory())).toEqual([]);
    expect(plan([hit('a', { obj: 'b' }, 3)], b, newMemory())).toEqual([{ fx: 'indestructible', obj: 'b' }]);
  });
  it('snaps an aura when what it enchants leaves', () => {
    const b = board({ aura: known('Enchant creature'), host: known('') });
    const memory = newMemory();
    plan([{ k: 'attach', obj: 'aura', to: { obj: 'host' } }], b, memory);
    expect(plan([{ k: 'zone', from: 'battlefield', to: 'graveyard', old: 'host' }], b, memory)).toEqual([{ fx: 'snap', host: 'host', aura: 'aura' }]);
  });
  it('lets reach pull down a flyer, and locks out other colors for fear', () => {
    const b = board({ a: known('Flying, fear'), r: known('Reach', { controller: 1, colors: ['G'] }), k: known('', { controller: 1, colors: ['B'] }) });
    const steps = plan([{ k: 'attack', obj: 'a', target: { player: 1 } }, { k: 'block', obj: 'r', attacker: 'a' }], b, newMemory());
    expect(steps[0]).toMatchObject({ fx: 'attack', ineligible: ['r'] });
    expect(steps[1]).toEqual({ fx: 'reach', src: 'r', flyer: 'a' });
  });
});

describe('siphon', () => {
  it('drains only on combat damage', () => {
    const b = board({ a: known('Siphon'), b: known('', { controller: 1 }) });
    expect(plan([hit('a', { obj: 'b' })], b, newMemory())).toEqual([{ fx: 'siphon', src: 'a', target: { obj: 'b' } }]);
    expect(plan([{ ...hit('a', { obj: 'b' }), combat: false }], b, newMemory())).toEqual([]);
  });
});

/** A clock the test turns by hand, and blows that last as long as it says. */
function stage(lasts: number) {
  let now = 0;
  const waiting: { at: number; done: () => void }[] = [];
  const wait = (ms: number): Promise<void> => new Promise((done) => waiting.push({ at: now + ms, done }));
  const log: string[] = [];
  const start = async (step: Step): Promise<void> => {
    const name = 'src' in step ? step.src : step.fx;
    log.push(now + ' start ' + name);
    await wait(lasts);
    log.push(now + ' end ' + name);
  };
  /** Lets everything due happen, a millisecond at a time. */
  const turn = async (ms: number): Promise<void> => {
    const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    await settle();
    for (const end = now + ms; now < end;) {
      now += 1;
      for (const w of waiting.filter((x) => x.at <= now)) {
        waiting.splice(waiting.indexOf(w), 1);
        w.done();
      }
      await settle();
    }
  };
  return { wait, start, turn, log };
}
const strike = (src: string, hitNo: 1 | 2 = 1): Step => ({ fx: 'strike', src, target: { player: 1 }, ids: ['deathtouch'], hit: hitNo });

describe('the blows of a wide combat', () => {
  it('overlap, each starting a little after the one before, and it ends with the last of them', async () => {
    const s = stage(1000);
    let over = false;
    const all = stagger([strike('a'), strike('b'), strike('c'), { fx: 'trample', src: 'd', blocker: 'x', seat: 1 }], s.start, s.wait).then(() => (over = true));
    await s.turn(3 * STAGGER_MS);
    // One at a time, the fourth would start three seconds in.
    expect(s.log).toEqual(['0 start a', STAGGER_MS + ' start b', 2 * STAGGER_MS + ' start c', 3 * STAGGER_MS + ' start d']);
    await s.turn(1000 - 1);
    expect(over).toBe(false);
    await s.turn(1);
    await all;
    expect(s.log.at(-1)).toBe(3 * STAGGER_MS + 1000 + ' end d');
  });
  it('keeps the two blows of one card apart, while another card strikes between them', async () => {
    const s = stage(500);
    const all = stagger([strike('a', 1), strike('a', 2), strike('b')], s.start, s.wait);
    await s.turn(2000);
    await all;
    expect(s.log).toEqual(['0 start a', 2 * STAGGER_MS + ' start b', '500 end a', '500 start a', 2 * STAGGER_MS + 500 + ' end b', '1000 end a']);
  });
  it('does not wait for what is no blow, and goes on after a step that fails', async () => {
    const s = stage(400);
    const start = async (step: Step): Promise<void> => {
      if (step.fx === 'lifelink') return s.wait(60_000);
      if (step.fx === 'strike' && step.src === 'a') throw new Error('no such card on screen');
      return s.start(step);
    };
    let over = false;
    const all = stagger([strike('a'), { fx: 'lifelink', target: { player: 1 }, seat: 0 }, strike('b')], start, s.wait).then(() => (over = true));
    await s.turn(2 * STAGGER_MS + 400);
    await all;
    expect(over).toBe(true);
    expect(s.log).toEqual([2 * STAGGER_MS + ' start b', 2 * STAGGER_MS + 400 + ' end b']);
  });
});
