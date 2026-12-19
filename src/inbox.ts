import type { Api, CallOptions } from './api'
import { ApiError } from './errors'
import type { HumanInteractionType } from './interactions'
import { isObject } from './json'
import { apiPath } from './path'
import type { DataScope } from './records'
import type { SseEvent } from './sse'
import { createEventStream, type StreamSessionOptions } from './stream'

/** Kind of notification returned by the Installation inbox API. */
export type NotificationKind = 'process' | 'human-interaction' | 'profile-feedback'

/** HTTP action link attached to a notification or embedded Human Interaction. */
export interface NotificationLink {
  method: string
  href: string
}

/** Business Instance target referenced by a notification. */
export interface NotificationTarget {
  structureCode: string
  instanceCode: string
  structureLabel?: Record<string, string>
  label: string | Record<string, string>
}

/** Embedded Human Interaction state carried by a notification item. */
export interface NotificationHumanInteraction {
  id: string
  type: HumanInteractionType
  state: 'pending' | 'answered' | 'cancelled' | 'reassigned' | (string & {})
  waiting: boolean
  dueAt?: string
  overdue: boolean
  options?: string[]
  respond?: NotificationLink
  answeredAt?: string
  answer?: string
  comment?: string
  responder?: string
  responsibleUsers?: string[]
  [member: string]: unknown
}

/** One feedback contribution inside a `profile-feedback` notification. */
export interface ProfileFeedbackContribution {
  definition: string
  label: Record<string, string>
  text: string
  facts: string[]
  comparedWith?: string
}

/** Provenance metadata for a `profile-feedback` notification. */
export interface ProfileFeedbackProvenance {
  occasion: 'opening' | 'follow-up'
  localDate: string
  definitions: string[]
  greeting: string
  contributions: ProfileFeedbackContribution[]
  failed: Array<{ definition: string; label: Record<string, string> }>
}

/** A Notification item, preserving the shape sent by the Installation API. */
export interface Notification {
  id: string
  kind: NotificationKind
  processInstanceId: string
  operationInstanceId: string
  dataScope: DataScope
  metadataContext: { type: string; workspace?: string }
  subject: string
  htmlBody: string
  createdAt: string
  readAt: string | null
  links?: Record<string, NotificationLink>
  humanInteractionType?: HumanInteractionType
  humanInteraction?: NotificationHumanInteraction
  target?: NotificationTarget
  contentUnavailable?: boolean
  profileFeedback?: ProfileFeedbackProvenance
  [member: string]: unknown
}

/** Options for reading or mutating notifications. */
export interface NotificationCallOptions extends CallOptions {
  /** Explicitly select the Published inbox while previewing a Workspace. */
  metadataContext?: 'published'
}

/** Options for listing a page of notifications. */
export interface NotificationListOptions extends NotificationCallOptions {
  /** Maximum number of items to return (server defaults to 50, max 100). */
  limit?: number
  /** Zero-based offset into the inbox. */
  offset?: number
}

/** One page of the signed-in User's notification inbox and its whole-inbox counts. */
export interface NotificationPage {
  items: Notification[]
  unreadCount: number
  waitingCount: number
  overdueCount: number
}

/** A `profile-feedback` Notification with its provenance metadata guaranteed present. */
export interface ProfileFeedbackNotification extends Notification {
  kind: 'profile-feedback'
  profileFeedback: ProfileFeedbackProvenance
}

/** Outcome of `POST /profile-feedback/visits`. */
export type ProfileFeedbackVisitOutcome =
  | 'delivered'
  | 'follow-up-delivered'
  | 'already-delivered'
  | 'in-progress'
  | 'ineligible'

/** Per-definition outcome reported by a Profile Feedback visit. */
export interface ProfileFeedbackVisitDefinitionResult {
  code: string
  outcome: 'included' | 'empty' | 'failed'
  errorCode?: string
}

