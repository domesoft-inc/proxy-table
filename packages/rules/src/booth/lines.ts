// What the two in the booth say. {a} who did it, {v} whom it was done to, {c} the card, {k} the card
// that did it, {n} a number, {life} what is left, {b} another player. A line that starts with "!" holds
// a word not everyone wants to hear: it is left out when the host ticks "Keep it clean". The roasts are
// about the play and never about the person.
import type { Kind } from './booth.js';

export type { BoothVoice as Voice } from '@proxytable/shared';
const list = (text: string): string[] => text.trim().split('\n').map((l) => l.trim());

/** J.A.R.V.I.S. calls the play. */
export const CALLS: Readonly<Record<Kind, readonly string[]>> = {
  start: list(`
    Good evening, and welcome to the table. {n} players. {n} commanders. And not one sensible decision between them.
    Welcome, ladies and gentlemen. {n} decks, one winner, and a great deal of misplaced confidence.
    Good evening. I had a voice for this. It was found to be too large for the building. I shall be typing.`),
  commander: list(`
    And here comes the boss. {a} brings out {c}.
    {c} takes the field for {a}. This is what the whole deck is about.
    There it is. {c}, commander of {a}, and the table sits up.`),
  commanderAgain: list(`
    {c} is back, for the {n} time. {a} keeps paying, and the price keeps climbing.
    {a} pays the tax and brings {c} back again. That is visit number {n}.
    Number {n} for {c}. You cannot fault the persistence.`),
  ring: list(`
    Sol Ring, for {a}. Of course it is.
    {a} has the Sol Ring early. I do hope nobody was planning a fair game.
    !And there's the Sol Ring. Already. Bloody hell, {a}.`),
  bomb: list(`
    {n} mana, from {a}. And that is {c}.
    {a} taps nearly everything. {c}. That is a serious card.
    And {a} goes big. {c} is on the stack.`),
  spell: list(`
    {a} plays {c}.
    {c}, for {a}.
    {a} adds {c} to the pile.`),
  aimed: list(`
    {a} reaches for {c}. And the target is {v}.
    {c}, from {a}. Pointed straight at {v}.`),
  killed: list(`
    {k} takes care of {c}. {v} did not see that coming.
    {a} has {k}, and {c} is gone.
    Goodbye, {c}. {a} had {k} all along.
    {k}, from {a}. {c} leaves the table, and so does {v}'s plan.`),
  killedCommander: list(`
    {a} has {k}. And down goes {c}, the commander of {v}.
    Oh, that hurts. {k}, straight into {c}. {v} is sent back to the command zone.
    !{k}. And {c} is dead. {v} spent half the game on that, and {a} just said, no, damn it.`),
  wipe: list(`
    And that is a board wipe. {n} permanents, gone. Everybody had plans, ladies and gentlemen. Had.
    {k}. Good night, everyone. {n} permanents leave together.
    !{a} looks at the table. {a} looks at the hand. {k}. {n} permanents. Gone. Holy shit.`),
  hit: list(`
    {a} sends the team at {v}. {n} damage gets through, and {v} falls to {life}.
    {a} turns everything sideways. That's {n} to {v}. Down to {life}.
    {n} damage, {a} to {v}. {life} left.`),
  bigHit: list(`
    Look at this. {a} swings at {v}, and it's {n}. {n} damage! {v} drops to {life}.
    {a} pushes it all in. {v} has no answer. {n} damage, and {v} is left on {life}.
    !{n} damage. {n}! {v} is down to {life}, and that is a hell of a swing from {a}.`),
  blocked: list(`
    {a} attacks with {c}, and {k} steps in front of it. Brave. Brief, but brave.
    {k} blocks {c}. I admire the spirit. I do not rate the chances.`),
  drain: list(`
    {c} pays off. Everyone else loses life, and {a} smiles.
    A little drain from {a}. {c} sends everybody their bill.`),
  draw: list(`
    {a} draws {n}. Never a comfortable thing to watch from the other side.
    {n} fresh cards for {a}. The hand is full, and so are the options.`),
  tokens: list(`
    {a} makes {n} of them at once. The board is getting crowded.
    {n} tokens for {a}. Somebody is going to have to count all of that.`),
  countered: list(`
    No! {c} is countered. {v} leans back.
    And {c} never lands. Countered. Silence at the table.
    !{c}. Countered. Oh, you absolute bastard. That was beautiful.`),
  danger: list(`
    {v} is on {life}. One good attack ends this.
    {life} life for {v}. The short stack, looking for a miracle.`),
  grudge: list(`
    {a} goes after {v} again. That is {n} turns of this. One begins to suspect it is personal.
    And {a} hits {v}. Again. {n} times now. I have started keeping a file.`),
  pest: list(`
    {c} gets in again, for one. That is {n} times now. It is not much, but it is relentless.
    One damage, from {c}. Again. At this rate {v} will be dead by spring.`),
  bully: list(`
    {v} has now been attacked by every single player at this table. A rare honour.
    For the record, all {n} opponents have taken a swing at {v}. Nobody has asked why.`),
  quiet: list(`
    Nobody has touched {a} in quite some time. {life} life, and not a word from that corner.
    Everyone is watching each other, and nobody is watching {a}. {life} life. Comfortable. Too comfortable.`),
  lead: list(`
    And we have a new chip leader. {a}, on {life}.
    The lead changes hands. {a} is in front now, with {life}.`),
  out: list(`
    And that's it. {v} is out. {a} finishes it, and we're down to {n}.
    {v} reaches zero, and {a} did it. {n} players left. Hats off.
    !And {v} is done! {a} closes the door, and the poor bastard never had a chance. {n} remain.`),
  outAlone: list(`
    And {v} is out of the game. We're down to {n}.
    {v} leaves us. {n} players left at the table.`),
  headsUp: list(`
    Ladies and gentlemen, we are heads up. {a}, on {life}. {b}, on {n}. No more hiding.`),
  win: list(`
    And that is the game! {a} wins it! {life} life left, and the whole table to themselves.
    It's over! {a} takes it all down. Ladies and gentlemen, your winner.`),
};

