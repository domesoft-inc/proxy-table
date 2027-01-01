// Texts that say a thing the reader knows in other words, written the way it knows them. compile.ts
// reads a card as it is printed first; only when some of that is not understood is the card read once
// more with these words, and that reading is taken when it understands more. So nothing here can
// change what a card already reads as.
import type { Card } from '@proxytable/shared';
import { thisSaid } from './normalize.js';
import { SAME_RARE } from './sameWordsRare.js';
import { SAME_FEW } from './sameWordsFew.js';
import { SAME_LINKS } from './sameWordsLinks.js';
import { SAME_MOST } from './sameWordsMost.js';
import { PLAYED_WORDS } from './sameWordsPlayed.js';
import { SAME_SPELLS } from './sameWordsSpells.js';
import { SAME_EFFECTS } from './sameWordsEffects.js';
import { SAME_WHOLE } from './sameWordsWhole.js';
import { SAME_LOYAL } from './sameWordsLoyal.js';
import { SAME_SWEEP } from './sameWordsSweep.js';
import { SAME_TAIL } from './sameWordsTail.js';
import { SAME_AS_TOO } from './sameWordsTriggers.js';

/**
 * Spree and tiered (CR 702.172, 702.183) say in one word what is otherwise written "choose ... and
 * pay the additional cost", with a cost in front of each mode.
 */
function paidModeKeywords(text: string): string {
  // Dragonforce, the group's own keyword: one mode and its additional cost, which a Dragon or a Dragonborn waives.
  const force = /^dragonforce(?:[ \t]*\([^)]*\))?[ \t]*$/im.exec(text);
  if (force) {
    return text.replace(force[0], 'Choose one and pay the additional cost. If you control a Dragon or a Dragonborn, cast this spell without paying the additional cost.')
      .replace(/^\+[ \t]*(?=\{)/gm, '• ');
  }
  const head = /^(spree|tiered)(?:[ \t]*\([^)]*\))?[ \t]*$/im.exec(text);
  if (!head) return text;
  const how = (head[1] as string).toLowerCase() === 'spree' ? 'one or more' : 'one';
  return text.replace(head[0], 'Choose ' + how + ' and pay the additional cost.').replace(/^\+[ \t]*(?=\{)/gm, '• ');
}

/** The parts of craft's cost that its materials are (CR 702.167a-b): permanents and cards of your graveyard alike, unless it says "cards". */
function craftParts(said: string): string[] | null {
  const FROM = ' from among your permanents and graveyard';
  const each = /^an? [A-Z][a-z]+(?:, an? [A-Z][a-z]+)+,? and an? [A-Z][a-z]+$/.test(said) ? said.split(/,? and |, /).filter((x) => x !== '') : null;
  if (each) return each.map((x) => 'Exile ' + x + FROM);
  if (/^one or more$/i.test(said)) return ['Exile one or more things' + FROM];
  if (/^two that share a card type$/i.test(said)) return ['Exile two things that share a card type' + FROM];
  if (/^(?:one|two|three|four|five|six) or more [\w /]+ cards$/i.test(said)) return ['Exile ' + said + ' from your graveyard'];
  const m = /^((?:one|two|three|four|five|six) or more |two |three |four |five |six )?([A-Za-z]+)$/i.exec(said);
  return m ? ['Exile ' + (m[1] ?? (/^[aeiou]/i.test(m[2] as string) ? 'an ' : 'a ')) + m[2] + FROM] : null;
}

/** CR 702.101a. What is gained is all the life that was lost. */
const EXTORT = 'Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain life equal to the life lost this way.';

/**
 * Keywords that are a short way of writing whole abilities, written out (CR 702): the reader then
 * reads those, and a part it cannot carry out leaves them to the players as any text does.
 */
function writtenOut(text: string, card: Card): string {
  // CR 702.99a: the first of the two abilities; the other is the creature's (effects/cipher.ts).
  text = text.replace(/^Cipher[ \t]*(\([^)\n]*\))?[ \t]*$/gim, 'You may exile ~ encoded on a creature you control.');
  text = text.replace(/^Forecast [—-] ([^:\n]+, Reveal (?:this (?:card|creature|spell)|~) from your hand: [^(\n]+?)[ \t]*(\([^)\n]*\))?$/gim, (_line, ability: string) => ability + ' Activate only during your upkeep and only once each turn.');   // CR 702.57
  // "Sacrifice this unless you pay its mana cost" (CR 202.1): what it is, a copy of the card has too. An {X} there is no plain cost.
  const ownCost = /^(?:\{[^}]+\}|\d+|[WUBRGC])+$/.test(card.manaCost) && !/x/i.test(card.manaCost) ? (card.manaCost.match(/\{[^}]+\}|\d+|[WUBRGC]/g) ?? []).map((m) => (m.startsWith('{') ? m : '{' + m + '}')).join('') : '';
  if (ownCost !== '') text = text.replace(/\bunless you pay (?:its|~'s) mana cost\b/g, (whole, at: number, all: string) =>
    // In an ability given to something else it is the cost of that.
    ((all.slice(0, at).match(/"/g) ?? []).length % 2 === 1 ? whole : 'unless you pay ' + ownCost));
  text = text.replace(/^Extort[ \t]*(\([^)\n]*\))?[ \t]*$/gim, EXTORT);
  const own = /^(cumulative upkeep|transmute|modular|outlast|scavenge|champion|craft|reinforce)\b[ \t]*[—-]?[ \t]*([^(\n]*?)[ \t]*(\([^)]*\))?[ \t]*$/gim;
  // "Green creatures have 'Cumulative upkeep {1}.'": written out where it is given, too.
  text = text.replace(/"Cumulative upkeep ((?:\{[^}"]+\})+)\.?"/g, (whole, cost: string) => { const said = cumulativeUpkeep(cost); return said ? '"' + said + '"' : whole; });
  return text.replace(own, (line: string, word: string, rest: string) => {
    // "Cumulative upkeep {W} or {U}": which of the two is chosen for each age counter by itself (CR 702.24a), as for a hybrid symbol.
    const cost = rest.replace(/\.$/, '').trim().replace(/^\{([WUBRG])\} or \{([WUBRG])\}$/, '{$1/$2}');
    const symbols = /^(?:\{[^}]+\})+$/.test(cost);
    switch (word.toLowerCase()) {
      case 'cumulative upkeep': return cumulativeUpkeep(cost) ?? line;
      // CR 702.77a.
      case 'reinforce': {
        const r = /^(\d+|X)[ \t]*[—-][ \t]*((?:\{[^}]+\})+)$/.exec(cost);
        return r ? r[2] + ', Discard ~: Put ' + (r[1] === '1' ? 'a +1/+1 counter' : r[1] + ' +1/+1 counters') + ' on target creature.' : line;
      }
      case 'transmute': return symbols ? cost + ', Discard this card: Search your library for a card with mana value ' + card.cmc + ', reveal it, put it into your hand, then shuffle. Activate only as a sorcery.' : line;
      // CR 702.107a, 702.97a.
      case 'outlast': return symbols ? 'Outlast \u2014 ' + cost + ', {T}: Put a +1/+1 counter on ~. Activate only as a sorcery.' : line;
      case 'scavenge': return symbols ? cost + ", Exile ~ from your graveyard: Put a number of +1/+1 counters equal to ~'s power on target creature. Activate only as a sorcery." : line;
      // CR 702.72a.
      case 'champion': return /^an? [\w ]+$/.test(cost) ? 'When ~ enters, champion ' + cost + ".\nWhen ~ leaves the battlefield, return the exiled card to the battlefield under its owner's control." : line;
      // CR 702.167a.
      case 'craft': {
        const c = /^with (.+?) ((?:\{[^}]+\})+)$/i.exec(cost);
        const parts = c && craftParts(c[1] as string);
        return c && parts ? c[2] + ', Exile ~, ' + parts.join(', ') + ": Return ~ to the battlefield transformed under its owner's control. Activate only as a sorcery." : line;
      }
      case 'modular': return /^\d+$/.test(cost) ? '~ enters with ' + cost + ' +1/+1 counter' + (cost === '1' ? '' : 's') + ' on it.\nWhen ~ dies, you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on ~.' : line;
      default: return line;
    }
  });
}

/**
 * Cumulative upkeep (CR 702.24a): the whole cost once for each age counter, or the permanent goes.
 * What can always be done (a card drawn, mana added) is offered once, that many times over.
 */
