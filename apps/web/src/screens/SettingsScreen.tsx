import React, { useEffect, useState } from 'react';
import { sendEmailVerification, type User as FirebaseUser } from 'firebase/auth';
import { API_BASE, authHeaders } from '../utils/apiAuth';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { useTheme } from '../theme/themeContext';
import { CalendarSettings, Row, Switch } from '../components/CalendarSettings';
import { usePreferences } from '../context/PreferencesContext';
import { cloudSave, cloudDelete } from '../sync/cloudMirror';
import styles from './SettingsScreen.module.css';

export const SettingsScreen: React.FC = () => {
  const { user, firebaseUser, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch (err) {
      console.error('Logout failed:', err);
    }
  };

  const name = user?.displayName || user?.email || '';
  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <div className={styles.page}>
      <h1 className={styles.h1}>Einstellungen</h1>

      <section className={`${styles.section} ${styles.profile}`} aria-label="Konto">
        <div className={styles.avatar} aria-hidden="true">
          {user?.avatar ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" /> : initial}
        </div>
        <div className={styles.rowText}>
          <p className={styles.name}>{user?.displayName}</p>
          <p className={styles.hint}>{user?.email}</p>
        </div>
        <button className={styles.ghost} onClick={handleLogout}>Abmelden</button>
      </section>

      {firebaseUser && <EmailCheck fbUser={firebaseUser} />}

      <CalendarSettings />

      <section className={styles.section} aria-labelledby="look-h">
        <h2 id="look-h">Darstellung</h2>
        <Row label="Design">
          <div className={styles.segment} role="group" aria-label="Design">
            <button aria-pressed={theme === 'light'} onClick={() => theme !== 'light' && toggleTheme()}>Hell</button>
            <button aria-pressed={theme === 'dark'} onClick={() => theme !== 'dark' && toggleTheme()}>Dunkel</button>
          </div>
        </Row>
      </section>

      <AiSettings />

      <CaptureSettings />

      <DataSettings onDeleted={async () => {
        // logout clears this device (chat, cached plans, local state)
        await logout().catch(() => {});
        navigate('/login');
      }} />

      <p className={styles.footer}>
        DayFlow · <a href="/privacy">Datenschutz</a> · <a href="/terms">Nutzungsbedingungen</a> · <a href="/impressum">Impressum</a>
      </p>
    </div>
  );
};

async function account<T>(body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/account`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Fehler ${res.status}`);
  return json as T;
}

function learningText(l: { factor: number; active: boolean; days_needed: number } | null): string {
  if (!l) return '';
  if (!l.active) return l.days_needed > 0 ? `Lernen startet in frühestens ${l.days_needed} ${l.days_needed === 1 ? 'Tag' : 'Tagen'}.` : 'Lernen startet, sobald genug Aufgaben abgehakt sind.';
  if (l.factor === 1) return 'Deine Schätzungen passen, DayFlow ändert nichts.';
  const pct = Math.round(Math.abs(l.factor - 1) * 100);
  return l.factor > 1 ? `DayFlow plant Aufgaben ${pct} % länger ein.` : `DayFlow plant Aufgaben ${pct} % kürzer ein.`;
}

