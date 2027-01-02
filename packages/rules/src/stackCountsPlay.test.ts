// Counts that read a list of objects count a stack of tokens (swarm.ts) for each token in it: a stack of N comes to
// the same as N tokens that stand one by one. Invented cards.
import { describe, expect, it } from 'vitest';
import { checkStoried, hasStory } from './blessing.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { landsMaking } from './couldProduce.js';
import { mostOfOneType } from './creatureTypes.js';
import { copySummed } from './effects/laterPlayed.js';
import { partySize } from './kinds.js';
import { fewestBlockers, ruleBoard } from './rules.js';
import { happened, happenedLastTurn, howMany, stamp, tally, turnLog, type GameState, type ObjId } from './state.js';
import { setMany } from './swarm.js';
import { hasTrait } from './traits.js';
import { moreMatches, type MoreFact } from './triggerMore.js';
import { plain } from './turnFacts.js';
import { playTable, readCard, type PlayTable } from './testing/play.js';
import { artifact, basic, creature, expectInvariants, land, token, type CardSpec } from './testing/scenario.js';
import { untapStep } from './untapStep.js';

const asToken = (spec: CardSpec): CardSpec => ({ ...spec, card: { ...spec.card, isToken: true } });
const frog = (subtypes = ['Frog'], keywords: 'changeling'[] = []): CardSpec => token('Frog', 1, 1, { subtypes, keywords, colors: ['G'] });
const library = (): CardSpec[] => Array.from({ length: 10 }, () => basic('Forest'));

interface Table { t: PlayTable; tokens: ObjId[] }

/** n of a token on one side, as a stack (many) or one by one, and other cards beside them. */
function table(spec: CardSpec, n: number, many: boolean, mine: CardSpec[] = [], more: { side?: 0 | 1; hand?: CardSpec[]; theirs?: CardSpec[]; tapped?: boolean; counters?: Record<string, number> } = {}): Table {
  const { side = 0, hand = [], theirs = [], tapped, counters } = more;
  const placed = { spec, ...(tapped ? { tapped } : {}), ...(counters ? { counters } : {}) };
  const sides = [[...mine], [...theirs]];
  sides[side]!.unshift(placed as unknown as CardSpec);
  const t = playTable({ battlefield: sides, hands: [hand, []], libraries: [library(), library()] });
  const state = t.sc.state;
  const first = state.zones.battlefield.map((id) => state.objects[id]!).find((o) => o.kind === 'token')!;
  const tokens = [first.id];
  if (many) setMany(first, n);
  else for (let i = 1; i < n; i++) {
    const id = 'copy' + i;
    state.objects[id] = { ...clone(first), id, timestamp: stamp(state) };
    state.zones.battlefield.push(id);
    tokens.push(id);
  }
  return { t, tokens };
}
/** The same asked of a stack and of single tokens: one answer, which is returned. */
function same<T>(ask: (many: boolean) => T): T {
  const stack = ask(true);
  expect(stack).toEqual(ask(false));
  return stack;
}
const attack = (state: GameState, ids: readonly ObjId[], blockers: { id: ObjId; blocking: ObjId[] }[] = []): void => {
  state.turn.combat = { attackers: ids.map((id) => ({ id, target: { player: 1 }, defender: 1, blocked: blockers.length > 0, blockedBy: blockers.map((b) => b.id) })), blockers, attackersDeclared: true, blockersDeclared: true, firstStrikeStep: false, dealtFirstStrike: [] } as unknown as NonNullable<GameState['turn']['combat']>;
};
/** A permanent's "{0}: ..." used. */
const use = (x: Table, name: string): void => { x.t.activate(0, name, 0); expectInvariants(x.t.sc.state, x.t.sc.lib); };

