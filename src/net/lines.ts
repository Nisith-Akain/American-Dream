/** Cuts a stream of bytes into lines, and gives up on a line that never ends. */
import type { Socket } from 'node:net';
import { LONGEST_LINE } from './protocol.ts';

export function onLines(socket: Socket, most: number, onLine: (line: string) => void): void {
  let rest = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    rest += chunk;
    for (let end = rest.indexOf('\n'); end >= 0; end = rest.indexOf('\n')) {
      const line = rest.slice(0, end);
      rest = rest.slice(end + 1);
      if (line.length > most) {
        socket.destroy();
        return;
      }
      if (line !== '') onLine(line);
      if (socket.destroyed) return;
    }
    if (rest.length > most) socket.destroy();
  });
}
/** A welcome carries the players and the last of the chat, so it may be longer. */
export const LONGEST_FROM_SERVER = LONGEST_LINE * 32;

export function sendLine(socket: Socket, message: object): void {
  if (!socket.destroyed && socket.writable) socket.write(`${JSON.stringify(message)}\n`);
}
