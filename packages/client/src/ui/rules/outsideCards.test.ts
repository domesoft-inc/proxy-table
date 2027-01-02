// "A card you own from outside the game": the search through the player's own cards inside the question,
// what is sent for the pick, and the whole way through the real room, in a game against the computer.
import type { Prompt } from '@proxytable/rules';
import { RULES_LIMITS } from '@proxytable/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { ManualClock } from '../../../../server/src/clock.js';
import { rulesCards, rulesDeck } from '../../../../server/src/game/rules/testkit.js';
import { seeded } from '../../../../server/src/game/testkit.js';
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';
import { demoIndex } from '../../demo/demoCards.js';
import { createRoomClient } from '../../net/roomClient.js';
import type { ClientOut } from '../../net/rulesTypes.js';
import { connectOffline } from '../../offline/offlineRoom.js';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, flush, obj, prompt, recordSends, rulesUi, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { ImageCache } from '../cardFace.js';
import { RulesController } from './controller.js';
import { loadOutsideReader, MAX_SHOWN } from './outsideCards.js';
import { renderPrompt } from './promptPanel.js';

useFakeDom();
beforeAll(async () => void (await loadOutsideReader()));

/** The demo cards, some with colors, and more. */
function myIndex(more: IndexCard[] = []): CardIndex {
  const index = demoIndex();
  const cards = new Map(index.byName);
  const color = (name: string, c: 'R' | 'B' | 'W') => cards.set(name, { ...cards.get(name)!, colors: [c], colorIdentity: [c] });
  color('Ember Volley', 'R');
  color('Gloom Tithe', 'B');
  for (const c of more) cards.set(c.name, c);
  return { ...index, byName: cards, findCard: (ref) => cards.get(ref.name) };
}
type Body = Extract<Prompt['body'], { k: 'outside' }>;
const ask = (over: Partial<Body> = {}): Body => ({ k: 'outside', filter: {}, max: 1, text: 'You may choose a card', identity: ['W'], ...over });

let asked = 0;
function panel(body: Body, index = myIndex()) {
  const q = { ...prompt(body, { k: 'outside', defs: [], objs: [] }), id: 'q' + ++asked };
  const f = fakeRules(seatView({ exile: [obj('e1', 'Dawn Recruit', { zone: 'exile' })], myPrompt: q }));
  const draw = (): FakeElement => asFake(renderPrompt(ui, () => {})!);
  const ui = rulesUi(f.controller, { index, images: new ImageCache(async () => null), rerender: () => (root = draw()) });
  let root = draw();
  const input = (type: string): FakeElement => root.find(type, (el) => el.tagName === 'input' && (el as unknown as { type: string }).type === type);
  return {
    ...f,
    input,
    search(text: string) {
      input('search').value = text;
      input('search').dispatch('input');
    },
    tiles: (): FakeElement[] => root.elements().filter((el) => el.tagName === 'button' && el.className.includes('r-card')),
    names: (): string[] => root.elements().filter((el) => el.className === 'r-card-name').map((el) => el.textContent),
    chip: (name: string): FakeElement => root.find(name, (el) => el.tagName === 'button' && el.className.includes('r-chip') && el.textContent === name),
    text: () => root.textContent,
  };
}

