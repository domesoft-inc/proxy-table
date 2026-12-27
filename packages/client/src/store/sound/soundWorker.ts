// Module worker: makes sounds off the main thread. Started by builder.ts.
import type { BuildReply, BuildRequest } from './builder.js';
import { render, type Take } from './render.js';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<BuildRequest>) => void) | null;
  postMessage(message: BuildReply, transfer: ArrayBufferLike[]): void;
};

scope.onmessage = (event) => {
  const { id, request } = event.data;
  let made: Take | null = null;
  try {
    made = render(request);
  } catch {
    // A sound that cannot be made is not played.
  }
  // Handed over, not copied: nothing here keeps a sound it has made.
  scope.postMessage({ id, made }, made ? made.map((channel) => channel.buffer) : []);
};
