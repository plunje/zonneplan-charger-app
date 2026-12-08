# Host requirements

What any machine or platform must provide to run the app. A deployment that meets every requirement below runs the
app correctly. Nothing else from this repository is needed, apart from the release image.

The folders in [`deploy/`](../deploy) are reference deployments that meet these requirements:
- [`local`](../deploy/local): for trying the app on one machine.
- [`pi-tailscale`](../deploy/pi-tailscale), [`pi-cloudflared`](../deploy/pi-cloudflared) and
  [`vps-caddy`](../deploy/vps-caddy): for real use.

[self-hosting.md](self-hosting.md) helps you choose one. All settings are in
[environment-variables.md](environment-variables.md).

## Requirements

### 1. Machine

64-bit Linux on `linux/arm64` or `linux/amd64`, with about 256 MB of free memory and 1 GB of disk for the image and
the data. For arm64, a Raspberry Pi 3B or newer with a 64-bit OS works; a Pi 4/5 is recommended.

- **Why**: images are only published for these two platforms.
- **Check**: `uname -m` prints `aarch64` or `x86_64`.

### 2. Container runtime

Docker Engine with Compose v2, or another runtime that runs an OCI image with a bind mount and environment
variables.

- **Why**: the app ships as one image: API, poll loop and web app in one process.
- **Check**: `docker compose version`.

### 3. Persistent data folder

A folder mounted at `/data`, writable for uid 1000. Create it as a normal user before the first start (`mkdir data`).
If Docker creates it, root owns it and the app stops with `cannot open data in /data`.

It holds `charger.db` and the generated push key pair. Copying it while the app is stopped is a complete backup, and
restoring that copy works on any machine.

- **Why**: all state lives there.
- **Check**: `GET /api/health` reports `"dataWritable": true`.

### 4. Settings

Environment variables. `HOUSEHOLD_API_KEY` is required, with at least 32 characters. `PUBLIC_URL` is recommended:
push to iPhones needs it. The full list is in [environment-variables.md](environment-variables.md).

- **Why**: the app refuses to start without its required settings, and never runs with an empty key.
- **Check**: the container stays up. If it does not, its log names each missing or wrong setting.

### 5. HTTPS in front of the app

A publicly trusted certificate that is renewed automatically, forwarding to the container's port 8080. Behind a
reverse proxy or tunnel, set `TRUST_PROXY=true`, and make sure the proxy sends `X-Forwarded-For`.

- **Why**: phones only install the web app, run its service worker and allow push notifications on a secure
  connection. That includes the home network: `http://192.168.x.y` does not count. The lockout after 10 wrong keys
  needs the real client address.
- **Check**: on a phone on mobile data, the URL opens without certificate warnings, and the app can be added to the
  home screen.

### 6. Outbound network

HTTPS to Zonneplan's app API (`app-api.zonneplan.nl`) and to the browsers' push services: Google (Chrome), Apple
(Safari) and Mozilla (Firefox) push endpoints.

- **Why**: the 5-minute poll and the notifications.
- **Check**: `lastPollAt` in `GET /api/health` moves forward every 5 minutes.

### 7. Inbound network

Only through the HTTPS front of requirement 5. Port 8080 is not reachable from the internet directly.

- **Why**: the household key travels in a request header. Without TLS anyone on the path can read it.
- **Check**: from outside, only port 443 (and 80 for a redirect) is open, or nothing at all with an outbound tunnel.

### 8. Clock

Kept correct by network time (NTP). The host's time zone does not matter: the app always plans in Dutch time
(Europe/Amsterdam).

- **Why**: plans are based on time. A Raspberry Pi has no clock that runs while it is off, so it starts with a wrong
  time until NTP has synced. The app skips polls until then.
- **Check**: `timedatectl` shows `System clock synchronized: yes`.

### 9. Restart policy

The container starts again after a crash or a reboot, for example with `restart: unless-stopped`.

- **Why**: after a power cut nobody is there to start it. The first poll runs within 5 minutes of the start.
- **Check**: reboot the host. `GET /api/health` is `ok` again within 2 minutes.

### 10. Health check

`GET /api/health` needs no key and shows no household data. It returns:
- `status`: `ok` or `degraded`
- `version`
- `dataWritable`
- `lastPollAt` and `lastPollOk`

The image also has its own `HEALTHCHECK`.

- **Why**: a monitor, or you, can see that the app is up and polling.
- **Check**: `curl -s https://<your-url>/api/health`.

### 11. Updates

Pull a newer image and recreate the container with the same data folder. A new version converts the stored data on
start. If that fails, it does not start, and the data is left untouched.

- **Why**: releases are published as images: `:X.Y.Z`, `:latest`, and `:edge` from the main branch.
- **Check**: `docker compose pull && docker compose up -d`, then the new version shows in `GET /api/health`.

### 12. One instance per Zonneplan account

Run one polling instance per Zonneplan account. A test instance next to it sets `POLLING_ENABLED=false`.

- **Why**: two polling instances would both set plans and both send notifications.

## Recommended

- **SD cards**: cap container logs and the system journal so the card does not fill up. For example in
  `/etc/docker/daemon.json`:
  `{"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "3"}}`.
- **Automatic OS security updates**: for example `unattended-upgrades` on Debian and Raspberry Pi OS.
- **The memory cgroup**: needed for `docker stats` to show memory use. On a Raspberry Pi, add
  `cgroup_enable=memory` to `/boot/firmware/cmdline.txt`.