describe('the cards offered', () => {
  it('are those the effect asks for; without tokens and back faces', () => {
    expect(panel(ask({ filter: { types: ['creature'] } })).names())
      .toEqual(['Beacon Keeper', 'Captain Ilsa Vane', 'Copper Warden', 'Dawn Recruit', 'Grave Whisperer', 'Hollow Moon Stalker', 'Old Rootmother', 'Stormcrown Titan', 'Tidecaller Adept']);
  });

  it('leaves out the colors the commander does not have until asked for', () => {
    const p = panel(ask({ filter: { types: ['instant', 'sorcery'] } }));
    expect(p.names()).toEqual(['Twin Paths // Broken Vow']);
    expect(p.text()).toContain('colors your commander does not have (2)');
    p.input('checkbox').checked = true;
    p.input('checkbox').dispatch('change');
    expect(p.names()).toEqual(['Ember Volley', 'Gloom Tithe', 'Twin Paths // Broken Vow']);
  });

  it('are judged by what their own words make of them, as the room does', () => {
    const plain = demoIndex().byName.get('Plains')!;
    const card = (name: string, manaCost: string, text: string, typeLine: string, mainType: string): IndexCard => ({ ...plain, name, manaCost, text, typeLine, mainType, colors: [], colorIdentity: [] });
    const own = [
      card('Zz Prism', '{2}', 'Zz Prism is all colors.', 'Artifact', 'Artifact'),
      { ...card('Zz Up // Zz Down', '1U // 1R', 'You gain 2 life.\nFuse (You may cast one or both halves of this card from your hand.)\n\n---\n\nYou lose 3 life.\nFuse (You may cast one or both halves of this card from your hand.)', 'Instant', 'Instant'), layout: 'split' },
      card('Zz Bark', '{1}', 'Enchant creature\nEnchanted creature gets +1/+1.', 'Enchantment', 'Enchantment'),
    ];
    const names = (filter: Body['filter']): string[] => panel(ask({ filter }), myIndex(own)).names().filter((n) => n.startsWith('Zz'));
    expect(names({ colors: ['R'], types: ['artifact'] })).toEqual(['Zz Prism']);
    expect(names({ types: ['instant'], manaValue: ['<=', 2] })).toEqual([]);
    expect(names({ types: ['instant'], manaValue: ['>=', 4] })).toEqual(['Zz Up // Zz Down']);
    expect(names({ subtypes: ['Aura'] })).toEqual(['Zz Bark']);
  });

  it('can be searched as in the deck editor, and the search is kept when the panel is drawn again', () => {
    const p = panel(ask());
    p.search('t:golem');
    expect(p.names()).toEqual(['Copper Warden']);
    p.tiles()[0]!.click();
    expect(p.input('search').value).toBe('t:golem');
    expect(p.names()).toEqual(['Copper Warden']);
    p.search('nothing like it');
    expect(p.text()).toContain('None of your cards fits.');
  });

  it('draws no more than a screenful of a large folder, and says so', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ ...demoIndex().byName.get('Plains')!, name: 'Zz Field ' + i }));
    const p = panel(ask(), myIndex(many));
    expect(p.tiles()).toHaveLength(MAX_SHOWN);
    expect(p.text()).toContain('The first ' + MAX_SHOWN + ' of');
    p.search('zz field 199');
    expect(p.names()).toEqual(['Zz Field 199']);
    expect(p.tiles().map((el) => el.dataset.n)).toEqual(['1']);
  });
});

describe('the answer', () => {
  it('goes with the data of the card, its token and nothing else', () => {
    const p = panel(ask());
    p.search('beacon');
    p.tiles()[0]!.click();
    expect(p.controller.primaryAction()!.label).toBe('Choose Beacon Keeper');
    p.controller.primary(null);
    const m = p.sent.at(-1) as Extract<ClientOut, { t: 'rulesOutside' }>;
    expect(m).toMatchObject({ t: 'rulesOutside', prompt: p.controller.view!.myPrompt!.id, picks: [{ name: 'Beacon Keeper', set: 'DMO', num: '' }], v: p.controller.view!.v });
    expect(m.cards.map((c) => c.name)).toEqual(['Beacon Keeper', 'Spirit']);
  });

  it('goes with the other face', () => {
    const p = panel(ask());
    p.search('stalker');
    p.tiles()[0]!.click();
    p.controller.primary(null);
    expect((p.sent.at(-1) as Extract<ClientOut, { t: 'rulesOutside' }>).cards.map((c) => [c.name, c.side])).toEqual([['Hollow Moon Stalker', 'front'], ['Hollow Moon Beast', 'back']]);
  });

  it('is none, as any other answer, until something is picked', () => {
    const p = panel(ask());
    expect(p.controller.primaryAction()!.label).toBe('Choose none');
    p.controller.primary(null);
    expect(p.sent.at(-1)).toMatchObject({ t: 'rules', action: { t: 'answer', answer: { k: 'outside', defs: [], objs: [] } } });
  });

  it('is one card, or as many as the effect lets in', () => {
    const one = panel(ask());
    one.search('t:basic');
    one.tiles()[0]!.click();
    one.tiles()[1]!.click();
    expect(one.controller.draft!.brought.map((b) => b.ref.name)).toEqual(['Island']);
    const two = panel(ask({ max: 2 }));
    two.search('t:basic');
    for (const i of [0, 1, 2]) two.tiles()[i]!.click();
    expect(two.controller.draft!.brought.map((b) => b.ref.name)).toEqual(['Forest', 'Mountain']);
  });

  it('can be a card in exile where the effect says so, and then none from outside', () => {
    const p = panel(ask({ exile: ['e1'] }));
    p.search('plains');
    p.tiles()[0]!.click();
    p.chip('Dawn Recruit').click();
    p.controller.primary(null);
    expect(p.sent.at(-1)).toMatchObject({ t: 'rules', action: { answer: { k: 'outside', defs: [], objs: ['e1'] } } });
    p.tiles()[0]!.click();
    expect(p.controller.draft!.answer()).toEqual({ k: 'outside', defs: ['Plains'], objs: [] });
  });
});

