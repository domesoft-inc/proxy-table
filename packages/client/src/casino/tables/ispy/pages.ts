// The five I Spy books, ten pages each: what lies about on a page, and the riddle that says what to find.
// `[words|sign]` in a riddle is one thing to find; each page has eight, and none of them lies about.
export interface Page { name: string; ground: string; clutter: string; riddle: string }
export interface Book { name: string; cover: string; ink: string; pages: readonly Page[] }
const page = (name: string, ground: string, clutter: string, riddle: string): Page => ({ name, ground, clutter, riddle });

export const BOOKS: readonly Book[] = [
  { name: 'Toy Chest', cover: '#d5303a', ink: '#ffe58a', pages: [
    page('The Toy Box', 'wood #c98a4b', '🧸🪀🎲🧩🚂🚗🎨🪁🔵🟡🟢🔴🧱🎈', 'I spy [a trumpet|🎺], [a duck|🦆] in a row, [a small yellow taxi|🚕], [a ribbon|🎀] in a bow; [a rocket|🚀], [a robot|🤖], [a drum|🥁] with a beat, and [one lonely sock|🧦] that has lost its feet.'),
    page('Building Blocks', 'grid #8fc7ec', '🧱🟥🟦🟨🟩🟧🟪🔺🔷🔶🔵🟡⬛', 'I spy [a hammer|🔨], [a castle|🏰] so grand, [a wrench|🔧] and [a bolt|🔩] that were dropped from a hand; [a snail|🐌] going nowhere, [an anchor|⚓] of blue, [a ladybug|🐞] climbing, [a key|🔑] to get through.'),
    page('Marble Run', 'felt #2c6b4a', '🔴🟠🟡🟢🔵🟣🟤⚪⚫🔮🌐', 'I spy [a football|🏈], [an eye|👁️] looking back, [the eight ball|🎱] that rolled from the billiards rack; [a cherry|🍒], [a tennis ball|🎾], [a moon|🌕] shining bright, [a cookie|🍪], and [a globe|🌍] with a green continent in sight.'),
    page('Tea Party', 'check #f6c6d8', '☕🍵🧁🍰🍩🍬🍭🌸🌷🥄🍓', 'I spy [a teddy|🧸] who came as a guest, [a rabbit|🐇], [a clock|⏰] that has earned a rest; [a lemon|🍋], [a crown|👑], [a spoon|🥢] made of two, [a butterfly|🦋] and [a little red shoe|👠].'),
    page('The Race Track', 'road #5b6068', '🏎️🚗🚙🚚🚌🚓🚑🚒🚛🚧🚕', 'I spy [a tractor|🚜], [a bike|🚲] on the go, [a traffic light|🚦] telling the racers to slow; [a helicopter|🚁], [a trophy|🏆], [a flag|🏁] with its squares, [a turtle|🐢] who races, and [a cat|🐈] who just stares.'),
    page('Dress-Up Trunk', 'cloth #7d5ba6', '👗👚👕👖🧥🧣🧤👒🎩👢👜', 'I spy [a mask|🎭] with two faces to wear, [a comb|💇] and [a lipstick|💄], [a ring|💍] on the chair; [an umbrella|☂️], [dark glasses|🕶️], [a pirate’s black flag|🏴‍☠️], and [a banana|🍌] forgotten inside of a bag.'),
    page('Craft Table', 'wood #e0b57a', '🖍️✏️🖌️🎨📎📌📐📏✂️🧵🧶', 'I spy [a parrot|🦜], [a leaf|🍁] turning red, [a safety pin|🧷] holding somebody’s thread; [a magnet|🧲], [a light bulb|💡], [a star|⭐] shining too, [an ant|🐜], and [a glass|🥛] of the milk, not the glue.'),
    page('The Ball Pit', 'dots #4aa3d8', '🔴🔵🟡🟢🟣🟠🏐⚽🏀', 'I spy [a frog|🐸], [a whistle|📯] to blow, [a mitten|🧤] that nobody wears in the snow; [an octopus|🐙], [a phone|📱], [a pear|🍐] that is green, and [a mouse|🐁] with [a cheese|🧀], as small as you’ve seen.'),
    page('Music Corner', 'boards #a0562f', '🎸🎹🥁🎺🎻🎷🎵🎶🎼📻', 'I spy [a microphone|🎤], [a bell|🔔] to ring, [a bird|🐦] on the branch who is learning to sing; [headphones|🎧], [a disc|💿], [a cricket|🦗] in tune, [a candle|🕯️], and [a pair of dancing shoes|🩰] from the month of June.'),
    page('Bedtime', 'stars #27305e', '⭐🌟✨🌙☁️🧸🛏️💤', 'I spy [the soap|🧼], [an owl|🦉] on the sill, [a book|📖] and [a sheep|🐑] that will not stand still; [a lamp|🔦], [a slice of pizza|🍕] from tea, [a ghost|👻], and [a dragon|🐉] as sleepy as me.'),
  ] },
  { name: 'Wizard’s Study', cover: '#4a2a86', ink: '#ffd86a', pages: [
    page('The Potion Shelf', 'shelf #5a3a24', '⚗️🧪🥃🍶🍾🏺🧴🔮', 'I spy [a spider|🕷️], [a skull|💀] on the shelf, [a bat|🦇] that is hanging all by itself; [a mushroom|🍄], [a lizard|🦎], [a bone|🦴] from a dog, [a flame|🔥], and [the face of a worried old frog|🐸].'),
    page('The Library', 'shelf #6b4326', '📕📗📘📙📚📔📒📓📜', 'I spy [spectacles|👓], [a pen|🖋️] and its ink, [a cup|☕] of the coffee that wizards all drink; [an hourglass|⏳], [a mouse|🐁], [a locked-up lock|🔒], [a red apple|🍎], and [a grandfather’s clock|🕰️].'),
    page('Map Room', 'paper #d9bf8c', '🗺️📜🧭📍🏔️🌋🏝️🌲', 'I spy [a ship|⛵] and [a whale|🐋] in the sea, [an X|❌] for the treasure, [a castle|🏰], [a key|🗝️]; [a camel|🐫], [a telescope|🔭] pointed up high, and [a dragon|🐲] who marks where the maps go awry.'),
    page('The Herb Garden', 'grass #4d7a3a', '🌿🌱🍀🌾🌻🌼🌵🍃', 'I spy [a snail|🐌], [a bee|🐝] passing through, [a carrot|🥕], [a watering can full of blue|💧]; [a toadstool|🍄], [a grub|🐛], [a basket|🧺] to fill, and [a hedgehog|🦔] asleep at the foot of the hill.'),
    page('Crystal Cave', 'cave #2f3553', '💎🔷🔹💠🔮🗿🔶', 'I spy [a lantern|🏮], [a pick|⛏️] in the stone, [a medal|🥇], and [a crown|👑] that fell off of its throne; [a bat|🦇], [a red heart|❤️], [a star|⭐] in the night, and [a snowman|⛄] who never comes out in the light.'),
    page('Familiar Friends', 'rug #7a2e3a', '🐱🦉🐈🐁🐀🦇🐾', 'I spy [a fish|🐟] in a bowl of its own, [a parrot|🦜], [a snake|🐍], and [a very good bone|🦴]; [a ball of red wool|🧶], [an eagle|🦅], [a hat|🎩], and [a bell|🔔] that was meant for the neck of the cat.'),
    page('The Star Chart', 'stars #10173a', '⭐🌟✨💫🪐🌙☄️', 'I spy [the sun|☀️], [a rocket|🚀] in flight, [a saucer|🛸], [a crab|🦀] made of pinpricks of light; [a lion|🦁], [a bow and its arrow|🏹], [a bull|🐂], and [the round face of a moon|🌝] that is full.'),
    page('The Kitchen Cauldron', 'stone #5d5a66', '🥕🧅🥔🌽🍆🧄🍲🥄', 'I spy [an eye|👁️] and [a boot|🥾] in the stew, [a pepper|🌶️] too hot for the cook to chew; [an egg|🥚], [a pretzel|🥨], [a knife|🔪] and [a thigh|🍗], and [the last little slice of a blueberry pie|🥧].'),
    page('Cloaks and Hats', 'cloth #2f5a6e', '🎩🧥🧣🧤👢🥾🎒', 'I spy [a rabbit|🐇], [a dove|🕊️] in the sleeves, [a button|🔘], [a moth|🦋] and [a handful of leaves|🍂]; [the ace of spades|🂡], [a rose|🌹] for a friend, and [a painting|🖼️] that shows how the story will end.'),
    page('The Duelling Hall', 'boards #4a3a5e', '🌟✨💥⚡🔥💫🛡️', 'I spy [crossed swords|⚔️], [a snowflake|❄️] of ice, [a tornado|🌪️], [a duck|🦆] who was once Mister Price; [a trophy|🏆], [a bandage|🩹], [a parachute|🪂] that fell, and [a tooth|🦷] someone lost to a mispronounced spell.'),
  ] },
  { name: 'Night Market', cover: '#1b6b5a', ink: '#ffcf5a', pages: [
    page('The Lantern Gate', 'night #1e2448', '🏮🎐✨🎏🎋🧧', 'I spy [a cat|🐈] on the wall in the dark, [a dragon|🐉], [a firework|🎆] over the park; [a drum|🥁], [a bicycle|🚲], [a moth|🦋] near the glow, [an umbrella|☂️], and [a moon|🌙] that is hanging down low.'),
    page('The Noodle Stand', 'wood #8a4a2a', '🍜🍲🥢🍚🥟🍥🍤🧄', 'I spy [a lemon|🍋], [a fish|🐟] with its head, [a teacup|🍵], [a hot little pepper of red|🌶️]; [an egg|🥚] cut in half, [a clock|🕐] striking one, [a fire|🔥], and [a bill|🧾] to be paid when you’re done.'),
    page('The Fruit Seller', 'crate #b57a3a', '🍎🍊🍐🍑🥭🍇🍈🍏', 'I spy [a pineapple|🍍] wearing a crown, [a worm|🐛], [a banana|🍌] turned upside down; [a kiwi|🥝], [a coconut|🥥], [cherries|🍒] for two, [a scale|⚖️], and [an avocado|🥑] hidden from you.'),
    page('The Spice Merchant', 'sacks #c27a2c', '🌶️🧂🥜🌿🧄🧅🌰', 'I spy [a camel|🐪] who carried it all, [a bee|🐝] and [its honey|🍯], [a mouse|🐁] very small; [a lamp|🪔], [a scroll|📜] with a secret to tell, [a star|⭐], and [a nose|👃] that enjoys the good smell.'),
    page('The Trinket Table', 'cloth #5a2a4a', '💍📿💎🔔🥇🗝️🧿⌚', 'I spy [a camera|📷], [an elephant|🐘] of gray, [a shell|🐚] from a beach that is far, far away; [a top hat|🎩], [a dice|🎲], [a guitar|🎸] to strum, [a scarf|🧣], and [a soldier’s old battered drum|🥁].'),
    page('The Flower Cart', 'cobble #6d6a72', '🌹🌷🌻🌺🌸💐🌼🥀', 'I spy [a frog|🐸], [a pair of scissors|✂️] to snip, [a watering drop|💧] that is starting to drip; [a letter|💌] of love, [a cactus|🌵], [a bee|🐝], [a four-leafed clover|🍀], and [a small Christmas tree|🎄].'),
    page('The Sweet Stall', 'check #f2b6c8', '🍬🍭🍫🍩🍪🧁🍡🍮', 'I spy [an ice cream|🍦] about to fall, [a tooth|🦷] that should not have been here at all; [a balloon|🎈], [a strawberry|🍓], [popcorn|🍿] in a box, [a bear|🧸], [a crown|👑], and [a sly orange fox|🦊].'),
    page('The Mask Maker', 'boards #6a2f2a', '🎭👺👹🤡👽🤖🎨', 'I spy [a tiger|🐯], [a monkey|🐵], [a pig|🐷], [a paintbrush|🖌️], [a grandmother’s wig|👵]; [a skull|💀], [a parrot|🦜], and last but not least [an actual lion|🦁], a very shy beast.'),
    page('The Junk Dealer', 'metal #5f6a70', '⚙️🔩🔧🔨🔋🧰📻💾', 'I spy [a toilet|🚽], [a phone|☎️] with a cord, [a violin|🎻], and [a knight’s rusty sword|🗡️]; [a toaster’s burnt bread|🍞], [a duck|🦆], [an old chair|🪑], and [a suitcase|🧳] that nobody noticed was there.'),
    page('Closing Time', 'night #161a33', '🏮📦🧺🛒🛍️🗑️', 'I spy [a broom|🧹], [a raccoon|🦝] on the prowl, [a sleepy old guard|💂], and [a wide-awake owl|🦉]; [a bus|🚌] for the last ride, [a lock|🔒] on the door, [a purse|👛], and [an apple|🍎] that rolled on the floor.'),
  ] },
  { name: 'Under the Sea', cover: '#0e5a9a', ink: '#c9f4ff', pages: [
    page('The Coral Reef', 'sea #1a7fb0', '🌺🐠🐟🐡🌿💦', 'I spy [a seahorse|🎠] who gives rides for free, [a turtle|🐢], [a crab|🦀], [an octopus|🐙] at tea; [a starfish|⭐], [a pearl|⚪], [a rod|🎣] with no bait, and [a clownfish’s clown|🤡] who was running quite late.'),
    page('The Sunken Ship', 'deep #123a5c', '⚓🛢️📦🐟💦⛓️', 'I spy [a skull|💀], [a cannon|💣] gone cold, [a parrot|🦜], [a crown|👑] of old pirate gold; [a map|🗺️], [a bottle|🍾], [a boot|🥾] full of sand, and [a compass|🧭] still pointing the way to dry land.'),
    page('Treasure Cove', 'sand #d9b36a', '🥇💎👑💍🐚🏺', 'I spy [a key|🗝️], [a monkey|🐒] on guard, [a flag|🏴‍☠️], [a palm tree|🌴] and [a lone playing card|🃏]; [a shovel|⛏️], [a crab|🦀] with a pinch and a frown, and [a rubber duck|🦆] bobbing serenely down.'),
    page('The Deep Dark', 'deep #0a1a36', '💦✨🐟🦑', 'I spy [a submarine’s light|🔦], [a shark|🦈], [a lamp|💡] on a fish that can glow in the dark; [an eye|👁️], [a great whale|🐋], [a telephone|☎️] deep, [an alien|👽], and [a clam|🦪] who is trying to sleep.'),
    page('The Kelp Forest', 'kelp #1d6a58', '🌿🍃🌱🐟💦', 'I spy [an otter|🦦], [a whale|🐳] in the weed, [a book|📕] that a mermaid came down here to read; [a snail|🐌], [a sock|🧦], [a red fish|🦞] with claws, [a bell|🔔], and [a bear|🐻] with wet fur on his paws.'),
    page('The Mermaid’s Mirror', 'sea #4a8fc0', '🐚💦🌺💎🌸', 'I spy [a mermaid|🧜‍♀️] with very long hair, [a camera|📷], [a comfortable chair|🪑]; [a lipstick|💄], [a swan|🦢], [a bow|🎀] made of lace, [a ring|💍], and [a fork|🍴] that she thinks is for washing her face.'),
    page('The Penguin Shore', 'ice #bfe3f2', '🐧❄️🧊🌨️🐟', 'I spy [a bear|🐻] who is far from his home, [an igloo of sorts|⛺], and [a small garden gnome|🎅]; [a sled|🛷], [a scarf|🧣], [a hot cup of tea|🍵], [a coat|🧥], and [a walrus-sized skate|⛸️] by the sea.'),
    page('The Harbor', 'boards #8a6a4a', '⛵🚤⚓🛥️🐟🧶', 'I spy [a lighthouse|🗼], [a gull|🕊️] in the sky, [a pelican’s lunch|🍟] as it goes flying by; [a ticket|🎫], [a guard|👮], [an umbrella|⛱️], [a cat|🐈], and [a lobster|🦞] who’d rather not stay for a chat.'),
    page('The Tide Pool', 'sand #c8a878', '🐚🗿💦🌿⭐', 'I spy [a shrimp|🦐], [a bottle|🍼] of blue, [a sandal|👡] that used to be one of a two; [a crab|🦀], [sunglasses|🕶️], [a kite|🪁] on the breeze, [an ice cream|🍦], and [a squid|🦑] who would like to say please.'),
    page('The Underwater Zoo', 'sea #2a6fa8', '🐠🐟🐡🦐🌺💦', 'I spy [a dolphin|🐬], [a crocodile’s grin|🐊], [a frog|🐸], and [a scuba mask|🤿] for diving in; [a ticket|🎟️], [a zebra|🦓] who swam the wrong way, [a hippo|🦛], and [a duck|🦆] who is here for the day.'),
  ] },
  { name: 'Haunted Attic', cover: '#3a2a3a', ink: '#ff9a4a', pages: [
    page('Up the Stairs', 'boards #4b3a30', '🕸️📦🪑🖼️🕯️🧳', 'I spy [a ghost|👻] who is shy as can be, [a cat|🐈], [a clock|🕰️] striking quarter past three; [a doll|🎎], [a mouse|🐁], [a slipper|🥿] of silk, [a lantern|🔦], and [a saucer of very old milk|🥛].'),
    page('Spider Corner', 'cave #37303f', '🕸️🕷️🐝🦟🐜', 'I spy [a butterfly|🦋] caught by surprise, [a pair of old glasses|👓], [two little eyes|👀]; [a pin|📍], [a button|🔘], [a cricket|🦗], [a bat|🦇], and [a bowler|🎩], the spider’s own favorite hat.'),
    page('Grandmother’s Trunk', 'cloth #6a4a4a', '🧵🧶🧣👗👒🧤📜', 'I spy [a wedding ring|💍], [a dried rose|🌹], [a letter|✉️], [a key|🔑], and [a clip for the nose|📎]; [a photograph’s camera|📷], [a locket of heart|💝], [a teacup|☕] whose handle is falling apart.'),
    page('The Broken Toys', 'boards #5a4a3e', '🧸🪀🧩🚂🎲🎯🪁', 'I spy [a bandage|🩹], [a robot|🤖] with rust, [a jack with no box|🤡], [a sword|🗡️] in dust; [a football|🏈], [a horse|🐴] with one eye, [a drum|🥁], and [a balloon|🎈] that somehow stayed high.'),
    page('The Portrait Wall', 'wall #5b2f3a', '🖼️🕯️🎭🕸️', 'I spy [a vampire|🧛], [a wolf|🐺] in a frame, [a princess|👸], [a knight’s shield|🛡️] without any name; [a dog|🐕], [an owl|🦉], [a king’s golden crown|👑], and [a clown|🤡] who is hanging, of course, upside down.'),
    page('Pumpkin Night', 'night #2a1a3a', '🎃🍂🍁🌽🕯️🍬', 'I spy [a witch|🧙], [a broomstick|🧹] to fly, [a moon|🌕] and [a bat|🦇] as it flutters on by; [a zombie|🧟], [a scarecrow’s straw hat|👒], [a cat|🐈], and [a skeleton’s head|💀] sitting there on the mat.'),
    page('The Rainy Window', 'rain #3a4a5e', '🌧️💧☁️🍂🌫️', 'I spy [a lightning bolt|⚡], [an umbrella|☂️], [a frog|🐸], [a pair of green boots|👢], and [a wet, muddy dog|🐕]; [a teacup|☕], [a rainbow|🌈] as soon as it clears, and [a snail|🐌] who has not had such fun in years.'),
    page('The Secret Laboratory', 'metal #46525a', '🧪⚗️🔬💡🔋⚙️🧫', 'I spy [a brain|🧠], [a magnet|🧲], [a bone|🦴], [an alien’s hand|👽] on the end of the phone; [a rat|🐀], [a pair of gloves|🧤], [a sandwich|🥪] half eaten, and [a cactus|🌵] in the corner that will not be beaten.'),
    page('The Midnight Feast', 'check #4a3a5a', '🍰🍗🍷🕯️🍞🧀🍇', 'I spy [an eyeball|👁️] served with a grin, [a pear|🍐], [a snake|🐍] in the salad tin; [a spoon|🥄], [a skull cup|💀], [a mouse|🐁] in the cake, [a spider|🕷️], and [a stomach|💊] that soon will ache.'),
    page('Sunrise', 'dawn #e08a5a', '☁️🌤️🍂🕊️🌅🌻', 'I spy [the sun|🌞], [a rooster|🐓], [a ghost|👻] off to bed, [a toast|🍞] and [an egg|🍳] with a yolk that is red; [a newspaper|📰], [a bus|🚌], [a fresh cup of brew|☕]: good night to the attic, and good morning to you!'),
  ] },
];
export const findsOf = (p: Page): { words: string; sign: string }[] => [...p.riddle.matchAll(/\[([^|\]]+)\|([^\]]+)\]/g)].map((m) => ({ words: m[1]!, sign: m[2]! }));

