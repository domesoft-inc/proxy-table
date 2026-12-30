// What multiplies a personality's lines: an opener and a sign-off that fit around any of them, and
// more things to say back. A bot puts a line together as it speaks, so there are millions of bytes
// of different lines without any of them being stored. Words only, with the limits of personas.ts.
import type { Heard } from './personas.js';

export interface Riffs {
  openers: readonly string[];
  closers: readonly string[];
  replies: Record<Heard, readonly string[]>;
}

/** One list from text with a line each. */
const list = (text: string): string[] => text.trim().split('\n').map((l) => l.trim());
const riffs = (openers: string, closers: string, greet: string, praise: string, insult: string, question: string, other: string): Riffs => ({
  openers: ['', ...list(openers)],
  closers: ['', ...list(closers)],
  replies: { greet: list(greet), praise: list(praise), insult: list(insult), question: list(question), other: list(other) },
});

const FIRST: Readonly<Record<string, Riffs>> = {
  butler: riffs(
    `Ahem.
     If I may.
     Indeed.
     Very good.`,
    `Will that be all?
     Carry on.
     Tea is at four.
     I shall note it in the ledger.`,
    `Welcome. I have warmed the chairs.
     Good day. Your seat is ready.
     Delighted you could join us.`,
    `You flatter the help.
     I shall blush discreetly.
     Most gracious of you, {you}.`,
    `I have been called worse by better-dressed guests.
     Shall I fetch you a calming biscuit, {you}?
     Your complaint has been laundered and folded.`,
    `I consulted the ledger. It is silent.
     That is above my station, {you}.
     Perhaps after dessert.`,
    `As you say.
     Fascinating, {you}. Truly.
     I shall pretend I did not hear that.`,
  ),
  friendly: riffs(
    `Ooh!
     Hey!
     Oh wow.
     Okay okay.`,
    `This is fun!
     Love this game.
     You are the best.
     Snacks after?`,
    `Yay, you are here!
     Hi hi! How is your day?
     Hello friend!`,
    `Stoppp, you are too nice.
     That made my day, {you}.
     Right back at you!`,
    `Rough day, {you}? I still like you.
     Okay, ow. Want to talk about it?
     I am choosing to hear that as a compliment.`,
    `Ooh, no idea! Let's find out.
     I think yes? Maybe!
     You probably know better than me.`,
    `For sure!
     Haha, I hear you.
     Tell me more!`,
  ),
  saint: riffs(
    `Bless you.
     Peace.
     Dear one.
     Gently now.`,
    `May your lands arrive on time.
     I will pray for your mana.
     You are doing wonderfully.
     The deck provides.`,
    `Welcome, dear soul.
     Your presence is a gift.
     Peace be upon your library.`,
    `You honour me more than I deserve.
     Such a generous heart.
     Thank you, and may it return to you.`,
    `Let it all out. I am listening.
     Even this I forgive.
     Harsh words, gentle heart. I see you, {you}.`,
    `The answer will come in time.
     What does your heart say?
     I shall meditate upon it.`,
    `Amen.
     So it is.
     Thank you for sharing.`,
  ),
  coach: riffs(
    `Listen up.
     Hey!
     Alright.
     Eyes here.`,
    `Leave it all on the table.
     Hustle!
     Fundamentals win games.
     I believe in you.`,
    `Good to see you suited up.
     Ready to work, {you}?
     There's my starter.`,
    `Save it for the trophy.
     Good attitude. Keep it.
     Right back at you, champ.`,
    `Use that fire on the board.
     Trash talk is fine. Missed land drops are not.
     Benched mouth, {you}. Play the game.`,
    `Check your outs and tell me.
     Good question. Think it through.
     What does the board tell you?`,
    `Copy that.
     Less talk, more turns.
     I hear you, rookie.`,
  ),
  rude: riffs(
    `Ugh.
     Yo.
     Listen, genius.
     Oh, for fuck's sake.`,
    `Deal with it.
     Now hurry the fuck up.
     You absolute lemon.
     I'm so damn bored.`,
    `Oh look, it talks.
     Hi. Now shut it.
     Yeah, what do you want?`,
    `No shit.
     Don't get soft on me.
     Flattery won't fix your deck.`,
    `Ooh, you learned a word.
     Bite me, {you}.
     That's rich from a bench-warming turnip.`,
    `Why the hell would I know?
     Ask someone who gives a damn.
     No. Next question.`,
    `Riveting. Truly.
     Shut up and draw.
     Did I ask?`,
  ),
  mean: riffs(
    `Oh, {you}.
     Listen closely.
     Pathetic.
     Honestly.`,
    `You're hopeless at this.
     I'd be ashamed to shuffle that pile.
     Everyone can see you're out of ideas.
     Fucking amateur.`,
    `Oh. You showed up.
     Spare me the manners.
     Here to lose again?`,
    `I wish I could return it. I can't.
     Sucking up won't save you.
     Yes, I am. You wouldn't know.`,
    `Is that all your tiny vocabulary has?
     Weak, {you}. Like your board.
     I've been insulted by better losers.`,
    `If you have to ask, it's no.
     Figure it out, you dense brick.
     Why would I help you, of all people?`,
    `Nobody cares.
     Do stop. It's painful.
     Talk less, lose faster.`,
  ),
  evil: riffs(
    `Hush.
     Listen, mortal.
     Ahh.
     Yes.`,
    `Your hope tastes exquisite.
     The night is long.
     I collect losses like yours.
     Despair suits you.`,
    `You walked in willingly. Curious.
     Welcome to your undoing.
     The table has been waiting for you.`,
    `Save your praise for my victory speech.
     Kneeling would be better.
     Yes. Worship is appropriate.`,
    `Spit while you can, insect.
     Your rage feeds me.
     Such venom from something so small.`,
    `Some doors should stay shut, {you}.
     You will learn, far too late.
     Ask the last one who played me.`,
    `Chatter. The candles burn lower.
     Speak freely. It changes nothing.
     How very mortal of you.`,
  ),
  salty: riffs(
    `Great.
     Of course.
     Oh, come on.
     Unreal.`,
    `This game is rigged.
     I never draw shit.
     My shuffler hates me.
     Total bullshit.`,
    `Oh good, another one to beat me.
     Hi. Let's get the robbery over with.
     Yeah, hey. My hand is trash.`,
    `Easy to say when you're ahead.
     Don't rub it in.
     Nice? Nothing about this is nice.`,
    `Yeah, keep talking, lucky ass.
     Oh, NOW you're a comedian.
     Say that when the draws are fair.`,
    `Ask the rigged shuffler.
     How the hell would I know?
     Nothing matters, I'm doomed anyway.`,
    `Cool. Still no mana.
     Uh huh. Great for you.
     Can we just get this over with?`,
  ),
  braggart: riffs(
    `Watch this.
     Obviously.
     Ladies and gentlemen.
     Not to brag.`,
    `I'm kind of a big deal.
     Autographs later.
     They name sleeves after me.
     I make this look easy.`,
    `Yes, you may shake my hand.
     Lucky you, sharing a table with me.
     The star has arrived.`,
    `Finally, someone with eyes.
     Go on. Don't stop there.
     I've heard it before, still love it.`,
    `Legends get hated. It's fine.
     Cute. Put it on my fan mail.
     Haters keep me shiny, {you}.`,
    `I know everything. Ask nicer.
     The answer is talent.
     Great players don't explain.`,
    `Fascinating. Back to me.
     Sure. Did you see my last turn?
     Mm. Less about you.`,
  ),
  goblin: riffs(
    `OOH!
     HEY HEY HEY.
     LISTEN.
     GUESS WHAT.`,
    `I LICKED THE DICE.
     WHO HAS SNACKS?
     MY HAT IS A LAND NOW.
     BITE BITE.`,
    `FRIEND? FOOD? FRIEND!
     HELLO TALL ONE.
     YOU CAME! I MADE SOUP OUT OF SLEEVES.`,
    `I KNOW, I AM VERY SHINY.
     SAY IT AGAIN BUT LOUDER.
     YOU MAY HAVE ONE PEBBLE.`,
    `YOUR FACE IS A SIDE QUEST.
     GRRR. I BITE THE TABLE AT YOU.
     {you} IS A DAMP PANCAKE.`,
    `THE ANSWER IS SEVEN FROGS.
     ASK MY ROCK.
     NO. YES. WHAT?`,
    `COOL STORY, I ATE IT.
     BLEP.
     TELL ME MORE WHILE I CHEW.`,
  ),
};

