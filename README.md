# horizon-app-kit

Shared front-end building blocks for external applications on Horizon.

**Status:** early. It signs a User in with a local username and password and calls the Installation API. Multi-Factor Authentication and corporate sign-in are not supported yet.

## Install

```sh
npm install horizon-app-kit
```

The package ships its source. The application's own build compiles it, so there is no build step here.

## Use

The application's address must be registered as an application of the Installation. Create one client:

```ts
import { createHorizonClient, takeSetupToken } from 'horizon-app-kit'

export const horizon = createHorizonClient({ apiUrl: 'https://api.example.com' })
export const setupToken = takeSetupToken() // before the router reads the address
```

| Need | Call |
| --- | --- |
| Resume after a reload, once at start | `await horizon.restore()` |
| Sign in and out | `horizon.login(username, password)`, `horizon.logout()` |
| Who is signed in, and changes to it | `horizon.user`, `horizon.onUserChange(listener)` |
| What the sign-in page may show | `horizon.loginConfig()` |
| First access or forgotten password | `horizon.requestPasswordLink(email)`, then `horizon.setPassword(setupToken, password)` on `/login` |
| Call the API | `horizon.get`, `post`, `put`, `patch`, `delete`; `horizon.request` for downloads and headers |

Every failure is an `ApiError` with the API's `code`, `issues` and, when rate limited, `retryAfterMs`. Choose the text to show by `code`. The application owns its screens and texts.

The access token stays in memory. Never store it.

## Try a change before publishing

Point the application's build at a local checkout, for example with a Vite alias of `horizon-app-kit` to its `src/index.ts`. Run `npm run check` here.

## What belongs here

The kit owns what every external application shares. An application provides its branding, its settings and its business screens.

## Release

The kit changes rarely, so a maintainer publishes it by hand. No token is stored anywhere.

1. Add the change to `CHANGELOG.md` and raise `version` in `package.json`, the only place the version is written. Run `npm install` so the lock file follows.
2. Merge into `main` through a pull request.
3. From an up-to-date `main` with nothing uncommitted, publish with your own npm account and its two-factor confirmation:

   ```sh
   npm login
   npm publish
   ```

   `npm publish` runs the checks first. npm accepts each version only once.
4. Record what was published with the tag `v<version>`: `git tag v<version> && git push origin v<version>`.

A change that requires applications to edit their code goes only into a new major version. While the version is `0.x`, it goes into a new minor version.

## Rights

All rights reserved. This repository is public so that applications can install the package without credentials; no licence to use it is granted.
