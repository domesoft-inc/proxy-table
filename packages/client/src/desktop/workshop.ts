// The card workshop in the desktop app: the synced card folder is what it reads, "workshop" in the
// app's local data is where it writes (workshop/store.ts), with a copy of each edited set in Documents.
import { uploadMessage } from '../ui/workshop/model.js';
import { openWorkshop } from '../ui/workshop/workshop.js';
import { copyCurrent } from '../workshop/currentCopy.js';
import { createWorkshop, UPLOAD } from '../workshop/store.js';
import { appDisk, COPIES, copiesDisk, workshopDisk } from './disk.js';
import { pathIn } from './library.js';

export async function openDesktopWorkshop(): Promise<void> {
  const library = await appDisk();
  const copies = await copiesDisk();
  const workshop = createWorkshop(library, await workshopDisk(), copies);
  openWorkshop({
    workshop,
    library,
    async copyCurrent() {
      const { folder, files } = await copyCurrent(library, copies);
      const { documentDir } = await import('@tauri-apps/api/path');
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
      // The copy is made whether or not the window can be shown.
      await revealItemInDir(pathIn(await documentDir(), `${COPIES}/${folder}/${files[0]}`)).catch(() => {});
      return `${files.length} set files copied to Documents\\${COPIES}\\${folder}.`;
    },
    async showUploads() {
      const offer = await workshop.offerUpload();
      const [first] = offer.files;
      if (first === undefined) return uploadMessage(offer);
      const { appLocalDataDir, documentDir } = await import('@tauri-apps/api/path');
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
      // The copy in Documents, unless it could not be written.
      await revealItemInDir(offer.uncopied ? pathIn(await appLocalDataDir(), `workshop/${UPLOAD}/${first}`) : pathIn(await documentDir(), `${COPIES}/${first}`));
      return uploadMessage(offer);
    },
  });
}
