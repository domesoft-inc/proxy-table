import { describe, expect, it } from 'vitest';
import { memoryDisk } from '../desktop/disk.js';
import { addGroup, groupOf, importGroups, moveCards, noGroups, removeGroup, renameCard, renameGroup } from './groups.js';
import { createWorkshop } from './store.js';

const two = addGroup(addGroup(noGroups(), 'Frogs'), 'Toads');

describe('groups of cards', () => {
  it('are made once each, and hold cards by name', () => {
    expect(addGroup(two, ' frogs ')).toBe(two);
    expect(addGroup(two, '  ')).toBe(two);
    const moved = moveCards(two, ['Alpha Ox ', 'Beta Imp'], 'Frogs');
    expect(groupOf(moved, 'alpha ox')).toBe('Frogs');
    expect(groupOf(moveCards(moved, ['Beta Imp'], ''), 'Beta Imp')).toBe('');
  });

  it('take their cards along when renamed, and let them go when removed', () => {
    const moved = moveCards(two, ['Alpha Ox'], 'Frogs');
    const renamed = renameGroup(moved, 'Frogs', 'Newts');
    expect(renamed.names).toEqual(['Newts', 'Toads']);
    expect(groupOf(renamed, 'Alpha Ox')).toBe('Newts');
    expect(renameGroup(moved, 'Frogs', 'toads')).toBe(moved);
    expect(removeGroup(moved, 'Frogs')).toEqual({ names: ['Toads'], of: {} });
  });

  it('follow a renamed card', () => {
    const moved = moveCards(two, ['Alpha Ox'], 'Frogs');
    expect(groupOf(renameCard(moved, 'Alpha Ox', 'Bull', false), 'Bull')).toBe('Frogs');
    expect(groupOf(renameCard(moved, 'Alpha Ox', 'Bull', false), 'Alpha Ox')).toBe('');
    expect(groupOf(renameCard(moved, 'Alpha Ox', 'Bull', true), 'Alpha Ox')).toBe('Frogs');
  });

  it('come from an import for the cards that have none yet', () => {
    const mine = moveCards(two, ['Alpha Ox'], 'Toads');
    const next = importGroups(mine, [{ name: 'Alpha Ox', group: 'Pond' }, { name: 'Beta Imp', group: 'Pond' }, { name: 'Gamma Elk', group: 'FROGS' }]);
    expect(next.names).toEqual(['Frogs', 'Toads', 'Pond']);
    expect([groupOf(next, 'Alpha Ox'), groupOf(next, 'Beta Imp'), groupOf(next, 'Gamma Elk')]).toEqual(['Toads', 'Pond', 'Frogs']);
  });

  it('are kept in the workshop’s own folder, per set, and outlast discarding the set’s edits', async () => {
    const work = memoryDisk();
    const library = memoryDisk({ 'customsets/A.xml': new TextEncoder().encode('<cockatrice_carddatabase><cards></cards></cockatrice_carddatabase>') });
    const workshop = createWorkshop(library, work);
    expect(await workshop.groups('A.xml')).toEqual(noGroups());
    await workshop.saveGroups('A.xml', two);
    await workshop.discard('A.xml');
    expect(await createWorkshop(library, work).groups('A.xml')).toEqual(two);
    expect([...work.files.keys()]).toEqual(['groups/A.xml.json']);
  });
});
