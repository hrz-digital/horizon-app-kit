import { ApiError, apiError, unreachable } from './errors.js'
import { createSseParser, type SseEvent } from './sse.js'

const DEFAULT_BASE_DELAY_MS = 1000
const DEFAULT_MAX_DELAY_MS = 30_000
const FOCUS_COALESCE_MS = 20

export interface EventStreamOptions {
  path: string
  connect: (path: string, signal: AbortSignal) => Promise<Response>
  renew: () => Promise<boolean>
  isAuthenticated: () => boolean
  getToken?: () => string | undefined
  getGeneration: () => number
  onOpen: (isReconnect: boolean) => void
  onEvent: (event: SseEvent) => void
  onError?: (error: ApiError) => void
  onFocus?: () => void
  baseDelayMs?: number
  maxDelayMs?: number
  random?: () => number
}

/** Parses an HTTP `Retry-After` header (seconds or HTTP-date) into milliseconds. */
export function parseRetryAfterMs(response: Response, now = Date.now()): number | undefined {
  const header = response.headers.get('Retry-After')?.trim()
  if (!header) return undefined
  if (/^\d+(\.\d+)?$/.test(header)) {
    const seconds = Number(header)
    return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined
  }
  const timestamp = Date.parse(header)
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : undefined
}

function jitteredBackoffMs(attempt: number, baseMs: number, maxMs: number, random: () => number): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.min(attempt, 10))
  const unit = Math.min(1, Math.max(0, random()))
  return Math.min(maxMs, Math.max(1, Math.round(exp * (0.5 + 0.5 * unit))))
}

function isDocumentHidden(): boolean {
  const doc = globalThis.document
  return doc?.hidden === true || doc?.visibilityState === 'hidden'
}

/**
 * Shared resilient SSE connection lifecycle: single connection while active and authenticated,
 * 401 refresh via the client's deduplicated `renew()`, bounded jitter/backoff honoring
 * `Retry-After`, visible tab/focus wakeup, and immediate abort on stop.
 */
