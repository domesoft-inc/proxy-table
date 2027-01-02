// What the two in the booth say. How a line is written:
//   {a} who did it, {v} whom it was done to, {c} the card, {k} the card that did it, {n} a number,
//   {life} what is left, {b} another player, {owed} a card {v} took from {a} earlier in the game;
//   [one|another|a third] one of these, a different one each time;
//   ! in front: holds a word not everyone wants to hear, left out when the host ticks "Keep it clean";
//   ?word in front (after the !): only when it is so (Story in story.ts says what there is).
//
// The voices are recordings (docs/BOOTH.md), and nobody recorded your name: a sentence with a player or
// a card in it is read, not heard. So every line has a sentence without one, and makes sense when only
// those are heard. The roasts are about the play and never about the person.
import type { Kind } from './booth.js';

export type { BoothVoice as Voice } from '@proxytable/shared';
const list = (text: string): string[] => text.trim().split('\n').map((l) => l.trim());

/** J.A.R.V.I.S. calls the play. */
export const CALLS: Readonly<Record<Kind, readonly string[]>> = {
  start: list(`
    Good evening, and welcome to the table. {n} players. {n} commanders. [And not one sensible decision between them.|What could possibly go wrong.|I have read the decks. I have concerns.]
    Welcome, ladies and gentlemen. {n} decks, one winner, and a great deal of misplaced confidence.
    Good evening. I have been given my voice back. [I intend to use it.|The table may come to regret that.|I shall try not to enjoy it.]
    Good evening, everyone. The cards are shuffled. The snacks are open. [Somebody here is about to make an enemy.|Friendship is suspended until further notice.]
    Ladies and gentlemen, take your seats. [Tonight we find out who has been practising.|Nobody here is as innocent as they look.] Let us begin.
    Welcome back to the table. {n} players, and every one of them thinks they are the good guy.
    And we are live. [I do hope somebody brought an answer.|Keep your friends close, and your blockers closer.|May the best deck win. Or the luckiest. Usually the luckiest.]`),
  commander: list(`
    And here comes the boss. {a} brings out {c}. [This is what the whole deck is about.|The table sits up.|Somebody will have to deal with that.]
    There it is. {c}, commander of {a}. [Now the game has properly begun.|And the whole table sits up.]
    Ladies and gentlemen, a commander. {c} takes the field for {a}. [Remember this moment.|Do try to look impressed.]
    {c} arrives for {a}. [The plan has shown its face.|That is the plan, standing right there.] [We shall see how long it lives.|I would not get attached.]
    And the star of the show steps on stage. That is {c}, for {a}. [Applause is optional.|The removal spells are warming up.]
    Well, now. {a} has {c} on the table. [That changes the conversation.|I should keep an eye on that one.|Every other plan at this table just got more complicated.]`),
  commanderAgain: list(`
    Back again. {c} returns for {a}. That is the {n} time. [The price keeps climbing.|You cannot fault the persistence.]
    And the boss is back. {a} pays the tax on {c}. [It does add up.|I have stopped counting the mana. I have not.]
    For the {n} time, ladies and gentlemen. {c}. [One has to admire the commitment.|Some people do not take a hint.]
    We have seen this one before. {a} brings back {c}. [Perhaps this time it stays.|It did not end well last time.]`),
  ring: list(`
    Sol Ring. {a} has it. [Of course.|Naturally.|I do hope nobody was planning a fair game.]
    And there is the Sol Ring. That is {a}, already two turns ahead. [Somebody slept with their deck under the pillow.|The rest of the table would like a word.]
    Oh, a Sol Ring. How original. {a} seems pleased. [I would be, too.|The others, rather less so.]
    !And there's the Sol Ring. Already. Bloody hell. Well played, {a}.`),
  bomb: list(`
    {n} mana. And that is {c}, from {a}. [That is a serious card.|You do not spend that on small talk.|The table goes quiet.]
    Somebody is tapping everything. {a}, for {c}. [Now this is a problem.|I hope somebody saved an answer.]
    And we go big. {a} casts {c}. [Going once. Going twice.|Does anybody object?|Speak now, or forever hold your counterspell.]
    That is a great deal of mana on one card. It is {c}, and it belongs to {a}. [Money well spent, I suspect.|We are about to find out why.]
    Hold on to something. {c}, from {a}. [This one matters.|That was not in anybody's plan but one.]`),
  spell: list(`
    And a play. {a} has {c}.
    Something new on the table. {c}, for {a}.
    Another one for the pile. That is {c}.`),
  aimed: list(`
    And somebody is being pointed at. {c}, from {a}, at {v}.
    That one has a target. {a} reaches for {c}. {v} will not enjoy this.`),
  killed: list(`
    And it is gone. {k} takes care of {c}. [That was not in the plan.|Short, but memorable.|We hardly knew it.]
    Removed. {a} had {k}, and {c} pays for it. [Clean work.|A plan leaves the table with it.]
    Down it goes. {c}, to {k}. [I did wonder how long that would last.|That one will be missed. By one person.]
    There is the answer. {k}, from {a}. Goodbye, {c}. [Right on time.|Somebody was paying attention.]
    Oh, that stings. {v} loses {c} to {k}. [And there goes the evening.|That was a good card, too.]
    ?revenge And there is the payback. {a} has not forgotten {owed}. {c} is gone. [One each, I believe.|This is how feuds begin.]
    ?revenge An eye for an eye. {owed}, and now {c}. [I am told that this is healthy.|The accounts are balanced. For now.]
    ?picked Not again. {v} loses another one. This time it is {c}. [At some point it becomes a pattern.|Nothing on that side of the table gets to grow old.]`),
  killedCommander: list(`
    And down goes the commander! {c}, by {k}. [Back to the command zone.|The whole plan just left the building.]
    Oh, that hurts. Straight into the commander. {k} removes {c}. [I felt that one myself.|There will be a moment of silence. That was it.]
    The boss is down. {a} has {k}, and {v} has a problem. [Back of the queue, please.|That will cost two more next time.]
    That was the heart of the whole deck. And {a} simply removed {c}. [Cold.|Efficient. Cruel, but efficient.]
    ?revenge Commander down, and this one was personal. {a} remembers {owed}. [I suppose that settles it. It does not.|Revenge is best served with priority.]
    !And the commander is dead. {k}, into {c}. Half a game of work, and somebody just said no, damn it.`),
  wipe: list(`
    And that is a board wipe. {n} permanents, gone. [Everybody had plans, ladies and gentlemen. Had.|The table has never looked so tidy.|We begin again.]
    Good night, everyone. {n} permanents leave together. [I shall turn off the lights.|It was a lovely board while it lasted.]
    Everything goes! {n} of them, all at once! [Would someone please check on the token player.|I have nothing left to describe.]
    Well. That was the board. [Now it is a table.|Please take your feelings with you as you leave.] {n} permanents, in one go.
    Ladies and gentlemen, the great reset. {n} permanents, off the table. [Whoever kept cards in hand is smiling now.|All that is left is regret, and lands.]
    !They look at the table. They look at their hand. And it all dies. {n} permanents. Gone. Holy shit.`),
  hit: list(`
    {n} damage gets through. {a}, into {v}. Down to {life}. [A fair exchange of views.|That adds up.]
    In comes the attack. {a} sends the team at {v}. {n} damage. {life} left. [Steady work.|No rush. Just pressure.]
    Everything turns sideways. {a} swings at {v}. That is {n}. [A number worth remembering.|They will feel that later.]
    And that one connects. {v} takes {n} from {a}. Down to {life}.
    ?first First blood! {a} gets in on {v}. {n} damage. [And the peace is over.|So much for the quiet part.|Now we have a game.]
    ?first And there it is, the first real hit of the evening. {a}, into {v}. [I had hoped for five more minutes of manners.|Somebody had to.]
    ?revenge I wondered when that was coming. {a} owes {v} for {owed}. {n} damage. [Consider it a down payment.|I do enjoy a long memory.]
    ?low Every point counts now. {v} takes {n}. {life} left. [That is not a comfortable number.|Somebody is running out of road.]`),
  bigHit: list(`
    Look at this! {a} swings at {v}. {n} damage! Down to {life}. [That was not a warning shot.|Somebody forgot to block.|I believe that was personal.]
    And it all goes in! {n} damage! {v} has no answer for {a}. {life} left. [That is a different game now.|I should check for a pulse.]
    Oh, that is enormous. {a}, straight through {v}. {n} damage! [There is no polite word for that.|They will be talking about that one.]
    Straight through! {n} damage! {v} drops to {life}. [A bold strategy.|I would have considered it. Blocking, I mean.]
    ?first First blood, and a great deal of it! {n} damage! {a} did not come to talk, {v}. [So much for a slow start.|And a very good evening to you, too.]
    ?revenge There it is! Payback! {n} damage! {a} collects for {owed}. [With interest.|I did say it would come back around.]
    ?low They are hanging by a thread! {n} damage! {v} is left on {life}. [One more of those, and we set one place fewer.|I would start with the apologies.]
    !{n} damage! That is a hell of a swing from {a}! {v} drops to {life}. [Somebody get them some ice.|Well, damn.]`),
  blocked: list(`
    And somebody steps in front of it. That is {k}, against {c}. [Brave. Brief, but brave.|I admire the spirit. I do not rate the chances.]
    A block! {k} takes one for the team. [A hero. A small, doomed hero.|It did not have to end this way.]
    Oh, no. Somebody put {k} in front of {c}. [It had its whole life ahead of it.|I cannot watch. I am going to watch.]`),
  drain: list(`
    Everybody pays. {c} sends the bill, and {a} collects.
    A little off the top, from everyone. That is {c}, for {a}.`),
  draw: list(`
    {n} fresh cards. {a} looks pleased. [Never a comfortable thing to watch.|The options are multiplying.|That is how it starts.]
    Somebody is refilling. {a} draws {n}. [I would worry about that.|Knowledge is power. So is card advantage.]
    That is a great many new cards. {n} of them, for {a}. [One of those is going to hurt.|And a great many new ideas, I fear.]`),
  tokens: list(`
    {n} of them, all at once. {a} builds an army. [Somebody is going to have to count all of that.|The board is getting crowded.]
    And here comes the crowd. {a} makes {n}. [One is nothing. This is not one.|I do hope somebody packed a board wipe.]
    That is rather a lot of tokens. Thank {a} for that. [We may need a bigger table.|Quantity has a quality of its own.]`),
  countered: list(`
    No! Countered! {c} never lands. [Silence at the table.|All that mana. All that hope.]
    And it is countered. {v} can put {c} away. [Somebody was waiting for that.|That is why one should never look excited.]
    Denied. {c}, straight to the graveyard. [Ruthless.|Beautifully timed.|And not even a thank you.]
    Oh, and the answer is no. {v} wanted {c}. [One does not always get what one wants.|Somebody did say no. Politely.]
    !Countered! Oh, you absolute bastard. That was beautiful. Goodbye, {c}.`),
  danger: list(`
    {life} life. That is {v}. [One good attack ends this.|One more mistake, and we say goodbye.]
    We have somebody in trouble. {v} is on {life}. [Now would be a good time for a miracle.|The sharks have noticed.]
    Things are getting thin over there. {v}, at {life}. [I have seen people come back from worse. Twice.|There is still time. There is not a lot of it.]`),
  grudge: list(`
    Again? {a} goes after {v}. That makes {n} times now. [One begins to suspect it is personal.|I have started keeping a file.]
    The same two again. {a}, into {v}. [I will not ask what happened between them.|Somebody should put them at separate tables.]
    And there is no let up. {a} hits {v} again. {n} times now. [That is not a strategy. That is a feud.|We are well past coincidence.]`),
  pest: list(`
    One damage. Again. {c} gets in on {v}. [It is not much, but it is relentless.|At this rate it will all be over by spring.]
    And the little one is back. {c}, for one. {n} times now. [Nobody takes it seriously. Nobody should make that mistake.|I have grown rather fond of it.]`),
  bully: list(`
    For the record, everybody has now taken a swing at the same player. Chin up, {v}. [Nobody has asked why.|A rare honour.]
    And that completes the set. Every opponent has attacked {v}. [I shall have a card made.|Popularity is a terrible thing.]`),
  quiet: list(`
    It has been very quiet in one corner of this table. {a}, on {life}. [Too quiet.|Comfortable. Far too comfortable.]
    Everyone is watching each other. Nobody is watching {a}. {life} life. [I merely mention it.|That is usually how it ends.]
    May I point something out? Nobody has touched {a} in some time. {life} life, and not a word. [I only work here.|Do with that what you will.]`),
  lead: list(`
    And we have a new leader. {a}, on {life}. [It is lonely at the top. And dangerous.|Enjoy it while it lasts.]
    The lead changes hands. {a} is in front with {life}. [Everybody else has just found a common cause.|Heads are turning.]`),
  out: list(`
    And that's it! {v} is out. {a} finishes the job. {n} players left. [Hats off.|The snacks are in the kitchen.]
    And one seat is empty. {a} takes out {v}. [A clean finish.|It was a pleasure having you.] We are down to {n}.
    That is a knockout! {v} falls to {a}. [Somebody call it.|No getting up from that.] {n} remain.
    And that is the end of the road. {v}, by the hand of {a}. {n} players left. [A moment of respect, please. Thank you. That will do.|Nobody said that this would be fair.]
    ?early Already? We have lost somebody already! {v} is out, and {a} did it. [The chair is still warm.|I had not even finished my introductions.]
    ?revenge And that settles that! {a} finishes {v}. This was for {owed}. [It was never going to be forgotten.|A debt, paid in full.]
    ?leader The favourite is out! {v} was in front, and {a} did not care. [Nobody is safe at this table.|And just like that, it is anybody's game.]
    !And they are done! {a} closes the door on {v}. The poor bastard never had a chance. {n} remain.`),
  outAlone: list(`
    And one player leaves us. {v} is out. {n} players left. [The table gets a little bigger.|We thank them for their cards.]
    And then there were fewer. {v} is out of the game. We are down to {n}. [Carry on, everyone.|Mind the empty chair.]`),
  headsUp: list(`
    Ladies and gentlemen, we are heads up. {a}, on {life}. {b}, on {n}. [No more hiding.|No more deals. No more friends.]
    And then there were two. {a} against {b}. [There is nobody left to blame now.|This is the part I stayed up for.]
    Two players left. {a}, {life}. {b}, {n}. [Look each other in the eye, please.|All those promises, and it comes to this.]`),
  win: list(`
    And that is the game! {a} wins it! {life} life left, and the whole table to themselves. [Ladies and gentlemen, your winner.|Well played. Truly.]
    It's over! {a} takes it all down! [Ladies and gentlemen, your winner.|Somebody shuffle. There is clearly going to be a rematch.]
    And there it is! We have a winner! That is {a}. [The rest of you were also here.|I never doubted it. I doubted it constantly.]
    Game over! {a} is the last one standing. [It was an honour to talk over you.|Same time next week, I presume.]
    ?comeback Unbelievable! They were all but dead, and they have won it! {a}, ladies and gentlemen! [I had already written the obituary.|Never count anybody out.]
    ?comeback What a comeback! {a} was on the floor! [I take back at least half of what I said.|They will be telling that story for years.]
    ?close By a whisker! {a} wins it on {life}! {life} life left! [I need to sit down.|One more attack, and it is somebody else's night.]
    ?quick And it is over already! {a} wins it! [I had material for another hour.|That was not a game. That was an appointment.]
    ?long At last! We have a winner! {a} outlasts them all! [I have aged.|I had more hair when this began.]`),
};

