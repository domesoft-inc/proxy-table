// The player's own groups of a set's cards, for finding them in the list. Kept by the workshop, not
// in the set file, so grouping a card changes nothing that is uploaded.

export interface Groups {
  /** In the order the list shows them. */
  names: string[];
  /** A card's group, by its name in lower case, spaces at the end kept (spaces.ts). */
  of: Record<string, string>;
}

const key = (name: string): string => name.trimStart().toLowerCase();
export const noGroups = (): Groups => ({ names: [], of: {} });

const named = (groups: Groups, name: string): string | undefined => groups.names.find((n) => key(n.trim()) === key(name.trim()));

export const groupOf = (groups: Groups, card: string): string => (Object.hasOwn(groups.of, key(card)) ? groups.of[key(card)]! : '');

export function addGroup(groups: Groups, name: string): Groups {
  const clean = name.trim();
  return clean === '' || named(groups, clean) !== undefined ? groups : { ...groups, names: [...groups.names, clean] };
}

/** Into `group`, or out of any group when it is ''. */
export function moveCards(groups: Groups, cards: readonly string[], group: string): Groups {
  const of = new Map(Object.entries(groups.of));
  for (const card of cards) {
    if (group === '') of.delete(key(card));
    else of.set(key(card), group);
  }
  return { ...groups, of: Object.fromEntries(of) };
}

export function renameGroup(groups: Groups, from: string, to: string): Groups {
  const clean = to.trim();
  const taken = named(groups, clean);
  if (clean === '' || (taken !== undefined && taken !== from)) return groups;
  return {
    names: groups.names.map((n) => (n === from ? clean : n)),
    of: Object.fromEntries(Object.entries(groups.of).map(([card, group]) => [card, group === from ? clean : group])),
  };
}

export function removeGroup(groups: Groups, name: string): Groups {
  return { names: groups.names.filter((n) => n !== name), of: Object.fromEntries(Object.entries(groups.of).filter(([, group]) => group !== name)) };
}

/** `keep`: another card still has the old name, so that one stays where it is. */
export function renameCard(groups: Groups, from: string, to: string, keep: boolean): Groups {
  const group = groupOf(groups, from);
  if (group === '' || key(from) === key(to)) return groups;
  return moveCards(keep ? groups : moveCards(groups, [from], ''), [to], group);
}

/** Groups as another program had them, for the cards that have none here. */
export function importGroups(groups: Groups, cards: readonly { name: string; group: string }[]): Groups {
  let next = groups;
  for (const card of cards) {
    if (card.group.trim() === '' || groupOf(next, card.name) !== '') continue;
    next = addGroup(next, card.group);
    next = moveCards(next, [card.name], named(next, card.group)!);
  }
  return next;
}
