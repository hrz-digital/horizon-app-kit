import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InboxSnapshot, ProfileFeedbackNotification, ProfileFeedbackSnapshot, ProfileFeedbackVisitResult } from '../src'
import { broken, session, setup, signIn, user } from './setup'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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

const hiNotification = {
  id: 'NOTIF-HI-1',
  kind: 'human-interaction',
  processInstanceId: 'PI-1',
  operationInstanceId: 'OP-1',
  dataScope: 'real',
  metadataContext: { type: 'published' },
  subject: 'Approve order ORD-1',
  htmlBody: '<p>Please review order ORD-1.</p>',
  createdAt: '2030-01-01T10:00:00Z',
  readAt: null,
  humanInteractionType: 'approval',
  humanInteraction: {
    id: 'HI-1',
    type: 'approval',
    state: 'pending',
    waiting: true,
    dueAt: '2030-01-02T10:00:00Z',
    overdue: false,
    options: ['approved', 'rejected'],
    respond: { method: 'POST', href: '/human-interactions/HI-1/responses' },
    responsibleUsers: ['USR1'],
  },
  target: {
    structureCode: 'order',
    instanceCode: 'ORD-1',
    structureLabel: { en: 'Order' },
    label: 'Order ORD-1',
  },
}

const processNotification = {
  id: 'NOTIF-PROC-1',
  kind: 'process',
  processInstanceId: 'PI-2',
  operationInstanceId: 'OP-2',
  dataScope: 'real',
  metadataContext: { type: 'published' },
  subject: 'Order shipped',
  htmlBody: '<p>Order ORD-2 shipped.</p>',
  createdAt: '2030-01-01T11:00:00Z',
  readAt: null,
  links: { processSummary: { method: 'GET', href: '/process-instances/PI-2' } },
}

