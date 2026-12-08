import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { SavingsView } from '../services/api-client';
import { previousSessionView, SavingsTone } from '../view/savings-view';

const HEADLINE_CLASS: Record<SavingsTone, string> = {
  saved: 'text-emerald-600 dark:text-emerald-400',
  extra: 'text-amber-700 dark:text-amber-400',
  unknown: 'text-slate-700 dark:text-slate-200',
  empty: 'text-slate-700 dark:text-slate-200'
};

const BADGE_CLASS: Record<SavingsTone, string> = {
  saved: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/60',
  extra: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200/60 dark:border-amber-800/60',
  unknown: 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  empty: 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
};

/** One labelled value in the details grid */
function Detail({ label, value, sub, strike }: { label: string; value: string; sub: string | null; strike?: boolean }) {
  return (
    <div>
      <span className="text-[11px] text-slate-400 block">{label}</span>
      <span className={`font-semibold ${strike ? 'text-slate-500 line-through' : 'text-slate-800 dark:text-slate-200'}`}>
        {value}
        {sub && <span className="font-normal text-[11px] text-slate-400 no-underline"> ({sub})</span>}
      </span>
    </div>
  );
}

/**
 * "Vorig laadmoment" from the prototype's MainScreen: what the last session saved compared with charging straight
 * away at plug-in, and the household's total since its start date (spec 008 US1, US2)
 */
export default function PreviousSessionCard({ savings }: { savings: SavingsView }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const view = previousSessionView(savings);

  return (
    <section
      aria-labelledby={`${detailsId}-title`}
      className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
        <h2 id={`${detailsId}-title`} className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Vorig laadmoment
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400 text-right">
          Totaal:{' '}
          <strong className={`font-bold ${savings.total.savedCents < 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {view.totalText}
          </strong>
          <span className="text-[11px] text-slate-400 ml-1">({view.sinceText})</span>
        </span>
      </div>

      <div className="pt-0.5">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className={`text-2xl font-extrabold tracking-tight ${HEADLINE_CLASS[view.tone]}`}>{view.headline}</span>
          {view.badge && <span className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${BADGE_CLASS[view.tone]}`}>{view.badge}</span>}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{view.sentence}</p>
      </div>

      {view.details && (
        <>
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls={detailsId}
            className="w-full pt-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 flex items-center justify-between transition-colors border-t border-slate-100 dark:border-slate-800/80 focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-sm"
          >
            <span className="font-medium">{expanded ? 'Minder details tonen' : 'Bekijk kWh en prijsverschil'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />}
          </button>

          {expanded && (
            <div id={detailsId} className="pt-2 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                <Detail label="Laadperiode" value={view.details.period} sub={null} />
                <Detail label="Geladen stroom" value={view.details.energy} sub={null} />
                <Detail label="Werkelijke kosten" value={view.details.actual} sub={view.details.actualAvg} />
                <Detail label="Bij direct laden" value={view.details.direct} sub={view.details.directAvg} strike={view.tone === 'saved'} />
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-snug">
                Vergeleken met laden op volle snelheid vanaf het moment van inpluggen. Het totaal is te resetten in{' '}
                <Link to="/settings" className="text-emerald-600 dark:text-emerald-400 underline font-medium">
                  Instellingen
                </Link>
                .
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
