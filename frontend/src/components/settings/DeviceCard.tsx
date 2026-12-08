import { FormEvent, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Key, Smartphone } from 'lucide-react';
import { getApiKey, getDeviceName, setApiKey, setCachedWeeklySchedule, setDeviceName } from '../../services/local-storage';
import { enablePushOnThisDevice } from '../../services/push-registration';
import { cardClass, inputClass, primaryButtonClass } from './styles';

/**
 * "Toestel & Huishouden" from the prototype: this device's name and the household key, saved together by
 * registering this device again. A refused key restores the previous values and is never retried, because
 * every refusal counts towards the backend's lockout (spec 007 FR-022, FR-034, research §11).
 */
export default function DeviceCard() {
  const [name, setName] = useState(getDeviceName() ?? '');
  const [key, setKey] = useState(getApiKey() ?? '');
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  /** Show a message for a moment */
  function flash(set: (on: boolean) => void, ms: number) {
    set(true);
    timers.current.push(setTimeout(() => set(false), ms));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaved(false);
    const newName = name.trim();
    const newKey = key.trim();
    if (!newName || !newKey) {
      setError('Vul een naam en de huishoudsleutel in.');
      return;
    }

    const previous = { name: getDeviceName(), key: getApiKey() };
    setDeviceName(newName);
    setApiKey(newKey);
    setBusy(true);
    const result = await enablePushOnThisDevice();
    setBusy(false);
    if (result.ok) {
      setCachedWeeklySchedule(result.data.weeklySchedule);
      flash(setSaved, 3000);
      return;
    }
    if (previous.name !== null) setDeviceName(previous.name);
    if (previous.key !== null) setApiKey(previous.key);
    setError(result.error);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(key.trim());
      flash(setCopied, 2500);
    } catch {
      setError('Kopiëren is niet gelukt.');
    }
  }

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="device-title">
      <div>
        <h2 id="device-title" className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-slate-400" aria-hidden="true" />
          <span>Toestel &amp; Huishouden</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
          Geef dit toestel een herkenbare naam en beheer de gedeelde huishoudsleutel.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={save} className="space-y-4" noValidate>
        <div>
          <label htmlFor="device-name" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            Naam van dit toestel
          </label>
          <input
            id="device-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="bijv. Telefoon van Sanne"
            autoComplete="off"
            className={inputClass}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor="household-key" className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>Huishoudsleutel</span>
            </label>
            <div className="flex items-center gap-3 text-[0.6875rem]">
              <button type="button" onClick={() => setShowKey((s) => !s)} className="text-emerald-600 dark:text-emerald-400 hover:underline rounded focus-visible:ring-2 focus-visible:ring-emerald-500">
                {showKey ? 'Verberg' : 'Toon'}
              </button>
              <button
                type="button"
                onClick={copy}
                className="text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 rounded focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>{copied ? 'Gekopieerd!' : 'Kopieer'}</span>
              </button>
            </div>
          </div>
          <input
            id="household-key"
            type={showKey ? 'text' : 'password'}
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setError('');
            }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className={`${inputClass} font-mono`}
          />
        </div>

        <button type="submit" disabled={busy} className={primaryButtonClass}>
          {busy ? 'Opslaan…' : 'Instellingen opslaan'}
        </button>

        {saved && (
          <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center justify-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Instellingen succesvol bijgewerkt!</span>
          </p>
        )}
      </form>
    </section>
  );
}
