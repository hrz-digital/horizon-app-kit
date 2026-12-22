import { accountOperations, toUser, type AccountOperations, type UserAnswer } from './account'
import type { Api, Transfer } from './api'
import { processOperations, type ProcessOperations } from './actions'
import { assetOperations, type AssetOperations } from './files'
import { ApiError, apiError, rejection, unreachable } from './errors'
import {
  createInboxSubscription,
  createProfileFeedbackSubscription,
  notificationOperations,
  type InboxListener,
  type NotificationOperations,
  type ProfileFeedbackListener,
} from './inbox'
import { interactionOperations, type InteractionOperations } from './interactions'
import { apiPath } from './path'
import { createChangesSubscription, type ChangeFilter, type ChangeListener } from './realtime'
import type { StreamSessionOptions } from './stream'
import { structureHandle, type StructureHandle } from './structure'
import { workspaceOperations, type WorkspaceOperations } from './workspaces'

/** The signed-in User. */
export interface HorizonUser {
  code: string
  name: string
  email: string
  locale?: string
  timezone?: string
  /** The Test User flag from the User's Fields. */
  testUser?: boolean
  /** Whether this User has a local password to change: `false` for one who signs in with Google or Microsoft. */
  hasLocalPassword: boolean
  /** The Authorization Profile that grants this User's access, when there is one. */
  profile?: { code: string; label: Record<string, string> }
}

/** What a sign-in page may read before anyone is signed in. */
export interface LoginConfig {
  installation: { label: string; customerLabel?: string }
  userMethods: string[]
  passwordSetup: { available: boolean }
  defaultLocale: string
  availableLocales: string[]
}

/** Per-request options for low-level `Api` calls (`get`, `post`, `put`, `patch`, `delete`). */
export interface RequestOptions {
  /** Cancels the request when aborted; rejects with the signal's reason. */
  signal?: AbortSignal
  /** The ETag or revision the change is based on. */
  ifMatch?: string
}

/** Configuration for `createHorizonClient`. */
export interface HorizonClientOptions {
  /** The HTTPS origin of the Installation API. */
  apiUrl: string
  /** The code of the Workspace to preview on Installation API requests. */
  workspace?: string
  /** Replaces the global fetch, for tests. */
  fetch?: typeof fetch
}

const unreadable = (response: Response) => new ApiError(response.status, 'invalid_response', 'The answer of the server could not be read.')

async function json<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T
  } catch {
    throw unreadable(response)
  }
}

/**
 * A client of one Installation API for a browser application. Keeps the access token in memory,
 * shares session state across tabs, and provides Structure, Process, Interaction, Asset, realtime, and inbox APIs.
 */
export interface HorizonClient extends Api, ProcessOperations, AssetOperations {
  /** The operations on the Business Instances of one Structure. `F` optionally describes its Fields. */
  structure<F extends object = Record<string, unknown>>(code: string): StructureHandle<F>
  /** The operations on Human Interactions by id. */
  interaction: InteractionOperations
  /** The operations on the signed-in User's notifications and Profile Feedback visits. */
  notifications: NotificationOperations
  /** The signed-in User's own preferences, password and avatar. */
  account: AccountOperations
  /** The Workspaces the signed-in User can test in, and the selected one. */
  workspaces: WorkspaceOperations
  /** The signed-in User, if any. */
  readonly user: HorizonUser | undefined
  /** Calls the listener whenever the User signs in or out, here or in another tab. Returns a function that stops it. */
  onUserChange(listener: (user: HorizonUser | undefined) => void): () => void
  /** Reads the sign-in capabilities and locales configured for the Installation before signing in. */
  loginConfig(): Promise<LoginConfig>
  /** Signs a User in with a local username and password and returns the signed-in User. */
  login(username: string, password: string): Promise<HorizonUser>
  /** Subscribes to best-effort runtime change notices over a shared authenticated `/events/stream` SSE connection. */
  subscribeToChanges(filter: ChangeFilter, listener: ChangeListener): () => void
  /** Subscribes to the signed-in User's notification inbox over a shared snapshot and `/notifications/stream` SSE connection. */
  subscribeToInbox(listener: InboxListener): () => void
  /** Subscribes to the signed-in User's Profile Feedback briefings over the Published inbox stream and reports active visits. */
  subscribeToProfileFeedback(listener: ProfileFeedbackListener): () => void
  /** Resumes the session after a reload using the refresh cookie. Resolves `false` when nobody is signed in. */
  restore(): Promise<boolean>
  /** Signs the current User out across tabs and ends active streams. */
  logout(): Promise<void>
  /** Asks for a first access or password reset link. The API answers the same for any address. */
  requestPasswordLink(email: string): Promise<void>
  /** Sets the password with the token of an emailed link. It does not sign the User in. */
  setPassword(setupToken: string, password: string): Promise<void>
  /** Stops active realtime and inbox streams, user change listeners, and the cross-tab channel. */
  close(): void
}

/**
 * A client of one Installation API for a browser application. The access token stays in
 * memory; the session survives a reload through the refresh cookie the API sets for the
 * application's registered origin. Create one client per application.
 */