export function createEventStream(options: EventStreamOptions) {
  const baseMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS
  const maxMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS
  const random = options.random ?? Math.random

  let active = false
  let running = false
  let hasConnected = false
  let attempt = 0
  let renewedAfter401 = false
  let controller: AbortController | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let waitingForRetryAfter = false
  let focusTimer: ReturnType<typeof setTimeout> | undefined
  let listeningFocus = false

  function clearRetry() {
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
    waitingForRetryAfter = false
  }

  function clearFocusTimer() {
    if (focusTimer !== undefined) {
      clearTimeout(focusTimer)
      focusTimer = undefined
    }
  }

  function handleVisibleFocus() {
    if (!active || !options.isAuthenticated() || isDocumentHidden()) return
    if (focusTimer === undefined) {
      focusTimer = setTimeout(() => {
        focusTimer = undefined
        if (!active || !options.isAuthenticated() || isDocumentHidden()) return
        options.onFocus?.()
        if (!running && retryTimer !== undefined && !waitingForRetryAfter) {
          clearRetry()
          void run()
        }
      }, FOCUS_COALESCE_MS)
    }
  }

  function onVisibilityChange() {
    if (!isDocumentHidden()) handleVisibleFocus()
  }

  function attachFocusListeners() {
    if (listeningFocus) return
    listeningFocus = true
    globalThis.window?.addEventListener?.('focus', handleVisibleFocus)
    globalThis.document?.addEventListener?.('visibilitychange', onVisibilityChange)
  }

  function detachFocusListeners() {
    if (!listeningFocus) return
    listeningFocus = false
    clearFocusTimer()
    globalThis.window?.removeEventListener?.('focus', handleVisibleFocus)
    globalThis.document?.removeEventListener?.('visibilitychange', onVisibilityChange)
  }

  function scheduleRetry(delayMs: number, retryAfter = false) {
    if (!active || !options.isAuthenticated()) return
    clearRetry()
    waitingForRetryAfter = retryAfter
    const sessionGen = options.getGeneration()
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      waitingForRetryAfter = false
      if (!active || !options.isAuthenticated() || sessionGen !== options.getGeneration()) return
      void run()
    }, delayMs)
  }

  async function run() {
    if (running || !active || !options.isAuthenticated()) return
    running = true
    clearRetry()

    while (active && options.isAuthenticated()) {
      const sessionGen = options.getGeneration()
      const requestToken = options.getToken?.()
      const current = new AbortController()
      controller = current

      let response: Response
      try {
        response = await options.connect(options.path, current.signal)
      } catch (cause) {
        if (controller === current) controller = undefined
        if (current.signal.aborted || !active || !options.isAuthenticated() || sessionGen !== options.getGeneration()) {
          running = false
          return
        }
        options.onError?.(cause instanceof ApiError ? cause : unreachable())
        running = false
        scheduleRetry(jitteredBackoffMs(attempt++, baseMs, maxMs, random))
        return
      }

      if (current.signal.aborted || !active || !options.isAuthenticated() || sessionGen !== options.getGeneration()) {
        void response.body?.cancel().catch(() => {})
        if (controller === current) controller = undefined
        running = false
        return
      }

      if (response.status === 401) {
        void response.body?.cancel().catch(() => {})
        if (controller === current) controller = undefined
        if (requestToken !== undefined && options.getToken && options.getToken() !== requestToken && options.isAuthenticated()) {
          renewedAfter401 = true
          continue
        }
        if (!renewedAfter401) {
          renewedAfter401 = true
          const ok = await options.renew()
          if (!ok || !active || !options.isAuthenticated() || sessionGen !== options.getGeneration()) {
            running = false
            return
          }
          continue
        }
        renewedAfter401 = false
        options.onError?.(await apiError(response))
        running = false
        scheduleRetry(jitteredBackoffMs(attempt++, baseMs, maxMs, random))
        return
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterMs(response)
        const error = await apiError(response)
        if (controller === current) controller = undefined
        if (current.signal.aborted || !active || !options.isAuthenticated() || sessionGen !== options.getGeneration()) {
          running = false
          return
        }
        options.onError?.(error)
        running = false
        if (retryAfterMs !== undefined) {
          attempt = Math.max(attempt, 1)
          scheduleRetry(retryAfterMs, true)
        } else {
          scheduleRetry(jitteredBackoffMs(attempt++, baseMs, maxMs, random))
        }
        return
      }

      if (!response.body) {
        if (controller === current) controller = undefined
        options.onError?.(new ApiError(response.status, 'invalid_response', 'The server answered without a stream body.'))
        running = false
        scheduleRetry(jitteredBackoffMs(attempt++, baseMs, maxMs, random))
        return
      }

      const isReconnect = hasConnected
      hasConnected = true
      renewedAfter401 = false
      options.onOpen(isReconnect)

      const reader = response.body.getReader()
      const onAbort = () => {
        void reader.cancel().catch(() => {})
      }
      current.signal.addEventListener('abort', onAbort, { once: true })
      const parser = createSseParser((event) => {
        if (!current.signal.aborted && active && sessionGen === options.getGeneration()) {
          options.onEvent(event)
        }
      })

      let failed: ApiError | undefined
      try {
        while (!current.signal.aborted && active && sessionGen === options.getGeneration()) {
          const { value, done } = await reader.read()
          if (done) {
            parser.end()
            break
          }
          if (value && value.byteLength > 0) {
            attempt = 0
            parser.push(value)
          }
        }
      } catch (cause) {
        if (!current.signal.aborted && active && sessionGen === options.getGeneration()) {
          failed = cause instanceof ApiError ? cause : unreachable()
        }
      } finally {
        current.signal.removeEventListener('abort', onAbort)
        try {
          reader.releaseLock()
        } catch {
          // Ignore if already released/cancelled.
        }
        if (controller === current) controller = undefined
      }

      if (current.signal.aborted || !active || !options.isAuthenticated() || sessionGen !== options.getGeneration()) {
        running = false
        return
      }
      if (failed) options.onError?.(failed)
      running = false
      scheduleRetry(jitteredBackoffMs(attempt++, baseMs, maxMs, random))
      return
    }

    running = false
  }

  return {
    start() {
      if (active) {
        if (options.isAuthenticated() && !running && retryTimer === undefined) void run()
        return
      }
      active = true
      attachFocusListeners()
      if (options.isAuthenticated()) void run()
    },

    stop(resetConnectionState = false) {
      active = false
      running = false
      clearRetry()
      detachFocusListeners()
      controller?.abort()
      controller = undefined
      if (resetConnectionState) {
        hasConnected = false
        attempt = 0
        renewedAfter401 = false
      }
    },

    sync() {
      if (!active) return
      if (!options.isAuthenticated()) {
        clearRetry()
        controller?.abort()
        controller = undefined
        running = false
        return
      }
      if (!running && retryTimer === undefined) void run()
    },

    reset() {
      const wasActive = active
      this.stop(true)
      if (wasActive) this.start()
    },
  }
}
