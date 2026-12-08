import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { PlanView, SavingsView, ZonneplanLinkView, getChargePlan, getSavings, getZonneplanLink } from '../services/api-client';

/** The household's plan, Zonneplan link and savings, shared by the header and every page (spec 007 research §6, spec 008) */
interface HouseholdData {
  plan: PlanView | null;
  link: ZonneplanLinkView | null;
  /** null until loaded; a failed load just leaves it out, it never shows an error on the planning screens */
  savings: SavingsView | null;
  /** Dutch message when the last load failed and nothing is shown yet */
  loadError: string | null;
  reload: () => Promise<void>;
  setPlan: (plan: PlanView) => void;
  setLink: (link: ZonneplanLinkView) => void;
  setSavings: (savings: SavingsView) => void;
}

const HouseholdDataContext = createContext<HouseholdData | null>(null);

/** How often the plan is fetched again while a car is plugged in, so the bar moves by itself (spec 009 FR-007) */
const PLAN_REFRESH_MS = 60_000;

/**
 * Loads plan, link and savings on mount, when the app becomes visible again and on every push message, so an open
 * screen never shows an outdated plan (FR-025). Mounted only behind the first-start guard: it needs the key.
 */
export function HouseholdDataProvider({ children }: { children: ReactNode }) {
  const [plan, setPlan] = useState<PlanView | null>(null);
  const [link, setLink] = useState<ZonneplanLinkView | null>(null);
  const [savings, setSavings] = useState<SavingsView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [planRes, linkRes, savingsRes] = await Promise.all([
      getChargePlan().catch(() => null),
      getZonneplanLink().catch(() => null),
      getSavings().catch(() => null)
    ]);
    if (planRes?.success && planRes.data) setPlan(planRes.data);
    if (linkRes?.success && linkRes.data) setLink(linkRes.data);
    if (savingsRes?.success && savingsRes.data) setSavings(savingsRes.data);
    const failed = !planRes?.success || !linkRes?.success;
    setLoadError(failed ? planRes?.error?.message ?? linkRes?.error?.message ?? 'Laadplan ophalen mislukt. Ben je online?' : null);
  }, []);

  useEffect(() => {
    reload();
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'push') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, [reload]);

  // The bar shows charging progress, so an open screen follows it without a tap; a failed refresh changes nothing
  const carConnected = plan?.carConnected === true;
  useEffect(() => {
    if (!carConnected) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      getChargePlan()
        .then((res) => {
          if (res.success && res.data) setPlan(res.data);
        })
        .catch(() => undefined);
    }, PLAN_REFRESH_MS);
    return () => clearInterval(timer);
  }, [carConnected]);

  const value = useMemo(() => ({ plan, link, savings, loadError, reload, setPlan, setLink, setSavings }), [plan, link, savings, loadError, reload]);
  return <HouseholdDataContext.Provider value={value}>{children}</HouseholdDataContext.Provider>;
}

/** The shared household data; only inside HouseholdDataProvider */
export function useHouseholdData(): HouseholdData {
  const value = useContext(HouseholdDataContext);
  if (!value) throw new Error('useHouseholdData outside HouseholdDataProvider');
  return value;
}
