// The tokens tab: which tokens a deck makes, and choosing their art.
import { describe, expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../../testing/tableKit.js';
import { tokenRefFor } from '../viewModel.js';
import { MAIN } from './model.js';
import { TokensView, deckTokens } from './tokensView.js';
import { makeCtx } from './ctxKit.js';
import { testIndex } from './testKit.js';

useFakeDom();

const maker = indexCard('Zz Caller', 'Creature — Wizard', '{1}', '', { related: [{ name: 'Zz Wolf Token' }, { name: 'Zz Caller Back', attach: 'transform' }] });
const other = indexCard('Zz Keeper', 'Creature — Wizard', '{1}', '');
const wolf = indexCard('Zz Wolf Token', 'Token Creature — Wolf', '', '', { isToken: true, printings: [{ set: 'ZZA', num: '1' }, { set: 'ZZB', num: '2' }] });
const bird = indexCard('Zz Bird Token', 'Token Creature — Bird', '', '', { isToken: true, madeBy: ['Zz Keeper'] });

describe('the tokens a deck makes', () => {
  it('finds tokens its cards name, and tokens that name its cards', () => {
    const byName = new Map([maker, other, wolf, bird].map((c) => [c.name, c]));
    expect(deckTokens(['Zz Caller', 'Zz Keeper'], byName).map((t) => [t.name, t.makers])).toEqual([['Zz Bird Token', ['Zz Keeper']], ['Zz Wolf Token', ['Zz Caller']]]);
    expect(deckTokens([], byName)).toEqual([]);
  });

  it('keeps the art chosen for a token, and uses it when the token is made', () => {
    const made = makeCtx(testIndex([maker, wolf]));
    made.state.add(maker, MAIN);
    const view = new TokensView(made.ctx);
    view.setVisible(true);
    const el = asFake(view.element);
    el.find('art', (x) => x.getAttribute('aria-label') === 'Use ZZB · 2').click();
    expect(tokenRefFor(wolf)).toMatchObject({ set: 'ZZB', num: '2' });
    el.button('Add to the token list').click();
    expect(made.state.deck.entries.find((e) => e.zone === 'tokens')).toMatchObject({ name: 'Zz Wolf Token', set: 'ZZB' });
  });
});
