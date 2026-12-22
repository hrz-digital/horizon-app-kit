# horizon-app-kit

Shared front-end building blocks for external applications on Horizon.

**Status:** early. It signs a User in with a local username and password, and works with Business Data through the Installation API. Multi-Factor Authentication and corporate sign-in are not supported yet. The operations are tested with a fake fetch; the [smoke run](#smoke-run-against-an-installation) has passed, read-only and with writes, against a disposable local Core with an in-memory stand-in for S3. The [own account](#own-account) calls have also passed against such a Core, with the avatar and the sign-out across tabs in Chromium. Real file storage and other browsers remain unverified.

## Install

```sh
npm install horizon-app-kit
```

The package ships runtime TypeScript source from `src/` (`exports["."].default`: `./src/index.ts`) together with generated TypeScript declaration files in `types/` (`types` and `exports["."].types`: `./types/index.d.ts`), with no emitted JavaScript build output.

**Toolchain requirements:** the application needs a TypeScript-capable bundler or build tool (such as Vite, esbuild, Rollup, or webpack with TypeScript support) that compiles `src/` from `node_modules`, handles extensionless relative imports and JSON imports (`package.json`), and targets ES2022 with browser DOM APIs (`fetch`, `BroadcastChannel`, Web Locks, and `crypto.subtle` in a secure context for file uploads).

**TypeScript resolution note:** `types/*.d.ts` uses `.js` relative specifiers and is verified with `strict: true` and `skipLibCheck: false` under both `moduleResolution: "bundler"` and `moduleResolution: "nodenext"`. Even though `nodenext` type-checking resolves cleanly against `types/index.d.ts`, plain Node.js cannot execute the package directly at runtime without a bundler or TypeScript transpiler because `exports["."].default` points to uncompiled TypeScript source in `src/index.ts`.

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
| The User's own preferences, password and avatar | `horizon.account`, [below](#own-account) |
| What the sign-in page may show | `horizon.loginConfig()` |
| First access or forgotten password | `horizon.requestPasswordLink(email)`, then `horizon.setPassword(setupToken, password)` on `/login` |
| Work with records | `horizon.structure(code)`: `list`, `get`, `create`, `update`, `delete`, [below](#business-instances) |
| Query a Data Source | `horizon.structure(code).query`, [below](#data-source-queries) |
| Choose the Workspace to test in | `horizon.workspaces`, [below](#testing-on-the-platform) |
| Follow and change Relations | `horizon.structure(code)`: `related`, `changeRelation`, `relationOptions`, [below](#relations) |
| Attach, download and remove files | `horizon.structure(code)`: `upload`, `clearFile`; `horizon.download`, `deleteFile`, [below](#files) |
| Run Actions and follow their runs | `horizon.structure(code)`: `actions`, `execute`; `horizon.getRun`, [below](#actions-and-process-runs) |
| Find and answer Human Interactions | `horizon.structure(code).pendingInteractions`, `horizon.interaction.choices`, `horizon.interaction.respond`, [below](#human-interactions) |
| Follow Business Data and metadata changes | `horizon.subscribeToChanges(filter, listener)`, [below](#realtime-changes) |
| Follow and manage the User's notification inbox | `horizon.subscribeToInbox(listener)`, `horizon.notifications` (`list`, `get`, `markRead`, `delete`), [below](#notification-inbox) |
| Subscribe to Profile Feedback (AI Feedback) | `horizon.subscribeToProfileFeedback(listener)`, `horizon.notifications.recordProfileFeedbackVisit()`, [below](#profile-feedback-ai-feedback) |
| Stop the client's listeners | `horizon.close()` |
| The kit version | `KIT_VERSION`, exported by the package |
| Call the API | `horizon.get`, `post`, `put`, `patch`, `delete`; `horizon.request` for downloads and headers |

A failed API call rejects with an `ApiError`, which has the API's `code`, its `issues` and, when the API says when to retry, `retryAfterMs`. An answer that cannot be read has the code `invalid_response`. An aborted call is not an `ApiError`: it rejects with the signal's reason. Choose the text to show by `code`. The application owns its screens and texts.

The access token stays in memory. Never store it.

### Workspace preview

Set `workspace` to the Workspace code when building an external app that previews unpublished Metadata.

```ts
const horizon = createHorizonClient({
  apiUrl: 'https://api.example.com',
  workspace: 'draft-orders',
})
```

The client sends `Horizon-Workspace` with every Installation API request. Direct file transfers use the headers supplied by the file service. Preview requires an Installation API that supports Workspace selection for signed-in Users. The Installation checks that the User is a preview User or owner of the Workspace, and applies its usual authorization rules.

A code the User cannot select, such as that of a published Workspace, makes sign-in fail.

Omit `workspace` or leave it blank to use the Installation's normal Metadata Context. That context is Published unless the User has an active Workspace selection.

## Own account

What the signed-in User may change about themselves. Each call rejects with `authentication_required` when nobody is signed in.

```ts
await horizon.account.updatePreferences({ name: 'Ana', locale: 'PT', timezone: 'Europe/Lisbon' })

if (horizon.user?.hasLocalPassword) await horizon.account.changePassword(currentPassword, newPassword)

await horizon.account.setAvatar(file) // a Blob needs { fileName }
const image = await horizon.account.avatar() // a Blob, or undefined
await horizon.account.removeAvatar()
```

| Call | Notes |
| --- | --- |
| `updatePreferences({ name, locale, timezone })` | Changes the members given. It reads the User's revision and then writes, so a change made in between rejects with `user_conflict`: call again. `horizon.user` and `onUserChange` show the result in this tab; another tab shows it when it next renews its session or reloads. A refused value rejects with `validation_failed` and its `issues`. `locale` is one of the `availableLocales` of `loginConfig()`; `timezone` is one the Installation's `timezone` Field offers, which is not every IANA zone. |
| `changePassword(current, new)` | Only for a local password: `horizon.user.hasLocalPassword` is `false` for a User who signs in with Google or Microsoft. Rejects with `invalid_current_password` or `password_policy_failed`, and the User stays signed in. |
| `setAvatar(file, options)` | Replaces the avatar with a PNG, JPEG or WebP image of up to 2,000,000 bytes, and resolves as [`upload`](#files) does, with the same needs for HTTPS, content security policy and storage CORS. |
| `avatar()` | Reads the User and then downloads the image. Make an object URL with `URL.createObjectURL` and revoke it when done. Storage CORS must accept `GET`. |
| `removeAvatar()` | Deletes it, recoverably. Does nothing when there is none. |

Changing or removing the avatar does not call `onUserChange`: read `avatar()` again after your own write.

**After a password change, nobody is signed in.** The Installation ends every session of the User, in every browser and application. The client then signs out: `horizon.user` is `undefined`, `onUserChange` listeners are called, other tabs sign out, streams stop and `restore()` resolves `false`. Say that the password was changed, and ask the User to sign in with the new one. When the call rejects with `server_unreachable` or `invalid_response`, the password may have changed all the same: the next call then finds the session ended.

**The avatar needs a Core version whose Users have the `avatar` Field** (version number not decided yet). On an Installation without it, `avatar()` resolves `undefined`, `removeAvatar()` does nothing and `setAvatar` rejects with the API's error.

On a [testing address](#testing-on-the-platform) these writes need a selected Workspace, like other writes.

## Development stages

Screens make the same `horizon.*` calls everywhere. Only the data behind them changes.

| Data | For | Answers |
| --- | --- | --- |
| Mock: invented, in the browser | Agreeing on screens and flows | Is this what we want? |
| Test records in a Workspace | Proving it works on the platform | Does it work with its structures, permissions and processes? |
| Real records | The customer's work | Nothing to test here |

| Branch | Address | Data | Deploys |
| --- | --- | --- | --- |
| `feature/<name>`, `fix/<name>` | none; run on your machine | mock | never |
| `staging` | its own, behind a password | mock or test records, [switched in the app](#switch-between-mock-and-test-records) | on every push |
| `main` | production | real records | by hand |

Work goes from a `feature/` or `fix/` branch into `staging` by pull request, and from there into `main`. When only part of `staging` is ready, open the pull request into `main` from that feature branch. One hosting application with these two branches is enough.

Platform structures and Fields usually exist before the application: read their codes and use them in the mock.

**Testing on `staging` happens in a Workspace or not at all.** Real records are only for production.

### Mock Installation

`horizon-app-kit/mock` answers the client's calls in the browser. Describe the application's data, with the codes the platform will use:

```ts
// src/mock/installation.ts
import { MockError, createMockInstallation } from 'horizon-app-kit/mock'

export const installation = createMockInstallation({
  storageKey: 'orders-mock-v1', // raise the version when the shape of the data changes
  users: [{ code: 'ana', username: 'ana', password: 'demo', name: 'Ana', email: 'ana@example.test', profile: 'buyer' }],
  structures: {
    order: {
      label: 'title',
      codePrefix: 'ORD',
      records: [{ code: 'ORD-1', fields: { title: 'Blue chairs', status: 'sent' } }],
      check({ record }) {
        if (!record.fields.title) throw new MockError('validation_failed', 'Give a title.')
      },
      dataSources: {
        'open-orders': (query, { records }) => records('order').map((r) => ({ instanceCode: r.code, ...r.fields })),
      },
    },
  },
})
```

### Switch between mock and test records

A development server in `demo` mode always runs on the mock. A `staging` build offers both, with `VITE_ALLOW_MOCK=true` set **on that branch only**. A production build has no switch and no mock: the bundler leaves it out, because the condition is fixed when the application is built.

```ts
// src/horizon.ts, with Vite
import { createDataModeSwitch, createHorizonClient } from 'horizon-app-kit'

export const dataMode = import.meta.env.VITE_ALLOW_MOCK === 'true' ? createDataModeSwitch({ key: 'orders-data-mode' }) : undefined

export const installation =
  (import.meta.env.MODE === 'demo' || import.meta.env.VITE_ALLOW_MOCK === 'true') && (dataMode?.current ?? 'mock') === 'mock'
    ? (await import('./mock/installation')).installation
    : undefined

export const horizon = createHorizonClient(installation ? installation.client : { apiUrl: import.meta.env.VITE_API_URL })
```

```json
"scripts": {
  "demo": "vite --mode demo",
  "build": "vite build && { [ \"$VITE_ALLOW_MOCK\" = true ] || ! grep -rq horizon-mock-installation dist; }"
}
```

- **On the sign-in page**, when `dataMode` exists, offer the choice and call `dataMode.select(mode, horizon)`. It signs out, so the other mode asks for a new sign-in, and every tab follows. Show which one is in use on every page.
- **Never fall back to the mock.** A build without `VITE_API_URL` and without the mock must fail, as `createHorizonClient` does.
- **Keep every import of the mock dynamic and behind that condition.** The check in `build` fails a production build that contains it.
- **Reset:** offer `installation.reset()` only while `installation` exists. It restores the invented data and signs out every tab.

- **Own account:** preferences, password and avatar work without a `user` Structure. Set `localPassword: false` on a demonstration User to show one who signs in with Google or Microsoft. A new password needs at least 8 characters, is kept as a digest until `reset()`, and needs HTTPS or localhost. Any locale and time zone are accepted, and `visible` and `check` still see the name from the definition. The avatar is limited to 500 KB, like other files.
- **What it answers:** sign-in, the User and their account, records, Data Sources, Relations, files up to 500 KB, Actions, Human Interactions, change notices and notifications. A call it does not answer rejects with `not_found` and says so.
- **What you write:** `visible` and `check` for the rules (`visible` can read related records), a record's `files` when it starts with some, `dataSources` for each query (filters, search, sort and paging are yours to apply), `actions` and `interactions` for what a Process would do.
- **What it does not do:** it ignores Workspaces and Data Scopes, reads no Metadata and checks no permission beyond your rules. Behaviour it accepts can still be refused by an Installation.

Anyone with the `staging` address can open the mock, so use invented data and keep the password. Each browser keeps its own mock data: two people do not see each other's changes. Whatever stands in for the platform or its staff must look unlike the product.

### Testing on the platform

Testers are Test Users who are preview Users of a [Workspace](#workspace-preview). Their records are Test records, and Real records are read-only. When even an application's own change needs testing, it needs a Workspace, with no platform changes in it.

- **Require a Workspace on `staging`.** With `VITE_REQUIRE_WORKSPACE=true` on that branch, show only the Workspace choice until a Test User has selected one. This prevents accidents; it protects nothing, which only the Installation API can do.
- **Ask for nothing else first.** A testing address can be refused with `403 workspace_required` for everything but sign-in, the own User and the Workspace calls. Load data and call `subscribeToInbox` or `subscribeToChanges` only after a Workspace is selected.
- **Select the only one.** When `list()` returns one Workspace and none is selected, select it. Do this on `staging` only: the choice is saved on the User.
- **Return to the choice** on `workspace_required`, which also happens when the selected Workspace is published. Pass your own `fetch` to `createHorizonClient` to notice it in one place.
- **Expect no live updates in a Workspace.** The Installation sends no Business Data change notices there. Reload data when a page opens and after your own writes.
- **The staging address must be registered** as an application of the Installation, and listed on the Profiles.

Omit `workspace` in `createHorizonClient` and the Installation applies the Workspace saved for the signed-in User, in every tab.

The application offers the choice with `horizon.workspaces`:

```ts
const available = await horizon.workspaces.list() // { code, label, color, status }
const current = await horizon.workspaces.current() // undefined on Published
await horizon.workspaces.select(available[0].code)
await horizon.workspaces.leave()
horizon.workspaces.onChange(() => location.reload()) // after select or leave, in any tab
```

- **Offer it in the user menu, and show a banner** while a Workspace is selected, so nobody takes a test for the real thing.
- **Ask a Test User with no Workspace to choose one** after signing in: their reads and writes default to Test data, which Published refuses.
- **The choice belongs to the User**, so it follows them into other applications. Use accounts made for testing.
- **A change made outside the application** is not reported by `onChange`. A subscriber of [`subscribeToChanges`](#realtime-changes) is reconnected and gets `reconnected`.
- **In the mock the list is empty**, so a menu that hides without Workspaces needs no special case.

## Business Instances

Name a Structure once, then work with its records. The kit reads no Metadata: the application knows its own codes.

```ts
interface Order {
  title: string
  note?: string
}

const orders = horizon.structure<Order>('order') // the Field types are optional and unchecked at run time

const { items, pagination } = await orders.list({ page: 1, pageSize: 25, search: 'blue' })
const order = await orders.get('ORD-1')
const created = await orders.create({ fields: { title: 'Blue chairs' }, relations: { buyer: ['BUY-1'] } })
await orders.update(created.instanceCode, { note: null }, { revision: created.revision })
await orders.delete(created.instanceCode)
```

| Call | Notes |
| --- | --- |
| `list(options)` | Primary Structures only. Options: `page`, `pageSize` (25 by default, at most 100), `search` and `dataScope`. `search` matches the Display Label only. The entries carry no Fields. |
| `get(code, options)` | Fields, expressions and the revision. Options include `dataScope`. |
| `create({ code, fields, relations }, options)` | Give `code` only when the Structure does not generate codes. `relations` holds the target codes of reference Relations. Options include `dataScope`. |
| `update(code, fields, { revision, dataScope })` | Changes the supplied Fields only. Set an optional Field to `null` to clear it. A [file Field](#files) takes no value here or in `create`, `null` included: the API refuses it with the issue code `asset_lifecycle_required`, so use `upload`, `clearFile` (multi-file) or `deleteFile`. The `revision` must be the one read, an integer of at least 1, or the call rejects with `revision_required` before sending anything. When someone else changes the record, the API rejects with `conflict` and a `revision_mismatch` issue. Read the record again before retrying. |
| `delete(code)` | Needs no revision. It can still reject with `conflict` when the record changes at the same moment. |

Answers are returned as the API sends them. A `displayLabel` is text, or text by locale when its Field is translated.

`horizon.user.testUser` exposes the signed-in User's `test_user` Field. When it is `true`, `list`, `get`, `create`, `update` and Data Source `query` default to `dataScope: 'test'`. For other Users, the kit leaves the scope to the Installation API. An explicit `dataScope` in the method's options takes precedence in either case. `get`, `create` and `update` accept `'real'` or `'test'`.

Test data requires an active Workspace. In Published context, the API rejects `'test'` with `data_scope_unavailable`. Pass `dataScope: 'real'` to work with Real data there. Workspaces create Test records and serve Real records as read-only. An explicit scope on `get` or `update` must match the record's scope.

Use an Installation API that supports `dataScope` on individual Business Instance reads and writes before using these defaults for Test Users.

Every operation on Business Data accepts `signal` in its last argument. An aborted call rejects with the signal's reason: an `AbortError`, the `TimeoutError` of `AbortSignal.timeout()`, or what you gave to `abort()`.

```ts
const leaving = new AbortController()
await orders.get('ORD-1', { signal: leaving.signal })
```

Codes are encoded into the path for you. An empty code, `.`, `..` and a code containing `/` cannot be addressed in the API: the call rejects with `invalid_path_segment` and sends nothing. Avoid `/` in codes the application chooses.

## Data Source queries

A Data Source is queried by its code, with the filters, search, sort and paging it declares. The [Test User scope default](#business-instances) also applies to these queries.

```ts
const open = await orders.query('open-orders', {
  filters: { due: { from: '2030-01-01', to: '2030-12-31' } }, // a range filter takes { from, to }
  search: 'blue',
  sort: [{ field: 'due', direction: 'desc' }],
  page: 1,
  pageSize: 25,
})
```

The answer is returned as the API sends it, and its kind depends on the Data Source: `items` with `pagination` for a paged one, `items` with `completeness` for a complete one, `items` alone (with the scope fields) for an aggregate one, and `items`, `aggregates` and `pagination` for a hybrid one. Tell them apart by those members. Complete and aggregate Data Sources accept no `search`, `sort`, `page` or `pageSize`: leave them out. A refused filter, sort or paging rejects with `validation_failed` and the API's `issues`. The optional types of `query<Row, Aggregates>` describe the rows and the metrics.

## Relations

Read and change what a Relation of one Business Instance reaches:

```ts
const { items } = await orders.related('ORD-1', 'buyer')

// A reference Relation links records that exist
await orders.changeRelation('ORD-1', 'buyer', { add: ['BUY-2'], remove: ['BUY-1'] })

// An Owned Relation also creates records of its own
await orders.changeRelation('ORD-1', 'lines', { create: [{ fields: { title: 'Blue chair' } }] })

// Options of a reference Relation, for a new record or an existing one
const choices = await orders.relationOptions('buyer', { search: 'Ana', dataSource: 'active-buyers' })
await orders.relationOptions('buyer', { instanceCode: 'ORD-1' })

// For an Owned child that is being drafted, name its parent
await horizon.structure('order-line').relationOptions('product', {
  parent: { structureCode: 'order', instanceCode: 'ORD-1', relationCode: 'lines' },
})
```

| Call | Notes |
| --- | --- |
| `related(code, relation)` | The records the Relation reaches, with `mode`, `editable` and an `eligibility` per item. An unavailable item carries fewer members. |
| `changeRelation(code, relation, { add, create, remove })` | One request with at least one of the three, and no revision. It answers like `related`. A concurrent change rejects with `relation_state_conflict`, and so do a change the cardinality or a required Relation does not allow and a duplicate code. A target code that no record has rejects with `not_found`; a refused target rejects with `validation_failed` and `issues`. A `create` entry takes `fields`, a `code` unless the target Structure generates it, and at most one Relation of the new record in `relations`. |
| `relationOptions(relation, query)` | Reference Relations only. The query takes `search`, `dataSource` (a Data Source of this Structure that targets the Relation's target Structure) and either `instanceCode`, for an existing record, or `parent`, for an Owned child; a new record gives neither. At most 100 items and no paging: `hasMore` says there are others, so narrow the `search`. |

## Files

One call attaches a file to a record: it computes the checksum, requests the upload, transfers the bytes and confirms.

```ts
const result = await orders.upload('ORD-1', 'drawing', file) // a File from an <input type="file">
await orders.upload('ORD-1', 'photos', file, { intent: 'add' })
await orders.upload('ORD-1', 'photos', file, { assetId: photo.assetId, version: photo.version })
await orders.upload('ORD-1', 'drawing', blob, { fileName: 'sketch.png' }) // a Blob needs a name
```

The default intent is `replace`, which suits a single-file Field. **On a multi-file Field, always give `intent: 'add'`, or the `assetId` and `version` of the file to replace.** The kit cannot tell the Fields apart, and the API accepts the request for a plain replace there: confirming it fails with `asset_state_conflict` when the list has files, and on an empty list it saves a single file where a list belongs.

The Field decides which content types and sizes it accepts. The type sent is the `type` of the `File` or `Blob`; an empty one is refused, and the extension of the name must match it.

The call resolves to `{ asset, instanceRevision }`; use that revision for a following `update`. When the transfer or the confirmation fails or is aborted, the kit cancels the upload and rejects with that first failure. A storage host's refusal has the code `request_failed` and its HTTP status. A file that cannot be read rejects with `file_read_failed` before anything is sent.

A browser application that uploads or downloads files needs:

- a secure context, HTTPS or localhost, to compute the checksum of an upload; elsewhere the call rejects with `secure_context_required`;
- the storage host in the `connect-src` of its content security policy;
- storage CORS that accepts the application's origin for `PUT` with the `Content-Type` and `X-Amz-Checksum-Sha256` headers for an upload, and for `GET` for a download.

The bytes are sent without the access token and without cookies. The Installation needs file storage configured.

### Download and remove

A file is addressed by its `assetId`, which the file Field of `get(code)` carries together with its `fileName`.

```ts
const { blob, fileName } = await horizon.download(drawing.assetId)
const name = fileName ?? drawing.fileName

await horizon.deleteFile(drawing.assetId) // one file, of any file Field
await orders.clearFile('ORD-1', 'photos') // every file of a multi-file Field
```

| Call | Notes |
| --- | --- |
| `horizon.download(assetId)` | Resolves to `{ blob, fileName? }`. **On an Installation with file storage the name is normally missing**: keep the `fileName` of the Field value. A deleted file rejects with `asset_unavailable`. A refusal of the storage host has the code `request_failed` and its HTTP status. |
| `horizon.deleteFile(assetId)` | A recoverable delete, which resolves to `{ asset, state, instanceRevision }`. A file with a public address stays readable there. The kit does not purge. |
| `clearFile(code, field)` | **Multi-file Fields only.** On a single-file Field the API rejects with `invalid_input`: use `deleteFile`. Resolves to `{ instanceRevision }`, or to nothing when there was no file to delete. |

The API answers a download with the contents or with a link to the storage host. The kit follows the link without the access token and without cookies, so the storage requirements above apply to downloads too.

## Actions and Process runs

Run the Actions of a record and read the Process Instance they start. The kit does not wait for the run to finish.

```ts
const { items } = await orders.actions('ORD-1') // empty when the record has no Actions
const run = await orders.execute('ORD-1', 'approve', { reason: 'Checked by hand' })
const later = await horizon.getRun(run.id) // the summary: state, progress, error
```

| Call | Notes |
| --- | --- |
| `actions(code)` | The catalog as the API sends it. Entries carry `available` and, when not available, `reason`; a label is text by locale. Entries with `kind: 'humanInteraction'` are Human Interactions: their label is text, `execute` refuses them, and they are answered with [`interaction.respond`](#human-interactions), whose id follows `humanInteraction:` in their `code`. The API gives the same "not found" for an unknown Structure or record with nothing to offer, so a mistyped code can also give an empty list. |
| `execute(code, action, inputs?)` | Starts the Action and resolves with the accepted Process Instance. Without `inputs` it sends an empty object. A refused Action rejects with the API code, such as `unavailable-start` or `missing-action-grant`. When the Process Definition declares active-execution protection, starting one that is already running rejects with `active-execution-conflict`; otherwise it starts another run. A start has no idempotency key: after a failure that leaves the outcome unknown, such as a lost connection, calling again may start a second run. |
| `horizon.getRun(id)` | Reads a Process Instance. An ordinary User gets the summary, without target or inputs. An unknown id and one the User may not read both reject with `process-instance-detail-denied`. |

## Human Interactions

Find what a record is waiting for the signed-in User to answer, for one Process Definition, inspect its choices and answer it:

```ts
const { items } = await orders.pendingInteractions('ORD-1', 'order-approval')
const [request] = items // its presentation, role, round, dueAt and overdue
if (request) {
  const options = await horizon.interaction.choices(request.id)
  await horizon.interaction.respond(request.id, { value: 'approved', comment: 'Checked by hand' })
}
```

> **`pendingInteractions` finds only requests whose Process Definition names that record in its context.** The context is written into the Process Definition and does not follow the record a run was started on. So requests from an ordinary per-record Action, which carry no context or another record's, **are not matched**, and an empty list does not mean that nothing is waiting on the record.

| Call | Notes |
| --- | --- |
| `pendingInteractions(code, processDefinitionCode)` | The signed-in User's own pending requests, as the API sends them, assigned or placed on the record's Action list. It reads all of the User's pending requests, 100 at a time, and then each matching Process Instance once, so its cost grows with them. A failed read rejects; the list is never shortened by one. |
| `horizon.interaction.choices(id, options?)` | Reads `GET /human-interactions/{id}` and returns `[]` immediately for `action`, or follows its request-specific `responseSchema.$ref` to return `properties.value.enum` for `approval` and `review` (including `['done']` when `role === 'revision'`). Enforces same-origin paths and preserves `AbortSignal` and `ApiError`. |
| `horizon.interaction.respond(id, body?, options?)` | Sends `body` as given (default `{}`) to `POST /human-interactions/{id}/responses` and resolves with the updated request. Supports `action` (`{}` or `{ value: 'done', comment? }`), `approval` (`{ value: 'approved' \| 'rejected', comment? }`), `review` (`{ value: 'approved', comment? }`, `{ value: 'revision' \| 'denied', comment }` with nonblank comment enforced by the API, or `{ value: 'done', comment? }` for the `revision` role), and legacy request payloads. Rejects with the API code and `issues`, such as `invalid-human-interaction-input`, `response-deadline-exceeded`, `human-interaction-already-answered`, `human-interaction-cancelled`, `human-interaction-reassigned` or `human-interaction-wrong-responder`. |

The API pages pending requests by position and offers no cursor. When one is answered, cancelled or reassigned while the pages are being read, which takes more than 100 pending requests, another can be missed or listed twice. Read again when the list matters, for example after answering.

## Realtime changes

Subscribe to best-effort runtime change notices while signed in. Your application's own loaders continue to own their views and caches; the kit notifies them when to revalidate:

```ts
const stop = horizon.subscribeToChanges({ structures: ['order'], includeProcessRuns: true }, (event) => {
  if (event.reason === 'connected' || event.reason === 'reconnected' || event.reason === 'focus') {
    void reloadOrders()
    return
  }
  if (event.reason === 'businessDataChanged' || event.reason === 'processRunChanged') {
    void reloadOrders()
  }
})
```

- **Opt-in and shared**: `/events/stream` connects only while signed in and at least one subscriber is active, sharing one authenticated bearer connection (with `Horizon-Workspace` when configured) across all subscribers, and aborts when the last subscriber unsubscribes, on sign-out, or on `horizon.close()`.
- **Filters**: `records` (`[{ structureCode, instanceCode }]`), `structures` (`[structureCode]`), and `includeProcessRuns` (`boolean`). An empty filter `{}` follows all ordinary supported Business Data and metadata publication changes.
- **Reasons and coalescing**: Burst notices coalesce before delivery. Events include `businessDataChanged` (with `changes` and `batches`), `processRunChanged` (with `changes`), `metadataPublished` (with `publicationBatch` and `structures`), `authorizationChanged`, `workspaceChanged`, `connected`, `reconnected`, and `focus` (on visible tab/window focus).
- **Resilience**: Handles fragmented SSE chunks/comments, `401` refresh without a dual-refresh race, `429 Retry-After` delays, bounded jittered backoff, and session/account changes without cross-account leakage.

## Notification inbox

Follow the signed-in User's notification inbox with a shared snapshot and live updates:

```ts
const stopInbox = horizon.subscribeToInbox((snapshot) => {
  // snapshot: { items, unreadCount, waitingCount, overdueCount, error? }
})
```

- **Shared snapshot and coalesced reader**: Performs an initial authenticated `GET /notifications` and shares one `/notifications/stream` connection and one coalesced reader across all inbox subscribers.
- **Recovery and lifecycle**: Refreshes on `inbox-changed`, stream reconnect, and visible tab/window focus; clears the snapshot on sign-out or account change; preserves Core Notification shapes including `humanInteraction`, `target`, `contentUnavailable`, and `profileFeedback`; and exposes fetch or stream failures on `snapshot.error` as `ApiError`.

Manage individual notifications with `horizon.notifications`:

```ts
const page = await horizon.notifications.list({ metadataContext: 'published', limit: 50, offset: 0 })
const notice = await horizon.notifications.get(id, { metadataContext: 'published' })
await horizon.notifications.markRead(id, true, { metadataContext: 'published' })
await horizon.notifications.delete(id, { metadataContext: 'published' })
```

`markRead` and `delete` apply to `process` and `profile-feedback` notifications (`human-interaction` notifications answer `409 notification-not-mutable`). Local mutations automatically trigger a refresh on active inbox and Profile Feedback subscribers.

## Profile Feedback (AI Feedback)

Subscribe to the signed-in User's Published Profile Feedback briefings and report active visits automatically:

```ts
const stopFeedback = horizon.subscribeToProfileFeedback((snapshot) => {
  // snapshot: { items, unreadCount, delivered?, lastVisit?, error? }
})
```

- **Visit trigger**: Calls `POST /profile-feedback/visits` (single-flight) on subscription start, session activation, and visible tab/window focus. You can also call `horizon.notifications.recordProfileFeedbackVisit()` directly.
- **Published inbox stream**: Reads `GET /notifications?metadataContext=published` and opens `/notifications/stream?metadataContext=published`, filtering `items` to `kind === 'profile-feedback'` and setting `delivered` once a briefing delivered by the active visit is loaded.
- **Resilience and lifecycle**: Failed visits do not break the stream or set `snapshot.error`; sign-out and account switches clear the snapshot with no cross-account leakage.

## Try a change before publishing

Point the application's build at a local checkout, for example with Vite aliases. List the subpath first, or the alias of the package takes it too:

```js
alias: {
  'horizon-app-kit/mock': resolve(localKit, 'src/mock/index.ts'),
  'horizon-app-kit': resolve(localKit, 'src/index.ts'),
}
```

Run `npm run check` here.

## Smoke run against an Installation

`npm run check` uses a fake fetch. To confirm that the calls also work against a running Installation, set the variables and run:

```sh
export HORIZON_SMOKE_API_URL=http://localhost:3000
export HORIZON_SMOKE_ORIGIN=http://localhost:5173
export HORIZON_SMOKE_USERNAME=ana
read -rs HORIZON_SMOKE_PASSWORD && export HORIZON_SMOKE_PASSWORD
export HORIZON_SMOKE_STRUCTURE=order
export HORIZON_SMOKE_INSTANCE=ORD-1
export HORIZON_SMOKE_DATA_SOURCE=open-orders
export HORIZON_SMOKE_RELATION=buyer
export HORIZON_SMOKE_ASSET=... # the assetId of a file
export HORIZON_SMOKE_PROCESS_DEFINITION=order-approval
npm run smoke
```

Without any `HORIZON_SMOKE_*` variable the run is skipped. It prints one line per step and stops at the first failure. It starts nothing and prepares nothing: the Installation and its records must already be there.

| Variable | What to prepare |
| --- | --- |
| `API_URL` | The address of the running Installation API. |
| `ORIGIN` | An application origin registered in the Installation. The run sends it as the `Origin` header, as a browser would. |
| `USERNAME`, `PASSWORD` | A User who signs in with a local password and no Multi-Factor Authentication, and may use that application. Never commit them. |
| `STRUCTURE`, `INSTANCE` | A Primary Structure and the code of one of its records, which the User may read. |
| `DATA_SOURCE` | Optional. A Data Source of the Structure that needs no filter. |
| `RELATION` | Optional. A reference Relation of the Structure; its records and its options are read. |
| `ASSET` | Optional. The `assetId` of a file, not empty, which the User may download. |
| `PROCESS_DEFINITION` | Optional. A Process Definition with a pending Human Interaction for the User whose context names the `INSTANCE` record ([see above](#human-interactions)). The step fails when it finds none. |

Each name starts with `HORIZON_SMOKE_`. The first four rows are required once any variable is set; a step without its optional variable is reported as skipped.

### Writes

By default the run changes no Business Data and no file; it only signs in, reads and signs out. Writes are enabled for an API on your own machine (`localhost`, `127.x.x.x` or `[::1]`) and refused for any other address before anything is called. The check reads the address only: do not point it at a local proxy that forwards elsewhere. A local API may still store files in remote storage.

| Variable | Value |
| --- | --- |
| `WRITES` | `1` |
| `CREATE` | The new record as JSON, for example `{"fields":{"title":"Smoke chair"}}`. Use a Structure that generates codes, so that the run can be repeated. |
| `UPDATE` | The Fields to change on it, as JSON, for example `{"title":"Smoke table"}`. |
| `FILE_FIELD` | Optional. A single-file Field that accepts a `.txt` file of type `text/plain`. |
| `ACCOUNT` | Optional. `1` also saves the User's own name unchanged, then sets, reads and removes an avatar. The User must have none. The password is not changed. |

The run creates a record of the `STRUCTURE`, updates it, uploads, downloads and deletes a file when `FILE_FIELD` is set, and deletes the record. It changes no record that you prepared, and of the User's own account only what `ACCOUNT` says. When it cannot delete its record, it names it. The platform may keep what was deleted. `changeRelation`, `clearFile`, `execute` and `interaction.respond` are not run.

## What belongs here

The kit owns what every external application shares: the sign-in and session, realtime change and inbox streams, and the protocol of Business Data (records, Data Source queries, Relations, files, Actions and Human Interactions). It reads no Metadata and holds no business rules. An application provides its branding, its settings, its codes and its business screens, and for the [mock](#mock-installation) its invented data and rules.

## Release

The kit changes rarely, so a maintainer publishes it by hand. No token is stored anywhere.

1. Add the change to `CHANGELOG.md` and raise `version` in `package.json`, the only place the version is written. Run `npm install` so the lock file follows, run `npm run types:generate` if `src/` declarations changed, then run `npm run check`.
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
