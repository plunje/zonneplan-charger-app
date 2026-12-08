import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Clock, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { PlanView, createAdjustment, deleteAdjustment } from '../services/api-client';
import { useHouseholdData } from '../data/HouseholdDataProvider';
import { usePlanAction } from '../data/use-plan-action';
import { OccurrenceRowView, occurrenceRow, planSummary } from '../view/plan-view';
import MomentSheet from '../components/MomentSheet';
import BackBar from '../components/BackBar';

const cardClass = 'bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs';

/** The row's one action button (spec 007 US3 table) */
function RowAction({ row, busy, onSkip, onUndo }: { row: OccurrenceRowView; busy: boolean; onSkip: () => void; onUndo: () => void }) {
  const base = 'px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-500';
  switch (row.action) {
    case 'undo':
      return (
        <button type="button" onClick={onUndo} disabled={busy} className={`${base} text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100`}>
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Ongedaan maken</span>
        </button>
      );
    case 'remove':
      return (
        <button type="button" onClick={onUndo} disabled={busy} className={`${base} text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100`}>
          <Trash2 className="w-3 h-3" aria-hidden="true" />
          <span>Verwijder</span>
        </button>
      );
    case 'skipTarget':
      return (
        <button type="button" onClick={onSkip} disabled={busy} className={`${base} text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800`}>
          Sla dit moment over
        </button>
      );
    case 'skip':
      return (
        <button
          type="button"
          onClick={onSkip}
          disabled={busy}
          className={`${base} text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800`}
        >
          Sla over
        </button>
      );
    default:
      return <span className="text-[0.6875rem] text-slate-400 dark:text-slate-500 italic">Geen actie</span>;
  }
}

/** The "Huidig laadplan" card: summary sentence, car, last check, warnings and Ander moment kiezen */
function SummaryCard({ plan, canAdjust, onPickMoment }: { plan: PlanView; canAdjust: boolean; onPickMoment: () => void }) {
  if (plan.linkStatus !== 'linked') {
    return (
      <section className={`${cardClass} text-sm text-slate-700 dark:text-slate-300`}>
        <p>{plan.linkStatus === 'expired' ? 'De Zonneplan-koppeling is verlopen.' : 'Zonneplan is niet gekoppeld.'}</p>
        <Link to="/zonneplan" className="mt-2 inline-block text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
          Koppel Zonneplan
        </Link>
      </section>
    );
  }
  if (!plan.autoPlanningEnabled) {
    return (
      <section className={`${cardClass} text-sm text-slate-700 dark:text-slate-300`}>
        <p>Automatisch laadplan staat uit; Zonneplan beslist zelf.</p>
        <Link to="/schedule" className="mt-2 inline-block text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
          Weekschema
        </Link>
      </section>
    );
  }

  const summary = planSummary(plan);
  return (
    <section className={`${cardClass} space-y-3`}>
      <div>
        <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">Huidig laadplan</span>
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1 leading-snug">{summary.sentence}</h1>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
        <span>{summary.carLine}</span>
        {summary.checkedAt && <span>Gecontroleerd om {summary.checkedAt}</span>}
      </div>

      {summary.warnings.map((w) =>
        w.kind === 'failed' ? (
          <div key={w.kind} role="alert" className="p-3 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Instellen bij Zonneplan mislukt</p>
              <p className="text-[0.6875rem] mt-0.5">{w.text}</p>
            </div>
          </div>
        ) : (
          <div key={w.kind} className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <Clock className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Aangepast in de Zonneplan-app</p>
              <p className="text-[0.6875rem] mt-0.5">{w.text}</p>
            </div>
          </div>
        )
      )}

      {canAdjust && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onPickMoment}
            className="w-full py-2.5 px-4 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-xl transition-colors text-center border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center gap-1.5 focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Ander moment kiezen</span>
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * "Alle momenten" from the prototype, opened from the home screen or most notifications: the current plan and
 * every moment of the coming 7 days plus the manual moment, each with its one action (spec 007 US3)
 */
export default function PlanPage() {
  const { plan, loadError, setPlan } = useHouseholdData();
  const { busy, message, run } = usePlanAction();
  const [sheetOpen, setSheetOpen] = useState(false);
  const canAdjust = plan?.linkStatus === 'linked' && plan.autoPlanningEnabled;

  return (
    <div className="max-w-md mx-auto px-4 py-5 space-y-4">
      <BackBar title="Alle momenten" />

      {!plan && (loadError ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">{loadError}</p> : <div aria-busy="true" className={`${cardClass} h-32 motion-safe:animate-pulse`} />)}
      {plan && <SummaryCard plan={plan} canAdjust={canAdjust ?? false} onPickMoment={() => setSheetOpen(true)} />}
      {message && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400 px-1">
          {message}
        </p>
      )}

      {plan && canAdjust && (
        <section className={`${cardClass} space-y-4`} aria-labelledby="coming-moments">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 id="coming-moments" className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Komende momenten
            </h2>
            <span className="text-xs text-slate-400">Komende 7 dagen</span>
          </div>

          {plan.occurrences.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
              Er staan geen momenten gepland. Voeg momenten toe in het weekschema of kies een eenmalig moment.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {plan.occurrences.map((o) => {
                const row = occurrenceRow(o);
                const struck = row.kind === 'skipped' || row.kind === 'overridden';
                const isTarget = o.isTarget && !struck;
                return (
                  <li
                    key={`${o.source}-${o.localDateTime}`}
                    className={`py-3 flex items-center justify-between gap-3 text-xs ${isTarget ? 'bg-emerald-50/50 dark:bg-emerald-950/20 -mx-3 px-3 rounded-xl' : ''}`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={
                            struck
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : isTarget
                                ? 'text-slate-900 dark:text-white font-bold text-sm'
                                : 'font-semibold text-slate-800 dark:text-slate-200'
                          }
                        >
                          {row.label}
                        </span>
                        {row.tags.map((tag) => (
                          <span key={tag} className={`text-[0.6875rem] font-medium ${tag === '← doel' ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                            {tag}
                          </span>
                        ))}
                      </div>
                      <div className={`text-[0.6875rem] text-slate-400 dark:text-slate-500 ${row.kind === 'overridden' ? 'italic' : ''}`}>{row.subLine}</div>
                    </div>
                    <div className="shrink-0">
                      <RowAction
                        row={row}
                        busy={busy}
                        onSkip={() => run(() => createAdjustment('skip', o.localDateTime))}
                        onUndo={() => o.adjustmentId && run(() => deleteAdjustment(o.adjustmentId!))}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <MomentSheet open={sheetOpen} onClose={() => setSheetOpen(false)} onSaved={setPlan} />
    </div>
  );
}
