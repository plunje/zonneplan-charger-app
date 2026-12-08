import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Key, RefreshCw, Zap } from 'lucide-react';
import { isPushSupported, enablePushOnThisDevice } from '../services/push-registration';
import { setApiKey, setDeviceName, setCachedWeeklySchedule, getApiKey, getDeviceName } from '../services/local-storage';
import InstallSteps from '../components/InstallSteps';
import { cardClass, inputClass, primaryButtonClass } from '../components/settings/styles';

/** Intro card with the app mark, as the first thing a new phone sees */
function Intro() {
  return (
    <section className={`${cardClass} flex items-center gap-3`}>
      <div className="w-10 h-10 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white flex items-center justify-center shrink-0">
        <Zap className="w-5 h-5 fill-white" aria-hidden="true" />
      </div>
      <div>
        <h1 className="font-bold text-lg tracking-tight text-slate-900 dark:text-slate-100 leading-tight">Laadplanner</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Zorgt dat de auto op tijd vol is, zonder gedoe.</p>
      </div>
    </section>
  );
}

/** Browsers without Web Push: what to update before the app can work (spec 004, spec 007 US6) */
function UpdateBrowser() {
  return (
    <section className={`${cardClass} space-y-3`}>
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Werk je browser bij</h2>
      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        De app moet op je beginscherm staan om meldingen te sturen, en deze browser of versie kan dat nog niet.
      </p>
      <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-disc list-inside leading-relaxed">
        <li>
          <strong className="text-slate-800 dark:text-slate-100">iPhone en iPad:</strong> werk bij naar iOS 16.4 of nieuwer en open deze pagina in Safari.
        </li>
        <li>
          <strong className="text-slate-800 dark:text-slate-100">Android:</strong> werk Chrome (of je browser) bij via de Play Store.
        </li>
      </ul>
      <button type="button" onClick={() => window.location.reload()} className={primaryButtonClass}>
        Opnieuw proberen
      </button>
    </section>
  );
}

/**
 * First start on a phone, in the new design and in Dutch (spec 007 US6): install steps, the household key and a
 * device name, then one registration attempt per tap (a refused key counts towards the backend's lockout)
 */
export default function SetupPage() {
  const navigate = useNavigate();
  const [apiKey, setApiKeyInput] = useState(getApiKey() ?? '');
  const [deviceName, setDeviceNameInput] = useState(getDeviceName() ?? '');
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!isPushSupported()) {
    return (
      <div className="max-w-md mx-auto px-4 py-5 space-y-4 safe-top">
        <Intro />
        <UpdateBrowser />
      </div>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!apiKey.trim() || !deviceName.trim()) {
      setError('Vul de huishoudsleutel en een naam voor dit toestel in.');
      return;
    }

    setApiKey(apiKey.trim());
    setDeviceName(deviceName.trim());
    setBusy(true);
    const result = await enablePushOnThisDevice();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setCachedWeeklySchedule(result.data.weeklySchedule);
    navigate('/', { replace: true });
  }

  return (
    <div className="max-w-md mx-auto px-4 py-5 space-y-4 safe-top">
      <Intro />
      <InstallSteps />

      <section className={`${cardClass} space-y-4`} aria-labelledby="setup-title">
        <div>
          <h2 id="setup-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
            Dit toestel instellen
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            Vraag de huishoudsleutel aan wie de Laadplanner beheert, en geef dit toestel een naam die de anderen herkennen.
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-500" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="setup-key" className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <span>Huishoudsleutel</span>
              </label>
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="text-[0.6875rem] text-emerald-600 dark:text-emerald-400 hover:underline rounded focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                {showKey ? 'Verberg' : 'Toon'}
              </button>
            </div>
            <input
              id="setup-key"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKeyInput(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="setup-name" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Naam van dit toestel
            </label>
            <input
              id="setup-name"
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceNameInput(e.target.value)}
              placeholder="bijv. Telefoon van Sanne"
              autoComplete="off"
              className={inputClass}
            />
          </div>
          <button type="submit" disabled={busy} className={primaryButtonClass}>
            {busy && <RefreshCw className="w-3.5 h-3.5 motion-safe:animate-spin" aria-hidden="true" />}
            <span>{busy ? 'Bezig…' : 'Meldingen aanzetten'}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
