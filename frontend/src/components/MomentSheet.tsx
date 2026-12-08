import { KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Calendar, Clock, X } from 'lucide-react';
import { PlanView, createAdjustment } from '../services/api-client';
import { adjustmentErrorText } from './adjustment-errors';
import { quickChoices } from '../view/quick-choices';
import { toLocalDate, toLocalTime } from '../format';

const MIN_AHEAD_MS = 15 * 60 * 1000;
const TOO_SOON = 'Kies een moment minstens 15 minuten vanaf nu.';

/** Tomorrow 07:30 in local time: the sheet's starting value, as in the prototype */
function tomorrowMorning(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 7, 30);
}

/**
 * "Ander moment kiezen" from the prototype (spec 007 US2): quick choices fill the fields, Opslaan sets the
 * household's manual moment, at least 15 minutes ahead (spec 003 FR-008). Bottom sheet on phones, dialog wider.
 */
export default function MomentSheet({
  open,
  onClose,
  onSaved
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (plan: PlanView) => void;
}) {
  const titleId = useId();
  const dateId = useId();
  const timeId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Each opening starts from tomorrow 07:30, with focus inside; focus goes back to the opener on close
  useEffect(() => {
    if (!open) return;
    const start = tomorrowMorning();
    setDate(toLocalDate(start));
    setTime(toLocalTime(start));
    setError('');
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => opener?.focus();
  }, [open]);

  if (!open) return null;

  async function save() {
    const [year, month, day] = date.split('-').map(Number);
    const [hours, minutes] = time.split(':').map(Number);
    const chosen = new Date(year, month - 1, day, hours, minutes);
    if (!date || !time || Number.isNaN(chosen.getTime()) || chosen.getTime() - Date.now() < MIN_AHEAD_MS) {
      setError(TOO_SOON);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await createAdjustment('one-off', `${date}T${time}`);
      if (res.success && res.data) {
        onSaved(res.data);
        onClose();
      } else {
        setError(adjustmentErrorText(res.error?.code, res.error?.message ?? 'Aanpassen mislukt.'));
      }
    } catch {
      setError('Aanpassen mislukt. Ben je online?');
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') onClose();
  }

  const inputClass =
    'w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 overflow-hidden animate-sheet-in safe-bottom focus:outline-none"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 id={titleId} className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Ander moment kiezen
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Auto moet vol zijn op:</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluiten"
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-500" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Snel kiezen</p>
          <div className="flex flex-wrap gap-1.5">
            {quickChoices(new Date()).map((choice) => (
              <button
                key={choice.label}
                type="button"
                onClick={() => {
                  setDate(choice.date);
                  setTime(choice.time);
                  setError('');
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  choice.highlighted
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/50'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {choice.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={dateId} className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Datum</span>
            </label>
            <input
              id={dateId}
              type="date"
              value={date}
              min={toLocalDate(new Date())}
              onChange={(e) => {
                setDate(e.target.value);
                setError('');
              }}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={timeId} className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tijdstip</span>
            </label>
            <input
              id={timeId}
              type="time"
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                setError('');
              }}
              className={inputClass}
            />
          </div>
        </div>

        <p className="text-[0.6875rem] text-slate-400 dark:text-slate-500 mt-2">
          Minstens 15 minuten vanaf nu. Een handmatig moment geldt eenmalig en overschrijft eerdere momenten uit het weekschema.
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            Annuleren
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Opslaan
          </button>
        </div>
      </div>
    </div>
  );
}
