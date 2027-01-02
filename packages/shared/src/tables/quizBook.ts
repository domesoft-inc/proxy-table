// The questions of the Quizzard's Tower, written for it. Each list goes from easy to hard, a blank line
// between the three levels; each line is a question, its answer, and three that are wrong.
export interface Subject { name: string; colour: string; pack: string; text: string }
export const SUBJECTS: Readonly<Record<string, Subject>> = {
  magic: { name: 'Mana & Magic', colour: '#a06bff', pack: 'Magic', text: `
How many colours of mana are there?|Five|Four|Six|Seven
Which basic land gives green mana?|Forest|Swamp|Plains|Island
Which basic land gives red mana?|Mountain|Swamp|Plains|Island
How much life does a player start with in an ordinary two-player game?|20|30|40|25
Which ability lets a creature attack over those on the ground?|Flying|Trample|Haste|Vigilance
What do you do with a card to use its mana ability, most often?|Tap it|Exile it|Flip it|Reveal it
Which ability lets a creature attack the turn it comes in?|Haste|Reach|Ward|Menace
Which colour is best known for countering spells?|Blue|Green|Red|White
Which basic land gives black mana?|Swamp|Island|Mountain|Plains
How many cards do you draw for your opening hand?|Seven|Five|Six|Eight
Which card type can normally only be played on your own turn, one each turn?|Land|Instant|Artifact|Enchantment
What is a creature’s first number, before the slash?|Power|Toughness|Loyalty|Speed
Which basic land gives white mana?|Plains|Island|Forest|Mountain
Which basic land gives blue mana?|Island|Swamp|Plains|Forest
Which colour is best known for dragons and fire?|Red|White|Blue|Green
Which colour is best known for big beasts and extra mana?|Green|Blue|Black|White
Which colour brings creatures back from the graveyard most?|Black|Red|Blue|Green
Which colour is best known for angels and gaining life?|White|Red|Green|Blue
Where does a creature go when it dies?|The graveyard|Exile|The library|The hand
What is the deck called that you draw from during a game?|The library|The vault|The stack|The pool
What is a creature’s second number, after the slash?|Toughness|Power|Loyalty|Defence
Which card type can be cast at almost any time, even on another player’s turn?|Instant|Sorcery|Creature|Land
How many copies of one card may a normal deck have, basic lands aside?|Four|Three|Two|Five
What does {T} mean in the cost of an ability?|Tap this card|Trade this card|Take a turn|Throw it away
How many lands can you normally play each turn?|One|Two|Three|As many as you like
What does it mean to mulligan?|To take a new opening hand|To skip a turn|To give up|To swap decks
How much mana does a Llanowar Elves give when it is tapped?|One green|Two green|One of any colour|Three green
How much damage does Lightning Bolt deal?|3|2|4|5
What does Counterspell do?|Counters a spell|Draws three cards|Destroys a land|Untaps a creature
What can a creature with “defender” not do?|Attack|Block|Be tapped|Die
How much life does each player start with in a Commander game?|40|20|30|50
What do you win the game with most often?|Bringing the other’s life to 0|Having most lands|Drawing the most cards|Filling the graveyard
What happens if you must draw from an empty library?|You lose the game|You shuffle|You skip it|You lose 5 life
What is a Treasure token used for?|One mana of any colour|Two life|A card|A 1/1 creature
What is a Food token used for?|Gaining 3 life|Drawing a card|Making mana|Untapping a land
What is a Clue token used for?|Drawing a card|Gaining life|Making mana|Dealing damage
Which word means a card is removed from the game to a zone of its own?|Exile|Bury|Scry|Mill
What does it mean to mill a card?|Put it from the library into the graveyard|Draw it|Exile it from the hand|Shuffle it away
What is the legendary creature that leads a Commander deck called?|The commander|The captain|The general staff|The champion
Which colour does Shivan Dragon have?|Red|Black|Green|Blue

How many cards must a Commander deck have, the commander among them?|100|60|99|80
Which ability kills whatever the creature deals damage to?|Deathtouch|Lifelink|First strike|Infect
How much damage from one commander knocks a player out?|21|20|10|30
Which ability lets a creature block flyers without flying?|Reach|Vigilance|Defender|Flash
How many poison counters make a player lose?|Ten|Five|Seven|Twenty
Which ability means extra damage goes through to the player?|Trample|Menace|Double strike|Shroud
Which two colours are the guild Azorius on Ravnica?|White and blue|Blue and black|White and black|Blue and red
Who designed Magic: The Gathering?|Richard Garfield|Gary Gygax|Klaus Teuber|Steve Jackson
Which ability means a creature does not tap to attack?|Vigilance|Haste|Reach|Hexproof
Which ability gains you life equal to the damage dealt?|Lifelink|Deathtouch|Regenerate|Soulbond
Which plane is a land of gothic horror, with vampires and werewolves?|Innistrad|Kaladesh|Ixalan|Amonkhet
What do planeswalkers have instead of toughness?|Loyalty|Charge|Devotion|Wisdom
Which two colours are the guild Izzet?|Blue and red|Blue and green|Black and red|White and blue
Which two colours are the guild Rakdos?|Black and red|Red and white|Black and green|Blue and black
Which two colours are the guild Gruul?|Red and green|Green and white|Black and red|Blue and green
Which two colours are the guild Selesnya?|Green and white|White and blue|Green and blue|Red and white
Which two colours are the guild Dimir?|Blue and black|White and black|Blue and red|Black and green
Which two colours are the guild Boros?|Red and white|Black and red|White and green|Red and green
Which two colours are the guild Simic?|Green and blue|Blue and white|Green and black|Green and red
How many guilds are there on Ravnica?|Ten|Five|Eight|Twelve
Which planeswalker is best known for fire?|Chandra Nalaar|Jace Beleren|Liliana Vess|Gideon Jura
Which planeswalker is a mind mage in a blue cloak?|Jace Beleren|Ajani Goldmane|Garruk Wildspeaker|Sorin Markov
Which planeswalker is a lion-like cat man?|Ajani|Gideon|Tibalt|Dack
Which planeswalker is best known for raising the dead?|Liliana Vess|Nissa Revane|Chandra Nalaar|Elspeth Tirel
Which planeswalker is an elf bound to the land?|Nissa Revane|Liliana Vess|Kaya|Narset
Which elder dragon schemed to become a god in War of the Spark?|Nicol Bolas|Ugin|Chromium|Palladia-Mors
Which ability keeps opponents from targeting a creature?|Hexproof|Menace|Haste|Prowess
Which ability means a creature must be blocked by two or more?|Menace|Trample|Fear|Skulk
Which ability lets you cast a creature whenever you could cast an instant?|Flash|Haste|Cascade|Kicker
Which plane is inspired by Greek myth?|Theros|Amonkhet|Kaldheim|Eldraine
Which plane is inspired by ancient Egypt?|Amonkhet|Theros|Ixalan|Tarkir
Which plane is inspired by Norse myth?|Kaldheim|Eldraine|Zendikar|Lorwyn
Which plane is inspired by Japan?|Kamigawa|Tarkir|Ravnica|Alara
Which plane is a land of fairy tales and knights?|Eldraine|Innistrad|Zendikar|Mirrodin
Which plane has dinosaurs, pirates and vampire conquistadors?|Ixalan|Ikoria|Zendikar|Dominaria
Which plane is made of metal and was overrun by the Phyrexians?|Mirrodin|Kaladesh|Alara|Ravnica
What does “scry 2” let you look at?|The top two cards of your library|Two cards of a hand|Two cards of the graveyard|The bottom two cards
What does “cycling” let you do with a card in your hand?|Discard it to draw another|Cast it twice|Give it away|Play it face down
What does Sol Ring make when tapped?|Two colourless mana|One mana of any colour|Three colourless mana|Two red mana
How much mana does Black Lotus give?|Three of one colour|One of each colour|Two of one colour|Five colourless

In which year did Magic: The Gathering come out?|1993|1990|1996|1999
Which two colours are the guild Golgari?|Black and green|Red and green|White and green|Black and red
Which step comes right after untap?|Upkeep|Draw|Main|Combat
What is the famous set of nine costly cards from the first sets called?|Power Nine|Nine Titans|Mox Ring|Alpha Nine
Which plane is a whole world of one endless city?|Ravnica|Innistrad|Zendikar|Theros
Where do spells wait until they take effect?|The stack|The queue|The pile|The grave
Which three colours make up the shard Grixis?|Blue, black and red|White, blue and green|Red, green and white|Black, red and green
What does the sign {C} stand for in a mana cost?|Colourless mana|Any colour|Counter|Common mana
Which two colours are the guild Orzhov?|White and black|White and red|Blue and black|Black and green
What does a card with “storm” make for each spell cast before it this turn?|A copy of itself|A Treasure|A counter|An extra turn
Which Mox gives blue mana?|Mox Sapphire|Mox Jet|Mox Pearl|Mox Ruby
What are the giant colourless beings of the Blind Eternities called?|Eldrazi|Slivers|Phyrexians|Praetors
Which card of the Power Nine gives you another turn?|Time Walk|Timetwister|Ancestral Recall|Time Vault
How many cards does Ancestral Recall draw?|Three|Two|Four|Seven
Which Mox gives red mana?|Mox Ruby|Mox Jet|Mox Emerald|Mox Pearl
Which Mox gives black mana?|Mox Jet|Mox Pearl|Mox Sapphire|Mox Onyx
Which Mox gives white mana?|Mox Pearl|Mox Diamond|Mox Jet|Mox Opal
What is the first and smallest print run of Magic called?|Alpha|Beta|Unlimited|Arabian Nights
What was the first expansion of Magic called?|Arabian Nights|Antiquities|Legends|The Dark
Which three colours make up the shard Bant?|Green, white and blue|White, blue and black|Red, green and white|Blue, black and red
Which three colours make up the shard Esper?|White, blue and black|Blue, black and red|Green, white and blue|Black, red and green
Which three colours make up the shard Jund?|Black, red and green|Red, green and white|Blue, black and red|White, black and red
Which three colours make up the shard Naya?|Red, green and white|Green, white and blue|Black, red and green|Blue, red and white
Which khanate of Tarkir is blue, red and white?|Jeskai|Mardu|Abzan|Temur
Which khanate of Tarkir is white, black and green?|Abzan|Sultai|Temur|Jeskai
Which khanate of Tarkir is black, green and blue?|Sultai|Mardu|Abzan|Jeskai
Which khanate of Tarkir is red, white and black?|Mardu|Temur|Jeskai|Sultai
Which khanate of Tarkir is green, blue and red?|Temur|Abzan|Mardu|Sultai
What is the power and toughness of Emrakul, the Aeons Torn?|15/15|12/12|10/10|13/13
Which green creature grows with the number of card types in all graveyards?|Tarmogoyf|Noble Hierarch|Scavenging Ooze|Craterhoof Behemoth
Which company published Magic from the start?|Wizards of the Coast|Games Workshop|TSR|Steve Jackson Games
Which company bought Wizards of the Coast in 1999?|Hasbro|Mattel|Nintendo|Topps
Which ability lets you cast a cheaper card from the top of your library for free as you cast a spell?|Cascade|Storm|Affinity|Dredge
Which ability makes spells cost less for each artifact you control?|Affinity for artifacts|Metalcraft|Improvise|Convoke
Which ability lets your creatures help pay for a spell?|Convoke|Delve|Cascade|Evoke
Which ability pays for a spell with cards from your graveyard?|Delve|Dredge|Convoke|Escalate
Who was the artificer whose war with his brother Mishra tore Dominaria apart?|Urza|Karn|Tezzeret|Gerrard
What was the name of the flying ship of Gerrard and his crew?|Weatherlight|Skyship Predator|Golden Argosy|Parhelion
Which praetor of New Phyrexia is white?|Elesh Norn|Sheoldred|Jin-Gitaxias|Vorinclex
Which praetor of New Phyrexia is black?|Sheoldred|Urabrask|Elesh Norn|Vorinclex` },

  scrolls: { name: 'The Elder Scrolls', colour: '#8fb8d8', pack: 'The Elder Scrolls', text: `
In Skyrim, what are you called, who can take the souls of dragons?|Dragonborn|Nerevarine|Oblivion Walker|Hero of Kvatch
What does the first shout most players learn do?|Pushes things away|Breathes fire|Slows time|Calls a storm
Which city has the hall called Dragonsreach?|Whiterun|Riften|Solitude|Markarth
What are the undead Nords in the old tombs called?|Draugr|Falmer|Trolls|Atronachs
Which guild has its home under the city of Riften?|Thieves Guild|Companions|Dark Brotherhood|Bards College
Which warriors live in the hall Jorrvaskr?|Companions|Blades|Stormcloaks|Vigilants
On which mountain do the Greybeards live?|Throat of the World|Red Mountain|Mount Anthor|White-Gold Peak
What used to hurt the guard who cannot adventure any more?|An arrow in the knee|A troll’s bite|A fall|A cursed ring
In which game series do you explore Tamriel?|The Elder Scrolls|Dragon Age|The Witcher|Fable
Which race looks like lizards?|Argonians|Khajiit|Bretons|Imperials
Which shout is heard as “Fus Ro Dah”?|Unrelenting Force|Whirlwind Sprint|Become Ethereal|Clear Skies
What do thieves in Skyrim use to open a chest without its key?|A lockpick|A soul gem|A dragon scale|A sweetroll
What do you shout with in Skyrim?|Your Voice, or Thu’um|A horn|A magic staff|A mask
Which giant creatures are herded by giants in Skyrim?|Mammoths|Horkers|Trolls|Elk
Which cake is a favourite joke of guards across Tamriel?|Sweetroll|Boiled creme treat|Honey nut treat|Apple pie
Which war is fought in Skyrim besides the one against the dragons?|Stormcloaks against Imperials|Companions against the Blades|Elves against Orcs|Vampires against werewolves
What do you fill with the spirits of the slain to power enchantments?|Soul gems|Lockpicks|Glass bottles|Dragon bones
What colour is a health potion in Skyrim?|Red|Blue|Green|Yellow
What colour is a magicka potion in Skyrim?|Blue|Red|Green|Purple
What do you take from a dragon when it dies?|Its soul|Its eyes|Its fire|Its name
Which large tusked sea beasts lie on Skyrim’s northern shores?|Horkers|Mudcrabs|Slaughterfish|Netches
Which creatures do Companions of the Circle turn into?|Werewolves|Vampires|Bears|Trolls
Which race do Skyrim’s natives belong to?|Nords|Redguards|Bretons|Imperials
Which housecarl is given to you in Whiterun?|Lydia|Aela|Serana|Ysolda
What is Lydia sworn to carry?|Your burdens|Your sword|The Jarl’s crown|The dragonstone
Which green-skinned race lives in strongholds?|Orcs|Goblins|Argonians|Ogres
Which race comes from the deserts of Hammerfell?|Redguards|Khajiit|Nords|Dunmer
Which people are also called the Dunmer?|Dark elves|Wood elves|High elves|Snow elves
Which people are also called the Altmer?|High elves|Dark elves|Wood elves|Orcs
Which people are also called the Bosmer?|Wood elves|High elves|Dark elves|Dwarves
In Skyrim, what do you use a grindstone for?|Sharpening weapons|Brewing potions|Enchanting rings|Tanning leather
At which station do you mix potions?|Alchemy lab|Arcane enchanter|Forge|Smelter
What is written on the walls that teach you shouts?|Words of Power|Names of kings|Maps|Recipes
What is the money of Tamriel called?|Septims|Drakes of iron|Crowns of Ebon|Florins
In which village do you first reach safety in Skyrim, by the river?|Riverwood|Ivarstead|Rorikstead|Morthal
In which village are you about to lose your head at the start of Skyrim?|Helgen|Riverwood|Karthwasten|Dragon Bridge
What interrupts your beheading at the start of Skyrim?|A dragon|A thunderstorm|A rescue by bandits|A royal pardon
Which animal follows you as the faithful friend Meeko?|A dog|A horse|A fox|A goat
Which illegal drink is made from moon sugar?|Skooma|Sujamma|Flin|Mazte
What is the sugar that Khajiit caravans are known to trade?|Moon sugar|Sun sugar|Snow sugar|Star sugar

Which dragon is said to eat the world?|Alduin|Paarthurnax|Odahviing|Mirmulnir
Who leads the Stormcloaks?|Ulfric|Tullius|Balgruuf|Galmar
In which city is the seat of the Stormcloaks?|Windhelm|Solitude|Dawnstar|Falkreath
What were the Falmer before they lost their sight?|Snow elves|Wood elves|Dwarves|Giants
Which race looks like cats?|Khajiit|Argonian|Orc|Breton
Where is the school of mages in Skyrim?|Winterhold|Morthal|Markarth|Solitude
Which metal is Daedric armour made from?|Ebony|Iron|Silver|Corundum
What is the language of the shouts?|The dragons’|Old Nordic runes|Dwemer|Ayleid
On which island does Morrowind take place?|Vvardenfell|Solstheim|Auridon|Stros M’Kai
In which province does Oblivion take place?|Cyrodiil|Hammerfell|Morrowind|High Rock
Which emperor do you meet in the prison at the start of Oblivion?|Uriel Septim VII|Titus Mede II|Tiber Septim|Pelagius III
Who is the Daedric prince of madness?|Sheogorath|Sanguine|Molag Bal|Hircine
Who is the Jarl of Whiterun when you arrive?|Balgruuf the Greater|Elisif the Fair|Siddgeir|Laila Law-Giver
Which general leads the Imperial Legion in Skyrim?|Tullius|Rikke|Cipius|Pelagius
In which city is the Bards College?|Solitude|Whiterun|Riften|Windhelm
In which city is the seat of the Empire in Skyrim?|Solitude|Windhelm|Winterhold|Whiterun
Which Nord god’s worship was banned by the White-Gold Concordat?|Talos|Arkay|Kynareth|Mara
Who was Talos when he was a man?|Tiber Septim|Uriel Septim|Pelagius|Reman Cyrodiil
Which elven power made the Empire sign the White-Gold Concordat?|The Aldmeri Dominion|The Ayleids|The Dwemer|The Ashlanders
What are the secret police of the Aldmeri Dominion called?|Thalmor|Blades|Morag Tong|Penitus Oculatus
Who leads the Dark Brotherhood’s family in Skyrim at first?|Astrid|Cicero|Nazir|Gabriella
Which jester arrives with the coffin of the Night Mother?|Cicero|Nazir|Festus|Arnbjorn
Who is the leader of the Companions as you join them?|Kodlak Whitemane|Farkas|Vilkas|Skjor
Which two brothers of the Companions are twins?|Farkas and Vilkas|Skjor and Aela|Kodlak and Torvar|Ria and Athis
Who betrayed the Thieves Guild?|Mercer Frey|Brynjolf|Karliah|Delvin Mallory
Who recruits you to the Thieves Guild in Riften’s market?|Brynjolf|Vex|Maven Black-Briar|Mercer Frey
Which family runs Riften with its mead and its money?|The Black-Briars|The Silver-Bloods|The Battle-Borns|The Gray-Manes
Which two families of Whiterun cannot stand each other?|Battle-Borns and Gray-Manes|Black-Briars and Snow-Shods|Silver-Bloods and Forsworn|Cruel-Seas and Shatter-Shields
Which vampire woman do you free in Dawnguard?|Serana|Valerica|Elisif|Lydia
Who is the Daedric prince of knowledge, with many eyes and tentacles?|Hermaeus Mora|Vaermina|Peryite|Clavicus Vile
Who is the Daedric prince of the hunt?|Hircine|Boethiah|Malacath|Namira
Who is the Daedric prince of dusk and dawn?|Azura|Nocturnal|Meridia|Mephala
Who is the Daedric prince of domination, father of vampires?|Molag Bal|Mehrunes Dagon|Sanguine|Hircine
Who is the Daedric prince of revels and drink?|Sanguine|Sheogorath|Clavicus Vile|Peryite
Which Daedric prince do the Orcs follow?|Malacath|Boethiah|Hircine|Azura
Which Daedric prince has the talking dog Barbas?|Clavicus Vile|Hircine|Sanguine|Vaermina
Which of Tamriel’s provinces is the home of the Argonians?|Black Marsh|Elsweyr|Valenwood|High Rock
Which province is the home of the Khajiit?|Elsweyr|Black Marsh|Hammerfell|Summerset
Which province is the home of the Bretons?|High Rock|Hammerfell|Cyrodiil|Skyrim
Which online game lets thousands play in Tamriel together?|The Elder Scrolls Online|Blades|Legends|Redguard

Which old dragon teaches the Way of the Voice?|Paarthurnax|Durnehviir|Alduin|Viinturuth
Who is the mother that the Dark Brotherhood serves?|The Night Mother|Mother Sithis|Namira|The Pale Lady
To which Daedric prince does the Skeleton Key belong?|Nocturnal|Azura|Meridia|Mephala
In which year did Skyrim come out?|2011|2009|2013|2008
What is the name of the island in the Dragonborn add-on?|Solstheim|Summerset|Vvardenfell|Stros M’Kai
Which vampire lord is the villain of Dawnguard?|Harkon|Movarth|Miraak|Isran
Who was the first Dragonborn?|Miraak|Tiber Septim|Reman|Saint Alessia
Which city was carved by the Dwemer out of the rock?|Markarth|Riften|Whiterun|Windhelm
What is the name of the first game of the series, from 1994?|Arena|Daggerfall|Battlespire|Redguard
In which year did Morrowind come out?|2002|1998|2004|2006
Who is the hero reborn in Morrowind?|The Nerevarine|The Dragonborn|The Vestige|The Agent
Which Daedric prince leads the invasion in Oblivion?|Mehrunes Dagon|Molag Bal|Boethiah|Hermaeus Mora
What does “Dovahkiin” mean?|Dragonborn|Dragon slayer|Dragon priest|World-eater
What are the three words of Unrelenting Force?|Fus, Ro, Dah|Yol, Toor, Shul|Wuld, Nah, Kest|Feim, Zii, Gron
What are the three words of Fire Breath?|Yol, Toor, Shul|Fo, Krah, Diin|Fus, Ro, Dah|Tiid, Klo, Ul
What are the three words of Become Ethereal?|Feim, Zii, Gron|Wuld, Nah, Kest|Laas, Yah, Nir|Fo, Krah, Diin
Which shout drags dragons out of the sky?|Dragonrend|Marked for Death|Storm Call|Clear Skies
Which dragon do you trap in Dragonsreach?|Odahviing|Mirmulnir|Alduin|Sahloknir
Which dragon do you first slay at the western watchtower?|Mirmulnir|Sahloknir|Odahviing|Nahagliiv
Where do brave Nords go after death?|Sovngarde|Coldharbour|Apocrypha|The Soul Cairn
What is the realm of Hermaeus Mora called?|Apocrypha|Coldharbour|The Shivering Isles|Quagmire
What is the realm of Molag Bal called?|Coldharbour|Apocrypha|The Deadlands|Moonshadow
What is the realm of Sheogorath called?|The Shivering Isles|The Hunting Grounds|The Deadlands|Evergloam
What is the realm of Mehrunes Dagon called?|The Deadlands|Coldharbour|Quagmire|Evergloam
Who was the last heir of the Septims in Oblivion, hidden as a priest in Kvatch?|Martin|Jauffre|Baurus|Mankar
Who led the cult of the Mythic Dawn?|Mankar Camoran|Mannimarco|Umaril|Jauffre
What must be lit to keep the gates of Oblivion shut?|The Dragonfires|The Red Mountain|The White-Gold forge|The Beacon of Azura
Who is the King of Worms?|Mannimarco|Mankar Camoran|Vivec|Dagoth Ur
Who is the villain under Red Mountain in Morrowind?|Dagoth Ur|Almalexia|Umaril|Vivec
What are the three living gods of Morrowind together called?|The Tribunal|The Divines|The Triad|The House
Which poet-god lives in a city that bears his name in Morrowind?|Vivec|Sotha Sil|Almalexia|Nerevar
In which village do you step off the ship at the start of Morrowind?|Seyda Neen|Balmora|Ald’ruhn|Gnisis
What is the other name of the Dwemer?|Dwarves|Orcs|Snow elves|Giants
What is the heart under Red Mountain called?|The Heart of Lorkhan|The Heart of Akatosh|The Heart of Nerevar|The Heart of Kagrenac
Which add-ons did Morrowind get?|Tribunal and Bloodmoon|Shivering Isles and Knights|Dawnguard and Hearthfire|Redguard and Battlespire
Which Skyrim add-on lets you build a house?|Hearthfire|Dawnguard|Dragonborn|Homestead
In which year did Oblivion come out?|2006|2004|2008|2002
In which year did Daggerfall come out?|1996|1994|1998|2000
Who wrote the music of Morrowind, Oblivion and Skyrim?|Jeremy Soule|Inon Zur|Jesper Kyd|Hans Zimmer
Which company makes The Elder Scrolls?|Bethesda|BioWare|Obsidian|Blizzard` },

  hoops: { name: 'Above the Rim', colour: '#ff8a1f', pack: 'NBA', text: `
How many players of one basketball team are on the court?|Five|Six|Seven|Four
How many points is a free throw worth?|One|Two|Three|None
How high is the rim in the NBA?|10 feet|9 feet|11 feet|12 feet
Which team did Michael Jordan win six titles with?|Chicago Bulls|Washington Wizards|Detroit Pistons|New York Knicks
How long is the shot clock in the NBA?|24 seconds|30 seconds|20 seconds|35 seconds
Which team plays its home games in Boston?|Celtics|Nets|76ers|Hornets
Which player was known as Shaq?|Shaquille O’Neal|Hakeem Olajuwon|Patrick Ewing|Dwight Howard
How many quarters are in an NBA game?|Four|Two|Three|Five
How many points is a shot from behind the long arc worth?|Three|Two|Four|One
Which team plays its home games in Miami?|Heat|Magic|Hawks|Pelicans
Which animal is on the badge of the Chicago team?|A bull|A bear|A wolf|A hawk
What is it called when a player slams the ball down through the rim?|A dunk|A lay-up|A hook|A screen
Which team plays its home games in Chicago?|Bulls|Pistons|Bucks|Pacers
Which two NBA teams share the city of Los Angeles?|Lakers and Clippers|Kings and Warriors|Lakers and Suns|Clippers and Kings
Which team plays its home games in Dallas?|Mavericks|Rockets|Spurs|Thunder
Which team plays its home games in Houston?|Rockets|Spurs|Mavericks|Pelicans
Which team plays its home games in Toronto?|Raptors|Grizzlies|Bucks|Cavaliers
Which team plays its home games in Denver?|Nuggets|Jazz|Suns|Thunder
Which team plays its home games in Milwaukee?|Bucks|Bulls|Pacers|Timberwolves
Which team plays its home games in Phoenix?|Suns|Heat|Jazz|Spurs
Which team plays its home games in Utah?|Jazz|Nuggets|Blazers|Kings
Which team plays its home games in Philadelphia?|76ers|Nets|Wizards|Celtics
Which team plays at Madison Square Garden?|New York Knicks|Brooklyn Nets|Boston Celtics|Philadelphia 76ers
What do the letters NBA stand for?|National Basketball Association|North American Ballers Association|National Ball Alliance|New Basketball Association
What starts an NBA game?|A jump ball|A free throw|A coin toss|A throw-in
What is it called to run with the ball without dribbling?|Travelling|Charging|Goaltending|Screening
What colour is the NBA’s ball?|Orange|White|Red and blue|Yellow
What is a shot called that touches nothing but the net?|A swish|A brick|A bank shot|A dime
What is a pass called that leads straight to a basket?|An assist|A rebound|A steal|A block
What is it called to take the ball after a missed shot?|A rebound|An assist|A turnover|A pick
Which shoe brand made the Air Jordan?|Nike|Adidas|Reebok|Converse
Which number did Michael Jordan wear for most of his career?|23|32|45|33
Which player is called King James?|LeBron James|James Harden|James Worthy|Bronny James
Which player was nicknamed the Black Mamba?|Kobe Bryant|Kevin Garnett|Allen Iverson|Vince Carter
How long is a quarter in an NBA game?|12 minutes|10 minutes|15 minutes|8 minutes
How long is overtime in the NBA?|5 minutes|10 minutes|3 minutes|12 minutes
What does a team win for the title?|The Larry O’Brien Trophy|The Stanley Cup|The Lombardi Trophy|The Naismith Cup
Which weekend has the dunk contest?|All-Star Weekend|Opening Weekend|Draft Weekend|Finals Weekend
How many teams play in the NBA?|30|28|32|24
Into which two conferences is the NBA split?|East and West|North and South|American and National|Atlantic and Pacific

Who scored 100 points in one NBA game?|Wilt Chamberlain|Kobe Bryant|Michael Jordan|Elgin Baylor
How many points did Kobe Bryant score in his best game?|81|71|60|100
Who passed Kareem Abdul-Jabbar as the top scorer of all time in 2023?|LeBron James|Kevin Durant|Karl Malone|Stephen Curry
Which player is seen in outline on the NBA’s logo, as most people agree?|Jerry West|Larry Bird|Oscar Robertson|Bob Cousy
How many fouls send a player out of an NBA game?|Six|Five|Four|Seven
Which team did Stephen Curry join in 2009?|Golden State Warriors|Charlotte Hornets|Sacramento Kings|Phoenix Suns
What is it called to reach ten or more in three kinds of statistics?|Triple-double|Hat-trick|Three-pointer|Triple threat
From which country does Dirk Nowitzki come?|Germany|Poland|Austria|Serbia
Which two players were the great rivals of the 1980s in Boston and Los Angeles?|Larry Bird and Magic Johnson|Isiah Thomas and Karl Malone|Julius Erving and Moses Malone|Charles Barkley and John Stockton
Which player is known as the Greek Freak?|Giannis Antetokounmpo|Nikola Jokić|Luka Dončić|Kristaps Porziņģis
Which team won its first title in 2019?|Toronto Raptors|Denver Nuggets|Milwaukee Bucks|Los Angeles Clippers
With which team did Tim Duncan play his whole career?|San Antonio Spurs|Houston Rockets|Dallas Mavericks|Utah Jazz
Which team did LeBron James lead to the title in 2016?|Cleveland Cavaliers|Miami Heat|Los Angeles Lakers|Golden State Warriors
Which lead did Golden State lose in the 2016 Finals?|3–1|2–0|3–0|2–1
Which two teammates were known as the Splash Brothers?|Stephen Curry and Klay Thompson|Shaq and Kobe|LeBron James and Kyrie Irving|Dwyane Wade and Chris Bosh
For which team did Kobe Bryant play his whole NBA career?|Los Angeles Lakers|Charlotte Hornets|Philadelphia 76ers|Los Angeles Clippers
Which team did Dirk Nowitzki lead to the title in 2011?|Dallas Mavericks|Houston Rockets|San Antonio Spurs|Miami Heat
Which team did Hakeem Olajuwon win two titles with?|Houston Rockets|Orlando Magic|Toronto Raptors|New York Knicks
Which player was called The Answer?|Allen Iverson|Paul Pierce|Gary Payton|Tracy McGrady
Which player was called The Truth?|Paul Pierce|Ray Allen|Vince Carter|Jason Kidd
Which player was called The Mailman?|Karl Malone|John Stockton|Moses Malone|Charles Barkley
Which player was called The Admiral?|David Robinson|Tim Duncan|Patrick Ewing|Robert Parish
Which player was called The Glove for his defence?|Gary Payton|John Starks|Scottie Pippen|Bruce Bowen
Which player was called The Worm?|Dennis Rodman|Bill Laimbeer|Horace Grant|Toni Kukoč
Who was Michael Jordan’s best-known teammate?|Scottie Pippen|Charles Oakley|Clyde Drexler|Reggie Miller
In which film does Michael Jordan play with the Looney Tunes?|Space Jam|He Got Game|White Men Can’t Jump|Hoosiers
Which sport did Michael Jordan try in 1994?|Baseball|Golf|Football|Tennis
Which 7-foot-6 centre came from China to Houston?|Yao Ming|Yi Jianlian|Wang Zhizhi|Sun Yue
From which country does Nikola Jokić come?|Serbia|Croatia|Slovenia|Greece
From which country does Luka Dončić come?|Slovenia|Serbia|Croatia|Lithuania
From which country does Giannis Antetokounmpo come?|Greece|Nigeria|Turkey|Cyprus
Which French player was the first pick of the 2023 draft?|Victor Wembanyama|Rudy Gobert|Evan Fournier|Tony Parker
Which team took Victor Wembanyama?|San Antonio Spurs|Charlotte Hornets|Houston Rockets|Portland Trail Blazers
Which team did Kevin Durant join in 2016?|Golden State Warriors|Brooklyn Nets|Phoenix Suns|Miami Heat
Which team did Giannis lead to the title in 2021?|Milwaukee Bucks|Phoenix Suns|Atlanta Hawks|Brooklyn Nets
Which team won the title in 2023, its first?|Denver Nuggets|Miami Heat|Phoenix Suns|Memphis Grizzlies
How many seconds does a team have to bring the ball over half court?|8|10|5|12
How many seconds may an attacker stand in the painted area?|3|5|4|8
Which name did the U.S. Olympic team of 1992 get?|Dream Team|Redeem Team|Team of Stars|Golden Five
Which team took Magic Johnson as the first pick in 1979?|Los Angeles Lakers|Chicago Bulls|Boston Celtics|Detroit Pistons

Who invented basketball in 1891?|James Naismith|Abner Doubleday|William Morgan|Walter Camp
Which player has won the most NBA titles, at eleven?|Bill Russell|Sam Jones|Michael Jordan|Robert Horry
In which season did the NBA bring in the three-point line?|1979–80|1969–70|1985–86|1990–91
Which team won 73 games in the 2015–16 regular season?|Golden State Warriors|Chicago Bulls|San Antonio Spurs|Miami Heat
What did players first throw the ball into?|Peach baskets|Milk pails|Nets of rope|Barrels
Which player was called the Iceman?|George Gervin|Clyde Drexler|Walt Frazier|Reggie Miller
Which coach won eleven NBA titles?|Phil Jackson|Red Auerbach|Pat Riley|Gregg Popovich
In which city did the Lakers play before Los Angeles?|Minneapolis|Milwaukee|St. Louis|Syracuse
Who holds the record for the most assists in an NBA career?|John Stockton|Jason Kidd|Chris Paul|Magic Johnson
What was the home city of the SuperSonics?|Seattle|Portland|Vancouver|San Diego
Who was the first pick of the 2003 draft?|LeBron James|Carmelo Anthony|Dwyane Wade|Darko Miličić
Who was named MVP in both 2005 and 2006?|Steve Nash|Dirk Nowitzki|Kevin Garnett|Tim Duncan
Where were the Jazz at home before they moved to Utah?|New Orleans|Memphis|St. Louis|Kansas City
Where did the SuperSonics move in 2008?|Oklahoma City|Memphis|Charlotte|New Orleans
Where were the Grizzlies at home before Memphis?|Vancouver|Seattle|Buffalo|San Diego
Who holds the record for the most triple-doubles in an NBA career?|Russell Westbrook|Oscar Robertson|Magic Johnson|Jason Kidd
Who was the first to average a triple-double over an NBA season?|Oscar Robertson|Russell Westbrook|Wilt Chamberlain|Magic Johnson
Who was the youngest MVP, in 2011?|Derrick Rose|LeBron James|Kevin Durant|Dwight Howard
Who was the first MVP chosen by every single voter, in 2016?|Stephen Curry|LeBron James|Shaquille O’Neal|Michael Jordan
Who won the most MVP awards, with six?|Kareem Abdul-Jabbar|Michael Jordan|Bill Russell|Wilt Chamberlain
What was Kareem Abdul-Jabbar’s best-known shot?|The skyhook|The finger roll|The fadeaway|The teardrop
Who was Finals MVP in 2004 for the Detroit Pistons?|Chauncey Billups|Ben Wallace|Richard Hamilton|Rasheed Wallace
What were the rough Detroit Pistons of the late 1980s called?|Bad Boys|Motor City Five|Iron Wall|Showtime
What were the fast Lakers of the 1980s called?|Showtime|Fast Break|Run TMC|Lob City
Which three players were Run TMC?|Hardaway, Richmond and Mullin|Thomas, Malone and Cousy|Terry, Marion and Carter|Tripucka, McHale and Chambers
Who was picked before Michael Jordan at number two in 1984?|Sam Bowie|Hakeem Olajuwon|Charles Barkley|John Stockton
Who was the first pick of the 1984 draft?|Hakeem Olajuwon|Michael Jordan|Sam Bowie|Patrick Ewing
At which number was Kobe Bryant drafted in 1996?|13|1|5|20
Which team drafted Kobe Bryant before trading him?|Charlotte Hornets|Philadelphia 76ers|New Jersey Nets|Vancouver Grizzlies
At which number was Nikola Jokić drafted in 2014?|41|14|30|1
Who hit the corner three that saved Miami in Game 6 of the 2013 Finals?|Ray Allen|Chris Bosh|Mike Miller|Shane Battier
Who scored 13 points in 33 seconds against San Antonio in 2004?|Tracy McGrady|Yao Ming|Allen Iverson|Kobe Bryant
Which Miller scored 8 points in 9 seconds against the Knicks in 1995?|Reggie Miller|Andre Miller|Mike Miller|Brad Miller
Whose Game 7 shot bounced four times on the rim in 2019?|Kawhi Leonard’s|Kyle Lowry’s|Jimmy Butler’s|Joel Embiid’s
Who has coached the most wins in the NBA, passing Don Nelson in 2022?|Gregg Popovich|Phil Jackson|Pat Riley|Lenny Wilkens
Which league joined with the NBA in 1976?|ABA|NBL|CBA|BAA
What colours was the ball of the ABA?|Red, white and blue|Orange and black|Yellow and green|White only
In which year was the league founded that became the NBA?|1946|1936|1956|1950
How many titles did the Celtics win in a row from 1959 to 1966?|Eight|Six|Five|Ten
Who won the dunk contest of 2000 with his elbow in the rim?|Vince Carter|Tracy McGrady|Steve Francis|Kobe Bryant` },

  america: { name: 'Stars & Stripes', colour: '#e0402e', pack: 'America', text: `
How many states are there?|50|48|52|49
Who was the first president?|George Washington|John Adams|Thomas Jefferson|Benjamin Franklin
How many stripes are on the American flag?|13|50|12|15
On which day is Independence Day?|July 4|June 14|May 30|November 11
Which city is the capital?|Washington, D.C.|New York|Philadelphia|Boston
Which bird is the national emblem?|Bald eagle|Turkey|Golden eagle|Red-tailed hawk
In which city does the Statue of Liberty stand?|New York|Boston|Baltimore|Miami
Which state is the Grand Canyon in?|Arizona|Nevada|Utah|New Mexico
Which president is on the penny?|Abraham Lincoln|George Washington|Thomas Jefferson|Franklin Roosevelt
Which is the largest state?|Alaska|Texas|California|Montana
Which bird is eaten at Thanksgiving dinner?|Turkey|Goose|Duck|Pheasant
Which city is home to Hollywood?|Los Angeles|San Diego|Las Vegas|San Francisco
How many stars are on the American flag?|50|13|48|52
What are the colours of the American flag?|Red, white and blue|Red, white and green|Blue and yellow|Red, black and white
Which animal stands for the Republican Party?|Elephant|Donkey|Eagle|Bear
Which animal stands for the Democratic Party?|Donkey|Elephant|Horse|Bull
Where does the president live?|The White House|The Capitol|The Pentagon|Camp Liberty
Which state is known for Disney World and oranges?|Florida|California|Georgia|Hawaii
Which state is known for its potatoes?|Idaho|Iowa|Kansas|Maine
Which city is called the Big Apple?|New York|Chicago|Boston|Atlanta
Which city is called the Windy City?|Chicago|Denver|Dallas|Seattle
In which state is Las Vegas?|Nevada|Arizona|Utah|California
Which city has the Golden Gate Bridge?|San Francisco|San Diego|Seattle|Los Angeles
Which city is known for Mardi Gras?|New Orleans|Miami|Houston|Nashville
Which city has the Space Needle?|Seattle|Portland|Denver|Houston
In which month is Thanksgiving?|November|October|December|September
Who was president in the Civil War?|Abraham Lincoln|Andrew Jackson|Ulysses S. Grant|James Madison
Who gave the “I Have a Dream” speech?|Martin Luther King Jr.|Malcolm X|John F. Kennedy|Jesse Jackson
Which American first walked on the Moon?|Neil Armstrong|Buzz Aldrin|John Glenn|Alan Shepard
What is the American game with a bat and four bases?|Baseball|Cricket|Football|Lacrosse
What is the final game of the football season called?|The Super Bowl|The World Series|The Rose Cup|The Grand Final
Who refused to give up her seat on a bus in Montgomery in 1955?|Rosa Parks|Harriet Tubman|Coretta Scott King|Ruby Bridges
Which country did the thirteen colonies break away from?|Great Britain|France|Spain|The Netherlands
Which ocean is on the East Coast?|Atlantic|Pacific|Arctic|Indian
Which president is on the one-dollar bill?|George Washington|Abraham Lincoln|Thomas Jefferson|Benjamin Franklin
Who is the bearded man in the star-striped top hat?|Uncle Sam|Paul Bunyan|Johnny Appleseed|Yankee Doodle
Which ship brought the Pilgrims in 1620?|Mayflower|Santa María|Constitution|Discovery
How long is a president’s term?|Four years|Five years|Six years|Two years
What is the capital of Texas?|Austin|Houston|Dallas|San Antonio
What is the capital of California?|Sacramento|Los Angeles|San Francisco|San Diego

Who wrote most of the Declaration of Independence?|Thomas Jefferson|James Madison|Alexander Hamilton|John Adams
Which four presidents are carved into Mount Rushmore?|Washington, Jefferson, T. Roosevelt and Lincoln|Washington, Adams, Jefferson and Lincoln|Washington, Lincoln, Grant and F. Roosevelt|Jefferson, Jackson, Lincoln and Kennedy
Which state is the smallest?|Rhode Island|Delaware|Connecticut|New Jersey
From which country did the United States buy Alaska?|Russia|Canada|Great Britain|France
How many senators does each state have?|Two|One|Three|It depends on its people
In which city is the Liberty Bell?|Philadelphia|Boston|Washington, D.C.|Richmond
Which river is crossed by the bridges of St. Louis?|Mississippi|Ohio|Colorado|Hudson
Which state is called the Lone Star State?|Texas|Oklahoma|Tennessee|Wyoming
In which state is most of Yellowstone National Park?|Wyoming|Montana|Idaho|Colorado
In which city did the Wright brothers have their bicycle shop?|Dayton, Ohio|Kitty Hawk, North Carolina|Detroit, Michigan|Akron, Ohio
Which old road ran from Chicago to Santa Monica?|Route 66|Lincoln Highway|Route 1|Oregon Trail
Which president bought the Louisiana Territory?|Thomas Jefferson|James Monroe|Andrew Jackson|John Quincy Adams
Who is on the 100-dollar bill?|Benjamin Franklin|Ulysses S. Grant|Andrew Jackson|Alexander Hamilton
Who is on the 20-dollar bill?|Andrew Jackson|Alexander Hamilton|Abraham Lincoln|Ulysses S. Grant
Who is on the ten-dollar bill?|Alexander Hamilton|Thomas Jefferson|Andrew Jackson|Benjamin Franklin
How many members does the House of Representatives have that vote?|435|100|538|365
How many votes are there in the Electoral College?|538|435|270|500
What are the first ten amendments called?|Bill of Rights|Articles of Freedom|Federalist Papers|The Preamble
Which amendment protects free speech?|First|Second|Fifth|Tenth
Which amendment is about the right to bear arms?|Second|First|Fourth|Eighth
Which amendment ended slavery?|13th|15th|14th|10th
In which year was the Declaration of Independence signed?|1776|1789|1765|1801
In which year did the Civil War begin?|1861|1865|1850|1776
Who was the second president?|John Adams|Thomas Jefferson|James Madison|James Monroe
Who became president after Lincoln was shot?|Andrew Johnson|Ulysses S. Grant|Rutherford B. Hayes|James Buchanan
Who shot Abraham Lincoln?|John Wilkes Booth|Lee Harvey Oswald|Charles Guiteau|Leon Czolgosz
In which city was John F. Kennedy shot?|Dallas|Houston|Washington|Memphis
Which president resigned in 1974?|Richard Nixon|Gerald Ford|Lyndon Johnson|Jimmy Carter
Which president set up the first national wildlife refuge and gave the teddy bear its name?|Theodore Roosevelt|William Taft|Woodrow Wilson|Calvin Coolidge
Who led the Underground Railroad and freed many slaves?|Harriet Tubman|Rosa Parks|Sojourner Truth|Clara Barton
What is the capital of New York State?|Albany|New York City|Buffalo|Syracuse
What is the capital of Florida?|Tallahassee|Miami|Orlando|Tampa
What is the capital of Illinois?|Springfield|Chicago|Peoria|Rockford
Which is the highest mountain in America?|Denali|Mount Whitney|Mount Rainier|Pikes Peak
Which is the longest river in the United States?|Missouri|Mississippi|Colorado|Ohio
Which Great Lake lies wholly within the United States?|Lake Michigan|Lake Superior|Lake Erie|Lake Huron
Which state is the Sunshine State?|Florida|California|Arizona|Hawaii
Which state is the Garden State?|New Jersey|Georgia|Oregon|Vermont
Which state is the Peach State?|Georgia|South Carolina|Alabama|Florida
In which city did a famous tea party take place in 1773?|Boston|New York|Philadelphia|Charleston

Who wrote the words of The Star-Spangled Banner?|Francis Scott Key|John Philip Sousa|Irving Berlin|Julia Ward Howe
Which was the first state to ratify the Constitution?|Delaware|Virginia|Pennsylvania|Massachusetts
Which was the last state to join, in 1959?|Hawaii|Alaska|Arizona|New Mexico
Who was president for the longest time?|Franklin D. Roosevelt|Ronald Reagan|Dwight Eisenhower|Theodore Roosevelt
Which amendment gave women the vote?|19th|15th|21st|13th
What is the capital of South Dakota?|Pierre|Bismarck|Sioux Falls|Rapid City
Who was the first president to serve two terms that were not in a row?|Grover Cleveland|Benjamin Harrison|William McKinley|James Garfield
Which battle of 1863 was fought in Pennsylvania?|Gettysburg|Antietam|Shiloh|Vicksburg
Who led the great expedition to the Pacific together with William Clark?|Meriwether Lewis|Daniel Boone|Zebulon Pike|Kit Carson
Which state touches only one other state?|Maine|Florida|Washington|Rhode Island
How many justices sit on the Supreme Court?|Nine|Seven|Eleven|Twelve
Which is the deepest lake in the United States?|Crater Lake|Lake Superior|Lake Tahoe|Lake Michigan
Who is called the Father of the Constitution?|James Madison|John Adams|George Mason|John Jay
In which city was the Constitution written in 1787?|Philadelphia|New York|Boston|Annapolis
Who was the first Chief Justice?|John Jay|John Marshall|Oliver Ellsworth|Roger Taney
Who was the first woman on the Supreme Court?|Sandra Day O’Connor|Ruth Bader Ginsburg|Sonia Sotomayor|Elena Kagan
Who was the first Black justice of the Supreme Court?|Thurgood Marshall|Clarence Thomas|Frederick Douglass|William Hastie
Which president was the only one never elected president or vice president?|Gerald Ford|Chester Arthur|Andrew Johnson|John Tyler
Which president died after only a month in office?|William Henry Harrison|Zachary Taylor|James Garfield|Warren Harding
Who was president when the Panama Canal Zone was won?|Theodore Roosevelt|William McKinley|Woodrow Wilson|Grover Cleveland
Who was president at the end of the Second World War?|Harry S. Truman|Franklin D. Roosevelt|Dwight D. Eisenhower|Herbert Hoover
Who killed Alexander Hamilton in a duel?|Aaron Burr|James Monroe|Thomas Jefferson|Benedict Arnold
Which general betrayed the Americans at West Point?|Benedict Arnold|Horatio Gates|Charles Lee|Nathan Hale
Which battle of 1781 decided the War of Independence?|Yorktown|Saratoga|Bunker Hill|Trenton
Where did Lee surrender to Grant?|Appomattox Court House|Gettysburg|Richmond|Antietam
What was the capital of the Confederacy for most of the war?|Richmond|Atlanta|Charleston|Montgomery
At which fort did the Civil War begin?|Fort Sumter|Fort McHenry|Fort Knox|Fort Wagner
Over which fort did the star-spangled banner fly?|Fort McHenry|Fort Sumter|Fort Ticonderoga|Fort Monroe
What is the capital of Vermont?|Montpelier|Burlington|Concord|Augusta
What is the capital of Nevada?|Carson City|Las Vegas|Reno|Henderson
What is the capital of Kentucky?|Frankfort|Louisville|Lexington|Bowling Green
What is the capital of Washington State?|Olympia|Seattle|Spokane|Tacoma
Which state was a republic of its own before it joined in 1845?|Texas|Florida|Oregon|Utah
Which state broke away from another in 1863?|West Virginia|Kentucky|Missouri|Maine
Which state has a flag that is not a rectangle?|Ohio|Texas|Nevada|Rhode Island
Which state has a one-house parliament?|Nebraska|Vermont|Alaska|Wyoming
Which state has the fewest people?|Wyoming|Alaska|Vermont|North Dakota
Which is the oldest city in America founded by Europeans, from 1565?|St. Augustine|Jamestown|Plymouth|Santa Fe
Which was the first national park in the world?|Yellowstone|Yosemite|Grand Canyon|Sequoia
Where did the two halves of the first railroad across the continent meet in 1869?|Promontory Summit, Utah|Omaha, Nebraska|Cheyenne, Wyoming|Reno, Nevada` },

  eighties: { name: 'The Eighties', colour: '#ff4fd8', pack: 'The 80s', text: `
Which yellow circle ate dots in the arcades of the 1980s?|Pac-Man|Q*bert|Dig Dug|Frogger
Which cube with coloured sides did everyone try to solve?|Rubik’s Cube|Soma Cube|Tangram|Necker Cube
Which car travels through time in Back to the Future?|DeLorean|Mustang|Corvette|Camaro
Which lost alien wants to phone home in a 1982 film?|E.T.|ALF|Mork|Chewbacca
Who sang Like a Virgin?|Madonna|Cyndi Lauper|Whitney Houston|Janet Jackson
Who you gonna call in the 1984 film?|Ghostbusters|The A-Team|Gremlins|Goonies
Which plumber first got a Super game of his own in 1985?|Mario|Wario|Sonic|Mega Man
Which music channel went on the air in 1981?|MTV|VH1|CNN|BET
Which wall fell in 1989?|The Berlin Wall|Hadrian’s Wall|The Western Wall|The Great Wall
Who was president for most of the 1980s?|Ronald Reagan|Jimmy Carter|George H. W. Bush|Gerald Ford
What did people wear on their calves for dance and aerobics?|Leg warmers|Spats|Gaiters|Puttees
Which robots in disguise came out as toys in 1984?|Transformers|GoBots|Voltron|Zoids
Who sang Thriller?|Michael Jackson|Prince|Lionel Richie|Stevie Wonder
Which one-gloved star first did the moonwalk on TV in 1983?|Michael Jackson|Prince|David Bowie|James Brown
Which hero with a hat and whip first came to cinemas in 1981?|Indiana Jones|Han Solo|Allan Quatermain|Rambo
Which Jedi film came out in 1983?|Return of the Jedi|A New Hope|The Phantom Menace|The Last Jedi
Which ape throws barrels in a 1981 arcade game?|Donkey Kong|King Kong|Diddy Kong|Mighty Joe
Which princess does Link save in a 1986 game?|Zelda|Peach|Daisy|Samus
Which turtles live in the sewers and eat pizza?|Teenage Mutant Ninja Turtles|Battletoads|Koopa Troopas|Street Sharks
Who has the power of Grayskull?|He-Man|Lion-O|Conan|Optimus Prime
Who is the leader of the Autobots?|Optimus Prime|Megatron|Bumblebee|Starscream
Which little blue people live in mushrooms on Saturday-morning TV?|The Smurfs|The Snorks|The Gummi Bears|The Care Bears
Which bears had pictures on their bellies?|Care Bears|Gummi Bears|Berenstain Bears|Teddy Ruxpin
Which pastel ponies became a hit toy in the 1980s?|My Little Pony|Rainbow Brite|Lady Lovely Locks|Polly Pocket
Which portable player by Sony let you hear cassettes on the go?|Walkman|Discman|iPod|Boombox
Which tapes did people rent to see films at home?|VHS|DVD|Laserdisc|Super 8
Which Italian boxer does Sylvester Stallone play?|Rocky Balboa|Apollo Creed|Ivan Drago|Mickey Goldmill
Which creatures must never be fed after midnight?|Gremlins|Critters|Ghoulies|Ewoks
In which film does a boy learn karate by waxing cars?|The Karate Kid|Bloodsport|Footloose|No Retreat
Which film has navy pilots called Maverick and Goose?|Top Gun|Iron Eagle|Firefox|Red Dawn
Which green-slimed ghost flies through the hotel in Ghostbusters?|Slimer|Casper|Zuul|Gozer
Which talking car does Michael Knight drive?|KITT|Herbie|General Lee|Christine
What does Mr. T say he does for the fool?|Pity him|Fight him|Feed him|Thank him
Who sang Girls Just Want to Have Fun?|Cyndi Lauper|Madonna|Pat Benatar|Debbie Gibson
Which hairstyle is short in front and long at the back?|Mullet|Mohawk|Perm|Crew cut
Which colourful rubber bangles did Madonna’s fans wear by the armful?|Jelly bracelets|Slap bands|Friendship bands|Charm bracelets
Who ruled Britain as prime minister all through the 1980s?|Margaret Thatcher|John Major|Tony Blair|Edward Heath
Who married Prince Charles in 1981?|Diana Spencer|Sarah Ferguson|Camilla Parker|Anne Phillips
Which catlike heroes does Lion-O lead?|ThunderCats|SilverHawks|Swat Kats|Cats of Thunder
What did people say to drugs, in Nancy Reagan’s words?|Just say no|Never again|Stay away|Get lost

Which film has the line “Nobody puts Baby in a corner”?|Dirty Dancing|Footloose|Flashdance|Grease
Which drink changed its recipe in 1985 and changed it back within months?|Coca-Cola|Pepsi|Dr Pepper|7 Up
Which Nintendo console came to America in 1985?|NES|Super NES|Game Boy|Nintendo 64
Which band sang Livin’ on a Prayer?|Bon Jovi|Journey|Def Leppard|Poison
Who played the Terminator?|Arnold Schwarzenegger|Sylvester Stallone|Dolph Lundgren|Bruce Willis
Which dolls with yarn hair came with adoption papers?|Cabbage Patch Kids|Strawberry Shortcakes|Care Bears|Trolls
In which film do five students spend a Saturday in detention?|The Breakfast Club|Sixteen Candles|Pretty in Pink|Heathers
Which great concert for Ethiopia was held in London and Philadelphia in 1985?|Live Aid|Farm Aid|Woodstock|Monsters of Rock
Who sang Purple Rain?|Prince|Rick James|David Bowie|Lionel Richie
Which game of falling blocks was made in Moscow in 1984?|Tetris|Columns|Breakout|Arkanoid
Which home computer did Apple launch in 1984?|Macintosh|Lisa|Apple II|Newton
Which cartoon cat loves lasagna and got his own show in 1988?|Garfield|Heathcliff|Felix|Top Cat
Which band sang The Final Countdown?|Europe|Asia|Journey|Foreigner
Which band sang Don’t Stop Believin’?|Journey|Boston|Styx|Toto
Which band sang Africa?|Toto|Duran Duran|The Police|Men at Work
Which band sang Every Breath You Take?|The Police|U2|The Cure|Genesis
Which band sang Hungry Like the Wolf?|Duran Duran|Spandau Ballet|Wham!|Depeche Mode
Which band sang Down Under?|Men at Work|INXS|AC/DC|Crowded House
Which band made the album Back in Black?|AC/DC|Kiss|Def Leppard|Iron Maiden
Which band made the album Appetite for Destruction?|Guns N’ Roses|Mötley Crüe|Poison|Metallica
Who was the other half of Wham! beside George Michael?|Andrew Ridgeley|Curt Smith|Simon Le Bon|John Oates
Who sang Born in the U.S.A.?|Bruce Springsteen|John Mellencamp|Tom Petty|Billy Joel
Who sang I Wanna Dance with Somebody?|Whitney Houston|Janet Jackson|Donna Summer|Tina Turner
Who sang What’s Love Got to Do with It?|Tina Turner|Diana Ross|Aretha Franklin|Chaka Khan
Which cop does Bruce Willis play in a Los Angeles tower at Christmas?|John McClane|Martin Riggs|Axel Foley|Harry Callahan
Who plays Axel Foley in Beverly Hills Cop?|Eddie Murphy|Richard Pryor|Danny Glover|Arsenio Hall
Who skips school in a red Ferrari in 1986?|Ferris Bueller|Cameron Poe|Marty McFly|John Bender
In which film do four boys walk the railway tracks to find a body?|Stand by Me|The Goonies|The Outsiders|The Lost Boys
In which film do children follow One-Eyed Willy’s map?|The Goonies|Explorers|Stand by Me|The Monster Squad
In which film does Jack Nicholson go mad in a snowed-in hotel?|The Shining|Misery|Psycho|Batman
Which killer with knives on his glove comes in dreams?|Freddy Krueger|Jason Voorhees|Michael Myers|Pinhead
How many gigawatts does the DeLorean need?|1.21|2.21|1.12|88
How fast must the DeLorean go to travel through time?|88 miles an hour|80 miles an hour|100 miles an hour|121 miles an hour
Which bar in Boston is where everybody knows your name?|Cheers|MacLaren’s|The Bada Bing|Moe’s
Which furry alien from Melmac lives with the Tanners?|ALF|Mork|E.T.|Gizmo
Which two detectives wore pastel jackets in Miami?|Crockett and Tubbs|Cagney and Lacey|Starsky and Hutch|Simon and Simon
Which four older women shared a house in Miami?|The Golden Girls|Designing Women|The Facts of Life|Charlie’s Angels
Which home computer sold more than any other in the 1980s?|Commodore 64|Apple II|ZX Spectrum|Atari 800
Which Soviet leader brought glasnost and perestroika?|Mikhail Gorbachev|Leonid Brezhnev|Boris Yeltsin|Yuri Andropov
Which oil tanker ran aground off Alaska in 1989?|Exxon Valdez|Amoco Cadiz|Torrey Canyon|Atlantic Empress

What was the first music video shown on MTV?|Video Killed the Radio Star|Thriller|Take On Me|Girls on Film
Which mountain in Washington state erupted in 1980?|Mount St. Helens|Mount Rainier|Mount Baker|Mount Hood
Which space shuttle was lost in January 1986?|Challenger|Columbia|Discovery|Atlantis
Which band sang Take On Me?|a-ha|Duran Duran|Tears for Fears|Wham!
Which show’s last episode in 1983 drew over 100 million viewers in America?|M*A*S*H|Dallas|Cheers|Happy Days
Who shot J.R. in Dallas?|Kristin Shepard|Sue Ellen Ewing|Cliff Barnes|Bobby Ewing
Which country won the “Miracle on Ice” hockey game in 1980?|United States|Soviet Union|Canada|Finland
Which Stephen King novel of 1986 has a clown in the sewers?|It|Misery|Pet Sematary|Christine
Which handheld did Nintendo sell from 1989?|Game Boy|Game & Watch|Virtual Boy|Game Gear
In which city were the 1984 Summer Olympics?|Los Angeles|Seoul|Moscow|Montreal
Who directed Blade Runner?|Ridley Scott|James Cameron|John Carpenter|Paul Verhoeven
Which film won the Oscar for Best Picture of 1984, about a composer?|Amadeus|Chariots of Fire|Gandhi|Platoon
Which nuclear power station exploded in April 1986?|Chernobyl|Three Mile Island|Fukushima|Windscale
Over which islands did Britain and Argentina fight in 1982?|The Falklands|The Azores|The Canaries|The Bahamas
Which Beatle was shot in New York in December 1980?|John Lennon|George Harrison|Paul McCartney|Ringo Starr
Who shot at President Reagan in 1981?|John Hinckley Jr.|Mark David Chapman|Arthur Bremer|Lee Harvey Oswald
Which wreck did Robert Ballard find in 1985?|Titanic|Lusitania|Bismarck|Andrea Doria
Which planet did Voyager 2 fly past in August 1989?|Neptune|Uranus|Saturn|Pluto
Which comet came back in 1986?|Halley’s|Hale–Bopp|Encke’s|Hyakutake
Who was the first American woman in space, in 1983?|Sally Ride|Christa McAuliffe|Judith Resnik|Mae Jemison
Which film won Best Picture for 1988, with Dustin Hoffman as Raymond?|Rain Man|Tootsie|Platoon|Driving Miss Daisy
Who directed Platoon?|Oliver Stone|Stanley Kubrick|Francis Ford Coppola|Brian De Palma
Who directed E.T. the Extra-Terrestrial?|Steven Spielberg|George Lucas|Robert Zemeckis|Joe Dante
Who wrote the novel Neuromancer, from 1984?|William Gibson|Bruce Sterling|Philip K. Dick|Isaac Asimov
Who wrote Watchmen?|Alan Moore|Frank Miller|Neil Gaiman|Grant Morrison
Who wrote Beloved, which won the Pulitzer Prize in 1988?|Toni Morrison|Alice Walker|Maya Angelou|Anne Tyler
Which artist drew glowing babies and barking dogs in the New York subway?|Keith Haring|Jean-Michel Basquiat|Andy Warhol|Kenny Scharf
Which video game company crashed hard in 1983 after the game of E.T.?|Atari|Sega|Nintendo|Activision
In which desert state were unsold Atari cartridges buried?|New Mexico|Nevada|Arizona|Utah
Which company made Pac-Man and Galaga?|Namco|Taito|Konami|Capcom
Which 1987 game first had Little Mac box against Mike Tyson?|Punch-Out!!|Ring King|Knockout Kings|Best Fighter
On which day in October 1987 did share prices crash, 19th of the month?|A Monday|A Tuesday|A Thursday|A Friday
In which square in Beijing did students protest in 1989?|Tiananmen Square|Wangfujing Square|People’s Square|Forbidden Square
In which city were the 1988 Summer Olympics?|Seoul|Barcelona|Tokyo|Moscow
In which city were the 1988 Winter Olympics?|Calgary|Sarajevo|Lake Placid|Albertville
Which sprinter won four golds at the 1984 Olympics?|Carl Lewis|Ben Johnson|Edwin Moses|Calvin Smith
Who scored the “Hand of God” goal in 1986?|Diego Maradona|Pelé|Gary Lineker|Zico
Who became heavyweight champion at 20, in 1986?|Mike Tyson|Larry Holmes|Evander Holyfield|Michael Spinks
Which network began broadcasting in America in October 1986?|Fox|CNN|ESPN|HBO
Which 24-hour news channel began in June 1980?|CNN|Fox News|MSNBC|C-SPAN` },

  nineties: { name: 'The Nineties', colour: '#39e0a0', pack: 'The 90s', text: `
Which small egg-shaped toy had to be fed or it died?|Tamagotchi|Furby|Bop It|Skip-It
In which coffee shop do the six Friends meet?|Central Perk|Monk’s Café|Café Nervosa|The Max
Which band sang Smells Like Teen Spirit?|Nirvana|Pearl Jam|Soundgarden|Green Day
Which girl group sang Wannabe?|Spice Girls|TLC|Destiny’s Child|All Saints
Which blue hedgehog came to Sega in 1991?|Sonic|Shadow|Tails|Knuckles
Which were the first two Pokémon games sold in America?|Red and Blue|Gold and Silver|Ruby and Sapphire|Black and White
Which family has a son called Bart?|The Simpsons|The Flintstones|The Jetsons|The Griffins
Who was president for most of the 1990s?|Bill Clinton|George H. W. Bush|George W. Bush|Ronald Reagan
Which Sony console came out in the middle of the 1990s?|PlayStation|Xbox|Saturn|Dreamcast
Which young wizard first appeared in a book in 1997?|Harry Potter|Percy Jackson|Eragon|Merlin
Who sang …Baby One More Time?|Britney Spears|Christina Aguilera|Jessica Simpson|Mandy Moore
Which cloned sheep was born in 1996?|Dolly|Polly|Molly|Shaun
Which purple dinosaur sang I Love You on children’s TV?|Barney|Dino|Yoshi|Littlefoot
Which yellow Pokémon follows Ash around?|Pikachu|Psyduck|Meowth|Eevee
Which cowboy doll is Buzz Lightyear’s rival in a 1995 film?|Woody|Jessie|Stinky Pete|Bullseye
Which ship sinks in the biggest film of 1997?|Titanic|Poseidon|Lusitania|Britannic
Who plays Jack in Titanic?|Leonardo DiCaprio|Brad Pitt|Matt Damon|Johnny Depp
Which lion cub grows up to be king in a 1994 film?|Simba|Mufasa|Scar|Kovu
Which boy is left home alone at Christmas?|Kevin McCallister|Buzz McCallister|Richie Rich|Dennis Mitchell
Which genie did Robin Williams voice?|The one in Aladdin|The one in Shazam|The one in Kazaam|The one in DuckTales
Which coloured teenagers morph to fight Rita Repulsa?|Power Rangers|VR Troopers|Ninja Turtles|Captain Planet’s team
Which group sang I Want It That Way?|Backstreet Boys|NSYNC|98 Degrees|Boyz II Men
Which group did Justin Timberlake sing in?|NSYNC|Backstreet Boys|New Kids on the Block|Hanson
Which brothers sang MMMBop?|Hanson|Jonas Brothers|Bee Gees|Oasis
Which Spice Girl was Victoria Beckham?|Posh|Scary|Sporty|Baby
Which doll’s world did Aqua sing about in 1997?|Barbie’s|Polly Pocket’s|Raggedy Ann’s|Cabbage Patch’s
Which furry talking toy was the must-have of Christmas 1998?|Furby|Teddy Ruxpin|Tickle Me Elmo|Tamagotchi
Which red Muppet laughed when you squeezed him in 1996?|Elmo|Animal|Kermit|Telly
Which toy soaked everybody in summer with pumped-up water?|Super Soaker|Nerf Blaster|Slip ’n Slide|Pogo Ball
Which shoes with wheels did everyone skate on in the 1990s?|Inline skates|Heelys|Roller boots|Moon shoes
What did you have to do with a rented tape before you gave it back?|Rewind it|Dust it|Label it|Copy it
Which company sent everybody CDs to get them on the internet?|AOL|Google|Yahoo|Amazon
What did AOL say when mail came?|You’ve got mail|Mail is here|New message|Ding-dong
Which web giant began selling books online in 1995?|Amazon|eBay|Barnes & Noble|Borders
Which sponge moved into a pineapple in 1999?|SpongeBob|Patrick|Squidward|Sandy
Which babies went on adventures in Rugrats?|Tommy and Chuckie|Doug and Skeeter|Arnold and Gerald|Ren and Stimpy
Which rapper is the Fresh Prince of Bel-Air?|Will Smith|MC Hammer|Ice Cube|LL Cool J
Who sang U Can’t Touch This?|MC Hammer|Vanilla Ice|Kris Kross|Young MC
Who sang Ice Ice Baby?|Vanilla Ice|MC Hammer|Snow|Marky Mark
Who says “Eat my shorts”?|Bart Simpson|Eric Cartman|Beavis|Homer Simpson

Who wrote the Goosebumps books?|R. L. Stine|Stephen King|Christopher Pike|Roald Dahl
Which soft toys filled with pellets did people collect to grow rich?|Beanie Babies|Care Bears|Pound Puppies|Furbies
Which film made its dinosaurs with computers in 1993?|Jurassic Park|The Lost World|Godzilla|The Land Before Time
Which show was said to be about nothing?|Seinfeld|Frasier|Friends|Cheers
Which Nintendo console came out in 1996 with a three-pronged controller?|Nintendo 64|GameCube|Super NES|Virtual Boy
Who sang I Will Always Love You for The Bodyguard?|Whitney Houston|Mariah Carey|Celine Dion|Dolly Parton
In which film does green code run down the screens?|The Matrix|Hackers|Johnny Mnemonic|Tron
Which bug was everyone afraid of on New Year’s Eve 1999?|Y2K|Melissa|ILOVEYOU|Millennium worm
Which FBI partners hunt for aliens in The X-Files?|Mulder and Scully|Cooper and Truman|Benson and Stabler|Booth and Brennan
Which milk-cap game was played with slammers?|Pogs|Jacks|Marbles|Crossfire
Which dance with its own arm movements swept the world in 1996?|Macarena|Lambada|Electric Slide|Running Man
Which 1994 film has the line “Life was like a box of chocolates”?|Forrest Gump|Pulp Fiction|Speed|The Mask
Which four boys live in South Park?|Stan, Kyle, Cartman and Kenny|Hank, Dale, Bill and Boomhauer|Tommy, Chuckie, Phil and Lil|Ed, Edd, Eddy and Rolf
Which town does Buffy defend from vampires?|Sunnydale|Smallville|Riverdale|Twin Peaks
Which doctor does George Clooney play in ER?|Doug Ross|Mark Greene|John Carter|Peter Benton
What is the name of Ross and Monica’s family?|Geller|Green|Bing|Buffay
Which Friend sings Smelly Cat?|Phoebe|Rachel|Monica|Janice
What is George’s family name in Seinfeld?|Costanza|Benes|Kramer|Newman
Which Seinfeld character runs the soup stand with a shout?|The Soup Nazi|Newman|Puddy|Jackie Chiles
Which series asks who killed Laura Palmer?|Twin Peaks|The X-Files|Northern Exposure|Picket Fences
Which beach was guarded by David Hasselhoff?|Malibu, in Baywatch|Miami, in Flipper|Venice, in Pacific Blue|Waikiki, in Magnum
Which band made the album Nevermind?|Nirvana|Pearl Jam|Soundgarden|Alice in Chains
Which band made the album Ten?|Pearl Jam|Nirvana|Stone Temple Pilots|Green Day
Which band made the album Dookie?|Green Day|Blink-182|The Offspring|Weezer
Which band sang Wonderwall?|Oasis|Blur|Pulp|Suede
Who made the album Jagged Little Pill?|Alanis Morissette|Sheryl Crow|Fiona Apple|Tori Amos
Who sang My Heart Will Go On?|Celine Dion|Mariah Carey|Shania Twain|Whitney Houston
Who sang Livin’ la Vida Loca?|Ricky Martin|Enrique Iglesias|Marc Anthony|Lou Bega
Who sang No Diggity?|Blackstreet|Jodeci|Boyz II Men|Color Me Badd
Who made the album The Chronic?|Dr. Dre|Snoop Dogg|Tupac Shakur|Ice-T
Which rapper from Brooklyn was also Biggie Smalls?|The Notorious B.I.G.|Jay-Z|Nas|Big L
Which blocky crate-smashing marsupial starred on PlayStation?|Crash Bandicoot|Spyro|Ty|Sonic
Which archaeologist raids tombs from 1996?|Lara Croft|Samus Aran|Jill Valentine|Joanna Dark
Which fighter shouts “Hadouken”?|Ryu|Scorpion|Guile|Raiden
In which game does a voice say “Finish him”?|Mortal Kombat|Street Fighter II|Tekken|Killer Instinct
Which film spy stars in a famous Nintendo 64 shooter of 1997?|James Bond|Ethan Hunt|Jason Bourne|Austin Powers
Which two words follow “Show me” in Jerry Maguire?|the money|the way|the truth|the door
Which film has the twist that the boy sees dead people?|The Sixth Sense|The Others|Ghost|Scream
Which 1999 film was made to look like footage of lost students?|The Blair Witch Project|Scream|Final Destination|The Ring
What is the first rule of Fight Club?|You do not talk about it|No shoes|Two at a time|Bring a friend

Which year did Windows 95 go on sale?|1995|1994|1996|1997
Who won the men’s soccer World Cup of 1998?|France|Brazil|Germany|Italy
Which space telescope was launched in 1990?|Hubble|Kepler|Chandra|Spitzer
Which film won Best Picture for 1991, with Hannibal Lecter in it?|The Silence of the Lambs|Unforgiven|Bugsy|JFK
Who became president of South Africa in 1994?|Nelson Mandela|F. W. de Klerk|Desmond Tutu|Thabo Mbeki
Which shooter of 1993 sends a marine to the moons of Mars?|Doom|Quake|Duke Nukem 3D|Half-Life
Which figure skater was struck on the knee in January 1994?|Nancy Kerrigan|Tonya Harding|Kristi Yamaguchi|Michelle Kwan
Which computer beat chess champion Garry Kasparov in 1997?|Deep Blue|Watson|AlphaGo|HAL
Which band made the album OK Computer?|Radiohead|Oasis|Blur|Portishead
Which auction site began in 1995 as AuctionWeb?|eBay|Amazon|Craigslist|PayPal
Which comet came past in 1997, easily seen with the naked eye?|Hale–Bopp|Halley|Shoemaker–Levy 9|Encke
Who directed Pulp Fiction?|Quentin Tarantino|Martin Scorsese|David Fincher|Kevin Smith
In which year did Nirvana’s Kurt Cobain die?|1994|1992|1996|1998
In which year did Princess Diana die?|1997|1995|1999|1996
Which war did Operation Desert Storm belong to?|The Gulf War|The Kosovo War|The Somali war|The Falklands War
Which country did Iraq invade in August 1990?|Kuwait|Iran|Saudi Arabia|Jordan
In which year did the Soviet Union come to an end?|1991|1989|1993|1990
Who became president of Russia in 1991?|Boris Yeltsin|Vladimir Putin|Mikhail Gorbachev|Dmitry Medvedev
Which agreement brought peace to Northern Ireland in 1998?|The Good Friday Agreement|The Oslo Accords|The Dayton Agreement|The Easter Treaty
Which accord ended the war in Bosnia in 1995?|Dayton|Oslo|Camp David|Kyoto
Which colony did Britain hand back to China in 1997?|Hong Kong|Macau|Singapore|Taiwan
Who was prime minister of Britain from 1997?|Tony Blair|John Major|Gordon Brown|Neil Kinnock
In which white car did O. J. Simpson flee in 1994?|Ford Bronco|Jeep Cherokee|Chevrolet Blazer|Range Rover
Which special prosecutor looked into President Clinton?|Kenneth Starr|Robert Mueller|Archibald Cox|Lawrence Walsh
Which rover drove on Mars in 1997?|Sojourner|Spirit|Curiosity|Opportunity
Which comet crashed into Jupiter in 1994?|Shoemaker–Levy 9|Hale–Bopp|Hyakutake|Halley
Who invented the World Wide Web?|Tim Berners-Lee|Marc Andreessen|Vint Cerf|Bill Gates
Which browser did Marc Andreessen’s company launch in 1994?|Netscape Navigator|Internet Explorer|Opera|Lynx
Which two students founded Google in 1998?|Larry Page and Sergey Brin|Jerry Yang and David Filo|Bill Gates and Paul Allen|Steve Jobs and Steve Wozniak
Which coloured computer did Apple launch in 1998?|iMac|PowerBook|Newton|Lisa
Which film won Best Picture for 1993?|Schindler’s List|The Piano|The Fugitive|Philadelphia
Which film won Best Picture for 1998?|Shakespeare in Love|Saving Private Ryan|Life Is Beautiful|Elizabeth
Who directed Fargo?|The Coen brothers|David Lynch|Robert Altman|Quentin Tarantino
Who won the Nobel Prize in Literature in 1993?|Toni Morrison|Seamus Heaney|José Saramago|Günter Grass
Who bit Evander Holyfield’s ear in 1997?|Mike Tyson|Riddick Bowe|Lennox Lewis|George Foreman
Who broke Roger Maris’s home run record first in 1998?|Mark McGwire|Sammy Sosa|Barry Bonds|Ken Griffey Jr.
Which golfer won the Masters by twelve strokes in 1997?|Tiger Woods|Phil Mickelson|Greg Norman|Ernie Els
In which city were the 1992 Summer Olympics?|Barcelona|Atlanta|Seoul|Sydney
In which city were the 1996 Summer Olympics?|Atlanta|Barcelona|Sydney|Los Angeles
Which gymnast landed a vault on a hurt ankle in 1996?|Kerri Strug|Shannon Miller|Dominique Dawes|Mary Lou Retton` },

  noughties: { name: 'The 2000s', colour: '#3d8bff', pack: 'The 2000s', text: `
Which music player did Apple launch in 2001?|iPod|iPhone|iPad|Zune
Which ogre lives in a swamp in a 2001 film?|Shrek|Hulk|Sulley|Gru
Which Nintendo console is played by swinging its remote?|Wii|GameCube|DS|Switch
Who was president for most of the 2000s?|George W. Bush|Bill Clinton|Barack Obama|John Kerry
Who carries the One Ring to Mordor in the films that began in 2001?|Frodo|Bilbo|Legolas|Boromir
On which show did Simon Cowell judge America’s singers from 2002?|American Idol|The Voice|Star Search|Popstars
Which colourful plastic clogs were suddenly everywhere?|Crocs|Uggs|Heelys|Birkenstocks
Which phone did Apple launch in 2007?|iPhone|BlackBerry|Razr|Galaxy
Which site asked you to pick your Top 8 friends?|Myspace|Facebook|Friendster|LinkedIn
Which singer had a hit with Crazy in Love?|Beyoncé|Rihanna|Ciara|Alicia Keys
Which pirate captain does Johnny Depp play?|Jack Sparrow|Hector Barbossa|Hook|Will Turner
What stopped being called a planet in 2006?|Pluto|Neptune|Ceres|Mercury
Which fish is looked for in a Pixar film of 2003?|Nemo|Dory|Marlin|Bruce
Which school does Harry Potter go to in the films that began in 2001?|Hogwarts|Beauxbatons|Durmstrang|Camelot
Who is the voice of Donkey in Shrek?|Eddie Murphy|Mike Myers|Chris Rock|Martin Lawrence
Which family of superheroes did Pixar show in 2004?|The Incredibles|The Fantastic Four|Spy Kids|Sky High
Which small robot cleans up the Earth in 2008?|WALL·E|EVE|R2-D2|Johnny 5
Which rat cooks in Paris?|Remy|Stuart|Ralph|Jerry
Which superhero does Tobey Maguire play?|Spider-Man|Batman|Superman|Iron Man
Who played Iron Man from 2008?|Robert Downey Jr.|Chris Evans|Edward Norton|Christian Bale
Who is Hannah Montana when she is not on stage?|Miley Stewart|Lizzie McGuire|Raven Baxter|Alex Russo
Which school musical made Zac Efron famous?|High School Musical|Glee|Grease|Hairspray
Which brothers were a Disney Channel band?|Jonas|Hanson|Sprouse|Madden
Which rapper made The Real Slim Shady?|Eminem|50 Cent|Nelly|Ludacris
Who sang Hips Don’t Lie?|Shakira|Jennifer Lopez|Rihanna|Nelly Furtado
Who sang Umbrella?|Rihanna|Beyoncé|Ciara|Fergie
Who sang Poker Face?|Lady Gaga|Katy Perry|Kesha|Pink
Who sang I Kissed a Girl in 2008?|Katy Perry|Lady Gaga|Avril Lavigne|Pink
Who sang Sk8er Boi?|Avril Lavigne|Pink|Michelle Branch|Ashlee Simpson
Who sang SexyBack?|Justin Timberlake|Usher|Nelly|Chris Brown
Which site did Mark Zuckerberg start in 2004?|Facebook|Twitter|Myspace|LinkedIn
Which site took messages of 140 characters from 2006?|Twitter|Facebook|Tumblr|Flickr
Which free encyclopedia began in 2001?|Wikipedia|Encarta|Britannica|Answers.com
Which virtual pets came with a code for a website?|Webkinz|Beanie Babies|Furbies|Littlest Pet Shop
Which shoes had a wheel hidden in the heel?|Heelys|Crocs|Uggs|Vans
Which sheepskin boots were everywhere?|Uggs|Moon Boots|Timberlands|Doc Martens
Which island of penguins could children visit online?|Club Penguin|Neopets|Habbo Hotel|Webkinz World
Who was elected president in 2008?|Barack Obama|John McCain|Hillary Clinton|Mitt Romney
In which city did the Twin Towers stand until September 11, 2001?|New York|Boston|Washington|Chicago
Which hurricane flooded New Orleans in 2005?|Katrina|Rita|Andrew|Sandy

Which video site was started in 2005?|YouTube|Vimeo|Netflix|Hulu
Which branch does Michael Scott run in The Office?|Dunder Mifflin in Scranton|Initech in Austin|Wernham Hogg in Slough|Vance Refrigeration in Utica
Which band sang Mr. Brightside?|The Killers|Fall Out Boy|The Strokes|Franz Ferdinand
Which game lets you shred on a plastic guitar from 2005?|Guitar Hero|Rock Band|SingStar|Dance Dance Revolution
Who won eight gold medals at the 2008 Olympics?|Michael Phelps|Usain Bolt|Ryan Lochte|Ian Thorpe
Which online world of Azeroth opened in 2004?|World of Warcraft|EverQuest|RuneScape|Guild Wars
Which film of 2009 was set on the moon Pandora?|Avatar|Star Trek|District 9|Moon
Which flip phone by Motorola was known for being thin?|Razr|StarTAC|Sidekick|Chocolate
Who played the Joker in The Dark Knight?|Heath Ledger|Jack Nicholson|Jared Leto|Joaquin Phoenix
Which yellow wristbands did a charity sell from 2004?|Livestrong|Product Red|Pink Ribbon|Make Poverty History
Which series strands the people of Flight 815 on an island?|Lost|Survivor|Heroes|Prison Break
Which vampire does Bella love in Twilight?|Edward Cullen|Jacob Black|Damon Salvatore|Jasper Hale
What does Michael Scott like to say?|That’s what she said|How you doin’|Bazinga|D’oh
Which paper-company salesman farms beets?|Dwight Schrute|Jim Halpert|Stanley Hudson|Kevin Malone
Which prank does Jim play on Dwight’s stapler?|He puts it in Jell-O|He glues it down|He paints it|He mails it away
Who is the host of Survivor?|Jeff Probst|Ryan Seacrest|Phil Keoghan|Howie Mandel
Which Los Angeles agent has 24 hours to save the day?|Jack Bauer|Michael Westen|Sydney Bristow|Jason Bourne
Which doctor limps and pops pills at Princeton-Plainsboro?|Gregory House|Derek Shepherd|John Dorian|Perry Cox
At which hospital do J.D. and Turk work in Scrubs?|Sacred Heart|Seattle Grace|County General|St. Elsewhere
Which bar do Ted, Marshall, Lily, Barney and Robin sit in?|MacLaren’s|Cheers|Central Perk|Paddy’s Pub
Which bar does the gang of It’s Always Sunny run?|Paddy’s Pub|MacLaren’s|Moe’s|The Alibi
Which family loses its money and keeps the banana stand?|The Bluths|The Sopranos|The Griffins|The Fishers
Which family is at the heart of The Sopranos?|A mob family in New Jersey|Undertakers in Los Angeles|Cops in Baltimore|Lawyers in Boston
In which city is The Wire set?|Baltimore|Philadelphia|Detroit|Washington
Which nerds live across the hall from Penny?|Leonard and Sheldon|Howard and Raj|Ross and Chandler|Troy and Abed
Which band made the album American Idiot?|Green Day|Blink-182|Fall Out Boy|Sum 41
Which band made the album Hybrid Theory?|Linkin Park|Limp Bizkit|Korn|Evanescence
Which band sang Seven Nation Army?|The White Stripes|The Strokes|The Hives|The Black Keys
Which band sang Viva la Vida?|Coldplay|Keane|Snow Patrol|Travis
Who sang Gold Digger?|Kanye West|Jay-Z|50 Cent|Ludacris
Who sang In da Club?|50 Cent|Eminem|Nelly|Ja Rule
Who sang Bad Day?|Daniel Powter|James Blunt|Jason Mraz|John Mayer
Who sang You’re Beautiful?|James Blunt|Daniel Powter|James Morrison|David Gray
Which game puts you in charge of a household of little people?|The Sims|Spore|SimCity|Black & White
Which Grand Theft Auto is set in the 1980s, in a city like Miami?|Vice City|San Andreas|Liberty City Stories|Grand Theft Auto IV
Which soldier is the hero of Halo?|Master Chief|Marcus Fenix|Commander Shepard|Gordon Freeman
In which game do you fight giants on your horse Agro?|Shadow of the Colossus|God of War|Ico|Okami
Which puzzle game of 2007 promises cake?|Portal|Braid|BioShock|Half-Life 2
In which underwater city is BioShock set?|Rapture|Atlantis|Columbia|Arcadia
Which kingdom-crossing game put Donald and Goofy beside a boy with a key?|Kingdom Hearts|Epic Mickey|Final Fantasy X|Jak and Daxter

Which console launched with the first Halo in 2001?|Xbox|PlayStation 2|GameCube|Dreamcast
Which film won 11 Oscars at the 2004 ceremony?|The Return of the King|Gladiator|Chicago|Million Dollar Baby
Who won the first season of American Idol?|Kelly Clarkson|Ruben Studdard|Carrie Underwood|Justin Guarini
Which bank fell in September 2008?|Lehman Brothers|Goldman Sachs|Morgan Stanley|Wells Fargo
In which city were the 2004 Summer Olympics?|Athens|Sydney|Beijing|Turin
Which team broke an 86-year curse by winning the 2004 World Series?|Boston Red Sox|Chicago White Sox|Chicago Cubs|Cleveland Indians
Who wrote The Da Vinci Code?|Dan Brown|John Grisham|James Patterson|Michael Crichton
Which two robots landed on Mars in January 2004?|Spirit and Opportunity|Viking 1 and 2|Curiosity and Perseverance|Pathfinder and Sojourner
Which OutKast song tells you to shake it like a Polaroid picture?|Hey Ya!|Ms. Jackson|Roses|So Fresh, So Clean
Which handheld with two screens came out in 2004?|Nintendo DS|PSP|Game Boy Advance|N-Gage
Who created the character Borat?|Sacha Baron Cohen|Ricky Gervais|Steve Coogan|Mike Myers
What was the codename of the first version of Mac OS X sold in 2001?|Cheetah|Jaguar|Tiger|Panther
In which year did euro notes and coins come into people’s hands?|2002|1999|2000|2004
Which company, once seventh largest in America, went bankrupt in December 2001?|Enron|WorldCom|Tyco|Arthur Andersen
Which film won Best Picture for 2000?|Gladiator|Traffic|Chocolat|Erin Brockovich
Which film won Best Picture for 2008?|Slumdog Millionaire|Milk|Frost/Nixon|The Reader
Which film won Best Picture for 2007?|No Country for Old Men|There Will Be Blood|Juno|Atonement
Which film won Best Picture for 2005, to many people’s surprise?|Crash|Brokeback Mountain|Capote|Munich
Who directed The Departed?|Martin Scorsese|Clint Eastwood|Ridley Scott|Michael Mann
Who directed The Lord of the Rings?|Peter Jackson|Guillermo del Toro|Sam Raimi|Chris Columbus
Who made the film Spirited Away?|Hayao Miyazaki|Isao Takahata|Satoshi Kon|Mamoru Hosoda
Who won Best Actor for There Will Be Blood?|Daniel Day-Lewis|George Clooney|Johnny Depp|Viggo Mortensen
Who wrote The Kite Runner?|Khaled Hosseini|Yann Martel|Mohsin Hamid|Jhumpa Lahiri
Who wrote Life of Pi?|Yann Martel|Khaled Hosseini|Mark Haddon|Ian McEwan
Who wrote The Girl with the Dragon Tattoo?|Stieg Larsson|Henning Mankell|Jo Nesbø|Camilla Läckberg
In which year did the last Harry Potter book come out?|2007|2005|2009|2003
Which space shuttle was lost in February 2003?|Columbia|Challenger|Discovery|Atlantis
Who landed an airliner on the Hudson in January 2009?|Chesley Sullenberger|Jeffrey Skiles|Alfred Haynes|Richard Champion
Which plan of 2003 finished reading all human genes?|Human Genome Project|Manhattan Project|Genographic Project|Blue Brain Project
What kind of fraud was Bernie Madoff caught running in 2008?|A Ponzi scheme|A lottery|Insider trading|Forged art
Which country’s dictator was pulled out of a hole in December 2003?|Iraq’s|Libya’s|Afghanistan’s|Serbia’s
On which date did a tsunami strike around the Indian Ocean in 2004?|December 26|November 1|January 1|July 4
Who became pope in April 2005?|Benedict XVI|John Paul II|Francis|Paul VI
Who became the first woman to be German chancellor, in 2005?|Angela Merkel|Ursula von der Leyen|Petra Kelly|Andrea Nahles
Which country won the men’s soccer World Cup of 2002?|Brazil|Germany|South Korea|Turkey
Which country won the men’s soccer World Cup of 2006?|Italy|France|Germany|Portugal
Whom did Zinedine Zidane head-butt in the final of 2006?|Marco Materazzi|Fabio Cannavaro|Gennaro Gattuso|Andrea Pirlo
Who set the 100-metre record of 9.58 seconds in 2009?|Usain Bolt|Asafa Powell|Tyson Gay|Justin Gatlin
Which team broke the Patriots’ perfect season in the Super Bowl of 2008?|New York Giants|Green Bay Packers|Philadelphia Eagles|Indianapolis Colts
In which city were the 2000 Summer Olympics?|Sydney|Athens|Atlanta|Beijing` },

  tens: { name: 'The 2010s', colour: '#ffd23f', pack: 'The 2010s', text: `
Which Disney film has the song Let It Go?|Frozen|Moana|Tangled|Brave
Which throne was everyone fighting for in Game of Thrones?|The Iron Throne|The Stone Throne|The Dragon Throne|The Silver Throne
Which three-pronged toy did everyone twirl in 2017?|Fidget spinner|Yo-yo|Diabolo|Top
Which game sent people outside to catch monsters with their phones in 2016?|Pokémon Go|Ingress|Clash Royale|Candy Crush
Who sang Rolling in the Deep?|Adele|Amy Winehouse|Duffy|Sia
Which building game did Microsoft buy in 2014?|Minecraft|Terraria|Roblox|Fortnite
Who was elected president in 2016?|Donald Trump|Hillary Clinton|Barack Obama|Joe Biden
Which villain wants all six Infinity Stones?|Thanos|Loki|Ultron|Hela
Which game drops a hundred players from a flying bus?|Fortnite|PUBG|Apex Legends|Overwatch
Which Netflix series has a girl called Eleven?|Stranger Things|Dark|The OA|Black Mirror
Which tablet did Apple launch in 2010?|iPad|Kindle|Surface|Nexus
Which singer made the album 1989?|Taylor Swift|Katy Perry|Lady Gaga|Ariana Grande
Which snowman dreams of summer in Frozen?|Olaf|Sven|Frosty|Kristoff
Which yellow helpers work for Gru?|Minions|Smurfs|Oompa-Loompas|Troggs
Which feeling is blue, in the film Inside Out?|Sadness|Joy|Fear|Anger
Which city of animals has a rabbit for a police officer?|Zootopia|Bikini Bottom|Madagascar|Sing City
Which girl sails across the ocean with Maui?|Moana|Elsa|Merida|Lilo
Which king does Chadwick Boseman play in 2018?|Black Panther|Aquaman|Thor|Black Adam
Which tree says only three words?|Groot|Treebeard|Whomping Willow|Grandmother Willow
Who sang Uptown Funk with Mark Ronson?|Bruno Mars|Pharrell Williams|Justin Timberlake|The Weeknd
Who sang Happy in 2013?|Pharrell Williams|Bruno Mars|Robin Thicke|CeeLo Green
Who sang Shape of You?|Ed Sheeran|Shawn Mendes|Sam Smith|Harry Styles
Who sang Baby, the hit of a teenage Canadian?|Justin Bieber|Shawn Mendes|Drake|Austin Mahone
Which boy band was put together on The X Factor in 2010?|One Direction|The Wanted|5 Seconds of Summer|Big Time Rush
Which Korean boy band topped the American charts in 2018?|BTS|EXO|Big Bang|Super Junior
Who sang Bad Guy in 2019?|Billie Eilish|Ariana Grande|Lorde|Dua Lipa
Who sang Thank U, Next?|Ariana Grande|Selena Gomez|Cardi B|Halsey
What did people stand still for in a video craze of 2016?|The Mannequin Challenge|The Kiki Challenge|The Whip|Planking
Which bottle trick did children do all day in 2016?|Flipping it to land upright|Spinning it on a finger|Balancing it on the head|Kicking off the cap
Which stretchy stuff made of glue did children mix at home?|Slime|Play-Doh|Putty bricks|Kinetic sand
Which stick holds a phone for pictures of yourself?|Selfie stick|Gimbal stick|Camera crane|Photo pole
Which app of short dances swallowed Musical.ly in 2018?|TikTok|Vine|Snapchat|Instagram
Which voice helper lives in Amazon’s Echo?|Alexa|Siri|Cortana|Bixby
Which voice helper came to the iPhone in 2011?|Siri|Alexa|Cortana|Jarvis
Which electric cars is Elon Musk known for?|Tesla|Rivian|Lucid|Leaf
Which app brings a stranger’s car to drive you?|Uber|Airbnb|Yelp|Venmo
Which series follows survivors among zombies, led by Rick Grimes?|The Walking Dead|Z Nation|Black Summer|Santa Clarita Diet
To which house does Daenerys, mother of dragons, belong?|Targaryen|Stark|Lannister|Baratheon
Who knows nothing, according to Ygritte?|Jon Snow|Robb Stark|Theon Greyjoy|Samwell Tarly
Who is the baby everyone fell in love with in The Mandalorian?|Baby Yoda|Baby Groot|Porg|Ewok

Which Korean singer had a hit with Gangnam Style?|Psy|Rain|G-Dragon|Jungkook
Which Broadway show raps the story of a founding father?|Hamilton|1776|In the Heights|Dear Evan Hansen
What did people pour over their heads for charity in 2014?|Ice water|Slime|Milk|Flour
Which chemistry teacher becomes a drug lord in Breaking Bad?|Walter White|Jesse Pinkman|Saul Goodman|Hank Schrader
Which Nintendo console of 2017 can be played on the TV or in your hands?|Switch|Wii U|3DS|GameCube
Which country voted in 2016 to leave the European Union?|United Kingdom|Greece|Norway|Italy
Which film was first read out as Best Picture by mistake in 2017?|La La Land|Moonlight|Arrival|Hidden Figures
Which song by Luis Fonsi became the most watched video on YouTube in 2017?|Despacito|Gasolina|Bailando|Échame la Culpa
Which royal couple married in April 2011?|William and Kate|Harry and Meghan|Charles and Camilla|Edward and Sophie
In which phone game do you shoot birds at green pigs?|Angry Birds|Flappy Bird|Tiny Wings|Crossy Road
Who sang Old Town Road?|Lil Nas X|Post Malone|Travis Scott|Khalid
In which 2019 film do the Avengers undo Thanos’s snap?|Avengers: Endgame|Captain Marvel|Infinity War|Black Panther
Which video game company made Fortnite?|Epic Games|Blizzard|Valve|Activision
In which game do skeletons Sans and Papyrus appear?|Undertale|Cuphead|Hollow Knight|Celeste
In which game do cartoon brothers gamble with the Devil?|Cuphead|Undertale|Limbo|Don’t Starve
Which game of 2018 hides impostors among the crew of a spaceship?|Among Us|Town of Salem|Fall Guys|Dead by Daylight
In which game does Joel take Ellie across a ruined America?|The Last of Us|Uncharted 4|Days Gone|The Walking Dead
In which Rockstar game of 2018 do you ride with Arthur Morgan?|Red Dead Redemption 2|Grand Theft Auto V|L.A. Noire|Max Payne 3
Which kingdom does Link wake up in, in a 2017 game?|Hyrule|Termina|Lorule|Holodrum
Which card game did Blizzard launch in 2014?|Hearthstone|Gwent|Artifact|Legends of Runeterra
Which series has Piper sent to Litchfield prison?|Orange Is the New Black|Wentworth|Prison Break|Oz
Which politician did Kevin Spacey play in House of Cards?|Frank Underwood|Jed Bartlet|Selina Meyer|Fitzgerald Grant
In which town do Jughead and Archie solve murders?|Riverdale|Hawkins|Sunnydale|Mystic Falls
In which town is Stranger Things set?|Hawkins, Indiana|Derry, Maine|Riverdale, New York|Gravity Falls, Oregon
Which detective does Benedict Cumberbatch play?|Sherlock Holmes|Hercule Poirot|Luther|Inspector Morse
Which great house is home to the Crawleys?|Downton Abbey|Brideshead|Pemberley|Manderley
Which department does Leslie Knope work in?|Parks and Recreation|Public Works|Sanitation|Education
Which precinct does Jake Peralta work at?|The 99th|The 12th|The 21st|The 87th
Who made the visual album Lemonade?|Beyoncé|Rihanna|Solange|Nicki Minaj
Who sang Royals at sixteen?|Lorde|Adele|Halsey|Alessia Cara
Who sang Somebody That I Used to Know?|Gotye|Foster the People|Passenger|Hozier
Who sang Call Me Maybe?|Carly Rae Jepsen|Ellie Goulding|Demi Lovato|Selena Gomez
Who sang Hotline Bling?|Drake|Future|The Weeknd|Kendrick Lamar
Who sang Can’t Feel My Face?|The Weeknd|Bruno Mars|Miguel|Frank Ocean
Who came in on a wrecking ball?|Miley Cyrus|Rihanna|Katy Perry|Kesha
Who shared the song Shallow with Lady Gaga?|Bradley Cooper|Ryan Gosling|Tony Bennett|Adam Lambert
Which pop duo sang Party Rock Anthem?|LMFAO|The Chainsmokers|Daft Punk|Disclosure
Which French duo in helmets sang Get Lucky?|Daft Punk|Justice|Air|Cassius
Which company landed the booster of a Falcon 9 in December 2015?|SpaceX|Blue Origin|Boeing|Virgin Galactic
Which car-sized rover landed on Mars in 2012?|Curiosity|Opportunity|Spirit|Sojourner

Who won the men’s soccer World Cup of 2014?|Germany|Argentina|Brazil|Spain
Which cathedral burned in April 2019?|Notre-Dame de Paris|Chartres|Cologne|Reims
Which team ended a 108-year wait by winning the 2016 World Series?|Chicago Cubs|Cleveland Indians|Houston Astros|Kansas City Royals
Which spacecraft flew past Pluto in 2015?|New Horizons|Voyager 2|Juno|Cassini
Of which black hole was the first picture shown in 2019?|The one in the galaxy M87|Sagittarius A*|Cygnus X-1|The one in Andromeda
Who directed Get Out?|Jordan Peele|Ryan Coogler|Barry Jenkins|Spike Lee
Which game won Game of the Year at The Game Awards 2015?|The Witcher 3|Bloodborne|Fallout 4|Undertale
Which network showed Breaking Bad?|AMC|HBO|FX|Showtime
Which cruise ship ran aground off Italy in January 2012?|Costa Concordia|Costa Allegra|MSC Opera|Carnival Triumph
Who wrote The Hunger Games, filmed in 2012?|Suzanne Collins|Veronica Roth|Stephenie Meyer|Cassandra Clare
In which city were the 2016 Summer Olympics?|Rio de Janeiro|London|Tokyo|Buenos Aires
Which streaming service did Disney open in November 2019?|Disney+|Hulu|Peacock|HBO Max
Which film won Best Picture for 2010?|The King’s Speech|The Social Network|Inception|Black Swan
Which silent film won Best Picture for 2011?|The Artist|Hugo|The Tree of Life|Blancanieves
Which film won Best Picture for 2012?|Argo|Lincoln|Life of Pi|Zero Dark Thirty
Which film won Best Picture for 2013?|12 Years a Slave|Gravity|Her|American Hustle
Which film won Best Picture for 2016 in the end?|Moonlight|La La Land|Arrival|Manchester by the Sea
Which film won Best Picture for 2017?|The Shape of Water|Get Out|Dunkirk|Lady Bird
Which Korean film of 2019 won Best Picture?|Parasite|Burning|The Handmaiden|Snowpiercer
For which film did Leonardo DiCaprio win his first Oscar?|The Revenant|The Wolf of Wall Street|Inception|The Great Gatsby
Who directed Mad Max: Fury Road?|George Miller|Ridley Scott|James Cameron|Zack Snyder
Who directed Inception?|Christopher Nolan|Denis Villeneuve|David Fincher|Darren Aronofsky
What spins at the end of Inception?|A top|A coin|A ring|A globe
Which particle was found at CERN in 2012?|The Higgs boson|The graviton|The axion|The neutrino
Waves of what did LIGO catch for the first time in 2015?|Gravity|Sound|Dark matter|Neutrinos
On which comet did the lander Philae come down in 2014?|67P|Halley|Tempel 1|Wild 2
In which country were 33 miners rescued in 2010?|Chile|Peru|Bolivia|Mexico
In which country did the boys of a soccer team get lost in a cave in 2018?|Thailand|Vietnam|Malaysia|Indonesia
In which country did the Arab Spring begin?|Tunisia|Egypt|Libya|Syria
Which region did Russia take from Ukraine in 2014?|Crimea|Transnistria|Abkhazia|Bessarabia
Which power station was wrecked by the tsunami of March 2011?|Fukushima|Onagawa|Kashiwazaki|Hamaoka
Which disease broke out in West Africa in 2014?|Ebola|Zika|Cholera|SARS
Who won the Nobel Peace Prize at 17, in 2014?|Malala Yousafzai|Greta Thunberg|Nadia Murad|Emma González
Who won the Nobel Prize in Literature in 2016?|Bob Dylan|Kazuo Ishiguro|Alice Munro|Haruki Murakami
Who became pope in March 2013?|Francis|Benedict XVI|Paul VII|John XXIV
Who leaked the secrets of the NSA in 2013?|Edward Snowden|Julian Assange|Chelsea Manning|Reality Winner
Which small club won the English Premier League in 2016?|Leicester City|Burnley|Southampton|Swansea City
Which country won the men’s soccer World Cup of 2010?|Spain|Netherlands|Germany|Uruguay
Which country won the men’s soccer World Cup of 2018?|France|Croatia|Belgium|England
Which team came back from 28–3 down to win the Super Bowl of 2017?|New England Patriots|Atlanta Falcons|Denver Broncos|Seattle Seahawks` },

  internet: { name: 'The Early 2010s Internet', colour: '#5ad0ff', pack: 'Early 2010s internet', text: `
Which cat with a Pop-Tart body flies through space on a rainbow?|Nyan Cat|Grumpy Cat|Keyboard Cat|Lil Bub
Which day comes after Thursday in Rebecca Black’s song?|Friday|Saturday|Sunday|Monday
Which breed of dog is Doge?|Shiba Inu|Corgi|Husky|Pug
Which cat was famous for her frown?|Grumpy Cat|Nyan Cat|Maru|Colonel Meow
What does YOLO stand for?|You only live once|You only laugh online|Your own little office|Youth over lost opportunity
How long was a Vine at most?|Six seconds|Ten seconds|Fifteen seconds|Three seconds
Which app’s pictures vanished after a few seconds?|Snapchat|Instagram|Vine|Tumblr
What does the fox say, according to the song?|Ring-ding-ding|Bow-wow|Cock-a-doodle|Moo
Which word does Doge say all the time?|Wow|Woof|Yikes|Dude
Which dance meme of 2013 begins with one dancer alone and a sudden cut?|Harlem Shake|Gangnam Style|Running Man|Whip and Nae Nae
Which meme face is drawn with a wide mischievous grin?|Trollface|Forever Alone|Me Gusta|Rage Guy
Which spice did people try to swallow a spoonful of for a dare?|Cinnamon|Pepper|Paprika|Nutmeg
Which green frog sips tea in a meme about other people’s business?|Kermit|Pepe|Keroppi|Michigan J. Frog
What does LOL stand for?|Laughing out loud|Lots of luck|Living on love|Look online
What does SMH stand for?|Shaking my head|So much hate|Send me help|Still my hero
What does FOMO stand for?|Fear of missing out|Friends of my own|Full of many opinions|Found on my office
What does TBT stand for, with an old photo?|Throwback Thursday|The best time|Take both today|To be thankful
What does BRB stand for?|Be right back|Big red button|Best reply best|Bring roses back
What does TL;DR stand for?|Too long; didn’t read|Try later; don’t run|Talk less; do right|Top line; drop rest
What did the hash sign turn into on Twitter?|The hashtag|The pound|The mention|The retweet
What does a retweet do?|Passes on someone’s tweet|Deletes a tweet|Hides a tweet|Answers a tweet
What do you press on Facebook if you enjoy a post?|Like|Heart it|Star|Cheer
What is a photo you take of yourself called?|A selfie|A solo|A mirrorgram|A snapback
Which app gave your square photos old-looking filters?|Instagram|Snapchat|Flickr|Pinterest
On which site do people pin recipes and wedding ideas to boards?|Pinterest|Tumblr|Etsy|Reddit
Which spelling of “the” did typing too fast make famous?|Teh|Hte|Da|Thee
What is someone called who posts just to make others angry?|A troll|A bot|A lurker|A noob
What is it called when a video stops to load?|Buffering|Streaming|Posting|Tuning
Which phone game of 2010 has you slice what flies up?|Fruit Ninja|Veggie Samurai Chef|Doodle Jump|Temple Run
Which creature do you feed candy by cutting ropes?|Om Nom|Pou|Talking Tom|Swampy
Which plant-against-undead game was on every phone and PC?|Plants vs. Zombies|Zombie Farm|Garden Defense|Dead Trigger
Which game has you swap sweets in rows, from 2012?|Candy Crush Saga|Bejeweled Blitz|Sugar Rush|Fruit Splash
In which game do you run from a monster monkey with a golden idol?|Temple Run|Subway Surfers|Jetpack Joyride|Sonic Dash
In which game do you farm on Facebook and ask friends for help?|FarmVille|Hay Day|Stardew Valley|Harvest Moon
In which game do you bounce up a sheet of graph paper?|Doodle Jump|Jetpack Joyride|Tiny Wings|Paper Toss
Which word puzzle with friends played like Scrabble on phones?|Words With Friends|Wordle|Draw Something|Letterpress
Which talking animal repeats all you say on a phone?|Talking Tom|Siri the Cat|Gummy Bear|Parrot Pete
Which face of text is this: :)|A smile|A wink|A frown|A kiss
What does “OMG” stand for?|Oh my God|Only my girl|On my go|Oh many greetings
Which animal plays the keyboard in an old video everyone knew?|A cat|A dog|A parrot|A hamster

Blue and black, or white and gold? What was everyone arguing about?|A dress|A pair of shoes|A flag|A wedding cake
Which pose was it to lie face down, stiff as a board, in odd places?|Planking|Owling|Tebowing|Dabbing
Which hard mobile game with a bird was taken down by its maker in 2014?|Flappy Bird|Angry Birds|Tiny Wings|Doodle Jump
Which meme shows a kid on a beach with a fist full of sand?|Success Kid|Bad Luck Brian|Scumbag Steve|Overly Attached Girlfriend
Who is unlucky in every caption, with his braces and plaid vest?|Bad Luck Brian|Scumbag Steve|Good Guy Greg|Success Kid
Which social network did Google open in 2011?|Google+|Google Wave|Orkut|Google Buzz
Which website calls itself the front page of the internet?|Reddit|Digg|Tumblr|4chan
What did Facebook buy in 2012 for about a billion dollars?|Instagram|WhatsApp|Oculus|Snapchat
Which Swedish YouTuber became the most subscribed in 2013?|PewDiePie|Smosh|Markiplier|Jacksepticeye
Which tall, thin man without a face haunted the forums and a 2012 game?|Slender Man|Herobrine|Jeff the Killer|Siren Head
Whose TV interview was turned into the Bed Intruder Song?|Antoine Dodson’s|Sweet Brown’s|Charles Ramsey’s|Michelle Dobyne’s
Which internet phrase did Sweet Brown make famous?|Ain’t nobody got time for that|Haters gonna hate|Deal with it|I can’t even
Which meme line starts with “One does not simply”?|… walk into Mordor|… eat just one|… turn off the internet|… beat the boss
Which actor is in the “One does not simply” meme?|Sean Bean|Viggo Mortensen|Ian McKellen|Orlando Bloom
Which man does not always drink beer, but when he does …?|The Most Interesting Man in the World|Good Guy Greg|Scumbag Steve|Ron Burgundy
Which meme wears a brown cap sideways and steals your things?|Scumbag Steve|Bad Luck Brian|Good Guy Greg|Success Kid
Which smiling man always does the decent thing in his meme?|Good Guy Greg|Scumbag Steve|Bad Luck Brian|Karate Kyle
Which meme shows a wide-eyed girl who is too fond of her boyfriend?|Overly Attached Girlfriend|Annoying Facebook Girl|First World Problems|Side Eyeing Chloe
Which dinosaur of memes asks deep questions?|Philosoraptor|Barney|Rex the Thinker|Dino Dan
Which Futurama character squints in the “Not sure if …” meme?|Fry|Bender|Leela|Zoidberg
What does Fry say as he holds out his money?|Shut up and take my money|Keep the change|Just one more|Where is my change
Which man in purple leans in and asks you to tell him more?|Willy Wonka, played by Gene Wilder|The Joker, played by Jack Nicholson|Prince|Barney Stinson
What does Jackie Chan do with his hands in his baffled meme?|Holds them by his head|Claps|Points at you|Covers his eyes
What was gymnast McKayla Maroney’s face in the famous picture of 2012?|Not impressed|Not amused by cats|Overjoyed|Fast asleep
Which horse dance was copied all over the world in 2012?|Gangnam Style’s|Harlem Shake’s|The Dougie|The Carlton
In which pose did people kneel in prayer in the middle of a game in 2011?|Tebowing|Planking|Owling|Batmanning
What did “owling” mean?|Crouching like an owl in odd places|Staying up all night|Turning the head round|Hooting at friends
Which word ends the sad rage comic “Forever …”?|Alone|Young|Hungry|Online
Which rage face sits back and says “Y U NO”?|Y U NO Guy|Me Gusta|Cereal Guy|Okay Guy
Which face means “I like it”, in Spanish?|Me Gusta|Muy Bueno|Ay Caramba|No Bueno
Which cat with a stubby body and tongue out was called Lil?|Lil Bub|Lil Maru|Lil Hamilton|Lil Venus
Which Japanese cat loves jumping into boxes?|Maru|Shironeko|Tama|Mochi
What did Double Rainbow’s maker ask through his tears?|What does it mean?|Where does it end?|Who did this?|Is it real?
Which animal “don’t care” in a 2011 video?|Honey badger|Wolverine|Armadillo|Raccoon
What does the older brother cry in a famous home video?|Charlie bit my finger|Charlie took my toy|Charlie, stop that|Charlie is asleep
Which fruit annoyed its kitchen neighbours on YouTube?|The Annoying Orange|The Angry Apple|The Loud Lemon|The Mean Melon
Which group rapped as famous figures against each other on YouTube?|Epic Rap Battles of History|The Lonely Island|Bad Lip Reading|CollegeHumor
Which comedy duo of Ian and Anthony topped YouTube?|Smosh|Rhett & Link|Jake and Amir|Good Mythical Crew
Which cartoon aardvark’s clenched fist became a meme of quiet anger?|Arthur’s|Buster’s|D.W.’s|Francine’s
Which site let you watch strangers by webcam, one after another?|Chatroulette|Skype|Tumblr|Foursquare

Which charity made the video Kony 2012?|Invisible Children|Charity: Water|Save the Children|Kiva
Which bill did Wikipedia go dark against in January 2012?|SOPA|DMCA|CISPA|COPPA
Who drew Nyan Cat?|Chris Torres|Matt Furie|Randall Munroe|Carlos Ramirez
Which was the first YouTube video to pass a billion views, in December 2012?|Gangnam Style|Baby|Charlie Bit My Finger|Friday
Which video app was closed by Twitter, as announced in October 2016?|Vine|Periscope|Meerkat|Keek
What did thousands play together over chat in February 2014?|Twitch Plays Pokémon|Reddit Place|The Button|Agar.io
Which blogging site did Yahoo buy in 2013?|Tumblr|Blogger|WordPress|LiveJournal
Which reader did Google close in July 2013?|Google Reader|Google Books|Google News|Google Notebook
Which coin began in December 2013 as a joke?|Dogecoin|Litecoin|Bitcoin|Ethereum
Who drew the comic that Pepe the Frog comes from?|Matt Furie|Chris Torres|Matthew Inman|Allie Brosh
Which streaming site did Twitch grow out of?|Justin.tv|Ustream|Own3d|Hitbox
Which song did pranksters send people to instead of the link they expected?|Never Gonna Give You Up|Take On Me|Together Forever|Sandstorm
How did the poster go on that was copied everywhere: “Keep Calm and …”?|Carry On|Log Off|Stay Cool|Go Home
Which number of characters did a tweet have at most until 2017?|140|160|280|120
How many views did YouTube’s counter have to be rebuilt for in 2014?|Over 2.1 billion|Over 1 million|Over 500 million|Over 10 billion
Which ad campaign made a man on a horse famous in 2010?|Old Spice|Axe|Gillette|Marlboro
Who played the Old Spice man in 2010?|Isaiah Mustafa|Terry Crews|Idris Elba|Tyrese Gibson
Which site of 2007 made captioned cats famous?|I Can Has Cheezburger?|9GAG|eBaum’s World|Cute Overload
Which phrase did the first Cheezburger cat ask?|I can has cheezburger?|Want burger now|Give me cheez|Where is burger
Which hacker group wore Guy Fawkes masks?|Anonymous|LulzSec|Chaos Computer Club|Lizard Squad
From which film does that mask come?|V for Vendetta|Mr. Robot|Hackers|The Matrix
Which search engine promised in 2010 not to track you?|DuckDuckGo|Bing|Ask|Ecosia
Which music service from Sweden came to America in July 2011?|Spotify|Pandora|Deezer|Rdio
Which game service crashed for weeks after a hack in April 2011?|PlayStation Network|Xbox Live|Steam|Battle.net
Which file-sharing site was shut down in January 2012?|Megaupload|The Pirate Bay|RapidShare|MediaFire
Who founded Megaupload?|Kim Dotcom|Sean Parker|Julian Assange|Peter Sunde
Which Reddit feature lets anyone question a guest?|Ask Me Anything|Tell Me All|Open Mic|Question Hour
Which leader did an AMA on Reddit in August 2012?|Barack Obama|David Cameron|Mitt Romney|Justin Trudeau
Who was the young co-builder of RSS and Reddit who died in January 2013?|Aaron Swartz|Steve Huffman|Alexis Ohanian|Ian Murdock
Which chat app did Facebook buy for about 19 billion dollars in 2014?|WhatsApp|Viber|Kik|Skype
Which Vietnamese developer made Flappy Bird?|Dong Nguyen|Minh Tran|Linh Pham|Bao Le
Which game did Notch make?|Minecraft|Terraria|Super Meat Boy|Angry Birds
What was Notch’s real name?|Markus Persson|Jens Bergensten|Jonas Martinsson|Felix Kjellberg
What is PewDiePie’s real name?|Felix Kjellberg|Markus Persson|Seán McLoughlin|Mark Fischbach
Who made the song The Fox?|Ylvis|LMFAO|The Gregory Brothers|Tenacious D
From which country are Ylvis?|Norway|Sweden|Denmark|Finland
Who recorded the song of the Harlem Shake?|Baauer|Skrillex|Diplo|Deadmau5
Which brothers turned the news into songs on YouTube?|The Gregory Brothers|The Green brothers|The Fine Brothers|The Merrell Twins
Which two brothers ran Vlogbrothers?|John and Hank Green|Benny and Rafi Fine|Jake and Logan Paul|Andrew and Michael Gregory
Which word did Oxford choose as word of the year 2013?|Selfie|Vape|GIF|Hashtag` },
};
