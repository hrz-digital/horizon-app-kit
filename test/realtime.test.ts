import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChangeEvent } from '../src'
import { broken, session, setup, signIn, user } from './setup'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function sseStream(...chunks: string[]) {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

function openSseStream() {
  const encoder = new TextEncoder()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let aborted = false
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl
    },
    cancel() {
      aborted = true
    },
  })
  return {
    stream,
    push: (text: string) => controller.enqueue(encoder.encode(text)),
    close: () => controller.close(),
    error: (err: unknown) => controller.error(err),
    get aborted() {
      return aborted
    },
  }
}

function stubFocusEnvironment(hidden = false) {
  const windowListeners = new Map<string, Set<() => void>>()
  const documentListeners = new Map<string, Set<() => void>>()
  const docState = { hidden, visibilityState: hidden ? 'hidden' : 'visible' }
  const win = {
    addEventListener: (name: string, fn: () => void) => {
      const set = windowListeners.get(name) ?? new Set()
      set.add(fn)
      windowListeners.set(name, set)
    },
    removeEventListener: (name: string, fn: () => void) => windowListeners.get(name)?.delete(fn),
  }
  const doc = {
    get hidden() {
      return docState.hidden
    },
    get visibilityState() {
      return docState.visibilityState
    },
    addEventListener: (name: string, fn: () => void) => {
      const set = documentListeners.get(name) ?? new Set()
      set.add(fn)
      documentListeners.set(name, set)
    },
    removeEventListener: (name: string, fn: () => void) => documentListeners.get(name)?.delete(fn),
  }
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  return {
    setHidden(value: boolean) {
      docState.hidden = value
      docState.visibilityState = value ? 'hidden' : 'visible'
    },
    triggerFocus: () => windowListeners.get('focus')?.forEach((fn) => fn()),
    triggerVisibility: () => documentListeners.get('visibilitychange')?.forEach((fn) => fn()),
    windowListenerCount: (name: string) => windowListeners.get(name)?.size ?? 0,
    documentListenerCount: (name: string) => documentListeners.get(name)?.size ?? 0,
  }
}

