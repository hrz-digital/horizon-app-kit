# Changelog

## Unreleased

### Added

- `horizon.account`, for the signed-in User's own account: `updatePreferences` (name, locale, time zone), `changePassword`, `setAvatar`, `removeAvatar` and `avatar`.
- `horizon.user.hasLocalPassword`: `false` for a User who signs in with Google or Microsoft.
- `horizon-app-kit/mock` answers all of these, and takes `localPassword: false` on a demonstration User.
- The mock's `loginConfig()` offers the languages of a new Installation, as it writes them: `EN`, `PT` and `ES`.
- The smoke run can check preferences and the avatar, with `HORIZON_SMOKE_ACCOUNT=1`.

### Fixed

- The documentation no longer says that `null` clears a file Field. The API refuses any value for one in a record write, and the mock now does too: use `clearFile` or `deleteFile`.

### Limits

- A password change ends every session of the User, so the client signs out.
- The avatar needs a Core version whose Users have the `avatar` Field (version number not decided yet).
- Changing the avatar does not call `onUserChange`.

## v0.6.0

### Added

- `horizon.notifications`: `list`, `get`, `markRead`, `delete`, and `recordProfileFeedbackVisit`, supporting `metadataContext: 'published'`, pagination (`limit`/`offset`), path segment validation, and automatic refresh of active inbox and Profile Feedback subscribers after local mutations.
- `horizon.subscribeToProfileFeedback(listener)`: shared Published Profile Feedback (AI Feedback) subscription with automatic single-flight `POST /profile-feedback/visits` on start, session activation, and visible tab/window focus; live `/notifications/stream?metadataContext=published` updates; `delivered` briefing surfacing; and sign-out/account-switch clearing.
- `horizon-app-kit/mock`: `GET/PATCH/DELETE /notifications/*` (including `409 notification-not-mutable` for `human-interaction`), pagination, `POST /profile-feedback/visits` (with optional `profileFeedbackVisit` hook), and `inbox-changed` SSE notices.

## v0.5.0

### Added

- `horizon-app-kit/mock`: `createMockInstallation(definition)` answers the client's calls in the browser from invented data, for local development and customer approval. It never uses the network.
- `createDataModeSwitch`: lets a testing build switch between the mock and the Installation, with a new sign-in.
- `horizon.workspaces`: list the signed-in User's Workspaces, read, select and leave the saved one, and follow changes across tabs.
- README and `llms.txt` describe the three development stages of an application.

## v0.4.0

### Added

- `horizon.subscribeToChanges(filter, listener)` for opt-in best-effort runtime change notices over a single shared `/events/stream` SSE connection per client (carrying `Horizon-Workspace` when configured), with `records`, `structures`, and `includeProcessRuns` filtering, burst coalescing (immediate `connected`/`reconnected` and 50ms-coalesced change/focus notices), `metadataPublished`/`authorizationChanged`/`workspaceChanged` revalidation events, reconnect/focus recovery, fragmented SSE/CRLF/BOM parsing, `401` refresh deduplication, and `Retry-After`/jittered backoff.
- `horizon.subscribeToInbox(listener)` for a shared notification inbox snapshot (`items`, `unreadCount`, `waitingCount`, `overdueCount`, and `error` exposed as `ApiError`) backed by an initial authenticated `GET /notifications`, one shared `/notifications/stream` SSE connection, one coalesced reader, `inbox-changed`/`inbox-refresh`/reconnect/focus refresh, and account-change/sign-out clearing while preserving Core notification shapes.
- `horizon.interaction.choices(id, options?)` to read a Human Interaction and return `[]` immediately for `action`, or follow its request-specific `responseSchema.$ref` to return `properties.value.enum` for `approval`/`review` (including `['done']` for review `revision` role).
- Shipped TypeScript declaration files (`types/*.d.ts`) exposed via `package.json` `types` and `exports["."].types` (emitted with `.js` relative specifiers by `npm run types:generate` while keeping runtime TypeScript source in `src/` with extensionless imports and no emitted JS), explicit named and JSDoc-documented operation interfaces across `HorizonClient` and `StructureHandle`, plus declaration drift and packed-tarball consumer checks (`strict: true`, `bundler` and `nodenext`) in `npm run check`.
- Root `llms.txt` quick-start guide for coding agents linking to shipped `README.md` sections and `types/index.d.ts`.

