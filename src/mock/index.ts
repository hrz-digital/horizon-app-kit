import * as account from './account'
import * as data from './data'
import * as files from './files'
import * as runs from './runs'
import { MockError, createStore, contextOf, notFound, now, type State } from './store'
import type { MockDefinition, MockInstallation, MockUser } from './types'

export { MockError } from './store'
export type * from './types'

/**
 * The address of every mock Installation. `.invalid` never resolves, and the name marks a build
 * that contains the mock: search a production build for `horizon-mock-installation`.
 */
const apiUrl = 'https://horizon-mock-installation.invalid'

type Handler = (request: data.Request, ...segments: string[]) => unknown

/**
 * A stand-in for an Installation, in the browser, for developing and approving screens. The
 * application's code stays as it is against a real one:
 * `createHorizonClient(createMockInstallation(definition).client)`.
 *
 * It ignores Workspaces and Data Scopes, and its rules are only the ones the definition gives:
 * it proves nothing about authorization. Load it only in a demonstration build.
 */
export function createMockInstallation(definition: MockDefinition): MockInstallation {
  const store = createStore(definition)
  const pending = new Map<string, files.PendingUpload>()
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const inboxStreams = new Set<ReadableStreamDefaultController<Uint8Array>>()

  const announce = (changes: State['changes']) => {
    if (!changes.length) return
    const text = `event: businessDataChanged\ndata: ${JSON.stringify({ mutationId: String(Date.now()), changes })}\n\n`
    for (const stream of streams) stream.enqueue(new TextEncoder().encode(text))
  }
  const announceInbox = () => {
    const text = 'event: inbox-changed\ndata: {"kind":"invalidated"}\n\n'
    for (const stream of inboxStreams) stream.enqueue(new TextEncoder().encode(text))
  }
  // A change made in another tab reaches this one through browser storage.
  globalThis.window?.addEventListener?.('storage', (event) => {
    if (event.key !== store.key) return
    if (event.newValue) announce(store.load().changes)
    // Another tab reset the data: this one starts over too, signed out.
    else globalThis.location.reload()
  })

  /** An event stream that stays open until the client leaves. */
  function stream(signal: AbortSignal | null | undefined, target: Set<ReadableStreamDefaultController<Uint8Array>>) {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const leave = () => void target.delete(controller)
    const body = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value
        target.add(controller)
      },
      cancel: leave,
    })
    signal?.addEventListener('abort', leave, { once: true })
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
  }

  const json = (body: unknown, status = 200) =>
    body === undefined
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  const session = (user: MockUser) => ({
    accessToken: `mock:${user.code}`,
    tokenType: 'Bearer',
    expiresIn: 900,
    identity: { type: 'user', code: user.code },
  })

  const userBy = (code: string | undefined) => definition.users.find((user) => user.code === code)
  const unauthorized = () => new MockError('authentication_required', 'Sign in again.', 401)

  /** Calls anyone may make. */
  async function open(route: string, state: State, body: Record<string, any>): Promise<Response | undefined> {
    if (route === 'GET /auth/config') {
      return json({
        installation: { label: 'Demonstration' },
        userMethods: ['password'],
        passwordSetup: { available: false },
        defaultLocale: 'EN',
        availableLocales: ['EN', 'PT', 'ES'],
      })
    }
    if (route === 'POST /auth/login') {
      const user = definition.users.find((candidate) => candidate.username === body.username)
      if (!user || !(await account.passwordMatches(user, state.accounts?.[user.code], body.password))) throw new MockError('authentication_failed', 'Invalid credentials.', 401)
      const latest = store.load()
      latest.session = user.code
      store.save(latest)
      return json(session(user))
    }
    if (route === 'POST /auth/refresh') {
      const user = userBy(state.session)
      if (!user) throw unauthorized()
      return json(session(user))
    }
    if (route === 'POST /auth/logout') {
      delete state.session
      store.save(state)
      return json(undefined)
    }
    if (route === 'POST /auth/password-setup' || route === 'PUT /auth/password-setup') return json(undefined)
    return undefined
  }

  const notificationsFor = (state: State, context: data.Request['context']): Array<Record<string, unknown> & { readAt: string | null }> => {
    const overrides = state.notificationState ?? {}
    return (definition.notifications?.(context) ?? [])
      .filter((item) => {
        const id = typeof item.id === 'string' ? item.id : ''
        return !id || overrides[id]?.deleted !== true
      })
      .map((item) => {
        const id = typeof item.id === 'string' ? item.id : ''
        const override = id ? overrides[id] : undefined
        const readAt = override && 'readAt' in override ? override.readAt ?? null : item.readAt
        return { ...item, readAt: item.kind === 'human-interaction' ? null : readAt }
      })
  }

  const findNotification = (state: State, context: data.Request['context'], id: string) => {
    const found = notificationsFor(state, context).find((item) => item.id === id)
    if (!found) throw new MockError('notification-not-found', 'Notification is unavailable.', 404)
    return found
  }

  const routes: [method: string, path: string, handler: Handler][] = [
    ['GET', '/users/*', account.readUser],
    ['PATCH', '/users/*', account.updateUser],
    ['GET', '/business/instances/*', data.list],
    ['POST', '/business/instances/*', data.create],
    ['GET', '/business/instances/*/*', data.read],
    ['PATCH', '/business/instances/*/*', data.update],
    ['DELETE', '/business/instances/*/*', data.remove],
    ['GET', '/business/instances/*/*/relations/*', data.related],
    ['PATCH', '/business/instances/*/*/relations/*', data.changeRelation],
    ['POST', '/business/structures/*/relations/*/options', data.options],
    ['POST', '/business/structures/*/datasources/*/query', data.query],
    ['POST', '/business/instances/*/*/assets/*/uploads', (request, structure, code, field) =>
      files.requestUpload(request, pending, structure!, code!, field!)],
    ['DELETE', '/business/instances/*/*/assets/*', files.clearFile],
    ['POST', '/business/asset-uploads/*/complete', (request, id) => files.complete(request, pending, id!)],
    ['DELETE', '/business/asset-uploads/*', (_, id) => void pending.delete(id!)],
    ['GET', '/business/assets/*/download', files.download],
    ['DELETE', '/business/assets/*', files.deleteFile],
    ['GET', '/business/instances/*/*/actions', runs.actions],
    ['POST', '/business/instances/*/*/actions/*', runs.execute],
    ['GET', '/process-instances/*', runs.readRun],
    ['GET', '/human-interactions', runs.interactions],
    ['GET', '/human-interactions/*', runs.readInteraction],
    ['POST', '/human-interactions/*/responses', runs.respond],
    ['GET', '/discovery/contracts/schemas/*', (_, name) => runs.schema(name!.replace('mock-', ''))],
    // A demonstration has no Workspaces, so an application's Workspace menu stays empty.
    ['GET', '/workspaces', () => ({ items: [] })],
    ['GET', '/users/*/metadata-context', () => ({ type: 'published' })],
    ['GET', '/notifications', ({ state, context, query }) => {
      const all = notificationsFor(state, context)
      const rawLimit = Number(query.get('limit'))
      const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 50
      const rawOffset = Number(query.get('offset'))
      const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0
      const items = all.slice(offset, offset + limit)
      const unreadCount = all.filter((item) => item.kind !== 'human-interaction' && !item.readAt).length
      return { items, unreadCount, waitingCount: 0, overdueCount: 0 }
    }],
    ['GET', '/notifications/*', ({ state, context }, id) => findNotification(state, context, id!)],
    ['PATCH', '/notifications/*', ({ state, context, body }, id) => {
      if (typeof body.read !== 'boolean') {
        throw new MockError('invalid-notification-state', 'A read boolean is required.', 400)
      }
      const item = findNotification(state, context, id!)
      if (item.kind === 'human-interaction') {
        throw new MockError(
          'notification-not-mutable',
          'A Human Interaction notification has no read state and cannot be deleted. Answer the request instead.',
          409,
        )
      }
      const readAt = body.read ? now() : null
      state.notificationState ??= {}
      state.notificationState[id!] = { ...state.notificationState[id!], readAt }
      announceInbox()
      return { ...item, readAt }
    }],
    ['DELETE', '/notifications/*', ({ state, context }, id) => {
      const item = findNotification(state, context, id!)
      if (item.kind === 'human-interaction') {
        throw new MockError(
          'notification-not-mutable',
          'A Human Interaction notification has no read state and cannot be deleted. Answer the request instead.',
          409,
        )
      }
      state.notificationState ??= {}
      state.notificationState[id!] = { ...state.notificationState[id!], deleted: true }
      announceInbox()
      return new Response(null, { status: 204 })
    }],
    ['POST', '/profile-feedback/visits', ({ state, context }) => {
      if (definition.profileFeedbackVisit) {
        const result = definition.profileFeedbackVisit(context)
        if (result.outcome === 'delivered' || result.outcome === 'follow-up-delivered') announceInbox()
        return result
      }
      const existing = notificationsFor(state, context).find((item) => item.kind === 'profile-feedback' && typeof item.id === 'string')
      if (existing) {
        const id = existing.id as string
        return {
          outcome: 'already-delivered',
          localDate: now().slice(0, 10),
          notification: { id, links: { read: { method: 'GET', href: `/notifications/${id}` } } },
        }
      }
      return { outcome: 'ineligible' }
    }],
  ]

  function find(method: string, path: string) {
    const segments = path.split('/')
    for (const [expected, pattern, handler] of routes) {
      const parts = pattern.split('/')
      if (expected !== method || parts.length !== segments.length) continue
      if (!parts.every((part, index) => part === '*' || part === segments[index])) continue
      return { handler, values: segments.filter((_, index) => parts[index] === '*').map(decodeURIComponent) }
    }
    return undefined
  }

  const answer: typeof fetch = async (input, init = {}) => {
    init.signal?.throwIfAborted()
    const target = new URL(String(input))
    if (target.origin !== apiUrl) throw new TypeError(`The mock answers only ${apiUrl}.`)
    const method = init.method ?? 'GET'
    const headers = new Headers(init.headers)
    const route = `${method} ${target.pathname}`
    try {
      if (method === 'PUT' && target.pathname.startsWith('/mock-storage/')) {
        files.store(pending, target.pathname.slice('/mock-storage/'.length), init.body as ArrayBuffer)
        return new Response(null)
      }
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : {}
      const state = store.load()
      const opened = await open(route, state, body)
      if (opened) return opened

      const user = userBy(headers.get('Authorization')?.replace('Bearer mock:', ''))
      if (!user) throw unauthorized()
      if (route === 'GET /events/stream') return stream(init.signal, streams)
      if (route === 'GET /notifications/stream') return stream(init.signal, inboxStreams)

      const authentication = method === 'PUT' && /^\/users\/([^/]+)\/authentication$/.exec(target.pathname)
      if (authentication && decodeURIComponent(authentication[1]!) === user.code) {
        // Apart from the routes, because a digest takes a moment and the data must be read after it.
        const password = await account.newPassword(user, state.accounts?.[user.code], body)
        const latest = store.load()
        account.changeAccount({ definition, state: latest, context: contextOf(definition, latest, user), query: target.searchParams, body: {}, headers }, { password })
        // As the API does, every session of the User ends.
        delete latest.session
        store.save(latest)
        return json({})
      }

      const found = find(method, target.pathname)
      if (!found) throw new MockError('not_found', `The mock does not answer ${route}.`, 404)
      state.changes = []
      const request = { definition, state, context: contextOf(definition, state, user), query: target.searchParams, body, headers }
      const result = found.handler(request, ...found.values)
      // Saved only when the whole request succeeded, so a refused change leaves nothing behind.
      if (method !== 'GET') store.save(state)
      announce(state.changes)
      return result instanceof Response ? result : json(result)
    } catch (error) {
      if (!(error instanceof MockError)) throw error
      return json({ error: { code: error.code, message: error.message, issues: error.issues } }, error.status)
    }
  }

  return { client: { apiUrl, fetch: answer }, users: definition.users, reset: store.reset }
}
