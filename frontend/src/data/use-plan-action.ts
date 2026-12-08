import { useState } from 'react';
import type { ApiResponse, PlanView } from '../services/api-client';
import { adjustmentErrorText } from '../components/adjustment-errors';
import { useHouseholdData } from './HouseholdDataProvider';

/**
 * Run a plan action from the home screen or the plan page: the response replaces the shared plan, a stale
 * screen reloads (spec 003 FR-015), and failures come back as Dutch text
 */
export function usePlanAction() {
  const { setPlan, reload } = useHouseholdData();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(action: () => Promise<ApiResponse<PlanView>>) {
    setBusy(true);
    setMessage('');
    try {
      const res = await action();
      if (res.success && res.data) {
        setPlan(res.data);
      } else {
        if (res.error?.code === 'CONFLICT' || res.error?.code === 'NOT_FOUND') await reload();
        setMessage(adjustmentErrorText(res.error?.code, res.error?.message ?? 'Aanpassen mislukt.'));
      }
    } catch {
      setMessage('Aanpassen mislukt. Ben je online?');
    } finally {
      setBusy(false);
    }
  }

  return { busy, message, run };
}