### Changed

- **Breaking:** Removed top-level `horizon.respond` in favor of `horizon.interaction.respond(id, body = {}, options?)`, supporting typed `action`, `approval`, and `review` responses (with optional `comment`, and required nonblank `comment` for `revision`/`denied`) alongside legacy request shapes and dictionaries.

## v0.3.0

### Added

- Pass `workspace` to `createHorizonClient` to preview unpublished Metadata on an Installation API that supports Workspace selection for signed-in Users. The Installation checks preview access.
- Use `dataScope` on Business Instance `get`, `create` and `update` with an Installation API that supports it.

### Changed

- The signed-in User's `test_user` Field is exposed as `horizon.user.testUser`. When true, Business Instance `list`, `get`, `create`, `update` and Data Source `query` default to Test scope. Explicit scope options take precedence. Test scope requires an active Workspace.

## v0.2.0

### Added
- `horizon.structure(code)` for the Business Instances of one Structure: `list` with page, page size, search and Data Scope, `get`, `create`, `update` with the revision that was read, and `delete`.
- `query` of a Data Source, with its declared filters, search, sort and paging. The answer is returned as the API sends it.
- Relations: `related`, `changeRelation` to add, create and remove in one request, and `relationOptions` for a picker.
- Files: `upload` attaches a file to a file Field in one call (checksum, request, transfer and confirmation), `clearFile` empties a multi-file Field, and `download` and `deleteFile` take an asset id on the client.
- Actions: `actions` lists the Actions of a record, `execute` starts one, and `getRun` reads its Process Instance.
- Human Interactions: `pendingInteractions` finds the signed-in User's pending requests of a record for one Process Definition, and `respond` answers one.
- Every operation takes an abort `signal`, encodes its codes in the path, and the types of the answers and options are exported.

### Fixed
- A call aborted with `abort(reason)` or `AbortSignal.timeout()` rejects with the signal's reason, not with `server_unreachable`.
- An answer that breaks off or is not the expected JSON rejects with an `ApiError` of code `invalid_response`, not with the raw parse or network error.
- A User whose code has characters such as `@`, `:` or `(` can sign in and restore the session: the code is now encoded as the API reads it.

### Limits
- A code that is empty, `.`, `..` or contains `/` is refused with `invalid_path_segment` before anything is sent: the API cannot address it.
- `list` serves Primary Structures only, searches the Display Label only, returns no Fields and at most 100 items per page. Use a Data Source for Fields, filters or sorting.
- Complete and aggregate Data Sources accept no `search`, `sort`, `page` or `pageSize`.
- On a multi-file Field, `upload` needs `intent: 'add'`, or the `assetId` and `version` of the file to replace. The default `replace` fails when the list has files and writes a single file into an empty one.
- `clearFile` is for multi-file Fields only; a single-file Field uses `deleteFile`.
- An upload from a browser needs HTTPS or localhost, the storage host in the `connect-src` of the content security policy, and storage CORS that accepts `PUT`; a download needs `GET`.
- On an Installation with file storage the file name of a download is normally missing: keep the `fileName` of the Field value from `get`.
- `relationOptions` returns at most 100 items without paging; narrow the `search`.
- `actions` gives an empty list for "not found", which a mistyped code also gets.
- `execute` has no idempotency key: after a lost connection, a repeated call can start a second run.
- `pendingInteractions` finds only requests whose Process Definition names the record in its context, and its offset paging can skip or repeat a request while the list changes.
- The operations are tested with a fake fetch; the smoke run has passed, read-only and with writes, against a disposable local Core with an in-memory stand-in for S3. Real file storage and browser behaviour remain unverified.

## v0.1.0

### Added
- `createHorizonClient`: sign-in with a local username and password, session resumed after a reload and kept in step between tabs, sign-out, first access and password reset links, the current User, and `get`, `post`, `put`, `patch`, `delete` and `request` calls with `ApiError`.
- `takeSetupToken` for the emailed password link.

### Changed
- A maintainer publishes the package by hand; the publish workflow was removed.

## v0.0.1

### Added
- The package, exporting `KIT_VERSION`, to prove publishing and installation.
