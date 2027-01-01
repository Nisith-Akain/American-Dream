import './ui/styles.css';
import './ui/title.css';
import { loadGameData } from './data/load.ts';
import { PALETTE } from './game/palette.ts';
import { startApp } from './ui/app.ts';

const root = document.getElementById('app')!;
for (const [name, value] of Object.entries(PALETTE)) {
  document.documentElement.style.setProperty(`--${name}`, value);
}
try {
  startApp(root, loadGameData());
} catch (error) {
  // Mostly seen by people editing data files, so say exactly what is wrong.
  const message = document.createElement('pre');
  message.className = 'load-error';
  message.textContent = `The game could not start.\n\n${error instanceof Error ? error.message : String(error)}`;
  root.replaceChildren(message);
  throw error;
}
