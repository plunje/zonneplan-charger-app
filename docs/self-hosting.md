# Self-hosting

The app runs as **one container**. It serves the web app (an installable PWA), its API under `/api`, and a
5-minute poll of your Zonneplan charger. All its data lives in one folder (`./data`, mounted at `/data`). It runs on
a Raspberry Pi at home (64-bit OS, Pi 3B or newer; a Pi 4/5 is recommended) or on any x86-64 or ARM64 server.

What a machine or platform must provide is listed in [host-requirements.md](host-requirements.md). Every route below
meets it. Settings: [environment-variables.md](environment-variables.md).

## Try it locally

[`deploy/local`](../deploy/local) builds the image from this repository and runs only the app, at
`http://localhost:8080`. It needs no account, registry login, tunnel or domain:

```bash
cd deploy/local && cp .env.example .env    # set HOUSEHOLD_API_KEY (openssl rand -hex 32)
mkdir data && docker compose up -d --build
```

A browser on the same machine can use the whole app, including notifications. Phones cannot: they need one of the
HTTPS routes below. If a real instance already polls your Zonneplan account, set `POLLING_ENABLED=false` in `.env`.
Otherwise both instances set plans.

## Why HTTPS is required

Phones only allow an installable web app, its service worker and push notifications on a **secure** connection.
`http://localhost` counts as secure on the machine itself, which is enough for trying it out. An address on your home
network such as `http://192.168.1.20:8080` does **not**: the app cannot be installed from it, and notifications do
not work. So phones must reach the app over HTTPS with a publicly trusted certificate, both at home and away.

The example folders in [`deploy/`](../deploy) each put an HTTPS front next to the app container. Pick one:

| Route | Where | Domain needed | Router changes | Certificate | Notes |
|---|---|---|---|---|---|
| [`pi-tailscale`](../deploy/pi-tailscale) | At home (Pi) | No | None (outbound only) | `*.ts.net`, renewed by Tailscale | Free Tailscale account. URL like `https://laden.tail1234.ts.net`. Encrypted all the way to your Pi |
| [`pi-cloudflared`](../deploy/pi-cloudflared) | At home (Pi) | Yes, with DNS on Cloudflare | None (outbound only) | Cloudflare edge, renewed by Cloudflare | Free Cloudflare plan. Your own URL like `https://laden.example.nl`. Cloudflare terminates TLS, so it can see the traffic, including the household key header |
| [`vps-caddy`](../deploy/vps-caddy) | Server (VPS) | Yes | Ports 80/443 open on the VPS | Let's Encrypt, renewed by Caddy | Encrypted all the way to your server |

All routes renew their certificates by themselves.

## Before you start

1. A machine with Docker and Docker Compose. For a new Raspberry Pi, follow [raspberry-pi.md](raspberry-pi.md). On an
   existing Raspberry Pi OS (64-bit): `curl -fsSL https://get.docker.com | sh`.
2. A household key: `openssl rand -hex 32`. Everyone in the household enters it once in the app. Keep it secret.
3. Copy the route's folder from `deploy/` to the machine, for example to `~/laden`, then run
   `cp .env.example .env` and fill in `.env`.
4. In that folder, run `mkdir data` as a normal user. The app runs as uid 1000 (the first user on Raspberry Pi OS).
   If Docker creates the folder itself, root owns it and the app stops with `cannot open data in /data`.

## Route: Raspberry Pi with Tailscale Funnel (no domain)

1. Create a free account at tailscale.com. In the admin console:
   - **DNS**: enable **HTTPS Certificates**.
   - **Access controls**: allow Funnel for your devices, for example
     `"nodeAttrs": [{ "target": ["autogroup:member"], "attr": ["funnel"] }]`.
   - **Settings → Keys**: generate an auth key. Not reusable, and **not ephemeral**: an ephemeral machine is removed
     from the tailnet as soon as it goes offline.
2. In `.env`, set `TS_AUTHKEY`, `TS_HOSTNAME` (for example `laden`), `HOUSEHOLD_API_KEY`, and
   `PUBLIC_URL=https://<TS_HOSTNAME>.<your-tailnet>.ts.net`. The tailnet name is shown in the admin console's DNS page.
