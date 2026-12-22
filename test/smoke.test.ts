import { describe, expect, it } from 'vitest'
import { configured, smoke } from '../smoke/run'
import { fakeApi, session, user, type Reply } from './setup'

const origin = 'http://localhost:5173'

const required = (apiUrl: string) => ({
  HORIZON_SMOKE_API_URL: apiUrl,
  HORIZON_SMOKE_ORIGIN: origin,
  HORIZON_SMOKE_USERNAME: 'ana',
  HORIZON_SMOKE_PASSWORD: 'secret',
  HORIZON_SMOKE_STRUCTURE: 'order',
  HORIZON_SMOKE_INSTANCE: 'ORD-1',
})

const record = { instanceCode: 'ORD-1', revision: 3, fields: {} }

const baseRoutes = (): Record<string, Reply[]> => ({
  'GET /auth/config': [{ body: { userMethods: ['local'] } }],
  'POST /auth/login': [{ body: session('first'), headers: { 'Set-Cookie': 'hrz-refresh-app=r1; Path=/; HttpOnly' } }],
  'GET /users/USR1': [{ body: user }],
  'GET /business/instances/order': [{ body: { items: [], pagination: { totalItems: 0 } } }],
  'GET /business/instances/order/ORD-1': [{ body: record }],
  'GET /business/instances/order/ORD-1/actions': [{ body: { items: [] } }],
  'POST /auth/logout': [{ status: 204 }],
})

async function run(env: Record<string, string | undefined>, routes: Record<string, Reply[]>, apiUrl?: string) {
  const api = fakeApi(routes, apiUrl)
  const lines: string[] = []
  const done = smoke({ ...required(api.apiUrl), ...env }, { fetch: api.fetch, log: (line) => lines.push(line) })
  return { done, lines, ...api }
}

describe('smoke run', () => {
  it('signs in, reads and signs out, changing nothing', async () => {
    const { done, calls, lines } = await run({}, baseRoutes())
    await done
    expect(calls.map((call) => call.route)).toEqual([
      'GET /auth/config',
      'POST /auth/login',
      'GET /users/USR1',
      'GET /business/instances/order',
      'GET /business/instances/order/ORD-1',
      'GET /business/instances/order/ORD-1/actions',
      'POST /auth/logout',
    ])
    expect(lines).toContain('skipped query: HORIZON_SMOKE_DATA_SOURCE is not set')
    expect(lines).toContain('skipped writes: HORIZON_SMOKE_WRITES is not 1')
  })

  it('sends the application origin, and gives the session cookie back so that signing out ends it', async () => {
    const { done, calls } = await run({}, baseRoutes())
    await done
    expect(calls.every((call) => call.headers.get('Origin') === origin)).toBe(true)
    expect(calls.at(-1)?.headers.get('Cookie')).toBe('hrz-refresh-app=r1')
  })

  it('names the variables that are missing and calls nothing', async () => {
    const { done, calls } = await run({ HORIZON_SMOKE_PASSWORD: undefined, HORIZON_SMOKE_INSTANCE: '' }, {})
    await expect(done).rejects.toThrow('HORIZON_SMOKE_PASSWORD, HORIZON_SMOKE_INSTANCE')
    expect(calls).toEqual([])
  })

  it('names the step that failed and still signs out', async () => {
    const routes = baseRoutes()
    routes['GET /business/instances/order/ORD-1'] = [{ status: 404, body: { error: { code: 'not_found', message: 'Not found.' } } }]
    const { done, calls } = await run({}, routes)
    await expect(done).rejects.toThrow('get: 404 not_found')
    expect(calls.at(-1)?.route).toBe('POST /auth/logout')
  })

  it('runs the reads whose codes are given', async () => {
    const options = { items: [], hasMore: false }
    const { done, calls, lines } = await run(
      { HORIZON_SMOKE_DATA_SOURCE: 'open-orders', HORIZON_SMOKE_RELATION: 'buyer', HORIZON_SMOKE_ASSET: 'AST1', HORIZON_SMOKE_PROCESS_DEFINITION: 'order-approval' },
      {
        ...baseRoutes(),
        'POST /business/structures/order/datasources/open-orders/query': [{ body: { items: [] } }],
        'GET /business/instances/order/ORD-1/relations/buyer': [{ body: { items: [] } }],
        'POST /business/structures/order/relations/buyer/options': [{ body: options }],
        'GET /business/assets/AST1/download': [{ raw: 'abc', headers: { 'Content-Disposition': 'attachment' } }],
        'GET /human-interactions': [{ body: { items: [{ id: 'HI1', processInstanceId: 'PI1', definition: { context: { structureCode: 'order', instanceCode: 'ORD-1' } } }] } }],
        'GET /process-instances/PI1': [{ body: { definition: 'order-approval' } }, { body: { definition: 'order-approval' } }],
      },
    )
    await done
    expect(calls.filter((call) => call.route !== 'GET /process-instances/PI1')).toHaveLength(12)
    expect(lines.filter((line) => line.startsWith('skipped'))).toEqual(['skipped writes: HORIZON_SMOKE_WRITES is not 1'])
    expect(lines).toContain('ok getRun')
  })

  it('fails when nothing is pending for the Process Definition it was given', async () => {
    const { done } = await run({ HORIZON_SMOKE_PROCESS_DEFINITION: 'order-approval' }, { ...baseRoutes(), 'GET /human-interactions': [{ body: { items: [] } }] })
    await expect(done).rejects.toThrow('pendingInteractions: nothing is pending')
  })

  it('fails a step whose answer is not what the kit expects', async () => {
    const routes = baseRoutes()
    routes['GET /business/instances/order/ORD-1'] = [{ body: {} }]
    const { done } = await run({}, routes)
    await expect(done).rejects.toThrow('get: unexpected answer')
  })
})

