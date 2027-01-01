/** The only bridge between the page and the app. Everything sent is checked on the other side. */
import { contextBridge, ipcRenderer } from 'electron';
import type { Desktop, DesktopEvent } from '../src/net/desktop.ts';

const desktop: Desktop = {
  worlds: () => ipcRenderer.invoke('worlds') as ReturnType<Desktop['worlds']>,
  adopt: (world) => ipcRenderer.invoke('adopt', world) as ReturnType<Desktop['adopt']>,
  search: (on) => ipcRenderer.send('search', on),
  host: (request) => ipcRenderer.send('host', request),
  join: (request) => ipcRenderer.send('join', request),
  send: (message) => ipcRenderer.send('send', message),
  leave: () => ipcRenderer.send('leave'),
  listen: (listener) => {
    const hear = (_: unknown, event: DesktopEvent): void => listener(event);
    ipcRenderer.on('net', hear);
    return () => ipcRenderer.off('net', hear);
  },
};
contextBridge.exposeInMainWorld('desktop', desktop);
