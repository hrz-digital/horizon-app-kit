# horizon-app-kit

Shared front-end building blocks for external applications on Horizon.

**Status:** early. Version `0.0.x` only proves how the package is published and installed. It has no sign-in yet.

## Install

```sh
npm install horizon-app-kit
```

The package ships its source. The application's own build compiles it, so there is no build step here.

```ts
import { KIT_VERSION } from 'horizon-app-kit'
```

## What belongs here

The kit owns what every external application shares. An application provides its branding, its settings and its business screens.

## Release

1. Add the change to `CHANGELOG.md` and raise `version` in `package.json`, the only place the version is written. Run `npm install` so the lock file follows.
2. Merge into `main`.
3. Push the tag `v<version>`. The `publish.yml` workflow checks the tag against `package.json` and publishes to npm through trusted publishing, with no stored token.

A change that requires applications to edit their code goes only into a new major version. While the version is `0.x`, it goes into a new minor version.

## Rights

All rights reserved. This repository is public so that applications can install the package without credentials; no licence to use it is granted.
