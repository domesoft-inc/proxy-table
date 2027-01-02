// The questions of the Quizzard's Tower, written for it. Each list goes from easy to hard, a blank line
// between the three levels; each line is a question, its answer, and three that are wrong.
export interface Subject { name: string; colour: string; pack?: string; text: string }
export const SUBJECTS: Readonly<Record<string, Subject>> = {
  world: { name: 'The Wide World', colour: '#3d8bff', text: `
Which ocean lies between Africa and Australia?|Indian|Atlantic|Arctic|Southern
What is the capital of Japan?|Tokyo|Kyoto|Osaka|Seoul
Which country is shaped like a boot?|Italy|Greece|Portugal|Croatia
Which river runs through Egypt?|Nile|Niger|Congo|Tigris
In which country would you find the city of Rio de Janeiro?|Brazil|Argentina|Mexico|Spain
What is the largest country by area?|Russia|Canada|China|United States
Which desert covers much of northern Africa?|Sahara|Gobi|Kalahari|Atacama
What is the capital of Canada?|Ottawa|Toronto|Montreal|Vancouver
On which continent is Kenya?|Africa|Asia|South America|Europe
Which U.S. state is made up entirely of islands?|Hawaii|Alaska|Florida|Maine
Which city has a famous leaning tower?|Pisa|Venice|Florence|Milan
What is the smallest continent?|Australia|Europe|Antarctica|South America

Which two countries share the longest land border?|Canada and the United States|Russia and China|Chile and Argentina|India and Bangladesh
What is the capital of Australia?|Canberra|Sydney|Melbourne|Perth
Which country has the most time zones, counting its overseas lands?|France|Russia|United States|China
On which river does London stand?|Thames|Severn|Mersey|Trent
What is the capital of Turkey?|Ankara|Istanbul|Izmir|Antalya
Which mountain range separates Spain from France?|Pyrenees|Alps|Apennines|Carpathians
Which is the largest island in the world?|Greenland|New Guinea|Borneo|Madagascar
Which sea is so salty that people float in it with ease?|Dead Sea|Black Sea|Red Sea|Baltic Sea
In which country is the ancient city of Petra?|Jordan|Syria|Egypt|Iraq
What is the capital of New Zealand?|Wellington|Auckland|Christchurch|Hamilton
Which African country beat an Italian army at Adwa in 1896?|Ethiopia|Kenya|Ghana|Algeria
Which strait separates Alaska from Russia?|Bering|Gibraltar|Cook|Magellan

What is the capital of Kazakhstan?|Astana|Almaty|Tashkent|Bishkek
Which country is completely surrounded by South Africa?|Lesotho|Eswatini|Botswana|Namibia
Which lake is the deepest in the world?|Baikal|Tanganyika|Superior|Titicaca
What is the capital of Burkina Faso?|Ouagadougou|Bamako|Niamey|Lomé
Which is the highest mountain in Africa?|Kilimanjaro|Mount Kenya|Ras Dashen|Toubkal
Which two countries make up the island of Hispaniola?|Haiti and the Dominican Republic|Cuba and Jamaica|Trinidad and Tobago|Honduras and Belize
In which ocean are the Maldives?|Indian|Pacific|Atlantic|Southern
Which country has the longest coastline?|Canada|Australia|Indonesia|Norway
What is the official language of Mozambique?|Portuguese|French|English|Swahili
Which river flows through Vienna, Budapest and Belgrade?|Danube|Rhine|Elbe|Vistula
Which country has the most islands, at over two hundred thousand?|Sweden|Indonesia|Greece|Philippines
Which is the only country with a flag that is not four-sided?|Nepal|Bhutan|Qatar|Switzerland` },

  screen: { name: 'Screen & Song', colour: '#ff6bd6', text: `
What kind of animal is Simba in The Lion King?|Lion|Tiger|Hyena|Leopard
Which instrument has 88 keys?|Piano|Accordion|Harp|Organ
Who sang the album Thriller?|Michael Jackson|Prince|Stevie Wonder|Lionel Richie
In Toy Story, what is the space ranger called?|Buzz Lightyear|Woody|Rex|Zurg
Which band sang Hey Jude?|The Beatles|The Rolling Stones|The Who|Queen
In which series of films do Jedi fight with lightsabers?|Star Wars|Star Trek|Alien|The Matrix
How many strings does an ordinary guitar have?|Six|Four|Five|Eight
What is the name of the clownfish that gets lost in a 2003 film?|Nemo|Marlin|Dory|Gill
Which great ship sinks in a 1997 film by James Cameron?|Titanic|Lusitania|Britannic|Bismarck
Who is the singer known as the Queen of Soul?|Aretha Franklin|Diana Ross|Tina Turner|Whitney Houston
What colour are the people of Pandora in Avatar?|Blue|Green|Purple|Red
In Jurassic Park, what are the dinosaurs brought back from?|Blood in amber|Frozen eggs|Fossil bones|Deep-sea mud

Who directed Jaws?|Steven Spielberg|George Lucas|Ridley Scott|Martin Scorsese
Which band made the album The Dark Side of the Moon?|Pink Floyd|Led Zeppelin|Genesis|Deep Purple
Which actor plays Neo in The Matrix?|Keanu Reeves|Laurence Fishburne|Hugo Weaving|Brad Pitt
What is the name of the hotel in The Shining?|Overlook Hotel|Bates Motel|Grand Budapest|Great Northern
From which country does the group ABBA come?|Sweden|Norway|Denmark|Finland
Which composer wrote the music for Star Wars?|John Williams|Hans Zimmer|Danny Elfman|Howard Shore
Who was the lead singer of Nirvana?|Kurt Cobain|Eddie Vedder|Chris Cornell|Dave Grohl
Which 1994 film is about two men in Shawshank prison?|The Shawshank Redemption|The Green Mile|Escape from Alcatraz|Papillon
What is the highest singing voice?|Soprano|Alto|Tenor|Mezzo
Who played the Joker in The Dark Knight?|Heath Ledger|Jack Nicholson|Jared Leto|Joaquin Phoenix
Which jazz musician was known as Satchmo?|Louis Armstrong|Miles Davis|Duke Ellington|Dizzy Gillespie
In The Wizard of Oz, what does the Tin Man want?|A heart|A brain|Courage|A way home

Which was the first feature film to win the Oscar for Best Picture?|Wings|Sunrise|The Jazz Singer|Metropolis
Who composed The Four Seasons?|Vivaldi|Bach|Handel|Haydn
Which Japanese director made Seven Samurai?|Akira Kurosawa|Yasujiro Ozu|Hayao Miyazaki|Takeshi Kitano
Which major key has no sharps and no flats?|C major|G major|F major|D major
What was the first full-length animated film of Walt Disney?|Snow White and the Seven Dwarfs|Pinocchio|Fantasia|Bambi
Which composer went on writing music after he had gone deaf?|Beethoven|Mozart|Chopin|Liszt
Who directed 2001: A Space Odyssey?|Stanley Kubrick|Andrei Tarkovsky|Fritz Lang|Robert Wise
Which musician was born Farrokh Bulsara?|Freddie Mercury|Cat Stevens|Elton John|David Bowie
What does a film's Foley artist make?|Sound effects|Costumes|Models|Title cards
Which opera by Bizet is set in Seville?|Carmen|The Pearl Fishers|Tosca|Aida
Which 2003 film won all eleven Oscars it was up for?|The Return of the King|Gladiator|Gigi|Out of Africa
How many lines are there in a musical staff?|Five|Four|Six|Seven` },

  history: { name: 'Times Gone By', colour: '#ffd23f', text: `
Who was the first president of the United States?|George Washington|Thomas Jefferson|John Adams|Benjamin Franklin
Which people built the great pyramids at Giza?|Egyptians|Romans|Maya|Persians
In which year did the Second World War end?|1945|1918|1939|1950
Which wall came down in 1989?|Berlin Wall|Hadrian’s Wall|Great Wall of China|Western Wall
Who was the first person to walk on the Moon?|Neil Armstrong|Buzz Aldrin|Yuri Gagarin|John Glenn
Which seafarers came from Scandinavia in longships?|Vikings|Phoenicians|Carthaginians|Venetians
Which queen of Egypt was close to Julius Caesar?|Cleopatra|Nefertiti|Hatshepsut|Zenobia
Which ship brought the Pilgrims to America in 1620?|Mayflower|Santa Maria|Endeavour|Victory
In which city was gladiator fighting held at the Colosseum?|Rome|Athens|Carthage|Naples
Who led the Mongols to a huge empire?|Genghis Khan|Attila|Tamerlane|Saladin
Which French emperor lost at Waterloo?|Napoleon|Louis XIV|Charlemagne|Louis XVI
What did people search for in California in 1849?|Gold|Oil|Silver|Diamonds

Which volcano buried Pompeii?|Vesuvius|Etna|Stromboli|Santorini
In which year did Columbus first reach the Americas?|1492|1520|1453|1607
Who was the first emperor of Rome?|Augustus|Julius Caesar|Nero|Constantine
Which plague swept Europe in the 1340s?|Black Death|Spanish flu|Cholera|Smallpox
Which English king had six wives?|Henry VIII|Charles I|Richard III|Edward I
Which document did King John put his seal to in 1215?|Magna Carta|Bill of Rights|Domesday Book|Act of Union
Who was the first person in space?|Yuri Gagarin|Alan Shepard|Neil Armstrong|Valentina Tereshkova
Which empire had its capital at Tenochtitlan?|Aztec|Inca|Maya|Olmec
Which war was fought from 1861 to 1865?|American Civil War|Crimean War|Boer War|Franco-Prussian War
Who nailed 95 theses to a church door, as the story goes?|Martin Luther|John Calvin|Erasmus|Henry VIII
Which city was called Constantinople before?|Istanbul|Athens|Cairo|Jerusalem
Which leader of India marched to the sea to make salt?|Gandhi|Nehru|Bose|Patel

Which treaty ended the Thirty Years’ War?|Peace of Westphalia|Treaty of Utrecht|Congress of Vienna|Treaty of Verdun
Which king was defeated at Hastings in 1066?|Harold Godwinson|Edward the Confessor|William Rufus|Cnut
Who was the last tsar of Russia?|Nicholas II|Alexander III|Peter III|Ivan VI
Which general crossed the Alps with elephants?|Hannibal|Scipio|Pyrrhus|Hasdrubal
Under which dynasty was most of today’s Great Wall of China built?|Ming|Han|Tang|Qing
In which year did the Western Roman Empire fall?|476|410|325|1066
Which stone made it possible to read hieroglyphs?|Rosetta Stone|Stone of Scone|Moabite Stone|Palermo Stone
Who was prime minister of Britain when the First World War began?|H. H. Asquith|David Lloyd George|Winston Churchill|Arthur Balfour
Which African kingdom did Mansa Musa rule?|Mali|Songhai|Benin|Kush
What was the name of the first artificial satellite?|Sputnik 1|Explorer 1|Vostok 1|Luna 2
Which city-state was the great rival of Athens?|Sparta|Corinth|Thebes|Argos
Who sailed first round the tip of Africa to India?|Vasco da Gama|Magellan|Henry the Navigator|Cabral` },

  words: { name: 'Art & Letters', colour: '#b06bff', text: `
Who wrote Romeo and Juliet?|William Shakespeare|Charles Dickens|Jane Austen|John Milton
Who painted the Mona Lisa?|Leonardo da Vinci|Michelangelo|Raphael|Rembrandt
What is the school of magic that Harry Potter goes to?|Hogwarts|Durmstrang|Beauxbatons|Narnia
Which painter cut off part of his own ear?|Vincent van Gogh|Claude Monet|Pablo Picasso|Paul Cézanne
In which book does a girl follow a white rabbit?|Alice’s Adventures in Wonderland|Peter Pan|The Secret Garden|Matilda
Which detective lives at 221B Baker Street?|Sherlock Holmes|Hercule Poirot|Miss Marple|Sam Spade
Who wrote The Lord of the Rings?|J. R. R. Tolkien|C. S. Lewis|Terry Pratchett|Ursula K. Le Guin
What do you get when you mix blue and yellow paint?|Green|Purple|Orange|Brown
Which whale does Captain Ahab hunt?|Moby Dick|Monstro|Willy|Leviathan
How many lines does a haiku have?|Three|Four|Five|Seven
Who wrote about a cat in a tall striped hat?|Dr. Seuss|Roald Dahl|A. A. Milne|Beatrix Potter
What does a sculptor make?|Statues|Maps|Songs|Glasses

Who painted the ceiling of the Sistine Chapel?|Michelangelo|Raphael|Botticelli|Titian
Who wrote Frankenstein?|Mary Shelley|Bram Stoker|Edgar Allan Poe|Emily Brontë
In which story do three ghosts visit Ebenezer Scrooge?|A Christmas Carol|Bleak House|Hard Times|Oliver Twist
In which city is the Louvre?|Paris|London|Madrid|Rome
Which art movement is Salvador Dalí known for?|Surrealism|Cubism|Impressionism|Pop art
Who wrote 1984?|George Orwell|Aldous Huxley|Ray Bradbury|H. G. Wells
What is a word that reads the same backwards?|Palindrome|Anagram|Acronym|Synonym
Who wrote the epic poem the Odyssey, as tradition has it?|Homer|Virgil|Ovid|Sophocles
Which painter made many pictures of water lilies?|Claude Monet|Edgar Degas|Paul Gauguin|Henri Matisse
Which Spanish novel has a knight who fights windmills?|Don Quixote|El Cid|Amadís|Lazarillo de Tormes
Who wrote Pride and Prejudice?|Jane Austen|Charlotte Brontë|George Eliot|Virginia Woolf
What is paper folding from Japan called?|Origami|Ikebana|Bonsai|Kintsugi

Who wrote One Hundred Years of Solitude?|Gabriel García Márquez|Jorge Luis Borges|Isabel Allende|Pablo Neruda
In which museum does Picasso’s Guernica hang?|Reina Sofía|Prado|Louvre|Uffizi
Who painted Girl with a Pearl Earring?|Johannes Vermeer|Frans Hals|Rembrandt|Jan van Eyck
Which poet guides Dante through Hell?|Virgil|Homer|Ovid|Horace
What is the technique of painting on wet plaster?|Fresco|Tempera|Gouache|Encaustic
Who wrote Crime and Punishment?|Fyodor Dostoevsky|Leo Tolstoy|Anton Chekhov|Ivan Turgenev
How many lines are in a sonnet?|Fourteen|Twelve|Sixteen|Ten
Which Japanese artist made The Great Wave off Kanagawa?|Hokusai|Hiroshige|Utamaro|Yayoi Kusama
Who wrote Things Fall Apart?|Chinua Achebe|Wole Soyinka|Ngũgĩ wa Thiong’o|Ben Okri
Which play has a hero who keeps waiting for someone who never comes?|Waiting for Godot|The Cherry Orchard|Endgame|Rhinoceros
What is a strong contrast of light and dark in painting called?|Chiaroscuro|Sfumato|Impasto|Pointillism
Under what name did Mary Ann Evans write?|George Eliot|Currer Bell|George Sand|Isak Dinesen` },

  nature: { name: 'Nature & Science', colour: '#4ade6a', text: `
Which planet is known as the red one?|Mars|Venus|Jupiter|Mercury
What is the largest animal alive?|Blue whale|African elephant|Whale shark|Giraffe
How many legs does a spider have?|Eight|Six|Ten|Twelve
What gas do plants take in from the air to grow?|Carbon dioxide|Oxygen|Nitrogen|Helium
What is frozen water called?|Ice|Steam|Dew|Fog
Which bird cannot fly but swims very well?|Penguin|Ostrich|Kiwi|Emu
What is the centre of an atom called?|Nucleus|Electron|Shell|Kernel
Which is the fastest animal on land?|Cheetah|Lion|Pronghorn|Horse
What pulls things down towards the ground?|Gravity|Magnetism|Friction|Inertia
What is a baby frog called?|Tadpole|Fry|Cub|Nymph
Which metal is liquid at room temperature?|Mercury|Lead|Tin|Zinc
What do bees make from nectar?|Honey|Nectarine|Pollen|Sap

What is the chemical sign for gold?|Au|Ag|Go|Gd
How many bones does a grown person have?|206|186|226|246
Which planet has the most noticeable rings?|Saturn|Uranus|Neptune|Jupiter
Which blood cells fight illness?|White|Red|Platelets|Blue
What is the hardest natural material?|Diamond|Quartz|Topaz|Granite
How many hearts does an octopus have?|Three|One|Two|Eight
Which part of a plant takes up water?|Roots|Leaves|Flowers|Bark
What does a seismograph measure?|Earthquakes|Wind|Air pressure|Tides
Which gas makes up most of the air?|Nitrogen|Oxygen|Carbon dioxide|Argon
What is the only mammal that truly flies?|Bat|Flying squirrel|Colugo|Sugar glider
Which scientist wrote On the Origin of Species?|Charles Darwin|Gregor Mendel|Isaac Newton|Louis Pasteur
What kind of animal is a Komodo dragon?|Lizard|Snake|Crocodile|Salamander

Which part of the cell makes most of its energy?|Mitochondria|Ribosome|Golgi body|Nucleus
What is the most common element in the universe?|Hydrogen|Helium|Oxygen|Carbon
How long does light from the Sun take to reach Earth?|About eight minutes|About one second|About an hour|About a day
Which scientist won Nobel Prizes in both physics and chemistry?|Marie Curie|Albert Einstein|Linus Pauling|Niels Bohr
What is the study of fungi called?|Mycology|Botany|Phycology|Entomology
Which moon of Saturn has a thick atmosphere?|Titan|Enceladus|Mimas|Europa
What is the smallest bone in the human body?|Stapes|Patella|Coccyx|Ulna
What unit measures electrical resistance?|Ohm|Volt|Ampere|Watt
Which animal has cube-shaped droppings?|Wombat|Koala|Platypus|Capybara
At what temperature are Celsius and Fahrenheit the same?|−40|0|−32|100
Which element has the atomic number 1?|Hydrogen|Helium|Lithium|Oxygen
Which mammals lay eggs?|Platypus and echidna|Bat and shrew|Seal and otter|Mole and hedgehog` },

  play: { name: 'Games & Sport', colour: '#ff6a3d', text: `
How many players of one football (soccer) team are on the field?|Eleven|Nine|Ten|Twelve
Which piece in chess moves in an L?|Knight|Bishop|Rook|Queen
In which sport do you score a home run?|Baseball|Cricket|Hockey|Tennis
How many rings are in the Olympic sign?|Five|Four|Six|Seven
In tennis, what does love mean?|Zero|One|Advantage|Out
Which plumber jumps on turtles in video games?|Mario|Sonic|Link|Kirby
What do you call three strikes in a row in bowling?|Turkey|Eagle|Hat-trick|Triple crown
How many cards are in a deck without jokers?|52|48|54|50
In which sport is a puck used?|Ice hockey|Lacrosse|Curling|Polo
What colour is the middle of an archery target?|Yellow|Red|Black|Blue
How many points is a touchdown worth before the kick?|Six|Three|Seven|Five
Which game has falling blocks that you fit into lines?|Tetris|Pong|Pac-Man|Breakout

How many holes are played in a full round of golf?|Eighteen|Nine|Twelve|Twenty
Which country has won the men’s football World Cup five times?|Brazil|Germany|Italy|Argentina
How long is a marathon, to the nearest kilometre?|42|40|45|50
What is one under par on a hole called?|Birdie|Eagle|Bogey|Albatross
In which city were the first modern Olympics held, in 1896?|Athens|Paris|London|Rome
Which boxer said he would float like a butterfly?|Muhammad Ali|Joe Frazier|George Foreman|Mike Tyson
In Minecraft, what hisses before it blows up?|Creeper|Enderman|Zombie|Ghast
What is the highest score with one dart?|60|50|100|20
In which sport would you hear the word scrum?|Rugby|Cricket|Rowing|Fencing
On which surface is the Wimbledon tennis tournament played?|Grass|Clay|Hard court|Carpet
How many squares does a chessboard have?|64|49|81|100
Which company makes the Legend of Zelda games?|Nintendo|Sega|Sony|Atari

In which year was the first men’s football World Cup played?|1930|1924|1950|1934
What is the perfect score in ten-pin bowling?|300|200|250|360
Which country invented the board game Go?|China|Japan|Korea|India
How many points does a try give in rugby union?|Five|Four|Three|Seven
Who was the first gymnast to score a perfect ten at the Olympics?|Nadia Comăneci|Olga Korbut|Mary Lou Retton|Simone Biles
What was the name of the computer that beat Garry Kasparov in 1997?|Deep Blue|AlphaGo|Watson|HAL
In fencing, which weapon may also hit with the edge?|Sabre|Foil|Épée|Rapier
In which video game do you first meet the character GLaDOS?|Portal|Half-Life|BioShock|System Shock
How many dimples has a golf ball, roughly?|Between 300 and 500|Under 100|About 1,000|Exactly 200
What is the longest running race held on the Olympic track?|10,000 metres|5,000 metres|3,000 metres|20,000 metres
In backgammon, how many men has each player?|Fifteen|Twelve|Sixteen|Ten
Which cyclist was known as the Cannibal?|Eddy Merckx|Bernard Hinault|Fausto Coppi|Miguel Induráin` },

  magic: { name: 'Mana & Magic', colour: '#f4ecd0', pack: 'Magic', text: `
In Magic: The Gathering, how many colours of mana are there?|Five|Four|Six|Seven
Which basic land gives green mana?|Forest|Swamp|Plains|Island
Which basic land gives red mana?|Mountain|Swamp|Plains|Island
How much life does a player start with in an ordinary two-player game?|20|30|40|25
Which ability lets a creature attack over those on the ground?|Flying|Trample|Haste|Vigilance
What do you do with a card to use its mana ability, most often?|Tap it|Exile it|Flip it|Reveal it
Which ability lets a creature attack the turn it comes in?|Haste|Reach|Ward|Menace
Which colour is best known for countering spells?|Blue|Green|Red|White

How many cards must a Commander deck have, the commander among them?|100|60|99|80
Which ability kills whatever the creature deals damage to?|Deathtouch|Lifelink|First strike|Infect
How much damage from one commander knocks a player out?|21|20|10|30
Which ability lets a creature block flyers without flying?|Reach|Vigilance|Defender|Flash
How many poison counters make a player lose?|Ten|Five|Seven|Twenty
Which ability means extra damage goes through to the player?|Trample|Menace|Double strike|Shroud
Which two colours are the guild Azorius on Ravnica?|White and blue|Blue and black|White and black|Blue and red
Who designed Magic: The Gathering?|Richard Garfield|Gary Gygax|Klaus Teuber|Steve Jackson

In which year did Magic: The Gathering come out?|1993|1990|1996|1999
Which two colours are the guild Golgari?|Black and green|Red and green|White and green|Black and red
Which step comes right after untap?|Upkeep|Draw|Main|Combat
What is the famous set of nine costly cards from the first sets called?|Power Nine|Nine Titans|Mox Ring|Alpha Nine
Which plane is a whole world of one endless city?|Ravnica|Innistrad|Zendikar|Theros
Where do spells wait until they take effect?|The stack|The queue|The pile|The grave
Which three colours make up the shard Grixis?|Blue, black and red|White, blue and green|Red, green and white|Black, red and green
What does the sign {C} stand for in a mana cost?|Colourless mana|Any colour|Counter|Common mana` },

  north: { name: 'The Frozen North', colour: '#8fb8d8', pack: 'Skyrim', text: `
In Skyrim, what are you called, who can take the souls of dragons?|Dragonborn|Nerevarine|Oblivion Walker|Hero of Kvatch
What does the first shout most players learn do?|Pushes things away|Breathes fire|Slows time|Calls a storm
Which city has the hall called Dragonsreach?|Whiterun|Riften|Solitude|Markarth
What are the undead Nords in the old tombs called?|Draugr|Falmer|Trolls|Atronachs
Which guild has its home under the city of Riften?|Thieves Guild|Companions|Dark Brotherhood|Bards College
Which warriors live in the hall Jorrvaskr?|Companions|Blades|Stormcloaks|Vigilants
On which mountain do the Greybeards live?|Throat of the World|Red Mountain|Mount Anthor|White-Gold Peak
What used to hurt the guard who cannot adventure any more?|An arrow in the knee|A troll’s bite|A fall|A cursed ring

Which dragon is said to eat the world?|Alduin|Paarthurnax|Odahviing|Mirmulnir
Who leads the Stormcloaks?|Ulfric|Tullius|Balgruuf|Galmar
In which city is the seat of the Stormcloaks?|Windhelm|Solitude|Dawnstar|Falkreath
What were the Falmer before they lost their sight?|Snow elves|Wood elves|Dwarves|Giants
Which race looks like cats?|Khajiit|Argonian|Orc|Breton
Where is the school of mages in Skyrim?|Winterhold|Morthal|Markarth|Solitude
Which metal is Daedric armour made from?|Ebony|Iron|Silver|Corundum
What is the language of the shouts?|The dragons’|Old Nordic runes|Dwemer|Ayleid

Which old dragon teaches the Way of the Voice?|Paarthurnax|Durnehviir|Alduin|Viinturuth
Who is the mother that the Dark Brotherhood serves?|The Night Mother|Mother Sithis|Namira|The Pale Lady
To which Daedric prince does the Skeleton Key belong?|Nocturnal|Azura|Meridia|Mephala
In which year did Skyrim come out?|2011|2009|2013|2008
What is the name of the island in the Dragonborn add-on?|Solstheim|Summerset|Vvardenfell|Stros M’Kai
Which vampire lord is the villain of Dawnguard?|Harkon|Movarth|Miraak|Isran
Who was the first Dragonborn?|Miraak|Tiber Septim|Reman|Saint Alessia
Which city was carved by the Dwemer out of the rock?|Markarth|Riften|Whiterun|Windhelm` },

  hoops: { name: 'Above the Rim', colour: '#ff8a1f', pack: 'NBA', text: `
How many players of one basketball team are on the court?|Five|Six|Seven|Four
How many points is a free throw worth?|One|Two|Three|None
How high is the rim in the NBA?|10 feet|9 feet|11 feet|12 feet
Which team did Michael Jordan win six titles with?|Chicago Bulls|Washington Wizards|Detroit Pistons|New York Knicks
How long is the shot clock in the NBA?|24 seconds|30 seconds|20 seconds|35 seconds
Which team plays its home games in Boston?|Celtics|Nets|76ers|Hornets
Which player was known as Shaq?|Shaquille O’Neal|Hakeem Olajuwon|Patrick Ewing|Dwight Howard
How many quarters are in an NBA game?|Four|Two|Three|Five

Who scored 100 points in one NBA game?|Wilt Chamberlain|Kobe Bryant|Michael Jordan|Elgin Baylor
How many points did Kobe Bryant score in his best game?|81|71|60|100
Who passed Kareem Abdul-Jabbar as the top scorer of all time in 2023?|LeBron James|Kevin Durant|Karl Malone|Stephen Curry
Which player is seen in outline on the NBA’s logo, as most people agree?|Jerry West|Larry Bird|Oscar Robertson|Bob Cousy
How many fouls send a player out of an NBA game?|Six|Five|Four|Seven
Which team did Stephen Curry join in 2009?|Golden State Warriors|Charlotte Hornets|Sacramento Kings|Phoenix Suns
What is it called to reach ten or more in three kinds of statistics?|Triple-double|Hat-trick|Three-pointer|Triple threat
From which country does Dirk Nowitzki come?|Germany|Poland|Austria|Serbia

Who invented basketball in 1891?|James Naismith|Abner Doubleday|William Morgan|Walter Camp
Which player has won the most NBA titles, at eleven?|Bill Russell|Sam Jones|Michael Jordan|Robert Horry
In which season did the NBA bring in the three-point line?|1979–80|1969–70|1985–86|1990–91
Which team won 73 games in the 2015–16 regular season?|Golden State Warriors|Chicago Bulls|San Antonio Spurs|Miami Heat
What did players first throw the ball into?|Peach baskets|Milk pails|Nets of rope|Barrels
Which player was called the Iceman?|George Gervin|Clyde Drexler|Walt Frazier|Reggie Miller
Which coach won eleven NBA titles?|Phil Jackson|Red Auerbach|Pat Riley|Gregg Popovich
In which city did the Lakers play before Los Angeles?|Minneapolis|Milwaukee|St. Louis|Syracuse` },

  food: { name: 'The Kitchen', colour: '#e0402e', pack: 'Food', text: `
From which country does pizza come?|Italy|France|Spain|Turkey
What is guacamole made from?|Avocado|Peas|Green pepper|Cucumber
Which nut is used for marzipan?|Almond|Walnut|Peanut|Cashew
What is sushi rice flavoured with?|Vinegar|Soy sauce|Lemon juice|Fish sauce
Which cheese is on a classic Margherita pizza?|Mozzarella|Cheddar|Brie|Gouda
What are raisins?|Dried grapes|Dried plums|Dried dates|Dried figs
What is the main part of hummus?|Chickpeas|Lentils|White beans|Sesame leaves
Which meal do pancakes and maple syrup go with most often?|Breakfast|Lunch|Tea|Supper

Which spice gives paella its yellow colour?|Saffron|Cumin|Mustard|Ginger
What is tofu made from?|Soybeans|Milk|Rice|Wheat
Which fruit do prunes come from?|Plums|Peaches|Cherries|Apricots
What does al dente mean for pasta?|Firm to the bite|Very soft|Fried|With cheese
Which bread is flat and baked in a tandoor?|Naan|Brioche|Focaccia|Baguette
What is the main vegetable in borscht?|Beetroot|Cabbage|Carrot|Turnip
What makes bread dough rise?|Yeast|Salt|Olive oil|Sugar
From which plant does chocolate come?|Cacao|Coffee|Carob|Vanilla

What does the Scoville scale measure?|Heat of chillies|Sweetness|Saltiness|Strength of coffee
Which is the costliest spice by weight?|Saffron|Vanilla|Cardamom|Cinnamon
What is the fifth taste beside sweet, sour, salty and bitter?|Umami|Spicy|Mint|Fat
Which French sauce is made of butter, egg yolk and lemon?|Hollandaise|Béchamel|Velouté|Espagnole
What kind of animal’s milk is real Roquefort made from?|Sheep|Cow|Goat|Buffalo
What is the Japanese stock of kelp and dried fish called?|Dashi|Miso|Mirin|Ponzu
Which grain is real polenta made from?|Maize|Wheat|Barley|Rye
What is ghee?|Clarified butter|Curdled milk|Flatbread|Chickpea flour` },
};
