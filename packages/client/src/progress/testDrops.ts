// The testing screen's button that shows a finished game with every kind of drop at once.
import { ADVANCED_GROUPS, VERSUS_ROWS, type AdvancedKind, type AdvancedStats, type AdvancedValue, costOf, dropCards, finishGame, noStats } from '@proxytable/shared';
import './testDrops.css';
import { picture } from '../casino/pictures.js';
import { BACKS } from '../store/content/backs.js';
import { changeLocal } from './profile.js';
import { showScoreboard } from './scoreboard.js';
import { make } from './ui.js';

/** An invented card, with a casino picture for its art. */
function sampleCard(name: string): HTMLElement {
  const card = make('div', 'td-card');
  card.append(make('span', '', name), picture('🐉', '', ''), make('span', '', 'Creature · Dragon'),
    make('span', 'td-text', 'Flying. When it enters, it deals 2 damage.'), make('b', '', '3/3'));
  return card;
}

/** An invented figure for everything there is, a few of them nothing. */
function sampleAdvanced(): AdvancedStats {
  const value = (kind: AdvancedKind | undefined, i: number): AdvancedValue => {
    const x = (i * 7) % 23;
    if (kind === 'yesno') return i % 3 === 0;
    if (kind === 'named') return { name: ['Ember Drake', 'Tide Caller of the Sunken Archive', 'Sol Ring'][i % 3]!, n: x + 1 };
    return kind === 'text' ? 'Friend' : kind === 'decimal' ? x + 0.5 : kind === 'turn' ? x + 1 : x;
  };
  const rows = ADVANCED_GROUPS.flatMap((g): (readonly [string, string, AdvancedKind?])[] => [...g.rows]);
  return {
    values: Object.fromEntries(rows.flatMap(([key, , kind], i) => (kind === 'turn' && i % 2 ? [] : [[key, value(kind, i)]]))) as AdvancedStats['values'],
    versus: [{ name: 'Friend', ...(Object.fromEntries(VERSUS_ROWS.map(([key], i) => [key, i * 3])) as Record<(typeof VERSUS_ROWS)[number][0], number>) }],
  };
}

/** Plays a made-up win from level 19 with nothing handed over yet, so that everything drops. */
export function showTestDrops(): void {
  const stats = Object.assign(noStats(), {
    draws: 20, hits: 12, damage: 60, spells: 18, lands: 9, graveyard: 6, exiled: 3, turns: 14, ownTurns: 7, longestTurn: 96,
    damageTaken: 17, soaked: 8, combatDamage: 41, biggestHit: 12, lifeGained: 5, lifeLost: 17, foesDestroyed: 6, foesExiled: 2,
    creaturesLost: 3, attacks: 11, blocks: 4, activations: 5, tokens: 4, counters: 7, creature: 9, instant: 4, sorcery: 3, artifact: 2,
  });
  Object.assign(stats.mana, { R: 24, G: 13 });
  const advanced = sampleAdvanced();
  const receipt = changeLocal((p) => {
    Object.assign(p, { level: 19, xp: costOf(20) - 5, unlocked: [], scratchCards: [], board: [], streak: 0 });
    const out = finishGame(p, stats, { won: true, advanced });
    out.cards = dropCards(p, `test-drops-${Date.now()}`, Math.max(out.score, 95), true, Math.random);
    return out;
  });
  showScoreboard(receipt, () => {}, {
    stats,
    advanced,
    seconds: 1460,
    card: sampleCard,
    mvp: { name: 'Ember Drake', token: false, headline: 'Dealt 18 total damage & survived 7 turns', feats: ['Dealt 18 total damage', 'Survived 7 turns', 'Resurrected 3 times', 'Cast 4 times'], title: 'Your biggest damage dealer' },
    table: [{ name: 'You', deck: 'Ember Aggro', life: 23, won: true, you: true }, { name: 'Friend', deck: 'Tide Control', life: 0, won: false, you: false }],
    backs: [BACKS[0], BACKS[7]],
  });
}
