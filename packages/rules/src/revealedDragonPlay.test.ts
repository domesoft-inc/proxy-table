// A creature that enters asks what was done as it was cast: "if you revealed a Dragon card or controlled a Dragon as you cast
// this spell" (CR 601.2b, 603.4, 608.2h), played every way.
import { expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playedWhole, readCard, say } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const speaker = readCard('Test Speaker', 'Creature — Bird Monk', '{1}{W}', 'As an additional cost to cast this spell, you may reveal a Dragon card from your hand.\nDefender, flying\nWhen this creature enters, if you revealed a Dragon card or controlled a Dragon as you cast this spell, draw a card.', '0/4');
const dragon = (): CardSpec => readCard('Test Drake', 'Creature — Dragon', '{9}', 'Flying', '4/4');
const ox = (): CardSpec => readCard('Test Ox', 'Creature — Ox', '{9}', 'Vigilance', '4/4');
const slay = readCard('Test Slay', 'Instant', '{0}', 'Destroy target creature.');
const blink = readCard('Test Blink', 'Instant', '{0}', "Exile target creature, then return it to the battlefield under its owner's control.");
const pages = (): CardSpec[] => Array.from({ length: 5 }, (_x, i) => readCard('Test Page ' + i, 'Sorcery', '{9}', ''));
const table = (hand: CardSpec[], mine: CardSpec[], theirs: CardSpec[] = []): PlayTable => playedWhole({ hands: [[speaker, ...hand], []], battlefield: [mine, theirs], libraries: [pages(), []] });
const drew = (t: PlayTable): number => 5 - t.sc.state.zones.library[0]!.length;
const shown = (yes: boolean) => both(say(yes), pick(...(yes ? ['Test Drake'] : [])));

it('a card is drawn for a Dragon card revealed from hand, which stays there', () => {
  const t = table([dragon()], []);
  t.cast(0, 'Test Speaker', shown(true));
  expect([drew(t), t.names(t.hand(0)).includes('Test Drake')]).toEqual([1, true]);
});
it('and for a Dragon controlled as it was cast, also one that has died since', () => {
  const t = table([], [dragon()]);
  t.cast(0, 'Test Speaker');
  expect(drew(t)).toBe(1);
  const gone = table([slay], [dragon()]);
  gone.put(0, 'Test Speaker');
  gone.put(0, 'Test Slay', aimAt(['Test Drake']));
  gone.settle();
  expect([drew(gone), gone.names(gone.sc.state.zones.graveyard[0]!)]).toEqual([1, ['Test Drake', 'Test Slay']]);
});
it('not when the offer was declined, nothing could be revealed, or the Dragon is an opponent\'s', () => {
  const declined = table([dragon()], []);
  declined.cast(0, 'Test Speaker', shown(false));
  const none = table([ox()], [ox()], [dragon()]);
  none.cast(0, 'Test Speaker', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
  expect([drew(declined), drew(none)]).toEqual([0, 0]);
});
it('and not when it enters again without being cast', () => {
  const t = table([dragon(), blink], []);
  t.cast(0, 'Test Speaker', shown(true));
  t.cast(0, 'Test Blink', aimAt(['Test Speaker']));
  expect([drew(t), t.sc.find('Test Speaker').zone]).toEqual([1, 'battlefield']);
});