describe('inbox subscriptions', () => {
  it('is opt-in, loads initial inbox, shares one stream and coalesced reader, and preserves Core shapes', async () => {
    const sse = openSseStream()
    const initial = { items: [hiNotification], unreadCount: 0, waitingCount: 1, overdueCount: 0 }
    const updated = { items: [processNotification, hiNotification], unreadCount: 1, waitingCount: 1, overdueCount: 0 }

    const { client, calls } = setup(
      {
        ...structuredClone(signIn),
        'GET /notifications': [{ body: initial }, { body: updated }],
        'GET /notifications/stream': [{ raw: sse.stream }],
      },
      { workspace: 'draft-orders' },
    )

    await client.login('ana', 'secret')
    expect(calls.filter((c) => c.route.startsWith('GET /notifications'))).toHaveLength(0)

    const firstSnapshots: InboxSnapshot[] = []
    const secondSnapshots: InboxSnapshot[] = []

    const unsub1 = client.subscribeToInbox((snap) => firstSnapshots.push(snap))
    const unsub2 = client.subscribeToInbox((snap) => secondSnapshots.push(snap))

    await vi.waitFor(() => expect(firstSnapshots.at(-1)).toEqual(initial))
    expect(secondSnapshots.at(-1)).toEqual(initial)

    // Bootstrap inbox-refresh on initial connection does not double-fetch after initial GET.
    sse.push('event: inbox-refresh\ndata: {}\n\n')
    await new Promise((r) => setTimeout(r, 80))
    expect(calls.filter((c) => c.route === 'GET /notifications')).toHaveLength(1)
    expect(calls.filter((c) => c.route === 'GET /notifications/stream')).toHaveLength(1)

    const streamCall = calls.find((c) => c.route === 'GET /notifications/stream')!
    expect(streamCall.headers.get('Authorization')).toBe('Bearer first')
    expect(streamCall.headers.get('Horizon-Workspace')).toBe('draft-orders')
    expect(streamCall.headers.get('Accept')).toBe('text/event-stream')

    // Burst of inbox-changed events coalesces into one GET /notifications.
    sse.push('event: inbox-changed\ndata: {"id":"n1","kind":"created"}\n\n')
    sse.push('event: inbox-changed\ndata: {"kind":"invalidated"}\n\n')

    await vi.waitFor(() => expect(firstSnapshots.at(-1)).toEqual(updated))
    expect(secondSnapshots.at(-1)).toEqual(updated)
    expect(calls.filter((c) => c.route === 'GET /notifications')).toHaveLength(2)

    // Late subscriber immediately receives the shared snapshot without another GET.
    const thirdSnapshots: InboxSnapshot[] = []
    const unsub3 = client.subscribeToInbox((snap) => thirdSnapshots.push(snap))
    expect(thirdSnapshots).toEqual([updated])
    expect(calls.filter((c) => c.route === 'GET /notifications')).toHaveLength(2)

    unsub1()
    unsub2()
    expect(sse.aborted).toBe(false)
    unsub3()
    await vi.waitFor(() => expect(sse.aborted).toBe(true))

    expect(broken).toBeTypeOf('function')
    expect(session).toBeTypeOf('function')
    expect(user).toBeDefined()
  })

  it('refreshes on stream reconnect and visible tab/focus, and honors Retry-After', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)

    const windowListeners = new Map<string, Set<() => void>>()
    const documentListeners = new Map<string, Set<() => void>>()
    let hidden = false
    vi.stubGlobal('window', {
      addEventListener: (name: string, fn: () => void) => {
        const set = windowListeners.get(name) ?? new Set()
        set.add(fn)
        windowListeners.set(name, set)
      },
      removeEventListener: (name: string, fn: () => void) => windowListeners.get(name)?.delete(fn),
    })
    vi.stubGlobal('document', {
      get hidden() {
        return hidden
      },
      get visibilityState() {
        return hidden ? 'hidden' : 'visible'
      },
      addEventListener: (name: string, fn: () => void) => {
        const set = documentListeners.get(name) ?? new Set()
        set.add(fn)
        documentListeners.set(name, set)
      },
      removeEventListener: (name: string, fn: () => void) => documentListeners.get(name)?.delete(fn),
    })

    const firstStream = openSseStream()
    const secondStream = openSseStream()
    const snap1 = { items: [hiNotification], unreadCount: 0, waitingCount: 1, overdueCount: 0 }
    const snap2 = { items: [processNotification], unreadCount: 1, waitingCount: 0, overdueCount: 0 }
    const snap3 = { items: [processNotification, hiNotification], unreadCount: 1, waitingCount: 1, overdueCount: 0 }

    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /notifications': [{ body: snap1 }, { body: snap2 }, { body: snap3 }],
      'GET /notifications/stream': [
        { raw: firstStream.stream },
        { status: 429, body: { error: { code: 'stream_limit_reached' } }, headers: { 'Retry-After': '4' } },
        { raw: secondStream.stream },
      ],
    })
    await client.login('ana', 'secret')

    const seen: InboxSnapshot[] = []
    client.subscribeToInbox((snap) => seen.push(snap))
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.at(-1)).toEqual(snap1)

    // Focus + visibilitychange coalesce into one GET /notifications; hidden is ignored.
    hidden = true
    documentListeners.get('visibilitychange')?.forEach((fn) => fn())
    hidden = false
    windowListeners.get('focus')?.forEach((fn) => fn())
    documentListeners.get('visibilitychange')?.forEach((fn) => fn())
    await vi.advanceTimersByTimeAsync(100)
    expect(seen.at(-1)).toEqual(snap2)
    expect(calls.filter((c) => c.route === 'GET /notifications')).toHaveLength(2)

    // Stream drops after receiving data -> 1000ms backoff -> 429 Retry-After: 4 -> reconnect + inbox-refresh coalesce to 1 GET.
    firstStream.push(': keepalive\n\n')
    await vi.advanceTimersByTimeAsync(0)
    firstStream.close()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.filter((c) => c.route === 'GET /notifications/stream')).toHaveLength(2)
    expect(seen.at(-1)?.error).toMatchObject({ status: 429, code: 'stream_limit_reached', retryAfterMs: 4000 })

    await vi.advanceTimersByTimeAsync(3900)
    expect(calls.filter((c) => c.route === 'GET /notifications/stream')).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(100)
    secondStream.push('event: inbox-refresh\ndata: {}\n\n')
    await vi.advanceTimersByTimeAsync(100)
    expect(calls.filter((c) => c.route === 'GET /notifications/stream')).toHaveLength(3)
    expect(calls.filter((c) => c.route === 'GET /notifications')).toHaveLength(3)
    expect(seen.at(-1)).toEqual(snap3)
  })

  it('queues one follow-up read when an event arrives while a read is in flight', async () => {
    vi.useFakeTimers()
    const sse = openSseStream()
    let releaseFirstGet!: (response: Response) => void
    let getCount = 0
    const initial = { items: [hiNotification], unreadCount: 0, waitingCount: 1, overdueCount: 0 }
    const updated = { items: [processNotification], unreadCount: 1, waitingCount: 0, overdueCount: 0 }

    const { createHorizonClient } = await import('../src')
    const deferredClient = createHorizonClient({
      apiUrl: 'https://inbox.example.test',
      fetch: async (input) => {
        const path = new URL(String(input)).pathname
        if (path === '/auth/login') return new Response(JSON.stringify(session('tok')), { status: 200 })
        if (path === '/users/USR1') return new Response(JSON.stringify(user), { status: 200 })
        if (path === '/notifications/stream') return new Response(sse.stream, { status: 200 })
        if (path === '/notifications') {
          getCount += 1
          if (getCount === 1) {
            return new Promise<Response>((resolve) => {
              releaseFirstGet = resolve
            })
          }
          return new Response(JSON.stringify(updated), { status: 200 })
        }
        throw new Error(`unexpected ${path}`)
      },
    })

    await deferredClient.login('ana', 'secret')
    const seen: InboxSnapshot[] = []
    deferredClient.subscribeToInbox((snap) => seen.push(snap))
    await vi.advanceTimersByTimeAsync(0)
    expect(getCount).toBe(1)

    // Two inbox-changed events arrive while GET #1 is still in flight -> coalesced to 1 follow-up read.
    sse.push('event: inbox-changed\ndata: {"kind":"created"}\n\n')
    sse.push('event: inbox-changed\ndata: {"kind":"state-changed"}\n\n')
    await vi.advanceTimersByTimeAsync(60)
    expect(getCount).toBe(1)

    releaseFirstGet(new Response(JSON.stringify(initial), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(getCount).toBe(2)
    expect(seen.at(-1)).toEqual(updated)
    deferredClient.close()
  })

  it('exposes fetch/stream/malformed errors minimally and clears them on recovery', async () => {
    vi.useFakeTimers()
    const sse = openSseStream()
    const valid = { items: [hiNotification], unreadCount: 0, waitingCount: 1, overdueCount: 0 }

    const { client } = setup({
      ...structuredClone(signIn),
      'GET /notifications': [
        { status: 500, body: { error: { code: 'internal_error', message: 'Boom' } } },
        { body: { wrong: true } },
        { body: valid },
      ],
      'GET /notifications/stream': [{ raw: sse.stream }],
    })
    await client.login('ana', 'secret')

    const seen: InboxSnapshot[] = []
    client.subscribeToInbox((snap) => seen.push(snap))
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.at(-1)?.items).toEqual([])
    expect(seen.at(-1)?.error).toMatchObject({ status: 500, code: 'internal_error' })

    // Next refresh returns invalid payload -> surfaces invalid_response while keeping prior items.
    sse.push('event: inbox-changed\ndata: {"kind":"invalidated"}\n\n')
    await vi.advanceTimersByTimeAsync(60)
    expect(seen.at(-1)?.error).toMatchObject({ code: 'invalid_response' })

    // Recovery read succeeds and clears error.
    sse.push('event: inbox-changed\ndata: {"kind":"invalidated"}\n\n')
    await vi.advanceTimersByTimeAsync(60)
    expect(seen.at(-1)).toEqual(valid)
    expect('error' in seen.at(-1)!).toBe(false)
  })

  it('clears snapshot on sign-out and account change with no cross-account leakage', async () => {
    const sseA = openSseStream()
    const sseB = openSseStream()
    const userB = { instanceCode: 'USR2', fields: { name: 'Bob', email: 'bob@example.test' } }
    const inboxA = { items: [hiNotification], unreadCount: 0, waitingCount: 1, overdueCount: 0 }
    const inboxB = { items: [processNotification], unreadCount: 1, waitingCount: 0, overdueCount: 0 }

    const { client, calls } = setup({
      'POST /auth/login': [
        { body: session('tok-a') },
        { body: { ...session('tok-b'), identity: { type: 'user', code: 'USR2' } } },
      ],
      'GET /users/USR1': [{ body: user }],
      'GET /users/USR2': [{ body: userB }],
      'GET /notifications': [{ body: inboxA }, { body: inboxB }],
      'GET /notifications/stream': [{ raw: sseA.stream }, { raw: sseB.stream }],
      'POST /auth/logout': [{ status: 204 }],
    })

    const seen: InboxSnapshot[] = []
    client.subscribeToInbox((snap) => seen.push(snap))
    expect(calls.filter((c) => c.route.startsWith('GET /notifications'))).toHaveLength(0)

    await client.login('ana', 'secret')
    await vi.waitFor(() => expect(seen.at(-1)).toEqual(inboxA))

    // Direct account switch clears Ana's snapshot before loading Bob's.
    await client.login('bob', 'secret')
    expect(sseA.aborted).toBe(true)
    await vi.waitFor(() => expect(seen.at(-1)).toEqual(inboxB))
    expect(seen).toContainEqual({ items: [], unreadCount: 0, waitingCount: 0, overdueCount: 0 })

    // Sign-out clears Bob's snapshot and aborts Bob's stream.
    await client.logout()
    expect(sseB.aborted).toBe(true)
    expect(seen.at(-1)).toEqual({ items: [], unreadCount: 0, waitingCount: 0, overdueCount: 0 })
  })
})

