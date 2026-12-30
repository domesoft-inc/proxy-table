// Writes bot-lines.txt for the shared Drive folder: a million different lines for each personality,
// each an opener, something the personality says, and two sign-offs. Run from the repository root:
//   npx tsx tools/bot-lines/generate.mjs [lines for each personality] [output file]
// A million each makes a file of about 1.3 GB; 20000 each is enough to try it, about 26 MB. Git
// ignores the file under any name that starts with bot-lines and ends with .txt.
// The same limits as the built-in lines: the nasty ones swear about the game, with no slurs, nothing
// sexual, nothing about who anyone is, and nothing telling anyone to come to harm.
import fs from 'node:fs';
import { once } from 'node:events';
import { VOICES } from '../../packages/rules/src/bot/personas.ts';
import { RIFFS } from '../../packages/rules/src/bot/riffs.ts';

const EACH = Number(process.argv[2] ?? 1_000_000);
const OUT = process.argv[3] ?? 'bot-lines.txt';
const list = (text) => text.trim().split('\n').map((l) => l.trim());

// For everyone: 2014 meme talk, tough-guy lines and cheesy movie lines of our own.
const MEME_OPENERS = list(`
  YOLO.
  Swag.
  Bruh.
  Challenge accepted.
  Not gonna lie.
  Real talk, fam.
  Plot twist:
  In a world of cardboard...`);
const MEME_CLOSERS = list(`
  #YOLO
  #swag
  Much cards. Very game. Wow.
  Cool story, bro.
  Y U NO DRAW?
  This deck's power level is over nine thousand.
  Keep calm and tap lands.
  *puts on sunglasses*
  *drops the mic*
  Epic win incoming.
  That's totally on fleek.
  I can has victory?
  I don't always win, but when I do, I mention it.
  One does not simply walk past my blockers.
  I came here to shuffle and chew bubblegum, and I'm out of bubblegum.
  This time... it's personal.
  I've got one card left to play: destiny.
  Some legends are born. Others are topdecked.
  You picked the wrong table on the wrong day.
  I'm too old for this mana screw.
  They said I couldn't win. They were very specific.
  The only thing I fold is my enemies.
  Hasta la bye-bye.
  Roll credits.`);

// Table talk of the sort anyone makes, between and after the game lines.
const CHATTER = list(`
  Anyway, what's everyone eating?
  I should really be in bed.
  Work was a lot today.
  Got any weekend plans?
  brb, grabbing a drink.
  My cat just walked across the table.
  Is it just me or is it cold in here?
  I swear I'm only staying for one game.
  Did anyone else see that show last night?
  My phone is at four percent.
  I need coffee.
  Pizza later?
  How's everybody doing, honestly?
  Monday can't come slow enough.
  My chair squeaks every time I move.
  Hang on, someone's at the door.
  I keep meaning to re-sleeve this deck.
  That's enough screen time for me after this.
  Traffic was awful earlier.
  I forgot I had laundry going.
  I tried a new burger place yesterday.
  My sleep schedule is completely wrecked.
  Did you see the weather this week?
  I still haven't done my taxes.
  My car is making that noise again.
  I've been playing way too much lately.
  What are you listening to these days?
  My boss scheduled a meeting about meetings.
  I'm thinking about getting a dog.
  Leftovers for dinner again.
  Anyone else's internet acting up?
  I finally cleaned my room. Well, half.
  The grocery bill is getting ridiculous.
  I should drink some water.
  My back hurts from this chair.
  Who's free next Friday?
  I've got an early morning tomorrow.
  I burned the toast earlier, twice.
  Somebody remind me to call my mom.
  I'm one snack away from a nap.
  That new game comes out soon, right?
  I lost my charger again.
  It's been a weird week.`);

// And talk that stands on its own, as an answer.
const TALK = {
  'reply greet': ['Doing alright. Just ate way too much.', 'Hey, how was work?', 'Good, good. How is your week going?', 'Been a long day, how about you?', 'Good to hear from you. What have you been up to?', 'Hey, you made it. Did you eat yet?'],
  'reply question': ['Is this about {card}?', 'Depends what {card} does next.', 'Probably this weekend, if I get the time.', 'I was just wondering the same thing.', 'Not sure. What would you do?', 'Honestly I would have to think about that over a snack.', 'Ask me again after this turn.', 'Depends on the day. Today, who knows.'],
  'reply other': ['Hang on, I am still reading {card}.', 'Has anyone actually read {card}?', 'I keep looking at {card}.', 'Same here, honestly.', 'That sounds exhausting.', 'Wait, seriously?', 'My cousin said the exact same thing.', 'Huh, never thought about it like that.', 'Lucky you.', 'Tell me about it.', 'Yeah, I get that.', 'Ha, same thing happened to me last week.', 'No way. Then what happened?', 'Fair enough. People are weird.'],
};

