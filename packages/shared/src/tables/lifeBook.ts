// The three lives of Fortune's Road, written for it. Money is in thousands.
// What an event does: +n, -n; eN: N from everyone else; gN: N to everyone else; rN: salary up by N;
// m: a memory; kN: N for each child; KN: N to pay for each child; hN: N to pay by who owns a home.

export interface Life {
  name: string;
  /** The two ways to begin, the two lanes in the middle, the two roads at the end. */
  ways: readonly [school: string, work: string, family: string, open: string, calm: string, wild: string];
  simple: string;
  learned: string;
  homes: string;
  pets: string;
  trips: string;
  events: string;
  wild: string;
}
export const LIVES = {
  town: {
    name: 'A life in town', ways: ['College', 'Straight to work', 'Family Lane', 'The Open Road', 'The Quiet Way', 'The Cliff Road'],
    simple: 'Pizza cook:50|Bus driver:55|Barber:50|Mechanic:60|Mail carrier:55|Dog groomer:45|Plumber:65|Drummer:40',
    learned: 'Surgeon:120|Lawyer:110|Game designer:95|Architect:100|Teacher:80|Scientist:100|Pilot:105|Vet:90',
    homes: 'Mobile home:80:70:130|Flat over the pizza place:120:110:180|Cabin by the lake:160:120:280|House with a pool:220:200:340|Old farm:180:100:360|Penthouse:300:260:460|Houseboat:140:60:300',
    pets: 'Lazy bulldog|Three-legged cat|Talking parrot|Very old tortoise|Ferret in a jumper|Goat',
    trips: 'Two weeks at the beach|A road trip with no map|Northern lights|The world’s biggest ball of string|A balloon over the desert|A train across the country',
    events: `You win the chili cook-off|+30
Your phone falls into the soup|-10
The neighbours all come for your barbecue and bring presents|e10
You find a rare card in an old shoebox|+50
It is your turn to buy the pizza|g5
Your boss laughs at your joke|r10
A tree falls on the garage|h30
You finish a marathon, dead last, and never forget it|m
The children sell lemonade|k10
New shoes for every small foot|K5
Your sourdough goes viral|+40
Parking ticket. Another one|-10
You fix the office printer. People cheer|r5
The karaoke night goes too well|m
Somebody gives you a boat. You pay for the boat|-40
The tax office made a mistake, for once in your favour|+40
Your fantasy team wins the league|e10
The washing machine eats a wallet|-20
You sell your old comics|+30
School play: you cry, they film it|k5
The roof leaks right over the bed|h20
You back into the mayor’s car|-30
Raffle night: first prize|+20
You coach the little league to one glorious win|m`,
    wild: `Your odd invention is on every shelf|+150
You buy a racehorse. It dislikes running|-90
Oil in the garden! A little|+110
Your food truck rolls into the lake|-80
A distant aunt leaves you everything|+140
You bet on the wrong pumpkin|-60
You are the millionth customer|+100
Your start-up starts down|-100`,
  },
  realm: {
    name: 'A life in the realm', ways: ['Apprentice at the tower', 'Off with a sword', 'Hearth Lane', 'The Wanderer’s Path', 'The King’s Highway', 'The Dragon Pass'],
    simple: 'Tavern cook:50|Town guard:55|Miner:60|Hunter:50|Blacksmith:65|Ferryman:45|Sweetroll baker:55|Lute player:40',
    learned: 'Court wizard:120|Alchemist:100|Dragon scholar:110|Enchanter:105|High priest:90|Shipwright:95|Royal envoy:100|Healer:85',
    homes: 'Tent in the woods:80:70:130|Room above the tavern:120:110:180|Hut on the fjord:160:120:280|Manor with a garden:220:200:340|Haunted keep:180:100:360|Wizard’s tower:300:260:460|Hollow tree:140:60:300',
    pets: 'Small dragon|Loyal war dog|Grumpy owl|Mudcrab on a string|Goat that gives advice|Ghost cat',
    trips: 'The hot springs at midwinter|A sea voyage with singing|The tomb with the good paintings|A giant’s cheese feast|The flower fields in bloom|Three days lost in a mirror',
    events: `You return a lost amulet|+30
A chicken is hurt. The whole village is angry|-10
You sing at the inn and everyone throws coins|e10
A chest behind the waterfall|+50
Mead for the whole hall|g5
The jarl remembers your name|r10
A troll leans on your wall|h30
You hear the mountain sing at dawn|m
The children find mushrooms worth selling|k10
Small cloaks for a long winter|K5
Your potion cures the queen’s hiccups|+40
You step on a trap. It was your own|-10
The guild puts you in charge of the keys|r5
You dance with a bear, and it leads|m
You buy a map to a cave with another map in it|-40
The toll keeper is asleep|+40
You win the snowball war|e10
A fox runs off with your purse|-20
You sell dragon scales that were probably fish|+30
The children learn their first spell, on you|k5
Lightning finds your roof|h20
You insult a wizard in a language you do not speak|-30
Lucky at dice in the barracks|+20
You see two moons touch|m`,
    wild: `The dragon’s hoard has no dragon in it|+150
The dragon’s hoard has a dragon in it|-90
You pull a sword out of a stone and sell both|+110
Your ship is now a reef|-80
A ghost names you its heir|+140
You wager with a giant|-60
You are, it turns out, a duke|+100
Your magic beans were beans|-100`,
  },
  league: {
    name: 'A life in the league', ways: ['College ball', 'Overseas first', 'Home Court Lane', 'The Road Trip', 'The Veteran’s Way', 'The Buzzer-beater'],
    simple: 'Equipment manager:50|Mascot:45|Popcorn seller:50|Team bus driver:55|Sneaker designer:65|Halftime juggler:40|Ticket seller:50|Court painter:55',
    learned: 'Franchise star:120|Head coach:110|General manager:115|Sports doctor:100|Shooting coach:90|Commentator:95|Scout:85|Agent:105',
    homes: 'Camper by the arena:80:70:130|Flat over the gym:120:110:180|Cabin with a hoop:160:120:280|House with a half court:220:200:340|Old arena:180:100:360|Downtown penthouse:300:260:460|Team bus with beds:140:60:300',
    pets: 'Bulldog in a jersey|Very tall greyhound|Cat called Airball|Rooster mascot|Turtle on defence|Pig that fetches rebounds',
    trips: 'All-star weekend|Streetball under the bridge|A camp in the mountains|The hall of fame with grandpa|Courtside on another continent|Parade day',
    events: `Half-court shot for the fans, nothing but net|+30
Airball on live television|-10
You win the locker room free-throw contest|e10
A signed rookie card in the attic|+50
Rookies buy the doughnuts|g5
Your minutes go up|r10
You dunk on the garage hoop. It was holding the garage|h30
Your number is called out by the whole crowd|m
The children win three on three|k10
They outgrow their sneakers again|K5
Your shoe sells out|+40
Technical foul, for dancing|-10
The coach uses your play|r5
Triple overtime. You sleep for two days|m
You buy a hoverboard for the whole bench|-40
Playoff bonus|+40
You called the upset|e10
Your headband is fined|-20
You auction your lucky socks|+30
They want your autograph at the school|k5
A ball goes through every window|h20
You trash-talk the wrong grandmother|-30
Best dressed in the tunnel|+20
Your jersey hangs from the school’s ceiling|m`,
    wild: `Buzzer-beater from the logo|+150
The contract had small print|-90
Your podcast is bigger than the finals|+110
You invest in square basketballs|-80
A shoe deal for life|+140
You bet your car on a free throw|-60
Surprise trade, surprise bonus|+100
Your restaurant only serves victory|-100`,
  },
} as const satisfies Record<string, Life>;
export type LifeId = keyof typeof LIVES;