const profileFeedbackNotification: ProfileFeedbackNotification = {
  id: 'NOTIF-PF-1',
  kind: 'profile-feedback',
  processInstanceId: '',
  operationInstanceId: '',
  dataScope: 'real',
  metadataContext: { type: 'published' },
  subject: 'Your briefing for today',
  htmlBody: '<p>Hello, Ana.</p><p>ORD-1 is waiting.</p>',
  createdAt: '2030-01-01T08:00:00Z',
  readAt: null,
  profileFeedback: {
    occasion: 'opening',
    localDate: '2030-01-01',
    definitions: ['order_watch'],
    greeting: 'Hello, Ana.',
    contributions: [
      {
        definition: 'order_watch',
        label: { en: 'Order watch' },
        text: 'ORD-1 is waiting.',
        facts: ['ORD-1 · Status: waiting'],
      },
    ],
    failed: [],
  },
}

describe('notification operations', () => {
  it('supports list, get, markRead, delete, and recordProfileFeedbackVisit with Published selection and pagination', async () => {
    const page = { items: [processNotification, profileFeedbackNotification], unreadCount: 2, waitingCount: 0, overdueCount: 0 }
    const readNotice = { ...processNotification, readAt: '2030-01-01T12:00:00Z' }
    const visitResult: ProfileFeedbackVisitResult = {
      outcome: 'delivered',
      localDate: '2030-01-01',
      notification: { id: 'NOTIF-PF-1', links: { read: { method: 'GET', href: '/notifications/NOTIF-PF-1' } } },
      definitions: [{ code: 'order_watch', outcome: 'included' }],
    }

    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /notifications': [{ body: page }],
      'GET /notifications/NOTIF-PROC-1': [{ body: processNotification }],
      'PATCH /notifications/NOTIF-PROC-1': [{ body: readNotice }],
      'DELETE /notifications/NOTIF-PROC-1': [{ status: 204 }],
      'POST /profile-feedback/visits': [{ body: visitResult }],
    })

    await client.login('ana', 'secret')

    const listed = await client.notifications.list({ metadataContext: 'published', limit: 25, offset: 10 })
    expect(listed).toEqual(page)
    expect(calls.find((c) => c.route === 'GET /notifications')!.query).toBe('?metadataContext=published&limit=25&offset=10')

    const one = await client.notifications.get('NOTIF-PROC-1', { metadataContext: 'published' })
    expect(one).toEqual(processNotification)

    const updated = await client.notifications.markRead('NOTIF-PROC-1', true, { metadataContext: 'published' })
    expect(updated.readAt).toBe('2030-01-01T12:00:00Z')
    expect(calls.find((c) => c.route === 'PATCH /notifications/NOTIF-PROC-1')!.body).toBe(JSON.stringify({ read: true }))

    await client.notifications.delete('NOTIF-PROC-1', { metadataContext: 'published' })
    expect(calls.find((c) => c.route === 'DELETE /notifications/NOTIF-PROC-1')!.query).toBe('?metadataContext=published')

    const visit = await client.notifications.recordProfileFeedbackVisit()
    expect(visit).toEqual(visitResult)
  })

  it('rejects invalid notification ids before sending a request', async () => {
    const { client, calls } = setup(structuredClone(signIn))
    await client.login('ana', 'secret')
    await expect(client.notifications.get('a/b')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    await expect(client.notifications.markRead('')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    await expect(client.notifications.delete('..')).rejects.toMatchObject({ code: 'invalid_path_segment' })
    expect(calls.filter((c) => c.route.includes('/notifications'))).toHaveLength(0)
  })

  it('refreshes active inbox subscribers after local markRead and delete mutations', async () => {
    vi.useFakeTimers()
    const sse = openSseStream()
    const initial = { items: [processNotification], unreadCount: 1, waitingCount: 0, overdueCount: 0 }
    const afterRead = { items: [{ ...processNotification, readAt: '2030-01-01T12:00:00Z' }], unreadCount: 0, waitingCount: 0, overdueCount: 0 }
    const afterDelete = { items: [], unreadCount: 0, waitingCount: 0, overdueCount: 0 }

    const { client } = setup({
      ...structuredClone(signIn),
      'GET /notifications': [{ body: initial }, { body: afterRead }, { body: afterDelete }],
      'GET /notifications/stream': [{ raw: sse.stream }],
      'PATCH /notifications/NOTIF-PROC-1': [{ body: afterRead.items[0] }],
      'DELETE /notifications/NOTIF-PROC-1': [{ status: 204 }],
    })

    await client.login('ana', 'secret')
    const seen: InboxSnapshot[] = []
    client.subscribeToInbox((snap) => seen.push(snap))
    await vi.waitFor(() => expect(seen.at(-1)).toEqual(initial))

    await client.notifications.markRead('NOTIF-PROC-1', true)
    await vi.advanceTimersByTimeAsync(60)
    expect(seen.at(-1)).toEqual(afterRead)

    await client.notifications.delete('NOTIF-PROC-1')
    await vi.advanceTimersByTimeAsync(60)
    expect(seen.at(-1)).toEqual(afterDelete)
  })
})