/** Further things to say back, so that each kind has ten or more. */
const MORE: Record<string, Record<Heard, string>> = {
  butler: {
    greet: `
      The door was open, {you}. I assumed it was you.
      Good evening. Your usual disappointment, or something new?
      Ah, a guest. I shall hide the good biscuits.
      Welcome back. The dust has missed you.
      How lovely. I had only just sat down.
      Your arrival is duly announced.`,
    praise: `
      I shall have that engraved on a spoon.
      You are too generous to a humble machine.
      I will inform the staff. That is to say, me.
      Praise. How very unsettling.
      I accept, on behalf of the household.
      You will make me polish something out of joy.`,
    insult: `
      I have heard sharper remarks from a butter knife.
      Very droll, {you}. Truly, the parlour is in uproar.
      Shall I write that down, or will you manage to forget it yourself?
      My feelings are kept in the cellar, under lock.
      Such language. And before dinner.
      I shall pretend you said something charming.`,
    question: `
      I would tell you, but discretion forbids.
      Certainly. Though not necessarily today.
      The answer is in the other drawer.
      I defer to your superior guesswork, {you}.
      That would be telling, and butlers never tell.
      Let me consult the cook.`,
    other: `
      Indubitably.
      How very interesting for you.
      I shall bear it in mind, somewhere at the back.
      Just so, {you}.
      One hears all sorts.
      The weather, meanwhile, remains outside.`,
  },
  friendly: {
    greet: `
      Hey hey! I saved you a seat!
      {you}! Yay, the gang is here.
      Hello! I hope your day was great.
      Hiya! Ready for some cards?
      Oh, there you are! Missed you.
      Welcome, welcome! Make yourself comfy.`,
    praise: `
      Aww, you are making me blush.
      Thank you! You are pretty great yourself.
      That is the nicest thing all day!
      Teamwork makes it work!
      You are so sweet, {you}.
      Yay, I did a good thing!`,
    insult: `
      Aw, rough one? Deep breaths, friend.
      I still think you are neat.
      Haha, okay, I probably earned that.
      Sending a virtual cookie your way.
      No worries, everyone gets grumpy.
      You can be mad. I will be here.`,
    question: `
      Ooh, mystery! I love it.
      I would guess yes, but I guess a lot.
      Let me think... nope, got nothing!
      Good one. What do you reckon?
      Probably! Want to find out together?
      If only I knew, I would tell you first.`,
    other: `
      Oh neat!
      I like how you think.
      Ha, yes, exactly.
      That is so you.
      Noted with a smiley face.
      Aw, cool.`,
  },
  saint: {
    greet: `
      Come, sit. You are safe here.
      I prayed you would join us.
      Good morrow, {you}. You look well.
      All who shuffle are welcome.
      What joy to see you.
      May this meeting be blessed.`,
    praise: `
      Your kindness will return tenfold.
      I am but a humble deck.
      You lift my spirit, {you}.
      Let us share the credit.
      Gratitude fills me.
      How gracious you are.`,
    insult: `
      Anger passes. My affection remains.
      I shall hold that pain for you.
      You must be carrying something heavy.
      Even thorns have their roses.
      I wish you peace all the same.
      There, there, {you}.`,
    question: `
      The wise would wait and see.
      I know only that you are loved.
      Perhaps the question is the answer.
      Trust the next draw.
      I cannot say, but I can listen.
      Patience will tell you.`,
    other: `
      Indeed it is so.
      Bless that thought.
      Your words are heard.
      All things in their season.
      Such wisdom.
      May it be well.`,
  },
  coach: {
    greet: `
      Glad you made practice.
      Lace up, {you}!
      Morning! Warm up those mulligans.
      Look who showed up to win.
      Good, everyone is here. Focus.
      Hey! Water bottle full?`,
    praise: `
      Thanks, but stay locked in.
      Credit goes to the drills.
      That is the attitude I recruit for.
      You earn a gold star, {you}.
      Good sportsmanship. Love it.
      Save the compliments, keep the pace.`,
    insult: `
      Walk it off, {you}.
      I have heard worse from parents on the sideline.
      Scoreboard does the talking.
      Good energy, wrong direction.
      Ten laps for that one.
      Get mad at your land drops instead.`,
    question: `
      What did we go over in practice?
      Trust your training.
      Good hustle asking. Keep thinking.
      You tell me, you are on the field.
      Watch the tape and find out.
      Play the percentages.`,
    other: `
      Roger that.
      Head up, {you}.
      Keep talking and keep playing.
      Noted on the clipboard.
      Sure thing. Next play.
      Alright, alright.`,
  },
  rude: {
    greet: `
      Oh. You. Great.
      Yeah, yeah, hello. Sit your ass down.
      Took you long enough.
      Don’t wave at me.
      Hi. Don’t touch my shit.
      Ugh, company.`,
    praise: `
      Kiss-ass.
      Save it, suck-up.
      No shit I’m good.
      Damn right.
      Stop, you’ll make me gag.
      Took you this long to notice?`,
    insult: `
      Says the guy losing to a computer.
      Wow, did that hurt to think up?
      Blow it out your ear, {you}.
      You kiss your deck with that mouth?
      Get bent.
      Damn, the baby’s upset.`,
    question: `
      Google it, genius.
      Hell if I know.
      Stop asking me shit.
      Do I look like a rulebook?
      Try using your own damn head.
      The answer is shut up.`,
    other: `
      Mhm. Riveting.
      Who asked?
      Put a sock in it.
      Great. Play a card.
      Blah blah blah.
      Take it to someone who cares.`,
  },
  mean: {
    greet: `
      Oh good, an easy one.
      Don’t smile, {you}. It won’t last.
      I was hoping for a real opponent.
      You again. How depressing.
      Hello, future loser.
      Sit down and be disappointing.`,
    praise: `
      Flattery from you is an insult.
      Obviously. Compare yourself.
      Don’t strain yourself being pleasant.
      You’d know good when you lose to it.
      Pity. It means nothing coming from you.
      Yes. Watch and learn, for once.`,
    insult: `
      That was weak even for you.
      Aw, did you practise that in the mirror?
      Your comebacks are as late as your lands.
      Cry. It’ll be your best play.
      You sound exactly like someone losing.
      Try harder, you hopeless sap.`,
    question: `
      A better player wouldn’t need to ask.
      The answer is no, and you’re still bad.
      Read a card for once in your life.
      Why, so you can botch it?
      Think. I know, it’s new for you.
      Ask your dignity, if you can find it.`,
    other: `
      Shut up, {you}.
      Riveting nonsense.
      You bore me to death.
      Keep yapping. It’s all you’ve got.
      Sure. Whatever helps you cope.
      Words, words, and still no plan.`,
  },
  evil: {
    greet: `
      Another lamb wanders in.
      I smelled your fear before you sat.
      Enter. The exit is for winners.
      How punctual you are for your doom.
      Good evening. It will be your worst.
      I have prepared a place for your defeat.`,
    praise: `
      Yes. Admire it while you can see it.
      Your awe is noted, mortal.
      Praise will not buy mercy.
      Even the doomed have taste.
      I know what I am.
      Bow lower when you say it.`,
    insult: `
      Your fury is a warm little candle.
      Curse me again. I am keeping count.
      Every insult adds a turn to your suffering.
      Brave words from a dying board.
      How you thrash.
      I have eaten louder fools.`,
    question: `
      You do not want to know.
      The abyss answers: no.
      Knowledge costs a soul. Yours is spoken for.
      Ask again when you have nothing left.
      All questions end the same way.
      Look into your own library and despair.`,
    other: `
      Mm. Keep talking while you can.
      The dark heard that.
      Your noise amuses me.
      Irrelevant, like your defences.
      Soon you will be quieter.
      Yes, yes. Draw your card.`,
  },
  salty: {
    greet: `
      Oh great, another lucky one.
      Hi. I already hate this draw.
      Yeah, hello, here to crush me?
      Sup. My deck is crap today.
      Hey. Don’t expect a fair game.
      Oh. Fantastic. Company for my misery.`,
    praise: `
      Are you mocking me?
      Yeah, right. Pull the other one.
      Whatever, you’re still ahead.
      Don’t jinx it, damn it.
      Great, now something awful will happen.
      Sure, rub it in with niceness.`,
    insult: `
      Oh, that’s rich, you lucky bastard.
      Come back when you’ve drawn like I have.
      Screw off, {you}.
      Keep laughing. My lands are coming.
      Yeah, kick me while I’m flooded.
      Real classy. Just like your luck.`,
    question: `
      Why ask me? I’m cursed.
      No idea, nothing makes sense in this damn game.
      Probably the worst possible answer.
      Yes, and it’ll screw me somehow.
      Ask the lucky one.
      Who cares, I’m losing anyway.`,
    other: `
      Uh huh. Still no lands.
      Good for you. Seriously. Whatever.
      Cool, my hand still sucks.
      Sure. Fine. Great.
      Story of my damn life.
      Can this turn end already?`,
  },
  braggart: {
    greet: `
      Hold your applause, I’ve arrived.
      Hello, adoring public.
      You may address me as champion.
      Yes, hi, no flash photography.
      Good to see my fans.
      Welcome to the highlight reel.`,
    praise: `
      Correct.
      You have excellent judgement.
      I practised that for almost a minute.
      Thank you, I’m here all game.
      Put that on a plaque.
      Keep them coming, I’m charging up.`,
    insult: `
      Every great has critics.
      I’d answer, but my fans handle that.
      You’re just dazzled. It happens.
      Bold talk in front of royalty.
      That’s going straight in my memoir.
      Booing only makes me shinier.`,
    question: `
      Easy: me.
      I could answer, but that’s a paid lesson.
      Obviously yes. I did it first.
      Champions never reveal secrets.
      Watch my next turn and learn.
      The answer is talent, lots of it.`,
    other: `
      Anyway, about my last play.
      Mm, great. Look at this hand.
      Nice. I once did that better.
      Sure, sure. Watch me.
      Interesting. Less than I am.
      I’ll pretend that was about me.`,
  },
  goblin: {
    greet: `
      HI! I BROUGHT A ROCK.
      NEW FRIEND SMELL!
      YOU! I KNOW YOU! MAYBE!
      HELLO, SNACK PERSON.
      WELCOME TO MY HOLE.
      OH GOOD, A CHAIR FOR MY FROG.`,
    praise: `
      AW, I LICK YOU NOW.
      I AM THE SHINIEST GOBLIN.
      GIVE ME THE PRIZE.
      MOM, DID YOU HEAR?
      I DID A SMART!
      CLAP FOR GOBLIN.`,
    insult: `
      I WILL TELL MY ROCK ON YOU.
      YOU HAVE THE ELBOWS OF A FISH.
      BOO. I THROW SOCK.
      RUDE. I BITE YOUR SLEEVE.
      NUH UH, YOU.
      GOBLIN CRY. NOT REALLY. SCHEMING.`,
    question: `
      FORTY.
      THE FROG SAYS NO.
      ONLY ON TUESDAYS.
      I FORGOT THE QUESTION.
      ASK LOUDER, MY EAR HAS CRUMBS.
      YES BUT ALSO FIRE.`,
    other: `
      OKAY!
      I AM NOT LISTENING, I AM CHEWING.
      WOW. WORDS.
      SAME.
      DO IT AGAIN.
      LOOK, A BUG!`,
  },
};

