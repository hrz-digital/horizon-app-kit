import { describe, expect, it } from 'vitest'
import { ApiError, createHorizonClient, takeSetupToken } from '../src'
import { broken, session, setup, signIn, user } from './setup'

describe('sign-in', () => {
  it('signs in, reads the User and tells listeners', async () => {
    const { client, calls } = setup(structuredClone(signIn))
    const seen: unknown[] = []
    client.onUserChange((value) => seen.push(value?.name))
    expect((await client.login('ana', 'secret')).name).toBe('Ana')
    expect(client.user?.code).toBe('USR1')
    expect(seen).toEqual(['Ana'])
    expect(calls[0]).toMatchObject({ route: 'POST /auth/login', body: '{"username":"ana","password":"secret"}', credentials: 'include' })
    expect(calls[1]?.headers.get('Authorization')).toBe('Bearer first')
  })

  it('reports a refused password with the API code', async () => {
    const { client } = setup({ 'POST /auth/login': [{ status: 401, body: { error: { code: 'authentication_failed', message: 'Invalid credentials.' } } }] })
    await expect(client.login('ana', 'wrong')).rejects.toMatchObject({ status: 401, code: 'authentication_failed' })
    expect(client.user).toBeUndefined()
  })

  it('reports how long to wait when rate limited', async () => {
    const { client } = setup({ 'POST /auth/login': [{ status: 429, body: { error: { code: 'rate_limited' } }, headers: { 'Retry-After': '30' } }] })
    await expect(client.login('ana', 'x')).rejects.toMatchObject({ code: 'rate_limited', retryAfterMs: 30000 })
  })

  it('refuses an account that needs a second factor', async () => {
    const { client } = setup({ 'POST /auth/login': [{ body: { status: 'mfa_required', challenge: 'c' } }] })
    await expect(client.login('ana', 'secret')).rejects.toMatchObject({ code: 'mfa_not_supported' })
  })

  it('encodes the User code in the path', async () => {
    const identity = { type: 'user', code: 'ana@example (1)' }
    const { client, calls } = setup({
      'POST /auth/login': [{ body: { ...session('first'), identity } }],
      'GET /users/ana@example%20%281%29': [{ body: user }],
    })
    await client.login('ana', 'secret')
    expect(calls.at(-1)?.route).toBe('GET /users/ana@example%20%281%29')
  })

  it('reports an unreachable server', async () => {
    const { client } = setup({})
    await expect(client.login('ana', 'secret')).rejects.toBeInstanceOf(ApiError)
    await expect(client.login('ana', 'secret')).rejects.toMatchObject({ code: 'server_unreachable' })
  })
})

describe('session', () => {
  it.each([
    [{ test_user: true }, true],
    [{ test_user: false }, false],
    [{}, undefined],
  ])('restores the Test User flag from profile Fields %j', async (fields, testUser) => {
    const { client } = setup({
      'POST /auth/refresh': [{ body: session('again') }],
      'GET /users/USR1': [{ body: { ...user, fields: { ...user.fields, ...fields } } }],
    })
    expect(await client.restore()).toBe(true)
    expect(client.user?.testUser).toBe(testUser)
  })

  it('restores once after a reload', async () => {
    const { client, calls } = setup({ 'POST /auth/refresh': [{ body: session('again') }], 'GET /users/USR1': [{ body: user }] })
    expect(await Promise.all([client.restore(), client.restore()])).toEqual([true, true])
    expect(calls.filter((call) => call.route === 'POST /auth/refresh')).toHaveLength(1)
  })

  it('restores to signed out without a session', async () => {
    const { client } = setup({ 'POST /auth/refresh': [{ status: 401 }] })
    expect(await client.restore()).toBe(false)
  })

  it('renews an expired token once and repeats the call', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /structures': [{ status: 401 }, { body: { ok: true } }],
      'POST /auth/refresh': [{ body: session('second') }],
      'GET /users/USR1': [{ body: user }, { body: user }],
    })
    await client.login('ana', 'secret')
    expect(await client.get('/structures')).toEqual({ ok: true })
    expect(calls.at(-1)?.headers.get('Authorization')).toBe('Bearer second')
  })

  it('signs out when the session can no longer be renewed', async () => {
    const { client } = setup({ ...structuredClone(signIn), 'GET /structures': [{ status: 401 }], 'POST /auth/refresh': [{ status: 401 }] })
    await client.login('ana', 'secret')
    const seen: unknown[] = []
    client.onUserChange((value) => seen.push(value))
    await expect(client.get('/structures')).rejects.toMatchObject({ status: 401 })
    expect(client.user).toBeUndefined()
    expect(seen).toEqual([undefined])
  })

  it('signs out here even when the server cannot be reached', async () => {
    const { client } = setup(structuredClone(signIn))
    await client.login('ana', 'secret')
    await expect(client.logout()).rejects.toMatchObject({ code: 'server_unreachable' })
    expect(client.user).toBeUndefined()
  })
})