export const PAGE_W = 1600;
export const PAGE_H = 1040;
export interface Lying { sign: string; x: number; y: number; size: number; turn: number; /** Which of the eight it is, or -1. */ item: number }
/** Where everything lies; always the same for the same page. */
export function layOut(book: number, nth: number): Lying[] {
  let seed = (book * 97 + nth * 13 + 7) * 2654435761 % 4294967296;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const p = BOOKS[book]!.pages[nth]!;
  const finds = findsOf(p);
  const clutter = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(p.clutter)].map((s) => s.segment);
  // What is to be found is spread over eight parts of the page, in any order.
  const parts = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 7; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [parts[i], parts[k]] = [parts[k]!, parts[i]!];
  }
  const hidden = finds.map(({ sign }, item): Lying => {
    const part = parts[item]!;
    const size = 52 + random() * 22;
    return { sign, item, size, turn: (random() - 0.5) * 1.1, x: (part % 4 + 0.2 + random() * 0.6) * (PAGE_W / 4), y: (Math.floor(part / 4) + 0.18 + random() * 0.64) * (PAGE_H / 2) };
  });
  const out: Lying[] = [];
  const [across, down] = [19, 12];
  for (let i = 0; i < across * down; i++) {
    const size = 62 + random() ** 2 * 62;
    const x = ((i % across) + 0.5 + (random() - 0.5) * 0.8) * (PAGE_W / across);
    const y = (Math.floor(i / across) + 0.5 + (random() - 0.5) * 0.8) * (PAGE_H / down);
    const sign = clutter[Math.floor(random() * clutter.length)]!;
    const turn = (random() - 0.5) * 2.4;
    // Nothing covers what is to be found by much.
    if (hidden.some((h) => Math.hypot(h.x - x, h.y - y) < (h.size + size) * 0.4)) continue;
    out.push({ sign, x, y, size, turn, item: -1 });
  }
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [out[i], out[k]] = [out[k]!, out[i]!];
  }
  // They lie in the heap, not on top of it.
  hidden.forEach((h, i) => out.splice(Math.floor(((i + 1) / 9) * out.length), 0, h));
  return out;
}
/** What lies at a place of the page: the thing to find there, if there is one. */
export const findAt = (lying: readonly Lying[], x: number, y: number): number => lying.filter((l) => l.item >= 0 && Math.hypot(l.x - x, l.y - y) < l.size * 0.62).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]?.item ?? -1;