// For the ones who swear, on top of their own.
const FOUL = list(`
  Fucking hell.
  Absolute dogshit.
  What a goddamn joke.
  Holy fucking shit.
  Piss-poor, all of it.
  Total horseshit.
  Get your shit together.
  Fuck this noise.
  Damn it all to hell.
  What an ass-backwards mess.
  No shits given.
  Bloody fucking useless.
  Son of a bitch.
  Screw that shit sideways.`);
const SWEARS = ['rude', 'mean', 'evil', 'salty'];

// Irreverent topical jabs, for the same ones. The politician and the terrorists are the butt of
// each; nothing here is against a people or a faith, cheers an attack or touches its victims.
const EDGY = list(`
  Your deck has more bankruptcies than Trump.
  Trump would call that the greatest misplay, maybe ever, everybody's saying it.
  You build a mana base like Trump builds a wall: loudly, and it never gets finished.
  Even Trump would admit he lost to that. Actually no, he wouldn't, and neither will you.
  That hand is a bigger mess than a 3 a.m. Trump post.
  You're hiding behind those blockers like al-Qaeda in a damn cave.
  Al-Qaeda had better long-term planning than you, and look how that went for those assholes.
  Your board got wiped faster than an ISIS recruiter's browser history.
  ISIS called; even those dipshits think your strategy is backwards.
  That was the dumbest plan since some jackass thought joining ISIS had good benefits.
  Your game plan has collapsed harder than the goddamn caliphate.
  You've got the leadership skills of a terrorist middle manager in a drone's shadow.`);