/** Reference to the Notification created or found by a Profile Feedback visit. */
export interface ProfileFeedbackVisitNotification {
  id: string
  links: { read: NotificationLink }
}

/** Response returned by `POST /profile-feedback/visits`. */
export interface ProfileFeedbackVisitResult {
  outcome: ProfileFeedbackVisitOutcome
  localDate?: string
  notification?: ProfileFeedbackVisitNotification
  definitions?: ProfileFeedbackVisitDefinitionResult[]
}

/** Shared Profile Feedback snapshot delivered to `subscribeToProfileFeedback` listeners. */
export interface ProfileFeedbackSnapshot {
  items: ProfileFeedbackNotification[]
  unreadCount: number
  /** The Notification delivered by this subscription's own active visit, once loaded from the inbox. */
  delivered?: ProfileFeedbackNotification
  /** Outcome of the latest successful `POST /profile-feedback/visits` call. */
  lastVisit?: ProfileFeedbackVisitResult
  /** Present when the latest inbox fetch or SSE stream encountered an error. */
  error?: ApiError
}

/** Callback invoked immediately with the current `ProfileFeedbackSnapshot` and on subsequent updates. */
export type ProfileFeedbackListener = (snapshot: ProfileFeedbackSnapshot) => void

/** Operations on the signed-in User's notifications and Profile Feedback visits. */
export interface NotificationOperations {
  /** Reads a page of the signed-in User's notification inbox. */
  list(options?: NotificationListOptions): Promise<NotificationPage>
  /** Reads a single notification by id. */
  get(id: string, options?: NotificationCallOptions): Promise<Notification>
  /** Marks a `process` or `profile-feedback` notification read or unread. */
  markRead(id: string, read?: boolean, options?: NotificationCallOptions): Promise<Notification>
  /** Removes a `process` or `profile-feedback` notification from the User's inbox. */
  delete(id: string, options?: NotificationCallOptions): Promise<void>
  /** Reports an active human visit so the Installation can deliver eligible Profile Feedback. */
  recordProfileFeedbackVisit(options?: CallOptions): Promise<ProfileFeedbackVisitResult>
}

/** Shared notification inbox snapshot delivered to `subscribeToInbox` listeners. */
export interface InboxSnapshot {
  items: Notification[]
  unreadCount: number
  waitingCount: number
  overdueCount: number
  /** Present when the latest inbox fetch or SSE stream encountered an error. */
  error?: ApiError
}

/** Callback invoked immediately with the current `InboxSnapshot` and on subsequent updates. */
export type InboxListener = (snapshot: InboxSnapshot) => void

export interface InboxManagerOptions extends StreamSessionOptions {
  fetchInbox: () => Promise<unknown>
}

export interface ProfileFeedbackManagerOptions extends StreamSessionOptions {
  fetchInbox: () => Promise<unknown>
  recordVisit: () => Promise<ProfileFeedbackVisitResult>
}

function notificationQuery(options: NotificationListOptions = {}): string {
  const params = new URLSearchParams()
  if (options.metadataContext) params.set('metadataContext', options.metadataContext)
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  const text = params.toString()
  return text ? `?${text}` : ''
}

function parseInboxPage(raw: unknown): NotificationPage {
  if (!isObject(raw) || !Array.isArray(raw.items) || typeof raw.unreadCount !== 'number') {
    throw new ApiError(200, 'invalid_response', 'The server answered with an invalid notification inbox.')
  }
  return {
    items: raw.items as Notification[],
    unreadCount: raw.unreadCount,
    waitingCount: typeof raw.waitingCount === 'number' ? raw.waitingCount : 0,
    overdueCount: typeof raw.overdueCount === 'number' ? raw.overdueCount : 0,
  }
}

