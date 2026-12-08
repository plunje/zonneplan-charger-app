import { useEffect, useState } from 'react';
import { Bell, Send, Sparkles } from 'lucide-react';
import { sendTestNotification } from '../../services/api-client';
import { setCachedWeeklySchedule } from '../../services/local-storage';
import { enablePushOnThisDevice, hasPushSubscription, isPushSupported } from '../../services/push-registration';
import { cardClass, secondaryButtonClass } from './styles';

/** "Pushmeldingen" from the prototype: whether this device gets notifications, and a test to all phones (spec 007 US5) */
export default function PushCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState('');

  useEffect(() => {
    if (!isPushSupported()) {
      setEnabled(false);
      return;
    }
    hasPushSubscription()
      .then(setEnabled)
      .catch(() => setEnabled(false));
  }, []);

  async function enable() {
    setBusy(true);
    setError('');
    const result = await enablePushOnThisDevice();
    setBusy(false);
    if (result.ok) {
      setCachedWeeklySchedule(result.data.weeklySchedule);
      setEnabled(true);
    } else {
      setError(result.error);
    }
  }

  async function test() {
    setTestResult('Versturen…');
    try {
      const res = await sendTestNotification();
      setTestResult(
        res.success && res.data
          ? `Verstuurd naar ${res.data.successCount} van ${res.data.deviceCount} toestel(len).`
          : res.error?.message ?? 'Versturen mislukt.'
      );
    } catch {
      setTestResult('Versturen mislukt. Ben je online?');
    }
  }

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="push-title">
      <div>
        <h2 id="push-title" className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <Bell className="w-4 h-4 text-slate-400" aria-hidden="true" />
          <span>Pushmeldingen</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
          Ontvang automatisch bericht wanneer een laadplan is ingesteld of aangepast.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Meldingen op dit toestel</span>
          <span className="text-[0.6875rem] text-slate-400 dark:text-slate-500">
            {enabled === null ? 'Controleren…' : enabled ? 'Ingeschakeld' : 'Uitgeschakeld'}
          </span>
        </div>
        {enabled === false && isPushSupported() && (
          <button type="button" onClick={enable} disabled={busy} className={secondaryButtonClass}>
            {busy ? 'Aanzetten…' : 'Aanzetten'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Testmelding sturen</p>
          <p className="text-[0.6875rem] text-slate-400 dark:text-slate-500">Stuurt een testmelding naar alle telefoons in huis.</p>
        </div>
        <button type="button" onClick={test} className={secondaryButtonClass}>
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Stuur test</span>
        </button>
      </div>

      {testResult && (
        <div role="status" className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
          <span>{testResult}</span>
        </div>
      )}
    </section>
  );
}
