import type { ApiError } from './errors.js'
import type { SseEvent } from './sse.js'
import { createEventStream } from './stream.js'

/** A record reference used to filter realtime change subscriptions. */
export interface RecordReference {
  structureCode: string
  instanceCode: string
}

/** Filter for `horizon.subscribeToChanges`. An empty filter follows all ordinary supported changes. */
export interface ChangeFilter {
  /** Watch only specific Business Instances. */
  records?: RecordReference[]
  /** Watch all records of the listed Structure codes. */
  structures?: string[]
  /** Include `processRunChanged` notices in addition to Business Data and metadata changes. */
  includeProcessRuns?: boolean
}

/** Known kinds of record-level change emitted on the runtime change stream. */
export type RuntimeChangeKind =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'relationChanged'
  | 'expressionsChanged'

/** One Business Data or Process Run change item delivered in a `ChangeEvent`. */
export interface RuntimeChange {
  structureCode: string
  instanceCode: string
  kind: RuntimeChangeKind | (string & {})
  relationCode?: string
}

/** Group of runtime changes produced by a single mutation. */
export interface RuntimeChangeBatch {
  mutationId: string
  changes: RuntimeChange[]
}

/** Structure version entry reported in a `metadataPublished` change event. */
export interface PublishedStructure {
  structureCode: string
  version: number
}

/** Best-effort realtime change or lifecycle notice delivered to `subscribeToChanges` listeners. */
export type ChangeEvent =
  | { reason: 'businessDataChanged'; changes: RuntimeChange[]; batches: RuntimeChangeBatch[] }
  | { reason: 'processRunChanged'; changes: RuntimeChange[] }
  | { reason: 'metadataPublished'; publicationBatch: string; structures: PublishedStructure[] }
  | { reason: 'authorizationChanged' }
  | { reason: 'workspaceChanged' }
  | { reason: 'connected' | 'reconnected' | 'focus' }

/** Callback invoked with coalesced realtime change events. */
export type ChangeListener = (event: ChangeEvent) => void

interface Subscriber {
  filter: ChangeFilter
  listener: ChangeListener
  queue: ChangeEvent[]
}

const COALESCE_MS = 50

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseChange(value: unknown): RuntimeChange | undefined {
  if (!isObject(value)) return undefined
  if (typeof value.structureCode !== 'string' || typeof value.instanceCode !== 'string' || typeof value.kind !== 'string') {
    return undefined
  }
  return typeof value.relationCode === 'string'
    ? { structureCode: value.structureCode, instanceCode: value.instanceCode, kind: value.kind, relationCode: value.relationCode }
    : { structureCode: value.structureCode, instanceCode: value.instanceCode, kind: value.kind }
}

function parseChanges(value: unknown): RuntimeChange[] {
  if (!Array.isArray(value)) return []
  const result: RuntimeChange[] = []
  for (const item of value) {
    const parsed = parseChange(item)
    if (parsed) result.push(parsed)
  }
  return result
}

function parsePublishedStructure(value: unknown): PublishedStructure | undefined {
  if (!isObject(value)) return undefined
  if (typeof value.structureCode !== 'string' || typeof value.version !== 'number') return undefined
  return { structureCode: value.structureCode, version: value.version }
}

function isScoped(filter: ChangeFilter): boolean {
  return Boolean(filter.records?.length || filter.structures?.length)
}

function matchesChange(filter: ChangeFilter, change: RuntimeChange): boolean {
  if (!isScoped(filter)) return true
  if (filter.structures?.includes(change.structureCode)) return true
  return Boolean(
    filter.records?.some(
      (record) => record.structureCode === change.structureCode && record.instanceCode === change.instanceCode,
    ),
  )
}

function matchesStructure(filter: ChangeFilter, structureCode: string): boolean {
  if (!isScoped(filter)) return true
  if (filter.structures?.includes(structureCode)) return true
  return Boolean(filter.records?.some((record) => record.structureCode === structureCode))
}

function enqueueCoalesced(queue: ChangeEvent[], next: ChangeEvent) {
  const prev = queue.at(-1)
  if (!prev || prev.reason !== next.reason) {
    if (prev && (next.reason === 'focus' || next.reason === 'authorizationChanged' || next.reason === 'workspaceChanged')) {
      if (queue.some((item) => item.reason === next.reason)) return
    }
    queue.push(next)
    return
  }

  switch (next.reason) {
    case 'businessDataChanged': {
      const target = prev as Extract<ChangeEvent, { reason: 'businessDataChanged' }>
      target.changes.push(...next.changes)
      target.batches.push(...next.batches)
      break
    }
    case 'processRunChanged': {
      const target = prev as Extract<ChangeEvent, { reason: 'processRunChanged' }>
      target.changes.push(...next.changes)
      break
    }
    case 'metadataPublished': {
      const target = prev as Extract<ChangeEvent, { reason: 'metadataPublished' }>
      target.publicationBatch = next.publicationBatch
      const byStructure = new Map<string, PublishedStructure>()
      for (const item of target.structures) byStructure.set(item.structureCode, item)
      for (const item of next.structures) byStructure.set(item.structureCode, item)
      target.structures = Array.from(byStructure.values())
      break
    }
    default:
      break
  }
}

export interface ChangesManagerOptions {
  connect: (path: string, signal: AbortSignal) => Promise<Response>
  renew: () => Promise<boolean>
  isAuthenticated: () => boolean
  getToken?: () => string | undefined
  getGeneration: () => number
  onError?: (error: ApiError) => void
}