/** Creates `horizon.notifications` bound to the client API and optional local refresh callback. */
export function notificationOperations(api: Api, onMutated?: () => void): NotificationOperations {
  return {
    async list(options: NotificationListOptions = {}): Promise<NotificationPage> {
      const raw = await api.get(`/notifications${notificationQuery(options)}`, { signal: options.signal })
      return parseInboxPage(raw)
    },

    async get(id: string, options: NotificationCallOptions = {}): Promise<Notification> {
      return api.get<Notification>(`${apiPath`/notifications/${id}`}${notificationQuery(options)}`, {
        signal: options.signal,
      })
    },

    async markRead(id: string, read = true, options: NotificationCallOptions = {}): Promise<Notification> {
      const updated = await api.patch<Notification>(
        `${apiPath`/notifications/${id}`}${notificationQuery(options)}`,
        { read },
        { signal: options.signal },
      )
      onMutated?.()
      return updated
    },

    async delete(id: string, options: NotificationCallOptions = {}): Promise<void> {
      await api.delete(`${apiPath`/notifications/${id}`}${notificationQuery(options)}`, {
        signal: options.signal,
      })
      onMutated?.()
    },

    async recordProfileFeedbackVisit(options: CallOptions = {}): Promise<ProfileFeedbackVisitResult> {
      const raw = await api.post('/profile-feedback/visits', undefined, { signal: options.signal })
      if (!isObject(raw) || typeof raw.outcome !== 'string') {
        throw new ApiError(200, 'invalid_response', 'The server answered with an invalid Profile Feedback visit result.')
      }
      return raw as unknown as ProfileFeedbackVisitResult
    },
  }
}

const COALESCE_MS = 50

const emptySnapshot = (): InboxSnapshot => ({ items: [], unreadCount: 0, waitingCount: 0, overdueCount: 0 })

function hasContent(snapshot: InboxSnapshot): boolean {
  return (
    snapshot.items.length > 0 ||
    snapshot.unreadCount !== 0 ||
    snapshot.waitingCount !== 0 ||
    snapshot.overdueCount !== 0 ||
    snapshot.error !== undefined
  )
}

/**
 * Coordinates the single shared inbox snapshot, `/notifications` coalesced reader,
 * and `/notifications/stream` SSE subscription for `horizon.subscribeToInbox`.
 */
