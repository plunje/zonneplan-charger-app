# Settings

An instance reads these settings once at start, from environment variables. The example compose files in
[`deploy/`](../deploy) take them from a `.env` file next to `compose.yaml`. If a required setting is missing or
wrong, the instance prints every problem and does not start.

## App container

| Setting | Required | Default | Meaning |
|---|---|---|---|
| `HOUSEHOLD_API_KEY` | **yes** | — | Shared household secret that every device enters once. At least 32 characters; generate one with `openssl rand -hex 32` |
| `PUBLIC_URL` | recommended | — | The `https://` URL phones use, for example `https://laden.example.nl`. Push to iPhones does not work without it. `http://localhost…` is accepted for development |
| `DATA_DIR` | no | `/data` | Folder holding `charger.db`. Must be writable by the container user (`node`, uid 1000) |
| `PORT` | no | `8080` | HTTP port inside the container |
| `TRUST_PROXY` | no | `false` | `true` when a reverse proxy or tunnel sits in front. The client IP for the failed-key lockout is then the rightmost `X-Forwarded-For` entry. Only set it when the app port cannot be reached directly. The compose examples set it |
| `POLLING_ENABLED` | no | `true` | `false` stops the 5-minute Zonneplan poll, so the instance sets no plans by itself. For a development instance next to the real one: two instances that both poll the same Zonneplan account each set plans |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | no | generated | Push keys. Set both or neither. If neither is set, a pair is generated on first start and kept in the data folder. Changing them later means every device has to turn notifications on again |
| `ZONNEPLAN_API_BASE_URL` | no | `https://app-api.zonneplan.nl` | Zonneplan app API |
| `ZONNEPLAN_API_TIMEOUT_MS` | no | `15000` | Timeout per Zonneplan request |
| `ZONNEPLAN_APP_VERSION` | no | `5.10.1` | App version sent to Zonneplan |
| `PUBLIC_DIR` | no | `/app/public` | Built PWA. Only changes for local development (`../frontend/dist`) |

Planning always uses Dutch time (Europe/Amsterdam), whatever the machine's time zone. `TZ` only changes the time
shown in logs.

Messages at start, for example:

```text
[config] HOUSEHOLD_API_KEY is missing. Generate one with: openssl rand -hex 32
[config] HOUSEHOLD_API_KEY is 20 characters; at least 32 are required
[config] Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither
[config] warning: PUBLIC_URL is not set; push notifications to iPhones will not work
```

## HTTPS sidecar, per route

| Route | Setting | Meaning |
|---|---|---|
| `deploy/vps-caddy` | `DOMAIN` | Host name with an A/AAAA record pointing to the server. Caddy gets its certificate for it |
| `deploy/pi-tailscale` | `TS_AUTHKEY` | Tailscale auth key |
| `deploy/pi-tailscale` | `TS_HOSTNAME` | Machine name. The URL becomes `https://<TS_HOSTNAME>.<tailnet>.ts.net` (default `laden`) |
| `deploy/pi-cloudflared` | `TUNNEL_TOKEN` | Token of the named Cloudflare tunnel. Its public hostname is set in the Cloudflare dashboard |
| all | `IMAGE` | Image to run, for example `ghcr.io/plunje/zonneplan-charger-app:latest` |

These sidecar settings stay with their own container. The app container only gets the settings listed in the first
table.

## Development

- **Backend**: `backend/.env` (copy `backend/.env.example`) is read by `npm run dev`.
- **Frontend**: needs no settings. The Vite dev server proxies `/api` to `localhost:8080`. `VITE_BACKEND_URL` is
  only needed to point a dev build at another backend.

## Removed with spec 004

| Setting | Was used for |
|---|---|
| `TABLE_STORAGE_CONNECTION_STRING` | Azure Table Storage |
| `FIREBASE_SERVICE_ACCOUNT_KEY`, `VITE_FIREBASE_*` | Firebase Cloud Messaging |
| `FRONTEND_BASE_URL` | FCM web push link. Replaced by `PUBLIC_URL` |
| `AzureWebJobsStorage`, `FUNCTIONS_WORKER_RUNTIME`, … | Azure Functions host |
