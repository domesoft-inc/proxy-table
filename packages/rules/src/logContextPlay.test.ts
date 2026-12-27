// The log says which card did what, and to what: from invented card text, through play, to the
// lines everyone reads.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import { describe as line } from './log.js';
import { aimAt, fight, playTable, written, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const names = ['Ann', 'Bea'];
const beast = (name: string, pt: string, text = ''): CardSpec => written(name, 'Creature — Beast', '{1}{G}', text, { pt });
const spell = (name: string, text: string): CardSpec => written(name, 'Sorcery', '{G}', text);
const bear = beast('Test Bear', '2/2');
const said = (t: PlayTable, events: readonly GameEvent[]): string[] => events.map((e) => line(t.sc.state, t.sc.lib, e, names)).filter((l): l is string => l !== null);

/** Ann casts a sorcery, at Bea's bear when it wants a target. */
function cast(card: CardSpec, name: string, aim = true): string[] {
  const t = playTable({ hands: [[card], []], battlefield: [[], [bear]] });
  return said(t, t.cast(0, name, aim ? aimAt(['Test Bear']) : undefined));
}

describe('which card did what', () => {
  it('names what destroyed, exiled, returned and tapped', () => {
    expect(cast(spell('Test Murder', 'Destroy target creature.'), 'Test Murder')).toContain("Test Murder destroys Bea's Test Bear (from the battlefield to Bea's graveyard).");
    expect(cast(spell('Test Banish', 'Exile target creature.'), 'Test Banish')).toContain("Test Banish exiles Bea's Test Bear (from the battlefield to exile).");
    expect(cast(spell('Test Gust', "Return target creature to its owner's hand."), 'Test Gust')).toContain("Test Gust returns Bea's Test Bear to Bea's hand from the battlefield.");
    expect(cast(spell('Test Snare', 'Tap target creature.'), 'Test Snare')).toContain("Test Snare taps Bea's Test Bear.");
  });

  it('names where counters, life and tokens came from', () => {
    expect(cast(spell('Test Boon', 'Put two +1/+1 counters on target creature.'), 'Test Boon')).toContain("Bea's Test Bear gets two +1/+1 counters from Test Boon (now 2).");
    expect(cast(spell('Test Tonic', 'You gain 3 life.'), 'Test Tonic', false)).toContain('Ann gains 3 life from Test Tonic (now 43).');
    expect(cast(spell('Test Sprout', 'Create a 1/1 green Saproling creature token.'), 'Test Sprout', false)).toContain('Ann creates Saproling (Test Sprout).');
  });

  it('names what dealt damage that became counters', () => {
    const t = playTable({ battlefield: [[beast('Test Blight', '2/2', 'Wither')], [beast('Test Wall', '0/5')]] });
    const events = fight(t, [['Test Blight', 1]], [['Test Wall', 'Test Blight']]);
    expect(said(t, events)).toContain("Bea's Test Wall gets two -1/-1 counters from Test Blight (now 2).");
  });

  it('says who crewed a Vehicle, and with which creatures', () => {
    const wagon = written('Test Wagon', 'Artifact — Vehicle', '{3}', 'Crew 3', { pt: '4/3' });
    const t = playTable({ battlefield: [[wagon, bear, beast('Test Cub', '1/1')], []] });
    const offered = legalActions(t.sc.state, t.sc.lib, 0).map((h) => h.action).find((a) => a.t === 'activate' && a.obj === t.sc.id('Test Wagon'));
    if (!offered || offered.t !== 'activate') throw new Error('crew is not offered');
    const events = t.activate(0, 'Test Wagon', offered.ability);
    expect(said(t, events)).toContain('Ann crews Test Wagon with Test Bear and Test Cub.');
  });
});
