// The card workshop in the desktop app: the synced card folder is what it reads, "workshop" in the
// app's local data is where it writes (workshop/store.ts).
import { uploadMessage } from '../ui/workshop/model.js';
import { openWorkshop } from '../ui/workshop/workshop.js';
import { createWorkshop, UPLOAD } from '../workshop/store.js';
import { appDisk, workshopDisk } from './disk.js';
import { pathIn } from './library.js';

export async function openDesktopWorkshop(): Promise<void> {
  const library = await appDisk();
  const workshop = createWorkshop(library, await workshopDisk());
  openWorkshop({
    workshop,
    library,
    async showUploads() {
      const offer = await workshop.offerUpload();
      const [first] = offer.files;
      if (first === undefined) return uploadMessage(offer);
      const { appLocalDataDir } = await import('@tauri-apps/api/path');
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
      await revealItemInDir(pathIn(await appLocalDataDir(), `workshop/${UPLOAD}/${first}`));
      return uploadMessage(offer);
    },
  });
}
