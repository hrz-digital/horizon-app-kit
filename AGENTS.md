# Agent entry points

This repository and its npm package are **public**. Everything committed or published can be read by anyone and cannot be taken back.

## Never add

- Passwords, tokens, keys or certificates, including sample ones that work anywhere.
- Customer names, addresses, account identifiers, model definitions or data, real or copied. Examples use invented names.
- A permission or business rule that exists only in the browser. The Installation API decides what a User may do.
- Mock sign-in that can reach a production build. A testing build may offer it beside the Installation's, behind a switch that signs out.

## Rules

- The version is written only in `package.json`.
- The package ships runtime source from `src/` with TypeScript declarations emitted only to `types/` (via `npm run types:generate`). Do not emit JavaScript build output or add install scripts.
- Take routes and payloads from the Horizon API contract; do not guess them.
- Follow [README.md](README.md#release) to release.
- Run `npm run check` before committing.
- Every change reaches `main` through a pull request. Never commit to `main` directly.
