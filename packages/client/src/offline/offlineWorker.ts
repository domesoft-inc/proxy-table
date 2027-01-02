// Module worker: the offline room, so that the rules engine and the computer player think off the
// page's own thread and the table goes on moving meanwhile. Started by workerRoom.ts.
import type { ClientOut, ServerIn } from '../net/rulesTypes.js';
import { connectOffline, type OfflineOptions } from './offlineRoom.js';

/** The part of the options that can cross to a worker. */
export type WorkerOptions = Pick<OfflineOptions, 'bookieZoneMs'>;
export type ToRoom = { t: 'open'; name: string; roomName: string; options: WorkerOptions } | { t: 'send'; message: ClientOut };
export type FromRoom = { t: 'message'; message: ServerIn } | { t: 'refused'; text: string };

const scope = self as unknown as {
  onmessage: ((event: { data: ToRoom }) => void) | null;
  postMessage(message: FromRoom): void;
};

let room: ReturnType<typeof connectOffline> | undefined;

scope.onmessage = ({ data }) => {
  if (data.t === 'send') return void room?.send(data.message);
  try {
    room = connectOffline(data.name, data.roomName, data.options);
    room.onAnyMessage((message) => scope.postMessage({ t: 'message', message }));
  } catch (error) {
    scope.postMessage({ t: 'refused', text: error instanceof Error && error.message ? error.message : 'The game against the computer could not be started.' });
  }
};
