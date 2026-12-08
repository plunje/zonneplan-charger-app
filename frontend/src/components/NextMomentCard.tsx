import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BatteryCharging, Calendar, CheckCircle2, ChevronRight, Clock, Pencil, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import type { PlanView } from '../services/api-client';
import type { HomeView, TargetCard } from '../view/home-view';
import ChargeAmountSlider from './ChargeAmountSlider';

type CardView = Extract<HomeView, { card: 'target' | 'planningOff' | 'noTarget' }>;

const iconButtonBase =
  'w-9 h-9 rounded-xl flex items-center justify-center transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-500';
const menuItemBase =
  'w-full text-left px-3.5 py-2 font-medium flex items-center gap-2 transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500';

/** The status line under the target, with icon and colour (spec 007 data-model.md, status table) */
function StatusLine({ status }: { status: TargetCard['status'] }) {
  switch (status.kind) {
    case 'pending':
      return (
        <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <RefreshCw className="w-3.5 h-3.5 motion-safe:animate-spin shrink-0" aria-hidden="true" />
          <span>{status.text}</span>
        </div>
      );
    case 'applied':
      return (
        <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{status.text}</span>
        </div>
      );
    case 'failed':
      return (
        <div className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{status.text}</span>
        </div>
      );
    default:
      return (
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
          <span>{status.text}</span>
        </div>
      );
  }
}

/** Pencil (menu: another moment, or skip/remove) and bin (skip/remove in one tap) next to the target; `primary` is null when the target has neither */
function TargetActions({
  primary,
  busy,
  onSkip,
  onUndo,
  onPickMoment
}: {
  primary: TargetCard['primary'];
  busy: boolean;
  onSkip: (localDateTime: string) => void;
  onUndo: (adjustmentId: string) => void;
  onPickMoment: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pencil = useRef<HTMLButtonElement>(null);

  // The tapped menu item disappears, so focus moves to the pencil: the sheet returns it there when it closes
  function closeMenu() {
    setMenuOpen(false);
    pencil.current?.focus();
  }

  function runPrimary() {
    if (primary?.kind === 'skip') onSkip(primary.localDateTime);
    if (primary?.kind === 'remove') onUndo(primary.adjustmentId);
  }

  return (
    <div
      className="flex items-center gap-1 shrink-0"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && menuOpen) closeMenu();
      }}
    >
      <div className="relative">
        <button
          ref={pencil}
          type="button"
          onClick={() => setMenuOpen(!menuOpen)}
          disabled={busy}
          aria-expanded={menuOpen}
          aria-label="Laadmoment wijzigen"
          title="Laadmoment wijzigen"
          className={`${iconButtonBase} ${
            menuOpen
              ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Pencil className="w-4 h-4" aria-hidden="true" />
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-30" aria-hidden="true" onClick={closeMenu} />
            <div
              role="group"
              aria-label="Laadmoment wijzigen"
              className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-slate-800 rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 py-1.5 z-40 text-xs overflow-hidden animate-fade-in"
            >
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  onPickMoment();
                }}
                disabled={busy}
                className={`${menuItemBase} text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70`}
              >
                <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Ander moment kiezen</span>
              </button>
              {primary && (
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    runPrimary();
                  }}
                  disabled={busy}
                  className={`${menuItemBase} ${
                    primary.kind === 'skip'
                      ? 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                      : 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                  }`}
                >
                  {primary.kind === 'skip' ? (
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5 text-red-600 shrink-0" aria-hidden="true" />
                  )}
                  <span>{primary.kind === 'skip' ? 'Dit moment overslaan' : 'Handmatig moment wissen'}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {primary && (
        <button
          type="button"
          onClick={runPrimary}
          disabled={busy}
          aria-label={primary.kind === 'skip' ? 'Dit moment overslaan' : 'Handmatig moment verwijderen'}
          title={primary.kind === 'skip' ? 'Dit moment overslaan' : 'Handmatig moment verwijderen'}
          className={`${iconButtonBase} text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40`}
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * "Volgende laadmoment" from the prototype's home screen: the target, its status at Zonneplan, the one-tap
 * actions, skipped moments and the Bijladen slider (spec 003 US1–US3, spec 006, spec 007 US1)
 */
export default function NextMomentCard({
  view,
  plan,
  busy,
  onSkip,
  onUndo,
  onPickMoment,
  onPlan,
  onReload
}: {
  view: CardView;
  plan: PlanView;
  busy: boolean;
  onSkip: (localDateTime: string) => void;
  /** Undo a skip or remove the manual moment */
  onUndo: (adjustmentId: string) => void;
  onPickMoment: () => void;
  /** The amount slider saved a choice (spec 009) */
  onPlan: (plan: PlanView) => void;
  onReload: () => void;
}) {
  return (
    <section
      aria-labelledby="next-moment-title"
      className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-sm space-y-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
        <h2 id="next-moment-title" className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Volgende laadmoment
        </h2>
        {view.card === 'target' && <span className="text-xs text-slate-500 dark:text-slate-400 text-right">{view.source}</span>}
      </div>

      {view.card === 'planningOff' && (
        <div className="py-4 text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Automatisch laadplan staat uit</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Zonneplan beslist zelf wanneer er geladen wordt.</p>
          <Link
            to="/schedule"
            className="mt-3 text-xs text-emerald-600 dark:text-emerald-400 font-semibold hover:underline inline-flex items-center gap-1 rounded focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <span>Weekschema openen</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {view.card === 'noTarget' && (
        <div className="py-4 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Geen laadmoment in de komende 7 dagen</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Zonneplan beslist zelf. Kies een handmatig moment om toch een streeftijd in te stellen.
          </p>
          <button
            type="button"
            onClick={onPickMoment}
            disabled={busy}
            className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-500 transition-colors disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Ander moment kiezen
          </button>
        </div>
      )}

      {view.card === 'target' && (
        <div className="space-y-4">
          <div className="pt-1">
            <div className="flex items-center justify-between gap-2">
              <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">{view.when}</div>
              <TargetActions primary={view.primary} busy={busy} onSkip={onSkip} onUndo={onUndo} onPickMoment={onPickMoment} />
            </div>
            <div className="mt-2">
              <StatusLine status={view.status} />
            </div>
          </div>

          {view.skipped.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <h3 className="text-[0.6875rem] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">Overgeslagen momenten</h3>
              <ul className="space-y-1.5">
                {view.skipped.map((s) => (
                  <li key={s.localDateTime} className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <span className="line-through text-slate-400 dark:text-slate-500">{s.label}</span>
                    <button
                      type="button"
                      onClick={() => onUndo(s.adjustmentId)}
                      disabled={busy}
                      className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline font-medium inline-flex items-center gap-1 rounded disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Ongedaan maken</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {view.slider ? (
            // Only while plugged in: the amount belongs to this plug-in session (spec 009 FR-005)
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <ChargeAmountSlider plan={plan} onPlan={onPlan} onReload={onReload} />
            </div>
          ) : view.chargeUnavailable ? (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <BatteryCharging className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span>Hoeveelheid kiezen kan niet: de accu van de auto is niet bekend bij Zonneplan.</span>
            </div>
          ) : (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <BatteryCharging className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span>Elke nieuwe laadsessie start op vol. De hoeveelheid kies je zodra de auto is aangesloten.</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
