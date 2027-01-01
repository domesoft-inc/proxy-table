// The words for the trigger events of grammar/triggerEvents.ts, and for lists of events: the same
// reading explain.ts gives of every other trigger, kept apart so that file changes by two lines.
import type { ObjectFilter, TriggerIR } from '../ir.js';
import { nthEventText, ordinalWord } from './explainTurn.js';
import { rareText } from './explainRare.js';
import { scarceText } from './explainScarce.js';
import { wideText } from './explainWide.js';

/** What explain.ts lends: its own words for filters. */
export interface Words {
  filterText: (f: ObjectFilter, many?: boolean) => string;
  aFilter: (f: ObjectFilter) => string;
  article: (s: string) => string;
}

const ZONE: Record<string, string> = { exile: 'exile', hand: 'hand', graveyard: 'graveyard', library: 'library', battlefield: 'the battlefield', stack: 'the stack', command: 'the command zone' };

function fromText(w: TriggerIR): string {
  const way = w.thisWay ? ' this way' : '';
  if (!w.from || w.from.length === 0) return way;
  const z = w.from[0] as string;
  if (z === 'exile' || z === 'battlefield') return ' from ' + (ZONE[z] ?? z) + way;
  // A card is put into its owner's graveyard, so one put into yours from a library was in yours (CR 404.1).
  return ' from ' + (w.fromWhose === 'your' || (w.ev === 'putIntoGraveyard' && w.whose === 'your' && z === 'library') ? 'your ' : 'a ') + (ZONE[z] ?? z) + (w.from[1] === 'graveyard' ? ' or your graveyard' : '') + (w.orCast ? ', or after being cast from there' : '') + way;
}

const count = (n: [string, number]): string => (n[0] === '=' ? 'exactly ' + n[1] : n[1] + (n[0] === '<=' ? ' or fewer' : ' or more'));

const besidesController = ({ controller: _c, ...f }: ObjectFilter = {}): ObjectFilter => f;
/** "You create or sacrifice a token" is two events of one description. */
const createdOrGiven = (made: TriggerIR, next: TriggerIR | undefined): boolean => made.made === true && next?.ev === 'sacrificed' && next.whose === 'your' && !next.oneOrMore
  && made.turn === next.turn && JSON.stringify(besidesController(made.filter)) === JSON.stringify(besidesController(next.filter));

