// A card of a hand shown as a land enters is sent to the other seat only while it is shown (CR 701.20a).
import { describe, expect, it } from 'vitest';
import type { SeatView } from '@proxytable/rules';
import { act, sit } from '../../testkit.js';
import { defaultMove, lastView, rulesCards, rulesDeck, rulesRegistry } from './testkit.js';

describe('a card shown from a hand', () => {
  it('is not sent to the other seat, nor to one who comes back, once the land has entered', () => {
    const room = rulesRegistry(3).reg.create('SHWN', 'rules')!;
    const seats = ['Ann', 'Bob'].map((n) => sit(room, n));
    seats.forEach((p, s) => {
      const cards = rulesCards('S' + s).map((c) => (c.mainType === 'Land' ? { ...c, typeLine: 'Land', text: 'As ' + c.name + ' enters, you may reveal a Beast card from your hand. If you don\'t, ' + c.name + ' enters tapped.\n{T}: Add {G}.' } : c));
      act(room, p, { t: 'rulesCards', cards, reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    });
    act(room, seats[0]!, { t: 'start' });
    const view = (s: number): SeatView => lastView(seats[s]!.got)!;
    const go = (s: number, action: unknown): void => { act(room, seats[s]!, { t: 'rules', action, v: view(s).v } as never); };
    let shown: { by: number; name: string } | null = null;
    for (let i = 0; i < 200 && shown === null; i++) {
      for (const s of [0, 1]) {
        const v = view(s);
        const p = v.myPrompt;
        const land = v.myActions.find((h) => h.action.t === 'playLand');
        if (p?.body.k === 'chooseObjects' && p.title.startsWith('deciding whether to reveal') && p.body.from.length > 0) {
          const id = p.body.from[0]!;
          const name = v.hand.find((o) => o.id === id)!.def!.name;
          seats[1 - s]!.got.length = 0;
          go(s, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [id] } });
          shown = { by: s, name };
          break;
        }
        const move = land && !p ? land.action : defaultMove(v);
        if (move) { go(s, move); break; }
      }
    }
    expect(shown).not.toBeNull();
    const { by, name } = shown!;
    expect(view(by).battlefield.filter((o) => o.controller === by && !o.tapped)).toHaveLength(1);
    // Told once, as it was shown; and then no longer in what the seat is sent of the table.
    expect(JSON.stringify(seats[1 - by]!.got)).toContain(name);
    expect(JSON.stringify(view(1 - by))).not.toContain(name);
  });
});
