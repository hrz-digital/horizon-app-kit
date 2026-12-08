import { ApiError } from './errors.js'
import type { HumanInteractionType } from './interactions.js'
import type { DataScope } from './records.js'
import type { SseEvent } from './sse.js'
import { createEventStream } from './stream.js'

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

export interface InboxManagerOptions {
  fetchInbox: () => Promise<unknown>
  connect: (path: string, signal: AbortSignal) => Promise<Response>
  renew: () => Promise<boolean>
  isAuthenticated: () => boolean
  getToken?: () => string | undefined
  getGeneration: () => number
}

const COALESCE_MS = 50

const emptySnapshot = (): InboxSnapshot => ({ items: [], unreadCount: 0, waitingCount: 0, overdueCount: 0 })

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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
      if (!isObject(raw) || !Array.isArray(raw.items) || typeof raw.unreadCount !== 'number') {
        throw new ApiError(200, 'invalid_response', 'The server answered with an invalid notification inbox.')
      }
      initialReadDone = true
      errorSource = undefined
      snapshot = {
        items: raw.items as Notification[],
        unreadCount: raw.unreadCount,
        waitingCount: typeof raw.waitingCount === 'number' ? raw.waitingCount : 0,
        overdueCount: typeof raw.overdueCount === 'number' ? raw.overdueCount : 0,
      }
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
          stream.stop(true)
          resetState(false)
        }
      }
    },

    onSessionEnded() {
      stream.stop(true)
      resetState(true)
    },

    onSessionActive(accountChanged: boolean) {
      if (listeners.size === 0) {
        if (accountChanged) resetState(false)
        return
      }
      if (accountChanged) {
        stream.stop(true)
        resetState(true)
      }
      startIfReady()
    },

    close() {
      stream.stop(true)
      listeners.clear()
      resetState(false)
    },
  }
}
