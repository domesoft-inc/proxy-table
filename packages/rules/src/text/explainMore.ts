// Words for the filter fields that look past the object itself (ir.ts ObjectFilter attached,
// counters, damaged, colorCount, inCombatWith, powerVs, notRef, anyOf), as grammar/filterMore.ts
// reads them back. explain.ts adds them to its adjectives and suffixes.
import { NO_BASIC_LAND } from './grammar/filterMore.js';
import type { ObjectFilter, Ref } from '../ir.js';
import { costText, filterText, quantityText } from './explain.js';
import { KEYWORDS } from '../keywords.js';
import { COLOR_NAMES } from './grammar/vocab.js';

/** "artifact ", "legendary ": what the source of an ability is asked to be. */
const sourceWords = (f: NonNullable<ObjectFilter['fromSource']>): string => [...(f.not?.types.map((x) => 'non' + x) ?? []), ...(f.supertypes ?? []), ...(f.colorless ? ['colorless'] : []), ...(f.types ?? [])].map((w) => w + ' ').join('');

/** The alternatives grammar/filterMore.ts and filter.ts read from one word or from two joined by "or": "historic", "modified", "noncreature or Dragon". */
export function eitherWord(f: ObjectFilter): string | null {
  if (!f.anyOf) return null;
  const said = JSON.stringify(f.anyOf);
  if (said.includes('"Saga"') && said.includes('"legendary"') && said.includes('"artifact"') && f.anyOf.length === 3) return 'historic';
  if (said.includes('"itsController"') && f.anyOf.every((g) => !g.types && !g.subtypes)) return 'modified';
  const half = (g: ObjectFilter): string | null => (g.not?.types?.length === 1 && Object.keys(g).length === 1 ? 'non' + g.not.types[0] : g.subtypes?.length === 1 && Object.keys(g).length === 1 ? g.subtypes[0] ?? null : null);
  // "An attacking or blocking creature": how it stands in combat, or tapped.
  if (f.anyOf.every((g) => Object.keys(g).length === 1 && (g.attacking === true || g.blocking === true || g.tapped === true))) return f.anyOf.map((g) => Object.keys(g)[0]).join(' or ');
  const halves = f.anyOf.map(half);
  return halves.every((h) => h !== null) && halves.some((h) => h?.startsWith('non')) ? halves.join(' or ') : null;
}

export function moreAdjectives(f: ObjectFilter): string[] {
  const out: string[] = [];
  if (f.damaged) out.push('damaged');
  if (f.goaded) out.push('goaded');
  if (f.faceDown !== undefined) out.push(f.faceDown ? 'face-down' : 'face-up');
  if (f.designation === 'suspected') out.push('suspected');
  const either = eitherWord(f);
  if (either !== null) out.push(either);
  if (f.trait?.kicked) out.push('kicked');
  if (f.trait?.teamwork) out.push('teamwork');
  if (f.trait?.twoFaces) out.push('double-faced');
  if (f.trait?.transformed) out.push('transformed');
  if (f.designation) out.push(f.designation);
  if (f.commander !== undefined && f.types) out.push(f.commander ? 'commander' : 'noncommander');
  if (f.linkedTo === 'chosen') out.push('chosen');
  if (f.colorCount && f.colorCount[0] === '>=' && f.colorCount[1] === 2) out.push('multicolored');
  if (f.colorCount && f.colorCount[0] === '=' && f.colorCount[1] === 1) out.push('monocolored');
  return out;
}

const THAN: Readonly<Record<string, string>> = { '>': 'greater than', '<': 'less than', '>=': 'greater than or equal to', '<=': 'less than or equal to', '=': 'equal to', '!=': 'different from' };

function countersText(c: NonNullable<ObjectFilter['counters']>): string {
  const kind = c.kind === '*' ? '' : c.kind + ' ';
  if (!c.n) return 'with ' + (c.kind === '*' ? 'a' : /^[aeiou]/.test(c.kind) ? 'an' : 'a') + ' ' + kind + 'counter on it';
  if (c.n[0] === '=' && c.n[1] === 0) return 'with no ' + kind + 'counters on it';
  return 'with ' + c.n[1] + (c.n[0] === '>=' ? ' or more ' : c.n[0] === '<=' ? ' or fewer ' : ' ') + kind + 'counters on it';
}