describe('a stack of tokens in counts', () => {
  it('three artifacts in one stack give an enduring story (CR 702.195a)', () => {
    expect(same((many) => {
      const keeper = readCard('Test Keeper', 'Creature — Bird', '{1}', 'Storied', '1/1');
      const { t } = table(asToken(artifact('Relic', '{0}')), 3, many, [keeper]);
      checkStoried(t.sc.state, t.sc.lib);
      return hasStory(t.sc.state, 0);
    })).toBe(true);
  });

  it('each land of a stack could produce the mana (CR 106.7)', () => {
    expect(same((many) => { const { t } = table(asToken(land('Bog', ['C'])), 4, many, [], { side: 1 }); return landsMaking(t.sc.state, t.sc.lib, 0, 'C'); })).toBe(4);
  });

  it('each token has the creature types (CR 205.3m)', () => {
    const lore = readCard('Test Lore', 'Artifact', '{0}', '{0}: You gain life equal to the greatest number of creatures you control that have a creature type in common.');
    for (const spec of [frog(), frog(['Frog'], ['changeling'])]) {
      expect(same((many) => { const x = table(spec, 5, many, [lore, creature('Newt', '{1}', 1, 1, { subtypes: ['Frog'] })]); use(x, 'Test Lore'); return x.t.life(0); })).toBe(46);
    }
    expect(mostOfOneType([{ subtypes: ['Frog'], many: 3 }, { subtypes: [], keywords: ['changeling'], types: ['creature'], many: 2 }])).toBe(5);
  });

  it('a party is filled by as many of a stack as there are roles (CR 700.8a)', () => {
    const muster = readCard('Test Muster', 'Artifact', '{0}', '{0}: You gain 1 life for each creature in your party.');
    for (const [n, gained] of [[2, 2], [9, 4]] as const) {
      expect(same((many) => { const x = table(frog(['Frog'], ['changeling']), n, many, [muster]); use(x, 'Test Muster'); return x.t.life(0) - 40; })).toBe(gained);
    }
    const both = { subtypes: ['Cleric', 'Wizard'], many: 150 };
    expect(partySize([both])).toBe(2);
  });

  it('each token adds its own mana symbols (CR 107.4)', () => {
    const count = readCard('Test Tally', 'Artifact', '{0}', '{0}: You gain 1 life.');
    const ability = count.extra[0]!;
    if (ability.kind === 'activated') ability.effect.steps = [{ op: 'gainLife', who: 'you', n: { symbols: 'G', of: { t: 'each', filter: { types: ['creature'], controller: 'you' } } } }];
    const green = asToken(creature('Toad', '{G}{G}', 1, 1));
    expect(same((many) => { const x = table(green, 3, many, [count]); use(x, 'Test Tally'); return x.t.life(0) - 40; })).toBe(6);
  });

  it('a stack is enough to sacrifice two (CR 701.21a)', () => {
    const feast = readCard('Test Feast', 'Sorcery', '{0}', 'You may sacrifice two creatures. If you do, you gain 5 life.');
    expect(same((many) => {
      const { t } = table(frog(), 3, many, [], { hand: [feast] });
      t.cast(0, 'Test Feast', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      return [t.life(0), tally(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!))];
    })).toEqual([45, 1]);
  });

  it('each one that phased out is counted (CR 702.26)', () => {
    const halt = readCard('Test Halt', 'Enchantment', '{0}', 'When ~ enters, untap all creatures, then those creatures phase out until ~ leaves the battlefield. Put a time counter on ~ for each creature that phased out this way.');
    expect(same((many) => { const { t } = table(frog(), 3, many, [], { hand: [halt] }); t.cast(0, 'Test Halt'); return t.sc.find('Test Halt').counters.time; })).toBe(3);
  });

  it('"all creatures defending player controls" are as many as the stack holds (CR 509.1b)', () => {
    const giant = readCard('Test Giant', 'Creature — Giant', '{1}', "~ can't be blocked unless all creatures defending player controls block it.", '5/5');
    expect(same((many) => {
      const { t } = table(frog(), 4, many, [giant], { side: 1 });
      const id = t.sc.id('Test Giant');
      attack(t.sc.state, [id]);
      // (The Frogs are on the side it attacks.)
      return fewestBlockers(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), chars(t.sc.state, t.sc.lib, id));
    })).toBe(4);
  });

  it('a counter for each other creature with a counter (CR 614.1c)', () => {
    const joiner = readCard('Test Joiner', 'Creature — Ox', '{0}', '~ enters with a +1/+1 counter on it for each other creature you control with a +1/+1 counter on it.', '1/1');
    expect(same((many) => { const { t } = table(frog(), 3, many, [], { hand: [joiner], counters: { '+1/+1': 1 } }); t.cast(0, 'Test Joiner'); return t.sc.find('Test Joiner').counters['+1/+1']; })).toBe(3);
  });

  it('the total power of those creatures counts each (CR 707.9)', () => {
    const { t, tokens } = table(frog(), 6, true);
    const steps = copySummed({ state: t.sc.state, lib: t.sc.lib, memo: { them: tokens } } as unknown as Parameters<typeof copySummed>[0], { op: 'copySummed', more: [] });
    expect(JSON.stringify(steps)).toContain('{"k":"setPT","power":6,"toughness":6}');
  });

  it('each creature blocking is counted (CR 509.1g)', () => {
    const post = readCard('Test Post', 'Creature — Ox', '{1}', '~ gets +3/+0 as long as two or more creatures are blocking ~.', '1/1');
    expect(same((many) => {
      const { t, tokens } = table(frog(), 2, many, [post], { side: 1 });
      const id = t.sc.id('Test Post');
      attack(t.sc.state, [id], tokens.map((b) => ({ id: b, blocking: [id] })));
      return chars(t.sc.state, t.sc.lib, id).power;
    })).toBe(4);
  });

  it('the most common color counts each token (CR 105.2)', () => {
    const banner = readCard('Test Banner', 'Creature — Ox', '{1}', '~ gets +2/+2 as long as green is the most common color among all permanents or is tied for most common.', '1/1');
    const white = (name: string): CardSpec => creature(name, '{W}', 1, 1);
    expect(same((many) => { const { t } = table(frog(), 3, many, [banner, white('One'), white('Two')]); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Banner')).power; })).toBe(3);
  });

  it('each token that attacked is counted (CR 508.1)', () => {
    expect(same((many) => {
      const { t, tokens } = table(frog(), 5, many);
      const log = turnLog(t.sc.state);
      log.attacked = [...tokens];
      log.asAttacked = tokens.map((id) => plain(chars(t.sc.state, t.sc.lib, id)));
      const kept = happened(t.sc.state, 'creatureAttacked', 'you', 0);
      delete log.asAttacked;
      return [kept, happened(t.sc.state, 'creatureAttacked', 'anyone', 0)];
    })).toEqual([5, 5]);
  });

  it('each token that entered last turn is counted, but for the one that asks', () => {
    expect(same((many) => {
      const { t, tokens } = table(frog(), 5, many);
      turnLog(t.sc.state).asEntered = tokens.map((id) => plain(chars(t.sc.state, t.sc.lib, id)));
      t.sc.state.turn.number += 1;
      const asked = (): number[] => [null, tokens[0]!].map((butNot) => happenedLastTurn(t.sc.state, 'creatureEntered', 'you', 0, butNot));
      const before = asked();
      turnLog(t.sc.state);   // The new turn's log keeps the same.
      return [before, asked()];
    })).toEqual([[5, 4], [5, 4]]);
  });

  it('a trigger counts each blocker, each attacker and their power (CR 508.1, 509.1)', () => {
    const ask = (many: boolean, more: object, subject: 'first' | 'other', blockers = false): boolean => {
      const { t, tokens } = table(frog(), 3, many, [creature('Newt', '{1}', 2, 2)]);
      const newt = t.sc.id('Newt');
      const state = t.sc.state;
      if (blockers) attack(state, [newt], tokens.map((id) => ({ id, blocking: [newt] })));
      else attack(state, subject === 'other' ? [...tokens, newt] : tokens);
      const of = (id: ObjId) => chars(state, t.sc.lib, id);
      const fact = { ev: 'attacks', subject: of(subject === 'other' ? newt : tokens[0]!), combat: true, bindings: {}, attacked: 1, player: 0 } as unknown as MoreFact;
      return moreMatches(state, { ev: 'attacks', more } as never, fact, { chars: of, matches: () => true, source: null, you: 0, earlier: () => 0 });
    };
    const check = (more: object, subject: 'first' | 'other', blockers = false): boolean => same((many) => ask(many, more, subject, blockers));
    expect([check({ blockers: ['=', 3] }, 'other', true), check({ withOthers: ['=', 2, {}] }, 'first'), check({ withOthers: ['=', 3, {}] }, 'other'), check({ totalPower: ['=', 3] }, 'first'), check({ onlyThere: true }, 'first')]).toEqual([true, true, true, true, false]);
  });

  it('a stack of attackers is not alone (CR 506.5)', () => {
    expect(same((many) => {
      const { t, tokens } = table(frog(), 3, many);
      attack(t.sc.state, tokens);
      return hasTrait(t.sc.state, { alone: true }, chars(t.sc.state, t.sc.lib, tokens[0]!), 0, t.sc.lib);
    })).toBe(false);
  });

  it('as many of a stack as its player likes are devoured (CR 702.82a)', () => {
    const glutton = readCard('Test Glutton', 'Creature — Dragon', '{2}', 'Devour 2\nWhen this creature enters, you gain 1 life for each creature it devoured.', '1/1');
    for (const eaten of [0, 1, 3, 5]) {
      expect(same((many) => {
        const { t } = table(frog(), 5, many, [], { hand: [glutton] });
        const life = t.life(0);
        t.cast(0, 'Test Glutton', (p) => (p.title === 'choosing what to devour' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, eaten) } : undefined));
        expectInvariants(t.sc.state, t.sc.lib);
        const left = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.kind === 'token');
        return [t.sc.find('Test Glutton').counters['+1/+1'] ?? 0, t.life(0) - life, tally(left)];
      })).toEqual([2 * eaten, eaten, 5 - eaten]);
    }
  });

  it('only so many of a stack untap under a limit (CR 502.3)', () => {
    const yoke = readCard('Test Yoke', 'Artifact', '{0}', "Players can't untap more than one land during their untap steps.");
    for (const n of [1, 2, 4]) {
      expect(same((many) => {
        const { t } = table(asToken(land('Bog', ['C'])), n, many, [yoke], { tapped: true });
        untapStep(t.sc.state, t.sc.lib, 0);
        const prompt = t.sc.state.pending?.prompts[0];
        if (prompt?.body.k === 'chooseObjects') {
          // Only single tokens are offered.
          expect(prompt.body.from.map((id) => howMany(t.sc.state.objects[id]))).toEqual(prompt.body.from.map(() => 1));
          t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseObjects', objs: prompt.body.from.slice(-1) } });
        }
        expectInvariants(t.sc.state, t.sc.lib);
        const bogs = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.kind === 'token');
        return [tally(bogs.filter((o) => !o.status.tapped)), tally(bogs.filter((o) => o.status.tapped))];
      })).toEqual([1, n - 1]);
    }
  });
});