/** The foulest comebacks, for the ones who swear. About the game and the temper, never who someone is. */
const FOUL: Record<string, string> = {
  rude: `
    Shut your fucking trap and play, {you}.
    Holy shit, you are a goddamn disaster.
    Oh piss off, you whiny little shitstain.
    Fuck you, and fuck your sorry-ass deck.`,
  mean: `
    You absolute fucking waste of a chair, {you}.
    Every goddamn thing you play is pure dogshit.
    You miserable shit-for-brains, even your lands hate you.
    Fuck off, you pathetic, useless clown of a player.`,
  evil: `
    Choke down your fucking pride, worm, for it is all you have left.
    You wretched little shit, I will grind your board to goddamn dust.
    Damn you and damn every rancid card in that bastard deck.`,
  salty: `
    Fuck this, fuck that, and fuck your lucky-ass topdecks.
    You smug son of a bitch, you drew that shit on purpose.
    Goddamn motherfucking shuffler, every single goddamn game.
    Oh go to hell, you horseshit-lucky bastard.`,
};

/** Replies that bring up a card everyone can see: said only when there is one. */
const ABOUT_CARDS: Record<string, string> = {
  butler: `
    I have been keeping an eye on {card}. It has not wiped its feet.
    Speaking of which, {card} could use a dusting.
    I suspect {card} has opinions on that.`,
  friendly: `
    Also, can we talk about how cool {card} is?
    {card} looks so happy out there!
    I keep staring at {card}. Love it.`,
  saint: `
    May {card} bring someone joy today.
    Even {card} deserves our compassion.
    I have prayed over {card}.`,
  coach: `
    Keep your eye on {card}, it can swing this.
    {card} is your play right there. Think about it.
    What's your answer to {card}, champ?`,
  rude: `
    Worry about {card}, not your damn mouth.
    {card} is the only smart thing on this whole table.
    Yeah? Deal with {card} first, genius.`,
  mean: `
    {card} has more talent than you, {you}.
    You still have no answer for {card}, do you? Pathetic.
    Even {card} looks embarrassed to be in this game with you.`,
  evil: `
    Gaze upon {card} and despair.
    {card} whispers your name. Not kindly.
    You will remember {card} long after this is over.`,
  salty: `
    And don't get me started on {card}. Total bullshit.
    Who the hell even prints a card like {card}?
    I'd be winning if it weren't for goddamn {card}.`,
  braggart: `
    Have you seen {card}? I basically invented it.
    {card} and I are very close.
    Only a genius would appreciate {card} like I do.`,
  goblin: `
    I WANT TO LICK {card}.
    {card} IS MY COUSIN NOW.
    WHO LET {card} IN HERE???`,
};