3. Run `docker compose up -d`. `docker compose exec tailscale tailscale funnel status` shows `(Funnel on)`.
4. In the admin console, under **Machines**, choose **Disable key expiry** for the new machine. Otherwise its key
   expires after 180 days and the app is no longer reachable. The login is kept in `./tailscale-state`, so you can
   now empty `TS_AUTHKEY` in `.env`.
5. On a phone on mobile data, open `PUBLIC_URL`, install the app, and enter the key.

## Route: Raspberry Pi with Cloudflare Tunnel (own domain)

1. At cloudflare.com (free plan), choose **Add a domain** and enter your domain. Check the DNS records Cloudflare
   imports, especially MX and TXT records for email, before you switch.
2. At your registrar (for example TransIP), replace the domain's nameservers with the two Cloudflare shows. The
   registration stays where it is. Wait until Cloudflare shows the domain as **Active**.
3. **Zero Trust → Networks → Tunnels → Create a tunnel** (cloudflared). Copy the token. Add a **public hostname**
   such as `laden.<your-domain>`, with service type `HTTP` and URL `app:8080`.
4. In `.env`, set `TUNNEL_TOKEN`, `HOUSEHOLD_API_KEY`, and `PUBLIC_URL=https://laden.<your-domain>`.
5. Run `docker compose up -d`, then open `PUBLIC_URL` on a phone on mobile data.

## Route: VPS with Caddy

1. Create an A record (and an AAAA record if the VPS has IPv6) for `laden.<your-domain>`, pointing to the VPS. If the
   domain's DNS is on Cloudflare, set the record to **DNS only** (grey cloud) so Caddy can get its certificate.
2. Open ports 80 and 443 in the VPS firewall.
3. In `.env`, set `DOMAIN`, `HOUSEHOLD_API_KEY`, and `PUBLIC_URL=https://<DOMAIN>`.
4. Run `docker compose up -d`. Check that `http://<DOMAIN>` redirects to HTTPS.

## Checks on every route

- `curl -s https://<your-url>/api/health` returns `"status":"ok"`. After the next whole 5 minutes, `lastPollAt` is
  filled in.
- The browser shows a valid certificate without warnings, and the app can be added to the home screen.
- Ten requests with a wrong key from one network block that network for 15 minutes. That shows the app sees the real
  client address, not the proxy's. To unblock it right away, restart the app container.

## Install, update and back up

**Image.** The image is public at `ghcr.io/plunje/zonneplan-charger-app`, for `linux/arm64` and
`linux/amd64`. No account or `docker login` is needed. `IMAGE` in `.env` chooses what runs:
- `:latest`: the newest release.
- `:1.2.3`: a pinned release.
- `:edge`: the newest build of the main branch.

**Update.**

```bash
docker compose pull && docker compose up -d
```

This keeps all data. A new version converts its stored data by itself on start. If that fails, it does not start, and
it leaves the data untouched.

**Update automatically (optional).** Copy [`deploy/update.sh`](../deploy/update.sh) next to `compose.yaml` and run it
from cron. It pulls the image and restarts the app only when the image changed:

```bash
chmod +x update.sh
(crontab -l 2>/dev/null; echo "*/5 * * * * $PWD/update.sh >> $PWD/update.log 2>&1") | crontab -
```

With `IMAGE` on `:edge`, every merge into the main branch then reaches the instance within about 5 minutes after CI
has published it. That is handy while developing, but untested changes also land right away. Use `:latest` or a pinned
version for a calmer instance. `update.log` only gets a line when something was updated.

**Back up.** Stop the stack and copy the data folder:

```bash
docker compose down && cp -a data data-backup-$(date +%F) && docker compose up -d
```

To restore, put the copied folder back as `./data` and start the stack, on any machine.

**Logs.** `docker compose logs -f app`.

## When the machine is off

Nothing is planned while the instance is down. After it comes back, the first poll runs within 5 minutes. If the car
is plugged in by then without a plan, the plan is set. Notifications that would have been sent during the downtime
are not sent afterwards.