export function createInboxSubscription(options: InboxManagerOptions) {
  const listeners = new Set<InboxListener>()
  let snapshot: InboxSnapshot = emptySnapshot()
  let sessionEpoch = 0
  let inFlightRead = false
  let pendingRead = false
  let initialReadDone = false
  let bootstrapRefreshConsumed = false
  let errorSource: 'fetch' | 'stream' | undefined
  let refreshTimer: ReturnType<typeof setTimeout> | undefined

  function clearRefreshTimer() {
    if (refreshTimer !== undefined) {
      clearTimeout(refreshTimer)
      refreshTimer = undefined
    }
  }

  function deliver(listener: InboxListener, value: InboxSnapshot) {
    try {
      listener(value)
    } catch {
      // Keep the shared inbox subscription alive if one listener throws.
    }
  }

  function notifyAll() {
    for (const listener of Array.from(listeners)) {
      if (listeners.has(listener)) deliver(listener, snapshot)
    }
  }

  function resetState(notify: boolean) {
    sessionEpoch += 1
    clearRefreshTimer()
    inFlightRead = false
    pendingRead = false
    initialReadDone = false
    bootstrapRefreshConsumed = false
    errorSource = undefined
    const changed = hasContent(snapshot)
    snapshot = emptySnapshot()
    if (notify && changed) notifyAll()
  }

  async function refreshNow(): Promise<void> {
    if (!options.isAuthenticated() || listeners.size === 0) return
    if (inFlightRead) {
      pendingRead = true
      return
    }
    inFlightRead = true
    pendingRead = false
    const epoch = sessionEpoch
    const authGen = options.getGeneration()
    try {
      const raw = await options.fetchInbox()
      if (epoch !== sessionEpoch || authGen !== options.getGeneration() || listeners.size === 0 || !options.isAuthenticated()) {
        return
      }
      const parsed = parseInboxPage(raw)
      initialReadDone = true
      errorSource = undefined
      snapshot = parsed
      notifyAll()
    } catch (cause) {
      if (epoch !== sessionEpoch || authGen !== options.getGeneration() || listeners.size === 0 || !options.isAuthenticated()) {
        return
      }
      const error = cause instanceof ApiError ? cause : new ApiError(0, 'invalid_response', 'The notification inbox could not be read.')
      errorSource = 'fetch'
      snapshot = { ...snapshot, error }
      notifyAll()
    } finally {
      inFlightRead = false
      if (pendingRead && epoch === sessionEpoch && authGen === options.getGeneration() && listeners.size > 0 && options.isAuthenticated()) {
        pendingRead = false
        void refreshNow()
      }
    }
  }

  function scheduleRefresh() {
    if (!options.isAuthenticated() || listeners.size === 0) return
    if (refreshTimer !== undefined) return
    const epoch = sessionEpoch
    const authGen = options.getGeneration()
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      if (epoch !== sessionEpoch || authGen !== options.getGeneration()) return
      void refreshNow()
    }, COALESCE_MS)
  }

  function handleSseEvent(sse: SseEvent) {
    let payload: unknown
    try {
      payload = sse.data ? JSON.parse(sse.data) : {}
    } catch {
      return
    }
    if (!isObject(payload)) return

    if (sse.event === 'inbox-refresh') {
      if (!bootstrapRefreshConsumed && (inFlightRead || initialReadDone)) {
        bootstrapRefreshConsumed = true
        return
      }
      bootstrapRefreshConsumed = true
      scheduleRefresh()
    } else if (sse.event === 'inbox-changed') {
      scheduleRefresh()
    }
  }

  const stream = createEventStream({
    path: '/notifications/stream',
    connect: options.connect,
    renew: options.renew,
    isAuthenticated: options.isAuthenticated,
    getToken: options.getToken,
    getGeneration: options.getGeneration,
    onOpen(isReconnect) {
      if (errorSource === 'stream' && snapshot.error) {
        errorSource = undefined
        const { error: _, ...clean } = snapshot
        snapshot = clean
        notifyAll()
      }
      if (isReconnect) {
        bootstrapRefreshConsumed = true
        scheduleRefresh()
      }
    },
    onEvent: handleSseEvent,
    onError(error) {
      errorSource = 'stream'
      snapshot = { ...snapshot, error }
      notifyAll()
    },
    onFocus() {
      scheduleRefresh()
    },
  })

  function startIfReady() {
    if (listeners.size === 0 || !options.isAuthenticated()) return
    if (!initialReadDone && !inFlightRead) void refreshNow()
    stream.start()
  }

  return {
    subscribe(listener: InboxListener): () => void {
      const wasEmpty = listeners.size === 0
      listeners.add(listener)
      deliver(listener, snapshot)
      if (wasEmpty) startIfReady()
      return () => {
        if (!listeners.delete(listener)) return
        if (listeners.size === 0) {
          stream.stop()
          resetState(false)
        }
      }
    },

    refresh() {
      scheduleRefresh()
    },

    onSessionEnded() {
      stream.stop()
      resetState(true)
    },

    onSessionActive(accountChanged: boolean) {
      if (listeners.size === 0) {
        if (accountChanged) resetState(false)
        return
      }
      if (accountChanged) {
        stream.stop()
        resetState(true)
      }
      startIfReady()
    },

    close() {
      stream.stop()
      listeners.clear()
      resetState(false)
    },
  }
}

const emptyProfileFeedbackSnapshot = (): ProfileFeedbackSnapshot => ({ items: [], unreadCount: 0 })

function hasProfileFeedbackContent(snapshot: ProfileFeedbackSnapshot): boolean {
  return (
    snapshot.items.length > 0 ||
    snapshot.unreadCount !== 0 ||
    snapshot.delivered !== undefined ||
    snapshot.lastVisit !== undefined ||
    snapshot.error !== undefined
  )
}

