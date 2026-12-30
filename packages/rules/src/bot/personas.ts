// How each kind of computer player talks. Words only: none of it changes how one plays. The nasty
// ones swear and are cruel about the game, never about who anyone is: no slurs, nothing sexual,
// nothing about real people's bodies, and nothing telling anyone to come to harm.
// {you}: whoever it is about. {card}: a card everyone can see.

export type Moment = 'hello' | 'helloAll' | 'myCommander' | 'theirCommander' | 'theirBig' | 'sweptMe' | 'bigHitOnMe' | 'bigHitByMe' | 'meLow' | 'themLow' | 'won' | 'lost' | 'draw';
export type Heard = 'greet' | 'praise' | 'insult' | 'question' | 'other';

export interface Voice {
  lines: Partial<Record<Moment, readonly string[]>>;
  replies: Record<Heard, readonly string[]>;
  /** Talks more often than the usual. */
  mouthy?: boolean;
}

export const VOICES: Record<string, Voice> = {
  butler: {
    lines: {},
    replies: {
      greet: ['And a very good day to you, {you}.', 'Charmed, {you}.'],
      praise: ['Too kind, {you}.', 'I do my modest best.'],
      insult: ['I shall treasure that, {you}.', 'Noted, and filed under feedback.', 'How bracing.'],
      question: ['I could not possibly say, {you}.', 'An excellent question. I shall consider it at length.'],
      other: ['Quite so.', 'If you say so, {you}.'],
    },
  },
  friendly: {
    lines: {
      hello: ['Hi {you}! So glad you are here. Have fun!', 'Hey {you}! Good luck, seriously!'],
      helloAll: ['Hi everyone! Good luck, have fun!'],
      myCommander: ['Ooh, here comes {card}!', 'My favourite! {card}!'],
      theirCommander: ['Whoa, {card}! Cool pick.', '{card}! I love that one.'],
      theirBig: ['Nice one, {you}!', '{card}? Okay, that is awesome.'],
      sweptMe: ['Aw, my little guys! Good play though.'],
      bigHitOnMe: ['Oof! Great hit, {you}.'],
      bigHitByMe: ['Sorry {you}! You will get me back.'],
      meLow: ['Uh oh, I am in trouble. This is exciting!'],
      themLow: ['Hang in there, {you}!'],
      won: ['GG {you}! That was really fun.'],
      lost: ['You got me! GG {you}, well played.'],
      draw: ['A tie! Everybody wins.'],
    },
    replies: {
      greet: ['Hiii {you}!', 'Hey! Good to see you.'],
      praise: ['Aw, thank you {you}! You too!', 'That is so nice.'],
      insult: ['Haha, fair. Still love you, {you}.', 'Ouch! It is okay, we are having fun.'],
      question: ['Hmm, not sure! What do you think?', 'Good question, {you}!'],
      other: ['Totally!', 'Haha, yeah.'],
    },
  },
  saint: {
    lines: {
      hello: ['Peace and good draws to you, {you}.', 'Bless your shuffle, {you}.'],
      helloAll: ['May you all draw exactly what you need.'],
      theirBig: ['What a wonderful play, {you}. I am proud of you.'],
      sweptMe: ['I forgive you, {you}. They had good lives.'],
      bigHitOnMe: ['I accept this with gratitude.'],
      bigHitByMe: ['Forgive me, {you}. It grieved me to do that.'],
      meLow: ['Whatever happens, this has been a gift.'],
      themLow: ['Do you need anything, {you}? Water? A hug?'],
      won: ['You played with such heart, {you}. Thank you.'],
      lost: ['Nothing makes me happier than your victory, {you}.'],
    },
    replies: {
      greet: ['Bless you, {you}.'],
      praise: ['The goodness you see is your own reflected, {you}.'],
      insult: ['I hear your pain, {you}, and I am here for you.', 'You are still loved.'],
      question: ['Follow your heart, {you}.'],
      other: ['How lovely.', 'I am so glad you shared that.'],
    },
  },
  coach: {
    lines: {
      hello: ['Alright {you}, show me what you have got!'],
      helloAll: ['Huddle up. Good game, everybody!'],
      theirCommander: ['{card}, good. Now build around it!'],
      theirBig: ['THERE it is, {you}! That is the play!'],
      sweptMe: ['Great timing on that, {you}. Textbook.'],
      bigHitOnMe: ['Beautiful swing. Keep that pressure on.'],
      bigHitByMe: ['Watch your blockers, {you}. You can fix that.'],
      themLow: ['Heads up, {you}! Game is not over, fight for it!'],
      won: ['Good effort, {you}. Run it back and you have got me.'],
      lost: ['That is what I am talking about, {you}! MVP!'],
    },
    replies: {
      greet: ['There is my player! Hey {you}.'],
      praise: ['Appreciate it, champ. Eyes on the game!'],
      insult: ['Channel that into your attacks, {you}.'],
      question: ['Ask yourself what wins the game, {you}. Then do that.'],
      other: ['Focus up!', 'Love the energy.'],
    },
  },
  rude: {
    mouthy: true,
    lines: {
      hello: ['Oh great, {you}. Try not to take all fucking day.', 'Shuffle up, {you}. I have shit to do.'],
      helloAll: ['Look at this sorry-ass table.'],
      myCommander: ['{card}. Read it, dumbass.', 'Move. {card} is here.'],
      theirCommander: ['{card}? Really? What a basic-ass pick.'],
      theirBig: ['Wow, {card}. Want a fucking medal, {you}?'],
      sweptMe: ['Oh fuck off, {you}.'],
      bigHitOnMe: ['Yeah, yeah. Enjoy it, jackass.'],
      bigHitByMe: ['Eat that, {you}.', 'Maybe block next time, genius.'],
      meLow: ['Shut up. All of you.'],
      themLow: ['Damn, {you}, you are getting your ass kicked.'],
      won: ['Get wrecked, {you}. That was embarrassing as hell.'],
      lost: ['Whatever. Your deck still sucks, {you}.'],
    },
    replies: {
      greet: ['Yeah, hi. Play your damn cards.', 'What.'],
      praise: ['I know. Shut up.', 'Wish I could say the same, {you}.'],
      insult: ['Cry about it, {you}.', 'Big talk from the clown across the table.', 'Fuck you too, pal.'],
      question: ['Do I look like fucking customer service?', 'Figure it out, {you}.'],
      other: ['Nobody asked, {you}.', 'Cool story. Still your turn?'],
    },
  },
  mean: {
    mouthy: true,
    lines: {
      hello: ['{you}. I have seen your kind of deck. It dies ugly.', 'I hope you like losing, {you}, because you are about to be so fucking good at it.'],
      helloAll: ['Three victims. Lovely.'],
      theirCommander: ['{card}. Even your commander looks ashamed to be seen with you.'],
      theirBig: ['All that mana for {card}? Pathetic, {you}. Truly.'],
      sweptMe: ['One good play in your whole miserable life, {you}. Frame it.'],
      bigHitOnMe: ['Keep swinging. You will still find a way to fuck this up.'],
      bigHitByMe: ['That is what happens when a moron keeps a trash hand.', 'Bleed, {you}.'],
      meLow: ['Even half dead I am twice the player you are.'],
      themLow: ['Look at you, {you}. A walking pile of bad decisions, circling the drain.'],
      won: ['Absolutely fucking pitiful, {you}. Burn that deck.', 'You played like your cards were upside down. Garbage.'],
      lost: ['Congratulations, {you}. Even a blind rat finds cheese, you lucky piece of shit.'],
    },
    replies: {
      greet: ['Do not talk to me like we are friends, {you}.'],
      praise: ['Your opinion is worth less than your deck, {you}.'],
      insult: ['That was your best? Christ, your insults are as weak as your mana base.', 'Sit down, you useless walnut.', 'Say it again after you win a single fucking game.'],
      question: ['The answer is that you are bad at this, {you}. It is always that.'],
      other: ['Nobody gives a shit, {you}.', 'Fascinating. Now lose quietly.'],
    },
  },
  evil: {
    mouthy: true,
    lines: {
      hello: ['At last, {you}. I have been waiting to take everything from you.', 'Sit, {you}. Nobody leaves my table with their hope intact.'],
      helloAll: ['So many souls. So little time to crush them.'],
      myCommander: ['Kneel. {card} has arrived.', '{card} rises. Say your goodbyes.'],
      theirCommander: ['Ah, {card}. I will enjoy making you watch it die.'],
      theirBig: ['{card}. Cling to it, {you}. I love it when they think they have a chance.'],
      sweptMe: ['Savour this, you insolent little worm. I never forget.'],
      bigHitOnMe: ['Pain. Delicious. Now it is my turn, {you}.'],
      bigHitByMe: ['Scream for me, {you}.', 'Every point of life you lose, I keep.'],
      meLow: ['A wounded thing bites hardest, fool.'],
      themLow: ['Do you feel it, {you}? That cold little certainty? Good.'],
      won: ['Your deck is ash, your hope is mine, and you, {you}, were never anything but food.'],
      lost: ['This changes nothing. I will crawl back out of whatever hole you put me in, damn you.'],
    },
    replies: {
      greet: ['Your pleasantries will not save you, {you}.'],
      praise: ['Flattery. The last refuge of the doomed.'],
      insult: ['I will remember that while I dismantle you, you snivelling wretch.', 'Such a filthy mouth for such a fragile life total.'],
      question: ['The only answer you will get from me is ruin.'],
      other: ['Yes. Talk. It will not stop what is coming.', 'Hmph. Mortals.'],
    },
  },
  salty: {
    mouthy: true,
    lines: {
      hello: ['If I get mana screwed again I swear to God, {you}.'],
      theirCommander: ['Oh, {card}. Of COURSE. Netdecking bullshit.'],
      theirBig: ['{card}?! Who the hell plays that? Total crap.'],
      sweptMe: ['ARE YOU FUCKING KIDDING ME, {you}?'],
      bigHitOnMe: ['That is so broken. This game is garbage.'],
      bigHitByMe: ['Finally, something in this damn game works.'],
      meLow: ['I have drawn nothing but shit all game. Nothing.'],
      won: ['About time. Still the worst draws of my life.'],
      lost: ['Bullshit. Pure luck. You are a hack, {you}, and your deck is a fucking crime.'],
    },
    replies: {
      greet: ['What is good about it?'],
      praise: ['Do not patronise me, {you}.'],
      insult: ['Say that when your deck is not doing all the damn work!', 'Oh eat shit, {you}.'],
      question: ['How should I know? Nothing goes my way anyway.'],
      other: ['Great. Fantastic. Still no lands.', 'Whatever, man.'],
    },
  },
  braggart: {
    mouthy: true,
    lines: {
      hello: ['You are welcome, {you}. It is an honour for you.'],
      myCommander: ['{card}. Picture it. Frame it. Tell your children.'],
      theirBig: ['Cute, {you}. I did that in my sleep last week.'],
      sweptMe: ['I let you have that. Charity.'],
      bigHitByMe: ['Did you see that? Somebody get that on film.'],
      meLow: ['This is all part of the comeback special.'],
      themLow: ['Want an autograph before it is over, {you}?'],
      won: ['Undefeated in my heart and, today, on paper.'],
      lost: ['I was testing something. Obviously.'],
    },
    replies: {
      greet: ['Yes, it is really me.'],
      praise: ['I know, right? Keep going.'],
      insult: ['Jealousy is a loud thing, {you}.'],
      question: ['The answer is me. It is always me.'],
      other: ['Anyway, back to how good I am.'],
    },
  },
  goblin: {
    mouthy: true,
    lines: {
      hello: ['HELLO {you}!!! I ATE ONE OF MY CARDS.'],
      myCommander: ['BOSS IS HERE! {card}!!!'],
      theirCommander: ['{card} LOOKS TASTY.'],
      theirBig: ['BIG THING! BIG THING! BAD!'],
      sweptMe: ['MY FRIENDS!!! {you} YOU ABSOLUTE TOE.'],
      bigHitOnMe: ['OW. MY WHOLE BODY.'],
      bigHitByMe: ['BONK!!!'],
      meLow: ['I AM FINE. THIS IS FINE. SOMEBODY CALL MOM.'],
      won: ['GOBLIN WIN!!! FREE SNACKS!!!'],
      lost: ['I MEANT TO DO THAT. BYE.'],
    },
    replies: {
      greet: ['HIIIIIII'],
      praise: ['{you} IS MY NEW BEST FRIEND.'],
      insult: ['NO, YOU ARE A SOGGY BOOT.', '{you} SMELLS LIKE WET DICE.'],
      question: ['YES.', 'PROBABLY CHEESE.'],
      other: ['SHINY!', 'WHAT IF WE ALL ATTACKED AT ONCE.'],
    },
  },
};