function cumulativeUpkeep(cost: string): string | null {
  const life = /^pay (\d+) life$/i.exec(cost);
  const both = /^pay ((?:\{[^}]+\})+) and (\d+) life$/i.exec(cost);
  const paid = /^(?:\{[^}]+\})+$/.test(cost) || life || /^(?:sacrifice an? (?:creature|land|artifact|enchantment)|discard a card)$/i.test(cost) ? cost.toLowerCase().replace(/\{[^}]+\}/g, (m) => m.toUpperCase())
    : both ? both[1] + ', pay ' + both[2] + ' life' : null;
  if (paid) return 'At the beginning of your upkeep, pay the cumulative upkeep ' + paid + '.';
  const done = /^(draw a card|add (?:\{[WUBRGC]\})|put an? [+-]\d+\/[+-]\d+ counter on (?:~|this \w+))$/i.exec(cost);
  // What is done for an opponent, one of them said anew for each age counter.
  const theirs = /^(?:an opponent gains \d+ life|have an opponent create an? [^\n"]* token|put a \+1\/\+1 counter on a creature an opponent controls)$/i.test(cost);
  if (theirs) return 'At the beginning of your upkeep, pay the cumulative upkeep by this: ' + cost.charAt(0).toLowerCase() + cost.slice(1) + '.';
  return done ? 'At the beginning of your upkeep, put an age counter on ~. Then you may ' + cost.charAt(0).toLowerCase() + cost.slice(1) + " for each age counter on ~. If you don't, sacrifice ~." : null;
}

/** A trigger whose event names one player and nobody else, up to its comma: "they" after it is that player (opens a group). */
const ONE_PLAYER = "((?:[Ww]henever (?:an opponent|a player) (?!(?:[^,.\\n]* )?(?:opponents?|players?|creatures?)\\b)[^,.\\n]*|[Ww]henever [^,.\\n]* deals? (?:combat )?damage to (?:a player|an opponent)|At the beginning of (?:combat on )?each (?:opponent|player)'s [^,.\\n]*)";

/**
 * Ways a card says a thing that the reader knows in other words. Each pair means exactly the same
 * (CR 608.2c), so nothing is read that the card does not say.
 */
const SAME_AS: readonly [RegExp, string | ((...found: string[]) => string)][] = [
  // To convert a permanent is to transform it (CR 701.28a); first, so that the sentences below find the word they know.
  [/\b([Cc])onvert(s?) (?=~|it\b|[A-Z])/g, (_all: string, c: string, more: string) => (c === 'C' ? 'T' : 't') + 'ransform' + more + ' '],
  [/\bto the battlefield converted\b/g, 'to the battlefield transformed'],
  // "The amassed Army" right after amassing (CR 701.47b), "the exiled card" right after exiling one: what was just spoken of.
  [/\b([Aa]mass [A-Z][a-z]+ \d+), then ([^.\n]*), where X is the amassed Army's power\b/g, '$1. $2, where X is its power'],
  [/\b([Aa]mass [A-Z][a-z]+ \d+\. When you do, [^.\n]*? deals) X damage to ([^.\n]*), where X is the amassed Army's power\b/g, '$1 damage equal to its power to $2'],
  [/\b([Aa]mass [A-Z][a-z]+ \d+), then attach ((?:this Equipment|~)) to the amassed Army\b/g, '$1. Attach $2 to it'],
  [/(?<=\bExile target (?:[a-z]+ )?card from a graveyard\. When you do, [^.\n]*)\bthe exiled card's (?=power|toughness|mana value)/g, 'its '],
  [/(?<=\btarget (?:[a-z]+ )?(?:creature|permanent)) that has (an? [+\-\/\w]+ counter on it)\b/g, ' with $1'],
  [/\bPut (an? [+\-]\d\/[+\-]\d counter or an? [+\-]\d\/[+\-]\d counter) on\b/g, 'Put your choice of $1 on'],
  [/\bUntap all ([a-z ]+) you control and all \1 that player controls\b/g, 'Untap all $1 you control. Untap all $1 that player controls'],
  [/\b(create an? [^.\n"]* creature token, then mill [a-z]+ cards\. )Put (an? [^.\n]* counter) on the token if ([^.\n]* was milled this way)\./gi, '$1If $3, put $2 on that token.'],
  // With "If you don't" after it the cast is made now or not at all; alone it might be a leave for later.
  [/\b([Ee]xile the top card of (?:your|that player's) library\. You may cast (?:it|that card))(?=\. If you don't, )/g, '$1 now or never'],
  [/\b([Rr]eturn up to [a-z]+ [a-z ]*cards) (with total mana value \d+ or less) (from your graveyard to the battlefield(?: tapped)?)(?=\.)/g, '$1 $3 $2'],
  [/\bIf (?:that card|it) is snow(?=, you may reveal it)/g, "If it's a snow card"],
  // One subject, two verbs.
  [/(?<=: |\. |^)(~|This creature|[A-Z][a-z]+) deals ([^.\n"]*?) and gains ([a-z ]+ until end of turn)(?=\.)/gm, '$1 deals $2. $1 gains $3'],
  [/(?<=\bLook at the top card of your library\. You may )reveal (?:that card|it) and put it into your hand(?=\. If you do, )/g, 'put that card revealed into your hand'],
  [/\b[Uu]ntil end of turn, (~|this creature|this artifact)'s base power becomes equal to ([^.,\n"]+)(?=\.)/g, '$1 has base power equal to $2 until end of turn'],
  [/(?<=\bput one of them into your hand and the (?:rest|other) on the bottom of your library(?: in (?:any|a random) order)?\. If [^.\n]*, )instead put (two|three) of them into your hand and the rest on the bottom of your library(?: in (?:any|a random) order)?(?=\.)/gi, 'put $1 of those cards into your hand instead'],
  [/(?<=\bExile the top (?:[a-z]+|X) cards of your library\. You may cast )((?:instant|sorcery|creature|artifact)[a-z ]* spells (?:with mana value (?:X|\d+) or less )?from among them without paying their mana costs\. Then put )all cards exiled this way that weren't cast(?= into your graveyard\.)/g, 'any number of $1the rest'],
  // What the tokens have, said after an amount, is said with them.
  [/(?<=if any of those cards remain exiled, [^.\n"]*)(creature token)( for each card put into your graveyard this way)\. Those tokens have ("[^"\n]*")/gi, '$1 with $3$2.'],
  // Whoever controls the spell spoken of (CR 109.5): of what an event was about, "that player"; of a target, "its controller".
  [/^(When(?:ever)? [^,\n]* becomes the target of a spell(?: or ability)?, [^.\n]*?)\bthat spell(?: or ability)?'s controller\b/gm, '$1that player'],
  [/(?<=^(?:Counter|Change the target of) target (?:[a-z]+ )*spell\b[^\n]*?)\b([Tt])hat spell's controller\b/gm, (_all: string, t: string) => (t === 'T' ? 'Its' : 'its') + ' controller'],
  [/(?<=^Counter target (?:[a-z]+ )*spell\. [^\n]*?)\bthe spell's mana value\b/gm, 'its mana value'],
  // The one player who has more than each other player is the one with the most.
  [/(\bif a player (?:has|controls) more ([\w -]+?) than each other player, )the player ((?:with|who has|who controls) the most) \2 (?=gains control of )/g, '$1choose the one player $3 $2. That player '],
  [/(\bif that player controls more ([\w -]+?) than each other player, )the player (?=creates )/g, '$1that player '],
  // "Hexproof from blue and from black" is two abilities, as with protection (CR 702.11f).
  [/\b(hexproof from (?:white|blue|black|red|green)) and from (?=(?:white|blue|black|red|green)\b)/gi, '$1 and hexproof from '],
  // "The creature" just put onto the battlefield, spoken of once more.
  [/(\bput a[^.]*? card from your hand onto the battlefield\. That creature gains haste\. Sacrifice )the creature\b/gi, '$1it'],
  [/\bWhen you cast your next (.+? spell) this turn, copy that spell\b/g, 'When you next cast an $1 this turn, copy that spell'],
  [/\b(If X is \w+ or more, )also create\b/g, '$1create'],
  // "Behold a Dragon" in the words of older cards (CR 701.4a), and what is said of it: whether the cost was paid (CR 601.2b), and the one shown or chosen.
  [/^(As an additional cost to cast this spell, (?:you may )?)(?:reveal an? (\w+) card from your hand or choose an? \2 you control|choose an? (\w+) you control or reveal an? \3 card from your hand)\./gm, '$1behold a $2$3.'],
  [/\b(you may behold an? (\w+)\.[^]*?)If you revealed an? \2 card or chose an? \2 as you cast this spell\b/g, "$1If this spell's additional cost was paid"],
  [/\b(you may behold an? (\w+)\.[^]*?)If an? \2 was beheld\b/g, "$1If this spell's additional cost was paid"],
  [/\b(behold an? \w+\.[^]*?\bequal to )the power of the creature you chose or the card you revealed\b/g, "$1the beheld card's power"],
  [/\b(behold an? \w+\.[^]*?\bdeals )damage equal to the power of that card or creature instead\./g, "$1X damage instead, where X is the beheld card's power."],
  // "Spells you cast this turn that are white and/or blue": the colors said first.
  [/\bSpells you cast this turn that are (white|blue|black|red|green) and\/or (white|blue|black|red|green) cost /g, '$1 or $2 spells you cast this turn cost '],
  // "Creatures of the creature type of your choice get +2/+2": chosen as this is carried out, it is no target (CR 608.2d).
  [/(^|: |, |\. )((?:untap all )?creatures of )the creature type of your choice(?= (?:get|gain|attack)\b|[.\n]|$)/gim, '$1Choose a creature type. $2the chosen type'],
  // "You may exile your hand": every card in it (CR 701.13a).
  [/(, |\. )((?:you may )?exile) your hand(?=[.,])/gi, '$1$2 all cards from your hand'],
  // "If ~ has one or more +1/+1 counters on it, you may remove all of them".
  [/\b(if ~ has (?:one|two|three|four|five|six) or more (\S+|[a-z]+ [a-z]+) counters on it, (?:you may )?remove all) of them(?: from it)?(?=[. ])/gi, '$1 $2 counters from ~'],
  // "Its base power and toughness become 4/2": it has them from then on, or for as long as is said (CR 613.4b).
  [/\b(you may have )([^.,\n"]+?)'s base power and toughness become (\d+\/\d+)(?! or\b)/g, '$1$2 have base power and toughness $3'],
  [/(^|[.,:] )([^.,:\n"]+?)'s base power and toughness become (\d+\/\d+)(?! or\b)/gm, '$1$2 has base power and toughness $3'],
  // "It's still a land" of a land a sentence with "may" turned into a creature (CR 205.1b).
  [/\b(you may have target land you control become an? \d+\/\d+ [^.,\n"]*?creature(?: with [a-z ]+?)?)( until end of turn)\. It's still a land\./g, '$1 in addition to its other types$2.'],
  // "A token that's all colors" (CR 105.2).
  [/\b([Cc]reate (?:an?|X|[a-z]+) (?:tapped )?\d+\/\d+ )([^.,\n"]*?\bcreature tokens?\b[^.,\n"]*?) that(?:'s| are) all colors\b/g, '$1white, blue, black, red, and green $2'],
  // "... token named Cloud Sprite. It has flying and "..."": what it has, said in its own sentence (CR 111.3).
  [/\b([Cc]reates? an? [^.\n"]*? creature token named [^.,\n"]+)\. It has ((?:[a-z][a-z ,]* )?"[^"\n]+")(?=\s*(?:$|[A-Z(]))/gm, '$1 with $2.'],
  // A creature deals no combat damage to itself (CR 510.1): "another" says nothing here.
  [/^If another creature would deal combat damage to equipped creature, it deals double that damage to equipped creature instead\.$/gm, 'If a creature would deal combat damage to equipped creature, it deals double that damage instead.'],
  // One who may not pay did not create that token either: the two cases said apart (CR 608.2c).
  [/\byou may pay ((?:\{[^{}]+\})+) if (~|this [a-z]+) is attached to a creature you control\. If you do, create a token that's a copy of that creature\. If you didn't create a token this way, ([^.\n"]+)\./g,
    "$3 if $2 isn't attached to a creature you control. If $2 is attached to a creature you control, you may pay $1. If you do, create a token that's a copy of enchanted creature. If you don't, $3."],
  // Which of them, and how many, is all one to a cost (CR 601.2f).
  [/^(Spells your opponents cast that target )one or more commanders you control( cost \{\d+\} more to cast\.)/gm, '$1a commander you control$2'],
  [/\btwo times X\b/g, 'twice X'],
  [/(\bEach opponent) may discard a card\. If they don't, they lose (\d+) life\./g, '$1 loses $2 life unless they discard a card.'],
  // "That creature" is the one the Aura was on as it left.
  [/(attach [^.\n]+? to it\. When [^,\n]+? leaves the battlefield, )that creature's controller sacrifices it\./g, '$1sacrifice enchanted creature by its controller.'],
  [/For each opponent who can't, you draw a card\./g, "You draw a card for each opponent who can't."],
  [/^Each creature spell you cast costs (\{\d+\}) less to cast if it has mutate\./gm, 'Creature spells with mutate you cast cost $1 less to cast.'],
  [/^(This creature|~) has ([a-z ]+?) if it devoured a creature\./gm, 'As long as ~ devoured a creature, ~ has $2.'],
  // Keywords that are short for a whole ability, given to others: the ability itself in quotes (CR 702.107a, 702.101a, 702.43a).
  [/\b(have|has) outlast ((?:\{[^}\n]+\})+)(?=\.|[ \t]*\(|$)\.?/gm, '$1 "$2, {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery."'],
  [/\b(have|has) extort(?=\.|[ \t]*\(|$)\.?/gm, '$1 "' + EXTORT + '"'],
  [/\b(have|has) modular 1(?=\.|[ \t]*\(|$)\.?/gm, '$1 "This creature enters with a +1/+1 counter on it." and "When this creature dies, you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on this creature."'],
  [/\b(have|has) bloodthirst (\d+)(?=\.|[ \t]*\(|$)\.?/gm, '$1 "If an opponent was dealt damage this turn, this creature enters with $2 +1/+1 counters on it."'],
  // "The exiled cards used to craft it" (CR 702.167c; grammar/linked.ts craftedSuffix).
  [/\bthe exiled cards used to craft (?:it|~|this creature|this artifact|[A-Z][\w'-]*(?: (?:of|the|[A-Z][\w'-]*))*)(?= |\.|,|$)/gm, 'cards used to craft ~'],
  [/\bthe exiled card used to craft (?:it|~|this creature|this artifact|[A-Z][\w'-]*(?: (?:of|the|[A-Z][\w'-]*))*)(?= |\.|,|$)/gm, 'the card used to craft ~'],
  [/\ban exiled (creature )?card used to craft (?:it|~|this creature|this artifact|[A-Z][\w'-]*(?: (?:of|the|[A-Z][\w'-]*))*)(?= |\.|,|$)/gm, 'a $1card used to craft ~'],
  // Either cost (CR 702.6a): the same as having the ability with each of them.
  [/^Equip ((?:\{[^}\s]+\})+) or ((?:\{[^}\s]+\})+)(?: \([^)\n]*\))?$/gm, 'Equip $1\nEquip $2'],
  // Affinity given to spells is the cost reduction it stands for (CR 702.41a).
  [/^(.+?) spells you cast have affinity for Auras\./gm, '$1 spells you cast cost {1} less to cast for each Aura you control.'],
  [/^Create a (.+) creature token for each creature put into your graveyard from the battlefield this turn\./gm, 'Create X $1 creature tokens, where X is the number of creatures put into your graveyard from the battlefield this turn.'],
  [/to the battlefield under its owner's control( at the beginning of the next end step)\. If it enters as a creature, it enters with an additional \+1\/\+1 counter on it\./g, "to the battlefield under its owner's control with a +1/+1 counter on it if it's a creature$1."],
  [/(leaves the battlefield)\. Tap that creature as it phases in this way\./g, '$1, tapped as it phases in.'],
  // The discarded card is in that graveyard: saying so again adds nothing.
  [/(\bdiscards? a card, (?:you may )?)exile (?:it|that card) from (?:your|their) graveyard/g, '$1exile it'],
  [/\b([Tt]arget [^.,']*?|[Tt]hat creature)'s controller sacrifices it\. That player may\b/g, 'sacrifice $1 by its controller. Its controller may'],
  [/\b([Tt]arget [^.,']*?|[Tt]hat creature)'s controller sacrifices it\b/g, 'sacrifice $1 by its controller'],
  [/\b([Cc])hoose a color\. Add (one|two|three|four|five) mana of that color\./g, 'Add $2 mana of any one color.'],
  [/\bchoose a color\. add an amount of mana of that color\b/gi, 'Add an amount of mana of a chosen color'],
  [/\bAs (?:this creature|~) transforms into [^"\n]+?, choose an opponent\./g, 'Whenever this creature transforms to its back face, choose an opponent and keep that choice.'],
  // "As this creature transforms into <its back face>, you get an emblem": as it turns to that face.
  [/\bAs this creature transforms into [^"\n]+?, (you get an emblem)/g, 'Whenever this creature transforms to its back face, $1'],
  [/\breveal the top card of your library\. If you do, counter that spell if it has the same mana value as the revealed card\b/g, 'reveal the top card of your library to counter that spell if their mana values match'],
  [/\bChoose any number of target opponents\. (Create X [^.]*?), where X is the number of creatures those opponents control\b/g, '$1, where X is the number of creatures controlled by any number of target opponents'],
  [/^If you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your library, then draw seven cards and your life total becomes 20\.$/gm, 'You start over instead of losing the game.'],
  [/\b(Return each Aura card from your graveyard to the battlefield)\. Only creatures can be enchanted this way\./g, '$1 on creatures only.'],
  // A card exiled face down that somebody may look at and play.
  [/\blook at the top card of their library, then exile it face down\. For as long as it remains exiled, you may play it, and mana of any type can be spent to cast that spell\./g, "exile the top card of that player's library face down. You may play that card for as long as it remains exiled, and mana of any type can be spent to cast it."],
  [/\bits controller looks at the top card of that opponent's library and exiles it face down\. They may play that card for as long as it remains exiled\. Mana of any type can be spent to cast a spell this way\./g, "its controller exiles the top card of that player's library face down. They may play that card for as long as it remains exiled, and mana of any type can be spent to cast it."],
  [/\bexiles the top card of their library face down\. You may look at and play those cards for as long as they remain exiled, and (you may spend mana as though it were mana of any color to cast|mana of any type can be spent to cast) (?:them|those spells)\./g, 'exiles the top card of their library face down. You may play those cards for as long as they remain exiled, and $1 them.'],
  // Who exiled it face down may look at it there anyhow (StepIR dig faceDown, impulse faceDown).
  [/(\bof your library face down\. You may look at )and ((?:play|cast) th(?:at card|ose cards) this turn)/g, '$1it for as long as it remains exiled. You may $2'],
  [/((?<!\bof your library )\bface down\b[^"]*?\. You may )look at and (?=(?:play|cast) th(?:at card|ose cards) (?:for as long as|this turn))/g, '$1'],
  [/(\b[Ll]ook at the top [^.]*\. Exile one of (?:them|those cards)(?: face down)? and put the (?:rest|other) [^.]*\. You may (?:play|cast) )the exiled card\b(?=[^.]*(?:this turn|for as long as))/g, '$1that card'],
  [/\b(Whenever (?:~|this creature) attacks, you win the game if )there are (\w+ or more counters) on it or\b/g, '$1there are $2 on ~ or'],
  [/\b(if you control no permanents other than (?:~|this \w+) and )have no cards in hand,/g, '$1you have no cards in hand,'],
  // "Each with" says the same of several targets as "with" (CR 601.2c).
  [/(\btargets? [^.]*?\bcards?) each (with mana value (?:\d+|X) or less\b)/g, '$1 $2'],
  // Copies of one card, cast one after the other (CR 707.12).
  [/\bCopy that card three times\. You may cast the copies without paying their mana costs\./g, 'Copy that card. You may cast the copy without paying its mana cost. Copy that card. You may cast the copy without paying its mana cost. Copy that card. You may cast the copy without paying its mana cost.'],
  // Said of the cards after the leave to play them, when it is known already (CR 608.2c).
  [/\b(Exile the top \w+ cards of your library\. )(Until the end of your next turn, you may play those cards)\. If this spell was cast from a graveyard, you may play cards this way without paying their mana costs\./g, '$1If this spell was cast from a graveyard, until the end of your next turn, you may play those cards without paying their mana costs. Otherwise, until the end of your next turn, you may play those cards.'],
  // Two descriptions of one card looked for, the other way round.
  [/\bcreature card that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value\. Put that card onto the battlefield, then shuffle\./g, "creature card with mana value equal to 1 plus the sacrificed creature's mana value that shares a creature type with the sacrificed creature, put it onto the battlefield, then shuffle."],
  // "They" of a player named by an event is that player.
  [/(?<=\b[Ww]henever enchanted player is dealt damage, )they lose\b/g, 'that player loses'],
  // "An additional" of its own beginning is that many more (CR 614.1c).
  [/(?<=^|\n)(~ enters with )an additional (loyalty|\+1\/\+1) counter on (?:it|him|her|them) for each instant and sorcery spell you've cast this turn(?=\.)/g, "$1a $2 counter on it for each instant and sorcery spell you've cast this turn"],
  // Two bans in one sentence, each with its time.
  [/^(.*?)Players can't lose life this turn and players can't lose the game or win the game this turn\./gm, "$1Players can't lose life this turn. Players can't lose the game or win the game this turn."],
  // What is turned down can't be turned up: the condition says nothing more (CR 708.8).
  [/^As long as enchanted creature is face down, it can't be turned face up\./gm, "Enchanted creature can't be turned face up."],
  [/\bwould deal combat damage to one of your opponents, it deals (double|triple) that damage to that player instead\b/g, 'would deal combat damage to an opponent, it deals $1 that damage instead'],
  // Other words for the same thing, each of a wording that is read already.
  [/^(When (?:~|this creature) enters, if )(?:he|she) was cast,/gm, '$1it was cast,'],
  [/\b(damage to )each of your opponents\b/g, '$1each opponent'],
  [/\b(each opponent gets) a number of rad counters equal to (its power)(?=\.)/g, '$1 X rad counters, where X is $2'],
  [/\b(deals damage to each opponent equal to the number of [a-z ]+? )that opponent controls\b/g, '$1that player controls'],
  [/\bcolorless snow artifact token/g, 'snow colorless artifact token'],
  [/\bcreate an? ((?:[a-zA-Z]+ )+?creature token) with base power and toughness each equal to ([^.\n"]+)(?=\.$)/gm, 'create an X/X $1, where X is $2'],
  [/\bif you've drawn more than one card this turn\b/g, "if you've drawn two or more cards this turn"],
  [/\b(where X is the number of cards you've drawn this turn minus) one\b/g, '$1 1'],
  [/\b(creature tokens?(?: named (?:[A-Z][a-z]+ ?)+)?) with protection from (white|blue|black|red|green)(?=\.)/g, '$1 with "Protection from $2."'],
  [/\b([Cc]reates? an? [^.\n"]*?creature token named (?:[A-Z][a-z]+ ?)+)\. It has (?=(?:[a-z ]+(?:, and |, | and ))+"[^"]*"$)/gm, '$1 with '],
  [/\bexile all cards from your library\./gi, 'exile the top X cards of your library, where X is the number of cards in your library.'],
  [/\breturn (an? [a-z]+ card from your graveyard) to the battlefield (with an? [a-z]+ counter on it)(?=\.)/g, 'put $1 onto the battlefield $2'],
  // Three things one opponent does ("attacks you with two or more creatures, draws their second card each turn, or casts ..."): any of them (CR 603.2).
  [/^(Whenever an opponent [^,.\n]+), ((?:draws|casts) [^,.\n]+), or ((?:draws|casts) [^,.\n]+), /gm, '$1 or $2 or $3, '],
  // Another player blights (CR 701.68a): the same words as for you, said of them.
  [/\b([Ee]ach|[Tt]arget) (opponent|player) blights 1\b/g, '$1 $2 puts a -1/-1 counter on a creature they control'],
  [/\b([Ee]ach|[Tt]arget) (opponent|player) blights (\d+)\b/g, '$1 $2 puts $3 -1/-1 counters on a creature they control'],
  // What the card must be, before where it comes from.
  [/(\bput an? [a-z]+(?: card)?) (with mana value less than or equal to the number of [a-z]+ you control) from your hand (?=onto the battlefield)/g, '$1 from your hand $2 '],
  [/^(At the beginning of each opponent's upkeep, )they lose (\d+ life)( and [^.\n]*\btarget creature )they control(?=\.)/gm, '$1that player loses $2$3that player controls'],
  // "They" and "that opponent" of a trigger that speaks of one other player: whose turn or whose permanent it is.
  [/^(Whenever an? [^,.\n]*\ban opponent controls (?:enters(?: untapped)?|dies), )they may\b/gm, '$1its controller may'],
  [/^(At the beginning of (?:combat on )?each opponent's (?:turn|upkeep|end step), (?:if you're the monarch, )?)(?:they|that opponent) may\b/gm, '$1that player may'],
  [/^(At the beginning of combat on each opponent's turn, [^\n]*\bmay pay \{X\}, where X is the number of cards in )their hand\b/gm, "$1that player's hand"],
  [/^(At the beginning of combat on each opponent's turn, (?:if you're the monarch, )?that player may [^.\n]*\. If )(?:the player doesn't|they don't), (?:they|creatures they control) (can't attack you this (?:turn|combat)\.)$/gm, "$1that player doesn't, creatures that player controls $2"],
  [/\breturn that card under your control (with an? [a-z]+ counter on it)(?=\.)/g, 'return that card to the battlefield under your control $1'],
  // Of the spell the trigger is about and the card just revealed (grammar/aside.ts ifCheap).
  [/^(Whenever (?:you|an opponent|a player) casts? [^\n]*\bYou may cast it without paying its mana cost if )it's a spell with lesser mana value(?=\.)/gm, '$1its mana value is less than that of the spell just cast'],
  [/^(Whenever (?:you|an opponent|a player) casts? [^\n]*\byou may cast that card without paying its mana cost if )the two spells have the same mana value(?=\.)/gm, '$1its mana value is the same as that of the spell just cast'],
  [/\bTempting offer — (?=Search your library for a land card)/g, ''],
  [/\bwith mana value X or less( from your graveyard to the battlefield), where X is (?:this creature|~)'s power\./g, "with mana value no more than its own power$1."],
  // The graveyard of the player just dealt damage.
  [/(combat damage to a player, exile up to that many target cards from) their graveyard/g, "$1 that player's graveyard"],
  [/\b(search your library for an Aura card with) mana value less than or equal to that Aura and with a different name than (each Aura you control, put that card onto the battlefield attached to)/g, '$1 mana value no more than the entering permanent with a name unlike $2'],
  // What an ability put there does not set it off again.
  [/\bif it wasn't put onto the battlefield with this ability, (you may put a permanent card with )equal or lesser mana value( from your hand)/g, 'if this did not put it there, $1mana value no more than the entering permanent$2'],
  // Reconfigure (CR 702.151): attach and unattach as a sorcery, and no creature while attached.
  [/^Reconfigure ((?:\{[^}]+\})+)(?: \([^)\n]*\))?$/gm, "$1: Attach ~ to another target creature you control. Activate only as a sorcery.\n$1: Unattach ~. Activate only as a sorcery.\nAs long as ~ is attached to a creature, ~ isn't a creature."],
  // Boast (CR 702.142a) says when, and how often, the ability after it can be activated.
  [/^Boast \u2014 ([^\n"]+: [^\n"]+?\.)(?: \([^)\n]*\))?$/gm, 'Boast \u2014 $1 Activate only if ~ attacked this turn and only once each turn.'],
  // A die says how far down (CR 706.2).
  [/(into its owner's library) just beneath the top X cards of that library, where X is the result/gi, '$1 beneath the rolled number of cards'],
  // Bargain (CR 702.166) is an optional additional cost. Not a kicker: nothing that asks for a kicked spell sees it.
  [/^Bargain(?: \([^)\n]*\))?$/gm, 'As an additional cost to cast this spell, you may sacrifice an artifact, enchantment, or token.'],
  [/\b(~|this spell) was bargained\b/gi, "$1's additional cost was paid"],
  [/\bit was bargained\b/g, "its additional cost was paid"],
  [/^(This spell|~) costs (\{\w+\}) less to cast if it's bargained\./gm, "$1 costs $2 less to cast if this spell's additional cost was paid."],
  [/\bwas bargained\b/g, "'s additional cost was paid"],
  // "If this is the first time this ability has resolved this turn ... If it's the second time": the same question again.
  [/(?<=\btime this ability has resolved this turn\b[^\n]*?\. )If it's the (second|third|fourth|fifth) time,/g, 'If this is the $1 time this ability has resolved this turn,'],
  // "If the {1}{B} cost was paid" of a card that offers that cost instead of its mana cost, and what an opponent of your choice then does.
  [/(^You may pay ((?:\{[^}\n]+\})+) rather than pay (?:~|this spell)'s mana cost\.\n[^]*?\bif )the \2 cost was paid\b/im, "$1this spell's own alternative cost was paid"],
  [/(?<=\bthis spell's own alternative cost was paid, [^\n]*?\. )If that cost wasn't paid,/g, "If this spell's own alternative cost wasn't paid,"],
  [/(?<=(?:^|\. )If [^.,\n]+? was paid, (?:[^.\n]*?, then )?)an opponent (draws|creates|discards|gains|chooses) ([^.\n]*?) and they (scry \d)\./gim, 'choose an opponent, then that player $1 $2, then that player $3.'],
  [/(?<=(?:^|\. )If [^.,\n]+? was paid, (?:[^.\n]*?, then )?)an opponent (?=(?:draws|creates|discards|gains|chooses) )/gim, 'choose an opponent, then that player '],
  [/(?<=^|\. |: )An opponent (?=(?:draws|creates|discards|gains) )/gm, 'Choose an opponent. That player '],
  [/(?<=\byou may cast [^.\n]*? spell) from your graveyard (with mana value less than or equal to the number of [^.\n]*?)(?=\.)/gi, ' $1 from your graveyard'],
  [/(?<=^(Creatures your opponents control) can be the targets of [^.\n]*\. )Ward abilities of those creatures don't trigger\./gm, '\nWard abilities of $1 don\'t trigger.'],
  // "For each creature you control, you may have that creature assign its combat damage as though it weren't blocked" (CR 510.1c).
  [/^For each ([^.,\n]*?)creature (you control(?: [^.,\n]*)?), you may have that creature assign its combat damage as though it weren't blocked\b/gm, "You may have $1creatures $2 assign their combat damage as though they weren't blocked"],
  [/\bfor each ([^.,\n]*?)creature (you control(?: [^.,\n]*)?), you may have that creature assign its combat damage as though it weren't blocked\b/g, "you may have $1creatures $2 assign their combat damage as though they weren't blocked"],
  // Teamwork (CR 702.194) is another; "using teamwork" is that its caster meant to pay it (702.194b).
  [/^Teamwork (\d+)$/gm, 'As an additional cost to cast this spell, you may tap any number of creatures you control with total power $1 or more.'],
  [/(?<=\. )Also ([^.\n]+?) if (this spell was cast using teamwork)\./g, 'If $2, $1.'],
  [/\bChoose (target [^.\n]+? card )in( your graveyard[^.\n]*)\. If (this spell was cast using teamwork), instead choose (target [^.\n]+? card )in( your graveyard[^.\n]*)\. Return the chosen card to the battlefield\./g, 'If $3, return $4from$5 to the battlefield. Otherwise, return $1from$2 to the battlefield.'],
  [/\b(~|this spell) was cast using teamwork\b/gi, "$1's additional cost was paid"],
  [/\bif it's cast using teamwork\b/gi, "if this spell's additional cost was paid"],
  [/^(As an additional cost to cast (?:~|this spell), you may collect evidence \d+\.) (?=(?:~|This spell) costs )/gm, '$1\n'],
  // Collect evidence as an optional additional cost (CR 701.59c); forage is one of two things done (CR 701.61a).
  [/\bif evidence was collected\b/gi, "if ~'s additional cost was paid"],
  [/\bforage\b(?=[.:]| or pay)/gi, 'exile three cards from your graveyard or sacrifice a Food'],
  // The counter goes on as the card is exiled.
  [/\bexile it with a stash counter on it\b/gi, 'exile it and put a stash counter on it'],
  // Companion (CR 702.139a) only says which decks may offer the card from outside the game.
  [/^Companion \u2014 [^\n]*$/gm, 'This card has a companion condition.'],
  // Said of one condition, so read as two abilities.
  [/^(As long as [^,\n]+? is attached to a creature, )([^,\n]+?) can't be attacked and has ("[^\n]*")$/gm, "$1$2 can't be attacked.\n$1$2 has $3"],
  [/(Attach (?!target\b|up to\b|an? |all |each |any )[^.\n]+? to up to one target creature you control\. Put a \+1\/\+1 counter on )that creature\b/g, '$1equipped creature'],
  // One cost, whose commas do not part it from anything.
  [/counters from among other artifacts, creatures, and planeswalkers you control/g, 'counters from among other artifacts creatures and planeswalkers you control'],
  // A card type chosen as it enters is one word of nine, with a line under each.
  [/^As (~|[^\n]+?) enters, choose a card type\.\nYou and creatures you control have protection from the chosen card type\.$/gm, 'As $1 enters, choose Artifact, Creature, Enchantment, Instant, Kindred, Land, Planeswalker, Sorcery, or Battle.\nArtifact — You and creatures you control have protection from artifacts.\nCreature — You and creatures you control have protection from creatures.\nEnchantment — You and creatures you control have protection from enchantments.\nInstant — You and creatures you control have protection from instants.\nKindred — You and creatures you control have protection from kindreds.\nLand — You and creatures you control have protection from lands.\nPlaneswalker — You and creatures you control have protection from planeswalkers.\nSorcery — You and creatures you control have protection from sorceries.\nBattle — You and creatures you control have protection from battles.'],
  // A basic land type chosen as it enters is one word of five, with a line under each.
  [/^As (~|[^\n]+?) enters, choose a basic land type\.\n(~|[^\n]+?) is the chosen type in addition to its other types\.$/gm, 'As $1 enters, choose Plains, Island, Swamp, Mountain, or Forest.\nPlains — $2 is a Plains in addition to its other types.\nIsland — $2 is an Island in addition to its other types.\nSwamp — $2 is a Swamp in addition to its other types.\nMountain — $2 is a Mountain in addition to its other types.\nForest — $2 is a Forest in addition to its other types.'],
  // "... and {2} less for each other artifact or creature you've sacrificed this turn": what is given up for the spell itself is not sacrificed yet as its cost is worked out (CR 601.2f, 601.2h), so all there are by then are the others.
  [/^((?:[^\n—.,]+ — )?)(As an additional cost to cast (?:~|this spell), you may sacrifice any number of artifacts and\/or creatures)\. (~|This spell) costs (\{\d+\}) less to cast for each permanent sacrificed this way and (\{\d+\}) less to cast for each other artifact or creature you've sacrificed this turn\.$/gim, "$1$2. $3 costs $4 less to cast for each permanent sacrificed this way.\n$3 costs $5 less to cast for each artifact or creature you've sacrificed this turn."],
  // "Each other Vehicle and creature you control enters with an additional +1/+1 counter on it if its mana value is 4 or less. Otherwise, it enters with three ...": one line for each of the two (CR 614.1c).
  [/^(Each (?:other )?)([^.\n]+?) you control enters with (an additional|\w+ additional) (\S+) (counters?) on it if its mana value is (\d+) or less\. Otherwise, it enters with (an additional|\w+ additional) \4 (counters?) on it\.$/gm,
    (_all, each: string, what: string, few: string, kind: string, one: string, n: string, many: string, more: string) => [[few, one, n + ' or less'], [many, more, String(Number(n) + 1) + ' or greater']]
      .map(([k, noun, size]) => each + what.replace(/ and /g, ' or ') + ' you control with mana value ' + size + ' enters with ' + k + ' ' + kind + ' ' + noun + ' on it.').join('\n')],
  // What X may be, on a line of its own.
  [/^(As an additional cost to cast (?:~|this spell), blight X)\. (X can't be greater than [^.\n]+\.)(?=$| \()/gim, '$1.\n$2'],
  // An ability word in front says nothing (CR 207.2c).
  [/^[^\n—.,]+ — (As an additional cost to cast (?:~|this spell), you may (?:sacrifice|exile|tap|remove) any number of )/gim, '$1'],
  [/^(As an additional cost to cast (?:~|this spell), you may (?:sacrifice|exile|tap|remove) any number of (?!nonland permanents)[^.]+?)\. (?:~|This spell) costs (\{\d+\}) less to cast for each (?:permanent|creature|card|counter) (?:sacrificed|exiled|tapped|removed) this way\.$/gim, '$1, each taking $2 off.'],
  [/^(As an additional cost to cast (?:~|this spell), you may sacrifice any number of nonland permanents)\. (?:~|This spell) costs (\{\d+\}) less to cast for each permanent sacrificed this way\.$/gim, '$1, each taking $2 off.'],
  // What a paired pair both have, said of the two as a group.
  [/^As long as [^,\n]+? is paired with another creature, both creatures have ([^"\n]*)$/gm, 'Creatures paired by ~ have $1'],
  [/^As long as [^,\n]+? is paired with another creature, each of those creatures gets ([^"\n]*)$/gm, 'Creatures paired by ~ get $1'],
  // One creature or none: "that creature" is each there is.
  [/^As long as you control exactly one creature, that creature (gets|has) /gm, 'As long as you control exactly one creature, each creature you control $1 '],
  [/^As long as [^,\n]+? is paired with another creature, each of those creatures has ("[^\n]*")$/gm, 'Creatures paired by ~ have $1'],
  // A Spacecraft's lines that work from so many charge counters up (CR 702.184b, 721.2).
  [/^1\+ \| (Whenever an opponent discards a card), they lose 3 life\.$/gm, 'As long as ~ has one or more charge counters on it, ~ has "$1, that player loses 3 life."'],
  [/^8\+ \| Flying, deathtouch\nWhenever (?:~|this Spacecraft) attacks, ([^\n]*)$/gm, 'As long as ~ has eight or more charge counters on it, ~ is an artifact creature with flying and deathtouch.\nAs long as ~ has eight or more charge counters on it, ~ has "Whenever ~ attacks, $1"'],
  // Prevention that deals what it stopped back to where it came from (CR 615.5).
  [/Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you don't control\. If damage from a creature source is prevented this way, [^.\n]+? deals that much damage to that creature\. If damage from a noncreature source is prevented this way, [^.\n]+? deals that much damage to the source's controller\./g, "Prevent all damage sources you don't control would deal to you and your planeswalkers this turn and send it back."],
  // A Vehicle can't become crewed for a first time twice: the limit of once each turn says the same (CR 702.122).
  [/^(Whenever [^,\n]+? becomes crewed) for the first time each turn, ([^\n]*)$/gm, '$1, $2 This ability triggers only once each turn.'],
  [/(target nonlegendary creature that crewed) it this turn/g, '$1 ~ this turn'],
  // An attack of yours setting off the attacker's own ability.
  [/Whenever a creature you control attacking causes a triggered ability of that creature to trigger, put a quest counter on [^.\n]+?\. Then if it has four or more quest counters on it, you may copy that ability\./g, 'Whenever an attacking ability of a creature you control triggers, put a quest counter on ~. Then if ~ has four or more quest counters on it, you may copy that ability.'],
  // The change of what the Aura enchants is part of returning the card (the animate step).
  [/^(When [^,\n]+? enters), if it's on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with [^"\n]+?\." Return/gm, '$1, return'],
  // Two events, each an ability of its own with the same effect (CR 603.2).
  [/^When a player casts a spell or a creature attacks, (.+)$/gm, 'Whenever a player casts a spell, $1\nWhenever a creature attacks, $1'],
  [/(an opponent owns enters(?: the battlefield)? under your control, )they lose/g, '$1its owner loses'],
  // Both arrive under your control; one after the other here, where the card has them arrive together.
  [/exile up to one target creature you own, then search your library for a basic land card\. Put both cards onto the battlefield under your control, then shuffle\./g, 'exile up to one target creature you own. Return that card to the battlefield under your control. Search your library for a basic land card, put it onto the battlefield, then shuffle.'],
  // "One or more creatures ... to one or more players": the engine triggers once for all of them as it is.
  [/combat damage to one or more players/g, 'combat damage to a player'],
  // Each source that damages it is a damage event of its own, so this is "is dealt damage", once per source.
  [/Whenever a source deals damage to (this creature|~), that source's controller/g, 'Whenever $1 is dealt damage, that source\'s controller'],
  // "if that player has ..., they lose 2 life": "they" is that player.
  [/(\bif that player has [^,.]*), they lose\b/g, '$1, that player loses'],
  // "Choose a color. Add one mana of that color for each charge counter on ~": so much mana of any one color (CR 106.4).
  [/Choose a color\. Add one mana of that color for each (\w+) counter on (this artifact|~)\./g, 'Add X mana of any one color, where X is the number of $1 counters on $2.'],
  // "Exile this Vehicle and four other ...": two things paid.
  [/\bExile (this Vehicle|this artifact|this creature) and (\w+) other\b/g, 'Exile $1, Exile $2 other'],
  // "Create a token ... That token gains haste": the one just made, which "it" also says.
  [/([Cc]reate a token[^\n]*?\. )That token gains\b/g, '$1It gains'],
  [/\bproliferate twice\b/g, 'proliferate, then proliferate'],
  // "mills X cards. If ~ ..., that player mills twice that many cards instead": one mill or the other (CR 614.1a).
  [/(Target player) mills X cards\. If (this spell|~) (was cast from a graveyard), that player mills twice that many cards instead\./g, 'If $2 $3, $1 mills double X cards. Otherwise, $1 mills X cards.'],
  // "It's still a Cave land": the land types are kept either way (CR 205.1b).
  [/\bit's still a (?:Cave|Gate|Desert) land\b/gi, "It's still a land"],
  [/\bif it was a permanent card\b/gi, "if it's a permanent card"],
  // Another besides the one drawn before.
  [/\bdraw another card\b/g, 'draw a card'],
  // Convoke given to spells as they are cast (CR 702.51a) is a keyword the spells on the stack have.
  [/\bspells you cast have convoke\b/g, 'spells you control have convoke'],
  // "Whenever X and whenever Y" triggers on either (CR 603.2).
  [/\b(Whenever you cast a spell from exile) and whenever (a permanent you control enters from exile,)/g, '$1 or $2'],
  [/(target creatures\. )They gain\b/g, '$1Those creatures gain'],
  [/\b([Uu]ntap all (?:[a-z]+ )?creatures(?: you control)?\. )They gain\b/g, '$1Those creatures gain'],
  // What may become a creature stays a land (CR 205.1b).
  [/(you may have it become an? [^.]*?)( until end of turn)\. It's still a land\./gi, '$1 in addition to its other types$2.'],
  [/\bRemove an (\w+) counter from (~|this land) and return it to its owner's hand:/g, "Remove an $1 counter from $2, Return $2 to its owner's hand:"],
  [/\b(Whenever an opponent casts a spell), if it's not their turn,( you)? /g, "$1 during a turn that isn't theirs, "],
  [/\band you create\b/g, 'and create'],
  // "An enchanted creature" is any creature with an Aura on it, not the one the source enchants.
  [/\b([Aa]n) enchanted (creature|permanent)( you control)?\b/g, "a $2$3 that's enchanted"],
  [/\band you draw an additional card\b/g, 'and draw a card'],
  // Only a land is basic, so "nonbasic" said first of the list leaves the same things (CR 205.4a).
  [/\btarget artifact, enchantment, or nonbasic land\b/g, 'target nonbasic land, artifact, or enchantment'],
  // "That player" after destroying an opponent's permanent is its controller.
  [/\b(Destroy target [^.]*? an opponent controls\. )That player may search\b/g, '$1Its controller may search'],
  // Affinity for Auras is this reduction of generic mana (CR 702.41a).
  [/^Enchantment spells you cast have affinity for Auras\.$/gm, 'Enchantment spells you cast cost {1} less to cast for each Aura you control.'],
  [/\b(dies or )is put into exile\b(?! from)/g, '$1is exiled'],
  [/^Equip legendary creature ((?:\{[^}\n]*\})+)$/gm, '$1: Attach this Equipment to target legendary creature you control. Activate only as a sorcery.'],
  // Each creature once, and then each Vehicle that is not one: the same total (CR 208).
  [/^(As long as enchanted permanent is a creature, it gets \+1\/\+1) for each creature and\/or Vehicle you control\.$/gm, '$1 for each creature you control.\nEnchanted permanent gets +1/+1 for each noncreature Vehicle you control as long as enchanted permanent is a creature.'],
  [/^You may cast artifact spells and colorless spells from the top of your library\.$/gm, 'You may cast artifact spells from the top of your library.\nYou may cast colorless spells from the top of your library.'],
  [/^During your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments\.$/gm, "Your opponents can't cast spells during your turn.\nYour opponents can't activate abilities of artifacts, creatures, or enchantments during your turn."],
  // What was spent on a spell never changes, so this "if" says which spells trigger it (CR 603.4).
  [/\b(Whenever an opponent casts a spell), if no mana was spent to cast it, counter that spell\b/g, '$1 that no mana was spent to cast, counter that spell'],
  // One ability with an "instead" is two, each usable only when the other is not (CR 602.5).
  [/^\{T\}: Add (\{[WUBRGC]\})\. If you played a land this turn, add (\{[WUBRGC]\}) instead\.$/gm, "{T}: Add $1. Activate only if you haven't played a land this turn.\n{T}: Add $2. Activate only if you played a land this turn."],
  [/\b(Choose a creature type\. Draw a card for each (?:creature|permanent) you control) of that type\b/g, '$1 of the chosen type'],
  [/\b(Choose a creature type\. Creatures you control) of that type\b/g, '$1 of the chosen type'],
  [/\bequal to 1 plus (the number of card types among cards in (?:your graveyard|your opponents' graveyards|all graveyards))/g, 'equal to $1 plus 1'],
  // A Blood token has no colour, so a colour it becomes is the same added or set (CR 105.3).
  [/\b(target Blood token you control becomes a 2\/2 black Bat creature with flying and haste in addition to its other) types\b/g, '$1 colors and types'],
  [/^Choose target creature\. (You lose \d+ life\. Until end of turn, )that creature gains\b/g, '$1target creature gains'],
  // "It" deals the damage to "that creature", so it is ~ itself.
  [/^(Whenever (~|this creature) (?:blocks|becomes blocked by) an? [^,.\n]*creature[^,.\n]*, )it (deals \w+ damage to that creature\.)/gm, '$1$2 $3'],
  // Sacrificing none draws none, so "If you do" adds nothing (CR 608.2c).
  [/\b([Ss]acrifice any number of [^.]+?)\. (?:If you do, )?[Dd]raw that many cards\./g, '$1, then draw that many cards.'],
  [/\bEach land and Ally you control has\b/g, 'Lands and Allies you control have'],
  // "Surveil 2, then choose a card in your graveyard. ...": two instructions one after the other (CR 608.2c).
  [/\b([Ss]urveil \d+), then choose (an? [^.]*card in your graveyard\.)/g, '$1. Choose $2'],
  // "Any card" to be found is a card (CR 701.23c).
  [/\b([Ss]earch your library for )any card\b/g, '$1a card'],
  // "If C, instead do X." is "If C, do X instead." (CR 608.2c), for a search that ends in its shuffle.
  [/\b(If [^.]+?), instead (search [^.]+?, put them onto the battlefield tapped, then shuffle)\./g, '$1, $2 instead.'],
  [/\b(If [^.]+?), (search [^.]+?) instead, (put them onto the battlefield tapped, then shuffle)\./g, '$1, $2, $3 instead.'],
  [/\bthe upkeep of enchanted (creature|permanent|land)'s controller\b/g, "enchanted $1's controller's upkeep"],
  [/^(This creature gets [+-]\d+\/[+-]\d+ for each (?:Aura|Equipment)(?: you control)? attached) to it\b/g, '$1 to this creature'],
  [/\bThe "legend rule"/g, 'The legend rule'],
  [/\bat the beginning of the next turn's upkeep\b/gi, 'at the beginning of the next upkeep'],
  [/^You, planeswalkers you control, and other creatures you control have hexproof\./gim, 'You have hexproof.\nPlaneswalkers you control and other creatures you control have hexproof.'],
  [/(?<!(?:Enchanted|Equipped) [^.\n]*)\bhas hexproof unless it's attacking\./g, 'has hexproof as long as ~ isn\'t attacking.'],
  [/^Choose target artifact or enchantment\. Its owner shuffles it into their library\./gm, 'The owner of target artifact or enchantment shuffles it into their library.'],
  // "Creatures and nonbasic lands your opponents control enter tapped": each of them.
  [/^([A-Z][a-z]+) and nonbasic lands your opponents control enter tapped\./gm, '$1 your opponents control enter tapped.\nNonbasic lands your opponents control enter tapped.'],
  // Two reductions with a condition each are two abilities (CR 601.2f).
  [/^(This spell|~) (costs (?:\{[^}\n]+\})+ less to cast if [^.,\n]+?)(?: and|\. It also costs) ((?:\{[^}\n]+\})+ less to cast if [^.,\n]+)\./gm, '$1 $2.\n$1 costs $3.'],
  [/^(Flashback (?:\{[^}\n]+\})+)\. (This spell costs \{X\} less to cast this way,)/gm, '$1\n$2'],
  // "You may put a Human card from among them onto the battlefield. It gains indestructible until end of turn. Put the rest ...": what is said of the
  // card taken comes to the same after the others went where they go, which asks nobody anything but their order (CR 608.2c).
  [/(You may (?:put|reveal) an? [^.\n]* from among them [^.\n]*\. )((?:It gains [\w ,]+ until end of turn|If it's [\w -]+, you gain \d+ life)\.) (Put the rest [^.\n]*\.)/g, '$1$3 $2'],
  // Two adjectives rather than a clause.
  [/\bnonland permanents that aren't legendary\b/g, 'nonland, nonlegendary permanents'],
  // One a turn, and what was cast before counts too (CR 601.2i).
  [/^Each player who has cast a (\w+) spell this turn can't cast additional \1 spells\./gm, "Each player can't cast more than one $1 spell each turn."],
  [/^(?:Threshold — )?You can't cast (?:this spell|~|[A-Z][\w',-]*(?: [A-Z][\w',-]*| of| the)*) unless ([^.\n]+)\./gm, 'Cast this spell only if $1.'],
  [/^(Return all) creatures (to their owners' hands) except for (\w+?)s, (\w+?)s, (\w+?)e?s, and (\w+?)s\./gm, '$1 non-$3, non-$4, non-$5, non-$6 creatures $2.'],
  [/^(Target player draws cards equal to half the number of cards in their library) and loses half their life\. Round (up|down) each time\./gm, '$1, rounded $2. That player loses half their life, rounded $2.'],
  // The same instructions, each a sentence of its own with its own rounding (CR 107.1a).
  [/^Each player loses (half|a third of) their life, then discards \1 the cards in their hand, then sacrifices (\1 the [a-z]+ they control of their choice)\. Round (up|down) each time\./gm, 'Each player loses $1 their life, rounded $3. Each player discards $1 the cards in their hand, rounded $3. Each player sacrifices $2, rounded $3.'],
  [/^Each player loses (half|a third of) their life, then discards \1 the cards in their hand, then sacrifices (\1 the [a-z]+ they control of their choice), then sacrifices (\1 the [a-z]+ they control of their choice)\. Round (up|down) each time\./gm, 'Each player loses $1 their life, rounded $4. Each player discards $1 the cards in their hand, rounded $4. Each player sacrifices $2, rounded $4. Each player sacrifices $3, rounded $4.'],
  // "~'s owner shuffles it into their library" (CR 701.24).
  [/^(When (?:~|this (?:artifact|creature|enchantment|land|permanent)) (?:is put into a graveyard from the battlefield|dies)), its owner shuffles it into their library\./gm, "$1, shuffle ~ into its owner's library."],
  [/, (?:this creature|~)'s owner shuffles it into their library\./g, ", shuffle ~ into its owner's library."],
  [/\bProliferate twice\./g, 'Proliferate, then proliferate.'],
  [/^You may cast ([A-Za-z]+) spells and ([A-Za-z]+) spells as though they had flash\./gm, 'You may cast $1 spells as though they had flash.\nYou may cast $2 spells as though they had flash.'],
  [/\bCommanders you control (have|get)\b/g, 'Commander permanents you control $1'],
  [/then shuffle and put the card on top/gi, 'then shuffle and put that card on top'],
  [/^Each other player discards a card\./gm, 'Each opponent discards a card.'],
  [/destroy all creatures you don't control and all planeswalkers you don't control/gi, "destroy all creatures and planeswalkers you don't control"],
  [/^If you control two or more other lands, (this land|~) enters tapped\./gim, '$1 enters tapped unless you control one or fewer other lands.'],
  [/(\b[Ww]henever a player casts [^,.]*), they (lose|gain) /g, '$1, that player $2s '],
  // How a token or card enters, said in a sentence of its own (CR 508.4).
  [/\b([Cc]reate (?!a token that's a copy)[^.\n]*? tokens?(?: with [^.,\n]*)?)\. (?:It|The token|That token|(?!For\b)[A-Z][\w' -]*) enters tapped and attacking(?= that player\.|\.)/g, "$1 that's tapped and attacking"],
  [/\b([Pp]opulate)\. The token enters tapped and attacking\./g, '$1 tapped and attacking.'],
  [/\b([Pp]ut [^.\n]* onto the battlefield)\. It enters tapped and attacking(?=\.| and )/g, '$1 tapped and attacking'],
  [/\b([Cc]reate) a token that's a copy of ([^.,\n]*?) and that's tapped and attacking\./g, "$1 a tapped and attacking token that's a copy of $2."],
  [/\b([Ff]or each flip you) win,/g, '$1 won,'],
  // "Exile the token at end of combat": the one just created.
  [/(\b[Cc]reate [^\n]*?\btoken\b[^\n]*?\. (?:At the beginning [^.,\n]*, )?)([Ss]acrifice|[Ee]xile) the token\b/g, '$1$2 that token'],
  // "A creature card with lesser power", "with equal or lesser toughness": than that of the one creature the event is about (CR 608.2h).
  [/^(When(?:ever)? (?:~|this creature) (?:enters|attacks)[^\n]*? creature(?: card)?(?: an opponent controls| you control| that player controls)?) with lesser power\b/gm, "$1 with power less than ~'s power"],
  [/^(When(?:ever)? (?:~|this creature|(?:~ or )?another (?:nontoken )?creature you control|a (?:nontoken )?creature you control) dies, [^\n]*? creature card) with lesser (power|toughness)\b/gm, "$1 with $2 less than that creature's $2"],
  [/^(When(?:ever)? (?:~|this creature|(?:~ or )?another (?:nontoken )?creature you control|a (?:nontoken )?creature you control) dies, [^\n]*? creature card) with equal or lesser (power|toughness)\b/gm, "$1 with $2 less than or equal to that creature's $2"],
  [/^(When(?:ever)? [^\n,]*?\bcreature [^\n,]*dies, [^\n]*?) with lesser (power|toughness|mana value) than the creature that died\b/gm, "$1 with $2 less than that creature's $2"],
  [/^(When(?:ever)? [^\n,]*?\bcreature [^\n,]*dies, [^\n]*?)\bthe (power|toughness|mana value) of the creature that died\b/gm, "$1that creature's $2"],
  [/\breturn to your hand target ([a-z]+ card) in your graveyard( with lesser mana value)?/g, 'return target $1$2 from your graveyard to your hand'],
  // "If a card was ... this way", however it is said: "is", "at least one", after the instruction.
  [/\bIf (?:an?|at least one|one or more) ([^.,\n]*?\bcard)s? (?:is|are|was|were) (milled|discarded|exiled) this way,/g, 'If a $1 was $2 this way,'],
  [/(^|[.:] )([A-Z~][^.:\n]*?) if (?:an?|at least one) ([^.,\n]*?\bcard) (?:is|was) (milled|discarded|exiled) this way\./gm, '$1If a $3 was $4 this way, $2.'],
  // "If you put an artifact onto the battlefield this way": the one card that was put there.
  [/(\byou may put an? [^.\n]*? card from your hand onto the battlefield\. If )you put (an? [a-z]+) onto the battlefield this way,/gi, "$1it's $2,"],
  [/^(Counter target [^.\n]*\. If )it was a legendary spell,/gm, '$1that spell was legendary,'],
  [/\ball other permanents except for lands and tokens\b/g, 'all other nonland, nontoken permanents'],
  // The object after the place: "return to your hand all creature cards in your graveyard that were put there from the battlefield this turn".
  [/\b([Rr]eturn) to your hand (all [^.]*? in your graveyard that were put there [^.,]*this turn)/g, '$1 $2 to your hand'],
  [/\b([Rr]eturn) to the battlefield( tapped)? (all [^.]*? in your graveyard that were put there [^.,]*this turn)/g, '$1 $3 to the battlefield$2'],
  [/\b([Pp]ut) onto the battlefield( tapped)?( under your control)? (all [^.]*? in all graveyards that were put there [^.,]*this turn)/g, '$1 $4 onto the battlefield$2$3'],
  // CR 712: a card that calls its creature "him" or "her".
  [/\b([Ee]xile) ([^.,]+), then return (?:him|her) to the battlefield transformed under (?:his|her) owner's control/g, "$1 $2, then return it to the battlefield transformed under its owner's control"],
  // CR 701.10b, the shorter way of saying it.
  [/\b([Dd]ouble) its (power and toughness|power|toughness)(?= until)/g, '$1 the $2 of it'],
  [/\b([Dd]ouble) (~|this creature|that creature|equipped creature|enchanted creature|(?:another )?target (?:attacking )?creature)'s (power and toughness|power|toughness)(?= until)/g, '$1 the $3 of $2'],
  // "Whenever an opponent draws a card, they lose 2 life": the one player the event names is "that player", also as whose permanents are counted.
  [new RegExp(ONE_PLAYER + ', (?:if [^,.\\n]*, )?)they (lose|gain|draw|discard|create|mill|sacrifice)(?= (?:a|an|one|two|three|four|five|six|X|that many|that much|\\d+|half)\\b)', 'gm'), '$1that player $2s'],
  [new RegExp(ONE_PLAYER + ', (?:if [^,.\\n]*, )?)they may (?=(?:pay|discard|sacrifice|draw)\\b)', 'gm'), '$1that player may '],
  [new RegExp(ONE_PLAYER + ', (?:if [^,.\\n]*, )?)they get(?= [^.\\n]*(?:counters?\\b|\\{E\\}))', 'gm'), '$1that player gets'],
  [new RegExp(ONE_PLAYER + ', (?:you )?(?:~|this creature|this enchantment|this artifact|it|create|draw|put|that player|you gain)(?:(?!target|opponent|each player|creatures? )[^.\\n])* (?:for each|the number of) [^.,\\n]*?)they control(?!led)\\b', 'gm'), '$1that player controls'],
  [/\+1\/\+1 counters on (him|her)\./g, '+1/+1 counters on it.'],
  [/^(When (?:this creature|this artifact|this enchantment|this permanent|~) enters(?: the battlefield)?), if it was kicked(?=,| with its \{)/gm, '$1, if ~ was kicked'],
  // Two permissions in one sentence.
  [/^You may cast (this card|~) from your graveyard or from exile\./gm, 'You may cast $1 from your graveyard.\nYou may cast $1 from exile.'],
  [/^You may look at the top card of your library any time, and you may /gm, 'You may look at the top card of your library any time.\nYou may '],
  // Without teams "your team" is you (CR 102.4): Commander is played so.
  [/\bif your team controls another (\w+),/g, 'if you control another $1,'],
  [/\bif your team gained life this turn,/g, 'if you gained life this turn,'],
  [/\byour team controls\b/g, 'you control'],
  [/\bYour team may sacrifice any number of creatures\./g, 'You may sacrifice any number of creatures.'],
  [/\bFor each creature sacrificed this way, you add ((?:\{[WUBRGC]\})+)\./g, 'Add $1 for each creature sacrificed this way.'],
  [/\beach player on your team may discard a card, then each player who discarded a card this way draws a card\./g, 'you may discard a card. If you do, draw a card.'],
  // Creature types whose plural is the same word, as what a sentence is about: permanents of that type (CR 109.2).
  [/(^|, |\b[Oo]ther )(Merfolk|Treefolk|Moonfolk|Eldrazi|Kithkin|Samurai|Fish|Nephilim|Kor|Myr|Aetherborn|Kavu|Dauthi|Soltari|Thalakos|Ferengi|Graveborn|Bison|Sheep|Squid|Metathran|Elk|Starfish|Jellyfish|Spacecraft|Spawn|Gith|Aurochs|Astartes|Custodes)( you control)? (?=(?:get|have|gain|are|can't|enter) )/gm, '$1$2 permanents$3 '],
  // A static ability with its condition after "if" (CR 611.3a).
  [/^(This (?:creature|land|artifact|enchantment)|~) (doesn't untap during your untap step|can't be blocked) if (?=[^,.]*\.?$)/gm, '$1 $2 as long as '],
  // The mana in the cost of each of those abilities.
  [/\bThis effect can't reduce the mana in that ability's activation cost to less than one mana\b/g, "This effect can't reduce the mana in that cost to less than one mana"],
  [/\beach creature dealt damage this turn\.$/gm, 'each creature that was dealt damage this turn.'],
  [/\beach nonland permanent that's not historic\b/g, 'each nonland, nonartifact, nonlegendary, non-Saga permanent'],
  [/\b([Ee])xile all opponents' graveyards\b/g, "$1xile each opponent's graveyard"],
  [/^Until end of turn, double target creature's power and it gains ([a-z ]+)\.$/gm, 'Double the power of target creature until end of turn. It gains $1 until end of turn.'],
  // Two instructions, each with the mana it waits for (CR 608.2c).
  [/^You gain X life if (\{[WUBRG]\}) was spent to cast (this spell|~) and X life if (\{[WUBRG]\}) was spent to cast (?:this spell|~)\./gm, 'You gain X life if $1 was spent to cast $2. You gain X life if $3 was spent to cast $2.'],
  [/^(Creatures your opponents control [a-z0-9 /+-]+) if (\{[WUBRG]\}) was spent to cast (this spell|~), and creatures you control ([a-z0-9 /+-]+) if (\{[WUBRG]\}) was spent to cast (?:this spell|~)\./gm, '$1 if $2 was spent to cast $3. Creatures you control $4 if $5 was spent to cast $3.'],
  [/^(Target player can't play lands this turn if \{[WUBRG]\} was spent to cast (?:this spell|~)) and (can't cast creature spells this turn if )/gm, '$1. That player $2'],
  // Two shields said in one breath (CR 615.1).
  [/\b([Pp])revent all (combat )?damage that would be dealt to you and (creatures|permanents) you control this turn\.(?! (?:If|You gain|Whenever|When))/g, '$1revent all $2damage that would be dealt to you this turn. Prevent all $2damage that would be dealt to $3 you control this turn.'],
  [/\b([Pp])revent all (combat )?damage that would be dealt to you and (creatures|permanents) you control this turn by creatures\.$/gm, '$1revent all $2damage that would be dealt to you this turn by creatures. Prevent all $2damage that would be dealt to $3 you control this turn by creatures.'],
  [/^Prevent all (combat )?damage that creatures would deal to players this turn\.$/gm, 'Prevent all $1damage that would be dealt to players this turn by creatures.'],
  [/^Prevent all (combat )?damage that (white|blue|black|red|green) sources and (white|blue|black|red|green) sources would deal this turn\.$/gm, 'Prevent all $1damage that would be dealt this turn by $2 or $3 sources.'],
  // "~ enters tapped and with three charge counters on it", "enters with a counter on ~" (CR 614.1c).
  [/^(This (?:land|creature|artifact|enchantment)|~) enters tapped and with /gm, '$1 enters tapped with '],
  [/^(~ enters with [^.]*?\bcounters? )on ~(?=\.| equal | for )/gm, '$1on it'],
  // Cost changes said in another order (CR 601.2f).
  [/^(White|Blue|Black|Red|Green) spells and (white|blue|black|red|green) spells you cast cost /gm, '$1 or $2 spells you cast cost '],
  [/^Each spell you cast that's (white|blue|black|red|green) or (white|blue|black|red|green) costs /gm, 'Spells you cast that are $1 or $2 cost '],
  [/^Spells you cast that are (white|blue|black|red|green) or (white|blue|black|red|green) cost /gm, '$1 or $2 spells you cast cost '],
  [/^((?:[A-Z][a-z]+ (?:and [a-z]+ )?)?[Ss]pells) (you cast|your opponents cast) with (mana value \d+ or (?:greater|less)) cost /gm, '$1 with $3 $2 cost '],
  [/^Each spell you cast that's an? ([A-Z][a-z]+), ([A-Z][a-z]+), or ([A-Z][a-z]+) costs /gm, '$1, $2, and $3 spells you cast cost '],
  [/^(White|Blue|Black|Red|Green) (creature|enchantment|artifact|instant|sorcery) spells and (white|blue|black|red|green) \2 spells cost /gm, '$1 or $3 $2 spells cost '],
  [/ costs \{1\} less to cast for each card you've drawn this turn\./g, " costs {X} less to cast, where X is the number of cards you've drawn this turn."],
  [/^If your life total is less than your starting life total, (this spell|~) costs \{X\} less to cast, where X is the difference\./gm, '$1 costs {X} less to cast, where X is your starting life total minus your life total.'],
  [/^If (?!it\b)([^\n.,]+), (this spell|~) costs ((?:\{[^}\n]+\})+) less to cast\./gm, '$2 costs $3 less to cast if $1.'],
  [/^As long as (?!it\b)([^\n.,]+), (this spell|~) costs ((?:\{[^}\n]+\})+) less to cast\./gm, '$2 costs $3 less to cast as long as $1.'],
  [/^During your turn, (this spell|~) costs ((?:\{[^}\n]+\})+) less to cast\./gm, '$1 costs $2 less to cast during your turn.'],
  // The spell itself is not among those cast yet as its cost is worked out (CR 601.2f, 601.2i).
  [/ less to cast if you've cast another spell this turn\./g, " less to cast if you've cast a spell this turn."],
  // Nor among them as one looks whether it may be cast (CR 601.3).
  [/^Cast this spell only if you've cast another spell this turn\.$/gm, "Cast this spell only if you've cast a spell this turn."],
  // In one combat a creature attacks or it blocks (CR 508.1d, 509.1c).
  [/^(?:[^\n—.,]+ — )?(This creature|~) attacks or blocks each combat if able\.$/gm, '$1 attacks each combat if able.\n$1 blocks each combat if able.'],
  // Chosen as the instruction is followed, or just before it (CR 608.2d). Never of a target, which is chosen earlier.
  [/^(Destroy all creatures|Creatures) of the creature type of your choice(?=[^\n.]*\.$)(?![^\n]*\btarget)/gm, 'Choose a creature type. $1 of the chosen type'],
  [/^(Return all permanents) of the color of your choice (?=to their owners' hands\.$)/gm, 'Choose a color. $1 of the chosen color '],
  // Frenzy, poisonous and absorb, given or its own (CR 702.68a, 702.70a, 702.64a). A total of damage is prevented once for each.
  [/\b(has|have) frenzy (\d+)\.(?: \([^\n]*\))?$/gm, '$1 "Whenever this creature attacks and isn\'t blocked, it gets +$2/+0 until end of turn."'],
  [/^Frenzy (\d+)(?: \([^\n]*\))?$/gm, "Whenever this creature attacks and isn't blocked, it gets +$1/+0 until end of turn."],
  [/\b(has|have) poisonous 1\.(?: \([^\n]*\))?$/gm, '$1 "Whenever this creature deals combat damage to a player, that player gets a poison counter."'],
  [/\b(has|have) poisonous (\d+)\.(?: \([^\n]*\))?$/gm, '$1 "Whenever this creature deals combat damage to a player, that player gets $2 poison counters."'],
  [/\b(has|have) absorb (\d+)\.(?: \([^\n]*\))?$/gm, '$1 "If a source would deal damage to this creature, prevent $2 of that damage."'],
  // Keywords that are other lines in short: ravenous (CR 702.156a) and offspring (CR 702.175a).
  [/^Ravenous(?: \([^\n]*\))?$/gm, 'This creature enters with X +1/+1 counters on it.\nWhen this creature enters, if X is 5 or more, draw a card.'],
  [/^Offspring ((?:\{[^}\n]+\})+)(?: \([^\n]*\))?$/gm, "As an additional cost to cast this spell, you may pay $1.\nWhen this creature enters, if ~'s additional cost was paid, create a token that's a copy of it, except it's 1/1."],
  // What is asked of X as it enters is asked by an ability of its own (CR 603.4, 107.3m).
  [/^((?:This creature|~) enters with X \+1\/\+1 counters on it\.) If X is (\d+) or more, draw a card when it enters\./gm, '$1\nWhen this creature enters, if X is $2 or more, draw a card.'],
  // "Protection from Vampires, from Werewolves, and from Zombies", "hexproof from artifacts, creatures, and enchantments": one ability for each (CR 702.16g, 702.11f).
  [/\b([Pp]rotection|[Hh]exproof) from ([a-z]+|[A-Z][a-z]+), (?:from )?([a-z]+|[A-Z][a-z]+), and (?:from )?([a-z]+|[A-Z][a-z]+)$/gm, '$1 from $2, $1 from $3, $1 from $4'],
  [/\b([Pp]rotection|[Hh]exproof) from ([A-Z][a-z]+) and from ([A-Z][a-z]+)$/gm, '$1 from $2, $1 from $3'],
  // The same inside a sentence: "has protection from instants and from sorceries".
  [/\b(protection|hexproof) from ([a-z]+s|[A-Z][a-z]+s) and from (?=(?:[a-z]+s|[A-Z][a-z]+s|sorceries)\b)/g, '$1 from $2 and $1 from '],
  // "Has base power and toughness 4/5 until end of turn and gains wither until end of turn": both for the turn (CR 611.2a).
  [/\b((?:has|have) base power and toughness \d+\/\d+) until end of turn and (gains? [a-z ,]+ until end of turn)\b/g, '$1 and $2'],
  // What the permanent itself exiled (CR 607.2a), said of "it" where nothing else could have exiled anything.
  [/^((?![^\n]*\btarget (?:permanent|artifact|enchantment|creature)\b)[^\n]*?\bexiled with )(?:it|this (?:creature|artifact|enchantment|land|permanent))\b/gm, '$1~'],
  [/\beach player returns to the battlefield all cards they own exiled with ~/g, "return all cards exiled with ~ to the battlefield under their owners' control"],
  [/\bput each permanent card exiled with ~ onto the battlefield under the control of that card's owner/g, "return all cards exiled with ~ to the battlefield under their owners' control"],
  [/\beach player returns to their hand all cards they own exiled with ~/g, "return all cards exiled with ~ to their owners' hands"],
  [/\b([Ee]xiles?|[Ll]ook at|[Rr]eveals?) that many cards from the top of (your|their) library\b/g, '$1 the top that many cards of $2 library'],
  [/^(When (?:this creature|~) enters, (?:draw a card|destroy all (?!creatures\.)[^.\n]*)\. If )it was kicked, /gm, '$1~ was kicked, '],
  [/\beach of that player's opponents may /g, 'each other player may '],
  // "A if it has a counter on it. If it doesn't, B": one or the other.
  [/\b([Dd]raw a card if )(?:that creature|it)( has [^.,\n]* counters? on it)\. If it doesn't, /g, '$1it$2. Otherwise, '],
  [/\bgets an additional poison counter\b/g, 'gets a poison counter'],
  [/\bIf the creature had (power|toughness) /g, 'If it had $1 '],
  [/\bput each card exiled with ~ into its owner's hand/g, "return all cards exiled with ~ to their owners' hands"],
  [/\bchoose a card at random exiled with ~ and put (?:that card|it)\b/g, 'put a card exiled with ~ at random'],
  [/\bif there are cards exiled with ~, put them into their (owner's graveyard|owners' graveyards)/g, 'if there are one or more cards exiled with ~, put all cards exiled with ~ into their $1'],
  // ("... one of them", "put them": of the cards, which nothing else in the sentence would say.)
  [/\bif (?:a card is|there are cards) exiled with ~(?![^\n]*\b(?:them|those|it|they)\b)/g, 'if there are one or more cards exiled with ~'],
  [/\bput a card you own exiled with ~ into your hand/g, "return a card you own exiled with ~ to its owner's hand"],
  // Said in a longer way.
  [/\b([Dd])iscard all the cards in your hand\b/g, '$1iscard your hand'],
  [/\bTarget ((?:nonland |noncreature |nonartifact |attacking |tapped )?[a-z]+(?: or [a-z]+)?)'s owner (puts|shuffles) it\b/g, 'The owner of target $1 $2 it'],
  [/\btarget ((?:nonland |noncreature |nonartifact |attacking |tapped )?[a-z]+(?: or [a-z]+)?)'s owner (puts|shuffles) it\b/g, 'the owner of target $1 $2 it'],
  [/(?<=\b[Cc]hoose a color\. [^\n]*) of that color\b/g, ' of the chosen color'],
  // An emblem speaking of itself (CR 114.3).
  [/\b[Tt]his emblem deals\b/g, '~ deals'],
  // Affinity of the spell itself, where no reminder text says what it stands for (CR 702.41a).
  [/^Affinity for ([a-z ]+)s(?: \([^)\n]*\))?$/gm, 'This spell costs {1} less to cast for each $1 you control.'],
  // Affinity (CR 702.41a) of a spell that is still to come.
  [/\b(The next [^\n.]*you cast this turn) has affinity for artifacts\./g, '$1 costs {1} less to cast for each artifact you control.'],
  // Only permanents are dealt excess damage (CR 120.10); of damage to one target creature that is that creature.
  [/\b(excess damage (?:was )?dealt) to a permanent this way\b/g, '$1 this way'],
  [/^([^\n]*damage to target creature\b(?![^\n]*(?:any target|each))[^\n]*?)\b((?:the amount of )?)(excess damage (?:was )?dealt) to (?:that|a) creature this way\b/gm, '$1$3 this way'],
  [/\b([Ee])xile cards from the top of your library equal to ([^.,]+)\. You may play those cards\b/g, '$1xile the top X cards of your library, where X is $2. You may play those cards'],
  // "They" is the player the instruction is about, and the greatest is said of what they control.
  [/\b(Target (?:player|opponent) (?:gains|loses) (?:X life, where X is|life equal to) the (?:number of|greatest (?:power|toughness|mana value) among) [a-z ]+?) they control\./gi, '$1 that player controls.'],
  [/\b(Target (?:player|opponent) (?:gains|loses) (?:X life, where X is|life equal to) the number of cards in) their (hand|graveyard)\./gi, "$1 that player's $2."],
  [/\b(sacrifices an? )(creature|permanent|artifact|enchantment) they control with the greatest (power|toughness|mana value)\./gi, '$1$2 with the greatest $3 among $2s they control.'],
  [/\bexile all opponents' graveyards\b/gi, "exile each opponent's graveyard"],
  // Two things for one while, one of the player and one of permanents, are two instructions.
  [/\bUntil end of turn, your life total can't change, and (permanents you control gain [a-z ]+)\./g, "Your life total can't change this turn. $1 until end of turn."],
  // "They" is the player chosen in the sentence before.
  [/^(Choose target (?:opponent|player)\. [^\n]*?\b(?:permanents|creatures|artifacts|enchantments|lands)) they control\b/gm, '$1 that player controls'],
  // Which of two boosts is chosen as it resolves (CR 608.2d): the one, or if you don't, the other.
  [/^(.*?)([Tt]arget creature(?: [^.:,]*)?) gets ([+-](?:X|\d+)\/[+-](?:X|\d+)) or ([+-](?:X|\d+)\/[+-](?:X|\d+)) until end of turn((?:, where X is [^.]+)?)\.$/gm, "$1You may have $2 get $3 until end of turn$5. Or else, that creature gets $4 until end of turn$5."],
  [/^(.*?)(~|[Tt]his creature) gets ([+-](?:X|\d+)\/[+-](?:X|\d+)) or ([+-](?:X|\d+)\/[+-](?:X|\d+)) until end of turn((?:, where X is [^.]+)?)\.$/gm, "$1You may have $2 get $3 until end of turn$5. Or else, it gets $4 until end of turn$5."],
  // "It" in an activated ability of ~ that speaks of nothing else is ~ (CR 509.1g).
  [/^([^":\n]*: )(?:~|It|This creature) deals (\d+) damage to target creature it's blocking\./gm, '$1~ deals $2 damage to target creature blocked by ~.'],
  [/^([^":\n]*: )(?:~|It|This creature) deals (\d+) damage to target creature that's blocking it\./gm, '$1~ deals $2 damage to target creature blocking ~.'],
  [/\bEach player may draw a card, then each player who drew a card this way gains\b/g, 'Each player may draw a card. Each player who does gains'],
  [/\bartifact creature and\/or Vehicle you control/g, 'artifact creature or Vehicle you control'],
  [/^([A-Z][a-z]+(?: [a-z]+)*) can't attack you or block creatures you control\.$/gm, "$1 can't attack you.\nCreatures you control can't be blocked by $1."],
  [/\b(can't [^.\n]*\bactivate abilities) that aren't mana abilities( or loyalty abilities)?\./g, "$1 unless they're mana abilities$2."],
  // "It" is ~: nothing else is spoken of.
  [/^(Prevent all (?:combat )?damage that would be dealt to )(?:~|this creature) by creatures it's blocking\.$/gim, '$1~ by creatures blocked by ~.'],
  [/^(Prevent all (?:combat )?damage that would be dealt to )(?:~|this creature) by creatures blocking it\.$/gim, '$1~ by creatures blocking ~.'],
  [/^Each ([a-z]+(?: and [a-z]+)?) spell( you cast)?( with toughness greater than its power)? costs (\{\d+\} (?:less|more) to cast)/gm, '$1 spells$2$3 cost $4'],
  // The destination said first.
  [/(?<=^|\u2014 )Return to (the battlefield|your hand|their owners' hands) ((?:target|all) [^.,]+)\.$/gm, 'Return $2 to $1.'],
  [/^Destroy all creatures with power greater than target creature's power\./gm, "Choose target creature. Destroy all creatures with power greater than that creature's power."],
  // CR 614.17a: said of the cards where they are.
  [/^(Creature|(?:Nonland p|P)ermanent|Artifact|Enchantment) cards in graveyards and libraries can't enter(?: the battlefield)?\.$/gm, "$1s can't enter the battlefield from graveyards or libraries."],
  [/^(Creature|(?:Nonland p|P)ermanent|Artifact|Enchantment) cards in graveyards can't enter(?: the battlefield)?\.$/gm, "$1s can't enter the battlefield from graveyards."],
  // CR 511.2: it triggers as that step begins.
  [/^At end of combat, /gm, 'At the end of combat, '],
  // Nothing else was named: "it" is the card.
  [/^(At the end of combat, [^.\n]*\bblocking or blocked by )it\./gm, '$1~.'],
  // Each has it of itself (CR 702.11b-c).
  [/^(During your turn, |As long as [^,.\n]+, )?[Yy]ou and (~|this creature) have hexproof\.$/gm, '$1you have hexproof.\n$1$2 has hexproof.'],
  [/protection from ([a-z]+) and from each color\b/gi, 'protection from $1 and protection from each color'],
  // The target is chosen as the spell is cast or the ability activated, not as the creature dies (CR 601.2c, 603.7c).
  [/\bWhen (target creature[^.,"\n]*?) dies this turn, /g, 'Choose $1. When that creature dies this turn, '],
  // One choice for all of them, made as it resolves (CR 608.2d).
  [/\b([Cc]hoose) ((?:[a-z ]+, )*[a-z ]+,? or (?![a-z ]*(?:random|protection))[a-z ]+)\. ([^.\n"]+? gains?) that ability until end of turn\./g, '$3 your choice of $2 until end of turn.'],
  // The card that was the one thing returned (CR 608.2h).
  [/^((?:Return target [^.\n]*? card [^.\n]*?\.) [^.\n]*?)\bthe (power|toughness|mana value) of the card returned this way\b/gm, "$1that card's $2"],
  [/\b([Tt]his creature) and each creature it's blocking\b/g, '$1 and each creature blocked by $1'],
  [/\b(target creature [^.,"\n]*?)that's attacking you\b/g, '$1attacking you'],
  [/\b(If [^.\n]*?, )you incubate\b/g, '$1incubate'],
  [/protection from (white|blue|black|red|green) and from (white|blue|black|red|green)/gi, 'protection from $1 and protection from $2'],
  // How the spell was cast or what was paid for it, asked after the instruction or in other words (CR 608.2c).
  [/(^|[.] )Also (put [^.\n]*?) (if (?:~|this spell)'s additional cost was paid)\./gm, '$1If ~\'s additional cost was paid, $2.'],
  [/\b(If (?:~|this spell) was cast from a graveyard), also /g, '$1, '],
  [/\bIf it was kicked, (it deals [^.\n]*\binstead\.)/g, 'If this spell was kicked, $1'],
  // The same group of creatures again, or a part of it.
  [/^(Creatures you control )([^.\n]*\. If this spell was kicked, )they (get|gain) /gm, '$1$2creatures you control $3 '],
  [/^(Creatures you control )([^.\n]*\.[ \n](?:Addendum \u2014 )?If you cast this spell during your main phase, put [^.\n]*? on each )of those creatures and they gain /gm, '$1$2creature you control and creatures you control gain '],
  [/\b(gets?) an additional ([+-]\d+\/[+-]\d+) until end of turn\b/g, '$1 $2 until end of turn'],
  // "Choose target creature card with mana value 4 or less. If ..., instead choose target creature card. Return the chosen card ...": the one or the other target (CR 601.2c).
  [/^Choose (target [^.\n]*? card) in your graveyard( with [^.\n]*)?\. (If [^.\n]*?), instead choose (target [^.\n]*? card) in your graveyard\. Return the chosen card ([^.\n]*)\./gm, '$3, return $4 from your graveyard $5. Otherwise, return $1$2 from your graveyard $5.'],
  [/\bsearch your library for a ([a-z ]+ card), (reveal it, put it into your hand, then shuffle)\. (If this spell was kicked), search your library for (two|three) ([a-z ]+ cards) instead of one\./gi, '$3, search your library for $4 $5, reveal them, put them into your hand, then shuffle. Otherwise, search your library for a $1, $2.'],
  [/^Amass ([A-Z][a-z]+) (\d+)\. (If [^.\n]*?), amass \1 (\d+) instead\./gm, '$3, amass $1 $4. Otherwise, amass $1 $2.'],
  // Two targets chosen, one of them made stronger, and then they fight: the first is aimed at, and fights the other (CR 601.2c, 701.14a).
  [/^Choose (target creature you control) and (target creature (?:you don't|an opponent) controls?)\. (If (?!the creature)[^.\n]*?), the creature you control ([^.\n]*)\. Then those creatures fight each other\./gm, 'Choose $1. $3, it $4. It fights $2.'],
  [/^Choose (target creature you control) and (target creature (?:you don't|an opponent) controls?)\. (If )the creature you control ([^.,\n]*, [^.\n]*)\. Then those creatures fight each other\./gm, 'Choose $1. $3it $4. It fights $2.'],
  [/^Choose (target creature you control) and (target creature (?:you don't|an opponent) controls?)\. Put (an? [^ \n]+ counter) on the creature you control (if [^.\n]*)\. Then those creatures fight each other\./gm, (_line, a, b, put, cond = '') => 'Choose ' + a + '. ' + cap(cond) + ', put ' + put + ' on it. It fights ' + b + '.'],
  [/^Choose (target creature you control) and (target creature (?:you don't|an opponent) controls?)\. The creature you control ([^.\n]*?) (if it's [^.\n]*)\. Then those creatures fight each other\./gm, (_line, a, b, does, cond = '') => 'Choose ' + a + '. ' + cap(cond) + ', it ' + does + '. It fights ' + b + '.'],
  [/^(Target creature you control) fights (target creature an opponent controls)\. If the creature an opponent controls (would die this turn, exile it instead)\./gm, 'Choose $2. If it $3. Target creature you control fights it.'],
  [/^(Put a \+1\/\+1 counter on target creature you control), then it (fights target creature you don't control)\.(?: \([^)\n]*\))?\n(?:Adamant \u2014 )?(If [^.\n]*?), the creature you control ([^.\n]*)\./gm, '$1. $3, it $4. It $2.'],
  [/^(Target creature you control deals damage equal to )(its power to target creature an opponent controls)\. (If [^.\n]*?), the creature you control deals twice that much damage instead\./gm, '$3, target creature you control deals damage equal to twice $2. Otherwise, target creature you control deals damage equal to $2.'],
  [/^(Choose (target creature you control) and (target creature an opponent controls)\.)\n(?:Delirium \u2014 )?(If [^.\n]*?), (put [^.\n]*?) on the creature you control\.\nThe creature you control deals damage equal to its power to the creature an opponent controls\./gm, 'Choose $2. $4, $5 on it. It deals damage equal to its power to $3.'],
  // The players who are opponents of a permanent's controller.
  [/\beach opponent of its controller\b/g, "each of its controller's opponents"],
  // What a thing is or has for as long as a counter is on it, said as something it becomes or gains for that long (CR 611.2b).
  [/\b(For as long as )(?:that (?:creature|land|permanent)|it) has (an? [\w-]+ counter on it, )(?:that (?:creature|land|permanent) is|it(?:'s| is)) (?!goaded)/g, '$1it has $2it becomes '],
  [/\b(For as long as )(?:that (?:creature|land|permanent)|it) has (an? [\w-]+ counter on it, )(?:that (?:creature|land|permanent)|it) has /g, '$1it has $2it gains '],
  [/\b(That (?:creature|land|permanent) is|It's) (an? [^.\n"]*? for as long as it has an? [\w-]+ counter on it\.)/g, (_all, said, rest = '') => (said === "It's" ? 'It' : said.slice(0, -3)) + ' becomes ' + rest],
  [/\b([Tt]hat (?:creature|land|permanent)|[Ii]t) has ((?!base )[^.\n"]*? for as long as it has an? [\w-]+ counter on it\.)/g, '$1 gains $2'],
  [/\b([Tt]hat (?:creature|land|permanent)|[Ii]t) (has base power and toughness \d+\/\d+ and )has ([^.\n"]*? for as long as it has an? [\w-]+ counter on it\.)/g, '$1 $2gains $3'],
  // One search or the other, by how the spell was cast (CR 608.2c): "If ..., instead search ... . Reveal those cards, ...".
  [/^Search your library for (an? [^.,\n]*? card)\. [Ii]f ([^.\n]*?), instead search your library for ([^.\n]*)\. Reveal (?:those cards|that card), put (?:them|it) into your hand, then shuffle\./gm, (_all, a, cond, b = '') =>
    'If ' + cond + ', search your library for ' + b + ', reveal ' + (/ and an? /.test(b) ? 'them, put them' : 'it, put it') + ' into your hand, then shuffle. Otherwise, search your library for ' + a + ', reveal it, put it into your hand, then shuffle.'],
  [/^(Search your library for )(an? [^.,\n]*? card), reveal it, and put it into your hand\. (If [^.\n]*?), put that card onto the battlefield instead\. Then shuffle\./gm, '$3, search your library for $2, put it onto the battlefield, then shuffle. Otherwise, search your library for $2, reveal it, put it into your hand, then shuffle.'],
  [/^Search your library for up to two ([^.\n]*? cards), reveal those cards, and put one onto the battlefield tapped and the rest into your hand\. Then shuffle\.\n(?:Spell mastery \u2014 )?(If [^.\n]*?), search your library for up to three \1 instead of two\./gm,
    '$2, search your library for up to three $1, reveal those cards, and put one onto the battlefield tapped and the rest into your hand, then shuffle. Otherwise, search your library for up to two $1, reveal those cards, and put one onto the battlefield tapped and the rest into your hand, then shuffle.'],
  [/\bThat player may search their library for that many (basic land cards), put those cards onto the battlefield tapped, then shuffle\./g, 'That player may search their library for up to X $1, where X is the number of creatures exiled this way, put those cards onto the battlefield tapped, then shuffle.'],
  [/\b(Each player may search their library for up to X basic land cards) and put them onto the battlefield( tapped)?\. Then each player who searched their library this way shuffles\./g, '$1, put them onto the battlefield$2, then shuffle.'],
  [/\bland cards that each have a basic land type\b/g, 'land cards with a basic land type'],
  [/\b(for up to X [a-z]+ cards) with different names that each have (mana value X)\b/g, '$1 with $2 with different names'],
  [/\b(an? (?:basic|legendary|snow)?[a-z ]*? card) that isn't a creature\b/g, (_all, c = '') => c.replace(/^(an?) (basic|legendary|snow)? ?/, (_x: string, _y: string, s?: string) => 'a ' + (s ? s + ' ' : '') + 'noncreature ')],
  [/^(Search your library for (?:an? [^.,\n]*? card)) and reveal that card\. Put it into your hand, then discard/gm, '$1, reveal it, put it into your hand, then discard'],
  [/(: Search your library for (?:an? [^.,\n]*? card)) and reveal that card\. Put it into your hand, then discard/g, '$1, reveal it, put it into your hand, then discard'],
  [/\bChoose two target players\. Each of them searches their library for (an? [^.,\n]*?card), then shuffles and puts that card on top\./g, 'Two target players each search their library for $1, then shuffle and put that card on top.'],
  // The colors among the very creatures that grow.
  [/\b((?:[A-Z][a-z]+ )?[Cc]reatures you control) (get \+X\/\+X until end of turn, where X is the number of colors among) those creatures\b/g, (_all, who = '', rest) => who + ' ' + rest + ' ' + who.charAt(0) + who.slice(1)],
  // X is known as the ability is activated, for the targets (CR 601.2c, 602.2b).
  [/^([^\n]*\bup to X target [^.\n]*, where X is [^.\n]*?) as you activate this ability\b/gim, '$1'],
  // "A number of ... equal to that result" as an X (CR 706.2).
  [/\bsearch your library for a number of (basic land cards) equal to (the other result|that result), put them/g, 'search your library for up to X $1, where X is $2, put them'],
  [/\bReturn (a creature card) from your graveyard to the battlefield with a number of \+1\/\+1 counters on it equal to that result\. Then each opponent loses X life and you gain X life, where X is the other result\./g, 'Return $1 from your graveyard to the battlefield. It enters with X additional +1/+1 counters on it, where X is that result. Each opponent loses X life and you gain X life, where X is the other result.'],
  [/\bscry a number of cards equal to the result\b/gi, 'scry X, where X is the result'],
  // "Create two of those tokens" in a row of a results table: what the row before it creates (CR 706.3).
  [/(\| )Create a (\d+\/\d+ [^.|\n]*? creature) token( with [^.|\n]*)?\.(\n[^|\n]*\| )Create (two|three) of those tokens\.(?:(\n[^|\n]*\| )Create (two|three) of those tokens\.)?/g, (_all, bar = '', what, more = '', next, n, last, m) =>
    bar + 'Create a ' + what + ' token' + more + '.' + next + 'Create ' + n + ' ' + what + ' tokens' + more + '.' + (last === undefined ? '' : last + 'Create ' + m + ' ' + what + ' tokens' + more + '.')],
  // Said shorter than elsewhere (CR 608.2c).
  [/\b(Return target spell or [a-z ]*permanent(?: an opponent controls| you don't control)? to its owner's hand)\. You may cast (a|an instant or sorcery) spell with equal or lesser mana value from\b/g, '$1. You may cast $2 spell with mana value less than or equal to its mana value from'],
  [/\b(Counter target (?:[a-z]+ )?spell)\. You may cast (a|an instant or sorcery) spell with equal or lesser mana value from\b/g, "$1. You may cast $2 spell with mana value less than or equal to that spell's mana value from"],
  [/\bChoose up to one creature\. Destroy the rest\./g, 'Choose up to one creature. Destroy all other creatures.'],
  [/\b(You may (?:sacrifice|discard|pay|exile) [^.\n]*\. If you do, [^.\n]*\.) Otherwise, /g, "$1 If you don't, "],
  [/\b(Amass [A-Z][a-z]+ [\dX]+), then the Army you amassed deals damage\b/g, '$1, then it deals damage'],
  [/\bScry X, where X is ([^.,\n]+), then draw ([a-z]+ cards)\./g, 'Scry X, then draw $2, where X is $1.'],
  [/\b([Tt]arget creature you control|[Tt]hat creature) explores, then it explores again\b/g, '$1 explores, then that creature explores'],
  [/\bUntap and goad (that creature|it)\./g, 'Untap $1. Goad $1.'],
  [/\bEach creature gets twice -X\/-X until end of turn\./g, 'Each creature gets -X/-X until end of turn. Each creature gets -X/-X until end of turn.'],
  [/\b([Cc]hoose target spell), then flip a coin\. /g, '$1. Flip a coin. '],
  [/\bPrevent all damage that black and\/or red sources would deal to (creatures you control) this turn\b/g, 'Prevent all damage that would be dealt to $1 this turn by black or red sources'],
  [/\b(Prevent all combat damage that would be dealt this turn by creatures) other than ([A-Z][a-z]+) and ([A-Z][a-z]+)\b/g, "$1 that aren't $2 or $3"],
  [/\b([Tt]arget opponent) exiles a creature they control and their graveyard\./g, "$1 exiles a creature they control. Exile all cards from that player's graveyard."],
  // Only of what the sentence begins with: inside "whenever" or "if you do" a sentence of its own would be read outside of it.
  [/(^|\n|[.:] |• )((?:[Tt]arget creature|[Ee]ach creature you control) (?:gets|gains) [^.,]* until end of turn) and must be blocked this turn if able\./g, '$1$2. It must be blocked this turn if able.'],
  [/\bdeals damage to that (artifact|enchantment|creature|land|permanent)'s controller equal to (?:the|that) \1's mana value\b/g, "deals damage equal to that $1's mana value to its controller"],
  [/\bcards with a cycling ability\b/g, 'cards with cycling'],
  [/\b([Yy]ou gain) three times X life\./g, '$1 X life. You gain X life. You gain X life.'],
  [/\b(deals [a-zX\d]+ damage to) each other player\. (You gain life equal to the damage dealt this way)\./g, '$1 each opponent. $2.'],
  // Afterlife 1 is the ability it stands for (CR 702.135a).
  [/\b(Creatures you control gain) afterlife 1 until end of turn\b/g, '$1 "When this creature dies, create a 1/1 white and black Spirit creature token with flying" until end of turn'],
  [/\bChoose (up to two target creatures you don't control)\. For each of those creatures, create a token that's a copy of that creature\./g, "For each of $1, create a token that's a copy of that creature."],
  // An effect with no end said lasts as long as the thing is there (CR 611.2a).
  // "It" and "those tokens" only where the line names such a thing before.
  [/((?<=\b(?:creature|artifact|permanent|token)s?\b[^\n]*)[.] (?=It |That |Those )|(?:^|[.] )(?=Creatures ))(It|That creature|That artifact|Those tokens|Creatures you control) (gains?) (haste|indestructible|flying|trample|hexproof|lifelink|vigilance|menace|deathtouch)\.(?= |$)/gm, '$1$2 $3 $4 for the rest of the game.'],
  // What a token has, said in a sentence of its own (CR 111.3).
  [/\b([Cc]reate [^.\n"]*? tokens?)(?: (with [^.\n"]*))?\. (?:It has|They have) (?=")/g, (_all: string, made: string, also: string | undefined) => made + (also ? ' ' + also + ' and ' : ' with ')],
  // "..., create three Spawn tokens with "...". Otherwise, create one of those tokens."
  [/\b(create )(?:two|three|four) ([^."\n]*? token)s( with "[^"\n]*")?(\.?) Otherwise, create one of those tokens\./g, (all: string, make: string, token: string, has: string | undefined) => all.replace(/create one of those tokens\.$/, make + (/^(?:[aeiou]|8|11|18)/i.test(token) ? 'an ' : 'a ') + token + (has ?? '') + (has ? '' : '.'))],
  // "Exile all artifacts, creatures, and lands from the battlefield, all cards from all graveyards, and all cards from all hands."
  [/\bExile (all [^.\n"]*?) from the battlefield, all cards from all graveyards, and all cards from all hands\./g, 'Exile $1. Exile all graveyards. Exile all hands.'],
  // "For each card discarded this way, creatures you control get +1/+0 until end of turn": how often, said first.
  [/\bFor each ([a-z ]+ this way), (?:creatures you control get) (\+\d+\/\+\d+) until end of turn\./g, 'Creatures you control get $2 until end of turn for each $1.'],
  // A mana ability is never a target (CR 605.3b).
  [/\b([Cc]ounter target spell) or ability(?= unless |\.)/g, '$1, activated ability, or triggered ability'],
  // "Each opponent may search their library ... Then each player who searched their library this way shuffles."
  [/\b(Each (?:opponent|player|other player) may search their library for [^.\n"]+?),? and put (it|that card) (onto the battlefield(?: tapped)?|into their hand)\. Then each player who searched their library this way shuffles\./gi, '$1, put $2 $3, then shuffle.'],
  [/\b(Search target (?:opponent|player)'s library for [^.\n"]+)\. Put that card (onto the battlefield[^.\n"]*)\. (?=Then that player shuffles\.)/g, '$1 and put that card $2. '],
  // What is counted of the card alone may wait for the shuffle.
  [/\b(Search target (?:opponent|player)'s library for a card and exile it\.) (You gain life equal to its mana value\.) Then that player shuffles\./g, '$1 Then that player shuffles. $2'],
  [/\bUnless any player pays (\{[^.,\n"]+\}), (\w)/g, (_all: string, cost: string, next: string) => 'Any player may pay ' + cost + '. If no one does, ' + next],
  [/\bPut (one|two|three|X) cards? from among them into your hand\b/g, 'Put $1 of them into your hand'],
  [/\bhas base power and toughness (\d+\/\d+), gains ([a-z ]+), and is an? ([A-Z][a-z]+)\./g, 'becomes a $3 with base power and toughness $1 and gains $2.'],
  [/\b([Tt]arget (?:creature|permanent)[^.\n"]*?) can't be the target of spells or abilities your opponents control this turn\./g, '$1 gains "This permanent can\'t be the target of spells or abilities your opponents control" until end of turn.'],
  [/\bThen that creature gets (\+\d+\/\+\d+) until end of turn and fights (?=(?:up to one )?target )/g, 'That creature gets $1 until end of turn. It fights '],
  [/\bbecomes (white|blue|black|red|green) and gets (\+\d+\/\+\d+) until end of turn\./g, 'gets $2 until end of turn. It becomes $1 until end of turn.'],
  [/\bexcept those creatures aren't legendary\b/g, "except it isn't legendary"],
  [/\bEach creature you control other than the chosen creature becomes a copy of that creature\b/g, 'Each other creature you control becomes a copy of it'],
  [/\b([Ee]ach player returns all )(white|blue|black|red|green) and all (white|blue|black|red|green) creature cards /g, '$1$2 or $3 creature cards '],
  [/\bLook at twice X cards from the top of your library\./g, 'Look at the top twice X cards of your library.'],
  // Two things said of the spell and its damage at once (CR 101.2, 615.12).
  [/^([^\n]*\bdeals? [^\n]*\bdamage\b[^\n]*\.)\n(?:[A-Z][a-z ]+ — )?(If [^,\n]+), this spell can't be countered and the damage can't be prevented\.$/gm, "$1 $2, the damage can't be prevented.\n$2, this spell can't be countered."],
  // Three rules in one sentence, the one without a word of its creature in the middle.
  [/^([^\n,."]+?) attacks each combat if able, can't be sacrificed, and can't attack its owner\.$/gm, "$1 attacks each combat if able and can't attack its owner.\n$1 can't be sacrificed."],
  // Who blocks, said of the player: a rule about their creatures all the same (CR 509.1b).
  [/^Your opponents can't block with creatures with (even|odd) mana values\./gm, "Creatures your opponents control with an $1 mana value can't block."],
  [/^Counters can't be put on ([a-z]+s(?:, [a-z]+s)*), or ([a-z]+s)\.$/gm, (_all: string, first: string, last: string) => cap(first) + ', and ' + last + " can't have counters put on them."],
  // Two protections in one line, of any two kinds (CR 702.16g).
  [/^Protection from ([^\n,."]+?) and from ([^\n,."]+)$/gm, 'Protection from $1\nProtection from $2'],
  [/^(.*?)[Ee]nchanted creature gets ([+-]\d+\/[+-]\d+) or ([+-]\d+\/[+-]\d+) until end of turn\.$/gm, "$1You may have enchanted creature get $2 until end of turn. Or else, enchanted creature gets $3 until end of turn."],
  [/\b([Ee])xile all the cards from your hand\b/g, '$1xile all cards from your hand'],
  [/\byou may play cards exiled this way\b/g, 'you may play the cards exiled this way'],
  [/\b(If you control [^\n,."]+), each opponent also discards\b/g, '$1, each opponent discards'],
  // One size change for two, with an amount that is counted.
  [/^(?:~|This creature) and enchanted creature each get (\+X\/\+X, where X is [^\n.]+)\.$/gm, '~ gets $1.\nEnchanted creature gets $1.'],
  [/\b2ˣ cards\b/g, 'two to the power of X cards'],
  [/\bPut a ([a-z+/0-9]+) counter or a ([a-z+/0-9]+) counter on it\b/g, 'Put your choice of a $1 counter or a $2 counter on it'],
  [/\b(a|an) ([A-Z]?[a-z]+) card and another card rather than pay\b/g, '$1 $2 card and discard a card rather than pay'],
  [/, then draw (?:another|a) card if (the sacrificed permanent was [^\n,."]+)\./g, '. If $1, draw a card.'],
  [/\bexile ~ and (each [^\n.,"]+? your opponents control)\b/g, 'exile ~, then exile $1'],
  [/\bPut a land card from their graveyard onto\b/g, "Put a land card from that player's graveyard onto"],
  [/\bUntap all ([a-z ]+?) you control and all \1 target opponent controls\./g, 'Untap all $1 you control. Untap all $1 target opponent controls.'],
  [/\bopponent who has more cards in their hand than you\b/g, 'opponent who has more cards in hand than you'],
  [/\b(Each (?:player|opponent)) chooses (an? [a-z]+(?:, an? [a-z]+)*, and an? [a-z]+) from among the ([a-z ]*permanents) they control, then sacrifices the rest\b/g, '$1 chooses from among the $3 they control $2, then sacrifices the rest'],
  // Living metal (CR 702.161a).
  [/^Living metal(?: \([^)\n]*\))?$/gm, 'During your turn, ~ is a creature in addition to its other types.'],
  // The modes of "choose up to five {P} worth of modes" (CR 107.18, 700.2i): each line of them is a mode.
  [/^(?=(?:\{P\})+ — )/gm, '• '],
  // One of two kinds is chosen as it is carried out, and goes.
  [/\bChoose (artifact|creature|enchantment|land|planeswalker)s? or (artifact|creature|enchantment|land|planeswalker)s?\. Destroy all permanents of the chosen type\./g, 'Destroy all $1s or all $2s.'],
  // One choice, a payment and a type of five, as they are read on their own.
  [/^As (~|[^\n]+?) enters, choose a basic land type\. Then you may pay (\d+) life\. If you don't, it enters tapped\.\n(~|[^\n]+?) is the chosen type\.$/gm, "As $1 enters, you may pay $2 life. If you don't, it enters tapped.\nAs $1 enters, choose Plains, Island, Swamp, Mountain, or Forest.\nPlains — $3 is a Plains.\nIsland — $3 is an Island.\nSwamp — $3 is a Swamp.\nMountain — $3 is a Mountain.\nForest — $3 is a Forest."],
  [/^(As (?:~|[^\n]+?) enters, choose a creature type\.) (?=(?:~|This [a-z]+) enters with [^\n]* of the chosen type\.$)/gm, '$1\n'],
  [/\bpay the mana cost for a spell you cast with mana value X or less, where X is ([^.\n]+)\./g, 'pay the mana cost for a spell with mana value less than or equal to $1.'],
  // "Exile them again": there is nothing else they could be.
  [/\bexile them again\b/g, 'exile them'],
  // There is one Ring-bearer of each player (CR 701.54a).
  [/\byour Ring-bearer's power\b/g, 'the greatest power among Ring-bearers you control'],
  [/\b(Exile the top [a-z]+ cards of your library\. Put all (?:[a-z]+ )?cards) from among them onto the battlefield\.$/gm, '$1 exiled this way onto the battlefield.'],
  ...PLAYED_WORDS,
];

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * "As long as a creature card with flying is in a graveyard, ~ has flying. The same is true for fear, first strike,
 * and haste": the sentence said again of each keyword (CR 611.3a), on lines of their own.
 */
function sameForEach(text: string): string {
  return text.replace(/^([^\n."]*\bflying\b[^\n."]*\.) The same is true for ((?:[a-z ]+, )+and [a-z ]+)\.$/gm, (_line, first: string, list: string) =>
    [first, ...list.split(/, (?:and )?/).map((kw) => first.replace(/\bflying\b/g, kw.trim()))].join('\n'));
}

/** The text with "~" where the card says "this creature" or its own name, whole or up to the comma (CR 201.5); not where a name is what is meant ("named ...", "Ember's Coil"). */
export function selfSaid(card: Pick<Card, 'name' | 'text'>): string {
  const short = card.name.split(',')[0] as string;
  return thisSaid([card.name, short].reduce((t, name) => {
    if (name.length < 3 || !/^[A-Z]/.test(name)) return t;
    const own = new RegExp('(?<![\\w-]|\\b[Nn]amed (?:[A-Z][\\w\'-]* of )?|\\b[Cc]reate )' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "(?![\\w-]|'s [A-Z]| [A-Z])", 'g');
    return t.replace(own, '~');
  }, card.text));
}

/** The text of a card in the words the reader knows; the text itself when it says nothing of the kind. */
export function inKnownWords(card: Card): string {
  const text = writtenOut(paidModeKeywords(card.text), card);
  return [...SAME_SWEEP, ...SAME_AS, ...SAME_TAIL, ...SAME_AS_TOO, ...SAME_RARE, ...SAME_SPELLS, ...SAME_FEW, ...SAME_WHOLE, ...SAME_LOYAL, ...SAME_EFFECTS, ...SAME_MOST, ...SAME_LINKS].reduce((t, [from, to]) => (typeof to === 'string' ? t.replace(from, to) : t.replace(from, to)), sameForEach(text));
}
