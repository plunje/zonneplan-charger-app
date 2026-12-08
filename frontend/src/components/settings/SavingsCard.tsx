import { useState } from 'react';
import { CheckCircle2, Coins, RotateCcw } from 'lucide-react';
import { resetSavings, SavingsView } from '../../services/api-client';
import { formatEuro, formatKwh, formatLongDate } from '../../format';
import { cardClass } from './styles';

/**
 * "Besparingen teller" from the prototype's SetupScreen: the household's total and its start date, and resetting it
 * after a confirmation (spec 008 US3). The reset is for the whole household and keeps the last session.
 */
export default function SavingsCard({ savings, onReset }: { savings: SavingsView | null; onReset: (savings: SavingsView) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function reset() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await resetSavings();
      if (res.success && res.data) {
        onReset(res.data);
        setConfirming(false);
        setDone(true);
      } else {
        setError(res.error?.message ?? 'Resetten mislukt.');
      }
    } catch {
      setError('Resetten mislukt. Ben je online?');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="savings-title">
      <div>
        <h2 id="savings-title" className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <Coins className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>Besparingen teller</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
          Totaaloverzicht van hoeveel geld er bespaard is t.o.v. direct laden bij inpluggen.
        </p>
      </div>

      {savings ? (
        <>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
              <span className="text-[11px] text-slate-400 block">Totaal bespaard</span>
              <span
                className={`text-base font-extrabold block mt-0.5 ${
                  savings.total.savedCents < 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatEuro(savings.total.savedCents)}
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
              <span className="text-[11px] text-slate-400 block">Slim geladen</span>
              <span className="text-base font-extrabold text-slate-800 dark:text-slate-200 block mt-0.5">{formatKwh(savings.total.energyWh)}</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            Gemeten vanaf: <strong className="text-slate-600 dark:text-slate-300">{formatLongDate(savings.total.since)}</strong>
          </p>
        </>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">Teller laden…</p>
      )}

      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
        {confirming ? (
          <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl space-y-2" role="group" aria-label="Teller resetten bevestigen">
            <p className="text-xs font-bold text-amber-900 dark:text-amber-200">Totaalteller op nul zetten?</p>
            <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
              Weet je zeker dat je de teller wilt resetten naar € 0,00 vanaf vandaag? Dit geldt voor het hele huishouden; het vorige laadmoment blijft
              zichtbaar.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={reset}
                disabled={busy}
                className="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-500 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                {busy ? 'Resetten…' : 'Ja, reset teller'}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="px-3 py-1.5 text-slate-600 dark:text-slate-400 text-xs font-medium hover:underline"
              >
                Annuleren
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDone(false);
              setConfirming(true);
            }}
            disabled={!savings}
            className="text-xs text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 flex items-center gap-1.5 transition-colors font-medium disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Totaal teller resetten</span>
          </button>
        )}

        {done && (
          <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 mt-2">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Teller gereset naar € 0,00 vanaf vandaag.</span>
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-2">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
