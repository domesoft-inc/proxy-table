// What a review found in the computer player's seat (F15).
import { expect, it } from 'vitest';
import type { RulesCard } from '@proxytable/shared';
import { BotSeat } from './bot.js';

it('F15: the computer player keeps the layout of its own cards, by which a card in two parts is known', () => {
  const never = () => undefined;
  const seat = new BotSeat({ level: 'steady', timers: { setTimeout: () => 0, clearTimeout: never } as never, rng: () => 0, act: never, giveUp: never, company: () => false });
  const card = { name: 'Test Clerk', manaCost: '{1} // {2}', typeLine: 'Creature — Human // Sorcery', text: 'Vigilance\n---\nYou gain 2 life.', layout: 'prepare' } as unknown as RulesCard;
  seat.learn([card], true);
  const [own] = [...(seat as unknown as { cards: Map<string, { layout?: string }> }).cards.values()];
  expect(own?.layout).toBe('prepare');
});
