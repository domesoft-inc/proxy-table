export interface Saving {
  unsaved(): boolean;
  /** The newest save asked for. */
  last(): Promise<void>;
  /** Saves again; it is then the newest. */
  retry(): Promise<void>;
  saved(): void;
  ask(goOn: () => void): void;
}

/** Goes on once the newest change is on disk, or the player says to go on without it. */
export function settled(saving: Saving, go: () => void): void {
  if (!saving.unsaved()) return go();
  const waiting = saving.last();
  const newer = (than: Promise<void>): boolean => than !== saving.last();
  const done = (): void => {
    saving.saved();
    go();
  };
  waiting.then(
    () => settled(saving, go),
    () => {
      if (newer(waiting)) return settled(saving, go);
      // One more try before asking.
      const again = saving.retry();
      again.then(
        () => (newer(again) ? settled(saving, go) : done()),
        () => (newer(again) ? settled(saving, go) : saving.ask(done)),
      );
    },
  );
}
