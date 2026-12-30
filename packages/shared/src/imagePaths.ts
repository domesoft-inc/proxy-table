/** Image formats Cockatrice custom art comes in, in the order they are tried. */
const IMAGE_EXTENSIONS = ['jpg', 'png', 'jpeg', 'webp'] as const;

/** Characters Windows forbids in file names; Card Anvil and Cockatrice art use `_` for them. */
const ILLEGAL_FILE_NAME_CHARS = /[<>:"/\\|?*]/g;

/** The on-disk image name (without extension) for a card name: `Foo: Bar` becomes `Foo_ Bar`. */
export function imageFileName(cardName: string): string {
  const name = cardName.replace(ILLEGAL_FILE_NAME_CHARS, '_');
  // A name made only of dots would step out of (or stay in) the folder instead of naming a file.
  return /^\.+$/.test(name) ? name.replace(/\./g, '_') : name;
}

/**
 * Where a custom card's art may live, relative to `pics/CUSTOM`, in try-order.
 * The flat form `<Set>/<name>.<ext>` comes first, then the nested form
 * `<Set>/<Set>/<name>.<ext>` (some sets' art is one folder deeper). Paths use `/`.
 */
export function customImageCandidates(cardName: string, set: string): string[] {
  // A straight apostrophe is legal in a Windows file name, but some machines and tools write it as
  // `_` ("Giant_s Camp.png"). Both spellings are tried, the literal one first; a name without an
  // apostrophe has one spelling, so its candidates are unchanged.
  const files = [imageFileName(cardName)];
  const underscored = imageFileName(cardName.replace(/'/g, '_'));
  if (underscored !== files[0]) files.push(underscored);
  const folder = imageFileName(set);
  const folders = [folder, `${folder}/${folder}`];
  return files.flatMap((file) => folders.flatMap((dir) => IMAGE_EXTENSIONS.map((ext) => `${dir}/${file}.${ext}`)));
}
