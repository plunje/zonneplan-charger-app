# Zonneplan API: what this app uses

**Unofficial.** This is Zonneplan's own app API as used by
[fsaris/home-assistant-zonneplan-one](https://github.com/fsaris/home-assistant-zonneplan-one) (v2026.8.1).
It can change without notice; `backend/src/clients/zonneplan-client.ts` is the only place that knows it.
Items marked **verify** were confirmed with the live probe (`backend/scripts/zonneplan-probe.ts`) before the planner relied on them.

**Base**: `https://app-api.zonneplan.nl`
**Headers (all calls)**: `content-type: application/json;charset=utf-8`, `x-app-version: ${ZONNEPLAN_APP_VERSION ?? "5.10.1"}`, `x-app-environment: production`; data calls add `Authorization: Bearer <access_token>`.

## Auth

| Step | Call | Body | Success |
|------|------|------|---------|
| Request code | `POST /oauth/authorize-challenge` | `{response_type:"code", email, code_challenge, code_challenge_method:"S256", source_name}` | **403** `{otp_required:true, auth_session}` |
| Submit code | `POST /oauth/authorize-challenge` | `{auth_session, otp}` | 200 `{authorization_code}` |
| Get tokens | `POST /oauth/token` | `{grant_type:"authorization_code", code, code_verifier}` | 200 `{access_token, refresh_token, expires_in}` |
| Refresh | `POST /oauth/token` | `{grant_type:"refresh_token", refresh_token}` | 200 new pair (refresh token **rotates**) |

401 on any data call means the login is invalid (→ refresh → on failure `ZonneplanLink.status = expired`).
429 carries `Retry-After`; skip the poll cycle.

## Discovery

`GET /user-accounts/me` → `{user_account, address_groups: [{connections: [{uuid, contracts: [{uuid, type, label, end_date}]}]}]}`
Charger = contract with `type == "charge_point_installation"` and `end_date` null or in the future.

## Charger state

`GET /connections/{connectionUuid}/charge-points/{chargePointUuid}`

Fields used (from `contracts[0]`):

| Path | Use |
|------|-----|
| `state.state` | Fallback classification. Verified 2026-10-22: `Standby` = no car, `VehicleDetected` = plugged in not charging (also when full), `Charging` = charging. Full cycle verified 2026-10-22 |
| `state.connectivity_state` | false → observation `unknown` |
| `state.processing` | an action is in progress (informational) |
| `state.can_schedule` | false → treat setPlan as failed with reason (retry) |
| `state.dynamic_charging_user_constraints.desired_end_time` | active plan end → `PlugSession.zonneplanPlanEnd`. **Returned as ISO UTC** (`2026-10-23T05:30:00.000000Z`, verified 2026-10-22), converted to Dutch wall clock in the client. See "Plan lifecycle" below |
| `state.dynamic_charging_user_constraints.desired_additional_battery_percentage` | share of the battery the active plan adds, in tenths of a percent → `ChargePointObservation.activePlanPercentage` (`/ 10`) and `PlugSession.zonneplanPercentage` (spec 006) |
| `state.plugged_in_at` | **primary plug-in signal** (verified 2026-10-22): ISO UTC timestamp while plugged in, `null` when not. A new value while connected = re-plugged between polls |
| `state.charge_point_session.start_time` | not used: does not change on a new plug-in (verified 2026-10-22) |

Top-level `vehicles: [{uuid, label, ...}]`: vehicle list for settings. `label` verified 2026-10-22 ("Volkswagen Passat Variant").

### Plan lifecycle (live test 2026-10-23, used by spec 003 US3)

- **Visible while unplugged**: in `Standby` the current plan's `dynamic_charging_user_constraints` are still
  reported. A plan made in the Zonneplan app can therefore be seen without the car plugged in.
- **Cleared by Zonneplan itself**: the previous day's plan (end 07:30) was gone by 12:46 the next day. All three
  fields were `null`.
- **Removed in the Zonneplan app**: all three fields become `null`. This is indistinguishable from Zonneplan
  clearing a plan itself, and from our own `stop_dynamic_charging_session` + `reset_schedule`. Spec 003 therefore
  never interprets a disappeared plan (status `cleared`).
- **Energy-based**: Zonneplan keeps the plan as an amount of energy. Changing the car's battery capacity in the
  Zonneplan app (≈10.4 → 11.5 kWh) changed `desired_additional_battery_percentage` from `1000` to `904`, and
  `desired_distance_in_kilometers` to 35. `desired_end_time` was unchanged. Re-sending our plan at plug-in
  restores 100%.
- **`charge_schedules: []`**: present in the state, not used, purpose unknown.
- **No upper limit on the end time**: end times 8, 30 and 120 days ahead were accepted and echoed exactly
  (spec 003 T001). Only the lower limit applies: at least 15 minutes ahead.
- **Without `vehicle`**: `desired_distance_in_kilometers` becomes 250 (Zonneplan's default range). The
  percentage (`1000`) is unaffected.
- **Percentages below 100%** (spec 006 T002, 2026-11-01): `value` 500 (50%) and 125 (12.5%) were accepted and
  echoed exactly in `desired_additional_battery_percentage`. The distance follows the percentage (125 and 31 km
  without a vehicle).
- **How a plan counts** (spec 009, live test 2026-11-08):
  - A new plan counts **from the moment it is sent**, also when it replaces one during charging. So a plan asks for
    the remainder, as a share of the battery.
  - `desired_additional_battery_percentage` stays what was sent for the whole plan; it does not count down.
  - `energy_delivered_session` goes on across new plans and after a plan is gone. It moves in steps of about 5 minutes.
  - A finished plan stays until its end time and is removed then, not when charging finishes.
  - After a finished and removed plan, a new plan makes the car charge again. Within a plan the car can pause at
    0 W for a cheaper quarter and resume by itself. Replacing a plan during charging caused a pause of about a minute.
  - `value` 10 (1%, 0.115 kWh on 11.5 kWh) is accepted and charged. Nothing smaller was tried.
  - The charger ended 0.12 to 0.34 kWh above the amount asked in three plans.

### Session figures (spec 008, live check 2026-11-04)

Read on every poll while connected, by the savings meter (`ChargePointObservation.energyDeliveredWh`, `powerW`,
`sessionMeta`):

| Path | Use |
|------|-----|
| `contracts[0].state.energy_delivered_session` | Wh delivered in the session. **`0` in Standby**: gone after unplugging, so it is kept while connected |
| `contracts[0].state.power_actual` | W right now. Charging on solar runs at a fixed ~1500 W (while solar production is above a threshold set in the Zonneplan app, 500 W here) |
| `contracts[0].meta.session_charging_cost_total` | cost of the session so far, **€·10⁻⁷ including taxes** (verified 2026-11-04: 32 Wh × the quarter's `price_tax_included` exactly). The actual cost of spec 008 |
| `contracts[0].meta.session_charged_energy` | Wh, slightly behind `energy_delivered_session` |
| `contracts[0].meta.session_average_cost_in_cents` | despite its name, €·10⁻⁷ per kWh |
| `contracts[0].meta.charge_timeline` | Zonneplan's schedule in quarter-hour slots `{start_time, end_time, delivery_wh?}`; charged slots carry `delivery_wh`, planned ones do not |
| `contracts[0].meta.session_flex_result` | €·10⁻⁷, most likely a discount already taken off `session_charging_cost_total`, not a saving against direct charging (spec 008 research §15). `null` while charging, filled later in the session; logged only |
| all `meta.session_*` | filled while charging; **`null` (timeline `[]`) in Standby** |
| `vehicles[].charge_standard_power_in_w` | the car's normal charging power (3600 for the test car); the floor for spec 008's direct-charging speed |
| `vehicles[].battery_capacity_useable_wh` | usable battery in Wh (11500 for the test car); the top of the charge slider (spec 009) |

## Prices (spec 008)

`GET /api/connections/{connectionUuid}/consumer-prices/charts/electricity-quarter-hourly`. Note the `/api` prefix:
without it Zonneplan answers 400 "Invalid chart type.". Verified 2026-11-04.

- `data.chart.series.prices[]`: `start_date`, `end_date` (ISO with offset), `price_tax_included.amount` and
  `price_tax_excluded.amount`, both in €·10⁻⁷ per kWh (`3977245` = € 0,3977).
- The window runs from 24 hours back to the end of today: 144 quarters at 12:57 local time. At 14:17 tomorrow's
  prices were there too (232 quarters, to the end of tomorrow).
- `GET /connections/{connectionUuid}/summary` → `price_per_hour[]` (`electricity_price`, `electricity_price_excl_tax`,
  `datetime`) has the same window per hour. Each hour is the average of its quarters. Not used.

## Actions (POST, all under `/connections/{connectionUuid}/charge-points/{chargePointUuid}/actions/`)

| Action | Body | Used for |
|--------|------|----------|
| `start_dynamic_charging_session` | `{user_constraints: {desired_end_time: "YYYY-MM-DD HH:mm:00" (Europe/Amsterdam), unit: "percentage", value}, vehicle?: {vehicle_uuid}}` | set or change plan. `value` = `Math.round(percentage * 10)`, the share of the battery to add in tenths of a percent: `1000` = 100% (verified 2026-10-22 against a plan set in the Zonneplan app), `500` and `125` verified 2026-11-01 (spec 006) |
| `stop_dynamic_charging_session` | none | first half of remove. A 4xx means nothing was running (ignore) |
| `reset_schedule` | none | second half of remove |

**Never called** (FR-014): `start_boost`, `stop_charging`, `unsuppress_always_flex`.
