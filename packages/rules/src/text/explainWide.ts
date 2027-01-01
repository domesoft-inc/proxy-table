// The words for the events of grammar/eventsWide.ts and for what TriggerIR.more asks (explainTrigger.ts
// asks here first).
import type { ObjectFilter, TriggerIR } from '../ir.js';
import type { Words } from './explainTrigger.js';
import { ordinalWord } from './explainTurn.js';

const orMore = (n: readonly [string, number]): string => (n[0] === '=' ? 'exactly ' + n[1] : n[1] + (n[0] === '<=' ? ' or less' : ' or more'));

/** One event in words, or null when it is none of this file's. */
export function wideText(w: TriggerIR, h: Words): string | null {
  const f = w.filter;
  const m = w.more ?? {};
  const [who, s] = w.whose === 'opponent' ? ['an opponent', 's'] : w.whose === 'each' ? ['a player', 's'] : ['you', ''];
  const host = 'the permanent this is attached to';
  const things = (many: boolean): string => 'one or more ' + h.filterText(f ?? {}, many);
  const one = w.subject === 'attached' ? host : f?.nameIsSelf ? '~' : f ? h.aFilter(f) : 'a permanent';
  const thing = w.oneOrMore ? things(true) : one;
  const verb = (v: string): string => (w.oneOrMore ? v : v + 's');
  const other = (g: ObjectFilter): string => (g.nameIsSelf ? '~' : h.aFilter(g));
  const spell = (): string => { const { other: another, ...rest } = f ?? {}; const words = h.filterText({ ...rest, zone: 'stack' }); return another ? 'another ' + words : h.article(words); };
  if (m.who) return 'Whenever ' + who + ' who control' + s + ' ' + h.aFilter(m.who) + (w.ev === 'draws' ? ' draw' + s + ' a card' : ' gain' + s + ' life') + (w.turn === 'theirs' ? ' during their turn' : '');
  if (m.notPlayed) return 'Whenever ' + thing + (w.oneOrMore ? ' enter' : ' enters') + ' without being played';
  if (w.ev === 'step' && m.time) return 'At the beginning of ' + (w.player === 'enchanted' ? "enchanted player's" : w.whose === 'your' ? 'your' : w.whose === 'opponent' ? "each opponent's" : "each player's") + ' first upkeep each turn';
  if (w.ev === 'prevented' && w.whose) return 'Whenever damage that would be dealt to ' + (w.whose === 'your' ? 'you' : who) + ' is prevented';
  switch (w.ev) {
    case 'attachedTo': return 'Whenever ' + one + ' becomes attached to ' + other(w.opposing ?? {});
    case 'crews': return 'Whenever ' + one + (w.opposing?.subtypes?.[0] === 'Mount' ? ' saddles a Mount' + (w.opposing.subtypes.length > 1 ? ' or crews a Vehicle' : '') : ' crews a Vehicle');
    case 'discovers': return 'Whenever ' + who + ' discover' + s;
    case 'manifestsDread': return 'Whenever ' + who + ' manifest' + s + ' dread';
    case 'dealtExcess': return 'Whenever ' + thing + (w.oneOrMore ? ' are' : ' is') + ' dealt excess ' + (w.combat ? 'combat ' : w.noncombat ? 'noncombat ' : '') + 'damage';
    case 'putIntoLibrary': return 'Whenever one or more cards are put into ' + (w.whose === 'your' ? 'your' : 'a') + ' library from anywhere';
    case 'becomesBlocked': return m.blockers ? 'Whenever ' + one + ' becomes blocked by ' + m.blockers[1] + ' or more creatures' : null;
    case 'draws': return m.drawStepFirst ? 'Whenever ' + who + ' draw' + s + ' ' + (s ? 'their' : 'your') + ' first card during each of ' + (s ? 'their' : 'your') + ' draw steps' : null;
    case 'phasesIn': case 'phasesOut': return 'Whenever ' + one + ' phases ' + (w.ev === 'phasesIn' ? 'in' : 'out');
    case 'losesGame': return 'Whenever ' + who + ' lose' + s + ' the game';
    case 'clashes': return 'Whenever ' + who + ' clash' + (s && 'es') + (m.won ? ' and win' + s : '');
    case 'rolls':
      if (w.oneOrMore) return 'Whenever ' + who + ' roll' + s + ' one or more dice';
      if (m.highest) return 'Whenever ' + who + ' roll' + s + " a die's highest natural result";
      return m.time ? 'Whenever ' + who + ' roll' + s + ' ' + (s ? 'their ' : 'your ') + ordinalWord(m.time[1]) + ' die each turn' : null;
    case 'losesLife':
      return m.amount ? (w.oneOrMore ? 'Whenever one or more opponents each lose' : 'Whenever ' + who + ' lose' + s) + (m.amount[0] === '=' ? ' exactly ' + m.amount[1] : ' ' + orMore(m.amount)) + ' life' : null;
    case 'dealsDamage': case 'dealtDamage': {
      if (!m.amount) return null;
      const how = orMore(m.amount) + (w.combat ? ' combat' : w.noncombat ? ' noncombat' : '') + ' damage';
      if (w.ev === 'dealtDamage') return w.toPlayer ? 'Whenever ' + (s ? who + ' is' : "you're") + ' dealt ' + how + ' by a single source' : 'Whenever ' + thing + ' is dealt ' + how;
      const plain = f !== undefined && !f.nameIsSelf && Object.keys(f).every((k) => ['controller', 'colors', 'colorless', 'types', 'not', 'other'].includes(k));
      return 'Whenever ' + (f === undefined && !w.subject ? 'a source' : plain && !f.types ? thing.replace(/\bpermanents?\b/, 'source') : thing) + ' ' + verb('deal') + ' ' + how + (w.whose === undefined ? '' : ' to ' + who) + (w.hurtHas ? ' who controls more lands than you' : '');
    }
    case 'tapped': return m.notDeclared ? 'Whenever ' + one + " becomes tapped, if it isn't being declared as an attacker" : m.byYou ? 'Whenever you tap an untapped ' + h.filterText(f ?? {}) : null;
    case 'explores': return m.explored ? 'Whenever ' + one + ' explores a ' + m.explored + ' card' : null;
    case 'attacks':
      if (m.totalPower) return 'Whenever ' + who + ' attack' + s + ' with creatures with total power ' + orMore(m.totalPower).replace(/more$/, 'greater');
      if (m.players && w.defender === 'player') return 'Whenever ' + thing + ' attack one or more players';
      if (m.withOthers) { const { other: _o, ...rest } = m.withOthers[2]; return 'Whenever ' + one + ' and at least ' + m.withOthers[1] + ' other ' + h.filterText(rest, true) + ' attack'; }
      return m.atBattle ? 'Whenever ' + one + ' attacks a battle' : null;
    case 'becomesTarget': {
      const by = w.whose === 'your' ? ' you control' : w.whose === 'opponent' ? ' an opponent controls' : '';
      if (w.you === 'only' && w.bySpell) return 'Whenever you become the target of a spell' + by;
      return m.by ? 'Whenever ' + one + ' becomes the target of ' + h.article(h.filterText({ ...m.by, zone: 'stack' })) + by : m.byAbility ? 'Whenever ' + one + ' becomes the target of an ability' + by : null;
    }
    case 'cast': {
      const base = 'Whenever ' + who + ' cast' + s + ' ' + spell();
      if (m.targetsOnly) return base + ' that targets only ' + (m.targetsOnly.nameIsSelf ? '~' : 'a single ' + h.filterText(m.targetsOnly));
      if (m.singleTarget) return base + ' with a single target';
      if (m.manaFromSource) return base + ' using mana produced by ~';
      if (f?.commander && f.owner === 'you') return 'Whenever ' + who + ' cast' + s + ' your commander';
      if (m.time && w.turn === 'your') return base + ' during your turn other than your first spell that turn';
      if (m.time) return base + ' other than ' + (s ? 'their' : 'your') + ' first spell each turn';
      if (f?.other) return base;
      // Two descriptions with the one noun ("an Artificer or artifact spell").
      if (f?.anyOf && Object.keys(f).length === 1 && f.anyOf.length === 2 && f.anyOf.every((g) => !g.keyword && !g.trait && !g.power && !g.counters)) return 'Whenever ' + who + ' cast' + s + ' ' + h.article(f.anyOf.map((g) => h.filterText({ ...g, zone: 'stack' }).replace(/ spell$/, '')).join(' or ')) + ' spell';
      return null;
    }
    case 'playsLand': return f ? 'Whenever ' + who + ' play' + s + ' ' + h.aFilter(f).replace(/ card$/, '') : null;
    case 'leaves': {
      if (w.undying) return null;
      if (w.to?.[0] === 'hand') { const { owner: _o, ...rest } = f ?? {}; return 'Whenever ' + (f?.owner === 'you' ? h.aFilter(rest) : one) + ' is returned to ' + (f?.owner === 'you' ? 'your' : "its owner's") + ' hand'; }
      if (w.to?.[1] === 'command') return 'Whenever ' + one + ' dies or is put into the command zone';
      return w.oneOrMore ? 'Whenever ' + things(true) + ' leave the battlefield' : null;
    }
    case 'putIntoGraveyard': {
      if (w.from === undefined || w.from.length < 5) return null;
      const { token: _t, ...rest } = f ?? {};
      const what = Object.keys(rest).length === 0 ? '' : h.filterText(rest).replace(/ card$/, '') + ' ';
      return 'Whenever ' + (w.oneOrMore ? 'one or more ' + what + 'cards are' : h.article(what + 'card') + ' is') + ' put into ' + (w.whose === 'your' ? 'your graveyard' : w.whose === 'opponent' ? "an opponent's graveyard" : 'a graveyard') + ' from anywhere other than the battlefield';
    }
    case 'discards': return w.itself && !w.causedBy ? 'When you discard ~' : null;
    case 'activates': if (w.activated === 'loyalty' && w.whose === 'your' && (w.subject === 'attached' || f)) return 'Whenever you activate a loyalty ability of ' + (w.subject === 'attached' ? 'enchanted planeswalker' : h.aFilter(f ?? {}));
      return w.subject === 'attached' ? 'Whenever an ability of enchanted creature is activated' + (w.activated ? ", if it isn't a mana ability" : '') : null;
    default: return null;
  }
}