/**
 * Coordinates the shared Profile Feedback snapshot, `POST /profile-feedback/visits`
 * trigger, Published `/notifications?metadataContext=published` reader, and
 * `/notifications/stream?metadataContext=published` SSE subscription.
 */
export function createProfileFeedbackSubscription(options: ProfileFeedbackManagerOptions) {
  const listeners = new Set<ProfileFeedbackListener>()
  let snapshot: ProfileFeedbackSnapshot = emptyProfileFeedbackSnapshot()
  let sessionEpoch = 0
  let inFlightRead = false
  let pendingRead = false
  let initialReadDone = false
  let bootstrapRefreshConsumed = false
  let visiting = false
  let deliveredId: string | undefined
  let lastVisit: ProfileFeedbackVisitResult | undefined
  let errorSource: 'fetch' | 'stream' | undefined
  let refreshTimer: ReturnType<typeof setTimeout> | undefined

  function clearRefreshTimer() {
    if (refreshTimer !== undefined) {
      clearTimeout(refreshTimer)
      refreshTimer = undefined
    }
  }

  function deliver(listener: ProfileFeedbackListener, value: ProfileFeedbackSnapshot) {
    try {
      listener(value)
    } catch {
      // Keep the shared Profile Feedback subscription alive if one listener throws.
    }
  }

  function notifyAll() {
    for (const listener of Array.from(listeners)) {
      if (listeners.has(listener)) deliver(listener, snapshot)
    }
  }

  function resetState(notify: boolean) {
    sessionEpoch += 1
    clearRefreshTimer()
    inFlightRead = false
    pendingRead = false
    initialReadDone = false
    bootstrapRefreshConsumed = false
    visiting = false
    deliveredId = undefined
    lastVisit = undefined
    errorSource = undefined
    const changed = hasProfileFeedbackContent(snapshot)
    snapshot = emptyProfileFeedbackSnapshot()
    if (notify && changed) notifyAll()
  }

  function buildSnapshot(items: ProfileFeedbackNotification[], error?: ApiError): ProfileFeedbackSnapshot {
    const delivered = deliveredId ? items.find((item) => item.id === deliveredId) : undefined
    const next: ProfileFeedbackSnapshot = {
      items,
      unreadCount: items.filter((item) => item.readAt === null).length,
    }
    if (delivered) next.delivered = delivered
    if (lastVisit) next.lastVisit = lastVisit
    if (error) next.error = error
    return next
  }

  async function refreshNow(): Promise<void> {
    if (!options.isAuthenticated() || listeners.size === 0) return
    if (inFlightRead) {
      pendingRead = true
      return
    }
    inFlightRead = true
    pendingRead = false
    const epoch = sessionEpoch
    const authGen = options.getGeneration()
    try {
      const raw = await options.fetchInbox()
      if (epoch !== sessionEpoch || authGen !== options.getGeneration() || listeners.size === 0 || !options.isAuthenticated()) {
        return
      }
      const parsed = parseInboxPage(raw)
      const items = parsed.items.filter((item): item is ProfileFeedbackNotification => item.kind === 'profile-feedback')
      initialReadDone = true
      errorSource = undefined
      snapshot = buildSnapshot(items)
      notifyAll()
    } catch (cause) {
      if (epoch !== sessionEpoch || authGen !== options.getGeneration() || listeners.size === 0 || !options.isAuthenticated()) {
        return
      }
      const error = cause instanceof ApiError ? cause : new ApiError(0, 'invalid_response', 'The notification inbox could not be read.')
      errorSource = 'fetch'
      snapshot = { ...snapshot, error }
      notifyAll()
    } finally {
      inFlightRead = false
      if (pendingRead && epoch === sessionEpoch && authGen === options.getGeneration() && listeners.size > 0 && options.isAuthenticated()) {
        pendingRead = false
        void refreshNow()
      }
    }
  }

  async function reportVisit(): Promise<void> {
    if (visiting || !options.isAuthenticated() || listeners.size === 0) return
    visiting = true
    const epoch = sessionEpoch
    const authGen = options.getGeneration()
    try {
      const result = await options.recordVisit()
      if (epoch !== sessionEpoch || authGen !== options.getGeneration() || listeners.size === 0 || !options.isAuthenticated()) {
        return
      }
      lastVisit = result
      const deliveredNow =
        (result.outcome === 'delivered' || result.outcome === 'follow-up-delivered') &&
        typeof result.notification?.id === 'string' &&
        result.notification.id.length > 0
      if (deliveredNow) {
        deliveredId = result.notification!.id
      }
      snapshot = buildSnapshot(snapshot.items, snapshot.error)
      notifyAll()
      if (deliveredNow) void refreshNow()
    } catch {
      // A failed visit changes nothing: inbox history and the SSE stream keep working.
    } finally {
      if (epoch === sessionEpoch) visiting = false
    }
  }

  function scheduleRefresh() {
    if (!options.isAuthenticated() || listeners.size === 0) return
    if (refreshTimer !== undefined) return
    const epoch = sessionEpoch
    const authGen = options.getGeneration()
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      if (epoch !== sessionEpoch || authGen !== options.getGeneration()) return
      void refreshNow()
    }, COALESCE_MS)
  }

  function handleSseEvent(sse: SseEvent) {
    let payload: unknown
    try {
      payload = sse.data ? JSON.parse(sse.data) : {}
    } catch {
      return
    }
    if (!isObject(payload)) return

    if (sse.event === 'inbox-refresh') {
      if (!bootstrapRefreshConsumed && (inFlightRead || initialReadDone)) {
        bootstrapRefreshConsumed = true
        return
      }
      bootstrapRefreshConsumed = true
      scheduleRefresh()
    } else if (sse.event === 'inbox-changed') {
      scheduleRefresh()
    }
  }

  const stream = createEventStream({
    path: '/notifications/stream?metadataContext=published',
    connect: options.connect,
    renew: options.renew,
    isAuthenticated: options.isAuthenticated,
    getToken: options.getToken,
    getGeneration: options.getGeneration,
    onOpen(isReconnect) {
      if (errorSource === 'stream' && snapshot.error) {
        errorSource = undefined
        const { error: _, ...clean } = snapshot
        snapshot = clean
        notifyAll()
      }
      if (isReconnect) {
        bootstrapRefreshConsumed = true
        scheduleRefresh()
      }
    },
    onEvent: handleSseEvent,
    onError(error) {
      errorSource = 'stream'
      snapshot = { ...snapshot, error }
      notifyAll()
    },
    onFocus() {
      scheduleRefresh()
      void reportVisit()
    },
  })

  function startIfReady() {
    if (listeners.size === 0 || !options.isAuthenticated()) return
    if (!initialReadDone && !inFlightRead) void refreshNow()
    void reportVisit()
    stream.start()
  }

  return {
    subscribe(listener: ProfileFeedbackListener): () => void {
      const wasEmpty = listeners.size === 0
      listeners.add(listener)
      deliver(listener, snapshot)
      if (wasEmpty) startIfReady()
      return () => {
        if (!listeners.delete(listener)) return
        if (listeners.size === 0) {
          stream.stop()
          resetState(false)
        }
      }
    },

    refresh() {
      scheduleRefresh()
    },

    onSessionEnded() {
      stream.stop()
      resetState(true)
    },

    onSessionActive(accountChanged: boolean) {
      if (listeners.size === 0) {
        if (accountChanged) resetState(false)
        return
      }
      if (accountChanged) {
        stream.stop()
        resetState(true)
      }
      startIfReady()
    },

    close() {
      stream.stop()
      listeners.clear()
      resetState(false)
    },
  }
}
