import { useEffect, useState } from 'react';
import { BellOff } from 'lucide-react';
import { setCachedWeeklySchedule } from '../services/local-storage';
import { enablePushOnThisDevice, hasPushSubscription, isPushSupported } from '../services/push-registration';

/**
 * Notifications are off on this device (spec 004 FR-018): the browser dropped its push subscription, or the
 * device registered before the switch to Web Push. One tap subscribes and registers again. Prototype look (spec 007).
 */
export default function PushOffBanner() {
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isPushSupported()) hasPushSubscription().then((has) => setOff(!has)).catch(() => {});
  }, []);

  if (!off) return null;

  async function enable() {
    setBusy(true);
    setError('');
    const result = await enablePushOnThisDevice();
    setBusy(false);
    if (result.ok) {
      setCachedWeeklySchedule(result.data.weeklySchedule);
      setOff(false);
    } else {
      setError(result.error);
    }
  }

  return (
    <div role="status" className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
          <BellOff className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>Pushmeldingen staan uit op dit toestel</span>
        </div>
        <button
          type="button"
          onClick={enable}
          disabled={busy}
          className="px-2.5 py-1 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-500 transition-colors shrink-0 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          {busy ? 'Aanzetten…' : 'Aanzetten'}
        </button>
      </div>
      {error && <p className="mt-2 text-amber-900 dark:text-amber-200">{error}</p>}
    </div>
  );
}