describe('realtime change subscriptions', () => {
  it('is opt-in, shares one authenticated stream across subscribers, filters events, and aborts on last unsubscribe', async () => {
    const sse = openSseStream()
    const { client, calls } = setup(
      {
        ...structuredClone(signIn),
        'GET /events/stream': [{ raw: sse.stream }],
      },
      { workspace: 'draft-orders' },
    )

    await client.login('ana', 'secret')
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(0)

    const allEvents: ChangeEvent[] = []
    const orderEvents: ChangeEvent[] = []
    const recordEvents: ChangeEvent[] = []
    const processEvents: ChangeEvent[] = []

    const unsubAll = client.subscribeToChanges({}, (event) => allEvents.push(event))
    const unsubOrder = client.subscribeToChanges({ structures: ['order'] }, (event) => orderEvents.push(event))
    const unsubRecord = client.subscribeToChanges(
      { records: [{ structureCode: 'invoice', instanceCode: 'INV-1' }] },
      (event) => recordEvents.push(event),
    )
    const unsubProcess = client.subscribeToChanges(
      { structures: ['order'], includeProcessRuns: true },
      (event) => processEvents.push(event),
    )

    await vi.waitFor(() => expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(1))
    const streamCall = calls.find((call) => call.route === 'GET /events/stream')!
    expect(streamCall.headers.get('Authorization')).toBe('Bearer first')
    expect(streamCall.headers.get('Horizon-Workspace')).toBe('draft-orders')
    expect(streamCall.headers.get('Accept')).toBe('text/event-stream')
    expect(streamCall.credentials).toBe('include')

    await vi.waitFor(() => expect(allEvents).toEqual([{ reason: 'connected' }]))

    sse.push(
      'event: businessDataChanged\n' +
        'data: {"mutationId":"mut_1","changes":[{"structureCode":"order","instanceCode":"ORD-1","kind":"updated"},{"structureCode":"invoice","instanceCode":"INV-2","kind":"created"}]}\n\n' +
        'event: processRunChanged\n' +
        'data: {"changes":[{"structureCode":"order","instanceCode":"ORD-2","kind":"updated"}]}\n\n',
    )

    await vi.waitFor(() => {
      expect(allEvents).toHaveLength(2)
      expect(orderEvents).toHaveLength(2)
      expect(processEvents).toHaveLength(3)
    })

    expect(allEvents[1]).toEqual({
      reason: 'businessDataChanged',
      changes: [
        { structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' },
        { structureCode: 'invoice', instanceCode: 'INV-2', kind: 'created' },
      ],
      batches: [
        {
          mutationId: 'mut_1',
          changes: [
            { structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' },
            { structureCode: 'invoice', instanceCode: 'INV-2', kind: 'created' },
          ],
        },
      ],
    })
    expect(orderEvents[1]).toEqual({
      reason: 'businessDataChanged',
      changes: [{ structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' }],
      batches: [{ mutationId: 'mut_1', changes: [{ structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' }] }],
    })
    expect(recordEvents).toEqual([{ reason: 'connected' }])
    expect(processEvents[2]).toEqual({
      reason: 'processRunChanged',
      changes: [{ structureCode: 'order', instanceCode: 'ORD-2', kind: 'updated' }],
    })

    unsubAll()
    unsubOrder()
    unsubRecord()
    expect(sse.aborted).toBe(false)

    unsubProcess()
    await vi.waitFor(() => expect(sse.aborted).toBe(true))
  })

  it('parses fragmented SSE lines, CRLF/CR endings, comments, multi-line data, and ignores unsupported input', async () => {
    const sse = openSseStream()
    const { client } = setup({
      ...structuredClone(signIn),
      'GET /events/stream': [{ raw: sse.stream }],
    })
    await client.login('ana', 'secret')

    const seen: ChangeEvent[] = []
    client.subscribeToChanges({}, (event) => seen.push(event))
    await vi.waitFor(() => expect(seen).toEqual([{ reason: 'connected' }]))

    // Fragmented BOM, comments, CRLF split across chunks, unsupported fields/events, malformed JSON, and multi-line data.
    sse.push('\uFEFF: keepalive\r\n')
    sse.push('event: unknownEvent\nid: 99\nretry: 1000\ndata: {"ignored":true}\n\n')
    sse.push('event: businessDataChanged\r\ndata: not-json\r\n\r\n')
    sse.push('event: businessDataChanged\r\ndata: {"changes":"not-an-array"}\r\n\r\n')
    sse.push('event: business')
    sse.push('DataChanged\r')
    sse.push('\n: inline comment\r\n')
    sse.push('data: {"mutationId":"mut_frag",\n')
    sse.push('data: "changes":[{"structureCode":"order","instanceCode":"ORD-9","kind":"relationChanged","relationCode":"buyer"}]}\r')
    sse.push('\r')

    await vi.waitFor(() => expect(seen).toHaveLength(2))
    expect(seen[1]).toEqual({
      reason: 'businessDataChanged',
      changes: [{ structureCode: 'order', instanceCode: 'ORD-9', kind: 'relationChanged', relationCode: 'buyer' }],
      batches: [
        {
          mutationId: 'mut_frag',
          changes: [{ structureCode: 'order', instanceCode: 'ORD-9', kind: 'relationChanged', relationCode: 'buyer' }],
        },
      ],
    })
  })

  it('coalesces bursts and delivers authorization, metadata, and workspace revalidation events', async () => {
    vi.useFakeTimers()
    const sse = openSseStream()
    const { client } = setup({
      ...structuredClone(signIn),
      'GET /events/stream': [{ raw: sse.stream }],
    })
    await client.login('ana', 'secret')

    const allEvents: ChangeEvent[] = []
    const orderEvents: ChangeEvent[] = []
    const droppedEvents: ChangeEvent[] = []

    client.subscribeToChanges({}, (event) => allEvents.push(event))
    client.subscribeToChanges({ structures: ['order'] }, (event) => orderEvents.push(event))
    const unsubDropped = client.subscribeToChanges({}, (event) => droppedEvents.push(event))

    await vi.advanceTimersByTimeAsync(0)
    expect(allEvents).toEqual([{ reason: 'connected' }])

    sse.push(
      'event: businessDataChanged\ndata: {"mutationId":"m1","changes":[{"structureCode":"order","instanceCode":"ORD-1","kind":"updated"}]}\n\n' +
        'event: businessDataChanged\ndata: {"mutationId":"m2","changes":[{"structureCode":"order","instanceCode":"ORD-2","kind":"created"}]}\n\n' +
        'event: metadataPublished\ndata: {"publicationBatch":"pub_1","structures":[{"structureCode":"order","version":2},{"structureCode":"invoice","version":1}]}\n\n' +
        'event: metadataPublished\ndata: {"publicationBatch":"pub_2","structures":[{"structureCode":"order","version":3}]}\n\n' +
        'event: authorizationChanged\ndata: {}\n\n' +
        'event: authorizationChanged\ndata: {}\n\n' +
        'event: workspaceChanged\ndata: {}\n\n',
    )

    await vi.advanceTimersByTimeAsync(0)
    unsubDropped()
    await vi.advanceTimersByTimeAsync(60)

    expect(droppedEvents).toEqual([{ reason: 'connected' }])
    expect(allEvents.slice(1)).toEqual([
      {
        reason: 'businessDataChanged',
        changes: [
          { structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' },
          { structureCode: 'order', instanceCode: 'ORD-2', kind: 'created' },
        ],
        batches: [
          { mutationId: 'm1', changes: [{ structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' }] },
          { mutationId: 'm2', changes: [{ structureCode: 'order', instanceCode: 'ORD-2', kind: 'created' }] },
        ],
      },
      {
        reason: 'metadataPublished',
        publicationBatch: 'pub_2',
        structures: [
          { structureCode: 'order', version: 3 },
          { structureCode: 'invoice', version: 1 },
        ],
      },
      { reason: 'authorizationChanged' },
      { reason: 'workspaceChanged' },
    ])
    expect(orderEvents.slice(1)).toEqual([
      {
        reason: 'businessDataChanged',
        changes: [
          { structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' },
          { structureCode: 'order', instanceCode: 'ORD-2', kind: 'created' },
        ],
        batches: [
          { mutationId: 'm1', changes: [{ structureCode: 'order', instanceCode: 'ORD-1', kind: 'updated' }] },
          { mutationId: 'm2', changes: [{ structureCode: 'order', instanceCode: 'ORD-2', kind: 'created' }] },
        ],
      },
      {
        reason: 'metadataPublished',
        publicationBatch: 'pub_2',
        structures: [{ structureCode: 'order', version: 3 }],
      },
      { reason: 'authorizationChanged' },
      { reason: 'workspaceChanged' },
    ])
  })

  it('recovers on reconnect and visible tab/focus, and wakes backoff on focus unless Retry-After is active', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
    const env = stubFocusEnvironment(false)
    const first = openSseStream()
    const second = openSseStream()
    const third = openSseStream()

    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /events/stream': [
        { raw: first.stream },
        { status: 429, body: { error: { code: 'stream_limit_reached' } }, headers: { 'Retry-After': '5' } },
        { raw: second.stream },
        { status: 503, body: { error: { code: 'unavailable' } } },
        { raw: third.stream },
      ],
    })
    await client.login('ana', 'secret')

    const seen: ChangeEvent[] = []
    const unsubscribe = client.subscribeToChanges({}, (event) => seen.push(event))
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toEqual([{ reason: 'connected' }])

    // Visible focus + visibilitychange coalesce into one focus event; hidden visibilitychange is ignored.
    env.setHidden(true)
    env.triggerVisibility()
    env.setHidden(false)
    env.triggerFocus()
    env.triggerVisibility()
    await vi.advanceTimersByTimeAsync(100)
    expect(seen).toEqual([{ reason: 'connected' }, { reason: 'focus' }])

    // First stream errors -> backoff -> 429 Retry-After: 5 must be honored even when focus fires.
    first.error(new TypeError('network drop'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(2)

    env.triggerFocus()
    await vi.advanceTimersByTimeAsync(4900)
    // Still inside 5000ms Retry-After window -> no reconnect yet.
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(100)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(3)
    expect(seen.at(-1)).toEqual({ reason: 'reconnected' })

    // Second stream receives data (resetting backoff) then closes cleanly, hits 503 backoff, then focus wakes it early.
    second.push(': keepalive\n\n')
    await vi.advanceTimersByTimeAsync(0)
    second.close()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(4)

    env.triggerFocus()
    await vi.advanceTimersByTimeAsync(100)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(5)
    expect(seen.filter((event) => event.reason === 'reconnected')).toHaveLength(2)

    unsubscribe()
    expect(env.windowListenerCount('focus')).toBe(0)
    expect(env.documentListenerCount('visibilitychange')).toBe(0)
  })

  it('renews 401 once without a dual refresh race, handles persistent 401 or dead session, and reconnects after missing/broken body', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const live = openSseStream()
    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /events/stream': [
        { status: 401 },
        { status: 200, raw: sseStream() }, // EOF without bytes -> backoff
        { raw: broken() }, // broken body -> backoff
        { raw: live.stream },
      ],
      'GET /structures': [{ status: 401 }, { body: { ok: true } }],
      'POST /auth/refresh': [{ body: session('second') }],
      'GET /users/USR1': [{ body: user }, { body: user }],
    })
    await client.login('ana', 'secret')

    const seen: ChangeEvent[] = []
    client.subscribeToChanges({}, (event) => seen.push(event))

    // Concurrent 401 on stream and regular API call share a single refresh.
    const apiCall = client.get('/structures')
    await vi.advanceTimersByTimeAsync(0)
    expect(await apiCall).toEqual({ ok: true })
    expect(calls.filter((call) => call.route === 'POST /auth/refresh')).toHaveLength(1)

    const streamCalls = calls.filter((call) => call.route === 'GET /events/stream')
    expect(streamCalls[1]?.headers.get('Authorization')).toBe('Bearer second')

    // Missing body / empty EOF / broken body back off boundedly and recover.
    await vi.advanceTimersByTimeAsync(1500)
    await vi.advanceTimersByTimeAsync(3000)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(4)
    expect(seen).toEqual([{ reason: 'connected' }, { reason: 'reconnected' }, { reason: 'reconnected' }])
  })

  it('stops retrying when refresh fails and backs off on persistent 401 without hammering refresh', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /events/stream': [{ status: 401 }, { status: 401 }],
      'POST /auth/refresh': [{ body: session('second') }],
      'GET /users/USR1': [{ body: user }, { body: user }],
    })
    await client.login('ana', 'secret')
    client.subscribeToChanges({}, () => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.filter((call) => call.route === 'POST /auth/refresh')).toHaveLength(1)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(2)

    // Persistent 401 after refresh backs off instead of tight-looping refresh.
    await vi.advanceTimersByTimeAsync(100)
    expect(calls.filter((call) => call.route === 'POST /auth/refresh')).toHaveLength(1)

    // When refresh fails, session clears and stream stops.
    const dead = setup({
      ...structuredClone(signIn),
      'GET /events/stream': [{ status: 401 }],
      'POST /auth/refresh': [{ status: 401 }],
    })
    await dead.client.login('ana', 'secret')
    dead.client.subscribeToChanges({}, () => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(dead.client.user).toBeUndefined()
    await vi.advanceTimersByTimeAsync(5000)
    expect(dead.calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(1)
  })

  it('waits until login/restore, prevents cross-account leakage, and aborts on logout and close', async () => {
    vi.useFakeTimers()
    const userASse = openSseStream()
    const userBSse = openSseStream()
    const userB = { instanceCode: 'USR2', fields: { name: 'Bob', email: 'bob@example.test' } }

    const { client, calls } = setup({
      'POST /auth/login': [
        { body: session('tok-a') },
        { body: { ...session('tok-b'), identity: { type: 'user', code: 'USR2' } } },
      ],
      'GET /users/USR1': [{ body: user }],
      'GET /users/USR2': [{ body: userB }],
      'GET /events/stream': [{ raw: userASse.stream }, { raw: userBSse.stream }],
      'POST /auth/logout': [{ status: 204 }],
    })

    const seen: ChangeEvent[] = []
    client.subscribeToChanges({}, (event) => seen.push(event))
    await vi.advanceTimersByTimeAsync(50)
    expect(calls.filter((call) => call.route === 'GET /events/stream')).toHaveLength(0)

    await client.login('ana', 'secret')
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toEqual([{ reason: 'connected' }])

    // Queue a burst event for user A, then switch directly to user B before flush fires.
    userASse.push('event: businessDataChanged\ndata: {"mutationId":"stale","changes":[{"structureCode":"order","instanceCode":"ORD-A","kind":"updated"}]}\n\n')
    await vi.advanceTimersByTimeAsync(10)

    await client.login('bob', 'secret')
    await vi.advanceTimersByTimeAsync(60)
    expect(userASse.aborted).toBe(true)
    expect(seen).not.toContainEqual(expect.objectContaining({ reason: 'businessDataChanged' }))

    const secondStream = calls.filter((call) => call.route === 'GET /events/stream')[1]
    expect(secondStream?.headers.get('Authorization')).toBe('Bearer tok-b')

    await client.logout()
    await vi.advanceTimersByTimeAsync(0)
    expect(userBSse.aborted).toBe(true)

    client.close()
    const afterClose = client.subscribeToChanges({}, (event) => seen.push(event))
    afterClose()
  })
})