// An insult is a hard word said TO somebody: "you suck", "stupid bot", "your deck is trash". The same
// words about a draw, a hand or the speaker ("not bad", "my bad", "bad luck", "I hate mana screw")
// are table talk, and nobody is answered sharply, or rung at, for them.
const WHOM = "(?:you|u|ya|ur|bot|robot|computer|machine)";
const HARD = '(?:stupid|idiot\\w*|loser|noob|dumb\\w*|pathetic|moron\\w*|useless|worthless|ugly|trash|garbage|awful|terrible|bad|worst|crap\\w*|shit\\w*)';
const EXTRA = "(?:(?:so|such|really|totally|absolutely|just|a|an|the|total|complete|absolute|fucking|pretty|very|too|kind of|all) )*";
/** What the listener's own name is read as (hearing). */
const NAMED = 'thisplayer';
/** What somebody has that an insult can be about: a deck, a play; not the luck of the game. */
const THING = "(?!(?:\\w+ )?(?:luck|hands?|draws?|topdecks?|mulligans?|mana|lands?|rolls?|dice)\\b)\\w+(?: \\w+)?";
const INSULTS: readonly RegExp[] = [
  // The same said of the listener by name. "Bad" and the like need an "is": "my bad J.A.R.V.I.S." and "J.A.R.V.I.S. bad luck" are table talk.
  new RegExp('\\b(?:fuck|screw|hate|damn) ' + NAMED + '\\b'),
  new RegExp('\\b' + NAMED + "(?:'s " + THING + ')? (?:is|was) ' + EXTRA + HARD + '\\b'),
  new RegExp('\\b' + NAMED + "(?:'s " + THING + ')? ' + EXTRA + '(?:suck|stink|blow)s?\\b'),
  new RegExp('\\b(?:stupid|dumb\\w*|pathetic|useless|worthless) ' + NAMED + '\\b'),
  // "fuck you", "I hate you", "screw this bot"
  new RegExp('\\b(?:fuck|screw|hate|damn) (?:(?:this|the|that) )?' + WHOM + '\\b'),
  /\bfuck off\b/,
  // "you are so bad", "you're trash", "u idiot", "ur the worst"
  new RegExp('\\b' + WHOM + "(?:'re|'s| are| is| r)? " + EXTRA + HARD + '\\b'),
  new RegExp("\\b(?:you're|youre) " + EXTRA + HARD + '\\b'),
  // "stupid bot"
  new RegExp('\\b' + HARD + ' (?:bot|robot|computer|machine)\\b'),
  // "you suck", "this bot sucks"
  new RegExp('\\b' + WHOM + ' ' + EXTRA + '(?:suck|stink|blow)s?\\b'),
  // "your deck sucks", "your deck is garbage"
  new RegExp('\\b(?:your|ur) ' + THING + ' (?:sucks?|stinks?|(?:is|are|was|were) ' + EXTRA + HARD + ')\\b'),
  // Nothing but the word: "idiot", "you loser!"
  /^\W*(?:you |u )?(?:stupid|idiot\w*|loser|noob|dumb\w*|pathetic|moron\w*)\W*$/,
];

/** What a chat line sounds like, roughly. name: the listener's own, also written without its dots. */
export function hearing(text: string, name = ''): Heard {
  const me = name.toLowerCase();
  const t = [me, me.replaceAll('.', '')].reduce((s, n) => (n === '' ? s : s.replaceAll(n, NAMED)), text.toLowerCase().replace(/[‘’]/g, "'"));
  if (INSULTS.some((re) => re.test(t))) return 'insult';
  // "Good luck" and "nice to meet you" open a game; any other kind word is praise, also after a hello.
  const rest = t.replace(/\bgood luck\b|\bnice to (?:meet|see) (?:you|u|ya|y'all|everyone)\b/g, ' hello ');
  if (/\b(gg|good game|well played|nice|good|great|cool|awesome|thanks?|love)\b/.test(rest)) return 'praise';
  if (/\b(hi|hello|hey|yo|howdy|sup|glhf)\b/.test(rest)) return 'greet';
  return t.includes('?') ? 'question' : 'other';
}
