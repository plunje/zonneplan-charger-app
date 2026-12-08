import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ChargeAmount, ChargeView, PlanView, setChargeAmount } from '../services/api-client';
import { formatKwh } from '../format';
import { amountLabel, amountWh, barPositions, snapAmount } from '../view/charge-view';

/** One press of an arrow key: dragging is finer, but a tenth of a kWh per press is too slow to be useful */
const KEY_STEP_WH = 500;

/** How far along the track a fraction of the scale lies: a native thumb's centre stops half a thumb before each end (research §9) */
function trackPosition(fraction: number): CSSProperties {
  return { width: fraction <= 0 ? 0 : `calc(var(--charge-thumb) / 2 + ${fraction} * (100% - var(--charge-thumb)))` };
}

/**
 * "Bijladen": one bar from 0 to the battery capacity (spec 009 US1). The slider is what to add in this plug-in session,
 * the fill what has been added. The value shows at once; a release sends it, and the backend waits for the slider to
 * settle before it updates Zonneplan, so there is no spinner and no confirm button.
 */
export default function ChargeAmountSlider({
  plan,
  onPlan,
  onReload
}: {
  plan: PlanView;
  onPlan: (plan: PlanView) => void;
  /** The screen was stale (e.g. more was charged, or the car was unplugged): reload the plan */
  onReload: () => void;
}) {
  const inEffect = plan.charge?.amount ?? 'full';
  const [shown, setShown] = useState<ChargeAmount>(inEffect);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  // The native listener below outlives renders; it reads the latest props through this ref
  const latest = useRef({ plan, onPlan, onReload });
  latest.current = { plan, onPlan, onReload };

  useEffect(() => setShown(inEffect), [inEffect]);

  /** Save a chosen amount; on failure show why and go back to the amount in effect (FR-010) */
  const commit = useRef(async (amount: ChargeAmount) => {
    const { plan: current, onPlan: done, onReload: reload } = latest.current;
    setError('');
    try {
      const res = await setChargeAmount(amount, current.sessionStartedAt ?? '');
      if (res.success && res.data) {
        done(res.data);
        return;
      }
      setError(res.error?.message ?? 'Niet opgeslagen.');
      if (res.error?.code === 'CONFLICT') reload();
    } catch {
      setError('Niet opgeslagen, geen verbinding.');
    }
    setShown(latest.current.plan.charge?.amount ?? 'full');
  }).current;

  // React's onChange fires while dragging; the native "change" event fires once on release (spec 006 research §7)
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onRelease = () => {
      const charge: ChargeView | null = latest.current.plan.charge;
      if (charge) commit(snapAmount(Number(el.value), charge));
    };
    el.addEventListener('change', onRelease);
    return () => el.removeEventListener('change', onRelease);
  }, [commit]);

  if (!plan.charge) return null;
  const charge = plan.charge;
  const { capacityWh, addedWh } = charge;

  const adopted = charge.origin === 'zonneplan' && shown === charge.amount;
  const sliderWh = amountWh(shown, capacityWh);
  const { added, target } = barPositions(charge, sliderWh);
  const label = amountLabel(shown, capacityWh);

  /** With step=1 an arrow key would move 1 Wh and snap back, so the keys move a fixed amount instead (research §9) */
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const moved: Record<string, number> = {
      ArrowRight: sliderWh + KEY_STEP_WH,
      ArrowUp: sliderWh + KEY_STEP_WH,
      ArrowLeft: sliderWh - KEY_STEP_WH,
      ArrowDown: sliderWh - KEY_STEP_WH,
      Home: addedWh,
      End: capacityWh
    };
    const next = moved[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const amount = snapAmount(next, charge);
    setShown(amount);
    commit(amount);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">Al toegevoegd</span>
          <span className="block text-sm font-bold text-emerald-600 dark:text-emerald-400">{formatKwh(addedWh)}</span>
        </div>
        <label htmlFor="charge-amount" className="min-w-0 text-right">
          <span className="block text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">Gewenst bijladen</span>
          <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">
            {label}
            {adopted && <span className="ml-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">(Zonneplan-app)</span>}
          </span>
          {shown === 0 && <span className="block text-xs text-slate-400 font-mono">geen laadplan</span>}
          {shown !== 0 && sliderWh <= addedWh && <span className="block text-xs text-slate-400 font-mono">niets meer bijladen</span>}
        </label>
      </div>

      <div className="charge-bar relative h-8 flex items-center">
        <div className="absolute inset-x-0 h-4 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700" aria-hidden="true">
          <div data-testid="charge-zone" className="absolute inset-y-0 left-0 bg-emerald-200 dark:bg-emerald-900/70 transition-[width] duration-150" style={trackPosition(target)} />
          <div data-testid="charge-fill" className="absolute inset-y-0 left-0 bg-emerald-500 dark:bg-emerald-400 transition-[width] duration-200" style={trackPosition(added)} />
        </div>
        <input
          id="charge-amount"
          ref={input}
          type="range"
          min={0}
          max={capacityWh}
          step={1}
          value={sliderWh}
          disabled={addedWh >= capacityWh}
          aria-valuetext={label}
          onChange={(e) => setShown(snapAmount(Number(e.target.value), charge))}
          onKeyDown={onKeyDown}
          className="charge-range"
        />
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">Wat er deze laadsessie bij komt, niet de stand van de accu.</p>

      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">
          {error}
        </p>
      )}
    </div>
  );
}