describe('smoke run writes', () => {
  const local = 'http://localhost:3000'
  const storage = 'https://files.example.test/staging/upl_1'
  const enabled = {
    HORIZON_SMOKE_WRITES: '1',
    HORIZON_SMOKE_CREATE: '{"fields":{"title":"Smoke chair"}}',
    HORIZON_SMOKE_UPDATE: '{"title":"Smoke table"}',
  }
  const created = { instanceCode: 'ORD-9', revision: 1, fields: {} }
  const writeRoutes = (): Record<string, Reply[]> => ({
    ...baseRoutes(),
    'POST /business/instances/order': [{ status: 201, body: created }],
    'PATCH /business/instances/order/ORD-9': [{ body: { ...created, revision: 2 } }],
    'DELETE /business/instances/order/ORD-9': [{ status: 204 }],
  })
  const writes = (routes: string[]) => routes.filter((route) => !route.startsWith('GET ') && !route.includes('/auth/'))

  it('changes nothing unless writes are enabled', async () => {
    const { done, calls } = await run({ ...enabled, HORIZON_SMOKE_WRITES: undefined }, baseRoutes(), local)
    await done
    expect(writes(calls.map((call) => call.route))).toEqual([])
  })

  it.each(['https://api.example.test', 'http://127.0.0.1.example.test', 'http://192.168.0.10:3000', 'http://localhost.example.test'])(
    'refuses writes to %s before calling it',
    async (apiUrl) => {
      const { done, calls } = await run(enabled, {}, apiUrl)
      await expect(done).rejects.toThrow('writes are refused')
      expect(calls).toEqual([])
    },
  )

  it.each([local, 'http://127.0.0.1:3000', 'http://[::1]:3000'])('creates, changes and deletes a record of its own on %s', async (apiUrl) => {
    const { done, calls } = await run(enabled, writeRoutes(), apiUrl)
    await done
    const made = calls.filter((call) => writes([call.route]).length)
    expect(made.map((call) => [call.route, call.body])).toEqual([
      ['POST /business/instances/order', '{"fields":{"title":"Smoke chair"}}'],
      ['PATCH /business/instances/order/ORD-9', '{"fields":{"title":"Smoke table"}}'],
      ['DELETE /business/instances/order/ORD-9', undefined],
    ])
    expect(made[1]?.headers.get('If-Match')).toBe('"1"')
  })

  it('attaches a text file to the new record, reads it back and removes it', async () => {
    const { done, calls, lines } = await run(
      { ...enabled, HORIZON_SMOKE_FILE_FIELD: 'drawing' },
      {
        ...writeRoutes(),
        'POST /business/instances/order/ORD-9/assets/drawing/uploads': [
          { status: 201, body: { uploadId: 'upl_1', upload: { method: 'PUT', href: storage, headers: {} }, complete: { method: 'POST', href: '/business/asset-uploads/upl_1/complete' } } },
        ],
        [`PUT ${storage}`]: [{ raw: '' }],
        'POST /business/asset-uploads/upl_1/complete': [{ body: { asset: { assetId: 'AST9' }, instanceRevision: 3 } }],
        'GET /business/assets/AST9/download': [{ raw: 'horizon-app-kit smoke run', headers: { 'Content-Disposition': 'attachment' } }],
        'DELETE /business/assets/AST9': [{ body: { state: 'soft-deleted' } }],
      },
      local,
    )
    await done
    expect(lines).toEqual(expect.arrayContaining(['ok upload', 'ok download of the upload', 'ok deleteFile', 'ok delete']))
    const bytes = calls.find((call) => call.route === `PUT ${storage}`)!
    expect([bytes.headers.has('Origin'), bytes.headers.has('Cookie'), bytes.headers.has('Authorization')]).toEqual([false, false, false])
  })

  it('saves the own name unchanged and sets and removes an avatar when asked to', async () => {
    const own = { body: { ...user, revision: 1 } }
    const held = { body: { ...user, revision: 1, fields: { ...user.fields, avatar: { assetId: 'AST1', version: 1 } } } }
    const pixel = 'x'.repeat(70)
    const { done, calls, lines } = await run(
      { ...enabled, HORIZON_SMOKE_ACCOUNT: '1' },
      {
        ...writeRoutes(),
        // Sign-in, the revision, then the avatar: before, after the upload and before removing it.
        'GET /users/USR1': [own, own, own, held, held],
        'PATCH /users/USR1': [own],
        'POST /business/instances/user/USR1/assets/avatar/uploads': [
          { status: 201, body: { uploadId: 'upl_1', upload: { method: 'PUT', href: storage, headers: {} }, complete: { method: 'POST', href: '/business/asset-uploads/upl_1/complete' } } },
        ],
        [`PUT ${storage}`]: [{ raw: '' }],
        'POST /business/asset-uploads/upl_1/complete': [{ body: {} }],
        'GET /business/assets/AST1/download': [{ raw: pixel, headers: { 'Content-Disposition': 'attachment' } }],
        'DELETE /business/assets/AST1': [{ body: {} }],
      },
      local,
    )
    await done
    expect(lines).toEqual(expect.arrayContaining(['ok updatePreferences', 'ok avatar']))
    expect(JSON.parse(calls.find((call) => call.route === 'PATCH /users/USR1')!.body as string)).toEqual({ fields: { name: 'Ana' } })
    expect(calls.map((call) => call.route)).toContain('DELETE /business/assets/AST1')
  })

  it('deletes the record it created when a later step fails', async () => {
    const routes = writeRoutes()
    routes['PATCH /business/instances/order/ORD-9'] = [{ status: 422, body: { error: { code: 'validation_failed', issues: [{ path: 'fields.title', code: 'too_long' }] } } }]
    const { done, calls } = await run(enabled, routes, local)
    await expect(done).rejects.toThrow('update: 422 validation_failed (fields.title too_long)')
    expect(writes(calls.map((call) => call.route)).at(-1)).toBe('DELETE /business/instances/order/ORD-9')
  })

  it('names the record it could not delete', async () => {
    const routes = writeRoutes()
    routes['DELETE /business/instances/order/ORD-9'] = [{ status: 409, body: { error: { code: 'conflict' } } }]
    const { done, lines } = await run(enabled, routes, local)
    await expect(done).rejects.toThrow('delete: 409 conflict')
    expect(lines).toContain('left behind: ORD-9 of order')
  })

  it.each([
    [{ HORIZON_SMOKE_WRITES: 'yes' }, 'HORIZON_SMOKE_WRITES'],
    [{ HORIZON_SMOKE_CREATE: undefined }, 'HORIZON_SMOKE_CREATE'],
    [{ HORIZON_SMOKE_CREATE: '{"title":"x"}' }, 'HORIZON_SMOKE_CREATE'],
    [{ HORIZON_SMOKE_UPDATE: 'not json' }, 'HORIZON_SMOKE_UPDATE'],
  ])('refuses %j before calling anything', async (env, name) => {
    const { done, calls } = await run({ ...enabled, ...env }, {}, local)
    await expect(done).rejects.toThrow(name)
    expect(calls).toEqual([])
  })
})

describe('without variables', () => {
  it('has nothing to run', () => {
    expect(configured({ PATH: '/bin', HORIZON_SMOKE_API_URL: '' })).toBe(false)
    expect(configured({ HORIZON_SMOKE_USERNAME: 'ana' })).toBe(true)
  })
})
