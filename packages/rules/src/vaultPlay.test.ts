import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const vault = written('Deep Store', 'Instant', '{B}', 'Look at the top five cards of your library. As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any order.');
const card = (n: number) => written('Page ' + n, 'Sorcery', '{G}', 'You gain 1 life.');

describe('paying life to look further (CR 119.4)', () => {
  it('pays once and keeps the second five on top', () => {
    const lib = Array.from({ length: 12 }, (_, i) => card(i));
    const t = playTable({ hands: [[vault], []], battlefield: [[], []], libraries: [lib, []] });
    let asks = 0;
    let kept: string[] = [];
    const answer = (p: import('./prompts.js').Prompt): import('./prompts.js').Answer | undefined => {
      if (p.body.k !== 'chooseObjects' || p.body.max === 0) return undefined;
      asks += 1;
      if (asks === 1) return { k: 'chooseObjects', objs: p.body.from };
      if (asks === 2) return { k: 'chooseObjects', objs: [] };
      kept = p.body.from.map((id) => t.sc.state.objects[id]!.card!);
      return { k: 'chooseObjects', objs: p.body.from };
    };
    const second = t.sc.state.zones.library[0]!.slice(-10, -5).map((id) => t.sc.state.objects[id]!.card).sort();
    t.cast(0, 'Deep Store', answer);
    t.settle(answer);
    const top = t.sc.state.zones.library[0]!.slice(-5).reverse().map((id) => t.sc.state.objects[id]!.card);
    expect([asks, t.sc.state.players[0]!.life, top]).toEqual([3, 39, kept]);
    expect([...kept].sort()).toEqual(second);
  });
});