export function createHorizonClient(options: HorizonClientOptions): HorizonClient {
  const base = new URL(options.apiUrl)
  const workspace = options.workspace?.trim()
  const send: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init))
  const sessionName = `horizon-session:${base.origin}`

  let token: string | undefined
  let user: HorizonUser | undefined
  // Advances whenever a sign-in, sign-out or loss of the session begins, so replies from earlier work are ignored.
  let generation = 0
  let closed = false
  let renewal: Promise<boolean> | undefined
  let restoration: Promise<boolean> | undefined
  const listeners = new Set<(user: HorizonUser | undefined) => void>()
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(sessionName) : undefined

  const streamSession: StreamSessionOptions = {
    connect: (path, signal) => raw(path, { headers: { Accept: 'text/event-stream' }, signal }, token),
    renew: () => renew(),
    isAuthenticated: () => token !== undefined,
    getToken: () => token,
    getGeneration: () => generation,
  }

  const changes = createChangesSubscription(streamSession)

  const inbox = createInboxSubscription({
    ...streamSession,
    fetchInbox: () => api.get('/notifications'),
  })

  const profileFeedback = createProfileFeedbackSubscription({
    ...streamSession,
    fetchInbox: () => api.get('/notifications?metadataContext=published'),
    recordVisit: () => notifications.recordProfileFeedbackVisit(),
  })

  const workspaceListeners = new Set<() => void>()
  const notifyWorkspace = () => workspaceListeners.forEach((listener) => listener())

  const notify = () => listeners.forEach((listener) => listener(user))

  function address(path: string): URL {
    const target = new URL(path, base)
    // The token must never leave for another host, whatever the path says.
    if (!path.startsWith('/') || target.origin !== base.origin) throw new Error(`not an API path: ${path}`)
    return target
  }

  async function deliver(target: URL, init: RequestInit): Promise<Response> {
    try {
      return await send(target, init)
    } catch (cause) {
      throw rejection(cause, init.signal, unreachable())
    }
  }

  /** The one way out to another host, for file bytes. It is never given the token and omits cookies. */
  const transfer: Transfer = async (href, init) => deliver(new URL(href, base), { ...init, credentials: 'omit' })

  async function raw(path: string, init: RequestInit = {}, accessToken?: string): Promise<Response> {
    const headers = new Headers(init.headers)
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    if (workspace) headers.set('Horizon-Workspace', workspace)
    return deliver(address(path), { ...init, headers, credentials: 'include' })
  }

  async function fetchUser(code: string, accessToken: string): Promise<HorizonUser> {
    const response = await raw(apiPath`/users/${code}`, {}, accessToken)
    if (!response.ok) throw await apiError(response)
    return toUser(await json<UserAnswer>(response))
  }

  /** Installs a session unless a newer sign-in or sign-out began meanwhile. */
  async function accept(body: unknown, attempt: number, freshLogin = false): Promise<boolean> {
    const session = body as { accessToken?: unknown; identity?: { type?: unknown; code?: unknown } }
    if (typeof session?.accessToken !== 'string' || session.identity?.type !== 'user' || typeof session.identity.code !== 'string') {
      throw new ApiError(200, 'invalid_session', 'The server answered with an invalid session.')
    }
    if (attempt !== generation) return false
    const profile = await fetchUser(session.identity.code, session.accessToken)
    if (attempt !== generation) return false
    const previousCode = user?.code
    token = session.accessToken
    user = profile
    notify()
    changes.onSessionActive(freshLogin || (previousCode !== undefined && previousCode !== profile.code))
    inbox.onSessionActive(freshLogin || (previousCode !== undefined && previousCode !== profile.code))
    profileFeedback.onSessionActive(freshLogin || (previousCode !== undefined && previousCode !== profile.code))
    return true
  }

  function invalidate() {
    generation += 1
    renewal = undefined
    changes.onSessionEnded()
    inbox.onSessionEnded()
    profileFeedback.onSessionEnded()
  }

  function clear() {
    invalidate()
    const signedIn = user !== undefined
    token = undefined
    user = undefined
    restoration = undefined
    if (signedIn) notify()
  }

  /** Exchanges the refresh cookie for a new session. Tabs take turns, because each use rotates the cookie. */
  function renew(): Promise<boolean> {
    if (renewal) return renewal
    const attempt = generation
    const run = async () => {
      if (attempt !== generation) return false
      const response = await raw('/auth/refresh', { method: 'POST' })
      if (!response.ok) throw await apiError(response)
      return accept(await response.json(), attempt)
    }
    const locks = globalThis.navigator?.locks
    const work = (async () => {
      try {
        return locks ? await locks.request(sessionName, run) : await run()
      } catch {
        if (attempt === generation) clear()
        return false
      }
    })()
    renewal = work
    void work.finally(() => {
      if (renewal === work) renewal = undefined
    })
    return work
  }

  if (channel) {
    channel.onmessage = (event: MessageEvent) => {
      if (event.data === 'logout') clear()
      if (event.data === 'login' && !token) void renew()
      if (event.data === 'workspace') notifyWorkspace()
    }
  }

  /**
   * An authenticated call that returns the Response, for downloads or response headers. An
   * expired access token is renewed once. Use `get`, `post` and the others for JSON.
   */
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const attempt = generation
    const response = await raw(path, init, token)
    if (response.status !== 401 || !token || attempt !== generation) return response
    if (!(await renew())) return response
    return raw(path, init, token)
  }

  async function call<T>(method: string, path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
    const asIs = body === undefined || body instanceof FormData || body instanceof Blob
    const response = await request(path, {
      method,
      body: asIs ? (body as BodyInit | undefined) : JSON.stringify(body),
      headers: options.ifMatch ? { 'If-Match': options.ifMatch } : undefined,
      signal: options.signal,
    })
    try {
      if (!response.ok) throw await apiError(response)
      const text = await response.text()
      return (text ? JSON.parse(text) : undefined) as T
    } catch (cause) {
      throw rejection(cause, options.signal, unreadable(response))
    }
  }

  async function publicCall(path: string, init: RequestInit): Promise<Response> {
    const response = await raw(path, init)
    if (!response.ok) throw await apiError(response)
    return response
  }

  const api: Api = {
    get: <T = unknown>(path: string, options?: RequestOptions) => call<T>('GET', path, undefined, options),
    post: <T = unknown>(path: string, body?: unknown, options?: RequestOptions) => call<T>('POST', path, body, options),
    put: <T = unknown>(path: string, body?: unknown, options?: RequestOptions) => call<T>('PUT', path, body, options),
    patch: <T = unknown>(path: string, body?: unknown, options?: RequestOptions) => call<T>('PATCH', path, body, options),
    delete: <T = unknown>(path: string, options?: RequestOptions) => call<T>('DELETE', path, undefined, options),
    request,
  }

  const notifications = notificationOperations(api, () => {
    inbox.refresh()
    profileFeedback.refresh()
  })

  async function logout(): Promise<void> {
    invalidate()
    try {
      await raw('/auth/logout', { method: 'POST' })
    } finally {
      clear()
      channel?.postMessage('logout')
    }
  }

  const account = accountOperations(api, transfer, {
    user: () => user,
    generation: () => generation,
    update(next, attempt) {
      if (attempt !== generation || user?.code !== next.code) return
      user = next
      notify()
    },
    async end(code) {
      // The session may already be gone, noticed by another call: the other tabs are still told.
      if (user && user.code !== code) return
      // Ending it is done here even when the server cannot be reached.
      await logout().catch(() => {})
    },
  })

  return {
    ...api,

    structure: <F extends object = Record<string, unknown>>(code: string): StructureHandle<F> =>
      structureHandle<F>(api, transfer, code, () => user?.testUser === true ? 'test' : undefined),

    ...processOperations(api),

    interaction: interactionOperations(api),

    notifications,

    account,

    ...assetOperations(api, transfer),

    workspaces: workspaceOperations(
      api,
      () => user?.code,
      workspace || undefined,
      () => {
        channel?.postMessage('workspace')
        notifyWorkspace()
      },
      workspaceListeners,
    ),

    get user() {
      return user
    },

    onUserChange(listener: (user: HorizonUser | undefined) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },

    async loginConfig(): Promise<LoginConfig> {
      return json<LoginConfig>(await publicCall('/auth/config', {}))
    },

    async login(username: string, password: string): Promise<HorizonUser> {
      invalidate()
      const attempt = generation
      const response = await publicCall('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
      const body = await json<{ status?: string }>(response)
      if (body.status === 'mfa_required' || body.status === 'mfa_enrollment_required') {
        throw new ApiError(200, 'mfa_not_supported', 'This account needs a second factor, which this application does not support yet.')
      }
      if (!(await accept(body, attempt, true)) || !user) throw new ApiError(0, 'sign_in_superseded', 'Another sign-in or sign-out happened first.')
      channel?.postMessage('login')
      return user
    },

    subscribeToChanges(filter: ChangeFilter, listener: ChangeListener): () => void {
      if (closed) return () => {}
      return changes.subscribe(filter, listener)
    },

    subscribeToInbox(listener: InboxListener): () => void {
      if (closed) return () => {}
      return inbox.subscribe(listener)
    },

    subscribeToProfileFeedback(listener: ProfileFeedbackListener): () => void {
      if (closed) return () => {}
      return profileFeedback.subscribe(listener)
    },

    restore(): Promise<boolean> {
      return (restoration ??= renew())
    },

    logout,

    async requestPasswordLink(email: string): Promise<void> {
      await publicCall('/auth/password-setup', { method: 'POST', body: JSON.stringify({ email }) })
    },

    async setPassword(setupToken: string, password: string): Promise<void> {
      await publicCall('/auth/password-setup', { method: 'PUT', body: JSON.stringify({ token: setupToken, password }) })
    },

    close() {
      closed = true
      changes.close()
      inbox.close()
      profileFeedback.close()
      listeners.clear()
      workspaceListeners.clear()
      channel?.close()
    },
  }
}