/** One event in words, or null when explain.ts has the words itself. */
function eventText(w: TriggerIR, h: Words): string | null {
  const f = w.filter;
  const who = w.whose === 'opponent' ? 'an opponent' : w.whose === 'each' ? 'a player' : 'you';
  const s = w.whose === 'your' || w.whose === undefined ? '' : 's';
  const thing = w.subject === 'attached' ? 'the permanent this is attached to' : f?.nameIsSelf ? '~' : f ? h.aFilter(f) : 'a permanent';
  const card = (many: boolean): string => {
    const { token: _t, zone: _z, ...kind } = f ?? {};
    const noun = many ? 'cards' : 'card';
    const words = Object.keys(kind).length === 0 ? noun : h.filterText(kind, false).replace(/ card$/, '') + ' ' + noun;
    if (kind.other && !many) return words;
    return many ? 'one or more ' + words : h.article(words);
  };
  const counters = (many: boolean): string => (many ? 'one or more ' + (w.counter ? w.counter + ' ' : '') + 'counters' : h.article((w.counter ? w.counter + ' ' : '') + 'counter'));
  const scarce = scarceText(w, h);
  if (scarce !== null) return scarce;
  const rare = rareText(w, h);
  if (rare !== null) return rare;
  // "you draw your first card each turn", "loses life for the first time each turn" (explainTurn.ts).
  const nth = nthEventText(w);
  if (nth !== null) return nth;
  const wide = wideText(w, h);
  if (wide !== null) return wide;
  // "You create a token" (grammar/triggerEvents.ts made).
  if (w.made) return 'Whenever you create ' + h.aFilter(besidesController(f));
  switch (w.ev) {
    // (What is sacrificed is a permanent, CR 701.21a.)
    case 'sacrificed': return 'Whenever ' + who + ' sacrifice' + s + ' ' + (w.oneOrMore ? 'one or more ' + h.filterText(f ?? {}, true).replace(/\bcards$/, 'permanents') : thing.replace(/\bcard$/, 'permanent'));
    case 'spendsMana': return 'Whenever ' + who + ' expend' + s + ' ' + w.nth;
    case 'becomesLevel': return 'When ~ becomes level ' + w.level;
    case 'dealtDamage': return w.toPlayer ? 'Whenever ' + (w.whose === 'your' || w.whose === undefined ? "you're" : who + ' is') + ' dealt ' + (w.combat ? 'combat ' : w.noncombat ? 'noncombat ' : '') + 'damage'
      : w.combat || w.noncombat ? 'Whenever ' + thing + ' is dealt ' + (w.combat ? 'combat' : 'noncombat') + ' damage' : null;
    case 'dealsDamage': return f && !Object.keys(f).every((k) => k === 'controller' || k === 'colors' || k === 'colorless' || k === 'other') || w.oneOrMore || w.subject ? null
      : 'Whenever ' + h.aFilter(f ?? {}).replace(/\bpermanent\b/, 'source') + ' deals ' + (w.combat ? 'combat ' : w.noncombat ? 'noncombat ' : '') + 'damage' + (w.victim ? ' to ' + h.aFilter(w.victim) : w.of === 'thatPlayer' ? ' to that player' : w.whose === 'each' ? ' to a player' : w.whose === 'opponent' ? ' to an opponent' : w.whose === 'your' ? ' to you' : '');
    case 'scries': return w.looked ? 'Whenever ' + who + ' ' + (w.looked === 'surveil' ? 'surveil' + s : w.whose === 'your' ? 'scry' : 'scries') : null;
    case 'draws': return w.pastDrawStep ? 'Whenever ' + who + ' draw' + s + ' a card except the first one drawn in each of their draw steps' : null;
    case 'leaves': return w.undying ? 'Whenever ' + (w.oneOrMore ? 'one or more ' + h.filterText(f ?? {}, true) + ' leave' : thing + ' leaves') + ' the battlefield without dying' : null;
    case 'discards': if (w.cycled) return 'When you cycle ~';
      if (w.causedBy) return (w.itself ? 'When' : 'Whenever') + ' a spell or ability an opponent controls causes you to discard ' + (w.itself ? '~' : card(false));
      if (w.cycling) return 'Whenever ' + who + ' cycle' + s + ' ' + card(false);
      return 'Whenever ' + who + ' discard' + s + ' ' + card(w.oneOrMore === true);
    case 'rolls': return 'Whenever ' + who + ' roll' + s + (w.more?.natural ? ' a natural ' : ' a ') + (w.result ? w.result[1] + (w.result[0] === '>=' ? ' or higher' : w.result[0] === '<=' ? ' or lower' : '') : 'die');
    case 'winsFlip': return 'Whenever ' + who + ' win' + s + ' a coin flip';
    case 'getsCounters': return 'Whenever ' + who + ' get' + s + ' one or more ' + (w.counter === 'energy' ? '{E}' : w.counter + ' counters');
    case 'countersPut':
      if (w.reaches !== undefined) return 'When the ' + ordinalWord(w.reaches) + ' ' + (w.counter ?? '') + ' counter is put on ' + thing;
      if (w.whose) return 'Whenever ' + who + ' put' + s + ' ' + counters(w.oneOrMore === true) + ' on ' + thing;
      return 'Whenever ' + counters(w.oneOrMore === true) + (w.oneOrMore ? ' are' : ' is') + ' put on ' + thing;
    case 'counterRemoved':
      if (w.last) return 'When the last ' + (w.counter ? w.counter + ' ' : '') + 'counter is removed from ' + thing;
      if (w.whose) return 'Whenever ' + who + ' remove' + s + ' ' + counters(w.oneOrMore === true) + ' from ' + thing;
      return 'Whenever ' + counters(w.oneOrMore === true) + (w.oneOrMore ? ' are' : ' is') + ' removed from ' + thing;
    case 'exiled':
      if (w.from?.[0] === 'battlefield') return (f?.nameIsSelf ? 'When ' : 'Whenever ') + thing + ' is exiled';
      return 'Whenever ' + card(w.oneOrMore === true) + (w.oneOrMore ? ' are' : ' is') + ' exiled' + fromText(w);
    case 'leavesGraveyard': return 'Whenever ' + card(w.oneOrMore === true) + (w.oneOrMore ? ' leave ' : ' leaves ') + (w.whose === 'your' ? 'your graveyard' : w.whose === 'opponent' ? "an opponent's graveyard" : 'a graveyard');
    case 'putIntoGraveyard':
      // From the battlefield it is a permanent, tokens too (CR 700.4).
      if (w.from?.[0] === 'battlefield') return (f?.nameIsSelf ? 'When ' : 'Whenever ') + thing + ' is put into ' + (w.whose === 'your' ? 'your graveyard' : w.whose === 'opponent' ? "an opponent's graveyard" : 'a graveyard') + ' from the battlefield';
      return 'Whenever ' + card(w.oneOrMore === true) + (w.oneOrMore ? ' are' : ' is') + ' put into ' + (w.whose === 'your' ? 'your graveyard' : w.whose === 'opponent' ? "an opponent's graveyard" : 'a graveyard') + (w.from ? fromText(w) : ' from anywhere') + (w.nth === 1 ? ' for the first time each turn' : '');
    case 'copies': return 'Whenever ' + who + (s === '' ? ' copy ' : ' copies ') + h.article(h.filterText({ ...f, zone: 'stack' }));
    case 'createsToken': return 'Whenever ' + who + ' create' + s + ' ' + (w.oneOrMore ? 'one or more ' + h.filterText({ ...f, token: true }, true) : h.article(h.filterText({ ...f, token: true })));
    case 'crime': return 'Whenever ' + who + ' commit' + s + ' a crime';
    case 'losesLife': return 'Whenever ' + (w.oneOrMore ? 'one or more ' + (w.whose === 'opponent' ? 'opponents' : 'players') + ' lose life' : who + ' lose' + s + ' life');
    case 'manaResolves': return 'Whenever a mana ability of ' + thing + ' resolves';
    case 'tapsForMana': return 'Whenever ' + who + ' tap' + s + ' ' + thing + ' for mana';
    case 'activates': return 'Whenever ' + who + ' activate' + s + (w.activated === 'loyalty' ? ' a loyalty ability' : w.activated === 'exhaust' ? ' an exhaust ability' : w.activated === 'withX' ? ' an ability with {X} in its activation cost' : w.activated === 'powerUp' ? ' a power-up ability' : ' an ability' + (f ? ' of ' + thing : '') + (w.activated ? " that isn't a mana ability" : ''));
    case 'playsLand': return 'Whenever ' + who + ' play' + s + ' a land' + fromText(w);
    case 'attacks': {
      if (w.alongside) return 'Whenever ~ and at least ' + w.alongside[1] + ' other creatures attack';
      // (An attack told of the attacking creature, "a creature attacks you": explain.ts has the words.)
      if (!w.attackers && (!w.defender || w.whose === undefined)) return null;
      const { controller: _c, ...kind } = f ?? {};
      if (w.recheck) return 'Whenever ' + who + ' attack' + s + ' with creatures, if ' + count(w.attackers as NonNullable<TriggerIR['attackers']>) + ' of them are attacking you or a planeswalker you control';
      const whom = w.defender === 'you' ? ' you' : w.defender === 'notYou' ? ' a player other than you' : w.defender === 'player' ? ' a player' : w.defender === 'yours' ? ' a planeswalker you control' : w.defender === 'enchantedOrTheirs' ? ' enchanted player or a planeswalker they control' : w.defender === 'enchanted' ? ' enchanted player' : w.defender === 'youOrYours' ? ' you or a planeswalker you control' : w.defender ? ' one of your opponents or a planeswalker an opponent controls' : '';
      return 'Whenever ' + who + ' attack' + s + whom + (w.attackers ? ' with ' + count(w.attackers) + ' ' + h.filterText(kind, true) : '');
    }
    case 'blocks': {
      if (!w.attackers) return null;
      const { controller: _c, ...kind } = f ?? {};
      return 'Whenever you block with ' + count(w.attackers) + ' ' + h.filterText(kind, true);
    }
    default: return null;
  }
}

