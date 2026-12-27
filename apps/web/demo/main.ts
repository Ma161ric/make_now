/** Demo: the real app with sample data. No account, no server, no AI; everything stays in this tab. */
import { isFreshStart } from './clock';
import { clearStore, DEMO_UID } from './store';
import { loadSampleData } from './sample';
import { installServer } from './server';
import { showBar } from './bar';

const HOME = `${import.meta.env.BASE_URL}today`;

/** The app's own copies on this device: chat, open proposals, cached plans */
function forgetLocalCopies() {
  try {
    Object.keys(localStorage).filter((k) => k.includes(DEMO_UID)).forEach((k) => localStorage.removeItem(k));
  } catch {
    /* storage blocked: nothing kept either */
  }
}

function restart() {
  forgetLocalCopies();
  sessionStorage.clear();
  location.replace(HOME);
}

if (isFreshStart) {
  forgetLocalCopies();
  clearStore();
  loadSampleData();
  if (location.pathname === import.meta.env.BASE_URL) history.replaceState(null, '', HOME + location.search);
}
// voice input needs a server: without this the app does not offer it
Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
window.addEventListener('dayflow-demo:reset', restart);
installServer();
showBar(restart);

await import('../src/main');
