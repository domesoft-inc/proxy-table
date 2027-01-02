// The sound slots: one per kind of event, each in one volume group.
export type GroupId = 'turn' | 'cards' | 'mana';
/** `music` and `booth` have a volume but no slots: the background tracks (audio/music.ts) and the commentators (booth/voices.ts). */
export type VolumeId = 'master' | 'music' | 'booth' | GroupId;

export const VOLUMES: readonly { id: VolumeId; label: string }[] = [
  { id: 'master', label: 'Master' },
  { id: 'music', label: 'Music' },
  { id: 'booth', label: 'Commentary' },
  { id: 'turn', label: 'Turn & Alerts' },
  { id: 'cards', label: 'Card Actions & Types' },
  { id: 'mana', label: 'Mana & Tapping' },
];

/** Listed in playing priority: when a big change is cut down, earlier slots win. */
const SLOT_LIST = [
  ['attacked', 'You are attacked', 'turn'],
  ['damage', 'You take damage', 'turn'],
  ['combat', 'Combat damage lands', 'turn'],
  ['yourTurn', 'Your turn starts', 'turn'],
  ['needsYou', 'The table needs you on another turn', 'turn'],
  ['ding', 'Someone rings your bell', 'turn'],
  ['ping', 'A card is pinged', 'turn'],
  ['lifeGain', 'You gain life', 'turn'],
  ['turnEnd', 'A turn passes', 'turn'],
  ['phase', 'A phase begins', 'turn'],
  ['destroyed', 'Card destroyed', 'cards'],
  ['exiled', 'Card exiled', 'cards'],
  ['planeswalker', 'Planeswalker', 'cards'],
  ['creature', 'Creature', 'cards'],
  ['instant', 'Instant', 'cards'],
  ['sorcery', 'Sorcery', 'cards'],
  ['artifact', 'Artifact', 'cards'],
  ['enchantment', 'Enchantment', 'cards'],
  ['battle', 'Battle / other type', 'cards'],
  ['land', 'Land', 'cards'],
  ['card', 'Card played (unknown or face down)', 'cards'],
  ['shuffle', 'Shuffle', 'cards'],
  ['draw', 'Draw a card', 'cards'],
  ['counter', 'Counter or token added', 'cards'],
  ['cardTap', 'Card turned sideways', 'cards'],
  ['tapW', 'White mana', 'mana'],
  ['tapU', 'Blue mana', 'mana'],
  ['tapB', 'Black mana', 'mana'],
  ['tapR', 'Red mana', 'mana'],
  ['tapG', 'Green mana', 'mana'],
  ['tapC', 'Colorless or many-colored mana', 'mana'],
] as const;

export type SlotId = (typeof SLOT_LIST)[number][0];

export const SLOTS: readonly { id: SlotId; label: string; group: GroupId }[] = SLOT_LIST.map(([id, label, group]) => ({ id, label, group }));

export const slotInfo = (id: SlotId) => SLOTS.find((s) => s.id === id)!;
