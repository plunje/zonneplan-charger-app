# Contributing

Thanks for your interest! This is a small project for Zonneplan customers with a home charger. Bug reports, fixes
and small improvements are welcome.

## Proposing a change

1. Open an issue first for anything bigger than a small fix, so we can agree on the approach.
2. Fork the repository and create a branch from `main`.
3. Make the change, with tests where the code has them (see below).
4. Open a pull request against `main`. Describe what changes for the user and why.

Every pull request is checked automatically. It can be merged once all checks are green:

| Check | What it runs |
|---|---|
| `backend` | `npm ci`, `npm run build`, `npm run test:coverage` in `backend/` |
| `frontend` | `npm ci`, `npm run build`, `npm test` in `frontend/` |
| `hygiene` | Only the top-level entries in [`.github/top-level-allowlist.txt`](.github/top-level-allowlist.txt) may exist. A new top-level file or folder needs a line there, in the same pull request |
| `secrets` | `gitleaks` over the history: no tokens, keys or passwords |
| `image` | The container image builds (`linux/amd64`) |

Lint runs too, but it is advisory and does not block a merge. Details are in [docs/ci-cd.md](docs/ci-cd.md).

## Running the checks locally

Requires Node.js 22.13 or newer.

```bash
cd backend && npm ci && npm run build && npm test
cd ../frontend && npm ci && npm run build && npm test
docker build -t zonneplan-charger:dev .     # optional: the image
```

How to run the app locally is in the [README](README.md#development) and [docs/ci-cd.md](docs/ci-cd.md#local-development).

## Conventions

- **Language**: the user interface is in **Dutch**, because the users are Zonneplan customers in the Netherlands.
  Code, comments and documentation are in **English**.
- **Comments**: every function and module starts with a one-line comment that says what it does and why, not how.
- **Keep it small**: prefer a working, simple change over a general one. The app must keep running as one container
  on a Raspberry Pi, without any paid service or cloud account.
- **No personal data**: never commit tokens, keys, `.env` files, or details of a real installation (host names,
  addresses, URLs, account or charger identifiers). Examples use placeholders.
- **Zonneplan's API is unofficial**: changes that talk to it should fail safely and log clearly, because it can change
  without notice.
  What the app uses of it is described in [docs/zonneplan-api.md](docs/zonneplan-api.md).
- **Design references**: comments such as "spec 004", "FR-012", "US3" or "T036" refer to the maintainer's design
  notes, which are not part of this repository. They are kept as history; new code does not need them.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
