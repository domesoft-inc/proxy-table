// The card workshop in the desktop app: the synced card folder is what it reads, and "workshop" in
// the app's local data is where it writes (workshop/store.ts).
import { uploadMessage } from '../ui/workshop/model.js';
import { openWorkshop } from '../ui/workshop/workshop.js';
import { copyCurrent } from '../workshop/currentCopy.js';
import { createWorkshop, UPLOAD } from '../workshop/store.js';
import { appDisk, pickedDisk, workshopDisk } from './disk.js';
import { pathIn, pickFolder } from './library.js';

export async function openDesktopWorkshop(): Promise<void> {
  const library = await appDisk();
  const workshop = createWorkshop(library, await workshopDisk());
  openWorkshop({
    workshop,
    library,
    async copyCurrent() {
      const root = await pickFolder('Where should the set files be copied to?');
      if (root === null) return null;
      const { folder, files } = await copyCurrent(library, await pickedDisk(root));
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
      // The copy is made whether or not the window can be shown.
      await revealItemInDir(pathIn(root, `${folder}/${files[0]}`)).catch(() => {});
      return `${files.length} set files copied to ${pathIn(root, folder)}.`;
    },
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
