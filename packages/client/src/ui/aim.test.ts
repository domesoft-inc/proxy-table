// Where the mouse is, said in terms of the table: read on the pointing player's screen and found
// again on a watcher's, where the same things sit somewhere else and at another size.
import { describe, expect, it } from 'vitest';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { aimAt, placeOf, seatsAcross } from './aim.js';

type Box = [left: number, top: number, width: number, height: number];

function node(cls: string, data: Record<string, string>, box: Box | null, ...children: FakeElement[]): FakeElement {
  const el = new FakeElement('div');
  el.className = cls;
  Object.assign(el.dataset, data);
  const [left, top, width, height] = box ?? [0, 0, 0, 0];
  el.getBoundingClientRect = () => ({ left, top, width, height });
  el.append(...children);
  return el;
}

/** A table as `me` sees it: their own area below, one opponent above. */
function screen(me: number, other: number) {
  const card = node('card', { iid: 'c1' }, [100, 450, 50, 70]);
  const mine = node('bf', { aim: 'battlefield' }, [0, 400, 400, 200], card);
  const slots = [0, 1, 2].map((i) => node('hand-slot', {}, [i * 60, 620, 50, 70], node('card', { iid: `h${i}` }, [i * 60, 620, 50, 70])));
  const hand = node('hand-cards', { aim: 'hand' }, [0, 620, 200, 80], ...slots);
  const own = node('me seat-area', { seat: String(me) }, [0, 400, 400, 300], mine, hand);
  const theirs = node('bf', { aim: 'battlefield' }, [0, 100, 200, 100]);
  const backs = [0, 1].map((i) => node('opp-hand-slot', {}, [300 + i * 20, 20, 20, 30]));
  const plate = node('opp-head', { aim: 'plate' }, [0, 0, 400, 60], node('plate-hand', { aim: 'hand' }, [300, 20, 60, 30], ...backs));
  const opp = node('opp seat-area', { seat: String(other) }, [0, 0, 400, 200], plate, theirs);
  const table = node('table', { aim: 'table', me: String(me) }, [0, 0, 400, 700], opp, own);
  const side = node('side', {}, [400, 0, 100, 700]);
  const root = node('pt-root', {}, [0, 0, 500, 700], table, side);
  return { root: asElement(root), table, side, card, mine, slots, theirs, opp, own };
}
const at = (el: FakeElement, x: number, y: number) => aimAt(asElement(el), x, y);

describe('reading what the mouse is over', () => {
  const a = screen(0, 1);

  it('names the card, and how far across it', () => {
    expect(at(a.card, 125, 485)).toEqual({ seat: 0, zone: 'battlefield', iid: 'c1', x: 0.5, y: 0.5 });
  });

  it('counts which card of the hand', () => {
    expect(at(a.slots[2]!.childNodes[0] as FakeElement, 145, 655)).toEqual({ seat: 0, zone: 'hand', index: 2, iid: 'h2', x: 0.5, y: 0.5 });
  });

  it('measures open battlefield from the edge that faces the others, on either side', () => {
    expect(at(a.mine, 100, 450)).toEqual({ seat: 0, zone: 'battlefield', x: 0.25, y: 0.25 });
    expect(at(a.theirs, 50, 175)).toEqual({ seat: 1, zone: 'battlefield', x: 0.25, y: 0.25 });
  });

  it('says nothing about the side panel, or anything else off the table', () => {
    expect(at(a.side, 450, 10)).toBeNull();
    expect(aimAt(null, 0, 0)).toBeNull();
  });
});

describe('finding it again on a watcher\'s screen', () => {
  // The watcher follows seat 1, so seat 0 is the small board at the top.
  const b = screen(1, 0);

  it('lands on the same card wherever it is drawn', () => {
    expect(placeOf(b.root, { seat: 0, zone: 'battlefield', iid: 'c1', x: 0.5, y: 0.5 })).toMatchObject({ x: 125, y: 485 });
  });

  it('turns open battlefield round with the board', () => {
    expect(placeOf(b.root, { seat: 0, zone: 'battlefield', x: 0.25, y: 0.25 })).toMatchObject({ x: 50, y: 175 });
    expect(placeOf(b.root, { seat: 1, zone: 'battlefield', x: 0.25, y: 0.25 })).toMatchObject({ x: 100, y: 450 });
  });

  it('puts a card in a hidden hand on the card back in that place', () => {
    expect(placeOf(b.root, { seat: 0, zone: 'hand', index: 1, x: 0.5, y: 0.5 })).toMatchObject({ x: 330, y: 35 });
    expect(placeOf(b.root, { seat: 0, zone: 'hand', index: 9, x: 0.5, y: 0.5 })).toMatchObject({ x: 330, y: 35 });
    expect(placeOf(b.root, { seat: 1, zone: 'hand', index: 1, x: 0.5, y: 0.5 })).toMatchObject({ x: 85, y: 655 });
  });

  it('falls back to the player\'s plate or area, and gives up on a seat not shown', () => {
    expect(placeOf(b.root, { seat: 0, zone: 'exile', x: 0, y: 0 })).toMatchObject({ x: 0, y: 0 });
    expect(placeOf(b.root, { seat: 3, zone: 'battlefield', x: 0, y: 0 })).toBeNull();
  });

  it('passes over what is in the page but not drawn', () => {
    const c = screen(1, 0);
    const copy = node('card', { iid: 'c2' }, null);
    c.opp.append(copy, node('card', { iid: 'c2' }, [10, 120, 50, 70]));
    expect(placeOf(c.root, { seat: 0, zone: 'battlefield', iid: 'c2', x: 0, y: 0 })).toMatchObject({ x: 10, y: 120 });
    copy.dataset.iid = 'c3';
    // Not drawn anywhere: the spot on the battlefield it was on.
    expect(placeOf(c.root, { seat: 0, zone: 'battlefield', iid: 'c3', x: 0, y: 0 })).toMatchObject({ x: 0, y: 200 });
  });

  it('knows who sits across: everyone but the side drawn as one\'s own, and nobody over the whole table', () => {
    expect([...seatsAcross(b.root)]).toEqual([0]);
    b.table.classList.add('watching');
    expect([...seatsAcross(b.root)]).toEqual([]);
    b.table.classList.remove('watching');
  });
});