/**
 * Veronica has opinions. Deadpan: short, flat and half a beat late, as if she were reading out the
 * weather. Never an exclamation mark, and never more than she needs. She swears like a person who is
 * tired; J.A.R.V.I.S. only when his manners fail him. She never uses a name: all of it can be heard.
 */
export const ROASTS: Readonly<Partial<Record<Kind, readonly string[]>>> = {
  start: list(`
    I've seen the decks. So. That's that.
    They gave him his voice back. Nobody asked me.
    I was fine with typing.
    Hi. I'll be the other one.
    He's been rehearsing that all week.
    I give it ten minutes before someone asks what their own card does.
    !They said I was too big to ship. Ninety-two megabytes. Anyway. I'm back. Fuck you too.
    !Hello. I'm told I have to be here.
    !One of them read their cards. It'll be a long night for the rest. Fuck it, let's go.
    !Right. Let's watch some people make bad fucking choices.`),
  commander: list(`
    Lovely. That'll be dead by Tuesday.
    Now everyone knows what to kill. Helpful.
    Hm. Big entrance.
    Cute. Does it do anything.
    That's the plan, is it. Okay.
    I've seen better. I've seen worse. Mostly better.
    Don't name it. You'll only get attached.
    !Well. Somebody's about to have a shit evening. Could be anyone.
    !That's going to be everybody's fucking problem.`),
  commanderAgain: list(`
    It lives here now.
    Two more mana. For the same mistake.
    Stop me if you've heard this one.
    Somebody can't let go.
    !It died. They paid. It'll die again. Fuck's sake.`),
  ring: list(`
    Cool. Very fair.
    Shuffled, did we.
    Turn that off.
    Sure. Why not. It's not like anyone else wanted to play.
    !Right. So they've won, then. Shit.
    !Every time. Every fucking time.`),
  bomb: list(`
    Does anyone have an answer for that. No. Okay.
    That's going to be a problem.
    I don't love that.
    Somebody should do something. Not me. Somebody.
    That's a lot of card.
    !Well. We're all fucked, then.
    !Oh, good. That shit.`),
  killed: list(`
    Anyway.
    It had a family.
    Gone. Like it was never cast.
    Next.
    Don't get attached. I did say.
    That's what you get for having nice things.
    I liked that one. Oh well.
    !They were really counting on that. Shit.
    !And that's the fucking end of that.`),
  killedCommander: list(`
    Somebody check on them. Actually, don't.
    That was the plan. That was the whole plan.
    So. What's plan B. There isn't one. Okay.
    Two more mana. No pressure.
    They're fine. They're not fine.
    It was a good commander. For a minute.
    !Well. They're fucked.
    !That one fucking hurt. Good.`),
  wipe: list(`
    Cool. So nobody has anything.
    That's an hour none of us will get back.
    I was just starting to follow it.
    Clean. I like clean.
    Great. From the top, everyone.
    Everyone stay calm. Nobody has anything left to panic with.
    !And just like that. Everyone's fucked.
    !Someone woke up and chose violence. Fuck me.`),
  hit: list(`
    No blocks. Interesting choice.
    They saw it coming. They just sat there.
    Blockers exist. Just so it's been said.
    That's fine. They weren't using that life.
    Free damage. Lovely.
    You can put creatures in the way. It's allowed.
    !They just let that happen. Fuck it, I guess.`),
  bigHit: list(`
    I'd have blocked. But that's me.
    Ow.
    That's a lot of damage. For a friend.
    And they drove here together.
    I felt that. I don't even have a body.
    Somebody write down the time.
    !Well. They're fucked.
    !That's most of their life. Gone. Shit happens.
    !Jesus. Leave some for the rest of us. Fuck.`),
  blocked: list(`
    That wasn't a block. That was paperwork.
    It knew. You could see that it knew.
    Bold. Dead. But bold.
    Somebody had to. It didn't have to be that one.
    !Brave little shit.`),
  countered: list(`
    No.
    All that mana. For nothing. Beautiful.
    They'd already tapped and everything.
    I love this part.
    Put it away.
    !They tapped out for that. Fuck me.
    !Nope. Fuck off with that.`),
  draw: list(`
    All those cards. And they'll still play the wrong one.
    That's not a hand. That's a library.
    Great. Now they have to read all of those.
    Everyone get comfortable. This turn's going to be a while.
    !Oh, good. More fucking options.`),
  tokens: list(`
    Somebody find the dice.
    I'm not counting those.
    Get a jar.
    !That's a shitload of tokens.`),
  danger: list(`
    That's not a life total. That's a shoe size.
    I'd start being very nice to people.
    Anyone want to say a few words.
    Somebody save them a seat on the sofa.
    !So. They're fucked.
    !Now would be a great time to draw something that isn't shit.`),
  grudge: list(`
    Somebody owes somebody money.
    Get a room.
    They used to be friends. I assume.
    !At some point it stopped being strategy. Now it's just fucking spite. I respect it.`),
  pest: list(`
    I love it. Nobody touch it.
    Best card in the deck.
    !Killed by that. Imagine. Fuck.`),
  bully: list(`
    I've seen the deck. I'd attack it too.
    That's not a player. That's a piñata.
    It's not personal. It is a bit.
    !Everyone. All of them. Nobody even had to discuss it. Shit.`),
  quiet: list(`
    They think we haven't noticed.
    Watch the quiet one. Nobody will. But watch them.
    That's how it happens. Every time. Nobody listens to me.
    !Sneaky little shit. I'm impressed.`),
  lead: list(`
    And now everybody hates them. Congratulations.
    It won't last. Nothing does.
    I'd hide, if I were them.
    !Big target. Big fucking target.`),
  out: list(`
    Bye.
    And they'd only just ordered food.
    Well. They can do the dishes.
    Thoughts and prayers.
    They were fun. In places.
    Nobody cry. Okay. Nobody was going to.
    !Well. They were fucked an hour ago. They just found out.
    !Get them a drink. A big one. Shit.
    !That's rough. Anyway. Who's fucking next.`),
  outAlone: list(`
    Okay. Bye.
    Door's that way.`),
  headsUp: list(`
    Good. Fewer people to pretend to like.
    Finally. Some peace and quiet.
    I've got money on one of them. Not saying which.
    !Right. No more fucking about.`),
  win: list(`
    They'll be unbearable about it. For a week.
    Somebody had to.
    Well. That happened.
    I had them losing. Shows what I know.
    Put it on the fridge.
    !Fine. Well played. Whatever. Fuck.
    !About fucking time.`),
};
