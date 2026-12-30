// Card names in the table log: found in the line, and hovered like a card on the table.
import { describe, expect, it } from 'vitest';
import { asElement, asFake, FakeElement } from '../testing/fakeDom.js';
import { cardView, indexCard, lookup, makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import { cardInfo } from './cards.js';
import { ChatPanel } from './chat.js';
import { canMagnify, hidesOnScroll } from './hoverZoom.js';
import { findNames, nameLinker, notePrints, type SeenPrints } from './logNames.js';
import type { Ui } from './uiTypes.js';

useFakeDom();

const known = (name: string): boolean => ['Lantern', 'Lantern Drake', 'Test Bear', 'Forest'].includes(name);
const names = (text: string): string[] => findNames(text, known).flatMap((part) => (part.card ? [part.text] : []));

describe('finding card names in a line', () => {
  it('takes the longest name, whole words only, and leaves the line as it was', () => {
    const line = "Lantern Drake deals 2 damage to Test Bear's owner; Forestry and Lanterns are not cards.";
    expect(names(line)).toEqual(['Lantern Drake', 'Test Bear']);
    expect(findNames(line, known).map((p) => p.text).join('')).toBe(line);
  });

  it('finds several in one list, with punctuation and counts around them', () => {
    expect(names('Ann mills Forest, Test Bear and Lantern to graveyard ×2')).toEqual(['Forest', 'Test Bear', 'Lantern']);
    expect(names('Nothing here.')).toEqual([]);
  });
});

describe('the table log', () => {
  const panel = (log: string[], mode: 'manual' | 'rules' = 'manual') => {
    const view = makeView({ seat: 0, players: [playerSummary(0, { battlefield: [cardView('Test Token')] }, { name: 'Forest' })] });
    view.log = log;
    view.settings = { ...view.settings, mode };
    const ui = { view, index: lookup([indexCard('Test Bear', 'Creature — Bear', '{1}{G}', '')]), send: () => {} } as unknown as Ui;
    const chat = new ChatPanel(() => ui);
    chat.render();
    return asFake(chat.element);
  };
  const links = (el: FakeElement): FakeElement[] => el.elements().filter((e) => e.classList.contains('log-card'));

  it.each(['manual', 'rules'] as const)('makes each card name in a %s line something to point at', (mode) => {
    const el = panel(['Forest taps Test Bear', 'Forest creates a Test Token token'], mode);
    // A player who is called like a card is left alone.
    expect(links(el).map((l) => l.textContent)).toEqual(['Test Bear', 'Test Token']);
    expect(el.textContent).toContain('Forest taps Test Bear');
    const bear = asElement(links(el)[0]!);
    expect(cardInfo(bear)?.card.ref?.name).toBe('Test Bear');
    expect(canMagnify(bear)).toBe(true);
  });
});

describe('the printings a log line may show', () => {
  it('are those its keeper has noted, or what is on the table when nobody keeps any', () => {
    const view = makeView({ seat: 0, players: [playerSummary(0, { battlefield: [cardView('Test Token')] }, { name: 'Ann' })] });
    const ui = { view, index: lookup([]) } as unknown as Ui;
    const linked = (link: ReturnType<typeof nameLinker>) => link('Ann taps Test Token').filter((p) => typeof p !== 'string').length;
    expect(linked(nameLinker(ui))).toBe(1);
    // Gathering them costs a walk over every card in sight, so it is done once, by the keeper.
    const seen: SeenPrints = new Map();
    expect(linked(nameLinker(ui, seen))).toBe(0);
    notePrints(seen, ui);
    expect(linked(nameLinker(ui, seen))).toBe(1);
  });
});

describe('reading the log while the game goes on', () => {
  it('keeps the lines already there, and does not scroll away from a name being pointed at', () => {
    const view = makeView({ seat: 0, players: [playerSummary(0, {}, { name: 'Ann' })] });
    view.log = ['Ann taps Test Bear'];
    const ui = { view, index: lookup([indexCard('Test Bear', 'Creature — Bear', '{1}{G}', '')]), send: () => {} } as unknown as Ui;
    const chat = new ChatPanel(() => ui);
    chat.render();
    const el = asFake(chat.element);
    const list = el.find('the log', (e) => e.classList.contains('log'));
    const name = list.elements().find((e) => e.classList.contains('log-card'))!;
    Object.assign(list, { scrollHeight: 500, clientHeight: 480, scrollTop: 20 });
    list.dispatch('pointerover', { target: name });
    view.log = ['Ann taps Test Bear', 'Ann draws a card'];
    chat.render();
    expect(list.elements().find((e) => e.classList.contains('log-card'))).toBe(name);
    expect(list.scrollTop).toBe(20);
    list.dispatch('pointerout', { target: name });
    view.log = [...view.log, 'Ann draws 2 cards'];
    chat.render();
    expect(list.scrollTop).toBe(500);
  });
});

describe('a full log, where the oldest line drops off as a new one arrives', () => {
  it('keeps the line being pointed at, even when an identical older one leaves', () => {
    const view = makeView({ seat: 0, players: [playerSummary(0, {}, { name: 'Ann' })] });
    view.log = ['Ann taps Test Bear', 'Ann draws a card', 'Ann taps Test Bear'];
    const ui = { view, index: lookup([indexCard('Test Bear', 'Creature — Bear', '{1}{G}', '')]), send: () => {} } as unknown as Ui;
    const chat = new ChatPanel(() => ui);
    chat.render();
    const list = asFake(chat.element).find('the log', (e) => e.classList.contains('log'));
    const names = () => list.elements().filter((e) => e.classList.contains('log-card'));
    const newest = names()[1];
    view.log = ['Ann draws a card', 'Ann taps Test Bear', 'Ann untaps Test Bear'];
    chat.render();
    expect(names()[0]).toBe(newest);
  });
});

describe('the log scrolling by itself', () => {
  it('leaves a name enlarged, while a scrolled card on the table is put away', () => {
    const box = (classes: string): HTMLElement => {
      const el = new FakeElement('span');
      el.className = classes;
      return asElement(el);
    };
    const holds = { contains: () => true } as unknown as Node;
    expect(hidesOnScroll(box('log-card'), holds)).toBe(false);
    expect(hidesOnScroll(box('card'), holds)).toBe(true);
  });
});

describe('a name in the log, when players have different printings of it', () => {
  const bear = (set: string) => cardView('Test Bear', { ref: { name: 'Test Bear', set, num: '1' } });
  const players = [playerSummary(0, { battlefield: [bear('ANN')] }, { name: 'Ann' }), playerSummary(1, { battlefield: [bear('BEA')] }, { name: 'Bea' })];
  const drawn = (line: string): (string | undefined)[] => {
    const view = makeView({ seat: 0, players });
    view.log = [line];
    const ui = { view, index: lookup([indexCard('Test Bear', 'Creature — Bear', '{1}{G}', '')]), send: () => {} } as unknown as Ui;
    const chat = new ChatPanel(() => ui);
    chat.render();
    return asFake(chat.element).elements().filter((e) => e.classList.contains('log-card')).map((e) => cardInfo(asElement(e))?.card.ref?.set);
  };

  it('shows the printing of the player the line says it belongs to', () => {
    expect(drawn("Bea's Test Bear blocks Ann's Test Bear.")).toEqual(['BEA', 'ANN']);
  });

  it('learns a printing that turns up after the line was written', () => {
    const view = makeView({ seat: 0, players: [players[0]!, playerSummary(1, {}, { name: 'Bea' })] });
    view.log = ['Bea casts Test Bear.'];
    const ui = { view, index: lookup([indexCard('Test Bear', 'Creature — Bear', '{1}{G}', '')]), send: () => {} } as unknown as Ui;
    const chat = new ChatPanel(() => ui);
    chat.render();
    const link = asFake(chat.element).find('the name', (e) => e.classList.contains('log-card'));
    view.players = players;
    chat.render();
    view.players = [players[0]!, playerSummary(1, {}, { name: 'Bea' })]; // gone again, still remembered
    chat.render();
    link.dispatch('pointerover');
    expect(cardInfo(asElement(link))?.card.ref?.set).toBe('BEA');
  });

  it('else shows that of the player the line is about', () => {
    expect(drawn('Bea casts Test Bear.')).toEqual(['BEA']);
    expect(drawn('Ann casts Test Bear.')).toEqual(['ANN']);
  });
});