describe('in a game against the computer', () => {
  it('the card picked comes into the hand', async () => {
    const clock = new ManualClock();
    const conn = connectOffline('Ann', 'Practice', { timers: clock, rng: seeded(2) });
    const sent = recordSends(conn);
    const deck = rulesDeck('S0');
    const wish = '{0}: You may reveal a creature card you own from outside the game and put it into your hand.';
    const cards = rulesCards('S0').map((c) => (c.name.endsWith('K000') ? { ...c, manaCost: '{0}', text: wish } : c));
    const client = createRoomClient(conn, null);
    const rules = new RulesController(client);
    await flush();
    const say = async (...ms: object[]): Promise<void> => {
      for (const m of ms) conn.send(m as never);
      await flush();
    };
    await say({ t: 'rulesCards', cards, reset: true }, deck, { t: 'bot', op: 'add' });
    await say({ t: 'bot', op: 'give', seat: 1, msg: { t: 'rulesCards', cards: rulesCards('S1'), reset: true } }, { t: 'bot', op: 'give', seat: 1, msg: rulesDeck('S1') }, { t: 'start' });
    const index = myIndex();
    const ui = rulesUi(rules, { index, images: new ImageCache(async () => null) });
    const hand = (): string[] => rules.view!.hand.map((o) => o.def!.name);
    let picked = false;
    for (let i = 0; i < 2000 && !hand().includes('Copper Warden'); i++) {
      const view = rules.view!;
      const can = (t: string) => view.myActions.find((h) => h.action.t === t)?.action;
      if (view.myPrompt?.body.k === 'outside') {
        const root = asFake(renderPrompt(ui, () => {})!);
        const box = root.find('search', (el) => el.className.includes('r-cards-filter'));
        box.value = 'copper';
        box.dispatch('input');
        root.find('tile', (el) => el.tagName === 'button' && el.className.includes('r-card')).click();
        rules.primary(null);
        picked = true;
      } else if (view.waiting.some((w) => w.seat === 0)) {
        const cast = view.stack.length === 0 && !view.myPrompt ? (can('activate') ?? view.myActions.find((h) => h.action.t === 'cast' && rules.object(h.obj ?? '')?.zone === 'command')?.action) : undefined;
        if (!cast) rules.primary(null);
        else rules.act(cast);
      } else clock.advance(100);
      await flush();
    }
    expect(picked).toBe(true);
    expect(hand()).toContain('Copper Warden');
    expect(rules.refusal).toBeNull();
    // Never more than the limit of the protocol, and only the card picked.
    const m = sent.find((x) => x.t === 'rulesOutside') as Extract<ClientOut, { t: 'rulesOutside' }>;
    expect(m.cards.map((c) => c.name)).toEqual(['Copper Warden']);
    expect(m.cards.length).toBeLessThanOrEqual(RULES_LIMITS.maxOutsideCards);
    conn.close();
  });
});