describe('profile feedback subscriptions', () => {
  it('subscribes to Published inbox, records visit, filters profile-feedback items, and surfaces delivered briefing', async () => {
    const sse = openSseStream()
    const mixedInbox = {
      items: [hiNotification, processNotification, profileFeedbackNotification],
      unreadCount: 2,
      waitingCount: 1,
      overdueCount: 0,
    }
    const visitResult: ProfileFeedbackVisitResult = {
      outcome: 'delivered',
      localDate: '2030-01-01',
      notification: { id: 'NOTIF-PF-1', links: { read: { method: 'GET', href: '/notifications/NOTIF-PF-1?metadataContext=published' } } },
      definitions: [{ code: 'order_watch', outcome: 'included' }],
    }

    const { client, calls } = setup(
      {
        ...structuredClone(signIn),
        'GET /notifications': [{ body: mixedInbox }, { body: mixedInbox }],
        'GET /notifications/stream': [{ raw: sse.stream }],
        'POST /profile-feedback/visits': [{ body: visitResult }],
      },
      { workspace: 'draft-orders' },
    )

    await client.login('ana', 'secret')
    expect(calls.filter((c) => c.route.includes('profile-feedback') || c.route.includes('/notifications'))).toHaveLength(0)

    const seen: ProfileFeedbackSnapshot[] = []
    const stop = client.subscribeToProfileFeedback((snap) => seen.push(snap))

    await vi.waitFor(() => {
      const last = seen.at(-1)
      expect(last?.delivered?.id).toBe('NOTIF-PF-1')
      expect(last?.lastVisit).toEqual(visitResult)
    })

    const last = seen.at(-1)!
    expect(last.items).toEqual([profileFeedbackNotification])
    expect(last.unreadCount).toBe(1)

    const listCall = calls.find((c) => c.route === 'GET /notifications')!
    expect(listCall.query).toBe('?metadataContext=published')
    const streamCall = calls.find((c) => c.route === 'GET /notifications/stream')!
    expect(streamCall.query).toBe('?metadataContext=published')
    expect(calls.filter((c) => c.route === 'POST /profile-feedback/visits')).toHaveLength(1)

    stop()
    expect(sse.aborted).toBe(true)
  })

  it('ignores visit failures without setting snapshot.error and resets on sign-out and account switch', async () => {
    const sseA = openSseStream()
    const sseB = openSseStream()
    const userB = { instanceCode: 'USR2', fields: { name: 'Bob', email: 'bob@example.test' } }
    const inboxA = { items: [profileFeedbackNotification], unreadCount: 1, waitingCount: 0, overdueCount: 0 }
    const inboxB = { items: [], unreadCount: 0, waitingCount: 0, overdueCount: 0 }

    const { client } = setup({
      'POST /auth/login': [
        { body: session('tok-a') },
        { body: { ...session('tok-b'), identity: { type: 'user', code: 'USR2' } } },
      ],
      'GET /users/USR1': [{ body: user }],
      'GET /users/USR2': [{ body: userB }],
      'GET /notifications': [{ body: inboxA }, { body: inboxB }],
      'GET /notifications/stream': [{ raw: sseA.stream }, { raw: sseB.stream }],
      'POST /profile-feedback/visits': [
        { status: 502, body: { error: { code: 'inference-failed', message: 'Model failed.' } } },
        { body: { outcome: 'ineligible' } },
      ],
      'POST /auth/logout': [{ status: 204 }],
    })

    const seen: ProfileFeedbackSnapshot[] = []
    client.subscribeToProfileFeedback((snap) => seen.push(snap))

    await client.login('ana', 'secret')
    await vi.waitFor(() => expect(seen.at(-1)?.items).toEqual([profileFeedbackNotification]))
    expect(seen.at(-1)?.error).toBeUndefined()

    await client.login('bob', 'secret')
    expect(sseA.aborted).toBe(true)
    await vi.waitFor(() => expect(seen.at(-1)?.lastVisit).toEqual({ outcome: 'ineligible' }))
    expect(seen.at(-1)?.items).toEqual([])
    expect(seen).toContainEqual({ items: [], unreadCount: 0 })

    await client.logout()
    expect(sseB.aborted).toBe(true)
    expect(seen.at(-1)).toEqual({ items: [], unreadCount: 0 })
  })
})
