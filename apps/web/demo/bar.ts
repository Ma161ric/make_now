/** The strip above the app: says that this is a demo, restarts it, leads to the real app. */
import './bar.css';

const LIVE = 'https://make-now.vercel.app';
const TEXT = {
  de: { short: 'Demo', long: ' mit Beispieldaten, Assistent ohne KI', restart: 'Neu starten', live: 'Zur echten App' },
  en: { short: 'Demo', long: ' with sample data, no AI, app in German', restart: 'Restart', live: 'Open the real app' },
};

/** ?lang=en, or the language chosen in the portfolio (same address, so it can be read here) */
function language(): 'de' | 'en' {
  let chosen = new URLSearchParams(location.search).get('lang');
  try {
    chosen ??= localStorage.getItem('language');
  } catch {
    /* storage blocked */
  }
  return chosen === 'en' ? 'en' : 'de';
}

export function showBar(onRestart: () => void) {
  const lang = language();
  const t = TEXT[lang];
  const bar = document.createElement('aside');
  bar.className = 'demo-bar';
  bar.lang = lang;
  const label = document.createElement('span');
  const long = document.createElement('span');
  long.className = 'demo-bar-long';
  long.textContent = t.long;
  label.append(t.short, long);
  const restart = document.createElement('button');
  restart.type = 'button';
  restart.textContent = t.restart;
  restart.addEventListener('click', onRestart);
  const live = document.createElement('a');
  live.href = LIVE;
  live.textContent = t.live;
  bar.append(label, restart, live);
  document.body.prepend(bar);

  // legal pages are linked as /privacy, /terms, /impressum: they belong to the real app
  document.addEventListener('click', (e) => {
    const href = (e.target as Element | null)?.closest?.('a')?.getAttribute('href');
    if (!href || !['/privacy', '/terms', '/impressum'].includes(href)) return;
    e.preventDefault();
    location.href = LIVE + href;
  });
}