describe('calls', () => {
  it.each([
    [{ workspace: 'draft-orders' }, 'draft-orders'],
    [{}, null],
    [{ workspace: '' }, null],
    [{ workspace: '   ' }, null],
  ] as const)('uses the configured Workspace on all API calls with options %j', async (options, expected) => {
    const { client, calls } = setup({
      'GET /auth/config': [{ body: {} }],
      ...structuredClone(signIn),
      'GET /users/USR1': [{ body: user }, { body: user }],
      'GET /business/instances/order': [{ status: 401 }, { body: { items: [] } }],
      'POST /auth/refresh': [{ body: session('second') }],
      'GET /structures': [{ body: {} }],
      'POST /auth/logout': [{ status: 204 }],
    }, options)
    await client.loginConfig()
    await client.login('ana', 'secret')
    await client.structure('order').list()
    await client.request('/structures')
    await client.logout()
    expect(calls.map(({ headers }) => headers.get('Horizon-Workspace'))).toEqual(Array(9).fill(expected))
  })

  it('sends JSON and If-Match, and accepts an empty answer', async () => {
    const { client, calls } = setup({ 'PATCH /thing/1': [{ status: 204 }] })
    expect(await client.patch('/thing/1', { a: 1 }, { ifMatch: '"3"' })).toBeUndefined()
    expect(calls[0]?.body).toBe('{"a":1}')
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json')
    expect(calls[0]?.headers.get('If-Match')).toBe('"3"')
  })

  it('uses each method with the signed-in token', async () => {
    const { client, calls } = setup({
      ...structuredClone(signIn),
      'GET /thing/1': [{ body: { a: 1 } }],
      'POST /thing': [{ status: 201, body: { id: 2 } }],
      'PUT /thing/1': [{ body: { a: 2 } }],
      'DELETE /thing/1': [{ status: 204 }],
    })
    await client.login('ana', 'secret')
    expect(await client.get('/thing/1')).toEqual({ a: 1 })
    expect(await client.post('/thing', { a: 1 })).toEqual({ id: 2 })
    expect(await client.put('/thing/1', { a: 2 })).toEqual({ a: 2 })
    expect(await client.delete('/thing/1')).toBeUndefined()
    expect(calls.slice(2).map((call) => call.headers.get('Authorization'))).toEqual(Array(4).fill('Bearer first'))
  })

  it('never calls another host', async () => {
    const { client, calls } = setup({})
    for (const path of ['https://evil.example.test/x', '//evil.example.test/x', '/\\evil.example.test/x', 'relative']) {
      await expect(client.get(path)).rejects.toThrow('not an API path')
    }
    expect(calls).toHaveLength(0)
  })

  it('carries the API validation issues', async () => {
    const { client } = setup({ 'POST /thing': [{ status: 422, body: { error: { code: 'validation_failed', issues: [{ path: 'a', code: 'required', message: 'Required.' }] } } }] })
    await expect(client.post('/thing', {})).rejects.toMatchObject({ code: 'validation_failed', issues: [{ path: 'a' }] })
  })
})

describe('answers that cannot be read', () => {
  const failure = { name: 'ApiError', status: 200, code: 'invalid_response' }

  it.each([
    ['is not JSON', () => 'not JSON'],
    ['breaks off', broken],
  ])('rejects with ApiError when the answer of a call %s', async (_, raw) => {
    const { client } = setup({ 'GET /thing': [{ raw: raw() }] })
    await expect(client.get('/thing')).rejects.toMatchObject(failure)
  })

  it('rejects with ApiError from sign-in and its configuration', async () => {
    const { client } = setup({
      'GET /auth/config': [{ raw: 'not JSON' }],
      'POST /auth/login': [{ raw: 'not JSON' }, { body: session('first') }],
      'GET /users/USR1': [{ raw: 'not JSON' }],
    })
    await expect(client.loginConfig()).rejects.toMatchObject(failure)
    await expect(client.login('ana', 'secret')).rejects.toMatchObject(failure)
    await expect(client.login('ana', 'secret')).rejects.toMatchObject(failure)
  })
})

describe('abort', () => {
  const reason = new Error('left the page')

  it.each([
    ['abort()', () => AbortSignal.abort(), { name: 'AbortError' }],
    ['abort(reason)', () => AbortSignal.abort(reason), reason],
    [
      'a timeout',
      async () => {
        const signal = AbortSignal.timeout(0)
        await new Promise((done) => signal.addEventListener('abort', done))
        return signal
      },
      { name: 'TimeoutError' },
    ],
  ])('rejects with the abort reason after %s', async (_, aborted, expected) => {
    const { client } = setup({})
    const signal = await aborted()
    await expect(client.get('/thing', { signal })).rejects.toBe(signal.reason)
    await expect(client.request('/thing', { signal })).rejects.toBe(signal.reason)
    expect(signal.reason).toMatchObject(expected)
  })

  it.each([200, 422, 502])('rejects with the abort reason when aborted while a %i answer is read', async (answered) => {
    const leaving = new AbortController()
    const reply = {
      raw: broken(),
      get status() {
        leaving.abort(reason)
        return answered
      },
    }
    const { client } = setup({ 'GET /thing': [reply] })
    await expect(client.get('/thing', { signal: leaving.signal })).rejects.toBe(reason)
  })
})

describe('password links', () => {
  it('requests a link and sets a password', async () => {
    const { client, calls } = setup({ 'POST /auth/password-setup': [{ status: 202 }], 'PUT /auth/password-setup': [{ status: 204 }] })
    await client.requestPasswordLink('ana@example.test')
    await client.setPassword('tok', 'a new password')
    expect(calls.map((call) => call.body)).toEqual(['{"email":"ana@example.test"}', '{"token":"tok","password":"a new password"}'])
  })

  it('takes the token out of the address', () => {
    const replaced: string[] = []
    const history = { state: null, replaceState: (_: unknown, __: string, url: string) => replaced.push(url) } as unknown as History
    expect(takeSetupToken({ hash: '#setup=abc_-1', pathname: '/login', search: '' } as Location, history)).toBe('abc_-1')
    expect(replaced).toEqual(['/login'])
    expect(takeSetupToken({ hash: '#other', pathname: '/login', search: '' } as Location, history)).toBeUndefined()
  })
})