const OWN = {
  butler: [`Sir.\nMadam.\nAt once.\nHark.\nSteady on.\nMercy.\nGood heavens.\nA word.\nQuite.\nSo.\nListen, if you would.\nAs foretold by the butler's union.`,
    `Your tea is getting cold.\nSuch amaze. Very service.\nI did not survive the Great Spoon Incident for this.\nThe name is Vis. Jar Vis.\nI shall polish my revenge.\nThat will be extra on the bill.\nI have buttled in warzones.\nMy moustache would be bristling, if I had one.\nNobody puts the good china in a corner.\nI serve justice, and also scones.\nDeal with it, politely.\nThe west wing shall hear of this.`],
  friendly: [`OMG.\nHeyyy.\nAdorbs.\nTotes.\nYasss.\nBestie.\nCool beans.\nEpic.\nSweet sauce.\nHigh key.\nAww yeah.\nHold up.`,
    `You're my hero, not even kidding.\nSuch friend. Very nice.\nTogether we are unstoppable!\nLove you to the graveyard and back.\nHugs not mill.\nLet's make this the best summer ever!\nI believe in the heart of the cards, and in you.\nNever give up, never surrender the snacks!\nThat's what friendship is, baby!\nPinky promise.\nYou had me at shuffle.\nAwesome sauce.`],
  saint: [`Behold.\nVerily.\nO friend.\nSweet soul.\nHearken.\nWith open arms.\nLo.\nIn humility.\nMy child.\nBe still.\nGlory be.\nHonestly, fam in the spirit.`,
    `Such blessing. Very peace.\nMay the odds be ever gentle.\nWith great mana comes great responsibility to share.\nI would take that mulligan for you.\nLove is the true win condition.\nI forgive you in advance, and in sequel.\nNo sinner left unshuffled.\nGo forth and be excellent.\nHeaven needs no sideboard.\nMy halo is on fleek.\nI kneel only to kindness.\nThe light in me salutes the lands in you.`],
  coach: [`Yo, team.\nBeast mode.\nGame face.\nNo excuses.\nHands in.\nDig deep.\nWhistle!\nAttention.\nBig moment.\nSpotlight.\nLegend time.\nBring it.`,
    `Pain is temporary, the match history is forever.\nDo you even tap, bro?\nWe ride at dawn, after warmups.\nYou miss every attack you don't declare.\nWinners draw cards. Champions draw conclusions.\nThis is our house!\nI've seen grown decks cry.\nOne more rep!\nSecond place is the first loser's cousin.\nGo big or go mulligan.\nSwag is earned in practice.\nTonight we dine on victory, then vegetables.`],
  rude: [`Sup, nerd.\nOi.\nBitch, please.\nHoney, no.\nLol.\nU mad?\nHa, damn.\nOh snap.\nFfs.\nMove.\nNewsflash, chief.\nHoly crap.`,
    `U mad bro?\nDeal with it, loser.\n#rekt\nGet on my level.\nProblem?\nLOL nope.\nYour deck called. It quit.\nI don't have time for this shit.\nCry me a damn river.\nHaters gonna hate, you're gonna lose.\nTalk to the sleeve.\nSorry not sorry.`],
  mean: [`Listen, champ.\nYikes.\nCringe.\nOh, honey.\nWow, just wow.\nLet's be honest.\nAww.\nPoor thing.\nSigh.\nFace it.\nRIP you.\nFacepalm.`,
    `#fail\nSuch bad. Very lose. Wow.\nYou just got absolutely rekt.\nI've seen better plays from a damn screensaver.\nEpic fail, as expected.\nNobody will remember your deck.\nI'm not locked in here with you. You're stuck losing to me.\nYou brought a butter knife to a sword fight, you muppet.\nYour best was garbage.\nGame over, and it was never close.\nOk, noob.\nYou're the tutorial level.`],
  evil: [`Fool.\nWretch.\nHa. Ha. Ha.\nSo, we meet again.\nExcellent.\nDestiny calls.\nHear me.\nWelcome to the end.\nInsolence.\nKneel.\nMuahaha.\nThe prophecy speaks.`,
    `All your base are belong to me.\nWe are not so different, you and I. I'm just winning.\nI expected nothing, and you delivered less.\nWitness the true power of the dark side of the table.\nYOLO, and in your case only barely.\nNo one can save you now, not even the sequel.\nI have monologued long enough. No I haven't.\nYour doom has a theme song.\nDamn you all, beautifully.\nThe night is mine, and so is your board.\nTick. Tock. Mortal.\nI will see you in the post-credits scene, weeping.`],
  salty: [`Bruh, what.\nOh hell no.\nSmh.\nFml.\nWow. Cool.\nI can't even.\nOh, for crying out loud.\nDude.\nLiterally.\nCome ON.\nJust kill me the vibe.\nThere it is.`,
    `(╯°□°)╯︵ ┻━┻\nI literally can't even.\n#rigged\nThanks, Obama-level shuffler.\nWorst. Game. Ever.\nMuch screwed. Very flood.\nMy luck is a cheesy villain and it never dies.\nI had plot armor and the damn plot changed.\nEvery hero falls, but why always me?\nThis is some grade-A crap.\nFirst world problems: zero lands.\nRage quit pending.`],
  braggart: [`Behold the GOAT.\nLegend here.\nSwag alert.\nCheck it, peasants.\nBoom.\nYeah, boi.\nStand back.\nCue my theme.\nLike a boss.\nHold my juice.\nFlex incoming.\nAs seen on TV.`,
    `Like a boss.\n#blessed\nSwag level: maximum.\nI'm the hero this table deserves.\nMy sunglasses have sunglasses.\nThey'll make a movie. I'll play me.\nNailed it.\nHaters to the left.\nI woke up like this: winning.\nToo legit to mulligan.\nThe chosen one has chosen himself.\nSuch skill. Very me. Wow.`],
  goblin: [`EPIC.\nRAWR.\nOM NOM.\nSWIGGITY.\nHULLO.\nDERP.\nCHEEZBURGER.\nWEEOO.\nBOOYAH.\nNYOOM.\nLEEROY!\nOH HAI.`,
    `RAWR MEANS I LOVE CARDS.\nI AM SO RANDOM LOL.\nTACOS!!!\nYOLO BUT FOR GOBLINS.\nMUCH GOBLIN. VERY BITE.\nI CAN HAS FROG?\nNINJA VANISH! (I AM STILL HERE)\nHOLD MY MUD.\nTHIS IS SPARTA-NISH.\nDO A BARREL ROLL!\nI DIDN'T CHOOSE THE GOB LIFE.\nBACON MUSTACHE!`],
};

