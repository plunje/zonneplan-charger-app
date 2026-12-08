/**
 * Live probe for the undocumented parts of Zonneplan's app API (quickstart §2, task T013).
 * Not deployed. Tokens are cached in backend/.zonneplan-probe.json (gitignored).
 *
 *   npx ts-node scripts/zonneplan-probe.ts login you@example.nl
 *   npx ts-node scripts/zonneplan-probe.ts login-start [email]   # non-interactive: email defaults to ZONNEPLAN_EMAIL
 *   npx ts-node scripts/zonneplan-probe.ts login-finish <code>
 *   npx ts-node scripts/zonneplan-probe.ts state
 *   npx ts-node scripts/zonneplan-probe.ts set-plan "2026-10-23 09:00" [percent]   # percent to add, default 100 (spec 006)
 *   npx ts-node scripts/zonneplan-probe.ts remove-plan
 *   npx ts-node scripts/zonneplan-probe.ts session   # energy, power, Zonneplan's session figures (spec 008 T002)
 *   npx ts-node scripts/zonneplan-probe.ts prices    # quarter-hour price window (spec 008 research §2)
 *   npx ts-node scripts/zonneplan-probe.ts watch [minutes] [seconds]   # one line per reading, for a test with a plan during charging
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { ZonneplanClient, ChargePointRef, ZonneplanTokens } from '../src/clients/zonneplan-client';

const CACHE = join(__dirname, '..', '.zonneplan-probe.json');

const PENDING = join(__dirname, '..', '.zonneplan-probe.json.pending');

interface ProbeCache {
  tokens: ZonneplanTokens;
  chargePoints: ChargePointRef[];
}

const client = new ZonneplanClient();

/** Replace anything that looks like a secret before printing */
function redact(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value), (key, v) => (/token|secret|password/i.test(key) ? '<redacted>' : v));
}

function loadCache(): ProbeCache {
  if (!existsSync(CACHE)) throw new Error('Not logged in: run "login <email>" first');
  return JSON.parse(readFileSync(CACHE, 'utf8'));
}

/** Cached access token, refreshed (and re-cached) when it is about to expire */
async function accessToken(cache: ProbeCache): Promise<string> {
  if (new Date(cache.tokens.expiresAt).getTime() - Date.now() > 2 * 60 * 1000) return cache.tokens.accessToken;
  cache.tokens = await client.refresh(cache.tokens.refreshToken);
  writeFileSync(CACHE, JSON.stringify(cache, null, 2));
  return cache.tokens.accessToken;
}

async function login(email: string) {
  const { authSession, codeVerifier } = await client.requestOtp(email, 'Zonneplan Charger App (probe)');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const code = (await rl.question('Code from Zonneplan email: ')).trim();
  rl.close();
  const tokens = await client.submitOtp(authSession, code, codeVerifier);
  const chargePoints = await client.listChargePoints(tokens.accessToken);
  writeFileSync(CACHE, JSON.stringify({ tokens, chargePoints }, null, 2));
  console.log('Logged in. Charge points:', chargePoints);
}

/** Non-interactive login, step 1: request the code and park the PKCE verifier in a gitignored file */
async function loginStart(email: string) {
  const { authSession, codeVerifier } = await client.requestOtp(email, 'Zonneplan Charger App (probe)');
  writeFileSync(PENDING, JSON.stringify({ authSession, codeVerifier }));
  console.log('Code requested. Run "login-finish <code>" with the code from the Zonneplan email.');
}

/** Non-interactive login, step 2: exchange the emailed code for tokens */
async function loginFinish(code: string) {
  if (!existsSync(PENDING)) throw new Error('No pending login: run "login-start" first');
  const { authSession, codeVerifier } = JSON.parse(readFileSync(PENDING, 'utf8'));
  const tokens = await client.submitOtp(authSession, code.trim(), codeVerifier);
  const chargePoints = await client.listChargePoints(tokens.accessToken);
  writeFileSync(CACHE, JSON.stringify({ tokens, chargePoints }, null, 2));
  unlinkSync(PENDING);
  console.log('Logged in. Charge points:', chargePoints);
}

async function state() {
  const cache = loadCache();
  const token = await accessToken(cache);
  for (const cp of cache.chargePoints) {
    const obs = await client.getChargePoint(token, cp);
    console.log(
      JSON.stringify(
        redact({ chargePoint: cp.label, classified: obs.carState, state: obs.rawStateObject, vehicles: obs.vehicles, at: new Date().toISOString() }),
        null,
        2
      )
    );
  }
}

