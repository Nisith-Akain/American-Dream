/** The desktop app: one window with the game in it, and the network, which a page cannot reach. */
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  protocol,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { connectTo, myAddresses, search, type Line } from '../src/net/client.ts';
import {
  clientMessage,
  hostRequest,
  joinRequest,
  type DesktopEvent,
  type HostRequest,
  type JoinRequest,
  type SavedWorld,
} from '../src/net/desktop.ts';
import { GAME_PORT, SEARCH_PORT, worldShape, type FromServer } from '../src/net/protocol.ts';
import { newSecret, startServer, type Host } from '../src/net/server.ts';
import type { Page } from '../src/net/web.ts';
import { Worlds } from './worlds.ts';

const HOME = 'app://game';
const PAGE = join(__dirname, '..', 'dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
// The page itself never talks to the network. That goes through the few messages below.
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

// A folder of its own lets two copies run side by side, which is how multiplayer is tested.
const folder = process.env['AMERICAN_DREAM_DATA'];
if (folder) {
  mkdirSync(folder, { recursive: true });
  app.setPath('userData', folder);
}
const PORT = Number(process.env['AMERICAN_DREAM_PORT']) || GAME_PORT;
const FIND_PORT = Number(process.env['AMERICAN_DREAM_SEARCH_PORT']) || SEARCH_PORT;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let window: BrowserWindow | null = null;

/** A file of the game's page, and nothing else on this computer. */
async function pageFile(path: string): Promise<Page | null> {
  const file = normalize(join(PAGE, path === '/' ? 'index.html' : path));
  if (path.includes('\0') || !file.startsWith(PAGE + sep)) return null;
  try {
    const body = new Uint8Array(await readFile(file));
    return { body, type: TYPES[extname(file)] ?? 'application/octet-stream' };
  } catch {
    return null;
  }
}
async function serve(request: Request): Promise<Response> {
  const { pathname, host } = new URL(request.url);
  const page = host === 'game' ? await pageFile(decodeURIComponent(pathname)) : null;
  if (!page) return new Response(null, { status: 404 });
  return new Response(page.body as BodyInit, {
    headers: {
      'content-type': page.type,
      'content-security-policy': POLICY,
      'x-content-type-options': 'nosniff',
    },
  });
}

function openWindow(): void {
  const made = new BrowserWindow({
    ...{ width: 1280, height: 800, minWidth: 420, minHeight: 480 },
    ...{ title: 'American Dream: Day One', backgroundColor: '#14121f', show: false },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      ...{ contextIsolation: true, sandbox: true, nodeIntegration: false },
      // Others can still see and hear a player whose window is behind another one.
      backgroundThrottling: false,
    },
  });
  window = made;
  // The tests play without a window appearing in front of whoever is using the computer.
  if (!process.argv.includes('--test')) made.once('ready-to-show', () => made.show());
  made.on('closed', () => (window = null));
  made.webContents.setWindowOpenHandler(({ url }) => {
    // The sources of the numbers are web pages. They belong in the browser.
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  made.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${HOME}/`)) event.preventDefault();
  });
  made.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11') return;
    made.setFullScreen(!made.isFullScreen());
    event.preventDefault();
  });
  // A page that is loaded again has forgotten the world it was in.
  made.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) void leave();
  });
  void made.loadURL(`${HOME}/${process.argv.includes('--test') ? '?test' : ''}`);
}

// --------------------------------------------------------------------- network

let host: Host | null = null;
let line: Line | null = null;
let stopSearch: (() => void) | null = null;
/** Goes up with every world entered or left, so that slow answers about an old one are ignored. */
let visit = 0;

const tell = (event: DesktopEvent): void => window?.webContents.send('net', event);

async function leave(): Promise<void> {
  visit++;
  line?.close();
  line = null;
  const old = host;
  host = null;
  await old?.close();
}
function hear(worlds: Worlds, message: FromServer): void {
  if (message.t === 'welcome' && !message.host) worlds.keepPass(message.world.id, message.pass);
  if (message.t === 'ask' && !window?.isFocused()) window?.flashFrame(true);
  // The page has no use for the pass.
  tell({ t: 'message', message: message.t === 'welcome' ? { ...message, pass: '' } : message });
}
function ended(why: string): void {
  void leave();
  tell({ t: 'ended', why });
}

async function startWorld(worlds: Worlds, request: HostRequest): Promise<void> {
  await leave();
  const mine = ++visit;
  const { name, look, cityId, seed, size, worldId, web, start } = request;
  const world = worlds.open(worldId, { name: `${name}'s world`, cityId, seed, size }, start);
  const hostKey = newSecret();
  try {
    const started = await startServer({
      world: worldShape.parse(world),
      rules: world.rules,
      passes: world.passes,
      hostKey,
      ...{ port: PORT, searchPort: FIND_PORT, pages: web ? pageFile : null },
      onPasses: (passes) => {
        world.passes = passes.slice(-500);
        worlds.save();
      },
    });
    if (mine !== visit) {
      await started.close();
      return;
    }
    host = started;
  } catch (error) {
    ended(`The server could not start. ${(error as Error).message}`);
    return;
  }
  const { port, findable } = host;
  const addresses = await myAddresses();
  if (mine !== visit) return;
  tell({ t: 'hosting', addresses, port, findable, web });
  line = connectTo(
    { address: '127.0.0.1', port },
    { name, look, pass: null, host: hostKey },
    (message) => {
      if (message.t === 'rules') {
        world.rules = message.rules;
        worlds.save();
      }
      hear(worlds, message);
    },
    ended,
  );
}
async function joinWorld(worlds: Worlds, request: JoinRequest): Promise<void> {
  await leave();
  const { address, port, name, look, worldId } = request;
  line = connectTo(
    { address, port },
    { name, look, pass: worlds.passFor(worldId), host: null },
    (message) => hear(worlds, message),
    ended,
  );
}

/** Only the game's own page may ask for anything. */
const ours = (event: IpcMainEvent | IpcMainInvokeEvent): boolean =>
  event.senderFrame !== null &&
  event.senderFrame === window?.webContents.mainFrame &&
  event.senderFrame.url.startsWith(`${HOME}/`);

function listenToPage(worlds: Worlds): void {
  ipcMain.handle('worlds', (event): SavedWorld[] =>
    ours(event) ? worlds.own.map(({ id, name, cityId, size }) => ({ id, name, cityId, size })) : [],
  );
  ipcMain.handle('adopt', (event, world: unknown): SavedWorld | null => {
    const read = worldShape.omit({ id: true }).safeParse(world);
    if (!ours(event) || !read.success) return null;
    const { id, name, cityId, size } = worlds.open(null, read.data);
    return { id, name, cityId, size };
  });
  ipcMain.on('search', (event, on: unknown) => {
    if (!ours(event)) return;
    stopSearch?.();
    stopSearch = on === true ? search(FIND_PORT, (found) => tell({ t: 'found', found })) : null;
  });
  ipcMain.on('host', (event, request: unknown) => {
    const read = hostRequest.safeParse(request);
    if (ours(event) && read.success) void startWorld(worlds, read.data);
  });
  ipcMain.on('join', (event, request: unknown) => {
    const read = joinRequest.safeParse(request);
    if (ours(event) && read.success) void joinWorld(worlds, read.data);
  });
  ipcMain.on('send', (event, message: unknown) => {
    const read = clientMessage.safeParse(message);
    if (ours(event) && read.success) line?.send(read.data);
  });
  ipcMain.on('leave', (event) => {
    if (ours(event)) void leave();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => {
    stopSearch?.();
    void leave().finally(() => app.quit());
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serve);
    session.defaultSession.setPermissionRequestHandler((_, permission, answer) =>
      answer(permission === 'clipboard-sanitized-write'),
    );
    session.defaultSession.setPermissionCheckHandler(
      (_, permission) => permission === 'clipboard-sanitized-write',
    );
    listenToPage(new Worlds(app.getPath('userData')));
    openWindow();
  });
}
