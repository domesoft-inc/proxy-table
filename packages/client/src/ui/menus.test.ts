// Pop-up menus by keyboard: where the arrow keys, Tab, Home and End move focus, and the roles that
// let a screen reader announce the menu.
import { describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { mountTable } from '../testing/mountKit.js';
import { useFakeDom } from '../testing/tableKit.js';
import { closeMenu, menuStep, openMenu } from './menus.js';

describe('menu keys', () => {
  it('moves down and up with the arrows and Tab, wrapping round, and jumps with Home and End', () => {
    expect(menuStep(4, 0, 'ArrowDown')).toBe(1);
    expect(menuStep(4, 3, 'ArrowDown')).toBe(0);
    expect(menuStep(4, 0, 'ArrowUp')).toBe(3);
    expect(menuStep(4, 1, 'Tab')).toBe(2);
    expect(menuStep(4, 1, 'Tab', true)).toBe(0);
    expect(menuStep(4, 2, 'Home')).toBe(0);
    expect(menuStep(4, 0, 'End')).toBe(3);
    // Nothing focused yet: down goes to the first.
    expect(menuStep(4, -1, 'ArrowDown')).toBe(0);
    expect(menuStep(4, 1, 'Enter')).toBeNull();
    expect(menuStep(0, 0, 'ArrowDown')).toBeNull();
  });
});

describe('menus on the table', () => {
  useFakeDom();
  const menu = (): FakeElement => asFake(document.body as unknown as Element).find('menu', (e) => e.className === 'menu');

  it('names the menu after its first header and marks each choice as a menu item', () => {
    openMenu(0, 0, [{ header: 'Plains · Battlefield' }, { label: 'Tap', action: () => {} }, { separator: true }, { label: 'Exile', action: () => {} }]);
    expect(menu().getAttribute('role')).toBe('menu');
    expect(menu().getAttribute('aria-label')).toBe('Plains · Battlefield');
    const items = menu().elements().filter((e) => e.tagName === 'button');
    expect(items.map((e) => [e.textContent, e.getAttribute('role')])).toEqual([['Tap', 'menuitem'], ['Exile', 'menuitem']]);
    closeMenu();
  });

  it('starts a pile\'s menu with the card, then the whole pile, then this card, sending what a click on each card would', () => {
    const t = mountTable();
    const own = t.root.find('own area', (e) => e.className.split(' ').includes('me'));
    const pile = own.find('pile', (e) => e.className.startsWith('bf-pile'));
    const top = pile.find('top card', (e) => e.className.split(' ').includes('card'));
    top.dispatch('contextmenu', { clientX: 10, clientY: 10 });
    const headers = menu().elements().filter((e) => e.className === 'menu-header').map((e) => e.textContent);
    expect(headers.slice(0, 3)).toEqual(['Plains · Battlefield', 'Pile of 2', 'This card']);
    menu().find('tap all', (e) => e.tagName === 'button' && e.textContent === 'Tap all 2').click();
    expect(t.sent.slice(-2)).toEqual([
      { t: 'tap', iid: expect.any(String), tapped: true },
      { t: 'tap', iid: expect.any(String), tapped: true },
    ]);
    closeMenu();
    t.close();
  });
});
