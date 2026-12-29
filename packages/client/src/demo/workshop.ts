// The card workshop on invented cards, for the dev server (?workshop).
import { memoryDisk } from '../desktop/disk.js';
import { openWorkshop } from '../ui/workshop/workshop.js';
import { createWorkshop } from '../workshop/store.js';
import { card, setFile } from '../workshop/testKit.js';
import '../ui/lobby.css';

export function startWorkshopDemo(): void {
  const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
  const library = memoryDisk({
    'customsets/Test.xml': bytes(setFile(card('Alpha Ox'), card('Beta Imp', { text: '{T}: Add {G}.' }), card('Gamma Elk'))),
    'customsets/Other.xml': bytes(setFile(card('Delta Yak'))),
  });
  const work = memoryDisk();
  const workshop = createWorkshop(library, work);
  openWorkshop({
    workshop,
    library,
    showUploads: async () => {
      const files = await workshop.offerUpload();
      throw new Error(files.length ? `To upload: ${files.join(', ')}` : 'Nothing to upload yet.');
    },
  });
}
