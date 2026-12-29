// The card workshop on invented cards, for the dev server (?workshop). Nothing is kept: a reload
// starts again.
import { memoryDisk } from '../desktop/disk.js';
import { uploadMessage } from '../ui/workshop/model.js';
import { openWorkshop } from '../ui/workshop/workshop.js';
import { readFields, writeFields, type CardFields } from '../workshop/fields.js';
import { createWorkshop } from '../workshop/store.js';
import { card, setFile } from '../workshop/testKit.js';
import '../ui/styles.css';


/** An invented card, its cost, colours and table row worked out as the workshop would. */
function example(name: string, fields: Partial<CardFields>): string {
  const blank = card(name);
  return writeFields(blank, { ...readFields(blank, 'Test'), ...fields }, 'Test');
}

/** The same card naming another, as a card names its token. */
const linked = (block: string, link: string): string => block.replace('</card>', `  ${link}\r\n    </card>`);

const EXAMPLES: Record<string, string[]> = {
  Test: [
    example('Puddle Knight', { manaCost: '2W', typeLine: 'Creature — Frog Knight', text: 'Vigilance\nWhen Puddle Knight enters, you gain 2 life.', flavorText: '"The pond is under my protection."', power: '2', toughness: '3', number: '1' }),
    example('Sudden Drizzle', { manaCost: '1U', typeLine: 'Instant', text: 'Counter target spell unless its controller pays {2}.', power: '', toughness: '', rarity: 'uncommon', number: '2' }),
    example('Lantern Marsh', { manaCost: '', typeLine: 'Land', text: '{T}: Add {G} or {U}.', power: '', toughness: '', rarity: 'rare', number: '3' }),
    linked(example('Morro, the Mud Sage', { manaCost: '2GG', typeLine: 'Legendary Planeswalker — Morro', text: '+1: Draw a card.\n−3: Create a 3/3 green Frog creature token.', power: '', toughness: '', loyalty: '4', rarity: 'mythic', number: '4' }), '<related>Frog</related>'),
    linked(example('Frog', { manaCost: '', typeLine: 'Token Creature — Frog', text: '', power: '3', toughness: '3', number: '5', token: true }), '<reverse-related>Morro, the Mud Sage</reverse-related>'),
    example('Ember // Frost', { layout: 'split', manaCost: '1R // 1U', typeLine: 'Instant // Sorcery', text: 'Ember deals 2 damage to any target.\n\n---\n\nTap target creature.\nDraw a card.', power: '', toughness: '', number: '6' }),
    example('Bog Giant // Stomp About', { layout: 'adventure', manaCost: '2G // 1G', typeLine: 'Creature — Giant // Sorcery — Adventure', text: 'Trample\n\n---\n\nDestroy target artifact.', power: '4', toughness: '3', number: '7' }),
    linked(example('Siege of the Lily Pad', { layout: 'transform', manaCost: '2G', typeLine: 'Battle — Siege', text: 'When Siege of the Lily Pad enters, draw a card.', power: '', toughness: '', loyalty: '4', number: '8' }), '<related attach="transform">Lily Pad Colossus</related>'),
    linked(example('Lily Pad Colossus', { layout: 'transform', side: 'back', manaCost: '', colors: 'G', typeLine: 'Creature — Frog Giant', text: 'Reach', power: '6', toughness: '6', number: '9' }), '<related attach="transform">Siege of the Lily Pad</related>'),
  ],
  Other: [example('Clockwork Heron', { manaCost: '3', typeLine: 'Artifact Creature — Bird', text: 'Flying', power: '2', toughness: '2', number: '1' })],
};

/** A plain invented picture, drawn here so that the workshop has one to show. */
async function picture(name: string, colour: string): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 488;
  canvas.height = 680;
  const g = canvas.getContext('2d')!;
  g.fillStyle = colour;
  g.fillRect(0, 0, 488, 680);
  g.fillStyle = '#ffffff';
  g.font = 'bold 40px sans-serif';
  g.textAlign = 'center';
  g.fillText(name, 244, 340);
  const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function startWorkshopDemo(): Promise<void> {
  const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
  const library = memoryDisk({
    ...Object.fromEntries(Object.entries(EXAMPLES).map(([set, cards]) => [`customsets/${set}.xml`, bytes(setFile(...cards).replaceAll('<name>Test</name>', `<name>${set}</name>`).replaceAll('>Test</set>', `>${set}</set>`))])),
    'pics/CUSTOM/Test/Puddle Knight.png': await picture('Puddle Knight', '#8a7f4a'),
    'pics/CUSTOM/Test/Sudden Drizzle.png': await picture('Sudden Drizzle', '#35607f'),
    'pics/CUSTOM/Test/Lantern Marsh.png': await picture('Lantern Marsh', '#2f6b56'),
  });
  const work = memoryDisk();
  const workshop = createWorkshop(library, work);
  openWorkshop({
    workshop,
    library,
    showUploads: async () => {
      const offer = await workshop.offerUpload();
      return uploadMessage(offer) || `In the real app a folder opens here holding: ${offer.files.join(', ')}`;
    },
  });
}