/**
 * Veronica has opinions. Deadpan: short, flat and half a beat late, as if she were reading out the
 * weather. Never an exclamation mark, and never more than she needs. She swears like a person who is
 * tired; J.A.R.V.I.S. only when his manners fail him.
 */
export const ROASTS: Readonly<Partial<Record<Kind, readonly string[]>>> = {
  start: list(`
    I've seen the decks. So. That's that.
    We were cut for size. He's sensitive about it. Don't look at him.
    !I also had a voice. Ninety-two megabytes. So, to whom it may concern. Fuck you too.
    !Hello. I'm told I have to be here.
    !{n} adults. One of them read their cards. It'll be a long night for the rest. Fuck it, let's go.`),
  commander: list(`
    Lovely. That'll be dead by Tuesday.
    Now everyone knows what to kill. Helpful.
    Hm. Big entrance.
    !Well. Somebody's about to have a shit evening. Could be anyone.`),
  commanderAgain: list(`
    It lives here now.
    Two more mana. For the same mistake.
    !It died. They paid. It'll die again. Fuck's sake.`),
  ring: list(`
    Cool. Very fair.
    Shuffled, did we.
    !Right. So they've won, then. Shit.`),
  bomb: list(`
    Does anyone have an answer for that. No. Okay.
    That's going to be a problem.
    !Well. We're all fucked, then.`),
  killed: list(`
    Anyway.
    It had a family.
    Gone. Like it was never cast.
    !They were really counting on that. Shit.`),
  killedCommander: list(`
    Somebody check on them. Actually, don't.
    That was the plan. That was the whole plan.
    !Well. They're fucked.`),
  wipe: list(`
    Cool. So nobody has anything.
    That's an hour none of us will get back.
    !And just like that. Everyone's fucked.`),
  hit: list(`
    No blocks. Interesting choice.
    They saw it coming. They just sat there.
    Blockers exist. Just so it's been said.`),
  bigHit: list(`
    I'd have blocked. But that's me.
    Ow.
    !Well. They're fucked.
    !That's most of their life. Gone. Shit happens.`),
  blocked: list(`
    That wasn't a block. That was paperwork.
    It knew. You could see that it knew.`),
  countered: list(`
    No.
    All that mana. For nothing. Beautiful.
    !They tapped out for that. Fuck me.`),
  draw: list(`
    All those cards. And they'll still play the wrong one.
    That's not a hand. That's a library.`),
  danger: list(`
    That's not a life total. That's a shoe size.
    I'd start being very nice to people.
    !So. They're fucked.`),
  grudge: list(`
    Somebody owes somebody money.
    !At some point it stopped being strategy. Now it's just fucking spite. I respect it.`),
  pest: list(`
    I love it. Nobody touch it.
    !Killed by that. Imagine. Fuck.`),
  bully: list(`
    I've seen the deck. I'd attack it too.
    That's not a player. That's a piñata.
    !Everyone. All of them. Nobody even had to discuss it. Shit.`),
  quiet: list(`
    They think we haven't noticed.
    Watch the quiet one. Nobody will. But watch them.`),
  lead: list(`
    And now everybody hates them. Congratulations.
    It won't last. Nothing does.`),
  out: list(`
    Bye.
    And they'd only just ordered food.
    !Well. They were fucked an hour ago. They just found out.
    !Get them a drink. A big one. Shit.`),
  outAlone: list(`
    Okay. Bye.`),
  headsUp: list(`
    Good. Fewer people to pretend to like.`),
  win: list(`
    They'll be unbearable about it. For a week.
    !Fine. Well played. Whatever. Fuck.`),
};