type CaptureInfo = { created_at: string; last_used_at: string | null };
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Names in the Shortcuts app, in the language the phone runs in (the guide itself stays German) */
const SHORTCUT_LABELS = {
  de: {
    en: false, app: 'Kurzbefehle', shareSheet: 'Im Share-Sheet anzeigen', receives: '„Empfängt … Eingabe aus Share-Sheet“',
    urls: 'URLs', text: 'Text', askInput: 'Nach Eingabe fragen', getUrl: 'Inhalte von URL abrufen', showMore: '„Mehr anzeigen“',
    method: 'Methode', headers: 'Header', key: 'Schlüssel', value: 'Wert', body: 'Anforderungstext',
    shortcutInput: 'Kurzbefehleingabe', providedInput: 'Angegebene Eingabe', notify: 'Mitteilung anzeigen',
    contents: 'Inhalte der URL', share: 'Teilen', editActions: 'Aktionen bearbeiten',
  },
  en: {
    en: true, app: 'Shortcuts', shareSheet: 'Show in Share Sheet', receives: '“Receive … input from Share Sheet”',
    urls: 'URLs', text: 'Text', askInput: 'Ask for Input', getUrl: 'Get Contents of URL', showMore: '„Show More“',
    method: 'Method', headers: 'Headers', key: 'Key', value: 'Value', body: 'Request Body',
    shortcutInput: 'Shortcut Input', providedInput: 'Provided Input', notify: 'Show Notification',
    contents: 'Contents of URL', share: 'Share', editActions: 'Edit Actions',
  },
} as const;
const shortcutLabels = () => {
  const lang = (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'de';
  return lang.toLowerCase().startsWith('de') ? SHORTCUT_LABELS.de : SHORTCUT_LABELS.en;
};

/** Kurzbefehl "In DayFlow merken": a personal key so the iPhone share sheet can save to Gemerkt */
const CaptureSettings: React.FC = () => {
  const [info, setInfo] = useState<CaptureInfo | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const endpoint = `${API_BASE.startsWith('http') ? API_BASE : window.location.origin + API_BASE}/capture`;
  const L = shortcutLabels();

  useEffect(() => {
    account<{ capture?: CaptureInfo | null }>()
      .then((r) => setInfo(r.capture ?? null))
      .catch(() => setInfo(null))
      // coming from Gemerkt ("Einstellungen → Merken"): jump here once the section has its height
      .finally(() => window.location.hash === '#merken' && setTimeout(() => document.getElementById('merken')?.scrollIntoView({ block: 'start' }), 50));
  }, []);

  const create = async () => {
    if (info && !window.confirm('Neuen Schlüssel erzeugen? Der alte hört sofort auf zu funktionieren, du musst ihn im Kurzbefehl ersetzen.')) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await account<{ token: string; created_at: string }>({ action: 'capture_token_create' });
      setToken(r.token);
      setInfo({ created_at: r.created_at, last_used_at: null });
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };

  const off = async () => {
    if (!window.confirm('Merken per Kurzbefehl ausschalten? Was du schon gemerkt hast, bleibt.')) return;
    setBusy(true);
    try {
      await account({ action: 'capture_token_delete' });
      setInfo(null);
      setToken(null);
      setMessage('Ausgeschaltet. Der Kurzbefehl kann nichts mehr speichern.');
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt('Kopieren:', text);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="merken-h" id="merken">
      <h2 id="merken-h">Merken</h2>
      {message && <p className={styles.notice} role="status">{message}</p>}
      <Row
        label="Aus Instagram & Co. merken"
        hint={
          info
            ? `Aktiv seit ${shortDate(info.created_at)}${info.last_used_at ? `, zuletzt benutzt am ${shortDate(info.last_used_at)}` : ', noch nicht benutzt'}. Was du teilst, landet unter Aufgaben → Gemerkt.`
            : 'Mit einem Kurzbefehl auf dem iPhone teilst du ein Reel oder einen Link an DayFlow und sagst kurz, was du daraus machen willst. Es landet unter Aufgaben → Gemerkt.'
        }
      >
        {info === undefined ? null : info ? (
          <button className={`${styles.ghost} ${styles.danger}`} onClick={off} disabled={busy}>Ausschalten</button>
        ) : (
          <button className={styles.ghost} onClick={create} disabled={busy}>Einrichten</button>
        )}
      </Row>

      {token && (
        <div className={styles.step}>
          <p className={styles.stepHead}><span className={styles.stepNum}>!</span>Dein Merken-Schlüssel</p>
          <p className={styles.hint}>Wird nur jetzt angezeigt. Kopier ihn in den Kurzbefehl (Schritt 4). Wer ihn hat, kann Dinge in dein Gemerkt legen, sonst nichts.</p>
          <div className={styles.stepActions}>
            <code className={styles.hint} style={{ overflowWrap: 'anywhere' }}>{token}</code>
            <button className={styles.ghost} onClick={() => copy('token', token)}>{copied === 'token' ? 'Kopiert' : 'Schlüssel kopieren'}</button>
          </div>
        </div>
      )}

      {info && (
        <details className={styles.step}>
          <summary className={styles.stepHead}>Kurzbefehl einrichten (einmal, ca. 3 Minuten)</summary>
          <p className={styles.hint}>Die Namen in Fett stehen so in der Kurzbefehle-App{L.en ? ' (iPhone auf Englisch)' : ''}.</p>
          <ol className={styles.hint}>
            <li>Auf dem iPhone die App <strong>{L.app}</strong> öffnen, oben rechts <strong>+</strong>, oben als Namen „In DayFlow merken“.</li>
            <li>Unten auf <strong>ⓘ</strong> (Details) → <strong>{L.shareSheet}</strong> einschalten. Im Block oben ({L.receives}) nur <strong>{L.urls}</strong> und <strong>{L.text}</strong> angehakt lassen.</li>
            <li>Aktion <strong>{L.askInput}</strong> hinzufügen, Frage: „Was willst du daraus machen?“. Antworten kannst du später auch per Diktat (Mikrofon auf der Tastatur).</li>
            <li>
              Aktion <strong>{L.getUrl}</strong> hinzufügen. URL:
              <div className={styles.stepActions}>
                <code style={{ overflowWrap: 'anywhere' }}>{endpoint}</code>
                <button className={styles.ghost} onClick={() => copy('url', endpoint)}>{copied === 'url' ? 'Kopiert' : 'Kopieren'}</button>
              </div>
              Auf <strong>{L.showMore}</strong>: {L.method} <strong>POST</strong>; {L.headers}: {L.key} <code>Authorization</code>, {L.value} <code>Bearer </code> (mit Leerzeichen) und direkt dahinter dein Merken-Schlüssel;
              {' '}{L.body} <strong>JSON</strong> mit zwei Feldern ({L.text}): <code>url</code> = <em>{L.shortcutInput}</em> und <code>note</code> = <em>{L.providedInput}</em>.
            </li>
            <li>Aktion <strong>{L.notify}</strong> mit <em>{L.contents}</em>, dann siehst du „Gemerkt: …“.</li>
            <li>Testen: in Instagram bei einem Reel <strong>{L.share}</strong> → in der unteren Reihe <strong>In DayFlow merken</strong> (sonst über <strong>{L.editActions}</strong> hinzufügen).</li>
          </ol>
          <p className={styles.hint}>Schlüssel verloren? Oben ausschalten und neu einrichten, dann im Kurzbefehl den neuen eintragen.</p>
        </details>
      )}
    </section>
  );
};

type AiKeyInfo = { provider: 'groq' | 'anthropic'; last4: string; added_at: string };
const PROVIDER_LABEL = { groq: 'Groq', anthropic: 'Anthropic' } as const;

/** Free quota on DayFlow's key, or the user's own Groq/Anthropic key without that limit */
const AiSettings: React.FC = () => {
  const [info, setInfo] = useState<{ own_key: AiKeyInfo | null; used: number; free_limit: number } | null>(null);
  const [provider, setProvider] = useState<'groq' | 'anthropic'>('groq');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    account<{ ai?: { own_key: AiKeyInfo | null; used: number; free_limit: number } }>()
      .then((r) => r.ai && setInfo(r.ai))
      .catch(() => {});
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await account<{ own_key: AiKeyInfo }>({ action: 'ai_key_set', provider, key: key.trim() });
      setInfo((i) => ({ used: i?.used ?? 0, free_limit: i?.free_limit ?? 20, own_key: r.own_key }));
      setKey('');
      setMessage('Schlüssel geprüft und gespeichert. Ab jetzt nutzt DayFlow deinen eigenen Zugang.');
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Eigenen Schlüssel entfernen? Danach gilt wieder das Gratis-Kontingent.')) return;
    setBusy(true);
    try {
      await account({ action: 'ai_key_delete' });
      setInfo((i) => (i ? { ...i, own_key: null } : i));
      setMessage('Schlüssel entfernt.');
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  const own = info?.own_key;
  return (
    <section className={styles.section} aria-labelledby="ai-h">
      <h2 id="ai-h">KI</h2>
      {message && <p className={styles.notice} role="status">{message}</p>}
      {own ? (
        <Row
          label="Eigener Schlüssel"
          hint={`${PROVIDER_LABEL[own.provider]}, endet auf …${own.last4}. Chat und Notizen laufen über dein ${PROVIDER_LABEL[own.provider]}-Konto, ohne Tageslimit von DayFlow.${own.provider === 'anthropic' ? ' Spracheingabe nutzt weiter das Gratis-Kontingent.' : ''}`}
        >
          <button className={`${styles.ghost} ${styles.danger}`} onClick={remove} disabled={busy}>Entfernen</button>
        </Row>
      ) : (
        <>
          <Row
            label="Gratis-Kontingent"
            hint={`${info ? info.free_limit : 'Ein paar'} KI-Anfragen am Tag sind frei, Chat, Notizen und Spracheingabe zusammen. Um Mitternacht (UTC) geht es wieder bei 0 los.`}
          >
            {info && <span className={styles.value}>{Math.min(info.used, info.free_limit)} / {info.free_limit}</span>}
          </Row>
          <Row
            stack
            label="Eigenen Schlüssel eintragen"
            hint="Ohne Tageslimit: Mit einem eigenen Schlüssel laufen deine Anfragen über dein Konto bei Groq oder Anthropic. Einen Groq-Schlüssel bekommst du unter console.groq.com/keys. DayFlow speichert ihn verschlüsselt und zeigt ihn nie wieder an."
          >
            <form className={styles.stack} onSubmit={save}>
              <select className={styles.select} value={provider} onChange={(e) => setProvider(e.target.value as 'groq' | 'anthropic')} disabled={busy} aria-label="Anbieter">
                <option value="groq">Groq</option>
                <option value="anthropic">Anthropic</option>
              </select>
              <input
                className={styles.input}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={provider === 'groq' ? 'gsk_…' : 'sk-ant-…'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={busy}
                aria-label="Schlüssel"
              />
              <button className={styles.ghost} type="submit" disabled={busy || !key.trim()}>{busy ? 'Wird geprüft …' : 'Prüfen und speichern'}</button>
            </form>
          </Row>
        </>
      )}
    </section>
  );
};

const DataSettings: React.FC<{ onDeleted: () => void }> = ({ onDeleted }) => {
  const [learned, setLearned] = useState<number | null>(null);
  const [learning, setLearning] = useState<{ factor: number; active: boolean; days_needed: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { preferences, updateChatSync } = usePreferences();

  const toggleChatSync = (on: boolean) => {
    updateChatSync(on);
    if (on) cloudSave('chat', { force: true });
    else cloudDelete('chat');
  };

  useEffect(() => {
    account<{ learned_entries: number; learning?: { factor: number; active: boolean; days_needed: number } }>()
      .then((r) => {
        setLearned(r.learned_entries);
        setLearning(r.learning || null);
      })
      .catch(() => {});
  }, []);

  const forget = async () => {
    if (!window.confirm('Gelernte Zeiten löschen? DayFlow fängt beim Lernen wieder von vorne an. Deine Aufgaben bleiben.')) return;
    setBusy(true);
    try {
      await account({ action: 'forget_learning' });
      setLearned(0);
      setLearning((l) => (l ? { factor: 1, active: false, days_needed: 21 } : l));
      setMessage('Gelernte Zeiten gelöscht.');
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setBusy(true);
    try {
      const data = await account<unknown>({ action: 'export' });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `dayflow-daten-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Deine Daten sind heruntergeladen.');
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteAll = async () => {
    const typed = window.prompt(
      'Dein Konto und alle Daten werden endgültig gelöscht: Aufgaben, Notizen, Pläne, gelernte Zeiten und die Kalender-Verbindung. ' +
        'Mit Google wird auch der Kalender „DayFlow“ gelöscht, deine anderen Kalender bleiben unberührt.\n\nZum Bestätigen LÖSCHEN eintippen:'
    );
    if (typed?.trim().toUpperCase() !== 'LÖSCHEN') return;
    setBusy(true);
    try {
      await account({ action: 'delete_all', confirm: 'LÖSCHEN' });
      onDeleted();
    } catch (e: any) {
      setMessage(e.message);
      setBusy(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="data-h">
      <h2 id="data-h">Deine Daten</h2>
      {message && <p className={styles.notice} role="status">{message}</p>}
      <Row
        label="Gelernte Zeiten"
        hint={`Wann du Aufgaben wirklich fertig hast und wie oft du verlängerst. Daraus lernt DayFlow, wie lange Dinge dauern.${learned !== null ? ` Gespeichert: ${learned} ${learned === 1 ? 'Eintrag' : 'Einträge'}.` : ''} ${learningText(learning)}`}
      >
        <button className={styles.ghost} onClick={forget} disabled={busy || learned === 0}>Zurücksetzen</button>
      </Row>
      <Row
        label="Chat auf allen Geräten"
        hint="Speichert die letzten Nachrichten mit dem Assistenten in deinem Konto, damit du auf Handy und Computer denselben Verlauf siehst. Aus: Der Verlauf bleibt nur auf diesem Gerät, die Kopie im Konto wird gelöscht."
      >
        <Switch checked={preferences.chatSync} onChange={toggleChatSync} label="Chat auf allen Geräten" />
      </Row>
      <Row label="Daten herunterladen" hint="Alles, was DayFlow über dich gespeichert hat, als Datei: Konto, Aufgaben, Notizen, Pläne, Vorschläge, gelernte Zeiten und Einstellungen.">
        <button className={styles.ghost} onClick={download} disabled={busy}>Herunterladen</button>
      </Row>
      <Row label="Konto löschen" hint="Löscht dein Konto und alles, was DayFlow über dich gespeichert hat. Das geht nicht rückgängig.">
        <button className={`${styles.ghost} ${styles.danger}`} onClick={deleteAll} disabled={busy}>Alles löschen</button>
      </Row>
    </section>
  );
};

/** E-mail accounts: confirm the address once (Google accounts are already confirmed) */
const EmailCheck: React.FC<{ fbUser: FirebaseUser }> = ({ fbUser }) => {
  const [verified, setVerified] = useState(fbUser.emailVerified);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isPassword = fbUser.providerData.some((p) => p.providerId === 'password');
  if (verified || !isPassword) return null;

  const send = async () => {
    setBusy(true);
    try {
      await sendEmailVerification(fbUser);
      setMsg(`Mail an ${fbUser.email} ist unterwegs. Klick auf den Link darin und komm dann hierher zurück.`);
    } catch (e: any) {
      setMsg(e?.code === 'auth/too-many-requests' ? 'Gerade schon gesendet. Schau in dein Postfach (auch Spam).' : 'Senden hat nicht geklappt. Versuch es gleich nochmal.');
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    setBusy(true);
    try {
      await fbUser.reload();
      if (fbUser.emailVerified) {
        await fbUser.getIdToken(true); // the server sees the confirmation from now on
        setVerified(true);
      } else {
        setMsg('Noch nicht bestätigt. Klick zuerst auf den Link in der Mail.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="mail-h">
      <h2 id="mail-h">E-Mail bestätigen</h2>
      <Row label="Deine E-Mail ist noch nicht bestätigt" hint="Bis dahin geht der Assistent nur ein paar Mal am Tag. Einmal bestätigen reicht.">
        <div className={styles.inline}>
          <button className={styles.ghost} onClick={send} disabled={busy}>Mail senden</button>
          <button className={styles.ghost} onClick={check} disabled={busy}>Erledigt</button>
        </div>
      </Row>
      {msg && <p className={styles.notice} role="status">{msg}</p>}
    </section>
  );
};
