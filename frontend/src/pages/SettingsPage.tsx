import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import BackBar from '../components/BackBar';
import ZonneplanCard from '../components/settings/ZonneplanCard';
import DeviceCard from '../components/settings/DeviceCard';
import PushCard from '../components/settings/PushCard';
import SavingsCard from '../components/settings/SavingsCard';
import { useHouseholdData } from '../data/HouseholdDataProvider';
import InstallSteps from '../components/InstallSteps';

/**
 * Settings from the prototype's SetupScreen: Zonneplan link, device and key, notifications, the savings counter,
 * installing (spec 007 US5, spec 008 US3). `/zonneplan` (the "link expired" notification) opens it at the Zonneplan card.
 */
export default function SettingsPage() {
  const { pathname } = useLocation();
  const zonneplan = useRef<HTMLElement>(null);
  const { savings, setSavings } = useHouseholdData();

  useEffect(() => {
    if (pathname !== '/zonneplan') return;
    zonneplan.current?.scrollIntoView({ block: 'start' });
    zonneplan.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="max-w-md mx-auto px-4 py-5 space-y-4">
      <BackBar title="Instellingen" />
      <h1 className="sr-only">Instellingen</h1>
      <ZonneplanCard ref={zonneplan} />
      <DeviceCard />
      <PushCard />
      <SavingsCard savings={savings} onReset={setSavings} />
      <InstallSteps />
    </div>
  );
}
