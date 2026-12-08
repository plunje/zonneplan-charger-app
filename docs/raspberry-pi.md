# Raspberry Pi as a host

A Raspberry Pi at home runs the app well. This page covers what the Pi itself needs. What any host must provide is in
[host-requirements.md](host-requirements.md). After this page, continue with a Pi route in
[self-hosting.md](self-hosting.md).

## Which Pi and OS

- **Pi**: a Raspberry Pi 3B or newer. A Pi 4/5 is recommended. The app uses about 85 MB of memory.
- **OS**: Raspberry Pi OS Lite (64-bit). The 32-bit OS is not supported: images exist only for `arm64` and `amd64`.
- **SD card**: 16 GB or more.

## Set it up

1. **Write the card.** In [Raspberry Pi Imager](https://www.raspberrypi.com/software/), choose
   **Raspberry Pi OS (other) → Raspberry Pi OS Lite (64-bit)**. In its OS customisation:
   - set a host name, a user and a password
   - turn on SSH with **public-key authentication only**, and paste your public key
   - set wifi, if you do not use Ethernet
   - set the time zone and the keyboard layout
2. **Boot it.** Find its address in your router and reserve it there, so it stays the same. Then log in:
   `ssh <user>@<address>`.
3. **Install Docker:**

   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER    # log out and back in once
   docker compose version
   ```

## What the app needs from the Pi

- **A correct clock.** The Pi has no clock that runs while it is off, so it starts with a wrong time until network
  time (NTP) has synced. The app skips its polls until then. Check with `timedatectl`
  (`System clock synchronized: yes`). On a separate IoT network, allow outbound NTP (UDP 123).
- **A data folder owned by your user.** The app runs as uid 1000, which is the first user on Raspberry Pi OS. Create
  `data` yourself with `mkdir data` before the first start. If Docker creates it, root owns it, and the app stops
  with `cannot open data in /data`.
- **Limits on log size, so the SD card does not fill up.** In `/etc/docker/daemon.json`:

  ```json
  {"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "3"}}
  ```

  Then run `sudo systemctl restart docker`. Also limit the journal, for example with `SystemMaxUse=100M` in a file in
  `/etc/systemd/journald.conf.d/`.
- **The memory cgroup**, if you want `docker stats` to show memory use. Add ` cgroup_enable=memory` to the end of the
  single line in `/boot/firmware/cmdline.txt`, then reboot.
- **Automatic security updates**, recommended: `sudo apt install unattended-upgrades`.

## Troubleshooting

- **`<host>.local` cannot be found**: mDNS only works within one network. Use the IP address, for example when the
  Pi is on a separate IoT network.
- **`apt` reports "Not live until …"**: the clock is wrong. Wait for NTP, or check that UDP 123 is allowed.
- **`docker stats` shows `0B` memory**: the memory cgroup is off. See above.
- **Lost the password**: log in over SSH with your key, then set a new password with `sudo passwd <user>`.

The SD card holds your wifi password. Treat the card as you would a house key.