/** What the savings meter reads each poll; run during and right after a session (spec 008 research §1) */
async function session() {
  const cache = loadCache();
  const token = await accessToken(cache);
  for (const cp of cache.chargePoints) {
    const obs = await client.getChargePoint(token, cp);
    console.log(
      JSON.stringify(
        {
          at: new Date().toISOString(),
          state: obs.rawState,
          pluggedInAt: obs.pluggedInAt,
          energyDeliveredWh: obs.energyDeliveredWh,
          powerW: obs.powerW,
          sessionMeta: obs.sessionMeta,
          vehiclePowerW: obs.vehicles.map((v) => v.chargeStandardPowerW)
        },
        null,
        2
      )
    );
  }
}

/** One reading on one line: the session counter, the plan, and how many quarters Zonneplan has charged and still planned */
async function reading(): Promise<string> {
  const cache = loadCache();
  const obs = await client.getChargePoint(await accessToken(cache), cache.chargePoints[0]);
  const slots = (obs.sessionMeta.timeline ?? []) as { delivery_wh?: number }[];
  return JSON.stringify({
    at: new Date().toISOString(),
    state: obs.rawState,
    processing: obs.rawStateObject.processing ?? null,
    wh: obs.energyDeliveredWh,
    w: obs.powerW,
    planEnd: obs.activePlanEnd,
    planPct: obs.activePlanPercentage,
    slotsCharged: slots.filter((s) => s.delivery_wh !== undefined).length,
    slotsPlanned: slots.filter((s) => s.delivery_wh === undefined).length,
    timelineWh: slots.reduce((sum, s) => sum + (s.delivery_wh ?? 0), 0),
    costTotal: obs.sessionMeta.costTotal,
    flexResult: obs.sessionMeta.flexResult
  });
}

/** Log a reading every so many seconds; a failed reading is logged too and the watch goes on */
async function watch(minutesText = '120', secondsText = '60') {
  const until = Date.now() + Number(minutesText) * 60 * 1000;
  while (Date.now() < until) {
    try {
      console.log(await reading());
    } catch (error: any) {
      console.log(JSON.stringify({ at: new Date().toISOString(), error: error.code ?? error.message }));
    }
    await new Promise((resolve) => setTimeout(resolve, Number(secondsText) * 1000));
  }
}

/** Size and range of the quarter-hour price window, with its first and last quarter */
async function prices() {
  const cache = loadCache();
  const quarters = await client.getQuarterHourPrices(await accessToken(cache), cache.chargePoints[0].connectionUuid);
  console.log(JSON.stringify({ count: quarters.length, first: quarters[0] ?? null, last: quarters[quarters.length - 1] ?? null }, null, 2));
}

async function setPlan(endLocal: string, percentText = '100') {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(endLocal)) throw new Error('Use "YYYY-MM-DD HH:mm" (Dutch local time)');
  const percentage = Number(percentText);
  if (!(percentage > 0 && percentage <= 100)) throw new Error('Percent must be above 0 and at most 100');
  const cache = loadCache();
  const token = await accessToken(cache);
  const { vehicles } = await client.getChargePoint(token, cache.chargePoints[0]);
  // As the app does: without a vehicle Zonneplan falls back to its default range
  await client.setChargePlan(token, cache.chargePoints[0], `${endLocal}:00`, vehicles[0]?.vehicleUuid ?? null, percentage);
  console.log(`Plan set: ${percentage}% (value ${Math.round(percentage * 10)}) before ${endLocal}. Check the Zonneplan app, then run "state".`);
}

async function removePlan() {
  const cache = loadCache();
  await client.removeChargePlan(await accessToken(cache), cache.chargePoints[0]);
  console.log('Plan removed. Check the Zonneplan app, then run "state".');
}

async function main() {
  const [command, arg, extra] = process.argv.slice(2);
  if (command === 'login' && arg) return login(arg);
  if (command === 'login-start' && (arg || process.env.ZONNEPLAN_EMAIL)) return loginStart(arg ?? process.env.ZONNEPLAN_EMAIL!);
  if (command === 'login-finish' && arg) return loginFinish(arg);
  if (command === 'state') return state();
  if (command === 'set-plan' && arg) return setPlan(arg, extra);
  if (command === 'remove-plan') return removePlan();
  if (command === 'session') return session();
  if (command === 'prices') return prices();
  if (command === 'watch') return watch(arg, extra);
  console.log(
    'Usage: zonneplan-probe.ts login <email> | login-start [email] | login-finish <code> | state | set-plan "YYYY-MM-DD HH:mm" [percent] | remove-plan | session | prices | watch [minutes] [seconds]'
  );
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(`${error.code ?? 'ERROR'}: ${error.message}`);
  process.exitCode = 1;
});