/**
 * A trigger in words. plain is explain.ts's own wording of one event. Where something came from,
 * noncombat damage and a turn are added to it; the events of a list are joined by "or".
 */
export function triggerWords(w: TriggerIR, plain: (w: TriggerIR) => string, h: Words): string {
  const one = (e: TriggerIR): string => {
    let out = eventText(e, h);
    if (out === null) {
      out = plain(e);
      if (e.noncombat) out = out.replace(/\b(deals?) damage\b/, '$1 noncombat damage');
      if (e.ev === 'enters' || e.ev === 'cast') out += fromText(e);
    }
    if (e.player === 'enchanted' && e.ev === 'attacks' && w.or) out = out.replace(/\ba player\b/, 'enchanted player');
    if (e.more?.players && e.defender === 'player') out = out.replace('attack a player with', 'attack one or more players with');
    if (e.more?.players) out = out.replace(/a player other than you|an opponent|one of your opponents/, 'one or more of your opponents');
    if (e.nth !== undefined && e.ev === 'losesLife') return out;
    // ("The first creature spell of a turn is cast", "your first spell from your graveyard each turn" say it in their own words.)
    if (e.more?.time?.[0] === '=' && e.ev !== 'rolls' && e.ev !== 'step' && !e.more.timeOf && !/ first .* (?:each turn|of a turn is cast)$/.test(out)) out += e.turn === 'your' ? ' for the first time during each of your turns' : ' for the first time each turn';
    if (e.more?.time && e.turn === 'your' && (e.more.time[0] === '=' || e.ev === 'cast')) return out;
    if (e.during?.join() === 'untap' && e.turn === 'your') return out + ' during your untap step';
    if ((e.during?.length ?? 0) > 2) out += ' during combat';
    return out + (e.turn === 'your' ? ' during your turn' : e.turn === 'notYours' ? " during an opponent's turn" : e.turn === 'notTheirs' ? " during a turn that isn't theirs" : '');
  };
  const { or, ...first } = w;
  const [land] = or ?? [];
  // To play a card is to cast it or to play it as a land (CR 701.18b).
  if (or?.length === 1 && land && first.ev === 'cast' && land.ev === 'playsLand' && first.from && !first.filter && JSON.stringify([first.whose, first.from, first.fromWhose]) === JSON.stringify([land.whose, land.from, land.fromWhose])) {
    return one(land).replace(/ a land\b/, ' a card');
  }
  // "~ or another Dragon you control enters": one event said of the source and of every other such object.
  if (or?.length === 1 && land && first.filter?.nameIsSelf && land.filter?.other && JSON.stringify({ ...land, filter: first.filter }) === JSON.stringify(first)) {
    const other = one(land);
    if (other.includes(' another ')) return other.replace(' another ', ' ~ or another ');
  }
  const events = [first, ...(or ?? [])];
  return events.flatMap((e, i) => (i > 0 && createdOrGiven(events[i - 1] as TriggerIR, e) ? []
    : [createdOrGiven(e, events[i + 1]) ? one(e).replace(' create ', ' create or sacrifice ') : one(e)])).map((words, i) => (i === 0 ? words : words.replace(/^When(?:ever)? /, ''))).join(' or ');
}
