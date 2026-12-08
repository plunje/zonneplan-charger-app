import { EntityStore } from '../clients/entity-store';
import { ZonneplanClient } from '../clients/zonneplan-client';
import { PushSender } from '../clients/push-sender';
import { HouseholdService } from '../services/household-service';
import { DeviceTokenService } from '../services/device-token-service';
import { WeeklyScheduleService } from '../services/weekly-schedule-service';
import { ZonneplanLinkService } from '../services/zonneplan-link-service';
import { PlugSessionStore } from '../services/plug-session-store';
import { ChargePlanService } from '../services/charge-plan-service';
import { AdjustmentService } from '../services/adjustment-service';
import { SavingsService } from '../services/savings-service';
import { notifyHouseholdOfPlanEvent } from '../services/charger-notifier';

let store: EntityStore | undefined;

/** Hand the opened store to the request handlers and the poll job (called once by server/main.ts) */
export function initDependencies(entityStore: EntityStore): void {
  store = entityStore;
}

/** Services wired to the process-wide store; cheap to call per request */
export function getDependencies() {
  if (!store) {
    throw new Error('Dependencies not initialised; call initDependencies() at start-up');
  }
  const tableClient = store;

  const zonneplanClient = new ZonneplanClient();
  const deviceTokenService = new DeviceTokenService(tableClient);
  const weeklyScheduleService = new WeeklyScheduleService(tableClient);
  const zonneplanLinkService = new ZonneplanLinkService(tableClient, zonneplanClient);
  const plugSessionStore = new PlugSessionStore(tableClient);
  const adjustmentService = new AdjustmentService(tableClient);
  const push = () => ({ deviceTokenService, pushSender: new PushSender() });
  zonneplanLinkService.onExpired = async (apiKeyHash) => {
    await notifyHouseholdOfPlanEvent(apiKeyHash, { kind: 'link_expired' }, null, push());
  };

  const chargePlanService = new ChargePlanService({
    zonneplanClient,
    zonneplanLinkService,
    weeklyScheduleService,
    plugSessionStore,
    loadAdjustments: (apiKeyHash, now) => adjustmentService.listActive(apiKeyHash, now),
    adoptFromZonneplan: (apiKeyHash, localDateTime, now) => adjustmentService.adoptFromZonneplan(apiKeyHash, localDateTime, now),
    notify: async (apiKeyHash, effect, context) => {
      await notifyHouseholdOfPlanEvent(apiKeyHash, effect, context, push());
    },
    log: (message) => console.log(message)
  });

  const savingsService = new SavingsService({
    table: tableClient,
    getQuarterHourPrices: (apiKeyHash, connectionUuid) =>
      zonneplanLinkService.withAccessToken(apiKeyHash, (token) => zonneplanClient.getQuarterHourPrices(token, connectionUuid)),
    log: (message) => console.log(message)
  });

  return {
    store,
    householdService: new HouseholdService(tableClient),
    deviceTokenService,
    weeklyScheduleService,
    zonneplanClient,
    zonneplanLinkService,
    plugSessionStore,
    adjustmentService,
    chargePlanService,
    savingsService
  };
}