const BUTLER_MOMENTS = {
  hello: ['At your service, {you}.'],
  helloAll: ['Good evening, everyone. The table is laid.'],
  myCommander: ['Allow me to present {card}.'],
  theirCommander: ['{card} has arrived. I shall take its coat.'],
  theirBig: ['{card}. Most impressive, {you}.'],
  sweptMe: ['The staff have all been dismissed at once. Very well.'],
  bigHitOnMe: ['A palpable hit, {you}.'],
  bigHitByMe: ['I do apologise for the mess, {you}.'],
  meLow: ['I find myself somewhat diminished.'],
  themLow: ['You look peaky, {you}.'],
  won: ['The evening concludes. Well played, {you}.'],
  lost: ['Victory is yours, {you}. I shall see to the dishes.'],
  draw: ['A draw. How very tidy.'],
};

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
const people = Object.entries(VOICES).map(([who, voice]) => {
  const bodies = [];
  const moments = { ...(who === 'butler' ? BUTLER_MOMENTS : {}), ...voice.lines };
  for (const [what, lines] of Object.entries(moments)) for (const line of lines) bodies.push([what, line]);
  for (const [heard, lines] of Object.entries(voice.replies)) {
    for (const line of new Set([...lines, ...RIFFS[who].replies[heard]])) bodies.push([`reply ${heard}`, line]);
  }
  for (const [what, lines] of Object.entries(TALK)) for (const line of lines) bodies.push([what, line]);
  const openers = [...list(OWN[who][0]), ...MEME_OPENERS];
  const closers = [...new Set([...list(OWN[who][1]), ...MEME_CLOSERS, ...CHATTER, ...(SWEARS.includes(who) ? [...FOUL, ...EDGY] : [])])];
  const total = bodies.length * openers.length * closers.length * (closers.length - 1);
  if (total < EACH) throw new Error(`${who} only has ${total}`);
  // A stride through all the combinations that shares no factor with their number: none comes twice,
  // and neighbouring lines are unalike.
  let step = Math.floor(total * 0.6180339887);
  while (gcd(step, total) !== 1) step++;
  return { who, bodies, openers, closers, total, step, at: 0 };
});

let longest = 0;
const next = (p) => {
  let n = p.at;
  p.at = (p.at + p.step) % p.total;
  const take = (size) => {
    const i = n % size;
    n = Math.floor(n / size);
    return i;
  };
  const [what, body] = p.bodies[take(p.bodies.length)];
  const opener = p.openers[take(p.openers.length)];
  const a = take(p.closers.length);
  let b = take(p.closers.length - 1);
  if (b >= a) b++;
  let line = `${opener} ${body} ${p.closers[a]} ${p.closers[b]}`;
  if (p.who === 'goblin') line = line.toUpperCase().replaceAll('{YOU}', '{you}').replaceAll('{CARD}', '{card}');
  if (line.length > longest) longest = line.length;
  return `${p.who} ${what} | ${line}\n`;
};

// How big it will be, from the first lines of each: said before the disk is filled.
const sample = Math.min(EACH, 1000);
const sampled = people.map((p) => ({ ...p })).reduce((sum, p) => sum + Array.from({ length: sample }, () => Buffer.byteLength(next(p))).reduce((a, b) => a + b, 0), 0);
const expected = sample > 0 ? (sampled / sample) * EACH : 0;
console.log(`Writing ${OUT}: about ${expected >= 1e9 ? (expected / 1e9).toFixed(2) + ' GB' : (expected / 1e6).toFixed(1) + ' MB'}.`);

const out = fs.createWriteStream(OUT);
out.write('# Made by tools/bot-lines/generate.mjs. One line each: personality moment | what to say\n');
let chunk = '';
// The personalities take turns, so that any piece of the file has all of them in it.
for (let i = 0; i < EACH; i++) {
  for (const p of people) chunk += next(p);
  if (chunk.length > 1 << 20) {
    if (!out.write(chunk)) await once(out, 'drain');
    chunk = '';
  }
}
out.end(chunk);
await once(out, 'finish');
console.log(`${EACH} lines for each of ${people.length} personalities, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB, longest ${longest} characters, combinations ${Math.min(...people.map((p) => p.total))} and up`);
