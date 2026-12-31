// The card workshop for the dev server (?workshop): invented cards, or files imported from this
// computer. Everything is a copy held in the page; nothing on disk is written, and a reload starts again.
import { memoryDisk } from '../desktop/disk.js';
import { uploadMessage } from '../ui/workshop/model.js';
import { h } from '../ui/dom.js';
import { openWorkshop } from '../ui/workshop/workshop.js';
import { readFields, writeFields, type CardFields } from '../workshop/fields.js';
import { copyCurrent } from '../workshop/currentCopy.js';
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
    example('Bog Giant // Stomp About', { layout: 'adventure', manaCost: '2G // 1G', typeLine: 'Creature — Giant // Sorcery — Adventure', text: 'Bogstride (This creature can\'t be blocked by creatures with power 2 or less.)\n\n---\n\nDestroy target artifact.', power: '4', toughness: '3', number: '7' }),
    linked(example('Siege of the Lily Pad', { layout: 'transform', manaCost: '2G', typeLine: 'Battle — Siege', text: 'When Siege of the Lily Pad enters, draw a card.', power: '', toughness: '', loyalty: '4', number: '8' }), '<related attach="transform">Lily Pad Colossus</related>'),
    linked(example('Lily Pad Colossus', { layout: 'transform', side: 'back', manaCost: '', colors: 'G', typeLine: 'Creature — Frog Giant', text: 'Reach', power: '6', toughness: '6', number: '9' }), '<related attach="transform">Siege of the Lily Pad</related>'),
    example('The Long Rain', { manaCost: '1UU', typeLine: 'Enchantment — Saga', text: '(As this Saga enters and after your draw step, add a lore counter.)\nI, II — Draw a card.\nIII — Return all creatures to their owners\' hands.', power: '', toughness: '', number: '10' }),
    example('Pond Warden', { manaCost: 'G', typeLine: 'Enchantment — Class', text: 'When Pond Warden enters, you gain 2 life.\n{2}{G}: Level 2\nFrogs you control get +1/+1.\n{4}{G}: Level 3\nFrogs you control have trample.', power: '', toughness: '', number: '11' }),
    example('Reed Apprentice', { layout: 'leveler', manaCost: '1W', typeLine: 'Creature — Frog Monk', text: 'Level up {1}\nLEVEL 2-4\n3/3\nVigilance\nLEVEL 5+\n5/5\nFlying, vigilance', power: '2', toughness: '2', number: '12' }),
  ],
  Other: [example('Clockwork Heron', { manaCost: '3', typeLine: 'Artifact Creature — Bird', text: 'Flying, bogstride', power: '2', toughness: '2', number: '1' })],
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

type Files = Record<string, Uint8Array>;

/** A button that asks for files on this computer and hands them on. Nothing leaves the page. */
function picker(label: string, folder: boolean, take: (files: File[]) => void): HTMLElement {
  const input = h('input', { type: 'file', multiple: true, hidden: true });
  if (folder) input.setAttribute('webkitdirectory', '');
  else input.accept = '.xml';
  input.addEventListener('change', () => {
    take([...(input.files ?? [])]);
    input.value = '';
  });
  const button = h('button.ws-btn', { type: 'button' }, label);
  button.addEventListener('click', () => input.click());
  return h('span', null, button, input);
}

const bytesOf = async (file: File): Promise<Uint8Array> => new Uint8Array(await file.arrayBuffer());

interface Screen { files: Files; imported: boolean; work: ReturnType<typeof memoryDisk> }

let closeLast: (() => Promise<boolean>) | undefined;
let shown: Screen = { files: {}, imported: false, work: memoryDisk() };
let opening: Promise<void> = Promise.resolve();

/** One after the other, each building on the one before, so that no import is lost to the next. */
function open(change: (before: Screen) => Screen): void {
  opening = opening.then(async () => {
    if (!closeLast || (await closeLast())) show(change(shown));
  });
}

/** Opens the workshop on these files, with the import buttons in its header. */
function show(screen: Screen): void {
  shown = screen;
  const { files, imported, work } = screen;
  const library = memoryDisk(files);
  const workshop = createWorkshop(library, work);
  closeLast = openWorkshop({
    workshop,
    library,
    copyCurrent: async () => {
      const { folder, files } = await copyCurrent(library, memoryDisk());
      return `In the real app ${files.join(', ')} would now be in Documents\\Proxy Table Decks\\${folder}.`;
    },
    showUploads: async () => {
      const offer = await workshop.offerUpload();
      return uploadMessage(offer) || `In the real app a folder opens here holding: ${offer.files.join(', ')}`;
    },
  });

  // Imported sets replace the examples; pictures join whatever sets are loaded.
  const sets = picker('Import set files', false, (chosen) => {
    void Promise.all(chosen.map(async (f) => [`customsets/${f.name}`, await bytesOf(f)] as const)).then((read) => {
      if (read.length === 0) return;
      open((before) => {
        const pictures = before.imported ? Object.entries(before.files).filter(([path]) => path.startsWith('pics/')) : [];
        return { files: Object.fromEntries([...pictures, ...read]), imported: true, work: memoryDisk() };
      });
    });
  });
  const pictures = picker('Import pictures', true, (chosen) => {
    const images = chosen.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name));
    // A set's pictures are in a folder named after it, however deep the chosen folder is.
    void Promise.all(images.map(async (f) => [`pics/CUSTOM/${f.webkitRelativePath.split('/').slice(-2).join('/')}`, await bytesOf(f)] as const)).then((read) => {
      if (read.length > 0) open((before) => ({ ...before, files: { ...before.files, ...Object.fromEntries(read) } }));
    });
  });
  document.querySelector('.ws-head .ws-saved')!.before(sets, pictures);
}

export async function startWorkshopDemo(): Promise<void> {
  const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
  const files: Files = {
      ...Object.fromEntries(Object.entries(EXAMPLES).map(([set, cards]) => [`customsets/${set}.xml`, bytes(setFile(...cards).replaceAll('<name>Test</name>', `<name>${set}</name>`).replaceAll('>Test</set>', `>${set}</set>`))])),
      'pics/CUSTOM/Test/Puddle Knight.png': await picture('Puddle Knight', '#8a7f4a'),
      'pics/CUSTOM/Test/Sudden Drizzle.png': await picture('Sudden Drizzle', '#35607f'),
      'pics/CUSTOM/Test/Lantern Marsh.png': await picture('Lantern Marsh', '#2f6b56'),
    };
  show({ files, imported: false, work: memoryDisk() });
}