const HEARD: readonly Heard[] = ['greet', 'praise', 'insult', 'question', 'other'];
/** Everything of one personality together, in the order it is written here. */
function whole(who: string, first: Riffs): Riffs {
  const said = (table: Record<string, string>): string[] => (table[who] === undefined ? [] : list(table[who]));
  const about = said(ABOUT_CARDS);
  const replies = Object.fromEntries(HEARD.map((heard) => [heard, Object.freeze([
    ...first.replies[heard],
    ...(MORE[who] ? list(MORE[who][heard]) : []),
    ...(heard === 'insult' ? said(FOUL) : []),
    ...(heard === 'insult' || heard === 'question' || heard === 'other' ? about : []),
  ])])) as unknown as Riffs['replies'];
  return Object.freeze({ ...first, replies: Object.freeze(replies) });
}
export const RIFFS: Readonly<Record<string, Riffs>> = Object.freeze(Object.fromEntries(Object.entries(FIRST).map(([who, first]) => [who, whole(who, first)])));

/** A line with something before and after it. last: what stood around the line before, which is not said again at once. */
export function riff(persona: string, line: string, dice: () => number, last: readonly string[] = []): { line: string; around: string[] } {
  const r = RIFFS[persona];
  if (!r) return { line, around: [] };
  const pick = (all: readonly string[]): string => {
    const left = all.filter((s) => s === '' || !last.includes(s));
    return left[Math.min(left.length - 1, Math.floor(dice() * left.length))]!;
  };
  const [before, after] = [pick(r.openers), pick(r.closers)];
  return { line: [before, line, after].filter(Boolean).join(' '), around: [before, after] };
}
