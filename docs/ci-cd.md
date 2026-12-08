# CI/CD Pipeline

**Purpose**: Check every change, and publish the self-hosted container image.

The repository lives on GitHub. One workflow, [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), runs on
GitHub's standard hosted runners, which are free for public repositories. It needs no repository secrets: the image
job logs in to GitHub Container Registry (GHCR) with the token GitHub gives every workflow run.

## Jobs

| Job | Runs on | What it does | Blocks a merge |
|---|---|---|---|
| `backend` | PRs, `main`, tags | `npm ci`, `npm run build` (type-check and compile), `npm run test:coverage` (Jest). Lint is advisory. Coverage is kept as an artifact for 30 days | yes |
| `frontend` | PRs, `main`, tags | `npm ci`, `npm run build` (Vite build of the PWA, including the service worker precache), `npm test` (Vitest). Lint is advisory | yes |
| `hygiene` | PRs, `main`, tags | The repository's top-level entries must all be in [`.github/top-level-allowlist.txt`](../.github/top-level-allowlist.txt) | yes |
| `secrets` | PRs, `main`, tags | `gitleaks` over the full history | yes |
| `image` | PRs, `main`, tags | Builds the container image after the four jobs above pass; see below | yes |

**Pull requests from forks** run the same checks with a read-only token and no secrets. They can build the image
but cannot publish it.

## Container image

The root `Dockerfile` builds one image that holds the API, the poll loop and the PWA. Build stages run on the runner's
own architecture. The final stage only copies files, so the two-platform build needs only light emulation.

| Trigger | Platforms | Published as |
|---|---|---|
| Pull request | `linux/amd64` | Nothing (build check only) |
| Push to `main` | `linux/amd64`, `linux/arm64` | `ghcr.io/plunje/zonneplan-charger-app:edge` |
| Tag `vX.Y.Z` | `linux/amd64`, `linux/arm64` | `ghcr.io/plunje/zonneplan-charger-app:X.Y.Z` and `:latest` |

The package is public: anyone can pull it without an account or `docker login`.

The image gets two build arguments:
- `BUILD_TIME`: the poll loop waits while the clock is earlier, which covers a Pi without a real-time clock that
  boots before NTP has synced.
- `VERSION`: the tag without its `v`, or the short commit SHA. It is shown by `GET /api/health`.

**Release**: tag `main` with `vX.Y.Z` and push the tag:

```bash
git tag v1.2.3 && git push origin v1.2.3
```

Hosts update with `docker compose pull && docker compose up -d` (see [self-hosting.md](self-hosting.md)).

**Old images**: a push to `main` moves `edge`, and the previous `edge` becomes an untagged version of the package.
Untagged versions can be deleted in the package settings on GitHub; on a host, `deploy/update.sh` removes the images
an update replaced.

## Cost

Nothing. Standard GitHub-hosted runners and public packages are free for public repositories. Do not switch jobs to
larger runners: those are billed.

## Secrets

The workflow uses no repository secrets. No secret of any instance belongs in CI: the household key, any fixed VAPID
keys and tunnel tokens live only in the host's `.env` next to its `compose.yaml`.

## Local development

```bash
cd backend && cp .env.example .env    # set HOUSEHOLD_API_KEY (openssl rand -hex 32)
npm run dev                           # API + poll on :8080, data in backend/.data
cd ../frontend && npm run dev         # Vite on :5173, proxies /api to :8080
```

Build and run the image the same way CI does:

```bash
docker build --build-arg VERSION=dev -t zonneplan-charger:dev .
docker run --rm -p 8080:8080 -v "$PWD/data:/data" -e HOUSEHOLD_API_KEY=<64 hex chars> zonneplan-charger:dev
```

Or with Compose, which keeps the settings in a `.env` file and the data in `deploy/local/data`:

```bash
cd deploy/local && cp .env.example .env && mkdir data
docker compose up -d --build
```