/**
 * Coordinates the single shared `/events/stream` runtime connection and delivers filtered,
 * burst-coalesced `ChangeEvent` notifications to registered subscribers.
 */
export function createChangesSubscription(options: ChangesManagerOptions) {
  const subscribers = new Set<Subscriber>()
  let coalesceTimer: ReturnType<typeof setTimeout> | undefined

  function clearQueue() {
    if (coalesceTimer !== undefined) {
      clearTimeout(coalesceTimer)
      coalesceTimer = undefined
    }
    for (const subscriber of subscribers) subscriber.queue.length = 0
  }

  function deliver(subscriber: Subscriber, event: ChangeEvent) {
    try {
      subscriber.listener(event)
    } catch {
      // Keep the shared runtime stream alive if one subscriber throws.
    }
  }

  function flush() {
    coalesceTimer = undefined
    const snapshot = Array.from(subscribers)
    for (const subscriber of snapshot) {
      if (!subscribers.has(subscriber) || subscriber.queue.length === 0) continue
      const events = subscriber.queue.splice(0)
      for (const event of events) {
        if (!subscribers.has(subscriber)) break
        deliver(subscriber, event)
      }
    }
  }

  function scheduleQueue(subscriber: Subscriber, event: ChangeEvent) {
    enqueueCoalesced(subscriber.queue, event)
    if (coalesceTimer === undefined) {
      coalesceTimer = setTimeout(flush, COALESCE_MS)
    }
  }

  function broadcastImmediate(event: ChangeEvent) {
    for (const subscriber of Array.from(subscribers)) {
      if (subscribers.has(subscriber)) deliver(subscriber, event)
    }
  }

  function handleSseEvent(sse: SseEvent) {
    let payload: unknown
    try {
      payload = sse.data ? JSON.parse(sse.data) : {}
    } catch {
      return
    }

    switch (sse.event) {
      case 'businessDataChanged': {
        if (!isObject(payload)) return
        const mutationId = typeof payload.mutationId === 'string' ? payload.mutationId : ''
        const changes = parseChanges(payload.changes)
        if (changes.length === 0) return
        for (const subscriber of subscribers) {
          const matched = changes.filter((change) => matchesChange(subscriber.filter, change))
          if (matched.length === 0) continue
          scheduleQueue(subscriber, {
            reason: 'businessDataChanged',
            changes: [...matched],
            batches: [{ mutationId, changes: matched }],
          })
        }
        break
      }
      case 'processRunChanged': {
        if (!isObject(payload)) return
        const changes = parseChanges(payload.changes)
        if (changes.length === 0) return
        for (const subscriber of subscribers) {
          if (!subscriber.filter.includeProcessRuns) continue
          const matched = changes.filter((change) => matchesChange(subscriber.filter, change))
          if (matched.length === 0) continue
          scheduleQueue(subscriber, { reason: 'processRunChanged', changes: matched })
        }
        break
      }
      case 'metadataPublished': {
        if (!isObject(payload)) return
        const publicationBatch = typeof payload.publicationBatch === 'string' ? payload.publicationBatch : ''
        const rawStructures = Array.isArray(payload.structures) ? payload.structures : []
        const structures = rawStructures.flatMap((item) => {
          const parsed = parsePublishedStructure(item)
          return parsed ? [parsed] : []
        })
        for (const subscriber of subscribers) {
          if (!isScoped(subscriber.filter)) {
            scheduleQueue(subscriber, { reason: 'metadataPublished', publicationBatch, structures: [...structures] })
            continue
          }
          const matched = structures.filter((item) => matchesStructure(subscriber.filter, item.structureCode))
          if (matched.length === 0) continue
          scheduleQueue(subscriber, { reason: 'metadataPublished', publicationBatch, structures: matched })
        }
        break
      }
      case 'authorizationChanged': {
        for (const subscriber of subscribers) {
          scheduleQueue(subscriber, { reason: 'authorizationChanged' })
        }
        break
      }
      case 'workspaceChanged': {
        for (const subscriber of subscribers) {
          scheduleQueue(subscriber, { reason: 'workspaceChanged' })
        }
        break
      }
      default:
        break
    }
  }

  const stream = createEventStream({
    path: '/events/stream',
    connect: options.connect,
    renew: options.renew,
    isAuthenticated: options.isAuthenticated,
    getToken: options.getToken,
    getGeneration: options.getGeneration,
    onOpen(isReconnect) {
      broadcastImmediate({ reason: isReconnect ? 'reconnected' : 'connected' })
    },
    onEvent: handleSseEvent,
    onError: options.onError,
    onFocus() {
      for (const subscriber of subscribers) {
        scheduleQueue(subscriber, { reason: 'focus' })
      }
    },
  })

  return {
    subscribe(filter: ChangeFilter, listener: ChangeListener): () => void {
      const subscriber: Subscriber = { filter, listener, queue: [] }
      subscribers.add(subscriber)
      if (subscribers.size === 1) stream.start()
      return () => {
        if (!subscribers.delete(subscriber)) return
        subscriber.queue.length = 0
        if (subscribers.size === 0) {
          clearQueue()
          stream.stop(true)
        }
      }
    },

    onSessionEnded() {
      clearQueue()
      stream.stop(true)
    },

    onSessionActive(accountChanged: boolean) {
      if (subscribers.size === 0) return
      if (accountChanged) {
        clearQueue()
        stream.stop(true)
      }
      stream.start()
    },

    close() {
      clearQueue()
      subscribers.clear()
      stream.stop(true)
    },
  }
}