export function moreSuffixes(f: ObjectFilter, many: boolean, refText: (r: Ref) => string): string[] {
  const out: string[] = [];
  if (f.owner === 'you') out.push('you own');
  if (f.owner === 'thatPlayer') out.push('that player owns');
  const { trait } = f;
  if (trait?.colorsAll) out.push((many ? 'that are ' : "that's ") + 'both ' + trait.colorsAll.map((c) => COLOR_NAMES[c]).join(' and '));
  if (trait?.alone) out.push('attacking alone');
  if (trait?.blocksYours) out.push((many ? 'that are' : "that's") + ' blocking a creature you control');
  if (trait?.attackedYou) out.push('that attacked you this turn');
  if (trait?.on) out.push('attached to a ' + trait.on);
  if (trait?.notYours) out.push(f.controller === 'you' ? "but don't own" : "you don't own");
  if (trait?.fought) out.push('that ' + (trait.fought.as === 'blocker' ? 'blocked' : (many ? 'blocked or were' : 'blocked or was') + ' blocked') + (trait.fought.by ? ' by a ' + filterText(trait.fought.by) : '') + ' this turn');
  if (trait?.most) out.push('with the ' + (trait.most.least ? 'least ' : 'greatest ') + (trait.most.stat === 'manaValue' ? 'mana value' : trait.most.stat) + ' among creatures on the battlefield');
  if (trait?.nameWith) out.push((many ? 'with the same name as another ' : 'with the same name as a ') + (trait.nameWith.zone === 'hand' ? 'card in that hand' : 'permanent'));
  if (trait?.colorWith) out.push((many ? 'that share a color with ' : 'that shares a color with ') + (/^[aeiou]/.test(filterText(trait.colorWith)) ? 'an ' : 'a ') + filterText(trait.colorWith));
  if (trait?.attackedLastTurn) out.push("that attacked during " + (many ? "their controller's" : "its controller's") + ' last turn');
  if (trait?.enchants) out.push('with enchant ' + trait.enchants);
  if (trait?.controllerYard !== undefined) out.push('whose controller has ' + trait.controllerYard + ' or more cards in their graveyard');
  if (trait?.colorOfLastSpell) out.push('that shares a color with the spell most recently cast this turn');
  if (trait?.attackingChosen) out.push('attacking the last chosen player');
  if (trait?.isHost) out.push('~ is attached to');
  if (f.not?.trait?.isHost) out.push('other than the one ~ is attached to');
  if (trait?.colorOfHost) out.push((many ? 'that share' : 'that shares') + ' a color with what ~ is attached to');
  if (trait?.activeHeld) out.push('the active player has controlled continuously since the beginning of the turn');
  if (trait?.hostHas) out.push('whose controller controls ' + (/^[aeiou]/i.test(filterText(trait.hostHas)) ? 'an ' : 'a ') + filterText(trait.hostHas));
  if (trait?.monarchs) out.push('the monarch controls');
  if (trait?.castFrom) out.push('cast from ' + (trait.castFrom === 'exile' ? 'exile' : 'a graveyard'));
  if (trait?.targetsPlayer) out.push('that targets a player');
  if (trait?.nthCast !== undefined) out.push("that's the " + (['first', 'second', 'third', 'fourth'][trait.nthCast - 1] ?? trait.nthCast + 'th') + ' spell cast this turn');
  if (trait?.nameless) out.push("that " + (many ? "don't" : "doesn't") + ' have a name');
  if (trait?.base) out.push('with base power and toughness ' + trait.base.join('/'));
  if (trait?.taps) out.push((many ? 'that have' : 'that has') + ' an activated ability with {T} in its cost');
  if (trait?.manaCosts) out.push('with mana cost ' + trait.manaCosts.map((c) => costText({ mana: c, parts: [] })).join(' or '));
  if (trait?.makesMana) out.push('with a mana ability');
  if (f.not?.trait?.makesMana) out.push('without mana abilities');
  if (trait?.foretold) out.push((many ? 'that are' : "that's") + ' foretold');
  if (trait?.companion) out.push("with doctor's companion");
  if (trait?.activates) out.push('with an activated ability' + (trait.activates === 'notMana' ? " that isn't a mana ability" : ''));
  if (trait?.loyalty) out.push('that is a loyalty ability');
  if (trait?.plusByYou) out.push("that you've put one or more +1/+1 counters on this turn");
  if (trait?.castThisTurn) out.push('that was cast this turn');
  if (trait?.unpaid) out.push("that wasn't cast or was cast for no mana");
  if (trait?.fromYard) out.push('that entered or was cast from a graveyard');
  if (trait?.uncast) out.push("that wasn't cast");
  if (trait?.attackingHost) out.push('attacking enchanted player');
  if (trait?.only) out.push('whose controller controls no other ' + filterText(trait.only, true));
  if (trait?.attackingA) out.push('attacking a ' + trait.attackingA);
  if (trait?.attackingWho) out.push('attacking ' + (trait.attackingWho === 'initiative' ? 'the player who has the initiative' : trait.attackingWho === 'monarch' ? 'the monarch' : 'the player with the most life or tied for most life'));
  if (trait?.foeProtects) out.push('an opponent protects');
  if (trait?.noLandTypeOf) out.push((many ? "that don't share" : "that doesn't share") + ' a land type with a ' + filterText(trait.noLandTypeOf, false));
  if (trait?.controllerDid) out.push('whose controller ' + (trait.controllerDid === 'spell' ? 'cast a spell' : 'attacked') + ' this turn');
  if (trait?.sharesColor) out.push((many ? 'that share' : 'that shares') + ' a color with a ' + filterText(trait.sharesColor, false));
  if (trait?.sharesName) out.push('with the same name as ' + (trait.sharesName.other ? '' : 'a ') + filterText(trait.sharesName, false));
  if (trait?.adventure) out.push(many ? 'that have an Adventure' : 'that has an Adventure');
  if (trait?.colorOfIt) out.push((many ? 'that share' : 'that shares') + ' a color with it');
  if (trait?.topmost) out.push('nearest the top of it');
  if (trait?.extreme) out.push('with the ' + (trait.extreme.least ? 'least ' : 'greatest ') + (trait.extreme.stat === 'manaValue' ? 'mana value' : trait.extreme.stat) + ' among ' + filterText(trait.extreme.among, true));
  if (trait?.madeBySource) out.push('created with ~');
  if (trait?.controllerHitBy) out.push('controlled by a player who was dealt combat damage by ' + trait.controllerHitBy.n + ' or more ' + filterText(trait.controllerHitBy.turnEvents.filter ?? {}, true) + ' this turn');
  if (trait?.symbolsIn) out.push('with ' + trait.symbolsIn + ' or more colored mana symbols in its mana cost');
  if (trait?.cardIs) out.push('whose card is ' + (/^[aeiou]/.test(trait.cardIs) ? 'an ' : 'a ') + trait.cardIs + ' card');
  if (trait?.symbol === 'phyrexian') out.push('with {H} in its mana cost');
  else if (trait?.symbol) out.push('with one or more ' + COLOR_NAMES[trait.symbol] + ' mana symbols in its mana cost');
  if (trait?.own) out.push('with ' + trait.own.stat + ' ' + (THAN[trait.own.cmp] ?? '') + ' its ' + (trait.own.than === 'basePower' ? 'base power' : trait.own.than));
  if (f.not?.attached) out.push((many ? "that aren't " : "that isn't ") + f.not.attached);
  if (f.attachedKind) out.push('with ' + (/^[AEIOU]/.test(f.attachedKind) ? 'an ' : 'a ') + f.attachedKind + ' attached to ' + (many ? 'them' : 'it'));
  else if (f.attachedOther) out.push('with another Aura attached to it');
  else if (f.attached) out.push((many ? 'that are ' : "that's ") + f.attached + (f.attachedBy ? ' by an Aura you control' : ''));
  if (f.attachedTo) out.push('attached to ' + (f.attachedTo === 'yourCreature' ? (many ? 'creatures you control' : 'a creature you control') : f.attachedTo === 'yourPermanent' ? (many ? 'permanents you control' : 'a permanent you control') : f.attachedTo === 'self' ? '~' : f.attachedTo === 'you' ? 'you' : f.attachedTo === 'it' || f.attachedTo === 'host' || f.attachedTo === 'that' ? 'it' : many ? f.attachedTo + 's' : 'a ' + f.attachedTo));
  if (f.counters) out.push(countersText(f.counters));
  if (f.plain) out.push('with no abilities');
  if (f.not?.plain) out.push('with abilities');
  if (f.colorCount && !moreAdjectives({ colorCount: f.colorCount }).length) {
    out.push(f.colorCount[0] === '>=' ? 'with ' + f.colorCount[1] + ' or more colors' : "that's exactly " + f.colorCount[1] + ' colors');
  }
  if (f.inCombatWith && f.foughtIt) out.push('that ' + { either: (many ? 'blocked or were' : 'blocked or was') + ' blocked by ', blocked: (many ? 'were' : 'was') + ' blocked by ', blocker: 'blocked ' }[f.foughtIt] + refText(f.inCombatWith) + ' this turn');
  else if (f.inCombatWith) out.push((f.blocking ? 'blocking ' : f.attacking ? 'blocked by ' : 'blocking or blocked by ') + refText(f.inCombatWith));
  if (f.basePower !== undefined) out.push('with base power ' + f.basePower);
  if (f.manaValueIs) out.push('with an ' + f.manaValueIs + ' mana value');
  if (f.damagedBySource) out.push('dealt damage by ' + (f.damagedBySource === 'host' ? 'the creature ~ is attached to' : '~') + ' this turn');
  if (f.parity) out.push('with ' + (f.parity.stat === 'manaValue' ? 'mana value' : f.parity.stat) + ' of the chosen quality');
  if (f.powerIs?.of === 'total' && typeof f.powerIs.n === 'number' && (f.powerIs.cmp === '<=' || f.powerIs.cmp === '>=')) out.push('with total power and toughness ' + f.powerIs.n + (f.powerIs.cmp === '<=' ? ' or less' : ' or greater'));
  else if (f.powerIs) out.push('with ' + (f.powerIs.of === 'total' ? 'total power and toughness' : f.powerIs.of ?? 'power') + ' ' + (THAN[f.powerIs.cmp] ?? '') + ' ' + quantityText(f.powerIs.n));
  if (f.baseEither !== undefined) out.push('with base power or toughness ' + f.baseEither);
  if (f.namedAsSelf) out.push('named ~');
  if (f.not?.namedAsSelf) out.push('not named ~');
  if (f.not?.name) out.push('not named ' + f.not.name);
  if (f.sameNameAsSource) out.push('with the same name as ~');
  if (f.fromSource) out.push('from ' + (f.fromSource.other ? 'another' : /^[aeiou]/.test(sourceWords(f.fromSource)) ? 'an' : 'a') + ' ' + sourceWords(f.fromSource) + 'source' + (f.fromSource.commander === false ? " that's not a commander" : ''));
  if (f.xCost) out.push('with {X} in its mana cost');
  if (f.hasDealtDamage) out.push('that dealt ' + (f.hasDealtDamage.combat ? 'combat ' : '') + 'damage' + (f.hasDealtDamage.to ? ' to you' : '') + ' this turn');
  if (f.wasDealtDamage) out.push('that was dealt damage this turn');
  if (f.manaValueYard) out.push("with mana value less than or equal to the number of cards in its controller's graveyard");
  if (f.manaValueAmong) out.push('with mana value no more than the number of counters among permanents you control');
  if (f.diedThisTurn) out.push(f.diedThisTurn === 'drawn' ? 'drawn this turn' : f.diedThisTurn === 'discarded' ? 'that you cycled or discarded this turn' : f.diedThisTurn === 'milled' ? 'that was milled this turn' : 'that was put there ' + (f.diedThisTurn === true ? 'from the battlefield ' : f.diedThisTurn === 'library' ? 'from a library ' : f.diedThisTurn === 'elsewhere' ? 'from anywhere other than the battlefield ' : '') + 'this turn');
  if (f.dealtDamageTo) out.push('that dealt damage to ' + (f.dealtDamageTo.t === 'player' ? 'you' : f.dealtDamageTo.t === 'self' ? '~' : f.dealtDamageTo.t === 'equipped' ? 'equipped creature' : f.dealtDamageTo.t === 'enchanted' ? 'enchanted creature' : 'it') + ' this turn');
  if (f.powerVs) {
    const stat = f.powerVs.stat ?? 'power';
    const of = f.powerVs.of;
    const owner = of.t === 'self' ? "~'s" : of.t === 'enchanted' ? "enchanted creature's" : of.t === 'equipped' ? "equipped creature's" : 'its';
    out.push('with ' + stat + ' ' + (THAN[f.powerVs.cmp] ?? '') + ' ' + owner + ' ' + (f.powerVs.ofStat ?? stat));
  }
  if (f.sharesNameWith) out.push('with the same name as ' + refText(f.sharesNameWith));
  if (f.sharesTypeWith) out.push('that shares a ' + (f.cardTypes === 'permanent' ? 'permanent' : f.cardTypes ? 'card' : 'creature') + ' type with ' + (f.sharesTypeWith.t === 'bound' && f.sharesTypeWith.name === 'sacrificed' ? 'the sacrificed ' + (f.cardTypes ? 'permanent' : 'creature') : refText(f.sharesTypeWith)));
  for (const [kin, says] of [[f.kinOf, 'that shares'], [f.not?.kinOf, "that doesn't share"]] as const) if (kin) out.push(says + ' a creature type with ' + kin.map((g) => (g.zone === 'graveyard' ? 'a creature card in your graveyard' : 'a creature you control')).join(' or '));
  if (f.notRef && !(f.sharesTypeWith && JSON.stringify(f.notRef) === JSON.stringify(f.sharesTypeWith))) out.push('other than ' + refText(f.notRef));
  if (f.enteredThisTurn) out.push('that entered this turn');
  if (f.not?.enteredThisTurn) out.push("that didn't enter this turn");
  if (f.not?.sameNameAsSource) out.push("that don't have the same name as ~");
  // (grammar/eachWhose.ts reads these two back.)
  if (f.manaValueVs) out.push('with mana value ' + ({ '<=': 'less than or equal to ', '<': 'less than ', '=': 'equal to ', '>=': 'greater than or equal to ', '>': 'greater than ', '!=': 'other than ' } as Record<string, string>)[f.manaValueVs.cmp] + quantityText(f.manaValueVs.n));
  if (f.manaValueX) out.push(f.manaValueX === '=' ? 'with mana value X' + (f.manaValuePlus ? ' plus ' + f.manaValuePlus : '') : f.manaValueX === '<=' ? 'with mana value X or less' : f.manaValueX === '>=' ? 'with mana value X or greater' : f.manaValueX === '<' ? 'with mana value less than X' : 'with mana value greater than X');
  if (f.controllerDamagedBy) out.push('whose controller was dealt combat damage by ~ this turn');
  if (f.linkedTo === 'exiled') out.push('exiled with ~');
  if (f.linkedTo === 'crafted') out.push('used to craft ~');
  // Chosen as the source entered (CR 614.12; grammar/filterMore.ts reads these back).
  if (f.not?.colorless) out.push('that are one or more colors');
  if (f.chosenType) out.push('of the chosen type');
  if (f.not?.chosenType) out.push("that aren't of the chosen type");
  if (f.chosenColor) out.push('of the chosen color');
  if (f.chosenName) out.push('with the chosen name');
  if (f.attackingYou) out.push(f.attackingYou === 'orWalker' ? 'attacking you or a planeswalker you control' : 'attacking you');
  if (f.attackingFoe) out.push('attacking one of your opponents');
  if (f.ofEnchanted) out.push('enchanted player controls');
  if (f.attackingThat) out.push('attacking that player');
  if (f.attackedThisTurn) out.push('that attacked this turn');
  if (f.not?.attackedThisTurn) out.push("that didn't attack this turn");
  if (f.not?.anyOf?.[0]?.attackedThisTurn) out.push("that didn't attack or enter this turn");
  // "a token that's a Food or an artifact" (grammar/eachPlayer.ts).
  const nounOf = (g: ObjectFilter): string => (Object.keys(g).every((k) => k === 'subtypes' || k === 'types') ? [...(g.subtypes ?? []), ...(g.types ?? [])].join(' ') : '');
  if (JSON.stringify(f.anyOf) === JSON.stringify(NO_BASIC_LAND)) { out.push(many ? 'other than basic land cards' : 'other than a basic land card'); return out; }
  if (eitherWord(f) !== null) return out;   // said by its adjective (moreAdjectives)
  // "That's a token or a Rabbit".
  const [first, second] = f.anyOf ?? [];
  if (f.anyOf?.length === 2 && first?.token === true && Object.keys(first).length === 1 && second?.subtypes?.length === 1 && Object.keys(second).length === 1) {
    const kind = second.subtypes[0] as string;
    out.push(many ? 'that are tokens or ' + kind + ' creatures' : "that's a token or " + (/^[aeiou]/i.test(kind) ? 'an ' : 'a ') + kind);
    return out;
  }
  if (f.anyOf && f.anyOf.every((g) => nounOf(g) !== '')) {
    out.push((many ? 'that are ' : "that's ") + f.anyOf.map((g) => (many ? nounOf(g) + 's' : (/^[aeiou]/i.test(nounOf(g)) ? 'an ' : 'a ') + nounOf(g))).join(' or '));
  } else if (f.anyOf) {
    const each = f.anyOf.map((g) => [...(g.keyword ? ['with ' + KEYWORDS[g.keyword].name.toLowerCase()] : []), ...(['power', 'toughness'] as const).flatMap((s) => { const n = g[s]; return n ? ['with ' + s + ' ' + n[1] + (n[0] === '<=' ? ' or less' : n[0] === '>=' ? ' or greater' : '')] : []; }), ...moreSuffixes(g, many, refText)].join(' '));
    out.push(each.map((s, i) => (i === 0 ? s : s.replace(/^with /, ''))).join(' or '));
  }
  return out;
}
